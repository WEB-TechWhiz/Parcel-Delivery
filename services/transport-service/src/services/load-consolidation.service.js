// services/transport-service/src/services/load-consolidation.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class LoadConsolidationService {
  constructor({ tripRepository, loadPlanRepository, db }) {
    this.tripRepository = tripRepository;
    this.loadPlanRepository = loadPlanRepository;
    this.db = db;
    this.logger = new Logger('load-consolidation');
  }

  /**
   * Consolidate parcels for transport
   * @param {Object} params - Consolidation parameters
   * @param {string} params.originWarehouseId - Origin warehouse
   * @param {string} params.destinationWarehouseId - Destination warehouse
   * @param {Array} params.parcels - Parcels to consolidate [{parcel_id, weight_kg, volume_m3}]
   * @param {Object} params.options - Options
   * @returns {Object} { success, loadPlan, error }
   */
  async consolidateLoad(params) {
    try {
      const {
        originWarehouseId,
        destinationWarehouseId,
        parcels,
        options = {}
      } = params;

      if (!parcels || parcels.length === 0) {
        return {
          success: false,
          error: 'No parcels to consolidate'
        };
      }

      // Calculate total weight and volume
      let totalWeight = 0;
      let totalVolume = 0;
      for (const parcel of parcels) {
        totalWeight += parcel.weight_kg || 0;
        totalVolume += parcel.volume_m3 || 0;
      }

      // Determine vehicle type based on load
      const vehicleType = this.determineVehicleType(totalWeight, totalVolume);

      // Create load plan
      const loadPlanData = {
        load_plan_id: uuidv4(),
        load_plan_number: `LP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        origin_warehouse_id: originWarehouseId,
        destination_warehouse_id: destinationWarehouseId,
        total_parcels: parcels.length,
        total_weight_kg: totalWeight,
        total_volume_m3: totalVolume,
        vehicle_type: vehicleType,
        status: 'PLANNED',
        created_at: new Date(),
        updated_at: new Date()
      };

      const loadPlan = await this.loadPlanRepository.create(loadPlanData);

      // Link parcels to load plan
      for (const parcel of parcels) {
        await this.db.query(`
          INSERT INTO load_plan_parcel (load_plan_id, parcel_id, added_at)
          VALUES ($1, $2, NOW())
        `, [loadPlan.load_plan_id, parcel.parcel_id]);
      }

      // Auto-create trip if requested
      let trip = null;
      if (options.autoCreateTrip) {
        trip = await this.createTripFromLoad(loadPlan, options);
      }

      return {
        success: true,
        loadPlan,
        trip,
        vehicleType
      };
    } catch (error) {
      this.logger.error('Consolidation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Determine vehicle type based on weight and volume
   */
  determineVehicleType(weight, volume) {
    if (weight <= 50 && volume <= 0.5) return 'MOTORCYCLE';
    if (weight <= 200 && volume <= 2) return 'CAR';
    if (weight <= 500 && volume <= 5) return 'VAN';
    if (weight <= 2000 && volume <= 15) return 'TRUCK_SMALL';
    return 'TRUCK_LARGE';
  }

  /**
   * Create trip from load plan
   */
  async createTripFromLoad(loadPlan, options) {
    try {
      // Find available vehicle
      const vehicleQuery = `
        SELECT * FROM vehicle
        WHERE vehicle_type = $1
        AND is_active = true
        AND (assigned_warehouse_id = $2 OR assigned_warehouse_id IS NULL)
        LIMIT 1
      `;
      const vehicleResult = await this.db.query(vehicleQuery, [
        loadPlan.vehicle_type,
        loadPlan.origin_warehouse_id
      ]);

      if (vehicleResult.rows.length === 0) {
        throw new Error('No available vehicle found');
      }

      const vehicle = vehicleResult.rows[0];

      // Find available driver
      const driverQuery = `
        SELECT * FROM driver
        WHERE is_available = true
        AND is_active = true
        AND (home_warehouse_id = $1 OR home_warehouse_id IS NULL)
        LIMIT 1
      `;
      const driverResult = await this.db.query(driverQuery, [
        loadPlan.origin_warehouse_id
      ]);

      if (driverResult.rows.length === 0) {
        throw new Error('No available driver found');
      }

      const driver = driverResult.rows[0];

      // Create trip
      const tripData = {
        trip_id: uuidv4(),
        trip_number: `TRIP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        vehicle_id: vehicle.vehicle_id,
        driver_id: driver.driver_id,
        origin_warehouse_id: loadPlan.origin_warehouse_id,
        dest_warehouse_id: loadPlan.destination_warehouse_id,
        load_plan_id: loadPlan.load_plan_id,
        status: 'PLANNED',
        total_parcels: loadPlan.total_parcels,
        total_weight_kg: loadPlan.total_weight_kg,
        planned_departure: options.plannedDeparture || null,
        planned_arrival: options.plannedArrival || null,
        created_at: new Date(),
        updated_at: new Date()
      };

      const trip = await this.tripRepository.create(tripData);

      // Update load plan with trip reference
      await this.loadPlanRepository.update(loadPlan.load_plan_id, {
        trip_id: trip.trip_id,
        status: 'ASSIGNED'
      });

      // Update vehicle and driver availability
      await this.db.query(`
        UPDATE vehicle SET is_active = false WHERE vehicle_id = $1
      `, [vehicle.vehicle_id]);

      await this.db.query(`
        UPDATE driver SET is_available = false WHERE driver_id = $1
      `, [driver.driver_id]);

      return trip;
    } catch (error) {
      this.logger.error('Trip creation failed:', error);
      throw error;
    }
  }
}

module.exports = LoadConsolidationService;