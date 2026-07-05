// services/finance-service/src/controllers/cod.controller.js
const { v4: uuidv4 } = require('uuid');
const { PIIMasker } = require('../../../../shared');

class CODController {
  constructor({ codTransactionRepository, reconciliationService, db }) {
    this.codTransactionRepository = codTransactionRepository;
    this.reconciliationService = reconciliationService;
    this.db = db;
    this.piiMasker = PIIMasker;
  }

  /**
   * Create COD transaction
   */
  async createCOD(req, res) {
    try {
      const {
        orderId,
        driverId,
        amountExpected,
        amountCollected,
        currency = 'IDR',
        deliveryTaskId,
        notes
      } = req.body;

      if (!orderId || !driverId || !amountExpected) {
        return res.status(400).json({
          success: false,
          error: 'orderId, driverId, and amountExpected are required'
        });
      }

      // Check if COD already exists for order
      const existing = await this.codTransactionRepository.findByOrderId(orderId);
      if (existing) {
        return res.status(409).json({
          success: false,
          error: 'COD transaction already exists for this order'
        });
      }

      const codData = {
        cod_transaction_id: uuidv4(),
        order_id: orderId,
        driver_id: driverId,
        delivery_task_id: deliveryTaskId || null,
        amount_expected: amountExpected,
        amount_collected: amountCollected || null,
        currency: currency,
        status: amountCollected ? 'COLLECTED' : 'PENDING',
        collected_at: amountCollected ? new Date() : null,
        notes: notes || null,
        created_at: new Date(),
        updated_at: new Date()
      };

      const cod = await this.codTransactionRepository.create(codData);

      res.status(201).json({
        success: true,
        data: cod,
        message: 'COD transaction created successfully'
      });
    } catch (error) {
      console.error('Create COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create COD transaction'
      });
    }
  }

  /**
   * Collect COD
   */
  async collectCOD(req, res) {
    try {
      const { codId } = req.params;
      const { amountCollected, collectedAt, notes } = req.body;

      const cod = await this.codTransactionRepository.findById(codId);
      if (!cod) {
        return res.status(404).json({
          success: false,
          error: 'COD transaction not found'
        });
      }

      if (cod.status === 'RECONCILED') {
        return res.status(400).json({
          success: false,
          error: 'Cannot modify reconciled COD'
        });
      }

      const updated = await this.codTransactionRepository.update(codId, {
        amount_collected: amountCollected || cod.amount_expected,
        status: 'COLLECTED',
        collected_at: collectedAt || new Date(),
        notes: notes || cod.notes
      });

      res.json({
        success: true,
        data: updated,
        message: 'COD collected successfully'
      });
    } catch (error) {
      console.error('Collect COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to collect COD'
      });
    }
  }

  /**
   * Fail COD
   */
  async failCOD(req, res) {
    try {
      const { codId } = req.params;
      const { reason } = req.body;

      const cod = await this.codTransactionRepository.findById(codId);
      if (!cod) {
        return res.status(404).json({
          success: false,
          error: 'COD transaction not found'
        });
      }

      if (cod.status === 'RECONCILED') {
        return res.status(400).json({
          success: false,
          error: 'Cannot modify reconciled COD'
        });
      }

      const updated = await this.codTransactionRepository.update(codId, {
        status: 'FAILED',
        notes: reason || 'COD collection failed'
      });

      res.json({
        success: true,
        data: updated,
        message: 'COD marked as failed'
      });
    } catch (error) {
      console.error('Fail COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to mark COD as failed'
      });
    }
  }

  /**
   * Reconcile COD
   */
  async reconcileCOD(req, res) {
    try {
      const { codId } = req.params;

      const cod = await this.codTransactionRepository.findById(codId);
      if (!cod) {
        return res.status(404).json({
          success: false,
          error: 'COD transaction not found'
        });
      }

      if (cod.status !== 'COLLECTED') {
        return res.status(400).json({
          success: false,
          error: `Cannot reconcile COD in ${cod.status} status`
        });
      }

      const updated = await this.codTransactionRepository.update(codId, {
        status: 'RECONCILED'
      });

      res.json({
        success: true,
        data: updated,
        message: 'COD reconciled successfully'
      });
    } catch (error) {
      console.error('Reconcile COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to reconcile COD'
      });
    }
  }

  /**
   * List COD transactions
   */
  async listCOD(req, res) {
    try {
      const {
        page = 1,
        limit = 20,
        driverId,
        orderId,
        status,
        dateFrom,
        dateTo
      } = req.query;

      const filters = {};
      if (driverId) filters.driver_id = driverId;
      if (orderId) filters.order_id = orderId;
      if (status) filters.status = status;
      if (dateFrom) filters.collected_at_gte = dateFrom;
      if (dateTo) filters.collected_at_lte = dateTo;

      const result = await this.codTransactionRepository.findWithFilters(
        filters,
        {
          page: parseInt(page),
          limit: parseInt(limit),
          orderBy: 'collected_at',
          orderDir: 'DESC'
        }
      );

      // Mask PII for finance
      const maskedData = result.data.map(item =>
        this.piiMasker.maskData(item, 'masked_financial')
      );

      res.json({
        success: true,
        data: {
          transactions: maskedData,
          pagination: result.pagination
        }
      });
    } catch (error) {
      console.error('List COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list COD transactions'
      });
    }
  }

  /**
   * Get COD by ID
   */
  async getCOD(req, res) {
    try {
      const { codId } = req.params;

      const cod = await this.codTransactionRepository.findById(codId);
      if (!cod) {
        return res.status(404).json({
          success: false,
          error: 'COD transaction not found'
        });
      }

      const masked = this.piiMasker.maskData(cod, 'masked_financial');

      res.json({
        success: true,
        data: masked
      });
    } catch (error) {
      console.error('Get COD error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get COD transaction'
      });
    }
  }
}

module.exports = CODController;