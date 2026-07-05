// services/finance-service/src/services/reconciliation.service.js
const { Logger } = require('../../../../shared');

class ReconciliationService {
  constructor({ codTransactionRepository, settlementRepository, db }) {
    this.codTransactionRepository = codTransactionRepository;
    this.settlementRepository = settlementRepository;
    this.db = db;
    this.logger = new Logger('reconciliation-service');
  }

  /**
   * Reconcile COD transactions for a driver
   * @param {Object} params - Reconciliation parameters
   * @param {string} params.driverId - Driver ID
   * @param {Date} params.date - Date to reconcile
   * @returns {Object} { success, reconciliation, error }
   */
  async reconcileDriverCOD(params) {
    try {
      const { driverId, date } = params;
      const targetDate = date || new Date();

      // Get all COD transactions for driver on this date
      const cods = await this.db.query(`
        SELECT * FROM cod_transaction
        WHERE driver_id = $1
        AND DATE(collected_at) = DATE($2)
        AND status IN ('COLLECTED', 'PENDING')
      `, [driverId, targetDate]);

      if (cods.rows.length === 0) {
        return {
          success: false,
          error: 'No COD transactions found for reconciliation'
        };
      }

      // Calculate totals
      let totalExpected = 0;
      let totalCollected = 0;
      let totalReconciled = 0;

      for (const cod of cods.rows) {
        totalExpected += parseFloat(cod.amount_expected);
        totalCollected += parseFloat(cod.amount_collected || 0);
        if (cod.status === 'RECONCILED') {
          totalReconciled += parseFloat(cod.amount_collected || 0);
        }
      }

      const discrepancy = totalCollected - totalExpected;

      // Check if already reconciled
      if (totalReconciled === totalCollected && totalReconciled > 0) {
        return {
          success: true,
          message: 'Already reconciled',
          reconciliation: {
            driverId,
            date: targetDate,
            totalExpected,
            totalCollected,
            discrepancy,
            status: 'RECONCILED'
          }
        };
      }

      // Create reconciliation record
      const reconciliationData = {
        reconciliation_id: require('uuid').v4(),
        driver_id: driverId,
        reconciliation_date: targetDate,
        total_expected: totalExpected,
        total_collected: totalCollected,
        discrepancy: discrepancy,
        status: discrepancy === 0 ? 'RECONCILED' : 'DISCREPANCY',
        reconciled_at: discrepancy === 0 ? new Date() : null,
        created_at: new Date(),
        updated_at: new Date()
      };

      const reconciliation = await this.db.query(`
        INSERT INTO driver_reconciliation (
          reconciliation_id, driver_id, reconciliation_date,
          total_expected, total_collected, discrepancy,
          status, reconciled_at, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *
      `, [
        reconciliationData.reconciliation_id,
        reconciliationData.driver_id,
        reconciliationData.reconciliation_date,
        reconciliationData.total_expected,
        reconciliationData.total_collected,
        reconciliationData.discrepancy,
        reconciliationData.status,
        reconciliationData.reconciled_at,
        reconciliationData.created_at,
        reconciliationData.updated_at
      ]);

      // Update COD transactions if reconciled
      if (discrepancy === 0) {
        for (const cod of cods.rows) {
          await this.db.query(`
            UPDATE cod_transaction
            SET status = 'RECONCILED', updated_at = NOW()
            WHERE cod_transaction_id = $1
          `, [cod.cod_transaction_id]);
        }
      }

      this.logger.info('Reconciliation completed', {
        driverId,
        date: targetDate,
        totalExpected,
        totalCollected,
        discrepancy
      });

      return {
        success: true,
        reconciliation: reconciliation.rows[0],
        transactions: cods.rows,
        summary: {
          totalExpected,
          totalCollected,
          discrepancy,
          count: cods.rows.length,
          status: discrepancy === 0 ? 'RECONCILED' : 'DISCREPANCY'
        }
      };
    } catch (error) {
      this.logger.error('Reconciliation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get reconciliation summary for a date range
   */
  async getReconciliationSummary(params) {
    try {
      const { driverId, dateFrom, dateTo } = params;

      let query = `
        SELECT 
          DATE(reconciliation_date) as date,
          driver_id,
          COUNT(*) as reconciliation_count,
          SUM(total_expected) as total_expected,
          SUM(total_collected) as total_collected,
          SUM(discrepancy) as total_discrepancy,
          COUNT(*) FILTER (WHERE status = 'RECONCILED') as reconciled_count,
          COUNT(*) FILTER (WHERE status = 'DISCREPANCY') as discrepancy_count
        FROM driver_reconciliation
        WHERE 1=1
      `;

      const values = [];
      let paramIndex = 1;

      if (driverId) {
        query += ` AND driver_id = $${paramIndex}`;
        values.push(driverId);
        paramIndex++;
      }

      if (dateFrom) {
        query += ` AND reconciliation_date >= $${paramIndex}`;
        values.push(dateFrom);
        paramIndex++;
      }

      if (dateTo) {
        query += ` AND reconciliation_date <= $${paramIndex}`;
        values.push(dateTo);
        paramIndex++;
      }

      query += ` GROUP BY DATE(reconciliation_date), driver_id ORDER BY date DESC`;

      const result = await this.db.query(query, values);

      return {
        success: true,
        data: result.rows
      };
    } catch (error) {
      this.logger.error('Get reconciliation summary failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = ReconciliationService;