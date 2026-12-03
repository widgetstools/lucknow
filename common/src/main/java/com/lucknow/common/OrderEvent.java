package com.lucknow.common;

import com.lucknow.common.Model.OrderStatus;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;

/** Full snapshot of an order, published by the OMS after every change. version increases by 1 each time. */
public record OrderEvent(String orderId, String clientOrderId, String account, String symbol, Side side,
                         OrderType orderType, TimeInForce tif, long qty, double limitPrice, OrderStatus status,
                         long filledQty, long leavesQty, double avgPx, String reason, int version,
                         long createdNanos, long updatedNanos) {
}
