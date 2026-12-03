package com.lucknow.engine;

import com.lucknow.common.Clock;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Model.CommandType;
import com.lucknow.common.Model.Liquidity;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.ReportType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.Model.TimeInForce;
import com.lucknow.common.Quote;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MatchingEngineTest {
    private final MatchingEngine engine = new MatchingEngine();
    private final List<ExchangeReport> out = new ArrayList<>();

    private void limit(String id, String acct, Side side, long qty, double px) {
        engine.onCommand(new ExchangeCommand(CommandType.NEW, id, acct, "AAPL", side, OrderType.LIMIT,
                TimeInForce.DAY, qty, px, Clock.nowNanos()), out::add);
    }

    private void quote(double bid, double ask, long size) {
        engine.onQuote(new Quote("AAPL", bid, ask, size, size, bid, 1, Clock.nowNanos()), out::add);
    }

    private List<ExchangeReport> fills() {
        return out.stream().filter(r -> r.type() == ReportType.FILL).toList();
    }

    @Test
    void nonCrossingLimitRestsAfterAck() {
        limit("B1", "A", Side.BUY, 100, 99.00);
        assertEquals(1, out.size());
        assertEquals(ReportType.ACK, out.get(0).type());
        assertEquals(1, engine.restingOrders());
    }

    @Test
    void crossingOrdersTradeAtRestingPrice() {
        limit("S1", "A", Side.SELL, 100, 100.00);
        limit("B1", "B", Side.BUY, 100, 101.00);
        List<ExchangeReport> f = fills();
        assertEquals(2, f.size());
        assertTrue(f.stream().allMatch(r -> r.lastPx() == 100.00 && r.lastQty() == 100));
        assertTrue(f.stream().allMatch(r -> r.liquidity() == Liquidity.BOOK));
        assertEquals(0, engine.restingOrders());
    }

    @Test
    void priceTimePriorityFillsEarliestOrderAtBestPriceFirst() {
        limit("S1", "A", Side.SELL, 100, 100.10);
        limit("S2", "A", Side.SELL, 100, 100.00);
        limit("S3", "C", Side.SELL, 100, 100.00);
        limit("B1", "B", Side.BUY, 150, 100.10);
        List<String> filled = fills().stream().filter(r -> r.side() == Side.SELL).map(ExchangeReport::orderId).toList();
        assertEquals(List.of("S2", "S3"), filled);
        assertEquals(50, fills().stream().filter(r -> r.orderId().equals("S3")).findFirst().orElseThrow().lastQty());
    }

    @Test
    void partialFillLeavesRemainderOnBook() {
        limit("S1", "A", Side.SELL, 40, 100.00);
        limit("B1", "B", Side.BUY, 100, 100.00);
        ExchangeReport buyFill = fills().stream().filter(r -> r.orderId().equals("B1")).findFirst().orElseThrow();
        assertEquals(40, buyFill.lastQty());
        assertEquals(60, buyFill.leavesQty());
        assertEquals(1, engine.restingOrders());
    }

    @Test
    void marketOrderTakesStreetLiquidityAndCancelsRemainder() {
        quote(100.00, 100.05, 300);
        engine.onCommand(new ExchangeCommand(CommandType.NEW, "M1", "A", "AAPL", Side.BUY, OrderType.MARKET,
                TimeInForce.IOC, 500, 0, Clock.nowNanos()), out::add);
        List<ExchangeReport> f = fills();
        assertEquals(1, f.size());
        assertEquals(300, f.get(0).lastQty());
        assertEquals(100.05, f.get(0).lastPx());
        assertEquals(Liquidity.STREET, f.get(0).liquidity());
        assertEquals(ReportType.CANCELLED, out.get(out.size() - 1).type());
    }

    @Test
    void bookBeatsWorseStreetPrice() {
        quote(99.90, 100.20, 1000);
        limit("S1", "A", Side.SELL, 100, 100.10);
        limit("B1", "B", Side.BUY, 100, 100.50);
        ExchangeReport f = fills().stream().filter(r -> r.orderId().equals("B1")).findFirst().orElseThrow();
        assertEquals(100.10, f.lastPx());
        assertEquals(Liquidity.BOOK, f.liquidity());
    }

    @Test
    void restingOrderFillsWhenQuoteMovesThroughIt() {
        limit("B1", "A", Side.BUY, 100, 99.00);
        quote(98.90, 98.95, 500);
        ExchangeReport f = fills().get(0);
        assertEquals("B1", f.orderId());
        assertEquals(98.95, f.lastPx());
        assertEquals(0, engine.restingOrders());
    }

    @Test
    void cancelRemovesRestingOrderAndRejectsUnknown() {
        limit("B1", "A", Side.BUY, 100, 99.00);
        engine.onCommand(ExchangeCommand.cancel("B1", "AAPL"), out::add);
        engine.onCommand(ExchangeCommand.cancel("NOPE", "AAPL"), out::add);
        assertEquals(ReportType.CANCELLED, out.get(1).type());
        assertEquals(ReportType.CANCEL_REJECTED, out.get(2).type());
        assertEquals(0, engine.restingOrders());
    }

    @Test
    void selfTradeCancelsRestingOrderInsteadOfMatching() {
        limit("S1", "A", Side.SELL, 100, 100.00);
        limit("B1", "A", Side.BUY, 100, 100.00);
        assertTrue(fills().isEmpty());
        assertTrue(out.stream().anyMatch(r -> r.type() == ReportType.CANCELLED && r.orderId().equals("S1")));
        assertEquals(1, engine.restingOrders());
    }
}
