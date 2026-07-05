// services/order-service/src/controllers/order.controller.js
const { v4: uuidv4 } = require('uuid');
const { PIIMasker } = require('../../../../shared');

class OrderController {
  constructor({
    orderRepository,
    customerRepository,
    warehouseRepository,
    allocationService,
    waybillService,
    db
  }) {
    this.orderRepository = orderRepository;
    this.customerRepository = customerRepository;
    this.warehouseRepository = warehouseRepository;
    this.allocationService = allocationService;
    this.waybillService = waybillService;
    this.db = db;
    this.piiMasker = PIIMasker;
  }

  /**
   * Create new order
   */
  async createOrder(req, res) {
    try {
      const {
        customerId,
        recipientName,
        recipientPhone,
        recipientAddress,
        recipientCity,
        recipientPostal,
        items,
        isCod = false,
        codAmount = null,
        declaredValue = 0,
        notes = ''
      } = req.body;

      // Validate required fields
      if (!customerId || !recipientName || !recipientPhone || !recipientAddress) {
        return res.status(400).json({
          success: false,
          error: 'Missing required fields'
        });
      }

      // Check if customer exists
      const customer = await this.customerRepository.findById(customerId);
      if (!customer) {
        return res.status(404).json({
          success: false,
          error: 'Customer not found'
        });
      }

      // Check inventory and allocate warehouse
      const allocation = await this.allocationService.allocateWarehouse(items);

      if (!allocation.success) {
        return res.status(400).json({
          success: false,
          error: allocation.error
        });
      }

      // Generate order number
      const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

      // Create order
      const orderData = {
        order_id: uuidv4(),
        order_number: orderNumber,
        customer_id: customerId,
        warehouse_id: allocation.warehouseId,
        recipient_name: recipientName,
        recipient_phone: recipientPhone,
        recipient_address: recipientAddress,
        recipient_city: recipientCity,
        recipient_postal: recipientPostal,
        declared_value: declaredValue,
        shipping_fee: allocation.shippingFee || 0,
        is_cod: isCod,
        cod_amount: isCod ? codAmount : null,
        status: 'PENDING',
        priority: 3,
        notes: notes,
        created_at: new Date(),
        updated_at: new Date()
      };

      const order = await this.orderRepository.create(orderData);

      // Create order items
      for (const item of items) {
        const orderItemData = {
          order_item_id: uuidv4(),
          order_id: order.order_id,
          inventory_id: item.inventoryId,
          sku: item.sku,
          item_name: item.itemName,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          weight_kg: item.weightKg || null,
          created_at: new Date()
        };
        await this.orderRepository.createOrderItem(orderItemData);
      }

      // Generate waybill
      const waybill = await this.waybillService.generateWaybill(order.order_id);

      // Get complete order with details
      const completeOrder = await this.orderRepository.getOrderWithDetails(order.order_id);

      // Mask PII
      const maskedOrder = this.piiMasker.maskData(
        completeOrder,
        'self',
        req.user.userId,
        customerId
      );

      res.status(201).json({
        success: true,
        data: {
          order: maskedOrder,
          waybill: waybill
        },
        message: 'Order created successfully'
      });
    } catch (error) {
      console.error('Create order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create order'
      });
    }
  }

  /**
   * Get order by ID
   */
  async getOrder(req, res) {
    try {
      const { orderId } = req.params;

      const order = await this.orderRepository.getOrderWithDetails(orderId);
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      // Check access
      const user = req.user;
      const hasAccess = this.checkOrderAccess(user, order);

      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Determine mask level
      let accessLevel = 'limited';
      if (user.role === 'ADMIN') accessLevel = 'full';
      else if (user.role === 'WAREHOUSE_MANAGER' || user.role === 'SUPPORT') accessLevel = 'masked';
      else if (user.role === 'CUSTOMER' && user.userId === order.customer_id) accessLevel = 'self';
      else if (user.role === 'DRIVER') accessLevel = 'limited';

      const maskedOrder = this.piiMasker.maskData(
        order,
        accessLevel,
        user.userId,
        order.customer_id
      );

      res.json({
        success: true,
        data: maskedOrder
      });
    } catch (error) {
      console.error('Get order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get order'
      });
    }
  }

  /**
   * List orders with filters
   */
  async listOrders(req, res) {
    try {
      const {
        page = 1,
        limit = 20,
        status,
        customerId,
        dateFrom,
        dateTo,
        warehouseId
      } = req.query;

      const user = req.user;

      // Build filters
      const filters = {};
      if (status) filters.status = status;
      if (warehouseId) filters.warehouse_id = warehouseId;
      if (dateFrom) filters.created_at_gte = dateFrom;
      if (dateTo) filters.created_at_lte = dateTo;

      // Customer can only see their own orders
      if (user.role === 'CUSTOMER') {
        filters.customer_id = user.userId;
      } else if (customerId && ['ADMIN', 'WAREHOUSE_MANAGER', 'SUPPORT'].includes(user.role)) {
        filters.customer_id = customerId;
      } else if (user.role === 'DRIVER') {
        // Driver sees orders assigned to them
        // This would require joining with delivery_task
        // For simplicity, we'll use a custom query
        const orders = await this.orderRepository.findByDriver(
          user.driverId,
          parseInt(page),
          parseInt(limit)
        );
        const maskedOrders = orders.data.map(o =>
          this.piiMasker.maskData(o, 'limited', user.userId, o.customer_id)
        );
        return res.json({
          success: true,
          data: {
            orders: maskedOrders,
            pagination: orders.pagination
          }
        });
      }

      const result = await this.orderRepository.findWithFilters(
        filters,
        {
          page: parseInt(page),
          limit: parseInt(limit),
          orderBy: 'created_at',
          orderDir: 'DESC'
        }
      );

      // Mask PII
      const accessLevel = user.role === 'ADMIN' ? 'full' : 'masked';
      const maskedOrders = result.data.map(order =>
        this.piiMasker.maskData(order, accessLevel, user.userId, order.customer_id)
      );

      res.json({
        success: true,
        data: {
          orders: maskedOrders,
          pagination: result.pagination
        }
      });
    } catch (error) {
      console.error('List orders error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list orders'
      });
    }
  }

  /**
   * Update order
   */
  async updateOrder(req, res) {
    try {
      const { orderId } = req.params;
      const updates = req.body;

      const order = await this.orderRepository.findById(orderId);
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      // Check access
      if (!this.checkOrderAccess(req.user, order)) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Don't allow update of delivered or cancelled orders
      if (['DELIVERED', 'CANCELLED'].includes(order.status)) {
        return res.status(400).json({
          success: false,
          error: 'Cannot update delivered or cancelled orders'
        });
      }

      // Only admin and support can update certain fields
      const allowedUpdates = ['notes', 'priority'];
      if (['ADMIN', 'WAREHOUSE_MANAGER', 'SUPPORT'].includes(req.user.role)) {
        allowedUpdates.push('recipient_name', 'recipient_phone', 'recipient_address');
      }

      const filteredUpdates = {};
      for (const key of allowedUpdates) {
        if (updates[key] !== undefined) {
          filteredUpdates[key] = updates[key];
        }
      }

      const updatedOrder = await this.orderRepository.update(orderId, filteredUpdates);

      res.json({
        success: true,
        data: updatedOrder,
        message: 'Order updated successfully'
      });
    } catch (error) {
      console.error('Update order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update order'
      });
    }
  }

  /**
   * Cancel order
   */
  async cancelOrder(req, res) {
    try {
      const { orderId } = req.params;
      const { reason } = req.body;

      const order = await this.orderRepository.findById(orderId);
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      // Check if order can be cancelled
      if (['DELIVERED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(order.status)) {
        return res.status(400).json({
          success: false,
          error: `Cannot cancel order in '${order.status}' status`
        });
      }

      // Check access
      if (!this.checkOrderAccess(req.user, order)) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      const updatedOrder = await this.orderRepository.update(orderId, {
        status: 'CANCELLED',
        cancellation_reason: reason || 'Customer requested cancellation'
      });

      // Release allocated inventory
      if (order.warehouse_id) {
        // This would call warehouse service to release inventory
        // For now, we'll just log it
        console.log(`Inventory release needed for order ${orderId}`);
      }

      res.json({
        success: true,
        data: updatedOrder,
        message: 'Order cancelled successfully'
      });
    } catch (error) {
      console.error('Cancel order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to cancel order'
      });
    }
  }

  /**
   * Allocate order (admin/warehouse)
   */
  async allocateOrder(req, res) {
    try {
      const { orderId } = req.params;

      const order = await this.orderRepository.getOrderWithDetails(orderId);
      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found'
        });
      }

      // Only admin and warehouse manager can allocate
      if (!['ADMIN', 'WAREHOUSE_MANAGER'].includes(req.user.role)) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Check if already allocated
      if (order.status !== 'PENDING' && order.status !== 'CONFIRMED') {
        return res.status(400).json({
          success: false,
          error: `Order is already in '${order.status}' status`
        });
      }

      const allocation = await this.allocationService.allocateOrder(orderId);

      if (!allocation.success) {
        return res.status(400).json({
          success: false,
          error: allocation.error
        });
      }

      res.json({
        success: true,
        data: allocation,
        message: 'Order allocated successfully'
      });
    } catch (error) {
      console.error('Allocate order error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to allocate order'
      });
    }
  }

  /**
   * Check order access
   */
  checkOrderAccess(user, order) {
    if (user.role === 'ADMIN') return true;
    if (user.role === 'WAREHOUSE_MANAGER' || user.role === 'WAREHOUSE_STAFF') {
      return order.warehouse_id === user.warehouseId;
    }
    if (user.role === 'CUSTOMER') {
      return order.customer_id === user.userId;
    }
    if (user.role === 'DRIVER') {
      // Check if driver is assigned to this order
      // This would require checking delivery_task
      return true; // Placeholder
    }
    if (user.role === 'SUPPORT') return true;
    return false;
  }
}

module.exports = OrderController;