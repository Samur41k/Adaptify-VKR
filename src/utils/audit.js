const db = require('../config/db');
const logger = require('./logger');

async function audit(userId, action, details = {}) {
  try {
    await db.query(
      'INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)',
      [userId || null, action, details]
    );
  } catch (error) {
    logger.error('audit_failed', { error: error.message, action, userId });
  }
}

module.exports = { audit };
