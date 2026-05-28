const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { requireAuth, publicUser } = require('../middleware/auth');
const { audit } = require('../utils/audit');

const router = express.Router();

function sign(user) {
  return jwt.sign(
    { user_id: user.user_id, role: user.role },
    process.env.JWT_SECRET || 'dev-secret-change-me',
    { expiresIn: '8h' }
  );
}

router.post('/login', async (req, res, next) => {
  try {
    const { login, password } = req.body;
    if (!login || !password) return res.status(400).json({ message: 'Введите логин и пароль.' });

    const result = await db.query('SELECT * FROM users WHERE login = $1 OR email = $1', [login]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ message: 'Неверный логин или пароль.' });
    if (user.status === 'blocked') return res.status(403).json({ message: 'Учётная запись заблокирована.' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ message: 'Неверный логин или пароль.' });

    await db.query('UPDATE users SET last_login = NOW() WHERE user_id = $1', [user.user_id]);
    await audit(user.user_id, 'login', { login: user.login });

    res.json({ token: sign(user), user: publicUser({ ...user, last_login: new Date() }) });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await audit(req.user.user_id, 'logout');
    res.json({ message: 'Вы вышли из системы.' });
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.patch('/password', requireAuth, async (req, res, next) => {
  try {
    const { old_password, new_password } = req.body;
    if (!new_password || new_password.length < 8) {
      return res.status(400).json({ message: 'Новый пароль должен быть не короче 8 символов.' });
    }

    if (!req.user.must_change_password) {
      const ok = await bcrypt.compare(old_password || '', req.user.password_hash);
      if (!ok) return res.status(400).json({ message: 'Старый пароль указан неверно.' });
    }

    const hash = await bcrypt.hash(new_password, 10);
    await db.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE user_id = $2',
      [hash, req.user.user_id]
    );
    await audit(req.user.user_id, 'change_password');
    res.json({ message: 'Пароль изменён.' });
  } catch (error) {
    next(error);
  }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    const user = await db.query('SELECT user_id FROM users WHERE email = $1 AND status = $2', [email, 'active']);
    if (!user.rows[0]) {
      return res.json({ message: 'Если почта есть в системе, ссылка для восстановления будет создана.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    await db.query(
      `INSERT INTO password_reset_tokens (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [user.rows[0].user_id, token]
    );
    await audit(user.rows[0].user_id, 'request_password_reset');
    const resetUrl = `${process.env.APP_URL || 'http://localhost:3000'}/login.html?reset=${token}`;
    res.json({ message: 'Ссылка для восстановления создана. В production её нужно отправлять на email.', reset_url: resetUrl });
  } catch (error) {
    next(error);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, new_password } = req.body;
    if (!new_password || new_password.length < 8) return res.status(400).json({ message: 'Пароль должен быть не короче 8 символов.' });
    const reset = await db.query(
      `SELECT * FROM password_reset_tokens
       WHERE token = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [token]
    );
    if (!reset.rows[0]) return res.status(400).json({ message: 'Ссылка недействительна или устарела.' });
    const hash = await bcrypt.hash(new_password, 10);
    await db.transaction(async (client) => {
      await client.query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE user_id = $2', [hash, reset.rows[0].user_id]);
      await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [reset.rows[0].id]);
    });
    await audit(reset.rows[0].user_id, 'reset_password');
    res.json({ message: 'Пароль восстановлен. Теперь можно войти.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
