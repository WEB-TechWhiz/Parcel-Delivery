// services/notification-service/src/services/sms.service.js
const twilio = require('twilio');
const { Logger } = require('../../../../shared');

class SMSService {
  constructor({ db }) {
    this.db = db;
    this.logger = new Logger('sms-service');
    this.client = null;
    this.fromNumber = process.env.SMS_FROM_NUMBER;
  }

  async initialize() {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;

    if (accountSid && authToken) {
      this.client = twilio(accountSid, authToken);
      this.logger.info('Twilio SMS service initialized');
    } else {
      this.logger.warn('SMS service running in mock mode');
    }
  }

  async send({ to, body, templateId }) {
    try {
      // Validate phone number
      if (!to || !body) {
        return {
          success: false,
          error: 'Phone number and body are required'
        };
      }

      this.logger.info('Sending SMS', { to, templateId });

      if (!this.client) {
        // Mock mode
        this.logger.info('SMS mock mode - would send:', { to, body });
        return {
          success: true,
          sid: `mock_${Date.now()}`,
          status: 'sent'
        };
      }

      // Send SMS via Twilio
      const message = await this.client.messages.create({
        body: body,
        from: this.fromNumber,
        to: to
      });

      this.logger.info('SMS sent', { to, sid: message.sid });

      return {
        success: true,
        sid: message.sid,
        status: message.status
      };
    } catch (error) {
      this.logger.error('SMS send failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async getStatus(messageSid) {
    try {
      if (!this.client) {
        return { status: 'sent' };
      }

      const message = await this.client.messages(messageSid).fetch();
      return {
        status: message.status,
        errorCode: message.errorCode,
        errorMessage: message.errorMessage
      };
    } catch (error) {
      this.logger.error('Get SMS status failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = SMSService;