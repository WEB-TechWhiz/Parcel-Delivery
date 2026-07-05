// services/tracking-service/src/websockets/handler.js
const { v4: uuidv4 } = require('uuid');
const jwt = require('jsonwebtoken');

class WebSocketHandler {
  constructor({ io, sessionRepository, trackingEventRepository, timelineRepository, db, logger }) {
    this.io = io;
    this.sessionRepository = sessionRepository;
    this.trackingEventRepository = trackingEventRepository;
    this.timelineRepository = timelineRepository;
    this.db = db;
    this.logger = logger;
    this.clients = new Map(); // socketId -> { userId, trackingNumber, room }
    this.jwtSecret = process.env.JWT_SECRET || 'your-secret-key';
  }

  /**
   * Initialize WebSocket handler
   */
  async initialize() {
    this.logger.info('WebSocket handler initialized');
  }

  /**
   * Handle new connection
   */
  handleConnection(socket) {
    this.logger.info(`New WebSocket connection: ${socket.id}`);

    // Auth middleware
    socket.use((packet, next) => {
      const [event, data] = packet;
      if (event === 'authenticate') {
        return next();
      }
      
      // Check if authenticated
      if (!this.clients.has(socket.id) || !this.clients.get(socket.id).authenticated) {
        socket.emit('error', { message: 'Authentication required' });
        return next(new Error('Authentication required'));
      }
      
      next();
    });

    // Handle authentication
    socket.on('authenticate', async (data) => {
      await this.handleAuthentication(socket, data);
    });

    // Handle subscribe to tracking
    socket.on('subscribe', async (data) => {
      await this.handleSubscribe(socket, data);
    });

    // Handle unsubscribe
    socket.on('unsubscribe', async (data) => {
      await this.handleUnsubscribe(socket, data);
    });

    // Handle location update (from driver)
    socket.on('location_update', async (data) => {
      await this.handleLocationUpdate(socket, data);
    });

    // Handle ping
    socket.on('ping', () => {
      socket.emit('pong', { timestamp: Date.now() });
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      this.handleDisconnect(socket);
    });

    // Send initial connection confirmation
    socket.emit('connected', {
      message: 'Connected to tracking service',
      clientId: socket.id,
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Handle authentication
   */
  async handleAuthentication(socket, data) {
    try {
      const { token } = data;

      if (!token) {
        socket.emit('auth_error', { message: 'Token required' });
        return;
      }

      // Verify JWT
      let decoded;
      try {
        decoded = jwt.verify(token, this.jwtSecret);
      } catch (error) {
        socket.emit('auth_error', { message: 'Invalid token' });
        return;
      }

      // Store client info
      const clientInfo = {
        authenticated: true,
        userId: decoded.userId,
        role: decoded.role,
        subscriptions: new Set(),
        lastActivity: Date.now()
      };

      this.clients.set(socket.id, clientInfo);

      // Create session
      const sessionData = {
        session_id: uuidv4(),
        socket_id: socket.id,
        user_id: decoded.userId,
        connected_at: new Date(),
        last_activity: new Date(),
        ip_address: socket.handshake.address,
        user_agent: socket.handshake.headers['user-agent']
      };

      await this.sessionRepository.create(sessionData);

      socket.emit('auth_success', {
        message: 'Authentication successful',
        userId: decoded.userId,
        role: decoded.role
      });

      this.logger.info(`User authenticated: ${decoded.userId} (${socket.id})`);
    } catch (error) {
      this.logger.error('Authentication failed:', error);
      socket.emit('auth_error', { message: 'Authentication failed' });
    }
  }

  /**
   * Handle subscribe to tracking
   */
  async handleSubscribe(socket, data) {
    try {
      const { trackingNumber, orderId } = data;

      if (!trackingNumber && !orderId) {
        socket.emit('subscribe_error', { message: 'Tracking number or order ID required' });
        return;
      }

      const clientInfo = this.clients.get(socket.id);
      if (!clientInfo || !clientInfo.authenticated) {
        socket.emit('subscribe_error', { message: 'Not authenticated' });
        return;
      }

      // Get order details
      let order;
      if (trackingNumber) {
        const result = await this.db.query(`
          SELECT * FROM "order" WHERE order_number = $1
        `, [trackingNumber]);
        order = result.rows[0];
      } else if (orderId) {
        const result = await this.db.query(`
          SELECT * FROM "order" WHERE order_id = $1
        `, [orderId]);
        order = result.rows[0];
      }

      if (!order) {
        socket.emit('subscribe_error', { message: 'Order not found' });
        return;
      }

      // Check authorization
      const hasAccess = await this.checkAccess(clientInfo, order);
      if (!hasAccess) {
        socket.emit('subscribe_error', { message: 'Access denied' });
        return;
      }

      // Join room
      const roomName = `order_${order.order_id}`;
      socket.join(roomName);
      
      clientInfo.subscriptions.add(roomName);
      this.clients.set(socket.id, clientInfo);

      // Send current tracking data
      const events = await this.trackingEventRepository.findByOrderId(order.order_id, {
        orderBy: 'occurred_at',
        orderDir: 'DESC',
        limit: 50
      });

      const timeline = await this.db.query(`
        SELECT * FROM timeline WHERE order_id = $1
      `, [order.order_id]);

      socket.emit('tracking_data', {
        order: {
          orderId: order.order_id,
          orderNumber: order.order_number,
          status: order.status,
          recipientName: order.recipient_name,
          recipientAddress: order.recipient_address,
          estimatedDelivery: order.expected_delivery
        },
        events: events,
        timeline: timeline.rows[0]?.events || [],
        lastUpdate: new Date().toISOString()
      });

      this.logger.info(`Subscribed to tracking: ${roomName} (${socket.id})`);
    } catch (error) {
      this.logger.error('Subscribe failed:', error);
      socket.emit('subscribe_error', { message: 'Failed to subscribe' });
    }
  }

  /**
   * Handle unsubscribe
   */
  async handleUnsubscribe(socket, data) {
    try {
      const { trackingNumber, orderId } = data;

      if (!trackingNumber && !orderId) {
        socket.emit('unsubscribe_error', { message: 'Tracking number or order ID required' });
        return;
      }

      const clientInfo = this.clients.get(socket.id);
      if (!clientInfo) {
        return;
      }

      // Get order
      let order;
      if (trackingNumber) {
        const result = await this.db.query(`
          SELECT * FROM "order" WHERE order_number = $1
        `, [trackingNumber]);
        order = result.rows[0];
      } else if (orderId) {
        const result = await this.db.query(`
          SELECT * FROM "order" WHERE order_id = $1
        `, [orderId]);
        order = result.rows[0];
      }

      if (order) {
        const roomName = `order_${order.order_id}`;
        socket.leave(roomName);
        clientInfo.subscriptions.delete(roomName);
        this.clients.set(socket.id, clientInfo);
      }

      socket.emit('unsubscribe_success', {
        message: 'Unsubscribed successfully'
      });
    } catch (error) {
      this.logger.error('Unsubscribe failed:', error);
      socket.emit('unsubscribe_error', { message: 'Failed to unsubscribe' });
    }
  }

  /**
   * Handle location update from driver
   */
  async handleLocationUpdate(socket, data) {
    try {
      const { orderId, latitude, longitude, status } = data;

      const clientInfo = this.clients.get(socket.id);
      if (!clientInfo || !clientInfo.authenticated) {
        socket.emit('location_error', { message: 'Not authenticated' });
        return;
      }

      // Only drivers can send location updates
      if (clientInfo.role !== 'DRIVER') {
        socket.emit('location_error', { message: 'Unauthorized' });
        return;
      }

      // Broadcast to all subscribers of this order
      const roomName = `order_${orderId}`;
      this.io.to(roomName).emit('driver_location', {
        orderId,
        latitude,
        longitude,
        status: status || 'en_route',
        updatedAt: new Date().toISOString(),
        driverId: clientInfo.userId
      });

      // Store location in database
      await this.db.query(`
        INSERT INTO driver_location (
          driver_id, order_id, latitude, longitude, status, updated_at
        ) VALUES ($1, $2, $3, $4, $5, NOW())
      `, [clientInfo.userId, orderId, latitude, longitude, status || 'en_route']);

      this.logger.info(`Location update: driver ${clientInfo.userId} -> order ${orderId}`);
    } catch (error) {
      this.logger.error('Location update failed:', error);
      socket.emit('location_error', { message: 'Failed to update location' });
    }
  }

  /**
   * Handle disconnect
   */
  handleDisconnect(socket) {
    const clientInfo = this.clients.get(socket.id);
    if (clientInfo) {
      // Update session
      this.sessionRepository.update(socket.id, {
        disconnected_at: new Date()
      });

      // Clean up
      this.clients.delete(socket.id);
      this.logger.info(`Disconnected: ${socket.id}`);
    }
  }

  /**
   * Check access to order
   */
  async checkAccess(clientInfo, order) {
    const { userId, role } = clientInfo;

    // Admin has full access
    if (role === 'ADMIN') return true;

    // Customer can only see their own orders
    if (role === 'CUSTOMER') {
      const result = await this.db.query(`
        SELECT * FROM "order" WHERE order_id = $1 AND customer_id = $2
      `, [order.order_id, userId]);
      return result.rows.length > 0;
    }

    // Driver can see assigned orders
    if (role === 'DRIVER') {
      const result = await this.db.query(`
        SELECT * FROM delivery_task 
        WHERE order_id = $1 AND driver_id = $2
      `, [order.order_id, userId]);
      return result.rows.length > 0;
    }

    // Warehouse staff can see orders for their warehouse
    if (role === 'WAREHOUSE_STAFF' || role === 'WAREHOUSE_MANAGER') {
      const result = await this.db.query(`
        SELECT * FROM users WHERE user_id = $1
      `, [userId]);
      if (result.rows.length === 0) return false;
      const warehouseId = result.rows[0].warehouse_id;
      return order.warehouse_id === warehouseId;
    }

    return false;
  }

  /**
   * Broadcast tracking update
   */
  async broadcastTrackingUpdate(orderId, event, data) {
    try {
      const roomName = `order_${orderId}`;
      
      this.io.to(roomName).emit('tracking_update', {
        orderId,
        event: event,
        data: data,
        timestamp: new Date().toISOString()
      });

      // Broadcast to all rooms if it's a major event
      if (['DELIVERED', 'OUT_FOR_DELIVERY', 'IN_TRANSIT'].includes(event)) {
        this.io.emit('broadcast_update', {
          event: event,
          orderId: orderId,
          timestamp: new Date().toISOString()
        });
      }

      this.logger.debug(`Broadcasted tracking update: ${event} -> ${orderId}`);
    } catch (error) {
      this.logger.error('Broadcast failed:', error);
    }
  }

  /**
   * Shutdown WebSocket handler
   */
  async shutdown() {
    this.logger.info('Shutting down WebSocket handler');
    
    // Disconnect all clients
    for (const [socketId, clientInfo] of this.clients) {
      const socket = this.io.sockets.sockets.get(socketId);
      if (socket) {
        socket.disconnect(true);
      }
    }

    // Clear clients
    this.clients.clear();
    this.logger.info('WebSocket handler shutdown complete');
  }
}

module.exports = WebSocketHandler;