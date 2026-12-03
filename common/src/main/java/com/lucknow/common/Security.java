package com.lucknow.common;

/** A tradable instrument from the securities master. volatility is annualised, e.g. 0.30 = 30%. */
public record Security(String symbol, String name, String sector, double tickSize, int lotSize,
                       double refPrice, double volatility) {

    public boolean onTick(double price) {
        double ticks = price / tickSize;
        return Math.abs(ticks - Math.rint(ticks)) < 1e-6;
    }

    public double roundToTick(double price) {
        return Math.rint(price / tickSize) * tickSize;
    }
}
