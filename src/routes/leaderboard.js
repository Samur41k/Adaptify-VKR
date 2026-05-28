const express = require('express');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const top = await db.query(
      `SELECT user_id, full_name, position, department, avatar_url, total_score,
              RANK() OVER (ORDER BY total_score DESC, user_id ASC)::int AS rank,
              (SELECT COUNT(*)::int FROM user_achievements ua WHERE ua.user_id = users.user_id) AS achievements_count
       FROM users
       WHERE role = 'employee' AND status = 'active'
       ORDER BY total_score DESC, user_id ASC
       LIMIT 20`
    );
    const me = await db.query(
      `SELECT * FROM (
         SELECT user_id, full_name, total_score,
                RANK() OVER (ORDER BY total_score DESC, user_id ASC)::int AS rank
         FROM users
         WHERE role = 'employee' AND status = 'active'
       ) ranked
       WHERE user_id = $1`,
      [req.user.user_id]
    );
    res.json({ top: top.rows, me: me.rows[0] || null });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
