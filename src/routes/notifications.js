const express = require('express');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY is_read ASC, created_at DESC LIMIT 100`,
      [req.user.user_id]
    );
    res.json({ notifications: result.rows });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const result = await db.query(
      `UPDATE notifications SET is_read = TRUE WHERE notif_id = $1 AND user_id = $2 RETURNING *`,
      [Number(req.params.id), req.user.user_id]
    );
    if (!result.rows[0]) return res.status(404).json({ message: 'Уведомление не найдено.' });
    res.json({ notification: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.post('/read-all', requireAuth, async (req, res, next) => {
  try {
    await db.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [req.user.user_id]);
    res.json({ message: 'Все уведомления прочитаны.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
