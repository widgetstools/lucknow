package com.lucknow.common;

/** Top-of-book quote for one symbol. */
public record Quote(String symbol, double bid, double ask, long bidSize, long askSize, double last,
                    long seq, long tsNanos) {

    public double mid() {
        return (bid + ask) / 2.0;
    }
}
