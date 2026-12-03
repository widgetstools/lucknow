package com.lucknow.common;

/** Enums shared by every service. */
public final class Model {
    public enum Side { BUY, SELL }

    public enum OrderType { MARKET, LIMIT }

    /** DAY rests until cancelled; IOC fills what it can immediately and cancels the rest. */
    public enum TimeInForce { DAY, IOC }

    public enum OrderStatus {
        PENDING_NEW, NEW, PARTIALLY_FILLED, FILLED, PENDING_CANCEL, CANCELLED, REJECTED;

        public boolean isOpen() {
            return this == PENDING_NEW || this == NEW || this == PARTIALLY_FILLED || this == PENDING_CANCEL;
        }
    }

    public enum CommandType { NEW, CANCEL }

    public enum ReportType { ACK, FILL, CANCELLED, REJECTED, CANCEL_REJECTED }

    /** BOOK = matched another client order; STREET = filled against simulated market liquidity. */
    public enum Liquidity { BOOK, STREET }

    private Model() {}
}
