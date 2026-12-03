package com.lucknow.oms;

import com.lucknow.common.Account;
import com.lucknow.common.Clock;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Execution;
import com.lucknow.common.Model.CommandType;
import com.lucknow.common.Model.OrderStatus;
import com.lucknow.common.OrderEvent;
import com.lucknow.common.Quote;
import com.lucknow.common.Security;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Order lifecycle, risk and positions. Not thread-safe by design: OmsMain runs every call on one
 * "core" thread, so state needs no locks and every change happens in a single, deterministic order.
 * Quotes are the exception: they live in a concurrent map written by the Kafka thread.
 */
final class OrderManager {
    private static final Logger log = LoggerFactory.getLogger(OrderManager.class);

    private final Map<String, Security> securities;
    private final Map<String, Portfolio> portfolios = new LinkedHashMap<>();
    private final Map<String, Order> orders = new HashMap<>();
    private final Map<String, Order> openOrders = new LinkedHashMap<>();
    private final Map<String, Quote> quotes = new ConcurrentHashMap<>();
    private final Outbox out;
    private final String idPrefix;
    private long nextId;
    private boolean killSwitch;

    OrderManager(Map<String, Security> securities, Map<String, Account> accounts, Outbox out) {
        this.securities = securities;
        this.out = out;
        accounts.values().forEach(a -> portfolios.put(a.accountId(), new Portfolio(a)));
        // Unique per run, so order ids never repeat across restarts.
        this.idPrefix = "O" + Long.toString(System.currentTimeMillis() / 1000 % 1_000_000, 36).toUpperCase() + "-";
    }

    // ---- commands -------------------------------------------------------------------------------

    /** Validates and accepts (or rejects) a new order. Always returns the resulting snapshot. */
    OrderEvent submit(NewOrderRequest r) {
        Order o = new Order(idPrefix + (++nextId), r);
        orders.put(o.orderId, o);
        Portfolio pf = portfolios.get(r.account());
        Quote quote = r.symbol() == null ? null : quotes.get(r.symbol());
        String reject = RiskChecks.check(r, securities.get(r.symbol()), pf, quote, killSwitch);
        if (reject != null) {
            o.reason = reject;
            o.touch(OrderStatus.REJECTED);
            OrderEvent e = o.toEvent();
            out.orderEvent(e);
            return e;
        }
        o.reservePx = RiskChecks.reservePrice(r, quote);
        pf.reserve(o);
        openOrders.put(o.orderId, o);
        o.touch(OrderStatus.PENDING_NEW);
        OrderEvent e = o.toEvent();
        out.orderEvent(e);
        out.command(new ExchangeCommand(CommandType.NEW, o.orderId, o.account, o.symbol, o.side, o.type, o.tif,
                o.qty, o.limitPrice, Clock.nowNanos()));
        return e;
    }

    /** Requests a cancel. Returns null if the order does not exist. */
    OrderEvent cancel(String orderId) {
        Order o = orders.get(orderId);
        if (o == null) {
            return null;
        }
        if (o.status.isOpen() && o.status != OrderStatus.PENDING_CANCEL) {
            o.touch(OrderStatus.PENDING_CANCEL);
            out.orderEvent(o.toEvent());
            out.command(ExchangeCommand.cancel(o.orderId, o.symbol));
        }
        return o.toEvent();
    }

    /** Turns the kill switch on or off. Turning it on also cancels every open order. */
    int setKillSwitch(boolean on) {
        killSwitch = on;
        int cancelled = 0;
        if (on) {
            for (String id : new ArrayList<>(openOrders.keySet())) {
                cancel(id);
                cancelled++;
            }
        }
        log.warn("Kill switch {}{}", on ? "ON" : "off", on ? ", cancelling " + cancelled + " open orders" : "");
        return cancelled;
    }

    boolean killSwitch() {
        return killSwitch;
    }

    // ---- events from the exchange / market --------------------------------------------------------

    void onQuote(Quote q) {
        quotes.put(q.symbol(), q);
    }

    void onReport(ExchangeReport r) {
        Order o = orders.get(r.orderId());
        if (o == null) {
            log.debug("Report for unknown order {} (probably from an earlier run)", r.orderId());
            return;
        }
        if (!o.status.isOpen()) {
            log.warn("Ignoring {} for order {} which is already {}", r.type(), o.orderId, o.status);
            return;
        }
        Portfolio pf = portfolios.get(o.account);
        switch (r.type()) {
            case ACK -> {
                if (o.status == OrderStatus.PENDING_NEW) {
                    o.touch(OrderStatus.NEW);
                    out.orderEvent(o.toEvent());
                }
            }
            case FILL -> {
                long q = Math.min(r.lastQty(), o.qty - o.filledQty);
                o.applyFill(q, r.lastPx());
                pf.release(o, q);
                pf.book(o.side, o.symbol, q, r.lastPx());
                OrderStatus next = o.filledQty == o.qty ? OrderStatus.FILLED
                        : o.status == OrderStatus.PENDING_CANCEL ? OrderStatus.PENDING_CANCEL
                        : OrderStatus.PARTIALLY_FILLED;
                o.touch(next);
                if (!next.isOpen()) {
                    openOrders.remove(o.orderId);
                }
                out.execution(new Execution(r.execId(), o.orderId, o.account, o.symbol, o.side, q, r.lastPx(),
                        r.liquidity(), r.tsNanos()));
                out.orderEvent(o.toEvent());
            }
            case CANCELLED, REJECTED -> {
                pf.release(o, o.qty - o.filledQty);
                o.reason = r.reason();
                o.touch(r.type() == com.lucknow.common.Model.ReportType.CANCELLED
                        ? OrderStatus.CANCELLED : OrderStatus.REJECTED);
                openOrders.remove(o.orderId);
                out.orderEvent(o.toEvent());
            }
            case CANCEL_REJECTED -> {
                if (o.status == OrderStatus.PENDING_CANCEL) {
                    o.reason = "Cancel rejected: " + r.reason();
                    o.touch(o.filledQty > 0 ? OrderStatus.PARTIALLY_FILLED : OrderStatus.NEW);
                    out.orderEvent(o.toEvent());
                }
            }
        }
    }

    // ---- queries --------------------------------------------------------------------------------

    OrderEvent order(String orderId) {
        Order o = orders.get(orderId);
        return o == null ? null : o.toEvent();
    }

    /** Most recent first. */
    List<OrderEvent> orders(String account, boolean openOnly, int limit) {
        Map<String, Order> src = openOnly ? openOrders : orders;
        return src.values().stream()
                .filter(o -> account == null || account.equals(o.account))
                .sorted(Comparator.comparingLong((Order o) -> o.createdNanos).reversed())
                .limit(limit)
                .map(Order::toEvent)
                .toList();
    }

    List<Map<String, Object>> accounts() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Portfolio pf : portfolios.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", pf.account.accountId());
            m.put("name", pf.account.name());
            m.put("cash", round2(pf.cash));
            m.put("openBuyNotional", round2(pf.openBuyNotional));
            m.put("buyingPower", round2(pf.buyingPower()));
            m.put("marketValue", round2(marketValue(pf)));
            m.put("equity", round2(pf.cash + marketValue(pf)));
            m.put("pnl", round2(pf.cash + marketValue(pf) - pf.account.startingCash()));
            m.put("limits", pf.account);
            out.add(m);
        }
        return out;
    }

    List<Map<String, Object>> positions(String account) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Portfolio pf : portfolios.values()) {
            if (account != null && !account.equals(pf.account.accountId())) {
                continue;
            }
            pf.positions.forEach((sym, qty) -> {
                if (qty == 0) {
                    return;
                }
                double mark = mark(sym);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("account", pf.account.accountId());
                m.put("symbol", sym);
                m.put("qty", qty);
                m.put("mark", mark);
                m.put("marketValue", round2(qty * mark));
                out.add(m);
            });
        }
        return out;
    }

    List<Quote> quotes() {
        return quotes.values().stream().sorted(Comparator.comparing(Quote::symbol)).toList();
    }

    int openOrderCount() {
        return openOrders.size();
    }

    private double marketValue(Portfolio pf) {
        double mv = 0;
        for (var e : pf.positions.entrySet()) {
            mv += e.getValue() * mark(e.getKey());
        }
        return mv;
    }

    private double mark(String symbol) {
        Quote q = quotes.get(symbol);
        return q != null ? q.mid() : securities.get(symbol).refPrice();
    }

    private static double round2(double v) {
        return Math.rint(v * 100) / 100;
    }
}
