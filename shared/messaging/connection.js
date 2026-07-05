const amqp = require('amqplib');

class MessageQueue {
  constructor(url = process.env.RABBITMQ_URL || 'amqp://localhost') { this.url = url; this.connection = null; this.channel = null; }
  async connect() { this.connection = await amqp.connect(this.url); this.channel = await this.connection.createChannel(); return this; }
  async publish(exchange, routingKey, message) { if (!this.channel) await this.connect(); await this.channel.assertExchange(exchange, 'topic', { durable: true }); return this.channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(message)), { persistent: true, contentType: 'application/json' }); }
  async close() { if (this.channel) await this.channel.close(); if (this.connection) await this.connection.close(); }
}

module.exports = MessageQueue;
