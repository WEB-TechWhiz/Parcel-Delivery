// services/integration-service/src/integrations/dhl.js
const axios = require('axios');
const BaseCarrierIntegration = require('./base-carrier');

class DHLIntegration extends BaseCarrierIntegration {
  constructor({ db, logger }) {
    super({
      code: 'DHL',
      name: 'DHL Express',
      logger
    });
    this.db = db;
    this.apiKey = process.env.DHL_API_KEY;
    this.apiSecret = process.env.DHL_API_SECRET;
    this.baseUrl = process.env.DHL_API_URL || 'https://api.dhl.com/v1';
    this.token = null;
  }

  async initialize() {
    await super.initialize();
    try {
      // Get authentication token
      const response = await axios.post(`${this.baseUrl}/auth/token`, {
        apiKey: this.apiKey,
        apiSecret: this.apiSecret
      });
      this.token = response.data.token;
      this.logger.info('DHL authentication successful');
    } catch (error) {
      this.logger.error('DHL authentication failed:', error);
      // Continue in mock mode if no auth
    }
  }

  async _request(method, path, data = null) {
    try {
      const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };

      if (this.token) {
        headers['Authorization'] = `Bearer ${this.token}`;
      }

      const config = {
        method,
        url: `${this.baseUrl}${path}`,
        headers,
        timeout: 30000
      };

      if (data && (method === 'POST' || method === 'PUT')) {
        config.data = data;
      }

      const response = await axios(config);
      return response.data;
    } catch (error) {
      this.logger.error('DHL API request failed:', error);
      throw error;
    }
  }

  async getRates(params) {
    try {
      const { origin, destination, parcels, serviceType = 'STANDARD' } = params;

      const requestData = {
        origin: this.formatAddress(origin),
        destination: this.formatAddress(destination),
        parcels: parcels.map(p => this.formatParcel(p)),
        serviceType: serviceType,
        options: {
          insurance: params.options?.insurance || false,
          signature: params.options?.signature || false
        }
      };

      // In mock mode, return sample rates
      if (!this.token) {
        return {
          success: true,
          rates: [
            {
              serviceType: 'STANDARD',
              serviceName: 'DHL Standard',
              baseAmount: 150000,
              totalAmount: 150000,
              currency: 'IDR',
              estimatedDays: 3,
              isGuaranteed: true,
              guaranteedDelivery: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
            },
            {
              serviceType: 'EXPRESS',
              serviceName: 'DHL Express',
              baseAmount: 250000,
              totalAmount: 250000,
              currency: 'IDR',
              estimatedDays: 1,
              isGuaranteed: true,
              guaranteedDelivery: new Date(Date.now() + 1 * 24 * 60 * 60 * 1000).toISOString()
            }
          ]
        };
      }

      const response = await this._request('POST', '/rates', requestData);
      
      // Transform response
      const rates = response.rates?.map(rate => ({
        serviceType: rate.serviceType,
        serviceName: rate.serviceName || rate.serviceType,
        baseAmount: rate.baseAmount || rate.totalAmount,
        totalAmount: rate.totalAmount,
        currency: rate.currency || 'IDR',
        estimatedDays: rate.estimatedDays || 3,
        isGuaranteed: rate.isGuaranteed || false,
        guaranteedDelivery: rate.guaranteedDelivery || null,
        deliveryDate: rate.deliveryDate || null,
        metadata: rate.metadata || {}
      })) || [];

      return {
        success: true,
        rates
      };
    } catch (error) {
      this.logger.error('DHL get rates failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async generateLabel(params) {
    try {
      const { shipmentId, orderId, recipient, sender, parcels, serviceType = 'STANDARD', options = {} } = params;

      const requestData = {
        shipmentId: shipmentId,
        reference: orderId || shipmentId,
        sender: this.formatAddress(sender),
        recipient: this.formatAddress(recipient),
        parcels: parcels.map(p => this.formatParcel(p)),
        serviceType: serviceType,
        labelFormat: options.labelFormat || 'PDF',
        labelSize: options.labelSize || '4x6',
        options: {
          insurance: options.insurance || false,
          signature: options.signature || false,
          deliveryInstructions: options.deliveryInstructions || ''
        }
      };

      // In mock mode, return sample label
      if (!this.token) {
        return {
          success: true,
          labelUrl: `https://mock.dhl.com/labels/${orderId}.pdf`,
          trackingNumber: `DHL-${Date.now()}`,
          format: 'PDF'
        };
      }

      const response = await this._request('POST', '/labels', requestData);

      return {
        success: true,
        labelUrl: response.labelUrl,
        trackingNumber: response.trackingNumber,
        format: response.format || 'PDF',
        labelContent: response.labelContent || null,
        expiresAt: response.expiresAt || null
      };
    } catch (error) {
      this.logger.error('DHL label generation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async trackShipment(params) {
    try {
      const { trackingNumber } = params;

      // In mock mode
      if (!this.token) {
        return {
          success: true,
          trackingInfo: {
            trackingNumber,
            status: 'IN_TRANSIT',
            events: [
              {
                code: 'PICKED_UP',
                description: 'Parcel picked up',
                location: 'Origin',
                timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
              },
              {
                code: 'IN_TRANSIT',
                description: 'In transit to destination',
                location: 'In transit',
                timestamp: new Date().toISOString()
              }
            ],
            estimatedDelivery: new Date(Date.now() + 1 * 24 * 60 * 60 * 1000).toISOString()
          }
        };
      }

      const response = await this._request('GET', `/tracking/${trackingNumber}`);

      return {
        success: true,
        trackingInfo: response.trackingInfo
      };
    } catch (error) {
      this.logger.error('DHL tracking failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async cancelShipment(params) {
    try {
      const { shipmentId } = params;

      if (!this.token) {
        return { success: true };
      }

      await this._request('POST', `/shipments/${shipmentId}/cancel`);

      return { success: true };
    } catch (error) {
      this.logger.error('DHL cancellation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async validateAddress(params) {
    try {
      const { address } = params;

      if (!this.token) {
        return {
          success: true,
          validated: true,
          normalized: address
        };
      }

      const response = await this._request('POST', '/address/validate', {
        address: this.formatAddress(address)
      });

      return {
        success: true,
        validated: response.validated,
        normalized: response.normalized,
        suggestions: response.suggestions || []
      };
    } catch (error) {
      this.logger.error('DHL address validation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async handleWebhook(payload) {
    try {
      const { shipmentId, status, trackingNumber, events } = payload;

      // Update shipment status in database
      if (shipmentId) {
        await this.db.query(`
          UPDATE shipment
          SET status = $1,
              tracking_events = COALESCE(tracking_events, '[]')::jsonb || $2::jsonb,
              updated_at = NOW()
          WHERE shipment_id = $3
        `, [status, JSON.stringify(events || []), shipmentId]);
      }

      return {
        success: true,
        processed: true,
        shipmentId,
        status,
        trackingNumber
      };
    } catch (error) {
      this.logger.error('DHL webhook handling failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = DHLIntegration;