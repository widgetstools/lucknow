package com.lucknow.oms;

import com.lucknow.common.Account;
import com.lucknow.common.Clock;
import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.ExchangeReport;
import com.lucknow.common.Execution;
import com.lucknow.common.Model.CommandType;
import com.lucknow.common.Model.Liquidity;
import com.lucknow.common.Model.OrderStatus;
import com.lucknow.common.Model.OrderType;
import com.lucknow.common.Model.ReportType;
import com.lucknow.common.Model.Side;
import com.lucknow.common.OrderEvent;
import com.lucknow.common.Quote;
import com.lucknow.common.Security;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OrderManagerTest {
    private final List<ExchangeCommand> commands = new ArrayList<>();
    private final List<OrderEvent> events = new ArrayList<>();
    private final List<Execution> executions = new ArrayList<>();
    private OrderManager oms;

    @BeforeEach
    void setUp() {
        Security aapl = new Security("AAPL", "Apple", "Tech", 0.01, 1, 100.0, 0.3);
        Account acct = new Account("ACC", "Test", 100_000, 1_000, 50_000, 2_000);
        oms = new OrderManager(Map.of("AAPL", aapl), Map.of("ACC", acct), new Outbox() {
            public void command(ExchangeCommand c) { commands.add(c); }
            public void orderEvent(OrderEvent e) { events.add(e); }
            public void execution(Execution x) { executions.add(x); }
        });
        oms.onQuote(new Quote("AAPL", 99.99, 100.01, 500, 500, 100.0, 1, Clock.nowNanos()));
    }

    private static NewOrderRequest buy(long qty, Double px) {
        return new NewOrderRequest("ACC", "AAPL", Side.BUY, null, qty, px, null, null);
    }

    private static ExchangeReport report(ReportType t, String id, long qty, double px, long leaves) {
        return new ExchangeReport(t, id, "X" + qty, "ACC", "AAPL", Side.BUY, qty, px, leaves,
                Liquidity.STREET, null, t == ReportType.CANCELLED ? "test" : null, Clock.nowNanos());
    }

    @Test
    void acceptedOrderIsRoutedToExchange() {
        OrderEvent e = oms.submit(buy(100, 100.00));
        assertEquals(OrderStatus.PENDING_NEW, e.status());
        assertEquals(OrderType.LIMIT, e.orderType());
        assertEquals(1, commands.size());
        assertEquals(CommandType.NEW, commands.get(0).type());
    }

    @Test
    void fatFingerPriceIsRejected() {
        OrderEvent e = oms.submit(buy(10, 150.00));
        assertEquals(OrderStatus.REJECTED, e.status());
        assertTrue(e.reason().contains("away from the market"), e.reason());
        assertTrue(commands.isEmpty());
    }

    @Test
    void orderValueAndBuyingPowerLimitsApply() {
        assertTrue(oms.submit(buy(600, 100.00)).reason().contains("max order value"));
        // Cash is 100k: two 45k buys fit, a third does not, because open orders reserve buying power.
        assertEquals(OrderStatus.PENDING_NEW, oms.submit(buy(450, 100.00)).status());
        assertEquals(OrderStatus.PENDING_NEW, oms.submit(buy(450, 100.00)).status());
        OrderEvent third = oms.submit(buy(450, 100.00));
        assertTrue(third.reason().contains("buying power"), third.reason());
    }

    @Test
    void fillsUpdateOrderAndPosition() {
        String id = oms.submit(buy(100, 100.00)).orderId();
        oms.onReport(report(ReportType.ACK, id, 0, 0, 100));
        oms.onReport(report(ReportType.FILL, id, 40, 99.50, 60));
        assertEquals(OrderStatus.PARTIALLY_FILLED, oms.order(id).status());
        oms.onReport(report(ReportType.FILL, id, 60, 100.00, 0));
        OrderEvent done = oms.order(id);
        assertEquals(OrderStatus.FILLED, done.status());
        assertEquals(99.8, done.avgPx(), 1e-9);
        assertEquals(2, executions.size());
        assertEquals(100L, oms.positions("ACC").get(0).get("qty"));
        assertEquals(0, oms.openOrderCount());
    }

    @Test
    void killSwitchCancelsOpenOrdersAndBlocksNewOnes() {
        String id = oms.submit(buy(100, 99.00)).orderId();
        oms.setKillSwitch(true);
        assertEquals(OrderStatus.PENDING_CANCEL, oms.order(id).status());
        assertEquals(CommandType.CANCEL, commands.get(commands.size() - 1).type());
        assertTrue(oms.submit(buy(1, 99.00)).reason().contains("Kill switch"));
        oms.onReport(report(ReportType.CANCELLED, id, 0, 0, 0));
        assertEquals(OrderStatus.CANCELLED, oms.order(id).status());
        assertNotNull(oms.order(id).reason());
    }
}
