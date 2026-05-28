const express = require('express');
const db = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { audit } = require('../utils/audit');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const userId = Number(req.query.user_id || req.user.user_id);
    if (req.user.role === 'employee' && userId !== req.user.user_id) {
      return res.status(403).json({ message: 'Можно смотреть только свои ачивки.' });
    }
    const result = await db.query(
      `SELECT a.*, ua.earned_at,
              CASE WHEN ua.id IS NULL THEN FALSE ELSE TRUE END AS earned
       FROM achievements a
       LEFT JOIN user_achievements ua ON ua.ach_id = a.ach_id AND ua.user_id = $1
       ORDER BY earned DESC, a.points DESC, a.created_at ASC`,
      [userId]
    );
    res.json({ achievements: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const { name, description, type, points, condition_type, condition_value, icon } = req.body;
    if (!name || !condition_type) return res.status(400).json({ message: 'Название и условие обязательны.' });
    const result = await db.query(
      `INSERT INTO achievements (name, description, type, points, condition_type, condition_value, icon)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, '🏆'))
       RETURNING *`,
      [name, description || null, type || 'special', Number(points) || 0, condition_type, condition_value || null, icon || null]
    );
    await audit(req.user.user_id, 'create_achievement', { ach_id: result.rows[0].ach_id });
    res.status(201).json({ achievement: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Ачивка с таким правилом уже существует.' });
    next(error);
  }
});

module.exports = router;
