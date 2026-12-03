package com.lucknow.oms;

import com.lucknow.common.Clock;
import com.lucknow.common.Model.OrderStatus;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;
import com.lucknow.common.OrderEvent;

/** Mutable order state. Only touched on the OMS core thread. */
final class Order {
    final String orderId;
    final String clientOrderId;
    final String account;
    final String symbol;
    final Side side;
    final OrderType type;
    final TimeInForce tif;
    final long qty;
    final double limitPrice;
    final long createdNanos;
    /** Price used to reserve buying power while the order is open. */
    double reservePx;

    OrderStatus status;
    long filledQty;
    double avgPx;
    String reason;
    int version;
    long updatedNanos;

    Order(String orderId, NewOrderRequest r) {
        this.orderId = orderId;
        this.clientOrderId = r.clientOrderId();
        this.account = r.account();
        this.symbol = r.symbol();
        this.side = r.side();
        this.type = r.effectiveType();
        this.tif = r.effectiveTif();
        this.qty = r.quantity();
        this.limitPrice = r.price();
        this.createdNanos = Clock.nowNanos();
        this.updatedNanos = createdNanos;
        this.status = OrderStatus.PENDING_NEW;
    }

    long leavesQty() {
        return status.isOpen() ? qty - filledQty : 0;
    }

    void applyFill(long lastQty, double lastPx) {
        double notional = avgPx * filledQty + lastPx * lastQty;
        filledQty += lastQty;
        avgPx = notional / filledQty;
    }

    void touch(OrderStatus newStatus) {
        status = newStatus;
        version++;
        updatedNanos = Clock.nowNanos();
    }

    OrderEvent toEvent() {
        return new OrderEvent(orderId, clientOrderId, account, symbol, side, type, tif, qty, limitPrice, status,
                filledQty, leavesQty(), Math.rint(avgPx * 10_000) / 10_000, reason, version,
                createdNanos, updatedNanos);
    }
}
