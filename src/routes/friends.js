const express = require('express');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../utils/audit');
const { notify } = require('../utils/notifications');

const router = express.Router();

router.get('/', requireRole('employee'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT f.*,
              CASE WHEN f.user_id = $1 THEN f.friend_id ELSE f.user_id END AS other_user_id,
              u.full_name, u.position, u.department, u.avatar_url, u.total_score,
              (SELECT COUNT(DISTINCT a.task_id)::int FROM attempts a WHERE a.user_id = u.user_id AND a.status = 'success') AS completed_tasks,
              (SELECT COUNT(*)::int FROM user_achievements ua WHERE ua.user_id = u.user_id) AS achievements_count
       FROM friends f
       JOIN users u ON u.user_id = CASE WHEN f.user_id = $1 THEN f.friend_id ELSE f.user_id END
       WHERE f.user_id = $1 OR f.friend_id = $1
       ORDER BY f.created_at DESC`,
      [req.user.user_id]
    );
    res.json({ friends: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireRole('employee'), async (req, res, next) => {
  try {
    const friendId = Number(req.body.friend_id);
    if (!friendId || friendId === req.user.user_id) return res.status(400).json({ message: 'Некорректный пользователь.' });
    const target = await db.query('SELECT user_id, full_name FROM users WHERE user_id = $1 AND role = $2 AND status = $3', [friendId, 'employee', 'active']);
    if (!target.rows[0]) return res.status(404).json({ message: 'Сотрудник не найден.' });

    const existing = await db.query(
      `SELECT id FROM friends
       WHERE LEAST(user_id, friend_id) = LEAST($1::int, $2::int)
         AND GREATEST(user_id, friend_id) = GREATEST($1::int, $2::int)`,
      [req.user.user_id, friendId]
    );
    const result = existing.rows[0]
      ? await db.query(
          `UPDATE friends SET user_id = $1, friend_id = $2, status = 'pending', updated_at = NOW()
           WHERE id = $3 RETURNING *`,
          [req.user.user_id, friendId, existing.rows[0].id]
        )
      : await db.query(
          `INSERT INTO friends (user_id, friend_id, status)
           VALUES ($1, $2, 'pending')
           RETURNING *`,
          [req.user.user_id, friendId]
        );
    await audit(req.user.user_id, 'send_friend_request', { friend_id: friendId });
    await notify(friendId, 'Новая заявка в друзья', `${req.user.full_name} хочет добавить вас в друзья.`);
    res.status(201).json({ request: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', requireRole('employee'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = req.body.status === 'accepted' ? 'accepted' : 'rejected';
    const result = await db.query(
      `UPDATE friends SET status = $1, updated_at = NOW()
       WHERE id = $2 AND friend_id = $3
       RETURNING *`,
      [status, id, req.user.user_id]
    );
    if (!result.rows[0]) return res.status(404).json({ message: 'Заявка не найдена.' });
    await audit(req.user.user_id, 'respond_friend_request', { request_id: id, status });
    await notify(result.rows[0].user_id, 'Ответ на заявку в друзья', `${req.user.full_name} изменил статус заявки: ${status}.`);
    res.json({ request: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
