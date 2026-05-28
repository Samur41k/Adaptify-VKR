const db = require('../config/db');

async function notify(userId, title, message) {
  if (!userId) return;
  await db.query(
    'INSERT INTO notifications (user_id, title, message) VALUES ($1, $2, $3)',
    [userId, title, message]
  );
}

async function notifyRole(role, title, message) {
  const users = await db.query('SELECT user_id FROM users WHERE role = $1 AND status = $2', [role, 'active']);
  await Promise.all(users.rows.map((user) => notify(user.user_id, title, message)));
}

async function notifyHrAndMentor(employeeId, title, message) {
  const employee = await db.query('SELECT mentor_id FROM users WHERE user_id = $1', [employeeId]);
  const mentorId = employee.rows[0]?.mentor_id;
  await notifyRole('hr', title, message);
  if (mentorId) await notify(mentorId, title, message);
}

module.exports = { notify, notifyRole, notifyHrAndMentor };
