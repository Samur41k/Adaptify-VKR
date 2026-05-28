const express = require('express');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../utils/audit');

const router = express.Router();

router.get('/logs', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT l.*, u.full_name, u.login
       FROM audit_logs l
       LEFT JOIN users u ON u.user_id = l.user_id
       ORDER BY l.created_at DESC
       LIMIT 300`
    );
    res.json({ logs: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/settings', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM system_settings ORDER BY key');
    res.json({ settings: result.rows });
  } catch (error) {
    next(error);
  }
});

router.patch('/settings/:key', requireRole('admin'), async (req, res, next) => {
  try {
    const result = await db.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
       RETURNING *`,
      [req.params.key, JSON.stringify(req.body.value ?? req.body)]
    );
    await audit(req.user.user_id, 'update_setting', { key: req.params.key });
    res.json({ setting: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.post('/backup', requireRole('admin'), async (req, res, next) => {
  try {
    await audit(req.user.user_id, 'request_backup');
    res.json({
      message: 'Команда для резервного копирования сформирована. Запустите её на сервере.',
      command: 'pg_dump "$DATABASE_URL" > adaptify_backup.sql'
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
