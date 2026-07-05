// services/tracking-service/src/websockets/schema.js
// WebSocket message schemas

const WebSocketSchemas = {
  // Authentication messages
  authenticate: {
    type: 'object',
    required: ['token'],
    properties: {
      token: { type: 'string' }
    }
  },

  // Subscribe to tracking
  subscribe: {
    type: 'object',
    properties: {
      trackingNumber: { type: 'string' },
      orderId: { type: 'string' }
    },
    oneOf: [
      { required: ['trackingNumber'] },
      { required: ['orderId'] }
    ]
  },

  // Unsubscribe from tracking
  unsubscribe: {
    type: 'object',
    properties: {
      trackingNumber: { type: 'string' },
      orderId: { type: 'string' }
    },
    oneOf: [
      { required: ['trackingNumber'] },
      { required: ['orderId'] }
    ]
  },

  // Driver location update
  locationUpdate: {
    type: 'object',
    required: ['orderId', 'latitude', 'longitude'],
    properties: {
      orderId: { type: 'string' },
      latitude: { type: 'number', minimum: -90, maximum: 90 },
      longitude: { type: 'number', minimum: -180, maximum: 180 },
      status: { type: 'string', enum: ['en_route', 'arrived', 'delivering'] }
    }
  },

  // Ping message
  ping: {
    type: 'object',
    properties: {
      timestamp: { type: 'number' }
    }
  }
};

module.exports = WebSocketSchemas;