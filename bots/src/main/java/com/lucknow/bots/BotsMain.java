package com.lucknow.bots;

import com.fasterxml.jackson.databind.JsonNode;
import com.lucknow.common.Env;
import com.lucknow.common.Json;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Demo traffic: sends random limit and market orders to the OMS REST API, and cancels some resting ones.
 * Most orders are priced near the market so the book fills up; some cross it, so trades happen.
 * Some will be rejected by risk checks on purpose (large orders, position limits).
 *
 * OMS_URL   default http://localhost:8090
 * BOT_RATE  orders per second (default 20)
 */
public final class BotsMain {
    private static final Logger log = LoggerFactory.getLogger(BotsMain.class);
    private static final List<String> ACCOUNTS = List.of("ACC-ALPHA", "ACC-BETA", "ACC-GAMMA", "BOT-MM", "BOT-MM");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final String base;
    private volatile List<JsonNode> quotes = List.of();
    private final AtomicLong accepted = new AtomicLong();
    private final AtomicLong rejected = new AtomicLong();
    private final AtomicLong errors = new AtomicLong();
    private final AtomicLong cancels = new AtomicLong();

    private BotsMain(String base) {
        this.base = base;
    }

    public static void main(String[] args) {
        String base = Env.str("OMS_URL", "http://localhost:8090");
        int rate = Env.integer("BOT_RATE", 20);
        BotsMain bots = new BotsMain(base);
        ScheduledExecutorService ex = Executors.newScheduledThreadPool(2);
        ex.scheduleAtFixedRate(bots::safeRefreshQuotes, 0, 1, TimeUnit.SECONDS);
        ex.scheduleAtFixedRate(bots::safeSendOrder, 1000, Math.max(1_000_000 / rate, 1), TimeUnit.MICROSECONDS);
        ex.scheduleAtFixedRate(bots::safeCancelSome, 3, 2, TimeUnit.SECONDS);
        ex.scheduleAtFixedRate(bots::stats, 10, 10, TimeUnit.SECONDS);
        log.info("Sending ~{} orders/s to {}", rate, base);
    }

    private void safeRefreshQuotes() {
        try {
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(base + "/api/quotes")).build(),
                    HttpResponse.BodyHandlers.ofString());
            List<JsonNode> qs = new ArrayList<>();
            Json.MAPPER.readTree(r.body()).forEach(qs::add);
            quotes = qs;
        } catch (Exception e) {
            log.warn("Cannot reach OMS at {}: {}", base, e.toString());
        }
    }

    private void safeSendOrder() {
        List<JsonNode> qs = quotes;
        if (qs.isEmpty()) {
            return;
        }
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        JsonNode q = qs.get(rnd.nextInt(qs.size()));
        boolean buy = rnd.nextBoolean();
        Map<String, Object> order = new LinkedHashMap<>();
        order.put("account", ACCOUNTS.get(rnd.nextInt(ACCOUNTS.size())));
        order.put("symbol", q.get("symbol").asText());
        order.put("side", buy ? "BUY" : "SELL");
        order.put("qty", (long) (1 + rnd.nextInt(10)) * 100);
        int kind = rnd.nextInt(100);
        if (kind < 10) {
            order.put("type", "MARKET");
        } else {
            double mid = (q.get("bid").asDouble() + q.get("ask").asDouble()) / 2;
            // 25% cross the spread (trade now), 75% rest a few cents to 0.5% away from mid.
            double offset = kind < 35 ? -mid * rnd.nextDouble(0.0005, 0.002) : mid * rnd.nextDouble(0.0002, 0.005);
            double px = buy ? mid - offset : mid + offset;
            order.put("limitPrice", Math.rint(px * 100) / 100);
            if (rnd.nextInt(10) == 0) {
                order.put("tif", "IOC");
            }
        }
        HttpRequest req = HttpRequest.newBuilder(URI.create(base + "/api/orders"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(Json.write(order)))
                .build();
        http.sendAsync(req, HttpResponse.BodyHandlers.discarding()).whenComplete((r, e) -> {
            if (e != null) {
                errors.incrementAndGet();
            } else if (r.statusCode() == 201) {
                accepted.incrementAndGet();
            } else if (r.statusCode() == 422) {
                rejected.incrementAndGet();
            } else {
                errors.incrementAndGet();
            }
        });
    }

    private void safeCancelSome() {
        try {
            HttpResponse<String> r = http.send(
                    HttpRequest.newBuilder(URI.create(base + "/api/orders?open=true&limit=500")).build(),
                    HttpResponse.BodyHandlers.ofString());
            JsonNode open = Json.MAPPER.readTree(r.body());
            // Keep the book from growing without bound: cancel roughly a fifth of the open orders.
            for (JsonNode o : open) {
                if (ThreadLocalRandom.current().nextInt(5) == 0) {
                    http.sendAsync(HttpRequest.newBuilder(URI.create(base + "/api/orders/" + o.get("orderId").asText()))
                            .DELETE().build(), HttpResponse.BodyHandlers.discarding());
                    cancels.incrementAndGet();
                }
            }
        } catch (Exception e) {
            log.warn("Cancel sweep failed: {}", e.toString());
        }
    }

    private void stats() {
        log.info("last 10s: {} accepted, {} rejected by risk, {} cancel requests, {} errors",
                accepted.getAndSet(0), rejected.getAndSet(0), cancels.getAndSet(0), errors.getAndSet(0));
    }
}
