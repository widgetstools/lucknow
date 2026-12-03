package com.lucknow.oms;

import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Quote;
import com.lucknow.common.Security;

/** Pre-trade risk checks. Returns null when the order passes, otherwise the reason to reject it. */
final class RiskChecks {
    /** How far (as a fraction) a limit price may be from the current mid before it counts as a fat finger. */
    static final double PRICE_BAND = 0.10;
    /** Buffer on market buys, so the cash reserved covers the price moving before the fill. */
    static final double MARKET_BUY_BUFFER = 1.02;

    private RiskChecks() {}

    static String check(NewOrderRequest r, Security sec, Portfolio pf, Quote quote, boolean killSwitch) {
        if (killSwitch) {
            return "Kill switch is on: all new orders are blocked";
        }
        if (r.side() == null) {
            return "side is required (BUY or SELL)";
        }
        if (pf == null) {
            return "Unknown account " + r.account();
        }
        if (sec == null) {
            return "Unknown symbol " + r.symbol();
        }
        long qty = r.quantity();
        if (qty <= 0) {
            return "qty must be positive";
        }
        if (qty % sec.lotSize() != 0) {
            return "qty must be a multiple of the lot size " + sec.lotSize();
        }
        OrderType type = r.effectiveType();
        double refPx;
        if (type == OrderType.LIMIT) {
            double px = r.price();
            if (px <= 0) {
                return "limitPrice must be positive";
            }
            if (!sec.onTick(px)) {
                return "limitPrice " + px + " is not a multiple of the tick size " + sec.tickSize();
            }
            if (quote != null) {
                double mid = quote.mid();
                if (Math.abs(px - mid) / mid > PRICE_BAND) {
                    return String.format("limitPrice %.2f is more than %.0f%% away from the market (%.2f)",
                            px, PRICE_BAND * 100, mid);
                }
            }
            refPx = px;
        } else {
            if (r.limitPrice() != null) {
                return "MARKET orders must not have a limitPrice";
            }
            if (quote == null) {
                return "No market price for " + sec.symbol() + " yet";
            }
            refPx = r.side() == Side.BUY ? quote.ask() * MARKET_BUY_BUFFER : quote.bid();
        }

        var acct = pf.account;
        if (qty > acct.maxOrderQty()) {
            return "qty " + qty + " exceeds the account's max order size " + acct.maxOrderQty();
        }
        double notional = qty * refPx;
        if (notional > acct.maxOrderNotional()) {
            return String.format("Order value %.0f exceeds the account's max order value %.0f",
                    notional, acct.maxOrderNotional());
        }
        if (r.side() == Side.BUY && notional > pf.buyingPower()) {
            return String.format("Insufficient buying power: order needs %.0f, available %.0f",
                    notional, pf.buyingPower());
        }
        long pos = pf.position(sec.symbol());
        long projected = r.side() == Side.BUY
                ? pos + pf.openQty(sec.symbol(), Side.BUY) + qty
                : pos - pf.openQty(sec.symbol(), Side.SELL) - qty;
        if (Math.abs(projected) > acct.maxPositionQty()) {
            return "Position would reach " + projected + ", over the account's limit of " + acct.maxPositionQty();
        }
        return null;
    }

    /** The price used to reserve buying power for an accepted order. */
    static double reservePrice(NewOrderRequest r, Quote quote) {
        if (r.effectiveType() == OrderType.LIMIT) {
            return r.price();
        }
        return r.side() == Side.BUY ? quote.ask() * MARKET_BUY_BUFFER : quote.bid();
    }
}
