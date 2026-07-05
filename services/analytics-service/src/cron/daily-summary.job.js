// services/analytics-service/src/cron/daily-summary.job.js

class DailySummaryJob {
  constructor({ aggregationService, kpiService, db, logger }) {
    this.aggregationService = aggregationService;
    this.kpiService = kpiService;
    this.db = db;
    this.logger = logger;
  }

  async run() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dateStr = yesterday.toISOString().split('T')[0];

    this.logger.info(`Running daily summary for ${dateStr}`);

    try {
      // Aggregate daily orders
      const orderResult = await this.aggregationService.aggregateDailyOrders(yesterday);
      if (!orderResult.success) {
        this.logger.error('Daily order aggregation failed:', orderResult.error);
      }

      // Aggregate driver performance for all active drivers
      const drivers = await this.db.query(`
        SELECT driver_id FROM driver WHERE is_active = true
      `);

      for (const driver of drivers.rows) {
        await this.aggregationService.aggregateDriverPerformance(
          driver.driver_id,
          yesterday
        );
      }

      // Aggregate warehouse throughput
      const warehouses = await this.db.query(`
        SELECT warehouse_id FROM warehouse WHERE is_active = true
      `);

      for (const warehouse of warehouses.rows) {
        await this.aggregationService.aggregateWarehouseThroughput(
          warehouse.warehouse_id,
          yesterday
        );
      }

      // Calculate KPIs
      const kpiResult = await this.kpiService.calculateAllKPIs(yesterday);
      if (!kpiResult.success) {
        this.logger.error('KPI calculation failed:', kpiResult.error);
      }

      this.logger.info(`Daily summary completed for ${dateStr}`);
      return { success: true };
    } catch (error) {
      this.logger.error('Daily summary job failed:', error);
      return { success: false, error: error.message };
    }
  }
}

module.exports = DailySummaryJob;