// services/tracking-service/src/controllers/event.controller.js

class EventController {
  constructor({
    trackingEventRepository,
    eventCodeRepository,
    eventProcessor,
    notificationTrigger,
    db
  }) {
    this.trackingEventRepository = trackingEventRepository;
    this.eventCodeRepository = eventCodeRepository;
    this.eventProcessor = eventProcessor;
    this.notificationTrigger = notificationTrigger;
    this.db = db;
  }

  /**
   * Ingest a single tracking event
   */
  async ingestEvent(req, res) {
    try {
      const event = req.body;

      // Validate required fields
      if (!event.orderId || !event.eventType) {
        return res.status(400).json({
          success: false,
          error: 'orderId and eventType are required'
        });
      }

      // Process event
      const result = await this.eventProcessor.processEvent(event);

      if (!result.success) {
        return res.status(400).json({
          success: false,
          error: result.error
        });
      }

      // Trigger notification if needed
      if (result.notification) {
        // This would call notification service
        // For now, just log it
        console.log('Notification triggered:', result.notification);
      }

      res.status(201).json({
        success: true,
        data: {
          event: result.event,
          timeline: result.timeline
        },
        message: 'Event ingested successfully'
      });
    } catch (error) {
      console.error('Ingest event error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to ingest event'
      });
    }
  }

  /**
   * Ingest bulk events
   */
  async ingestBulkEvents(req, res) {
    try {
      const { events } = req.body;

      if (!events || !Array.isArray(events) || events.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'events array is required'
        });
      }

      const results = [];
      const errors = [];

      for (const event of events) {
        try {
          const result = await this.eventProcessor.processEvent(event);
          if (result.success) {
            results.push(result);
          } else {
            errors.push({
              event,
              error: result.error
            });
          }
        } catch (error) {
          errors.push({
            event,
            error: error.message
          });
        }
      }

      res.status(201).json({
        success: true,
        data: {
          processed: results.length,
          failed: errors.length,
          results,
          errors: errors.length > 0 ? errors : undefined
        },
        message: `Processed ${results.length} events, ${errors.length} failed`
      });
    } catch (error) {
      console.error('Bulk ingest error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to ingest events'
      });
    }
  }

  /**
   * List event codes
   */
  async listEventCodes(req, res) {
    try {
      const codes = await this.eventCodeRepository.findAll(
        { is_active: true },
        { orderBy: 'code' }
      );

      res.json({
        success: true,
        data: codes
      });
    } catch (error) {
      console.error('List event codes error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list event codes'
      });
    }
  }

  /**
   * Create event code
   */
  async createEventCode(req, res) {
    try {
      const { code, description, isCustomerVisible, notificationTemplate } = req.body;

      if (!code || !description) {
        return res.status(400).json({
          success: false,
          error: 'code and description are required'
        });
      }

      // Check if code exists
      const existing = await this.eventCodeRepository.findByCode(code);
      if (existing) {
        return res.status(409).json({
          success: false,
          error: 'Event code already exists'
        });
      }

      const eventCode = await this.eventCodeRepository.create({
        code,
        description,
        is_customer_visible: isCustomerVisible !== undefined ? isCustomerVisible : true,
        notification_template: notificationTemplate || null,
        created_at: new Date(),
        updated_at: new Date()
      });

      res.status(201).json({
        success: true,
        data: eventCode,
        message: 'Event code created successfully'
      });
    } catch (error) {
      console.error('Create event code error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create event code'
      });
    }
  }
}

module.exports = EventController;