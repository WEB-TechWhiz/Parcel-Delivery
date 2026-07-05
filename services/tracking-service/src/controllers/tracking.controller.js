// services/tracking-service/src/controllers/tracking.controller.js
const { PIIMasker } = require('../../../../shared');

class TrackingController {
  constructor({ trackingEventRepository, timelineRepository, timelineService, db }) {
    this.trackingEventRepository = trackingEventRepository;
    this.timelineRepository = timelineRepository;
    this.timelineService = timelineService;
    this.db = db;
    this.piiMasker = PIIMasker;
  }

  /**
   * Get tracking by tracking number (public)
   */
  async getTrackingByNumber(req, res) {
    try {
      const { trackingNumber } = req.params;

      // Get order by tracking number
      const order = await this.db.query(`
        SELECT o.*, c.full_name, c.phone, c.email
        FROM "order" o
        JOIN customer c ON o.customer_id = c.customer_id
        WHERE o.order_number = $1
      `, [trackingNumber]);

      if (order.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      const orderData = order.rows[0];

      // Get tracking events
      const events = await this.trackingEventRepository.findByOrderId(
        orderData.order_id,
        { orderBy: 'occurred_at', orderDir: 'DESC' }
      );

      // Get timeline
      const timeline = await this.timelineRepository.findByOrderId(orderData.order_id);

      // Mask PII for public view
      const maskedOrder = this.piiMasker.maskData(
        orderData,
        'limited'
      );

      res.json({
        success: true,
        data: {
          trackingNumber: trackingNumber,
          order: maskedOrder,
          status: orderData.status,
          estimatedDelivery: orderData.expected_delivery,
          events: events,
          timeline: timeline?.events || [],
          lastUpdate: events.length > 0 ? events[0].occurred_at : null
        }
      });
    } catch (error) {
      console.error('Get tracking error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get tracking information'
      });
    }
  }

  /**
   * Get live tracking (with WebSocket info)
   */
  async getLiveTracking(req, res) {
    try {
      const { trackingNumber } = req.params;

      // Get order
      const order = await this.db.query(`
        SELECT * FROM "order" WHERE order_number = $1
      `, [trackingNumber]);

      if (order.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      const orderData = order.rows[0];

      // Get current driver location if out for delivery
      let driverLocation = null;
      if (orderData.status === 'OUT_FOR_DELIVERY') {
        const location = await this.db.query(`
          SELECT * FROM driver_location
          WHERE order_id = $1
          ORDER BY updated_at DESC
          LIMIT 1
        `, [orderData.order_id]);
        
        if (location.rows.length > 0) {
          driverLocation = location.rows[0];
        }
      }

      res.json({
        success: true,
        data: {
          trackingNumber: trackingNumber,
          status: orderData.status,
          estimatedDelivery: orderData.expected_delivery,
          driverLocation: driverLocation,
          websocket: {
            enabled: true,
            path: '/socket.io/',
            namespace: '/'
          }
        }
      });
    } catch (error) {
      console.error('Get live tracking error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get live tracking'
      });
    }
  }

  /**
   * Get tracking events
   */
  async getTrackingEvents(req, res) {
    try {
      const { trackingNumber } = req.params;
      const { limit = 50, offset = 0 } = req.query;

      // Get order
      const order = await this.db.query(`
        SELECT * FROM "order" WHERE order_number = $1
      `, [trackingNumber]);

      if (order.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      const events = await this.trackingEventRepository.findByOrderId(
        order.rows[0].order_id,
        {
          orderBy: 'occurred_at',
          orderDir: 'DESC',
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      );

      const total = await this.trackingEventRepository.countByOrderId(
        order.rows[0].order_id
      );

      res.json({
        success: true,
        data: {
          events,
          pagination: {
            total,
            limit: parseInt(limit),
            offset: parseInt(offset),
            pages: Math.ceil(total / parseInt(limit))
          }
        }
      });
    } catch (error) {
      console.error('Get tracking events error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get tracking events'
      });
    }
  }

  /**
   * List orders with tracking (admin)
   */
  async listOrdersWithTracking(req, res) {
    try {
      const {
        page = 1,
        limit = 20,
        status,
        dateFrom,
        dateTo,
        search
      } = req.query;

      let query = `
        SELECT o.*, 
               COUNT(te.tracking_event_id) as event_count,
               MAX(te.occurred_at) as last_event_at
        FROM "order" o
        LEFT JOIN tracking_event te ON o.order_id = te.order_id
        WHERE 1=1
      `;

      const params = [];
      let paramIndex = 1;

      if (status) {
        query += ` AND o.status = $${paramIndex}`;
        params.push(status);
        paramIndex++;
      }

      if (dateFrom) {
        query += ` AND o.created_at >= $${paramIndex}`;
        params.push(dateFrom);
        paramIndex++;
      }

      if (dateTo) {
        query += ` AND o.created_at <= $${paramIndex}`;
        params.push(dateTo);
        paramIndex++;
      }

      if (search) {
        query += ` AND (o.order_number ILIKE $${paramIndex} OR o.recipient_name ILIKE $${paramIndex})`;
        params.push(`%${search}%`);
        paramIndex++;
      }

      query += ` GROUP BY o.order_id ORDER BY o.created_at DESC`;

      // Pagination
      const offset = (parseInt(page) - 1) * parseInt(limit);
      query += ` LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
      params.push(parseInt(limit), offset);

      const result = await this.db.query(query, params);

      // Get total count
      const countQuery = `
        SELECT COUNT(*) as total
        FROM "order" o
        ${status ? `WHERE status = $1` : ''}
      `;
      const countResult = await this.db.query(
        countQuery,
        status ? [status] : []
      );

      res.json({
        success: true,
        data: {
          orders: result.rows,
          pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            total: parseInt(countResult.rows[0].total),
            pages: Math.ceil(parseInt(countResult.rows[0].total) / parseInt(limit))
          }
        }
      });
    } catch (error) {
      console.error('List orders with tracking error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list orders'
      });
    }
  }

  /**
   * Get tracking analytics
   */
  async getTrackingAnalytics(req, res) {
    try {
      const { dateFrom, dateTo } = req.query;

      // Get event distribution
      const eventDistribution = await this.db.query(`
        SELECT event_type, COUNT(*) as count
        FROM tracking_event
        WHERE occurred_at >= $1 AND occurred_at <= $2
        GROUP BY event_type
        ORDER BY count DESC
      `, [dateFrom || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), dateTo || new Date()]);

      // Get daily event count
      const dailyEvents = await this.db.query(`
        SELECT DATE(occurred_at) as date, COUNT(*) as count
        FROM tracking_event
        WHERE occurred_at >= $1 AND occurred_at <= $2
        GROUP BY DATE(occurred_at)
        ORDER BY date ASC
      `, [dateFrom || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), dateTo || new Date()]);

      // Get average events per order
      const avgEvents = await this.db.query(`
        SELECT AVG(event_count) as avg_events
        FROM (
          SELECT order_id, COUNT(*) as event_count
          FROM tracking_event
          GROUP BY order_id
        ) as subquery
      `);

      res.json({
        success: true,
        data: {
          eventDistribution: eventDistribution.rows,
          dailyEvents: dailyEvents.rows,
          averageEventsPerOrder: parseFloat(avgEvents.rows[0].avg_events) || 0,
          period: {
            from: dateFrom || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            to: dateTo || new Date()
          }
        }
      });
    } catch (error) {
      console.error('Get tracking analytics error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get analytics'
      });
    }
  }
}

module.exports = TrackingController;