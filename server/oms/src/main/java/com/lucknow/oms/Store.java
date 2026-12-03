package com.lucknow.oms;

import com.lucknow.common.Execution;
import com.lucknow.common.Json;
import com.lucknow.common.OrderEvent;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.ReplaceOptions;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Writes orders and executions to MongoDB on its own thread, so the database never slows the OMS core.
 * Orders are upserted (one document per order, latest state); executions are appended.
 */
final class Store implements AutoCloseable {
    private static final Logger log = LoggerFactory.getLogger(Store.class);
    private static final ReplaceOptions UPSERT = new ReplaceOptions().upsert(true);

    private final MongoCollection<Document> orders;
    private final MongoCollection<Document> executions;
    private final ExecutorService writer = Executors.newSingleThreadExecutor(r -> new Thread(r, "mongo-writer"));

    Store(MongoDatabase db) {
        this.orders = db.getCollection("orders");
        this.executions = db.getCollection("executions");
    }

    void saveOrder(OrderEvent e) {
        writer.execute(() -> {
            try {
                Document d = Document.parse(Json.write(e)).append("_id", e.orderId());
                orders.replaceOne(Filters.eq("_id", e.orderId()), d, UPSERT);
            } catch (RuntimeException ex) {
                log.error("Saving order {} failed", e.orderId(), ex);
            }
        });
    }

    void saveExecution(Execution x) {
        writer.execute(() -> {
            try {
                executions.insertOne(Document.parse(Json.write(x)).append("_id", x.execId()));
            } catch (RuntimeException ex) {
                log.error("Saving execution {} failed", x.execId(), ex);
            }
        });
    }

    @Override
    public void close() {
        writer.shutdown();
    }
}
