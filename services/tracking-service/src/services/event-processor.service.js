// services/tracking-service/src/services/event-processor.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class EventProcessorService {
  constructor({ trackingEventRepository, eventCodeRepository, db }) {
    this.trackingEventRepository = trackingEventRepository;
    this.eventCodeRepository = eventCodeRepository;
    this.db = db;
    this.logger = new Logger('event-processor');
    
    // Event status mapping
    this.statusMap = {
      'ORDER_CREATED': 'ORDER_CONFIRMED',
      'PICKUP_SCHEDULED': 'PENDING_PICKUP',
      'PICKED_UP': 'IN_TRANSIT',
      'ARRIVED_WAREHOUSE': 'AT_WAREHOUSE',
      'SORTED': 'AT_WAREHOUSE',
      'DISPATCHED': 'IN_TRANSIT',
      'IN_TRANSIT': 'IN_TRANSIT',
      'ARRIVED_DESTINATION': 'AT_DESTINATION',
      'OUT_FOR_DELIVERY': 'OUT_FOR_DELIVERY',
      'DELIVERY_ATTEMPTED': 'DELIVERY_ATTEMPTED',
      'DELIVERED': 'DELIVERED',
      'RETURN_INITIATED': 'RETURN_INITIATED',
      'RETURNED': 'RETURNED'
    };
  }

  /**
   * Process a tracking event
   * @param {Object} event - Event data
   * @param {string} event.orderId - Order ID
   * @param {string} event.eventType - Event type
   * @param {string} event.description - Event description
   * @param {string} event.warehouseId - Warehouse ID (optional)
   * @param {Object} event.metadata - Additional metadata
   * @param {string} event.source - Source system (order, warehouse, transport, delivery)
   * @returns {Object} { success, event, timeline, notification }
   */
  async processEvent(event) {
    try {
      const {
        orderId,
        eventType,
        description,
        warehouseId,
        metadata = {},
        source
      } = event;

      // Validate event type
      const eventCode = await this.eventCodeRepository.findByCode(eventType);
      if (!eventCode) {
        throw new Error(`Unknown event type: ${eventType}`);
      }

      // Check if event already processed (deduplication)
      const existing = await this.trackingEventRepository.findByOrderAndEvent(
        orderId,
        eventType,
        metadata.timestamp || new Date()
      );

      if (existing && existing.length > 0) {
        this.logger.warn('Duplicate event detected', { orderId, eventType });
        return { success: true, duplicate: true };
      }

      // Begin transaction
      const client = await this.db.getClient();
      try {
        await client.query('BEGIN');

        // Create tracking event
        const eventData = {
          tracking_event_id: uuidv4(),
          order_id: orderId,
          event_type: eventType,
          description: description || eventCode.description,
          warehouse_id: warehouseId || null,
          occurred_at: metadata.timestamp ? new Date(metadata.timestamp) : new Date(),
          created_at: new Date()
        };

        const trackingEvent = await this.trackingEventRepository.create(eventData);

        // Update order status if applicable
        if (this.statusMap[eventType]) {
          await client.query(`
            UPDATE "order"
            SET status = $1, updated_at = NOW()
            WHERE order_id = $2
          `, [this.statusMap[eventType], orderId]);
        }

        // Check if timeline needs to be built
        const timeline = await this.buildTimeline(orderId, trackingEvent);

        // Check if notification should be triggered
        const notification = await this.checkNotificationTrigger(trackingEvent);

        await client.query('COMMIT');

        return {
          success: true,
          event: trackingEvent,
          timeline,
          notification
        };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      this.logger.error('Event processing failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Build timeline from events
   */
  async buildTimeline(orderId, newEvent) {
    try {
      // Get all events for order
      const events = await this.trackingEventRepository.findByOrderId(orderId, {
        orderBy: 'occurred_at',
        orderDir: 'ASC'
      });

      // Get current timeline
      let timeline = await this.db.query(`
        SELECT * FROM timeline WHERE order_id = $1
      `, [orderId]);

      if (timeline.rows.length === 0) {
        // Create new timeline
        const timelineData = {
          timeline_id: uuidv4(),
          order_id: orderId,
          events: [],
          created_at: new Date(),
          updated_at: new Date()
        };
        
        const result = await this.db.query(`
          INSERT INTO timeline (timeline_id, order_id, events, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING *
        `, [timelineData.timeline_id, orderId, JSON.stringify([]), new Date(), new Date()]);
        
        timeline = result.rows[0];
      } else {
        timeline = timeline.rows[0];
      }

      // Update timeline events
      const currentEvents = timeline.events || [];
      const eventObj = {
        id: newEvent.tracking_event_id,
        type: newEvent.event_type,
        description: newEvent.description,
        timestamp: newEvent.occurred_at,
        warehouseId: newEvent.warehouse_id,
        status: this.statusMap[newEvent.event_type] || 'UNKNOWN'
      };

      // Add if not already present
      const exists = currentEvents.some(e => e.id === eventObj.id);
      if (!exists) {
        currentEvents.push(eventObj);
      }

      // Sort by timestamp
      currentEvents.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

      // Update timeline
      await this.db.query(`
        UPDATE timeline
        SET events = $1, updated_at = NOW()
        WHERE order_id = $2
      `, [JSON.stringify(currentEvents), orderId]);

      return {
        orderId,
        events: currentEvents,
        count: currentEvents.length,
        lastEvent: currentEvents[currentEvents.length - 1]
      };
    } catch (error) {
      this.logger.error('Timeline build failed:', error);
      return null;
    }
  }

  /**
   * Check if notification should be triggered
   */
  async checkNotificationTrigger(event) {
    // Get event code
    const eventCode = await this.eventCodeRepository.findByCode(event.event_type);
    
    if (!eventCode || !eventCode.is_customer_visible) {
      return null;
    }

    // Get notification template
    const template = eventCode.notification_template;
    if (!template) {
      return null;
    }

    // Get order details for personalized message
    const order = await this.db.query(`
      SELECT o.*, c.full_name, c.email, c.phone
      FROM "order" o
      JOIN customer c ON o.customer_id = c.customer_id
      WHERE o.order_id = $1
    `, [event.order_id]);

    if (order.rows.length === 0) {
      return null;
    }

    // Build notification
    const notification = {
      orderId: event.order_id,
      customerId: order.rows[0].customer_id,
      customerName: order.rows[0].full_name,
      email: order.rows[0].email,
      phone: order.rows[0].phone,
      trackingNumber: order.rows[0].order_number,
      eventType: event.event_type,
      message: this.buildMessage(template, order.rows[0], event),
      channels: ['EMAIL', 'SMS']
    };

    return notification;
  }

  /**
   * Build personalized message from template
   */
  buildMessage(template, order, event) {
    let message = template;
    
    // Replace placeholders
    const replacements = {
      '{name}': order.full_name,
      '{order_number}': order.order_number,
      '{tracking_number}': order.order_number,
      '{date}': new Date(event.occurred_at).toLocaleDateString(),
      '{time}': new Date(event.occurred_at).toLocaleTimeString(),
      '{warehouse}': event.warehouse_id || 'our warehouse',
      '{status}': event.event_type.replace(/_/g, ' ').toLowerCase()
    };

    for (const [key, value] of Object.entries(replacements)) {
      message = message.replace(new RegExp(key, 'g'), value);
    }

    return message;
  }
}

module.exports = EventProcessorService;