
// services/integration-service/src/services/label-generation.service.js
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class LabelGenerationService {
  constructor({ carrierRepository, carriers, shipmentRepository, db }) {
    this.carrierRepository = carrierRepository;
    this.carriers = carriers;
    this.shipmentRepository = shipmentRepository;
    this.db = db;
    this.logger = new Logger('label-generation');
  }

  /**
   * Generate shipping label
   * @param {Object} params - Label generation parameters
   * @param {string} params.shipmentId - Shipment ID
   * @param {string} params.carrierCode - Carrier code
   * @param {Object} params.options - Label options
   * @returns {Object} { success, label, error }
   */
  async generateLabel(params) {
    try {
      const { shipmentId, carrierCode, options = {} } = params;

      // Get shipment
      const shipment = await this.shipmentRepository.findById(shipmentId);
      if (!shipment) {
        return {
          success: false,
          error: 'Shipment not found'
        };
      }

      // Get carrier integration
      const carrierIntegration = this.carriers[carrierCode.toLowerCase()];
      if (!carrierIntegration) {
        return {
          success: false,
          error: `Carrier ${carrierCode} not found`
        };
      }

      // Check if label already generated
      if (shipment.label_url) {
        return {
          success: true,
          label: {
            url: shipment.label_url,
            trackingNumber: shipment.tracking_number,
            format: shipment.label_format || 'PDF'
          },
          existing: true
        };
      }

      // Generate label via carrier integration
      const result = await carrierIntegration.generateLabel({
        shipmentId: shipment.shipment_id,
        orderId: shipment.order_id,
        reference: shipment.reference || shipment.shipment_number,
        recipient: shipment.recipient,
        sender: shipment.sender,
        parcels: shipment.parcels || [],
        serviceType: shipment.service_type || 'STANDARD',
        options: {
          labelFormat: options.format || 'PDF',
          labelSize: options.size || '4x6',
          ...options
        }
      });

      if (!result.success) {
        return {
          success: false,
          error: result.error || 'Label generation failed'
        };
      }

      // Update shipment with label info
      const updated = await this.shipmentRepository.update(shipmentId, {
        tracking_number: result.trackingNumber || shipment.tracking_number,
        label_url: result.labelUrl,
        label_format: result.format || 'PDF',
        label_content: result.labelContent || null,
        label_generated_at: new Date()
      });

      // Generate internal label PDF (for backup)
      let internalLabel = null;
      if (options.generateInternal) {
        internalLabel = await this.generateInternalLabel(updated);
      }

      return {
        success: true,
        label: {
          url: result.labelUrl,
          trackingNumber: result.trackingNumber,
          format: result.format || 'PDF',
          content: result.labelContent,
          internalLabel,
          expiresAt: result.expiresAt || null
        },
        shipment: updated
      };
    } catch (error) {
      this.logger.error('Label generation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate internal shipping label PDF
   */
  async generateInternalLabel(shipment) {
    try {
      const doc = new PDFDocument({
        size: [288, 432], // 4x6 inches in points
        margin: 20
      });

      const buffers = [];
      doc.on('data', buffers.push.bind(buffers));

      // Header
      doc.fontSize(12)
         .text('SHIPPING LABEL', { align: 'center' })
         .moveDown(0.5);

      // QR Code with tracking number
      const qrCode = await QRCode.toDataURL(shipment.tracking_number || shipment.shipment_number);
      doc.image(qrCode, 90, 60, { width: 100, height: 100 })
         .moveDown(5);

      // Shipment info
      doc.fontSize(10)
         .text(`Tracking: ${shipment.tracking_number || shipment.shipment_number}`)
         .moveDown(0.3)
         .text(`Order: ${shipment.order_number || shipment.reference || ''}`)
         .moveDown(0.3)
         .text(`Service: ${shipment.service_type || 'STANDARD'}`)
         .moveDown(0.5);

      // Sender
      doc.fontSize(10)
         .text('FROM:')
         .text(shipment.sender?.name || '')
         .text(shipment.sender?.address || '')
         .text(`${shipment.sender?.city || ''} ${shipment.sender?.postal_code || ''}`)
         .moveDown(0.5);

      // Recipient
      doc.fontSize(10)
         .text('TO:')
         .text(shipment.recipient?.name || '')
         .text(shipment.recipient?.address || '')
         .text(`${shipment.recipient?.city || ''} ${shipment.recipient?.postal_code || ''}`)
         .moveDown(0.5);

      // Parcel details
      if (shipment.parcels && shipment.parcels.length > 0) {
        doc.text('PARCEL DETAILS:');
        for (const parcel of shipment.parcels) {
          doc.text(`- ${parcel.weight_kg || 0}kg, ${parcel.dimensions || ''}`);
        }
      }

      // Footer
      doc.fontSize(8)
         .moveDown(1)
         .text(`Generated: ${new Date().toISOString()}`, { align: 'center' })
         .text(`Label ID: ${uuidv4().substring(0, 8)}`, { align: 'center' });

      doc.end();

      // Return as buffer
      return new Promise((resolve) => {
        doc.on('end', () => {
          resolve(Buffer.concat(buffers));
        });
      });
    } catch (error) {
      this.logger.error('Internal label generation failed:', error);
      return null;
    }
  }

  /**
   * Regenerate label
   */
  async regenerateLabel(shipmentId, options = {}) {
    try {
      const shipment = await this.shipmentRepository.findById(shipmentId);
      if (!shipment) {
        return {
          success: false,
          error: 'Shipment not found'
        };
      }

      // Clear existing label
      await this.shipmentRepository.update(shipmentId, {
        label_url: null,
        label_content: null,
        label_generated_at: null
      });

      // Generate new label
      return await this.generateLabel({
        shipmentId,
        carrierCode: shipment.carrier_code,
        options
      });
    } catch (error) {
      this.logger.error('Label regeneration failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = LabelGenerationService;