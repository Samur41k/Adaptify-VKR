const express = require('express');
const db = require('../config/db');
const { requireAuth, publicUser } = require('../middleware/auth');
const { uploadAvatar } = require('../middleware/upload');
const { audit } = require('../utils/audit');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.post('/avatar', requireAuth, uploadAvatar.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Выберите JPG или PNG файл до 2 МБ.' });
    const avatarUrl = `/uploads/avatars/${req.file.filename}`;
    const result = await db.query(
      'UPDATE users SET avatar_url = $1, updated_at = NOW() WHERE user_id = $2 RETURNING *',
      [avatarUrl, req.user.user_id]
    );
    await audit(req.user.user_id, 'update_avatar');
    res.json({ user: publicUser(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
