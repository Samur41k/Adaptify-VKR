const express = require('express');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { awardRules } = require('../utils/achievements');
const { audit } = require('../utils/audit');
const { notify } = require('../utils/notifications');

const router = express.Router();

router.get('/review', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT a.*, t.title AS task_title, t.type AS task_type, t.weight, u.full_name, u.email, u.position, u.department
       FROM attempts a
       JOIN tasks t ON t.task_id = a.task_id
       JOIN users u ON u.user_id = a.user_id
       WHERE a.status IN ('pending_review', 'needs_attention', 'revision_requested')
         AND ($1::boolean OR $2 = 'hr' OR t.created_by = $3 OR u.mentor_id = $3)
       ORDER BY a.finished_at DESC NULLS LAST, a.started_at DESC
       LIMIT 200`,
      [req.user.role === 'admin', req.user.role, req.user.user_id]
    );
    res.json({ attempts: result.rows });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/review', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const attemptId = Number(req.params.id);
    const { status, hr_comment } = req.body;
    if (!['success', 'revision_requested', 'failed'].includes(status)) {
      return res.status(400).json({ message: 'Статус проверки должен быть success, revision_requested или failed.' });
    }

    const reviewed = await db.transaction(async (client) => {
      const current = await client.query(
        `SELECT a.*, t.title, t.weight, t.task_id, t.created_by, u.mentor_id, u.full_name AS employee_name
         FROM attempts a
         JOIN tasks t ON t.task_id = a.task_id
         JOIN users u ON u.user_id = a.user_id
         WHERE a.attempt_id = $1`,
        [attemptId]
      );
      const attempt = current.rows[0];
      if (!attempt) return null;
      if (req.user.role === 'mentor' && attempt.created_by !== req.user.user_id && attempt.mentor_id !== req.user.user_id) {
        throw Object.assign(new Error('Ментор может проверять только свои задания или своих сотрудников.'), { statusCode: 403 });
      }

      const updated = await client.query(
        `UPDATE attempts
         SET status = $1, hr_comment = $2, reviewed_by = $3, reviewed_at = NOW()
         WHERE attempt_id = $4
         RETURNING *`,
        [status, hr_comment || null, req.user.user_id, attemptId]
      );

      if (status === 'success') {
        await awardRules(client, attempt.user_id, attempt);
      }
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'review_attempt', { attempt_id: attemptId, status }]);
      return { attempt: updated.rows[0], taskTitle: attempt.title, userId: attempt.user_id };
    });

    if (!reviewed) return res.status(404).json({ message: 'Попытка не найдена.' });
    const message = status === 'success'
      ? `Задание «${reviewed.taskTitle}» принято.`
      : `Задание «${reviewed.taskTitle}» требует доработки. Комментарий: ${hr_comment || 'без комментария'}`;
    await notify(reviewed.userId, 'Результат проверки', message);
    res.json({ attempt: reviewed.attempt });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    next(error);
  }
});

router.post('/users/:userId/tasks/:taskId/reset', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    const taskId = Number(req.params.taskId);
    await db.query(
      `UPDATE attempts
       SET status = 'failed', hr_comment = COALESCE(hr_comment, '') || '\nПопытки сброшены HR/ментором.'
       WHERE user_id = $1 AND task_id = $2 AND status = 'needs_attention'`,
      [userId, taskId]
    );
    await audit(req.user.user_id, 'reset_attempts', { user_id: userId, task_id: taskId });
    await notify(userId, 'Попытки сброшены', 'HR или ментор разрешил повторное прохождение задания.');
    res.json({ message: 'Счётчик попыток разблокирован.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
