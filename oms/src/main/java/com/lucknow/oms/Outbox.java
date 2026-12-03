package com.lucknow.oms;

import com.lucknow.common.ExchangeCommand;
import com.lucknow.common.Execution;
import com.lucknow.common.OrderEvent;

/** Where the OMS sends what it produces. Kafka (and MongoDB) in production, a list in tests. */
interface Outbox {
    void command(ExchangeCommand cmd);

    void orderEvent(OrderEvent event);

    void execution(Execution exec);
}
