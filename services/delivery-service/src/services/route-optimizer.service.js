// services/delivery-service/src/services/route-optimizer.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class RouteOptimizerService {
  constructor({ deliveryTaskRepository, routeRepository, db }) {
    this.deliveryTaskRepository = deliveryTaskRepository;
    this.routeRepository = routeRepository;
    this.db = db;
    this.logger = new Logger('route-optimizer');
  }

  /**
   * Optimize delivery route
   * @param {Object} params - Route parameters
   * @param {string} params.warehouseId - Warehouse ID
   * @param {Array} params.tasks - Delivery tasks to optimize
   * @param {Object} params.options - Optimization options
   * @returns {Object} { success, route, error }
   */
  async optimizeRoute(params) {
    try {
      const { warehouseId, tasks, options = {} } = params;

      if (!tasks || tasks.length === 0) {
        return {
          success: false,
          error: 'No tasks to optimize'
        };
      }

      // Get warehouse location
      const warehouse = await this.db.query(`
        SELECT * FROM warehouse WHERE warehouse_id = $1
      `, [warehouseId]);

      if (warehouse.rows.length === 0) {
        return {
          success: false,
          error: 'Warehouse not found'
        };
      }

      const warehouseLocation = {
        lat: warehouse.rows[0].latitude || 0,
        lng: warehouse.rows[0].longitude || 0
      };

      // Sort tasks using nearest neighbor algorithm
      const sortedTasks = this.nearestNeighborOptimization(tasks, warehouseLocation);

      // Create route
      const routeData = {
        route_id: uuidv4(),
        route_number: `RTE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        warehouse_id: warehouseId,
        name: options.name || `Route ${new Date().toLocaleDateString()}`,
        total_stops: sortedTasks.length,
        total_distance_km: this.calculateTotalDistance(sortedTasks, warehouseLocation),
        estimated_duration_minutes: this.calculateEstimatedDuration(sortedTasks),
        status: 'PLANNED',
        created_at: new Date(),
        updated_at: new Date()
      };

      const route = await this.routeRepository.create(routeData);

      // Link tasks to route with sequence
      for (let i = 0; i < sortedTasks.length; i++) {
        await this.db.query(`
          UPDATE delivery_task
          SET route_id = $1, route_sequence = $2, updated_at = NOW()
          WHERE delivery_task_id = $3
        `, [route.route_id, i + 1, sortedTasks[i].delivery_task_id]);
      }

      return {
        success: true,
        route,
        tasks: sortedTasks
      };
    } catch (error) {
      this.logger.error('Route optimization failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Nearest neighbor optimization algorithm
   */
  nearestNeighborOptimization(tasks, warehouseLocation) {
    const unsorted = [...tasks];
    const sorted = [];

    // Start from warehouse
    let currentLocation = warehouseLocation;

    while (unsorted.length > 0) {
      // Find nearest task
      let nearestIndex = 0;
      let nearestDistance = Infinity;

      for (let i = 0; i < unsorted.length; i++) {
        const task = unsorted[i];
        const distance = this.calculateDistance(currentLocation, {
          lat: task.recipient_lat || 0,
          lng: task.recipient_lng || 0
        });

        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = i;
        }
      }

      const nearestTask = unsorted.splice(nearestIndex, 1)[0];
      sorted.push(nearestTask);

      // Update current location
      currentLocation = {
        lat: nearestTask.recipient_lat || 0,
        lng: nearestTask.recipient_lng || 0
      };
    }

    return sorted;
  }

  /**
   * Calculate distance between two points (Haversine formula)
   */
  calculateDistance(point1, point2) {
    const R = 6371; // Earth's radius in km
    const dLat = (point2.lat - point1.lat) * Math.PI / 180;
    const dLng = (point2.lng - point1.lng) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(point1.lat * Math.PI / 180) * Math.cos(point2.lat * Math.PI / 180) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Calculate total route distance
   */
  calculateTotalDistance(tasks, warehouseLocation) {
    let total = 0;
    let currentLocation = warehouseLocation;

    for (const task of tasks) {
      const taskLocation = {
        lat: task.recipient_lat || 0,
        lng: task.recipient_lng || 0
      };
      total += this.calculateDistance(currentLocation, taskLocation);
      currentLocation = taskLocation;
    }

    return total;
  }

  /**
   * Calculate estimated duration
   */
  calculateEstimatedDuration(tasks) {
    // Assuming 15 minutes per stop + 5 minutes travel between stops
    const stops = tasks.length;
    const travelTime = stops * 5; // 5 min per stop for travel
    const deliveryTime = stops * 15; // 15 min per stop for delivery
    return travelTime + deliveryTime;
  }
}

module.exports = RouteOptimizerService;