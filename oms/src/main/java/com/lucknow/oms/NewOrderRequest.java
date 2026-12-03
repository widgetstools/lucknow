package com.lucknow.oms;

import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;

/**
 * Body of POST /api/orders. type defaults to LIMIT when limitPrice is given, else MARKET.
 * tif defaults to DAY; MARKET orders are always treated as IOC.
 */
public record NewOrderRequest(String account, String symbol, Side side, OrderType type, Long qty,
                              Double limitPrice, TimeInForce tif, String clientOrderId) {

    public OrderType effectiveType() {
        if (type != null) {
            return type;
        }
        return limitPrice != null ? OrderType.LIMIT : OrderType.MARKET;
    }

    public TimeInForce effectiveTif() {
        if (effectiveType() == OrderType.MARKET) {
            return TimeInForce.IOC;
        }
        return tif != null ? tif : TimeInForce.DAY;
    }

    public long quantity() {
        return qty == null ? 0 : qty;
    }

    public double price() {
        return limitPrice == null ? 0 : limitPrice;
    }
}
