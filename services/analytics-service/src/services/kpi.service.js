// services/analytics-service/src/services/kpi.service.js
const { Logger } = require('../../../../shared');

class KPIService {
  constructor({ kpiRepository, analyticsRepository, db }) {
    this.kpiRepository = kpiRepository;
    this.analyticsRepository = analyticsRepository;
    this.db = db;
    this.logger = new Logger('kpi-service');
  }

  /**
   * Calculate all KPIs
   */
  async calculateAllKPIs(date) {
    try {
      const targetDate = date || new Date();
      const dateStr = targetDate.toISOString().split('T')[0];

      // Get daily summary
      const summary = await this.analyticsRepository.getDailySummary(dateStr);
      
      if (!summary) {
        return {
          success: false,
          error: 'No daily summary found for date'
        };
      }

      const metrics = summary.metrics;

      // Calculate KPIs
      const kpis = {
        // Order KPIs
        orderVolume: metrics.orders.total || 0,
        orderGrowth: await this.calculateGrowth('orders', dateStr),
        
        // Delivery KPIs
        onTimeDeliveryRate: this.calculateRate(
          metrics.orders.delivered || 0,
          metrics.orders.total || 0
        ),
        deliverySuccessRate: this.calculateRate(
          metrics.delivery.successful || 0,
          metrics.delivery.totalAttempts || 0
        ),
        averageDeliveryTime: metrics.delivery.avgDeliveryHours || 0,
        
        // Quality KPIs
        failureRate: this.calculateRate(
          metrics.orders.failed || 0,
          metrics.orders.total || 0
        ),
        returnRate: this.calculateRate(
          metrics.orders.returned || 0,
          metrics.orders.total || 0
        ),
        cancellationRate: this.calculateRate(
          metrics.orders.cancelled || 0,
          metrics.orders.total || 0
        ),
        
        // Financial KPIs
        totalRevenue: metrics.orders.totalShippingFee || 0,
        totalCodAmount: metrics.orders.totalCodAmount || 0,
        averageOrderValue: metrics.orders.total || 0 ? 
          (metrics.orders.totalValue / metrics.orders.total) : 0,
        
        // Service KPIs
        codOrders: metrics.orders.codOrders || 0,
        codPercentage: this.calculateRate(
          metrics.orders.codOrders || 0,
          metrics.orders.total || 0
        ),
        
        timestamp: new Date()
      };

      // Save KPIs
      const kpiData = {
        kpi_id: require('uuid').v4(),
        kpi_date: dateStr,
        kpis: kpis,
        created_at: new Date()
      };

      await this.kpiRepository.create(kpiData);

      return {
        success: true,
        date: dateStr,
        kpis
      };
    } catch (error) {
      this.logger.error('KPI calculation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Calculate growth rate
   */
  async calculateGrowth(metric, dateStr) {
    try {
      // Get previous day's data
      const prevDate = new Date(dateStr);
      prevDate.setDate(prevDate.getDate() - 1);
      const prevDateStr = prevDate.toISOString().split('T')[0];

      const current = await this.analyticsRepository.getDailySummary(dateStr);
      const previous = await this.analyticsRepository.getDailySummary(prevDateStr);

      if (!current || !previous) {
        return 0;
      }

      const currentValue = current.metrics.orders[metric] || 0;
      const previousValue = previous.metrics.orders[metric] || 0;

      if (previousValue === 0) {
        return currentValue > 0 ? 100 : 0;
      }

      return ((currentValue - previousValue) / previousValue) * 100;
    } catch (error) {
      this.logger.error('Growth calculation failed:', error);
      return 0;
    }
  }

  /**
   * Calculate rate (percentage)
   */
  calculateRate(value, total) {
    if (total === 0) {
      return 0;
    }
    return (value / total) * 100;
  }

  /**
   * Get KPI trends
   */
  async getKPITrends(metric, days = 30) {
    try {
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const kpis = await this.kpiRepository.getKPIsBetween(startDate, endDate);

      const trends = kpis.map(kpi => ({
        date: kpi.kpi_date,
        value: kpi.kpis[metric] || 0
      }));

      return {
        success: true,
        metric,
        days,
        trends,
        current: trends.length > 0 ? trends[trends.length - 1].value : 0,
        average: trends.reduce((sum, t) => sum + t.value, 0) / (trends.length || 1),
        min: trends.length > 0 ? Math.min(...trends.map(t => t.value)) : 0,
        max: trends.length > 0 ? Math.max(...trends.map(t => t.value)) : 0
      };
    } catch (error) {
      this.logger.error('KPI trend calculation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get benchmark comparison
   */
  async getBenchmarkComparison(dateStr) {
    try {
      const kpis = await this.kpiRepository.getKPIsByDate(dateStr);
      
      if (!kpis) {
        return {
          success: false,
          error: 'No KPIs found for date'
        };
      }

      // Industry benchmarks (configurable)
      const benchmarks = {
        onTimeDeliveryRate: { target: 95, min: 90, max: 100 },
        deliverySuccessRate: { target: 98, min: 95, max: 100 },
        failureRate: { target: 2, min: 0, max: 5 },
        returnRate: { target: 3, min: 0, max: 5 },
        cancellationRate: { target: 2, min: 0, max: 5 },
        averageDeliveryTime: { target: 4, min: 2, max: 8 }
      };

      const comparison = {};
      const currentKpis = kpis.kpis;

      for (const [metric, benchmark] of Object.entries(benchmarks)) {
        const value = currentKpis[metric] || 0;
        const diff = value - benchmark.target;
        const status = Math.abs(diff) < 5 ? 'ON_TARGET' :
                      diff > 0 ? 'EXCEEDING' : 'BELOW_TARGET';

        comparison[metric] = {
          value,
          target: benchmark.target,
          diff,
          status,
          range: {
            min: benchmark.min,
            max: benchmark.max
          }
        };
      }

      return {
        success: true,
        date: dateStr,
        comparison
      };
    } catch (error) {
      this.logger.error('Benchmark comparison failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = KPIService;