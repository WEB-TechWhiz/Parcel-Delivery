// services/auth-service/src/repositories/user.repository.js
const { BaseRepository } = require('../../../../shared');

class UserRepository extends BaseRepository {
  constructor(db) {
    super('users', db);
  }

  getPrimaryKey() {
    return 'user_id';
  }

  async findByEmail(email) {
    return this.findByField('email', email);
  }

  async findByPhone(phone) {
    return this.findByField('phone', phone);
  }

  async findByRefreshToken(refreshToken) {
    return this.findByField('refresh_token', refreshToken);
  }

  async updateRefreshToken(userId, refreshToken, expiresAt) {
    const query = `
      UPDATE users
      SET refresh_token = $1, refresh_token_expires_at = $2, updated_at = NOW()
      WHERE user_id = $3
      RETURNING *
    `;
    const result = await this.db.query(query, [refreshToken, expiresAt, userId]);
    return result.rows[0] || null;
  }

  async deactivate(userId) {
    const query = `
      UPDATE users
      SET is_active = false, updated_at = NOW()
      WHERE user_id = $1
      RETURNING *
    `;
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  async activate(userId) {
    const query = `
      UPDATE users
      SET is_active = true, updated_at = NOW()
      WHERE user_id = $1
      RETURNING *
    `;
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  async findWithFilters(filters, options = {}) {
    const result = await this.findAll(filters, options);
    const total = await this.count(filters);
    return this.buildPaginationResponse(result, total, options.page || 1, options.limit || 20);
  }

  async updateLastLogin(userId) {
    const query = `
      UPDATE users
      SET last_login_at = NOW(), updated_at = NOW()
      WHERE user_id = $1
      RETURNING *
    `;
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  async findByRole(role) {
    return this.findAll({ role, is_active: true });
  }

  async findByWarehouse(warehouseId) {
    const query = `
      SELECT * FROM users
      WHERE warehouse_id = $1 AND is_active = true
      ORDER BY full_name
    `;
    const result = await this.db.query(query, [warehouseId]);
    return result.rows;
  }
}

module.exports = UserRepository;