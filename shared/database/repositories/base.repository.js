// shared/database/repositories/base.repository.js
const Logger = require('../../common/logger');

class BaseRepository {
  constructor(tableName, db) {
    this.tableName = tableName;
    this.db = db;
    this.logger = new Logger(`repository-${tableName}`);
  }

  // Find by ID
  async findById(id, columns = '*') {
    const query = `SELECT ${columns} FROM ${this.tableName} WHERE ${this.getPrimaryKey()} = $1`;
    const result = await this.db.query(query, [id]);
    return result.rows[0] || null;
  }

  // Find by field
  async findByField(field, value, columns = '*') {
    this.assertIdentifier(field);
    this.assertColumns(columns);
    const query = `SELECT ${columns} FROM ${this.tableName} WHERE ${field} = $1`;
    const result = await this.db.query(query, [value]);
    return result.rows[0] || null;
  }

  // Find all with filters
  async findAll(filters = {}, options = {}) {
    this.assertColumns(options.columns || '*');
    let query = `SELECT ${options.columns || '*'} FROM ${this.tableName}`;
    const values = [];
    let whereClause = '';

    // Build WHERE clause
    const filterKeys = Object.keys(filters);
    filterKeys.forEach((key) => this.assertIdentifier(key));
    if (filterKeys.length > 0) {
      const conditions = filterKeys.map((key, index) => {
        values.push(filters[key]);
        return `${key} = $${index + 1}`;
      });
      whereClause = ` WHERE ${conditions.join(' AND ')}`;
    }

    query += whereClause;

    // Order by
    if (options.orderBy) {
      this.assertIdentifier(options.orderBy);
      if (!['ASC', 'DESC'].includes(String(options.orderDir || 'ASC').toUpperCase())) {
        throw new Error('Invalid sort direction');
      }
      query += ` ORDER BY ${options.orderBy} ${options.orderDir || 'ASC'}`;
    }

    // Pagination
    if (options.limit) {
      const page = Math.max(1, Number(options.page) || 1);
      const limit = Math.max(1, Math.min(100, Number(options.limit) || 20));
      const offset = (page - 1) * limit;
      query += ` LIMIT $${values.length + 1} OFFSET $${values.length + 2}`;
      values.push(limit, offset);
    }

    const result = await this.db.query(query, values);
    return result.rows;
  }

  // Create
  async create(data, returning = '*') {
    const keys = Object.keys(data);
    keys.forEach((key) => this.assertIdentifier(key));
    this.assertColumns(returning);
    const values = Object.values(data);
    const placeholders = keys.map((_, i) => `$${i + 1}`);

    const query = `
      INSERT INTO ${this.tableName} (${keys.join(', ')})
      VALUES (${placeholders.join(', ')})
      RETURNING ${returning}
    `;

    const result = await this.db.query(query, values);
    return result.rows[0] || null;
  }

  // Update
  async update(id, data, returning = '*') {
    const keys = Object.keys(data);
    keys.forEach((key) => this.assertIdentifier(key));
    this.assertColumns(returning);
    if (keys.length === 0) return this.findById(id, returning);
    const values = Object.values(data);
    
    // Build SET clause
    const setClause = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
    values.push(id);

    const query = `
      UPDATE ${this.tableName}
      SET ${setClause}, updated_at = NOW()
      WHERE ${this.getPrimaryKey()} = $${values.length}
      RETURNING ${returning}
    `;

    const result = await this.db.query(query, values);
    return result.rows[0] || null;
  }

  // Delete (hard delete)
  async delete(id) {
    const query = `DELETE FROM ${this.tableName} WHERE ${this.getPrimaryKey()} = $1`;
    const result = await this.db.query(query, [id]);
    return result.rowCount > 0;
  }

  // Soft delete (if has is_active or deleted_at)
  async softDelete(id) {
    const query = `
      UPDATE ${this.tableName}
      SET is_active = false, updated_at = NOW()
      WHERE ${this.getPrimaryKey()} = $1
      RETURNING *
    `;
    const result = await this.db.query(query, [id]);
    return result.rows[0] || null;
  }

  // Count records
  async count(filters = {}) {
    let query = `SELECT COUNT(*) FROM ${this.tableName}`;
    const values = [];
    
    const filterKeys = Object.keys(filters);
    filterKeys.forEach((key) => this.assertIdentifier(key));
    if (filterKeys.length > 0) {
      const conditions = filterKeys.map((key, index) => {
        values.push(filters[key]);
        return `${key} = $${index + 1}`;
      });
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    const result = await this.db.query(query, values);
    return parseInt(result.rows[0].count);
  }

  // Transaction helper
  async transaction(callback) {
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // Get primary key - override in child
  getPrimaryKey() {
    return 'id';
  }

  // Build pagination response
  buildPaginationResponse(rows, total, page, limit) {
    return {
      data: rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  assertIdentifier(value) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(value))) {
      throw new Error(`Invalid SQL identifier: ${value}`);
    }
  }

  assertColumns(value) {
    if (value === '*') return;
    String(value).split(',').map((column) => column.trim()).forEach((column) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*(\s+AS\s+[A-Za-z_][A-Za-z0-9_]*)?$/i.test(column)) {
        throw new Error(`Invalid SQL columns: ${value}`);
      }
    });
  }
}

module.exports = BaseRepository;
