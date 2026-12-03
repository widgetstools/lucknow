package com.lucknow.engine;

import com.lucknow.common.Clock;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Model.Liquidity;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.ReportType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;
import com.lucknow.common.Quote;
import com.lucknow.engine.OrderBook.Resting;

import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Simulated exchange. Orders match first against other client orders on the book (price-time priority),
 * and also against "street" liquidity: the bid/ask and sizes from the market data feed, standing in for
 * the rest of the market. Whichever offers the better price fills first; the book wins ties.
 * Resting orders that the street quote moves through are filled when the quote arrives.
 *
 * Self-trade prevention: an incoming order never matches a resting order of the same account; the
 * resting order is cancelled instead.
 *
 * Single-threaded, with no I/O: EngineMain feeds it, and tests can call it directly.
 */
final class MatchingEngine {
    static final double PRICE_SCALE = 10_000.0;

    private static final class Street {
        long bidTicks;
        long askTicks;
        long bidAvail;
        long askAvail;
    }

    private final Map<String, OrderBook> books = new HashMap<>();
    private final Map<String, Street> street = new HashMap<>();
    private final String execPrefix;
    private long execSeq;
    long fills;

    MatchingEngine() {
        this.execPrefix = "X" + Long.toString(System.currentTimeMillis() / 1000 % 1_000_000, 36).toUpperCase() + "-";
    }

    static long ticks(double px) {
        return Math.round(px * PRICE_SCALE);
    }

    static double px(long ticks) {
        return ticks / PRICE_SCALE;
    }

    int restingOrders() {
        return books.values().stream().mapToInt(OrderBook::size).sum();
    }

    OrderBook book(String symbol) {
        return books.computeIfAbsent(symbol, s -> new OrderBook());
    }

    void onCommand(ExchangeCommand c, Consumer<ExchangeReport> out) {
        switch (c.type()) {
            case NEW -> onNew(c, out);
            case CANCEL -> onCancel(c, out);
        }
    }

    private void onNew(ExchangeCommand c, Consumer<ExchangeReport> out) {
        if (c.qty() <= 0 || c.side() == null || c.symbol() == null) {
            out.accept(report(ReportType.REJECTED, c.orderId(), null, c.account(), c.symbol(), c.side(), 0, 0, 0,
                    null, null, "Invalid order"));
            return;
        }
        boolean market = c.orderType() == OrderType.MARKET;
        long limit = market ? (c.side() == Side.BUY ? Long.MAX_VALUE : 0) : ticks(c.limitPrice());
        Resting in = new Resting(c.orderId(), c.account(), c.side(), limit, c.qty());
        out.accept(report(ReportType.ACK, in.orderId, null, in.account, c.symbol(), in.side, 0, 0, in.leaves,
                null, null, null));

        OrderBook book = book(c.symbol());
        Street st = street.get(c.symbol());
        Side contra = in.side == Side.BUY ? Side.SELL : Side.BUY;

        while (in.leaves > 0) {
            Resting rest = book.best(contra);
            boolean bookCrosses = rest != null && crosses(in.side, in.priceTicks, rest.priceTicks);
            long streetPx = st == null ? 0 : (in.side == Side.BUY ? st.askTicks : st.bidTicks);
            long streetAvail = st == null ? 0 : (in.side == Side.BUY ? st.askAvail : st.bidAvail);
            boolean streetCrosses = streetAvail > 0 && crosses(in.side, in.priceTicks, streetPx);

            if (bookCrosses && rest.account != null && rest.account.equals(in.account)) {
                book.remove(rest.orderId);
                out.accept(report(ReportType.CANCELLED, rest.orderId, null, rest.account, c.symbol(), rest.side,
                        0, 0, 0, null, null, "Self-trade prevention: cancelled resting order"));
                continue;
            }
            boolean useBook = bookCrosses
                    && (!streetCrosses || !better(in.side, streetPx, rest.priceTicks));
            if (useBook) {
                long q = Math.min(in.leaves, rest.leaves);
                in.leaves -= q;
                rest.leaves -= q;
                fill(in, c.symbol(), q, rest.priceTicks, Liquidity.BOOK, rest.orderId, out);
                fill(rest, c.symbol(), q, rest.priceTicks, Liquidity.BOOK, in.orderId, out);
                if (rest.leaves == 0) {
                    book.popBest(contra);
                }
            } else if (streetCrosses) {
                long q = Math.min(in.leaves, streetAvail);
                in.leaves -= q;
                if (in.side == Side.BUY) {
                    st.askAvail -= q;
                } else {
                    st.bidAvail -= q;
                }
                fill(in, c.symbol(), q, streetPx, Liquidity.STREET, null, out);
            } else {
                break;
            }
        }

        if (in.leaves > 0) {
            if (market || c.tif() == TimeInForce.IOC) {
                out.accept(report(ReportType.CANCELLED, in.orderId, null, in.account, c.symbol(), in.side, 0, 0, 0,
                        null, null, market ? "Market order: no more liquidity, remainder cancelled"
                                : "IOC: unfilled remainder cancelled"));
            } else {
                book.add(in);
            }
        }
    }

    private void onCancel(ExchangeCommand c, Consumer<ExchangeReport> out) {
        Resting r = book(c.symbol()).remove(c.orderId());
        if (r == null) {
            out.accept(report(ReportType.CANCEL_REJECTED, c.orderId(), null, null, c.symbol(), null, 0, 0, 0,
                    null, null, "Order is not open on the exchange"));
        } else {
            out.accept(report(ReportType.CANCELLED, r.orderId, null, r.account, c.symbol(), r.side, 0, 0, 0,
                    null, null, "Cancelled on request"));
        }
    }

    /** New street quote: refresh available size, then fill resting orders the quote has moved through. */
    void onQuote(Quote q, Consumer<ExchangeReport> out) {
        Street st = street.computeIfAbsent(q.symbol(), s -> new Street());
        st.bidTicks = ticks(q.bid());
        st.askTicks = ticks(q.ask());
        st.bidAvail = q.bidSize();
        st.askAvail = q.askSize();

        OrderBook book = books.get(q.symbol());
        if (book == null) {
            return;
        }
        // Resting buys priced at or above the street ask, best first.
        Resting r;
        while (st.askAvail > 0 && (r = book.best(Side.BUY)) != null && r.priceTicks >= st.askTicks) {
            long fq = Math.min(r.leaves, st.askAvail);
            r.leaves -= fq;
            st.askAvail -= fq;
            fill(r, q.symbol(), fq, st.askTicks, Liquidity.STREET, null, out);
            if (r.leaves == 0) {
                book.popBest(Side.BUY);
            }
        }
        while (st.bidAvail > 0 && (r = book.best(Side.SELL)) != null && r.priceTicks <= st.bidTicks) {
            long fq = Math.min(r.leaves, st.bidAvail);
            r.leaves -= fq;
            st.bidAvail -= fq;
            fill(r, q.symbol(), fq, st.bidTicks, Liquidity.STREET, null, out);
            if (r.leaves == 0) {
                book.popBest(Side.SELL);
            }
        }
    }

    private static boolean crosses(Side side, long limit, long contraPx) {
        return side == Side.BUY ? limit >= contraPx : limit <= contraPx;
    }

    /** True if price a is strictly better than price b for an order on this side. */
    private static boolean better(Side side, long a, long b) {
        return side == Side.BUY ? a < b : a > b;
    }

    private void fill(Resting o, String symbol, long qty, long priceTicks, Liquidity liq, String contra,
                      Consumer<ExchangeReport> out) {
        fills++;
        out.accept(new ExchangeReport(ReportType.FILL, o.orderId, execPrefix + (++execSeq), o.account, symbol,
                o.side, qty, px(priceTicks), o.leaves, liq, contra, null, Clock.nowNanos()));
    }

    private static ExchangeReport report(ReportType type, String orderId, String execId, String account,
                                         String symbol, Side side, long lastQty, double lastPx, long leaves,
                                         Liquidity liq, String contra, String reason) {
        return new ExchangeReport(type, orderId, execId, account, symbol, side, lastQty, lastPx, leaves, liq,
                contra, reason, Clock.nowNanos());
    }
}
