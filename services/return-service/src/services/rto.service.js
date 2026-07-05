// services/return-service/src/services/rto.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class RTOService {
  constructor({ rtoRepository, returnRepository, db }) {
    this.rtoRepository = rtoRepository;
    this.returnRepository = returnRepository;
    this.db = db;
    this.logger = new Logger('rto-service');
  }

  /**
   * Create RTO for failed delivery
   * @param {Object} params - RTO parameters
   * @param {string} params.orderId - Order ID
   * @param {string} params.reason - RTO reason
   * @param {string} params.driverId - Driver who initiated RTO
   * @param {Object} params.metadata - Additional metadata
   * @returns {Object} { success, rto, error }
   */
  async createRTO(params) {
    try {
      const { orderId, reason, driverId, metadata = {} } = params;

      // Check if order exists and is eligible for RTO
      const order = await this.db.query(`
        SELECT * FROM "order" WHERE order_id = $1
      `, [orderId]);

      if (order.rows.length === 0) {
        return {
          success: false,
          error: 'Order not found'
        };
      }

      const orderData = order.rows[0];

      // Check if RTO already exists
      const existing = await this.rtoRepository.findByOrderId(orderId);
      if (existing) {
        return {
          success: false,
          error: 'RTO already exists for this order'
        };
      }

      // Create return record
      const returnData = {
        return_id: uuidv4(),
        return_number: `RET-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        order_id: orderId,
        reason: reason || 'FAILED_DELIVERY',
        initiated_by: driverId || 'SYSTEM',
        initiated_at: new Date(),
        notes: metadata.notes || null,
        created_at: new Date(),
        updated_at: new Date()
      };

      const returnRecord = await this.returnRepository.create(returnData);

      // Create RTO record
      const rtoData = {
        rto_id: uuidv4(),
        rto_number: `RTO-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        return_id: returnRecord.return_id,
        order_id: orderId,
        origin_warehouse_id: orderData.warehouse_id,
        current_location: orderData.warehouse_id,
        status: 'INITIATED',
        reason: reason || 'FAILED_DELIVERY',
        initiated_at: new Date(),
        notes: metadata.notes || null,
        created_at: new Date(),
        updated_at: new Date()
      };

      const rto = await this.rtoRepository.create(rtoData);

      // Update order status
      await this.db.query(`
        UPDATE "order"
        SET status = 'RETURNED', updated_at = NOW()
        WHERE order_id = $1
      `, [orderId]);

      this.logger.info('RTO created', {
        orderId,
        rtoId: rto.rto_id,
        returnId: returnRecord.return_id
      });

      return {
        success: true,
        rto,
        return: returnRecord
      };
    } catch (error) {
      this.logger.error('Create RTO failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Process RTO (start return journey)
   */
  async processRTO(rtoId, details) {
    try {
      const rto = await this.rtoRepository.findById(rtoId);
      if (!rto) {
        return {
          success: false,
          error: 'RTO not found'
        };
      }

      if (rto.status !== 'INITIATED') {
        return {
          success: false,
          error: `Cannot process RTO in ${rto.status} status`
        };
      }

      // Create return tracking
      const trackingData = {
        return_tracking_id: uuidv4(),
        return_id: rto.return_id,
        current_warehouse_id: rto.origin_warehouse_id,
        status: 'IN_TRANSIT',
        event_description: 'Return journey initiated',
        occurred_at: new Date(),
        created_at: new Date()
      };

      await this.db.query(`
        INSERT INTO return_tracking (
          return_tracking_id, return_id, current_warehouse_id,
          status, event_description, occurred_at, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        trackingData.return_tracking_id,
        trackingData.return_id,
        trackingData.current_warehouse_id,
        trackingData.status,
        trackingData.event_description,
        trackingData.occurred_at,
        trackingData.created_at
      ]);

      // Update RTO
      const updated = await this.rtoRepository.update(rtoId, {
        status: 'IN_TRANSIT',
        notes: details?.notes || rto.notes
      });

      return {
        success: true,
        rto: updated,
        tracking: trackingData
      };
    } catch (error) {
      this.logger.error('Process RTO failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Complete RTO (arrived at origin warehouse)
   */
  async completeRTO(rtoId, details) {
    try {
      const rto = await this.rtoRepository.findById(rtoId);
      if (!rto) {
        return {
          success: false,
          error: 'RTO not found'
        };
      }

      if (rto.status === 'COMPLETED') {
        return {
          success: false,
          error: 'RTO already completed'
        };
      }

      // Update return tracking
      await this.db.query(`
        INSERT INTO return_tracking (
          return_tracking_id, return_id, current_warehouse_id,
          status, event_description, occurred_at, created_at
        ) VALUES (
          $1, $2, $3, 'RETURNED', $4, $5, $6
        )
      `, [
        uuidv4(),
        rto.return_id,
        rto.origin_warehouse_id,
        'Return completed - arrived at origin warehouse',
        new Date(),
        new Date()
      ]);

      // Update RTO
      const updated = await this.rtoRepository.update(rtoId, {
        status: 'COMPLETED',
        completed_at: new Date(),
        notes: details?.notes || rto.notes
      });

      // Update return
      await this.returnRepository.update(rto.return_id, {
        status: 'RETURNED',
        completed_at: new Date()
      });

      // Restock inventory (call warehouse service)
      // For now, just log it
      this.logger.info('RTO completed - inventory restock needed', {
        rtoId,
        orderId: rto.order_id,
        warehouseId: rto.origin_warehouse_id
      });

      return {
        success: true,
        rto: updated
      };
    } catch (error) {
      this.logger.error('Complete RTO failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = RTOService;