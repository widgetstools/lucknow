package com.lucknow.oms;

import com.lucknow.common.Account;
import com.lucknow.common.Model.Side;

import java.util.HashMap;
import java.util.Map;

/** Cash, positions and open-order exposure for one account. Only touched on the OMS core thread. */
final class Portfolio {
    final Account account;
    double cash;
    /** Cash reserved by open buy orders. */
    double openBuyNotional;
    final Map<String, Long> positions = new HashMap<>();
    final Map<String, Long> openBuyQty = new HashMap<>();
    final Map<String, Long> openSellQty = new HashMap<>();

    Portfolio(Account account) {
        this.account = account;
        this.cash = account.startingCash();
    }

    long position(String symbol) {
        return positions.getOrDefault(symbol, 0L);
    }

    long openQty(String symbol, Side side) {
        return (side == Side.BUY ? openBuyQty : openSellQty).getOrDefault(symbol, 0L);
    }

    double buyingPower() {
        return cash - openBuyNotional;
    }

    /** Reserve exposure for a newly accepted order. */
    void reserve(Order o) {
        (o.side == Side.BUY ? openBuyQty : openSellQty).merge(o.symbol, o.qty, Long::sum);
        if (o.side == Side.BUY) {
            openBuyNotional += o.qty * o.reservePx;
        }
    }

    /** Release exposure for qty of an order that filled or was cancelled. */
    void release(Order o, long qty) {
        (o.side == Side.BUY ? openBuyQty : openSellQty).merge(o.symbol, -qty, Long::sum);
        if (o.side == Side.BUY) {
            openBuyNotional = Math.max(0, openBuyNotional - qty * o.reservePx);
        }
    }

    void book(Side side, String symbol, long qty, double price) {
        long signed = side == Side.BUY ? qty : -qty;
        positions.merge(symbol, signed, Long::sum);
        cash -= signed * price;
    }
}
