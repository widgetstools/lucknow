package com.lucknow.common;

import com.lucknow.common.Model.Liquidity;
import com.lucknow.common.Model.ReportType;
import com.lucknow.common.Model.Side;

/**
 * Matching engine -> OMS. For FILL, lastQty/lastPx describe the fill and leavesQty what is still open.
 * contraOrderId is set when the fill matched another client order on the book.
 */
public record ExchangeReport(ReportType type, String orderId, String execId, String account, String symbol,
                             Side side, long lastQty, double lastPx, long leavesQty, Liquidity liquidity,
                             String contraOrderId, String reason, long tsNanos) {
}
