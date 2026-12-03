package com.lucknow.common;

import java.time.Instant;

public final class Clock {
    /** Wall-clock time as nanoseconds since the epoch (what Deephaven expects). */
    public static long nowNanos() {
        Instant i = Instant.now();
        return i.getEpochSecond() * 1_000_000_000L + i.getNano();
    }

    private Clock() {}
}
