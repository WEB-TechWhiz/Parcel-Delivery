// services/notification-service/src/services/email.service.js
const nodemailer = require('nodemailer');
const handlebars = require('handlebars');
const { Logger } = require('../../../../shared');

class EmailService {
  constructor({ db }) {
    this.db = db;
    this.logger = new Logger('email-service');
    this.transporter = null;
    this.fromEmail = process.env.EMAIL_FROM;
  }

  async initialize() {
    const host = process.env.EMAIL_HOST;
    const port = parseInt(process.env.EMAIL_PORT);
    const user = process.env.EMAIL_USER;
    const pass = process.env.EMAIL_PASSWORD;

    if (host && user && pass) {
      this.transporter = nodemailer.createTransport({
        host: host,
        port: port,
        secure: port === 465,
        auth: { user, pass }
      });
      this.logger.info('Email service initialized');
    } else {
      this.logger.warn('Email service running in mock mode');
    }
  }

  async send({ to, subject, html, templateId, data }) {
    try {
      if (!to || !subject || !html) {
        return {
          success: false,
          error: 'To, subject, and html are required'
        };
      }

      this.logger.info('Sending email', { to, subject, templateId });

      // Render template if data provided
      let emailHtml = html;
      if (data && templateId) {
        const template = handlebars.compile(html);
        emailHtml = template(data);
      }

      if (!this.transporter) {
        // Mock mode
        this.logger.info('Email mock mode - would send:', { to, subject, html: emailHtml });
        return {
          success: true,
          messageId: `mock_${Date.now()}`
        };
      }

      // Send email
      const info = await this.transporter.sendMail({
        from: this.fromEmail,
        to: to,
        subject: subject,
        html: emailHtml
      });

      this.logger.info('Email sent', { to, messageId: info.messageId });

      return {
        success: true,
        messageId: info.messageId
      };
    } catch (error) {
      this.logger.error('Email send failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = EmailService;