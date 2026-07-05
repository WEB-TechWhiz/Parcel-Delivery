class BasePublisher {
  constructor(queue, exchange) { this.queue = queue; this.exchange = exchange; }
  publish(routingKey, payload) { return this.queue.publish(this.exchange, routingKey, { ...payload, occurredAt: new Date().toISOString() }); }
}
module.exports = BasePublisher;
