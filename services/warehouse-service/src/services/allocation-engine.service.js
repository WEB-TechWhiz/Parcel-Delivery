// services/warehouse-service/src/services/allocation-engine.service.js
const { getDistance } = require('geolib');
const { Logger } = require('../../../../shared');

class AllocationEngine {
  constructor({ warehouseRepository, inventoryRepository, pincodeRepository, db }) {
    this.warehouseRepository = warehouseRepository;
    this.inventoryRepository = inventoryRepository;
    this.pincodeRepository = pincodeRepository;
    this.db = db;
    this.logger = new Logger('allocation-engine');
  }

  /**
   * Find best warehouse for order
   * @param {Object} params - Allocation parameters
   * @param {string} params.recipientPostal - Recipient postal code
   * @param {Array} params.items - Order items [{sku, quantity}]
   * @param {Object} params.options - Allocation options
   * @returns {Object} { success, warehouseId, error }
   */
  async findBestWarehouse(params) {
    try {
      const { recipientPostal, items, options = {} } = params;

      // Get all active warehouses
      const warehouses = await this.warehouseRepository.findAll({ is_active: true });
      
      if (warehouses.length === 0) {
        return {
          success: false,
          error: 'No active warehouses found'
        };
      }

      // Get warehouse serviceable pincodes
      const warehousePincodes = await this.pincodeRepository.findAll();
      const pincodeMap = {};
      warehousePincodes.forEach(wp => {
        if (!pincodeMap[wp.warehouse_id]) {
          pincodeMap[wp.warehouse_id] = [];
        }
        pincodeMap[wp.warehouse_id].push(wp.pincode);
      });

      // Check inventory availability
      const warehouseAvailability = [];
      
      for (const warehouse of warehouses) {
        // Check if warehouse serves this pincode
        if (!options.ignorePincode && pincodeMap[warehouse.warehouse_id]) {
          const servesPincode = pincodeMap[warehouse.warehouse_id].includes(recipientPostal);
          if (!servesPincode) continue;
        }

        // Check inventory for each item
        let allAvailable = true;
        let totalWeight = 0;
        let totalVolume = 0;

        for (const item of items) {
          const inventory = await this.inventoryRepository.findBySkuAndWarehouse(
            item.sku,
            warehouse.warehouse_id
          );

          if (!inventory || inventory.quantity_available - inventory.quantity_reserved < item.quantity) {
            allAvailable = false;
            break;
          }

          totalWeight += (inventory.unit_weight_kg || 0) * item.quantity;
          totalVolume += (inventory.unit_volume_m3 || 0) * item.quantity;
        }

        if (!allAvailable) continue;

        // Calculate distance
        let distance = 0;
        if (warehouse.latitude && warehouse.longitude && options.recipientLat && options.recipientLng) {
          distance = getDistance(
            { latitude: warehouse.latitude, longitude: warehouse.longitude },
            { latitude: options.recipientLat, longitude: options.recipientLng }
          ) / 1000; // Convert to km
        }

        warehouseAvailability.push({
          warehouseId: warehouse.warehouse_id,
          warehouseCode: warehouse.warehouse_code,
          distance,
          totalWeight,
          totalVolume,
          capacity: warehouse.capacity_sqm,
          inventoryCount: items.length
        });
      }

      if (warehouseAvailability.length === 0) {
        return {
          success: false,
          error: 'No warehouse has sufficient inventory for all items'
        };
      }

      // Sort by distance (closest first) and capacity
      warehouseAvailability.sort((a, b) => {
        // If distance is 0 or same, prefer larger capacity
        if (a.distance === b.distance) {
          return b.capacity - a.capacity;
        }
        return a.distance - b.distance;
      });

      // Return best warehouse
      const best = warehouseAvailability[0];

      // Reserve inventory
      await this.reserveInventory(best.warehouseId, items);

      return {
        success: true,
        warehouseId: best.warehouseId,
        warehouseCode: best.warehouseCode,
        distance: best.distance,
        totalWeight: best.totalWeight,
        shippingFee: this.calculateShippingFee(best.distance, best.totalWeight)
      };
    } catch (error) {
      this.logger.error('Allocation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Reserve inventory for order
   */
  async reserveInventory(warehouseId, items) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');

      for (const item of items) {
        const query = `
          UPDATE inventory
          SET quantity_reserved = quantity_reserved + $1,
              updated_at = NOW()
          WHERE warehouse_id = $2 AND sku = $3
          RETURNING *
        `;
        await client.query(query, [item.quantity, warehouseId, item.sku]);

        // Log stock movement
        const movementQuery = `
          INSERT INTO stock_movement (
            movement_id,
            inventory_id,
            warehouse_id,
            sku,
            quantity,
            movement_type,
            reference_id,
            reference_type,
            created_at
          ) VALUES (
            $1, $2, $3, $4, $5, 'RESERVED', $6, 'ORDER', NOW()
          )
        `;
        const inventory = await this.inventoryRepository.findBySkuAndWarehouse(
          item.sku,
          warehouseId
        );
        
        await client.query(movementQuery, [
          uuidv4(),
          inventory.inventory_id,
          warehouseId,
          item.sku,
          item.quantity,
          item.referenceId || null
        ]);
      }

      await client.query('COMMIT');
      return { success: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Allocate an entire order
   */
  async allocateOrder(orderId) {
    try {
      // Get order items
      const orderItems = await this.db.query(`
        SELECT oi.*, i.warehouse_id, i.unit_weight_kg, i.unit_volume_m3
        FROM order_item oi
        JOIN inventory i ON oi.inventory_id = i.inventory_id
        WHERE oi.order_id = $1
      `, [orderId]);

      if (orderItems.rows.length === 0) {
        return {
          success: false,
          error: 'No items found in order'
        };
      }

      // Get order details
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

      // Build items array
      const items = orderItems.rows.map(item => ({
        sku: item.sku,
        quantity: item.quantity,
        inventoryId: item.inventory_id,
        weightKg: item.unit_weight_kg,
        volumeM3: item.unit_volume_m3
      }));

      // Find best warehouse
      const result = await this.findBestWarehouse({
        recipientPostal: orderData.recipient_postal,
        items,
        options: {
          recipientLat: orderData.recipient_lat,
          recipientLng: orderData.recipient_lng
        }
      });

      if (!result.success) {
        return result;
      }

      // Update order with allocated warehouse
      await this.db.query(`
        UPDATE "order"
        SET warehouse_id = $1, status = 'ALLOCATED', updated_at = NOW()
        WHERE order_id = $2
      `, [result.warehouseId, orderId]);

      return {
        success: true,
        warehouseId: result.warehouseId,
        warehouseCode: result.warehouseCode,
        distance: result.distance,
        shippingFee: result.shippingFee,
        items: items
      };
    } catch (error) {
      this.logger.error('Allocate order failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Calculate shipping fee based on distance and weight
   */
  calculateShippingFee(distanceKm, weightKg) {
    const baseRate = 50; // Base fee
    const distanceRate = 10; // Per km
    const weightRate = 20; // Per kg
    
    return baseRate + (distanceKm * distanceRate) + (weightKg * weightRate);
  }
}

module.exports = AllocationEngine;