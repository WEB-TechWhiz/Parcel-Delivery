// services/tracking-service/src/repositories/session.repository.js
const { BaseRepository } = require('../../../../shared');

class SessionRepository extends BaseRepository {
  constructor(db) {
    super('websocket_sessions', db);
  }

  getPrimaryKey() {
    return 'session_id';
  }

  async findBySocketId(socketId) {
    return this.findByField('socket_id', socketId);
  }

  async findByUserId(userId) {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE user_id = $1 AND disconnected_at IS NULL
      ORDER BY connected_at DESC
    `;
    const result = await this.db.query(query, [userId]);
    return result.rows;
  }

  async updateSocketId(sessionId, socketId) {
    const query = `
      UPDATE ${this.tableName}
      SET socket_id = $1, updated_at = NOW()
      WHERE session_id = $2
      RETURNING *
    `;
    const result = await this.db.query(query, [socketId, sessionId]);
    return result.rows[0] || null;
  }

  async markDisconnected(socketId) {
    const query = `
      UPDATE ${this.tableName}
      SET disconnected_at = NOW(), updated_at = NOW()
      WHERE socket_id = $1
      RETURNING *
    `;
    const result = await this.db.query(query, [socketId]);
    return result.rows[0] || null;
  }

  async getActiveSessions() {
    const query = `
      SELECT * FROM ${this.tableName}
      WHERE disconnected_at IS NULL
      ORDER BY connected_at DESC
    `;
    const result = await this.db.query(query);
    return result.rows;
  }

  async cleanupOldSessions(olderThan = '7 days') {
    const query = `
      DELETE FROM ${this.tableName}
      WHERE connected_at < NOW() - INTERVAL $1
      OR (disconnected_at IS NOT NULL AND disconnected_at < NOW() - INTERVAL $1)
    `;
    const result = await this.db.query(query, [olderThan]);
    return result.rowCount;
  }
}

module.exports = SessionRepository;