// services/finance-service/src/services/settlement.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class SettlementService {
  constructor({ settlementRepository, driverPayoutRepository, codTransactionRepository, db }) {
    this.settlementRepository = settlementRepository;
    this.driverPayoutRepository = driverPayoutRepository;
    this.codTransactionRepository = codTransactionRepository;
    this.db = db;
    this.logger = new Logger('settlement-service');
  }

  /**
   * Create settlement for driver
   * @param {Object} params - Settlement parameters
   * @param {string} params.driverId - Driver ID
   * @param {Date} params.periodStart - Start of period
   * @param {Date} params.periodEnd - End of period
   * @param {number} params.feeRate - Fee rate (percentage)
   * @returns {Object} { success, settlement, error }
   */
  async createDriverSettlement(params) {
    try {
      const { driverId, periodStart, periodEnd, feeRate = 0.10 } = params;

      // Get COD transactions for period
      const cods = await this.db.query(`
        SELECT * FROM cod_transaction
        WHERE driver_id = $1
        AND collected_at BETWEEN $2 AND $3
        AND status = 'RECONCILED'
      `, [driverId, periodStart, periodEnd]);

      if (cods.rows.length === 0) {
        return {
          success: false,
          error: 'No reconciled COD transactions found for settlement'
        };
      }

      // Calculate amounts
      let grossAmount = 0;
      for (const cod of cods.rows) {
        grossAmount += parseFloat(cod.amount_collected || 0);
      }

      const feeAmount = grossAmount * feeRate;
      const netAmount = grossAmount - feeAmount;

      // Check for existing settlement
      const existing = await this.settlementRepository.findByDriverAndPeriod(
        driverId,
        periodStart,
        periodEnd
      );

      if (existing) {
        return {
          success: false,
          error: 'Settlement already exists for this period'
        };
      }

      // Create settlement
      const settlementData = {
        settlement_id: uuidv4(),
        settlement_number: `SET-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        driver_id: driverId,
        period_start: periodStart,
        period_end: periodEnd,
        gross_amount: grossAmount,
        fee_amount: feeAmount,
        net_amount: netAmount,
        fee_rate: feeRate,
        currency: 'IDR',
        status: 'PENDING',
        created_at: new Date(),
        updated_at: new Date()
      };

      const settlement = await this.settlementRepository.create(settlementData);

      // Link COD transactions to settlement
      for (const cod of cods.rows) {
        await this.db.query(`
          UPDATE cod_transaction
          SET settlement_id = $1, updated_at = NOW()
          WHERE cod_transaction_id = $2
        `, [settlement.settlement_id, cod.cod_transaction_id]);
      }

      // Create driver payout record
      const payoutData = {
        payout_id: uuidv4(),
        settlement_id: settlement.settlement_id,
        driver_id: driverId,
        amount: netAmount,
        status: 'PENDING',
        created_at: new Date(),
        updated_at: new Date()
      };

      await this.driverPayoutRepository.create(payoutData);

      this.logger.info('Settlement created', {
        driverId,
        settlementId: settlement.settlement_id,
        grossAmount,
        netAmount,
        periodStart,
        periodEnd
      });

      return {
        success: true,
        settlement,
        transactions: cods.rows,
        payout: payoutData,
        summary: {
          grossAmount,
          feeAmount,
          netAmount,
          transactionCount: cods.rows.length
        }
      };
    } catch (error) {
      this.logger.error('Create settlement failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Process settlement (initiate payment)
   */
  async processSettlement(settlementId, paymentDetails) {
    try {
      const settlement = await this.settlementRepository.findById(settlementId);
      if (!settlement) {
        return {
          success: false,
          error: 'Settlement not found'
        };
      }

      if (settlement.status !== 'PENDING') {
        return {
          success: false,
          error: `Settlement is already ${settlement.status}`
        };
      }

      // Update settlement
      const updated = await this.settlementRepository.update(settlementId, {
        status: 'PROCESSING',
        processed_at: new Date(),
        payment_method: paymentDetails.method || 'BANK_TRANSFER',
        payment_reference: paymentDetails.reference || null
      });

      // Update payout
      await this.db.query(`
        UPDATE driver_payout
        SET status = 'PROCESSING', updated_at = NOW()
        WHERE settlement_id = $1
      `, [settlementId]);

      this.logger.info('Settlement processing started', {
        settlementId,
        method: paymentDetails.method
      });

      return {
        success: true,
        settlement: updated
      };
    } catch (error) {
      this.logger.error('Process settlement failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Complete settlement (payment successful)
   */
  async completeSettlement(settlementId, transactionReference) {
    try {
      const settlement = await this.settlementRepository.findById(settlementId);
      if (!settlement) {
        return {
          success: false,
          error: 'Settlement not found'
        };
      }

      if (settlement.status !== 'PROCESSING') {
        return {
          success: false,
          error: `Cannot complete settlement in ${settlement.status} status`
        };
      }

      // Update settlement
      const updated = await this.settlementRepository.update(settlementId, {
        status: 'COMPLETED',
        settled_at: new Date(),
        bank_reference: transactionReference || null
      });

      // Update payout
      await this.db.query(`
        UPDATE driver_payout
        SET status = 'COMPLETED', 
            completed_at = NOW(),
            transaction_reference = $1,
            updated_at = NOW()
        WHERE settlement_id = $2
      `, [transactionReference || null, settlementId]);

      this.logger.info('Settlement completed', {
        settlementId,
        reference: transactionReference
      });

      return {
        success: true,
        settlement: updated
      };
    } catch (error) {
      this.logger.error('Complete settlement failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = SettlementService;