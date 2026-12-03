package com.lucknow.common;

/** A trading account with its starting cash and risk limits. */
public record Account(String accountId, String name, double startingCash, long maxOrderQty,
                      double maxOrderNotional, long maxPositionQty) {
}
