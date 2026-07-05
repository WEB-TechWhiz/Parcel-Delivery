// services/analytics-service/src/services/aggregation.service.js
const { Logger } = require('../../../../shared');

class AggregationService {
  constructor({ analyticsRepository, db }) {
    this.analyticsRepository = analyticsRepository;
    this.db = db;
    this.logger = new Logger('aggregation-service');
  }

  /**
   * Aggregate daily order metrics
   */
  async aggregateDailyOrders(date) {
    try {
      const targetDate = date || new Date();
      const dateStr = targetDate.toISOString().split('T')[0];

      // Get order metrics for the day
      const orders = await this.db.query(`
        SELECT 
          COUNT(*) as total_orders,
          COUNT(*) FILTER (WHERE status = 'DELIVERED') as delivered_orders,
          COUNT(*) FILTER (WHERE status = 'FAILED_DELIVERY') as failed_orders,
          COUNT(*) FILTER (WHERE status = 'RETURNED') as returned_orders,
          COUNT(*) FILTER (WHERE status = 'CANCELLED') as cancelled_orders,
          AVG(EXTRACT(EPOCH FROM (updated_at - created_at))) / 3600 as avg_completion_hours,
          SUM(declared_value) as total_value,
          SUM(shipping_fee) as total_shipping_fee,
          COUNT(*) FILTER (WHERE is_cod = true) as cod_orders,
          SUM(cod_amount) FILTER (WHERE is_cod = true) as total_cod_amount
        FROM "order"
        WHERE DATE(created_at) = $1
      `, [dateStr]);

      const metrics = orders.rows[0] || {};

      // Get delivery metrics
      const delivery = await this.db.query(`
        SELECT 
          COUNT(*) as total_attempts,
          COUNT(*) FILTER (WHERE result = 'SUCCESS') as successful_attempts,
          COUNT(*) FILTER (WHERE result != 'SUCCESS') as failed_attempts,
          AVG(EXTRACT(EPOCH FROM (attempted_at - created_at))) / 3600 as avg_delivery_hours
        FROM delivery_attempt da
        JOIN delivery_task dt ON da.delivery_task_id = dt.delivery_task_id
        WHERE DATE(dt.created_at) = $1
      `, [dateStr]);

      const deliveryMetrics = delivery.rows[0] || {};

      // Save aggregation
      const summaryData = {
        summary_id: require('uuid').v4(),
        summary_date: dateStr,
        summary_type: 'DAILY',
        metrics: {
          orders: {
            total: parseInt(metrics.total_orders) || 0,
            delivered: parseInt(metrics.delivered_orders) || 0,
            failed: parseInt(metrics.failed_orders) || 0,
            returned: parseInt(metrics.returned_orders) || 0,
            cancelled: parseInt(metrics.cancelled_orders) || 0,
            avgCompletionHours: parseFloat(metrics.avg_completion_hours) || 0,
            totalValue: parseFloat(metrics.total_value) || 0,
            totalShippingFee: parseFloat(metrics.total_shipping_fee) || 0,
            codOrders: parseInt(metrics.cod_orders) || 0,
            totalCodAmount: parseFloat(metrics.total_cod_amount) || 0
          },
          delivery: {
            totalAttempts: parseInt(deliveryMetrics.total_attempts) || 0,
            successful: parseInt(deliveryMetrics.successful_attempts) || 0,
            failed: parseInt(deliveryMetrics.failed_attempts) || 0,
            avgDeliveryHours: parseFloat(deliveryMetrics.avg_delivery_hours) || 0
          }
        },
        created_at: new Date()
      };

      await this.analyticsRepository.createDailySummary(summaryData);

      return {
        success: true,
        date: dateStr,
        metrics: summaryData.metrics
      };
    } catch (error) {
      this.logger.error('Daily aggregation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Aggregate weekly metrics
   */
  async aggregateWeekly(date) {
    try {
      const targetDate = date || new Date();
      const startDate = new Date(targetDate);
      startDate.setDate(startDate.getDate() - 7);

      const endDate = new Date(targetDate);

      // Get weekly metrics
      const metrics = await this.db.query(`
        SELECT 
          COUNT(*) as total_orders,
          COUNT(*) FILTER (WHERE status = 'DELIVERED') as delivered_orders,
          COUNT(*) FILTER (WHERE status = 'FAILED_DELIVERY') as failed_orders,
          COUNT(*) FILTER (WHERE status = 'RETURNED') as returned_orders,
          SUM(declared_value) as total_value,
          SUM(shipping_fee) as total_shipping_fee,
          AVG(EXTRACT(EPOCH FROM (updated_at - created_at))) / 3600 as avg_completion_hours,
          COUNT(*) FILTER (WHERE is_cod = true) as cod_orders,
          SUM(cod_amount) FILTER (WHERE is_cod = true) as total_cod_amount
        FROM "order"
        WHERE created_at BETWEEN $1 AND $2
      `, [startDate, endDate]);

      const data = metrics.rows[0] || {};

      const summaryData = {
        summary_id: require('uuid').v4(),
        summary_date: endDate.toISOString().split('T')[0],
        summary_type: 'WEEKLY',
        metrics: {
          orders: {
            total: parseInt(data.total_orders) || 0,
            delivered: parseInt(data.delivered_orders) || 0,
            failed: parseInt(data.failed_orders) || 0,
            returned: parseInt(data.returned_orders) || 0,
            avgCompletionHours: parseFloat(data.avg_completion_hours) || 0,
            totalValue: parseFloat(data.total_value) || 0,
            totalShippingFee: parseFloat(data.total_shipping_fee) || 0,
            codOrders: parseInt(data.cod_orders) || 0,
            totalCodAmount: parseFloat(data.total_cod_amount) || 0
          }
        },
        period_start: startDate,
        period_end: endDate,
        created_at: new Date()
      };

      await this.analyticsRepository.createWeeklySummary(summaryData);

      return {
        success: true,
        startDate,
        endDate,
        metrics: summaryData.metrics
      };
    } catch (error) {
      this.logger.error('Weekly aggregation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Aggregate driver performance
   */
  async aggregateDriverPerformance(driverId, date) {
    try {
      const targetDate = date || new Date();
      const dateStr = targetDate.toISOString().split('T')[0];

      const metrics = await this.db.query(`
        SELECT 
          d.driver_id,
          d.full_name as driver_name,
          COUNT(DISTINCT dt.delivery_task_id) as total_tasks,
          COUNT(DISTINCT dt.delivery_task_id) FILTER (WHERE dt.status = 'COMPLETED') as completed_tasks,
          COUNT(DISTINCT dt.delivery_task_id) FILTER (WHERE dt.status = 'FAILED') as failed_tasks,
          COUNT(DISTINCT da.attempt_id) FILTER (WHERE da.result = 'SUCCESS') as successful_attempts,
          COUNT(DISTINCT da.attempt_id) FILTER (WHERE da.result != 'SUCCESS') as failed_attempts,
          AVG(EXTRACT(EPOCH FROM (dt.completed_at - dt.started_at))) / 60 as avg_delivery_minutes,
          COUNT(DISTINCT ct.cod_transaction_id) FILTER (WHERE ct.status = 'COLLECTED') as cod_collected,
          SUM(ct.amount_collected) FILTER (WHERE ct.status = 'COLLECTED') as total_cod_amount
        FROM driver d
        LEFT JOIN delivery_task dt ON d.driver_id = dt.driver_id
        LEFT JOIN delivery_attempt da ON dt.delivery_task_id = da.delivery_task_id
        LEFT JOIN cod_transaction ct ON d.driver_id = ct.driver_id
        WHERE d.driver_id = $1
        AND DATE(dt.created_at) = $2
        GROUP BY d.driver_id, d.full_name
      `, [driverId, dateStr]);

      const data = metrics.rows[0];

      if (!data) {
        return {
          success: true,
          driverId,
          date: dateStr,
          metrics: null
        };
      }

      const performanceData = {
        performance_id: require('uuid').v4(),
        driver_id: driverId,
        date: dateStr,
        total_tasks: parseInt(data.total_tasks) || 0,
        completed_tasks: parseInt(data.completed_tasks) || 0,
        failed_tasks: parseInt(data.failed_tasks) || 0,
        successful_attempts: parseInt(data.successful_attempts) || 0,
        failed_attempts: parseInt(data.failed_attempts) || 0,
        avg_delivery_minutes: parseFloat(data.avg_delivery_minutes) || 0,
        cod_collected: parseInt(data.cod_collected) || 0,
        total_cod_amount: parseFloat(data.total_cod_amount) || 0,
        completion_rate: data.completed_tasks && data.total_tasks ? 
          (parseFloat(data.completed_tasks) / parseFloat(data.total_tasks)) * 100 : 0,
        created_at: new Date()
      };

      await this.analyticsRepository.createDriverPerformance(performanceData);

      return {
        success: true,
        driverId,
        date: dateStr,
        metrics: performanceData
      };
    } catch (error) {
      this.logger.error('Driver performance aggregation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Aggregate warehouse throughput
   */
  async aggregateWarehouseThroughput(warehouseId, date) {
    try {
      const targetDate = date || new Date();
      const dateStr = targetDate.toISOString().split('T')[0];

      const metrics = await this.db.query(`
        SELECT 
          w.warehouse_id,
          w.name as warehouse_name,
          COUNT(DISTINCT se.scan_event_id) FILTER (WHERE se.event_type = 'INBOUND_SCAN') as inbound_scans,
          COUNT(DISTINCT se.scan_event_id) FILTER (WHERE se.event_type = 'OUTBOUND_SCAN') as outbound_scans,
          COUNT(DISTINCT se.scan_event_id) FILTER (WHERE se.event_type = 'SORT_SCAN') as sort_scans,
          COUNT(DISTINCT p.parcel_id) FILTER (WHERE p.current_warehouse_id = w.warehouse_id) as parcels_in_warehouse,
          COUNT(DISTINCT t.trip_id) FILTER (WHERE t.origin_warehouse_id = w.warehouse_id) as trips_departed,
          COUNT(DISTINCT t.trip_id) FILTER (WHERE t.dest_warehouse_id = w.warehouse_id) as trips_arrived
        FROM warehouse w
        LEFT JOIN scan_event se ON w.warehouse_id = se.warehouse_id
        LEFT JOIN parcel p ON w.warehouse_id = p.current_warehouse_id
        LEFT JOIN trip t ON w.warehouse_id = t.origin_warehouse_id OR w.warehouse_id = t.dest_warehouse_id
        WHERE w.warehouse_id = $1
        AND DATE(se.scanned_at) = $2
        GROUP BY w.warehouse_id, w.name
      `, [warehouseId, dateStr]);

      const data = metrics.rows[0];

      if (!data) {
        return {
          success: true,
          warehouseId,
          date: dateStr,
          metrics: null
        };
      }

      const throughputData = {
        throughput_id: require('uuid').v4(),
        warehouse_id: warehouseId,
        date: dateStr,
        inbound_scans: parseInt(data.inbound_scans) || 0,
        outbound_scans: parseInt(data.outbound_scans) || 0,
        sort_scans: parseInt(data.sort_scans) || 0,
        parcels_in_warehouse: parseInt(data.parcels_in_warehouse) || 0,
        trips_departed: parseInt(data.trips_departed) || 0,
        trips_arrived: parseInt(data.trips_arrived) || 0,
        throughput_rate: data.outbound_scans && data.inbound_scans ?
          (parseFloat(data.outbound_scans) / parseFloat(data.inbound_scans)) * 100 : 0,
        created_at: new Date()
      };

      await this.analyticsRepository.createWarehouseThroughput(throughputData);

      return {
        success: true,
        warehouseId,
        date: dateStr,
        metrics: throughputData
      };
    } catch (error) {
      this.logger.error('Warehouse throughput aggregation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = AggregationService;