class BaseConsumer {
  constructor(queue, exchange, queueName, patterns = ['#']) { Object.assign(this, { queue, exchange, queueName, patterns }); }
  async start(handler) {
    if (!this.queue.channel) await this.queue.connect();
    const channel = this.queue.channel;
    await channel.assertExchange(this.exchange, 'topic', { durable: true });
    await channel.assertQueue(this.queueName, { durable: true });
    for (const pattern of this.patterns) await channel.bindQueue(this.queueName, this.exchange, pattern);
    await channel.consume(this.queueName, async (message) => {
      if (!message) return;
      try { await handler(JSON.parse(message.content.toString()), message.fields.routingKey); channel.ack(message); }
      catch (error) { channel.nack(message, false, false); }
    });
  }
}
module.exports = BaseConsumer;
