const path = require('path');
const express = require('express');
require('dotenv').config();

const { loadUser } = require('./middleware/auth');
const logger = require('./utils/logger');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const taskRoutes = require('./routes/tasks');
const attemptRoutes = require('./routes/attempts');
const achievementRoutes = require('./routes/achievements');
const leaderboardRoutes = require('./routes/leaderboard');
const friendRoutes = require('./routes/friends');
const notificationRoutes = require('./routes/notifications');
const profileRoutes = require('./routes/profile');
const dashboardRoutes = require('./routes/dashboard');
const adminRoutes = require('./routes/admin');
const exportRoutes = require('./routes/exports');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(loadUser);
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/attempts', attemptRoutes);
app.use('/api/achievements', achievementRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/exports', exportRoutes);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ message: 'API-маршрут не найден.' });
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

app.use((error, req, res, next) => {
  logger.error('server_error', { message: error.message, stack: error.stack });
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'Файл слишком большой.' });
  if (error.message && (error.message.includes('Можно загрузить') || error.message.includes('Файл такого типа'))) {
    return res.status(400).json({ message: error.message });
  }
  res.status(500).json({ message: 'Внутренняя ошибка сервера.' });
});

app.listen(PORT, () => {
  logger.info(`Adaptify started: http://localhost:${PORT}`);
});
