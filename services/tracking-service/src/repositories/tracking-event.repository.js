// services/tracking-service/src/repositories/tracking-event.repository.js
const { BaseRepository } = require('../../../../shared');

class TrackingEventRepository extends BaseRepository {
  constructor(db) {
    super('tracking_event', db);
  }

  getPrimaryKey() {
    return 'tracking_event_id';
  }

  async findByOrderId(orderId, options = {}) {
    let query = `
      SELECT te.*, ec.description, ec.is_customer_visible
      FROM ${this.tableName} te
      LEFT JOIN event_codes ec ON te.event_type = ec.code
      WHERE te.order_id = $1
    `;

    const values = [orderId];

    if (options.orderBy) {
      query += ` ORDER BY te.${options.orderBy} ${options.orderDir || 'ASC'}`;
    }

    if (options.limit) {
      const offset = options.offset || 0;
      query += ` LIMIT $${values.length + 1} OFFSET $${values.length + 2}`;
      values.push(options.limit, offset);
    }

    const result = await this.db.query(query, values);
    return result.rows;
  }

  async countByOrderId(orderId) {
    const query = `SELECT COUNT(*) FROM ${this.tableName} WHERE order_id = $1`;
    const result = await this.db.query(query, [orderId]);
    return parseInt(result.rows[0].count);
  }

  async findByOrderAndEvent(orderId, eventType, timestamp) {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE order_id = $1 
      AND event_type = $2 
      AND occurred_at = $3
    `;
    const result = await this.db.query(query, [orderId, eventType, timestamp]);
    return result.rows;
  }

  async findLatestByOrderId(orderId) {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE order_id = $1
      ORDER BY occurred_at DESC
      LIMIT 1
    `;
    const result = await this.db.query(query, [orderId]);
    return result.rows[0] || null;
  }

  async findEventsBetween(orderId, fromDate, toDate) {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE order_id = $1
      AND occurred_at BETWEEN $2 AND $3
      ORDER BY occurred_at ASC
    `;
    const result = await this.db.query(query, [orderId, fromDate, toDate]);
    return result.rows;
  }

  async findEventsByType(eventType, fromDate, toDate) {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE event_type = $1
      AND occurred_at BETWEEN $2 AND $3
      ORDER BY occurred_at DESC
    `;
    const result = await this.db.query(query, [eventType, fromDate, toDate]);
    return result.rows;
  }

  async getEventStats(fromDate, toDate) {
    const query = `
      SELECT 
        COUNT(*) as total_events,
        COUNT(DISTINCT order_id) as unique_orders,
        event_type,
        COUNT(*) as event_count
      FROM ${this.tableName}
      WHERE occurred_at BETWEEN $1 AND $2
      GROUP BY event_type
      ORDER BY event_count DESC
    `;
    const result = await this.db.query(query, [fromDate, toDate]);
    return result.rows;
  }
}

module.exports = TrackingEventRepository;