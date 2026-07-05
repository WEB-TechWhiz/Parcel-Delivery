// services/analytics-service/src/services/report-generator.service.js
const PDFDocument = require('pdfkit');
const Excel = require('exceljs');
const { Logger } = require('../../../../shared');

class ReportGeneratorService {
  constructor({ reportRepository, analyticsRepository, db }) {
    this.reportRepository = reportRepository;
    this.analyticsRepository = analyticsRepository;
    this.db = db;
    this.logger = new Logger('report-generator');
  }

  /**
   * Generate report
   * @param {Object} params - Report parameters
   * @param {string} params.type - Report type (DAILY, WEEKLY, MONTHLY, CUSTOM)
   * @param {string} params.format - Report format (PDF, EXCEL, CSV)
   * @param {Date} params.startDate - Start date
   * @param {Date} params.endDate - End date
   * @param {Array} params.sections - Report sections to include
   * @returns {Object} { success, report, error }
   */
  async generateReport(params) {
    try {
      const { type, format, startDate, endDate, sections = [] } = params;

      // Validate dates
      if (!startDate || !endDate) {
        return {
          success: false,
          error: 'Start date and end date are required'
        };
      }

      // Get data for report
      const data = await this.collectReportData(startDate, endDate, sections);

      // Generate report based on format
      let reportContent;
      let fileName;

      switch (format) {
        case 'PDF':
          reportContent = await this.generatePDF(data, params);
          fileName = `report_${type}_${startDate.toISOString().split('T')[0]}.pdf`;
          break;
        case 'EXCEL':
          reportContent = await this.generateExcel(data, params);
          fileName = `report_${type}_${startDate.toISOString().split('T')[0]}.xlsx`;
          break;
        case 'CSV':
          reportContent = await this.generateCSV(data, params);
          fileName = `report_${type}_${startDate.toISOString().split('T')[0]}.csv`;
          break;
        default:
          return {
            success: false,
            error: `Unsupported format: ${format}`
          };
      }

      // Save report record
      const reportData = {
        report_id: require('uuid').v4(),
        report_number: `RPT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: type,
        format: format,
        start_date: startDate,
        end_date: endDate,
        file_name: fileName,
        content: reportContent.toString('base64'),
        file_size: reportContent.length,
        generated_by: params.userId || 'SYSTEM',
        generated_at: new Date(),
        created_at: new Date()
      };

      const report = await this.reportRepository.create(reportData);

      return {
        success: true,
        report,
        content: reportContent,
        fileName
      };
    } catch (error) {
      this.logger.error('Report generation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Collect data for report
   */
  async collectReportData(startDate, endDate, sections) {
    const data = {};

    // Order data
    if (sections.includes('orders') || sections.length === 0) {
      data.orders = await this.db.query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE status = 'DELIVERED') as delivered,
          COUNT(*) FILTER (WHERE status = 'FAILED_DELIVERY') as failed,
          COUNT(*) FILTER (WHERE status = 'RETURNED') as returned,
          COUNT(*) FILTER (WHERE status = 'CANCELLED') as cancelled,
          SUM(declared_value) as total_value,
          SUM(shipping_fee) as total_shipping_fee,
          AVG(EXTRACT(EPOCH FROM (updated_at - created_at))) / 3600 as avg_completion_hours
        FROM "order"
        WHERE created_at BETWEEN $1 AND $2
      `, [startDate, endDate]);
    }

    // Delivery data
    if (sections.includes('delivery') || sections.length === 0) {
      data.delivery = await this.db.query(`
        SELECT 
          COUNT(*) as total_attempts,
          COUNT(*) FILTER (WHERE result = 'SUCCESS') as successful,
          COUNT(*) FILTER (WHERE result != 'SUCCESS') as failed,
          AVG(EXTRACT(EPOCH FROM (attempted_at - created_at))) / 3600 as avg_delivery_hours
        FROM delivery_attempt da
        JOIN delivery_task dt ON da.delivery_task_id = dt.delivery_task_id
        WHERE dt.created_at BETWEEN $1 AND $2
      `, [startDate, endDate]);
    }

    // Finance data
    if (sections.includes('finance') || sections.length === 0) {
      data.finance = await this.db.query(`
        SELECT 
          COUNT(*) as total_cod,
          SUM(amount_expected) as total_expected,
          SUM(amount_collected) as total_collected,
          COUNT(*) FILTER (WHERE status = 'COLLECTED') as collected,
          COUNT(*) FILTER (WHERE status = 'RECONCILED') as reconciled,
          COUNT(*) FILTER (WHERE status = 'FAILED') as failed
        FROM cod_transaction
        WHERE collected_at BETWEEN $1 AND $2
      `, [startDate, endDate]);
    }

    // Driver performance
    if (sections.includes('drivers') || sections.length === 0) {
      data.drivers = await this.db.query(`
        SELECT 
          d.driver_id,
          d.full_name,
          COUNT(DISTINCT dt.delivery_task_id) as total_tasks,
          COUNT(DISTINCT dt.delivery_task_id) FILTER (WHERE dt.status = 'COMPLETED') as completed_tasks,
          COUNT(DISTINCT da.attempt_id) FILTER (WHERE da.result = 'SUCCESS') as successful_attempts,
          AVG(EXTRACT(EPOCH FROM (dt.completed_at - dt.started_at))) / 60 as avg_delivery_minutes
        FROM driver d
        LEFT JOIN delivery_task dt ON d.driver_id = dt.driver_id
        LEFT JOIN delivery_attempt da ON dt.delivery_task_id = da.delivery_task_id
        WHERE dt.created_at BETWEEN $1 AND $2
        GROUP BY d.driver_id, d.full_name
      `, [startDate, endDate]);
    }

    // Warehouse data
    if (sections.includes('warehouses') || sections.length === 0) {
      data.warehouses = await this.db.query(`
        SELECT 
          w.warehouse_id,
          w.name,
          COUNT(DISTINCT se.scan_event_id) FILTER (WHERE se.event_type = 'INBOUND_SCAN') as inbound,
          COUNT(DISTINCT se.scan_event_id) FILTER (WHERE se.event_type = 'OUTBOUND_SCAN') as outbound,
          COUNT(DISTINCT t.trip_id) FILTER (WHERE t.origin_warehouse_id = w.warehouse_id) as trips_departed,
          COUNT(DISTINCT t.trip_id) FILTER (WHERE t.dest_warehouse_id = w.warehouse_id) as trips_arrived
        FROM warehouse w
        LEFT JOIN scan_event se ON w.warehouse_id = se.warehouse_id
        LEFT JOIN trip t ON w.warehouse_id = t.origin_warehouse_id OR w.warehouse_id = t.dest_warehouse_id
        WHERE se.scanned_at BETWEEN $1 AND $2 OR t.created_at BETWEEN $1 AND $2
        GROUP BY w.warehouse_id, w.name
      `, [startDate, endDate]);
    }

    return data;
  }

  /**
   * Generate PDF report
   */
  async generatePDF(data, params) {
    return new Promise((resolve) => {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const buffers = [];
      doc.on('data', buffers.push.bind(buffers));

      // Title
      doc.fontSize(20)
         .text('DELIVERY PLATFORM REPORT', { align: 'center' })
         .moveDown();

      doc.fontSize(12)
         .text(`Report Type: ${params.type}`, { align: 'center' })
         .text(`Period: ${params.startDate.toLocaleDateString()} - ${params.endDate.toLocaleDateString()}`, { align: 'center' })
         .text(`Generated: ${new Date().toLocaleString()}`, { align: 'center' })
         .moveDown(2);

      // Order Summary
      if (data.orders && data.orders.rows.length > 0) {
        const order = data.orders.rows[0];
        doc.fontSize(14).text('Order Summary', { underline: true }).moveDown(0.5);
        doc.fontSize(10)
           .text(`Total Orders: ${order.total || 0}`)
           .text(`Delivered: ${order.delivered || 0}`)
           .text(`Failed: ${order.failed || 0}`)
           .text(`Returned: ${order.returned || 0}`)
           .text(`Cancelled: ${order.cancelled || 0}`)
           .text(`Total Value: ${order.total_value || 0}`)
           .text(`Total Shipping Fee: ${order.total_shipping_fee || 0}`)
           .text(`Avg Completion: ${order.avg_completion_hours || 0} hours`)
           .moveDown();
      }

      // Delivery Summary
      if (data.delivery && data.delivery.rows.length > 0) {
        const delivery = data.delivery.rows[0];
        doc.fontSize(14).text('Delivery Summary', { underline: true }).moveDown(0.5);
        doc.fontSize(10)
           .text(`Total Attempts: ${delivery.total_attempts || 0}`)
           .text(`Successful: ${delivery.successful || 0}`)
           .text(`Failed: ${delivery.failed || 0}`)
           .text(`Success Rate: ${delivery.total_attempts ? ((delivery.successful / delivery.total_attempts) * 100).toFixed(2) : 0}%`)
           .text(`Avg Delivery Time: ${delivery.avg_delivery_hours || 0} hours`)
           .moveDown();
      }

      // Financial Summary
      if (data.finance && data.finance.rows.length > 0) {
        const finance = data.finance.rows[0];
        doc.fontSize(14).text('Financial Summary', { underline: true }).moveDown(0.5);
        doc.fontSize(10)
           .text(`Total COD: ${finance.total_cod || 0}`)
           .text(`Expected: ${finance.total_expected || 0}`)
           .text(`Collected: ${finance.total_collected || 0}`)
           .text(`Reconciled: ${finance.reconciled || 0}`)
           .text(`Failed: ${finance.failed || 0}`)
           .moveDown();
      }

      // Footer
      doc.fontSize(8)
         .text(`Report ID: ${Date.now()}`, { align: 'center' })
         .text('Generated by Parcel Delivery Platform', { align: 'center' });

      doc.end();
      doc.on('end', () => {
        resolve(Buffer.concat(buffers));
      });
    });
  }

  /**
   * Generate Excel report
   */
  async generateExcel(data, params) {
    const workbook = new Excel.Workbook();
    const worksheet = workbook.addWorksheet('Report');

    // Title
    worksheet.mergeCells('A1:D1');
    worksheet.getCell('A1').value = 'Delivery Platform Report';
    worksheet.getCell('A1').font = { size: 16, bold: true };
    worksheet.getCell('A1').alignment = { horizontal: 'center' };

    worksheet.addRow([]);
    worksheet.addRow(['Report Type:', params.type]);
    worksheet.addRow(['Period:', `${params.startDate.toLocaleDateString()} - ${params.endDate.toLocaleDateString()}`]);
    worksheet.addRow(['Generated:', new Date().toLocaleString()]);
    worksheet.addRow([]);

    // Order Summary
    if (data.orders && data.orders.rows.length > 0) {
      worksheet.addRow(['ORDER SUMMARY']);
      worksheet.addRow(['Metric', 'Value']);
      const order = data.orders.rows[0];
      worksheet.addRow(['Total Orders', order.total || 0]);
      worksheet.addRow(['Delivered', order.delivered || 0]);
      worksheet.addRow(['Failed', order.failed || 0]);
      worksheet.addRow(['Returned', order.returned || 0]);
      worksheet.addRow(['Cancelled', order.cancelled || 0]);
      worksheet.addRow(['Total Value', order.total_value || 0]);
      worksheet.addRow(['Total Shipping Fee', order.total_shipping_fee || 0]);
      worksheet.addRow(['Avg Completion (hrs)', order.avg_completion_hours || 0]);
      worksheet.addRow([]);
    }

    // Delivery Summary
    if (data.delivery && data.delivery.rows.length > 0) {
      worksheet.addRow(['DELIVERY SUMMARY']);
      worksheet.addRow(['Metric', 'Value']);
      const delivery = data.delivery.rows[0];
      worksheet.addRow(['Total Attempts', delivery.total_attempts || 0]);
      worksheet.addRow(['Successful', delivery.successful || 0]);
      worksheet.addRow(['Failed', delivery.failed || 0]);
      const rate = delivery.total_attempts ? ((delivery.successful / delivery.total_attempts) * 100).toFixed(2) : 0;
      worksheet.addRow(['Success Rate (%)', rate]);
      worksheet.addRow(['Avg Delivery Time (hrs)', delivery.avg_delivery_hours || 0]);
      worksheet.addRow([]);
    }

    // Apply formatting
    worksheet.columns.forEach(col => {
      col.width = 25;
    });

    return workbook.xlsx.writeBuffer();
  }

  /**
   * Generate CSV report
   */
  async generateCSV(data, params) {
    let csv = 'Report,Delivery Platform\n';
    csv += `Type,${params.type}\n`;
    csv += `Period,${params.startDate.toISOString().split('T')[0]},${params.endDate.toISOString().split('T')[0]}\n`;
    csv += `Generated,${new Date().toISOString()}\n\n`;

    // Order Summary
    if (data.orders && data.orders.rows.length > 0) {
      csv += 'ORDER SUMMARY\n';
      csv += 'Metric,Value\n';
      const order = data.orders.rows[0];
      csv += `Total Orders,${order.total || 0}\n`;
      csv += `Delivered,${order.delivered || 0}\n`;
      csv += `Failed,${order.failed || 0}\n`;
      csv += `Returned,${order.returned || 0}\n`;
      csv += `Cancelled,${order.cancelled || 0}\n`;
      csv += `Total Value,${order.total_value || 0}\n`;
      csv += `Total Shipping Fee,${order.total_shipping_fee || 0}\n`;
      csv += `Avg Completion (hrs),${order.avg_completion_hours || 0}\n\n`;
    }

    // Delivery Summary
    if (data.delivery && data.delivery.rows.length > 0) {
      csv += 'DELIVERY SUMMARY\n';
      csv += 'Metric,Value\n';
      const delivery = data.delivery.rows[0];
      csv += `Total Attempts,${delivery.total_attempts || 0}\n`;
      csv += `Successful,${delivery.successful || 0}\n`;
      csv += `Failed,${delivery.failed || 0}\n`;
      const rate = delivery.total_attempts ? ((delivery.successful / delivery.total_attempts) * 100).toFixed(2) : 0;
      csv += `Success Rate (%),${rate}\n`;
      csv += `Avg Delivery Time (hrs),${delivery.avg_delivery_hours || 0}\n`;
    }

    return Buffer.from(csv);
  }
}

module.exports = ReportGeneratorService;