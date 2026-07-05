// services/location-service/src/services/distance.service.js
const { getDistance, getCenter, getBounds } = require('geolib');
const { Logger } = require('../../../../shared');

class DistanceService {
  constructor({ warehouseRepository, db }) {
    this.warehouseRepository = warehouseRepository;
    this.db = db;
    this.logger = new Logger('distance-service');
  }

  /**
   * Calculate distance between two points
   * @param {Object} params - Distance parameters
   * @param {Object} params.origin - Origin coordinates {latitude, longitude}
   * @param {Object} params.destination - Destination coordinates {latitude, longitude}
   * @param {string} params.unit - 'km' or 'miles'
   * @returns {Object} { success, distance, error }
   */
  calculateDistance(params) {
    try {
      const { origin, destination, unit = 'km' } = params;

      if (!origin || !destination) {
        return {
          success: false,
          error: 'Origin and destination are required'
        };
      }

      if (!origin.latitude || !origin.longitude || !destination.latitude || !destination.longitude) {
        return {
          success: false,
          error: 'Latitude and longitude are required for both points'
        };
      }

      const distance = getDistance(
        { latitude: origin.latitude, longitude: origin.longitude },
        { latitude: destination.latitude, longitude: destination.longitude }
      );

      // Convert to requested unit
      const distanceInKm = distance / 1000;
      const distanceInMiles = distance / 1609.34;

      let result;
      if (unit === 'miles') {
        result = distanceInMiles;
      } else {
        result = distanceInKm;
      }

      return {
        success: true,
        distance: result,
        unit: unit,
        meters: distance,
        kilometers: distanceInKm,
        miles: distanceInMiles
      };
    } catch (error) {
      this.logger.error('Distance calculation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Calculate distance matrix for multiple origins and destinations
   */
  calculateDistanceMatrix(params) {
    try {
      const { origins, destinations, unit = 'km' } = params;

      if (!origins || !destinations || origins.length === 0 || destinations.length === 0) {
        return {
          success: false,
          error: 'Origins and destinations are required'
        };
      }

      const matrix = [];
      for (const origin of origins) {
        const row = [];
        for (const destination of destinations) {
          const result = this.calculateDistance({
            origin,
            destination,
            unit
          });
          row.push(result.success ? result.distance : null);
        }
        matrix.push(row);
      }

      return {
        success: true,
        matrix,
        origins,
        destinations,
        unit
      };
    } catch (error) {
      this.logger.error('Distance matrix calculation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Find nearest warehouse to a location
   */
  async findNearestWarehouse(params) {
    try {
      const { latitude, longitude, limit = 5, maxDistance = 100 } = params;

      if (!latitude || !longitude) {
        return {
          success: false,
          error: 'Latitude and longitude are required'
        };
      }

      // Get all active warehouses with coordinates
      const warehouses = await this.warehouseRepository.findAll({
        is_active: true,
        has_coordinates: true
      });

      if (warehouses.length === 0) {
        return {
          success: false,
          error: 'No warehouses found'
        };
      }

      // Calculate distances
      const withDistances = warehouses.map(warehouse => {
        const result = this.calculateDistance({
          origin: { latitude, longitude },
          destination: {
            latitude: parseFloat(warehouse.latitude),
            longitude: parseFloat(warehouse.longitude)
          },
          unit: 'km'
        });

        return {
          ...warehouse,
          distance: result.success ? result.distance : Infinity,
          distanceKm: result.success ? result.distance : Infinity
        };
      });

      // Filter by max distance
      const filtered = withDistances.filter(w => w.distance <= maxDistance);

      // Sort by distance
      filtered.sort((a, b) => a.distance - b.distance);

      // Limit results
      const results = filtered.slice(0, limit);

      return {
        success: true,
        warehouses: results,
        count: results.length,
        total: filtered.length,
        maxDistance
      };
    } catch (error) {
      this.logger.error('Find nearest warehouse failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get warehouse coverage area
   */
  async getWarehouseCoverage(warehouseId) {
    try {
      const warehouse = await this.warehouseRepository.findById(warehouseId);
      if (!warehouse) {
        return {
          success: false,
          error: 'Warehouse not found'
        };
      }

      // Get serviceable pincodes
      const pincodes = await this.db.query(`
        SELECT * FROM pincode_serviceability
        WHERE warehouse_id = $1
      `, [warehouseId]);

      // Get delivery zones
      const zones = await this.db.query(`
        SELECT * FROM warehouse_zone
        WHERE warehouse_id = $1
      `, [warehouseId]);

      return {
        success: true,
        warehouse: {
          id: warehouse.warehouse_id,
          code: warehouse.warehouse_code,
          name: warehouse.name,
          location: {
            latitude: warehouse.latitude,
            longitude: warehouse.longitude
          }
        },
        coverage: {
          pincodes: pincodes.rows.map(p => p.pincode),
          zones: zones.rows,
          totalPincodes: pincodes.rows.length,
          totalZones: zones.rows.length
        }
      };
    } catch (error) {
      this.logger.error('Get warehouse coverage failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Validate delivery area
   */
  async validateDeliveryArea(params) {
    try {
      const { latitude, longitude, pincode, warehouseId } = params;

      // Get warehouse or find nearest
      let targetWarehouseId = warehouseId;
      if (!targetWarehouseId) {
        const nearest = await this.findNearestWarehouse({
          latitude,
          longitude,
          limit: 1,
          maxDistance: 100
        });
        if (!nearest.success || nearest.warehouses.length === 0) {
          return {
            success: false,
            error: 'No warehouse found for delivery'
          };
        }
        targetWarehouseId = nearest.warehouses[0].warehouse_id;
      }

      // Check if pincode is serviceable
      if (pincode) {
        const serviceable = await this.db.query(`
          SELECT * FROM pincode_serviceability
          WHERE warehouse_id = $1 AND pincode = $2 AND is_active = true
        `, [targetWarehouseId, pincode]);

        if (serviceable.rows.length === 0) {
          return {
            success: false,
            error: 'Pincode not serviceable by this warehouse',
            code: 'PINCODE_NOT_SERVICEABLE'
          };
        }
      }

      return {
        success: true,
        warehouseId: targetWarehouseId,
        serviceable: true
      };
    } catch (error) {
      this.logger.error('Validate delivery area failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = DistanceService;