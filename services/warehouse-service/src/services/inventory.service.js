// services/warehouse-service/src/services/inventory.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class InventoryService {
  constructor({ inventoryRepository, stockMovementRepository, db }) {
    this.inventoryRepository = inventoryRepository;
    this.stockMovementRepository = stockMovementRepository;
    this.db = db;
    this.logger = new Logger('inventory-service');
  }

  /**
   * Add inventory to warehouse
   */
  async addInventory(data) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');

      // Check if inventory already exists
      const existing = await this.inventoryRepository.findBySkuAndWarehouse(
        data.sku,
        data.warehouse_id
      );

      let inventory;
      if (existing) {
        // Update existing inventory
        const updateData = {
          quantity_available: existing.quantity_available + data.quantity,
          unit_weight_kg: data.unit_weight_kg || existing.unit_weight_kg,
          unit_volume_m3: data.unit_volume_m3 || existing.unit_volume_m3,
          zone: data.zone || existing.zone,
          item_name: data.item_name || existing.item_name,
          description: data.description || existing.description
        };
        inventory = await this.inventoryRepository.update(
          existing.inventory_id,
          updateData
        );
      } else {
        // Create new inventory
        const inventoryData = {
          inventory_id: uuidv4(),
          warehouse_id: data.warehouse_id,
          sku: data.sku,
          item_name: data.item_name,
          description: data.description || '',
          quantity_available: data.quantity,
          quantity_reserved: 0,
          unit_weight_kg: data.unit_weight_kg || 0,
          unit_volume_m3: data.unit_volume_m3 || 0,
          zone: data.zone || 'STORAGE',
          created_at: new Date(),
          updated_at: new Date()
        };
        inventory = await this.inventoryRepository.create(inventoryData);
      }

      // Log stock movement
      await this.stockMovementRepository.create({
        movement_id: uuidv4(),
        inventory_id: inventory.inventory_id,
        warehouse_id: data.warehouse_id,
        sku: data.sku,
        quantity: data.quantity,
        movement_type: 'INBOUND',
        reference_id: data.reference_id || null,
        reference_type: data.reference_type || 'MANUAL',
        notes: data.notes || null,
        created_at: new Date()
      });

      await client.query('COMMIT');
      return inventory;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Reserve inventory
   */
  async reserveInventory(warehouseId, sku, quantity, referenceId) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');

      const inventory = await this.inventoryRepository.findBySkuAndWarehouse(sku, warehouseId);
      if (!inventory) {
        throw new Error(`Inventory not found for SKU ${sku} in warehouse ${warehouseId}`);
      }

      const available = inventory.quantity_available - inventory.quantity_reserved;
      if (available < quantity) {
        throw new Error(`Insufficient inventory. Available: ${available}, Required: ${quantity}`);
      }

      const updated = await this.inventoryRepository.update(inventory.inventory_id, {
        quantity_reserved: inventory.quantity_reserved + quantity
      });

      // Log movement
      await this.stockMovementRepository.create({
        movement_id: uuidv4(),
        inventory_id: inventory.inventory_id,
        warehouse_id: warehouseId,
        sku: sku,
        quantity: quantity,
        movement_type: 'RESERVED',
        reference_id: referenceId,
        reference_type: 'ORDER',
        created_at: new Date()
      });

      await client.query('COMMIT');
      return updated;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Release reserved inventory
   */
  async releaseInventory(warehouseId, sku, quantity, referenceId) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');

      const inventory = await this.inventoryRepository.findBySkuAndWarehouse(sku, warehouseId);
      if (!inventory) {
        throw new Error(`Inventory not found for SKU ${sku} in warehouse ${warehouseId}`);
      }

      if (inventory.quantity_reserved < quantity) {
        throw new Error(`Cannot release more than reserved. Reserved: ${inventory.quantity_reserved}, Requested: ${quantity}`);
      }

      const updated = await this.inventoryRepository.update(inventory.inventory_id, {
        quantity_reserved: inventory.quantity_reserved - quantity
      });

      // Log movement
      await this.stockMovementRepository.create({
        movement_id: uuidv4(),
        inventory_id: inventory.inventory_id,
        warehouse_id: warehouseId,
        sku: sku,
        quantity: quantity,
        movement_type: 'RELEASED',
        reference_id: referenceId,
        reference_type: 'ORDER',
        created_at: new Date()
      });

      await client.query('COMMIT');
      return updated;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Deduct inventory (for shipped orders)
   */
  async deductInventory(warehouseId, sku, quantity, referenceId) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');

      const inventory = await this.inventoryRepository.findBySkuAndWarehouse(sku, warehouseId);
      if (!inventory) {
        throw new Error(`Inventory not found for SKU ${sku} in warehouse ${warehouseId}`);
      }

      const available = inventory.quantity_available - inventory.quantity_reserved;
      if (available < quantity) {
        throw new Error(`Insufficient available inventory. Available: ${available}, Required: ${quantity}`);
      }

      const updated = await this.inventoryRepository.update(inventory.inventory_id, {
        quantity_available: inventory.quantity_available - quantity,
        quantity_reserved: inventory.quantity_reserved - quantity
      });

      // Log movement
      await this.stockMovementRepository.create({
        movement_id: uuidv4(),
        inventory_id: inventory.inventory_id,
        warehouse_id: warehouseId,
        sku: sku,
        quantity: quantity,
        movement_type: 'DEDUCTED',
        reference_id: referenceId,
        reference_type: 'SHIPMENT',
        created_at: new Date()
      });

      await client.query('COMMIT');
      return updated;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = InventoryService;