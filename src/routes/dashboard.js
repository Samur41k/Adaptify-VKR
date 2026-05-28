const express = require('express');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === 'employee') {
      const result = await db.query(
        `SELECT
          (SELECT COUNT(*)::int FROM tasks t WHERE t.is_active = TRUE AND (t.branch = $2 OR t.branch = 'Общий онбординг')) AS total_tasks,
          (SELECT COUNT(DISTINCT task_id)::int FROM attempts WHERE user_id = $1 AND status = 'success') AS completed_tasks,
          (SELECT COUNT(*)::int FROM attempts WHERE user_id = $1 AND status = 'needs_attention') AS needs_attention,
          (SELECT COUNT(*)::int FROM user_achievements WHERE user_id = $1) AS achievements_count,
          (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = FALSE) AS unread_notifications,
          (SELECT total_score FROM users WHERE user_id = $1) AS total_score`,
        [req.user.user_id, req.user.start_branch]
      );
      return res.json({ dashboard: result.rows[0] });
    }

    const result = await db.query(
      `SELECT
        (SELECT COUNT(*)::int FROM users WHERE role = 'employee' AND status = 'active') AS active_employees,
        (SELECT COUNT(*)::int FROM tasks WHERE is_active = TRUE) AS active_tasks,
        (SELECT COUNT(*)::int FROM attempts WHERE status = 'pending_review') AS pending_reviews,
        (SELECT COUNT(*)::int FROM attempts WHERE status = 'needs_attention') AS needs_attention,
        (SELECT ROUND(AVG(done_count), 1) FROM (
          SELECT COUNT(DISTINCT a.task_id) AS done_count
          FROM users u LEFT JOIN attempts a ON a.user_id = u.user_id AND a.status = 'success'
          WHERE u.role = 'employee'
          GROUP BY u.user_id
        ) s) AS avg_completed_tasks,
        (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = FALSE) AS unread_notifications`,
      [req.user.user_id]
    );
    res.json({ dashboard: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
