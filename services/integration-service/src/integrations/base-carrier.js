// services/integration-service/src/integrations/base-carrier.js
// Base class for all carrier integrations

class BaseCarrierIntegration {
  constructor(config) {
    this.config = config;
    this.carrierCode = config.code || 'UNKNOWN';
    this.carrierName = config.name || 'Unknown Carrier';
    this.isInitialized = false;
    this.logger = config.logger;
  }

  async initialize() {
    this.isInitialized = true;
    this.logger.info(`${this.carrierName} integration initialized`);
  }

  /**
   * Get shipping rates
   * @param {Object} params - Rate request parameters
   * @returns {Object} { success, rates, error }
   */
  async getRates(params) {
    throw new Error('getRates must be implemented by subclass');
  }

  /**
   * Generate shipping label
   * @param {Object} params - Label request parameters
   * @returns {Object} { success, labelUrl, trackingNumber, error }
   */
  async generateLabel(params) {
    throw new Error('generateLabel must be implemented by subclass');
  }

  /**
   * Track shipment
   * @param {Object} params - Tracking parameters
   * @returns {Object} { success, trackingInfo, error }
   */
  async trackShipment(params) {
    throw new Error('trackShipment must be implemented by subclass');
  }

  /**
   * Cancel shipment
   * @param {Object} params - Cancellation parameters
   * @returns {Object} { success, error }
   */
  async cancelShipment(params) {
    throw new Error('cancelShipment must be implemented by subclass');
  }

  /**
   * Validate address
   * @param {Object} params - Address validation parameters
   * @returns {Object} { success, validated, error }
   */
  async validateAddress(params) {
    throw new Error('validateAddress must be implemented by subclass');
  }

  /**
   * Handle webhook
   * @param {Object} payload - Webhook payload
   * @returns {Object} { success, processed, error }
   */
  async handleWebhook(payload) {
    throw new Error('handleWebhook must be implemented by subclass');
  }

  /**
   * Check carrier health/status
   * @returns {Object} { success, status, error }
   */
  async healthCheck() {
    return {
      success: true,
      status: 'UP',
      carrier: this.carrierCode,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Format address for carrier
   */
  formatAddress(address) {
    return {
      name: address.name || '',
      company: address.company || '',
      addressLine1: address.addressLine1 || address.line1 || '',
      addressLine2: address.addressLine2 || address.line2 || '',
      city: address.city || '',
      state: address.state || address.province || '',
      postalCode: address.postalCode || address.zip || '',
      country: address.country || 'ID',
      phone: address.phone || '',
      email: address.email || ''
    };
  }

  /**
   * Format parcel for carrier
   */
  formatParcel(parcel) {
    return {
      weight: parcel.weight_kg || parcel.weight || 1,
      length: parcel.length_cm || parcel.length || 10,
      width: parcel.width_cm || parcel.width || 10,
      height: parcel.height_cm || parcel.height || 10,
      quantity: parcel.quantity || 1
    };
  }
}

module.exports = BaseCarrierIntegration;