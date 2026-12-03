package com.lucknow.common;

import com.lucknow.common.Model.CommandType;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;

/** OMS -> matching engine. For CANCEL only orderId and symbol matter. limitPrice is 0 for MARKET. */
public record ExchangeCommand(CommandType type, String orderId, String account, String symbol, Side side,
                              OrderType orderType, TimeInForce tif, long qty, double limitPrice, long tsNanos) {

    public static ExchangeCommand cancel(String orderId, String symbol) {
        return new ExchangeCommand(CommandType.CANCEL, orderId, null, symbol, null, null, null, 0, 0, Clock.nowNanos());
    }
}
