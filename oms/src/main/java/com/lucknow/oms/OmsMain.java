package com.lucknow.oms;

import com.lucknow.common.Account;
import com.lucknow.common.Env;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Execution;
import com.lucknow.common.Json;
import com.lucknow.common.Kafka;
import com.lucknow.common.Model.OrderStatus;
import com.lucknow.common.OrderEvent;
import com.lucknow.common.Quote;
import com.lucknow.common.RefData;
import com.lucknow.common.Security;
import com.lucknow.common.Topics;
import com.mongodb.client.MongoClient;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.json.JavalinJackson;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Order Management System service: REST API on OMS_PORT (default 8090), Kafka in and out, MongoDB persistence.
 *
 * Threads: HTTP requests run on virtual threads and hand every state change to a single "oms-core" thread.
 * A Kafka thread feeds quotes and exchange reports into the same core thread.
 */
public final class OmsMain {
    private static final Logger log = LoggerFactory.getLogger(OmsMain.class);

    private final ExecutorService core = Executors.newSingleThreadExecutor(r -> new Thread(r, "oms-core"));
    private final OrderManager oms;
    private final Map<String, Security> securities;
    private volatile boolean running = true;

    private OmsMain(OrderManager oms, Map<String, Security> securities) {
        this.oms = oms;
        this.securities = securities;
    }

    public static void main(String[] args) throws Exception {
        int port = Env.integer("OMS_PORT", 8090);

        MongoClient mongo = RefData.client();
        RefData ref = new RefData(mongo.getDatabase(Env.mongoDb()));
        ref.seed();
        Map<String, Security> securities = ref.securities();
        Map<String, Account> accounts = ref.accounts();

        Kafka.ensureTopics();
        KafkaProducer<String, String> producer = Kafka.producer("oms");
        Store store = new Store(mongo.getDatabase(Env.mongoDb()));
        Outbox outbox = new Outbox() {
            @Override
            public void command(ExchangeCommand cmd) {
                Kafka.send(producer, Topics.EXCHANGE_COMMANDS, cmd.symbol(), cmd);
            }

            @Override
            public void orderEvent(OrderEvent e) {
                Kafka.send(producer, Topics.ORDER_EVENTS, e.symbol(), e);
                store.saveOrder(e);
            }

            @Override
            public void execution(Execution x) {
                Kafka.send(producer, Topics.EXECUTIONS, x.symbol(), x);
                store.saveExecution(x);
            }
        };

        OmsMain app = new OmsMain(new OrderManager(securities, accounts, outbox), securities);
        // Subscribe before taking orders, so no exchange report can be missed.
        KafkaConsumer<String, String> consumer =
                Kafka.tailConsumer("oms", Topics.EXCHANGE_REPORTS, Topics.MD_QUOTES);
        Thread kafkaThread = new Thread(() -> app.consume(consumer), "oms-kafka");
        kafkaThread.start();

        Javalin http = app.http().start(port);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            app.running = false;
            http.stop();
            app.core.shutdown();
            producer.close();
            store.close();
            mongo.close();
        }));
        log.info("OMS listening on http://localhost:{}/api ({} securities, {} accounts)",
                port, securities.size(), accounts.size());
    }

    private void consume(KafkaConsumer<String, String> consumer) {
        try (consumer) {
            while (running) {
                for (ConsumerRecord<String, String> rec : consumer.poll(Duration.ofMillis(50))) {
                    try {
                        if (Topics.MD_QUOTES.equals(rec.topic())) {
                            oms.onQuote(Json.read(rec.value(), Quote.class));
                        } else {
                            ExchangeReport r = Json.read(rec.value(), ExchangeReport.class);
                            core.execute(() -> oms.onReport(r));
                        }
                    } catch (RuntimeException e) {
                        log.error("Bad record on {}: {}", rec.topic(), e.getMessage());
                    }
                }
            }
        }
    }

    private <T> T onCore(Callable<T> work) throws Exception {
        try {
            return core.submit(work).get(5, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
            throw e.getCause() instanceof Exception ex ? ex : e;
        }
    }

    private Javalin http() {
        Javalin app = Javalin.create(cfg -> {
            cfg.showJavalinBanner = false;
            cfg.useVirtualThreads = true;
            cfg.jsonMapper(new JavalinJackson(Json.MAPPER, true));
            cfg.bundledPlugins.enableCors(cors -> cors.addRule(rule -> rule.anyHost()));
        });

        app.post("/api/orders", ctx -> {
            NewOrderRequest req;
            try {
                req = Json.read(ctx.body(), NewOrderRequest.class);
            } catch (IllegalArgumentException e) {
                ctx.status(400).json(Map.of("error", e.getMessage()));
                return;
            }
            OrderEvent e = onCore(() -> oms.submit(req));
            ctx.status(e.status() == OrderStatus.REJECTED ? 422 : 201).json(e);
        });
        app.delete("/api/orders/{id}", ctx -> {
            OrderEvent e = onCore(() -> oms.cancel(ctx.pathParam("id")));
            if (e == null) {
                notFound(ctx);
            } else {
                ctx.status(202).json(e);
            }
        });
        app.get("/api/orders/{id}", ctx -> {
            OrderEvent e = onCore(() -> oms.order(ctx.pathParam("id")));
            if (e == null) {
                notFound(ctx);
            } else {
                ctx.json(e);
            }
        });
        app.get("/api/orders", ctx -> {
            String account = ctx.queryParam("account");
            boolean open = "true".equalsIgnoreCase(ctx.queryParam("open"));
            int limit = ctx.queryParamAsClass("limit", Integer.class).getOrDefault(200);
            ctx.json(onCore(() -> oms.orders(account, open, limit)));
        });
        app.get("/api/accounts", ctx -> ctx.json(onCore(oms::accounts)));
        app.get("/api/positions", ctx -> ctx.json(onCore(() -> oms.positions(ctx.queryParam("account")))));
        app.get("/api/quotes", ctx -> ctx.json(oms.quotes()));
        app.get("/api/securities", ctx -> ctx.json(securities.values()));
        app.post("/api/admin/kill-switch", ctx -> {
            boolean on = Json.MAPPER.readTree(ctx.body()).path("enabled").asBoolean(false);
            int cancelled = onCore(() -> oms.setKillSwitch(on));
            ctx.json(Map.of("enabled", on, "cancelRequests", cancelled));
        });
        app.get("/api/health", ctx -> {
            Map<String, Object> h = new LinkedHashMap<>();
            h.put("status", "UP");
            h.put("killSwitch", onCore(oms::killSwitch));
            h.put("openOrders", onCore(oms::openOrderCount));
            h.put("symbolsWithQuotes", oms.quotes().size());
            ctx.json(h);
        });
        app.exception(Exception.class, (e, ctx) -> {
            log.error("Request failed: {} {}", ctx.method(), ctx.path(), e);
            ctx.status(500).json(Map.of("error", String.valueOf(e.getMessage())));
        });
        return app;
    }

    private static void notFound(Context ctx) {
        ctx.status(404).json(Map.of("error", "No such order"));
    }
}
