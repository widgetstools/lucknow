package com.lucknow.common;

import com.lucknow.common.Model.Liquidity;
import com.lucknow.common.Model.Side;

/** One fill, as booked by the OMS. */
public record Execution(String execId, String orderId, String account, String symbol, Side side, long qty,
                        double price, Liquidity liquidity, long tsNanos) {
}
