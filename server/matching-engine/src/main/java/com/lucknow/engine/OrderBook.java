package com.lucknow.engine;

import com.lucknow.common.Model.Side;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;

/**
 * Limit order book for one symbol. Prices are integer ticks of 1/10,000 so comparisons are exact.
 * Each price level is a FIFO queue, which gives price-time priority.
 */
final class OrderBook {
    static final class Resting {
        final String orderId;
        final String account;
        final Side side;
        final long priceTicks;
        long leaves;

        Resting(String orderId, String account, Side side, long priceTicks, long leaves) {
            this.orderId = orderId;
            this.account = account;
            this.side = side;
            this.priceTicks = priceTicks;
            this.leaves = leaves;
        }
    }

    final TreeMap<Long, ArrayDeque<Resting>> bids = new TreeMap<>(Collections.reverseOrder());
    final TreeMap<Long, ArrayDeque<Resting>> asks = new TreeMap<>();
    private final Map<String, Resting> byId = new HashMap<>();

    TreeMap<Long, ArrayDeque<Resting>> side(Side side) {
        return side == Side.BUY ? bids : asks;
    }

    void add(Resting r) {
        side(r.side).computeIfAbsent(r.priceTicks, p -> new ArrayDeque<>()).addLast(r);
        byId.put(r.orderId, r);
    }

    /** Removes an order wherever it is in its queue. Returns null if it is not on the book. */
    Resting remove(String orderId) {
        Resting r = byId.remove(orderId);
        if (r == null) {
            return null;
        }
        TreeMap<Long, ArrayDeque<Resting>> book = side(r.side);
        ArrayDeque<Resting> level = book.get(r.priceTicks);
        level.remove(r);
        if (level.isEmpty()) {
            book.remove(r.priceTicks);
        }
        return r;
    }

    /** The order at the front of the best level on the given side, or null if that side is empty. */
    Resting best(Side side) {
        var e = side(side).firstEntry();
        return e == null ? null : e.getValue().peekFirst();
    }

    /** Call after reducing the front order's leaves to zero. */
    void popBest(Side side) {
        TreeMap<Long, ArrayDeque<Resting>> book = side(side);
        var e = book.firstEntry();
        Resting r = e.getValue().pollFirst();
        byId.remove(r.orderId);
        if (e.getValue().isEmpty()) {
            book.remove(e.getKey());
        }
    }

    int size() {
        return byId.size();
    }
}
