const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { requireAuth, requireRole, publicUser } = require('../middleware/auth');
const { makeUniqueLogin, temporaryPassword } = require('../utils/passwords');
const { audit } = require('../utils/audit');
const { notify } = require('../utils/notifications');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const q = `%${String(req.query.q || '').trim()}%`;
    let result;
    if (req.user.role === 'employee') {
      result = await db.query(
        `SELECT user_id, full_name, email, position, department, avatar_url, total_score
         FROM users
         WHERE status = 'active' AND role = 'employee' AND user_id <> $1
           AND ($2 = '%%' OR full_name ILIKE $2 OR email ILIKE $2)
         ORDER BY full_name
         LIMIT 50`,
        [req.user.user_id, q]
      );
    } else if (req.user.role === 'mentor') {
      result = await db.query(
        `SELECT user_id, full_name, email, phone, position, department, role, status, total_score, start_branch, mentor_id, avatar_url, hire_date, created_at
         FROM users
         WHERE (mentor_id = $1 OR user_id = $1 OR role = 'employee')
           AND ($2 = '%%' OR full_name ILIKE $2 OR email ILIKE $2)
         ORDER BY created_at DESC
         LIMIT 100`,
        [req.user.user_id, q]
      );
    } else {
      result = await db.query(
        `SELECT user_id, full_name, email, phone, position, department, role, status, total_score, start_branch, mentor_id, avatar_url, hire_date, created_at
         FROM users
         WHERE ($1 = '%%' OR full_name ILIKE $1 OR email ILIKE $1 OR login ILIKE $1)
         ORDER BY created_at DESC
         LIMIT 200`,
        [q]
      );
    }
    res.json({ users: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/mentors', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT user_id, full_name, email, position, department
       FROM users WHERE role IN ('mentor', 'hr') AND status = 'active'
       ORDER BY full_name`
    );
    res.json({ mentors: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const { full_name, email, phone, position, department, role = 'employee', mentor_id, start_branch, hire_date } = req.body;
    if (!full_name || !email) return res.status(400).json({ message: 'ФИО и рабочая почта обязательны.' });
    if (!['employee', 'mentor', 'hr', 'admin'].includes(role)) return res.status(400).json({ message: 'Некорректная роль.' });
    if (role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ message: 'Создавать администратора может только Super Admin.' });

    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);

    const created = await db.transaction(async (client) => {
      const login = await makeUniqueLogin(client, full_name);
      const result = await client.query(
        `INSERT INTO users (full_name, email, phone, position, department, role, login, password_hash, mentor_id, start_branch, hire_date, created_by, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 'Общий онбординг'), COALESCE($11::date, CURRENT_DATE), $12, TRUE)
         RETURNING *`,
        [full_name, email, phone || null, position || null, department || null, role, login, passwordHash, mentor_id || null, start_branch || null, hire_date || null, req.user.user_id]
      );
      await client.query(
        'INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)',
        [req.user.user_id, 'create_user', { created_user_id: result.rows[0].user_id, role }]
      );
      return result.rows[0];
    });

    await notify(created.user_id, 'Добро пожаловать в Adaptify', 'HR создал для вас учётную запись. При первом входе смените временный пароль.');
    res.status(201).json({ user: publicUser(created), credentials: { login: created.login, temporary_password: password } });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Пользователь с такой почтой уже существует.' });
    next(error);
  }
});

router.patch('/:id', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const { full_name, email, phone, position, department, role, status, mentor_id, start_branch, hire_date } = req.body;
    if (role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ message: 'Назначать Super Admin может только Super Admin.' });

    const result = await db.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           email = COALESCE($2, email),
           phone = COALESCE($3, phone),
           position = COALESCE($4, position),
           department = COALESCE($5, department),
           role = COALESCE($6, role),
           status = COALESCE($7, status),
           mentor_id = COALESCE($8, mentor_id),
           start_branch = COALESCE($9, start_branch),
           hire_date = COALESCE($10::date, hire_date),
           updated_at = NOW()
       WHERE user_id = $11
       RETURNING *`,
      [full_name || null, email || null, phone || null, position || null, department || null, role || null, status || null, mentor_id || null, start_branch || null, hire_date || null, userId]
    );
    if (!result.rows[0]) return res.status(404).json({ message: 'Пользователь не найден.' });
    await audit(req.user.user_id, 'update_user', { updated_user_id: userId });
    res.json({ user: publicUser(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/reset-password', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const password = temporaryPassword();
    const hash = await bcrypt.hash(password, 10);
    const result = await db.query(
      `UPDATE users SET password_hash = $1, must_change_password = TRUE, updated_at = NOW()
       WHERE user_id = $2 RETURNING user_id, login, full_name`,
      [hash, userId]
    );
    if (!result.rows[0]) return res.status(404).json({ message: 'Пользователь не найден.' });
    await audit(req.user.user_id, 'reset_user_password', { target_user_id: userId });
    await notify(userId, 'Пароль сброшен', 'HR выдал новый временный пароль. При следующем входе смените его.');
    res.json({ credentials: { login: result.rows[0].login, temporary_password: password } });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/block', requireRole('hr', 'admin'), async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const status = req.body.status === 'active' ? 'active' : 'blocked';
    const result = await db.query('UPDATE users SET status = $1 WHERE user_id = $2 RETURNING user_id, status', [status, userId]);
    if (!result.rows[0]) return res.status(404).json({ message: 'Пользователь не найден.' });
    await audit(req.user.user_id, status === 'blocked' ? 'block_user' : 'unblock_user', { target_user_id: userId });
    res.json({ user: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
