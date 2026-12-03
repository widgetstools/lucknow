package com.lucknow.common;

/** Kafka (Redpanda) topic names. Every topic is keyed by symbol so per-symbol order is kept. */
public final class Topics {
    /** Market data simulator -> everyone: top-of-book quotes. */
    public static final String MD_QUOTES = "md.quotes";
    /** OMS -> matching engine: NEW / CANCEL commands for orders that passed risk. */
    public static final String EXCHANGE_COMMANDS = "exchange.commands";
    /** Matching engine -> OMS: acks, fills, cancels, rejects. */
    public static final String EXCHANGE_REPORTS = "exchange.reports";
    /** OMS -> downstream: full order snapshot after every state change. */
    public static final String ORDER_EVENTS = "orders.events";
    /** OMS -> downstream: one record per fill, with account attached. */
    public static final String EXECUTIONS = "executions";

    public static final String[] ALL = {MD_QUOTES, EXCHANGE_COMMANDS, EXCHANGE_REPORTS, ORDER_EVENTS, EXECUTIONS};

    private Topics() {}
}
