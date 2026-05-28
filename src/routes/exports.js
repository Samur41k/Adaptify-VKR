const express = require('express');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../utils/audit');

const router = express.Router();

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

router.get('/employees-progress.csv', requireRole('hr', 'mentor', 'admin'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT u.full_name, u.email, u.position, u.department, u.total_score,
              COUNT(DISTINCT a.task_id) FILTER (WHERE a.status = 'success') AS completed_tasks,
              COUNT(a.attempt_id) FILTER (WHERE a.status = 'needs_attention') AS needs_attention,
              COUNT(ua.id) AS achievements
       FROM users u
       LEFT JOIN attempts a ON a.user_id = u.user_id
       LEFT JOIN user_achievements ua ON ua.user_id = u.user_id
       WHERE u.role = 'employee'
       GROUP BY u.user_id
       ORDER BY u.full_name`
    );
    const header = ['ФИО', 'Email', 'Должность', 'Отдел', 'Балл', 'Выполнено заданий', 'Нужна помощь', 'Ачивки'];
    const rows = result.rows.map((row) => [row.full_name, row.email, row.position, row.department, row.total_score, row.completed_tasks, row.needs_attention, row.achievements]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(';')).join('\n');
    await audit(req.user.user_id, 'export_progress_csv');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="adaptify-progress.csv"');
    res.send(`\uFEFF${csv}`);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
