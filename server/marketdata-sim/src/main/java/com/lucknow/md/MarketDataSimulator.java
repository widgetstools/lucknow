package com.lucknow.md;

import com.lucknow.common.Clock;
import com.lucknow.common.Env;
import com.lucknow.common.Kafka;
import com.lucknow.common.Quote;
import com.lucknow.common.RefData;
import com.lucknow.common.Security;
import com.lucknow.common.Topics;
import com.mongodb.client.MongoClient;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Publishes top-of-book quotes for every security on a fixed tick, moving each price as a random walk
 * (geometric Brownian motion) scaled by the security's volatility.
 *
 * TICK_MS     how often every symbol gets a new quote (default 100 ms)
 * TIME_SCALE  seconds of simulated market time per real second (default 300, so prices move visibly)
 */
public final class MarketDataSimulator {
    private static final Logger log = LoggerFactory.getLogger(MarketDataSimulator.class);
    private static final double TRADING_SECONDS_PER_YEAR = 252 * 6.5 * 3600;

    private final List<SymbolState> states = new ArrayList<>();
    private final KafkaProducer<String, String> producer;
    private final SplittableRandom random = new SplittableRandom();
    private final double tickSigmaFactor;
    private long seq;

    MarketDataSimulator(Map<String, Security> securities, KafkaProducer<String, String> producer,
                        int tickMs, double timeScale) {
        this.producer = producer;
        double simulatedSecondsPerTick = tickMs / 1000.0 * timeScale;
        this.tickSigmaFactor = Math.sqrt(simulatedSecondsPerTick / TRADING_SECONDS_PER_YEAR);
        for (Security s : securities.values()) {
            states.add(new SymbolState(s, s.refPrice()));
        }
    }

    void tick() {
        long now = Clock.nowNanos();
        for (SymbolState st : states) {
            Security s = st.security;
            double sigma = s.volatility() * tickSigmaFactor;
            st.mid *= Math.exp(sigma * random.nextGaussian() - 0.5 * sigma * sigma);

            double half = Math.max(s.tickSize(), st.mid * 0.0002);
            double bid = s.roundToTick(st.mid - half);
            double ask = s.roundToTick(st.mid + half);
            if (ask <= bid) {
                ask = bid + s.tickSize();
            }
            // Occasionally print a trade at the bid or ask so "last" moves too.
            if (random.nextInt(4) == 0) {
                st.last = random.nextBoolean() ? bid : ask;
            }
            long bidSize = lots(s);
            long askSize = lots(s);
            Quote q = new Quote(s.symbol(), round(bid), round(ask), bidSize, askSize, round(st.last), ++seq, now);
            Kafka.send(producer, Topics.MD_QUOTES, s.symbol(), q);
        }
    }

    private long lots(Security s) {
        return (long) (1 + random.nextInt(20)) * 100 * s.lotSize();
    }

    private static double round(double px) {
        return Math.rint(px * 10_000) / 10_000;
    }

    private static final class SymbolState {
        final Security security;
        double mid;
        double last;

        SymbolState(Security security, double mid) {
            this.security = security;
            this.mid = mid;
            this.last = mid;
        }
    }

    public static void main(String[] args) {
        int tickMs = Env.integer("TICK_MS", 100);
        double timeScale = Env.dbl("TIME_SCALE", 300);

        Map<String, Security> securities;
        try (MongoClient mongo = RefData.client()) {
            RefData ref = new RefData(mongo.getDatabase(Env.mongoDb()));
            ref.seed();
            securities = ref.securities();
        }

        Kafka.ensureTopics();
        KafkaProducer<String, String> producer = Kafka.producer("marketdata-sim");
        MarketDataSimulator sim = new MarketDataSimulator(securities, producer, tickMs, timeScale);

        ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(r -> new Thread(r, "md-tick"));
        timer.scheduleAtFixedRate(() -> {
            try {
                sim.tick();
            } catch (RuntimeException e) {
                log.error("Tick failed", e);
            }
        }, 0, tickMs, TimeUnit.MILLISECONDS);

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            timer.shutdown();
            producer.close();
        }));
        log.info("Publishing {} symbols every {} ms to {} (time scale {}x)",
                securities.size(), tickMs, Topics.MD_QUOTES, timeScale);
    }
}
