package com.lucknow.engine;

import com.lucknow.common.Clock;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Json;
import com.lucknow.common.Kafka;
import com.lucknow.common.Quote;
import com.lucknow.common.Topics;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.function.Consumer;

/**
 * Runs the matching engine on one thread: reads commands and quotes from Kafka, writes reports back.
 * Every 10 seconds it logs throughput and the OMS-to-engine latency of the commands it processed.
 */
public final class EngineMain {
    private static final Logger log = LoggerFactory.getLogger(EngineMain.class);

    public static void main(String[] args) {
        Kafka.ensureTopics();
        KafkaProducer<String, String> producer = Kafka.producer("matching-engine");
        KafkaConsumer<String, String> consumer =
                Kafka.tailConsumer("matching-engine", Topics.EXCHANGE_COMMANDS, Topics.MD_QUOTES);
        MatchingEngine engine = new MatchingEngine();
        Consumer<ExchangeReport> out = r -> Kafka.send(producer, Topics.EXCHANGE_REPORTS, r.symbol(), r);

        Thread main = Thread.currentThread();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            consumer.wakeup();
            try {
                main.join(2000);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }));
        log.info("Matching engine running: {} + {} -> {}",
                Topics.EXCHANGE_COMMANDS, Topics.MD_QUOTES, Topics.EXCHANGE_REPORTS);

        long commands = 0, quotes = 0, lastFills = 0, latencySumNanos = 0, latencyMaxNanos = 0;
        long nextStats = System.nanoTime() + 10_000_000_000L;
        try {
            while (true) {
                for (ConsumerRecord<String, String> rec : consumer.poll(Duration.ofMillis(20))) {
                    try {
                        if (Topics.MD_QUOTES.equals(rec.topic())) {
                            engine.onQuote(Json.read(rec.value(), Quote.class), out);
                            quotes++;
                        } else {
                            ExchangeCommand c = Json.read(rec.value(), ExchangeCommand.class);
                            long lat = Clock.nowNanos() - c.tsNanos();
                            latencySumNanos += lat;
                            latencyMaxNanos = Math.max(latencyMaxNanos, lat);
                            engine.onCommand(c, out);
                            commands++;
                        }
                    } catch (RuntimeException e) {
                        log.error("Bad record on {}: {}", rec.topic(), e.getMessage());
                    }
                }
                if (System.nanoTime() >= nextStats) {
                    log.info("last 10s: {} commands, {} quotes, {} fills, {} resting | OMS->engine latency avg {} us, max {} us",
                            commands, quotes, engine.fills - lastFills, engine.restingOrders(),
                            commands == 0 ? 0 : latencySumNanos / commands / 1000, latencyMaxNanos / 1000);
                    commands = quotes = latencySumNanos = latencyMaxNanos = 0;
                    lastFills = engine.fills;
                    nextStats += 10_000_000_000L;
                }
            }
        } catch (org.apache.kafka.common.errors.WakeupException e) {
            log.info("Shutting down");
        } finally {
            consumer.close();
            producer.close();
        }
    }
}
