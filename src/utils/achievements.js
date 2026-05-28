const db = require('../config/db');
const { notify } = require('./notifications');

async function createTaskAchievement(client, task) {
  const result = await client.query(
    `INSERT INTO achievements (name, description, type, points, condition_type, condition_value, icon)
     VALUES ($1, $2, 'common', $3, 'task_completed', $4, '🏅')
     ON CONFLICT (condition_type, condition_value) DO UPDATE SET name = EXCLUDED.name
     RETURNING ach_id, points, name`,
    [`Задание выполнено: ${task.title}`.slice(0, 100), 'Автоматическая ачивка за успешное завершение задания.', task.weight || 1, task.task_id]
  );
  return result.rows[0];
}

async function awardAchievement(client, userId, achievement) {
  const inserted = await client.query(
    `INSERT INTO user_achievements (user_id, ach_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, ach_id) DO NOTHING
     RETURNING id`,
    [userId, achievement.ach_id]
  );

  if (inserted.rows[0]) {
    await client.query('UPDATE users SET total_score = total_score + $1 WHERE user_id = $2', [achievement.points, userId]);
    await notify(userId, 'Новая ачивка', `Вы получили ачивку «${achievement.name}» (+${achievement.points}).`);
    return true;
  }
  return false;
}

async function getAchievementByRule(client, conditionType, conditionValue) {
  const result = await client.query(
    'SELECT ach_id, name, points FROM achievements WHERE condition_type = $1 AND condition_value IS NOT DISTINCT FROM $2',
    [conditionType, conditionValue]
  );
  return result.rows[0];
}

async function completedTasksCount(client, userId) {
  const result = await client.query(
    `SELECT COUNT(DISTINCT task_id)::int AS count
     FROM attempts
     WHERE user_id = $1 AND status = 'success'`,
    [userId]
  );
  return result.rows[0].count;
}

async function completionsToday(client, userId) {
  const result = await client.query(
    `SELECT COUNT(DISTINCT task_id)::int AS count
     FROM attempts
     WHERE user_id = $1 AND status = 'success' AND finished_at::date = CURRENT_DATE`,
    [userId]
  );
  return result.rows[0].count;
}

async function completionsThisWeek(client, userId) {
  const result = await client.query(
    `SELECT COUNT(DISTINCT task_id)::int AS count
     FROM attempts
     WHERE user_id = $1 AND status = 'success' AND finished_at >= NOW() - INTERVAL '7 days'`,
    [userId]
  );
  return result.rows[0].count;
}

async function awardRules(client, userId, task, context = {}) {
  const taskAchievement = await createTaskAchievement(client, task);
  await awardAchievement(client, userId, taskAchievement);

  const total = await completedTasksCount(client, userId);
  const milestoneRules = [
    { threshold: 5, type: 'tasks_total' },
    { threshold: 10, type: 'tasks_total' },
    { threshold: 15, type: 'tasks_total' }
  ];

  for (const rule of milestoneRules) {
    if (total >= rule.threshold) {
      const achievement = await getAchievementByRule(client, rule.type, rule.threshold);
      if (achievement) await awardAchievement(client, userId, achievement);
    }
  }

  if (context.perfectTest) {
    const achievement = await getAchievementByRule(client, 'perfect_test', 100);
    if (achievement) await awardAchievement(client, userId, achievement);
  }

  const todayCount = await completionsToday(client, userId);
  if (todayCount >= 3) {
    const achievement = await getAchievementByRule(client, 'fast_start', 3);
    if (achievement) await awardAchievement(client, userId, achievement);
  }

  const weekCount = await completionsThisWeek(client, userId);
  if (weekCount >= 5) {
    const achievement = await getAchievementByRule(client, 'marathon', 5);
    if (achievement) await awardAchievement(client, userId, achievement);
  }
}

module.exports = { awardRules, awardAchievement };
