// services/notification-service/src/services/notification.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class NotificationService {
  constructor({
    notificationRepository,
    smsService,
    emailService,
    pushService,
    templateService,
    db
  }) {
    this.notificationRepository = notificationRepository;
    this.smsService = smsService;
    this.emailService = emailService;
    this.pushService = pushService;
    this.templateService = templateService;
    this.db = db;
    this.logger = new Logger('notification-service');
  }

  /**
   * Send notification
   * @param {Object} params - Notification parameters
   * @param {string} params.orderId - Order ID (optional)
   * @param {string} params.customerId - Customer ID
   * @param {string} params.customerEmail - Customer email
   * @param {string} params.customerPhone - Customer phone
   * @param {string} params.templateId - Template ID or name
   * @param {Object} params.data - Template data
   * @param {Array} params.channels - ['SMS', 'EMAIL', 'PUSH']
   * @returns {Object} { success, notifications, error }
   */
  async sendNotification(params) {
    try {
      const {
        orderId,
        customerId,
        customerEmail,
        customerPhone,
        templateId,
        data,
        channels = ['SMS', 'EMAIL']
      } = params;

      // Get template
      const template = await this.templateService.getTemplate(templateId);
      if (!template) {
        throw new Error('Template not found');
      }

      // Prepare message
      const subject = template.subject ? 
        this.templateService.render(template.subject, data) : null;
      const body = this.templateService.render(template.body, data);
      const pushBody = template.pushBody ? 
        this.templateService.render(template.pushBody, data) : body;

      const notifications = [];

      // Send SMS
      if (channels.includes('SMS') && customerPhone) {
        const smsResult = await this.smsService.send({
          to: customerPhone,
          body: body,
          templateId: template.sms_template_id
        });

        notifications.push({
          channel: 'SMS',
          recipient: customerPhone,
          ...smsResult
        });
      }

      // Send Email
      if (channels.includes('EMAIL') && customerEmail) {
        const emailResult = await this.emailService.send({
          to: customerEmail,
          subject: subject || 'Notification',
          html: body,
          templateId: template.email_template_id,
          data: data
        });

        notifications.push({
          channel: 'EMAIL',
          recipient: customerEmail,
          ...emailResult
        });
      }

      // Send Push
      if (channels.includes('PUSH') && customerId) {
        const pushResult = await this.pushService.send({
          userId: customerId,
          title: subject || 'Notification',
          body: pushBody,
          data: {
            orderId: orderId,
            ...data
          }
        });

        notifications.push({
          channel: 'PUSH',
          recipient: customerId,
          ...pushResult
        });
      }

      // Log notifications
      for (const notif of notifications) {
        await this.notificationRepository.create({
          notification_id: uuidv4(),
          order_id: orderId || null,
          customer_id: customerId || null,
          channel: notif.channel,
          recipient: notif.recipient,
          subject: notif.subject || null,
          body: body,
          template_id: template.template_id,
          is_sent: notif.success,
          sent_at: notif.success ? new Date() : null,
          error_message: notif.error || null,
          created_at: new Date()
        });
      }

      const allSuccessful = notifications.every(n => n.success);

      return {
        success: allSuccessful,
        notifications,
        summary: {
          total: notifications.length,
          successful: notifications.filter(n => n.success).length,
          failed: notifications.filter(n => !n.success).length
        }
      };
    } catch (error) {
      this.logger.error('Send notification failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Send order status notification
   */
  async sendOrderNotification(orderId, eventType, data) {
    try {
      // Get order details
      const order = await this.db.query(`
        SELECT o.*, c.full_name, c.email, c.phone, c.customer_id
        FROM "order" o
        JOIN customer c ON o.customer_id = c.customer_id
        WHERE o.order_id = $1
      `, [orderId]);

      if (order.rows.length === 0) {
        return {
          success: false,
          error: 'Order not found'
        };
      }

      const orderData = order.rows[0];

      // Get template for event
      const template = await this.db.query(`
        SELECT * FROM notification_template
        WHERE event_type = $1 AND is_active = true
        ORDER BY priority ASC
        LIMIT 1
      `, [eventType]);

      if (template.rows.length === 0) {
        return {
          success: false,
          error: 'No template found for event type'
        };
      }

      const templateData = template.rows[0];

      // Prepare data for template
      const templateContext = {
        name: orderData.full_name,
        orderNumber: orderData.order_number,
        orderId: orderData.order_id,
        recipientName: orderData.recipient_name,
        recipientAddress: orderData.recipient_address,
        expectedDelivery: orderData.expected_delivery,
        status: orderData.status,
        ...data
      };

      // Send notification
      return await this.sendNotification({
        orderId: orderId,
        customerId: orderData.customer_id,
        customerEmail: orderData.email,
        customerPhone: orderData.phone,
        templateId: templateData.template_id,
        data: templateContext,
        channels: ['SMS', 'EMAIL', 'PUSH']
      });
    } catch (error) {
      this.logger.error('Send order notification failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = NotificationService;