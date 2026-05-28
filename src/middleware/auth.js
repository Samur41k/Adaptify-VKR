const jwt = require('jsonwebtoken');
const db = require('../config/db');

function publicUser(user) {
  if (!user) return null;
  return {
    user_id: user.user_id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    position: user.position,
    department: user.department,
    role: user.role,
    login: user.login,
    avatar_url: user.avatar_url,
    total_score: user.total_score,
    status: user.status,
    start_branch: user.start_branch,
    mentor_id: user.mentor_id,
    must_change_password: user.must_change_password,
    hire_date: user.hire_date,
    created_at: user.created_at,
    last_login: user.last_login
  };
}

async function loadUser(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return next();

    const payload = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret-change-me');
    const result = await db.query(
      `SELECT * FROM users WHERE user_id = $1 AND status = 'active'`,
      [payload.user_id]
    );
    req.user = result.rows[0] || null;
    next();
  } catch (error) {
    req.user = null;
    next();
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ message: 'Требуется авторизация.' });
  const allowedWhileChanging = [
    '/api/auth/me',
    '/api/auth/password',
    '/api/auth/logout'
  ];
  if (req.user.must_change_password && !allowedWhileChanging.some((path) => req.originalUrl.startsWith(path))) {
    return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Перед работой необходимо сменить временный пароль.' });
  }
  next();
}

function requireRole(...roles) {
  return [requireAuth, (req, res, next) => {
    if (req.user.role === 'admin') return next();
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Недостаточно прав для выполнения действия.' });
    }
    next();
  }];
}

module.exports = { loadUser, requireAuth, requireRole, publicUser };
