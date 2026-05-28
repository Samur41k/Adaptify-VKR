const express = require('express');
const db = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { uploadSubmission } = require('../middleware/upload');
const { awardRules } = require('../utils/achievements');
const { audit } = require('../utils/audit');
const { notifyHrAndMentor, notify } = require('../utils/notifications');

const router = express.Router();

function normalizeAnswers(value) {
  if (Array.isArray(value)) return value.map(String).sort();
  if (value === undefined || value === null) return [];
  return [String(value)].sort();
}

function scoreAnswers(questions, answers) {
  let correct = 0;
  for (const question of questions) {
    const userAnswer = normalizeAnswers(answers[String(question.question_id)] ?? answers[question.question_id]);
    const expected = normalizeAnswers(question.correct_answers);
    if (JSON.stringify(userAnswer) === JSON.stringify(expected)) correct += 1;
  }
  return questions.length ? Math.round((correct / questions.length) * 100) : 0;
}

async function assertTaskVisibleToEmployee(user, taskId) {
  const result = await db.query(
    `SELECT t.*,
            CASE
              WHEN t.parent_task_id IS NULL THEN FALSE
              WHEN EXISTS (
                SELECT 1 FROM attempts a
                WHERE a.user_id = $1 AND a.task_id = t.parent_task_id AND a.status = 'success'
              ) THEN FALSE
              ELSE TRUE
            END AS is_locked
     FROM tasks t
     WHERE t.task_id = $2 AND t.is_active = TRUE
       AND (t.branch = $3 OR t.branch = 'Общий онбординг')`,
    [user.user_id, taskId, user.start_branch]
  );
  const task = result.rows[0];
  if (!task) return { error: { status: 404, message: 'Задание не найдено или недоступно.' } };
  if (task.is_locked) return { error: { status: 423, message: 'Сначала завершите родительское задание.' } };
  return { task };
}

async function nextAttemptNumber(client, userId, taskId) {
  const result = await client.query(
    'SELECT COALESCE(MAX(attempt_number), 0)::int + 1 AS next_number FROM attempts WHERE user_id = $1 AND task_id = $2',
    [userId, taskId]
  );
  return result.rows[0].next_number;
}

async function ensureCanRetryTest(client, userId, task) {
  const latest = await client.query(
    `SELECT * FROM attempts
     WHERE user_id = $1 AND task_id = $2
     ORDER BY attempt_number DESC, attempt_id DESC
     LIMIT 1`,
    [userId, task.task_id]
  );
  if (latest.rows[0]?.status === 'success') {
    return { ok: false, message: 'Задание уже выполнено.' };
  }
  if (latest.rows[0]?.status === 'needs_attention') {
    return { ok: false, message: 'Лимит попыток исчерпан. Ожидайте помощи HR или ментора.' };
  }
  return { ok: true };
}

async function insertQuestions(client, taskId, questions = []) {
  if (!Array.isArray(questions)) return;
  for (const item of questions) {
    if (!item.question_text && !item.question) continue;
    await client.query(
      `INSERT INTO task_questions (task_id, question_text, question_type, options, correct_answers)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
      [
        taskId,
        item.question_text || item.question,
        item.question_type || item.type || 'radio',
        JSON.stringify(item.options || []),
        JSON.stringify(item.correct_answers || item.correct || [])
      ]
    );
  }
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === 'employee') {
      const result = await db.query(
        `SELECT t.*,
                latest.attempt_id,
                latest.status AS my_status,
                latest.score_percent AS my_score,
                latest.hr_comment,
                latest.attempt_number,
                CASE
                  WHEN t.parent_task_id IS NULL THEN FALSE
                  WHEN EXISTS (
                    SELECT 1 FROM attempts pa
                    WHERE pa.user_id = $1 AND pa.task_id = t.parent_task_id AND pa.status = 'success'
                  ) THEN FALSE
                  ELSE TRUE
                END AS is_locked,
                CASE
                  WHEN t.due_days IS NULL THEN FALSE
                  WHEN latest.status = 'success' THEN FALSE
                  WHEN ($2::date + (t.due_days || ' days')::interval)::date < CURRENT_DATE THEN TRUE
                  ELSE FALSE
                END AS is_overdue,
                ($2::date + (COALESCE(t.due_days, 0) || ' days')::interval)::date AS due_at,
                (SELECT COUNT(*)::int FROM task_questions q WHERE q.task_id = t.task_id) AS question_count
         FROM tasks t
         LEFT JOIN LATERAL (
           SELECT * FROM attempts a
           WHERE a.user_id = $1 AND a.task_id = t.task_id
           ORDER BY a.attempt_number DESC, a.attempt_id DESC
           LIMIT 1
         ) latest ON TRUE
         WHERE t.is_active = TRUE AND (t.branch = $3 OR t.branch = 'Общий онбординг')
         ORDER BY is_locked ASC, is_overdue DESC, t.created_at DESC`,
        [req.user.user_id, req.user.hire_date, req.user.start_branch]
      );
      return res.json({ tasks: result.rows });
    }

    const result = await db.query(
      `SELECT t.*, u.full_name AS created_by_name,
              (SELECT COUNT(*)::int FROM attempts a WHERE a.task_id = t.task_id AND a.status = 'success') AS completed_count,
              (SELECT COUNT(*)::int FROM attempts a WHERE a.task_id = t.task_id AND a.status = 'pending_review') AS pending_count,
              (SELECT COUNT(*)::int FROM task_questions q WHERE q.task_id = t.task_id) AS question_count
       FROM tasks t
       LEFT JOIN users u ON u.user_id = t.created_by
       WHERE ($1::boolean OR t.created_by = $2 OR $3 = 'hr')
       ORDER BY t.is_active DESC, t.created_at DESC`,
      [req.user.role === 'admin', req.user.user_id, req.user.role]
    );
    res.json({ tasks: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    let taskResult;
    if (req.user.role === 'employee') {
      const visible = await assertTaskVisibleToEmployee(req.user, taskId);
      if (visible.error) return res.status(visible.error.status).json({ message: visible.error.message });
      taskResult = { rows: [visible.task] };
    } else {
      taskResult = await db.query('SELECT * FROM tasks WHERE task_id = $1', [taskId]);
      if (!taskResult.rows[0]) return res.status(404).json({ message: 'Задание не найдено.' });
    }

    const questions = await db.query(
      `SELECT question_id, question_text, question_type, options
              ${req.user.role === 'employee' ? '' : ', correct_answers'}
       FROM task_questions WHERE task_id = $1 ORDER BY question_id`,
      [taskId]
    );
    res.json({ task: taskResult.rows[0], questions: questions.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const { title, description, type, content_url, content_text, min_score, attempts_limit, weight, due_days, parent_task_id, branch, questions } = req.body;
    if (!title || !type) return res.status(400).json({ message: 'Название и тип задания обязательны.' });

    const task = await db.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO tasks (title, description, type, content_url, content_text, min_score, attempts_limit, weight, due_days, parent_task_id, branch, created_by)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6, 70), COALESCE($7, 3), COALESCE($8, 1), $9, $10, COALESCE($11, 'Общий онбординг'), $12)
         RETURNING *`,
        [title, description || null, type, content_url || null, content_text || null, min_score || null, attempts_limit || null, weight || null, due_days || null, parent_task_id || null, branch || null, req.user.user_id]
      );
      await insertQuestions(client, result.rows[0].task_id, questions);
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'create_task', { task_id: result.rows[0].task_id, type }]);
      return result.rows[0];
    });

    await db.query(
      `INSERT INTO notifications (user_id, title, message)
       SELECT user_id, 'Новое задание', $1 FROM users
       WHERE role = 'employee' AND status = 'active' AND (start_branch = $2 OR $2 = 'Общий онбординг')`,
      [`Вам доступно новое задание «${task.title}».`, task.branch]
    );
    res.status(201).json({ task });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const { title, description, type, content_url, content_text, min_score, attempts_limit, weight, due_days, parent_task_id, branch, is_active, questions } = req.body;

    const updated = await db.transaction(async (client) => {
      const result = await client.query(
        `UPDATE tasks
         SET title = COALESCE($1, title),
             description = COALESCE($2, description),
             type = COALESCE($3, type),
             content_url = COALESCE($4, content_url),
             content_text = COALESCE($5, content_text),
             min_score = COALESCE($6, min_score),
             attempts_limit = COALESCE($7, attempts_limit),
             weight = COALESCE($8, weight),
             due_days = COALESCE($9, due_days),
             parent_task_id = COALESCE($10, parent_task_id),
             branch = COALESCE($11, branch),
             is_active = COALESCE($12, is_active),
             updated_at = NOW()
         WHERE task_id = $13
         RETURNING *`,
        [title || null, description || null, type || null, content_url || null, content_text || null, min_score || null, attempts_limit || null, weight || null, due_days || null, parent_task_id || null, branch || null, typeof is_active === 'boolean' ? is_active : null, taskId]
      );
      if (!result.rows[0]) return null;
      if (Array.isArray(questions)) {
        await client.query('DELETE FROM task_questions WHERE task_id = $1', [taskId]);
        await insertQuestions(client, taskId, questions);
      }
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'update_task', { task_id: taskId }]);
      return result.rows[0];
    });

    if (!updated) return res.status(404).json({ message: 'Задание не найдено.' });
    res.json({ task: updated });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', requireRole('hr', 'mentor'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const result = await db.query('UPDATE tasks SET is_active = FALSE, updated_at = NOW() WHERE task_id = $1 RETURNING task_id', [taskId]);
    if (!result.rows[0]) return res.status(404).json({ message: 'Задание не найдено.' });
    await audit(req.user.user_id, 'archive_task', { task_id: taskId });
    res.json({ message: 'Задание архивировано. История попыток сохранена.' });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/complete', requireRole('employee'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const visible = await assertTaskVisibleToEmployee(req.user, taskId);
    if (visible.error) return res.status(visible.error.status).json({ message: visible.error.message });
    const task = visible.task;
    if (task.type !== 'info') return res.status(400).json({ message: 'Так можно закрывать только информационные задания без теста.' });

    const attempt = await db.transaction(async (client) => {
      const attemptNumber = await nextAttemptNumber(client, req.user.user_id, task.task_id);
      const result = await client.query(
        `INSERT INTO attempts (user_id, task_id, attempt_number, score_percent, status, finished_at)
         VALUES ($1, $2, $3, 100, 'success', NOW())
         RETURNING *`,
        [req.user.user_id, task.task_id, attemptNumber]
      );
      await awardRules(client, req.user.user_id, task);
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'complete_info_task', { task_id: task.task_id }]);
      return result.rows[0];
    });
    res.status(201).json({ attempt });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/test', requireRole('employee'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const visible = await assertTaskVisibleToEmployee(req.user, taskId);
    if (visible.error) return res.status(visible.error.status).json({ message: visible.error.message });
    const task = visible.task;
    if (task.type !== 'test') return res.status(400).json({ message: 'Это задание не является тестом.' });

    const saved = await db.transaction(async (client) => {
      const retry = await ensureCanRetryTest(client, req.user.user_id, task);
      if (!retry.ok) throw Object.assign(new Error(retry.message), { statusCode: 400 });

      const questions = await client.query('SELECT * FROM task_questions WHERE task_id = $1 ORDER BY question_id', [task.task_id]);
      if (!questions.rows.length) throw Object.assign(new Error('У теста нет вопросов.'), { statusCode: 400 });

      const attemptNumber = await nextAttemptNumber(client, req.user.user_id, task.task_id);
      const score = scoreAnswers(questions.rows, req.body.answers || {});
      let status = score >= task.min_score ? 'success' : 'failed';
      if (status === 'failed' && attemptNumber >= task.attempts_limit) status = 'needs_attention';

      const result = await client.query(
        `INSERT INTO attempts (user_id, task_id, attempt_number, score_percent, status, answers, finished_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())
         RETURNING *`,
        [req.user.user_id, task.task_id, attemptNumber, score, status, JSON.stringify(req.body.answers || {})]
      );

      if (status === 'success') await awardRules(client, req.user.user_id, task, { perfectTest: score === 100 });
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'submit_test', { task_id: task.task_id, score, status }]);
      return result.rows[0];
    });

    if (saved.status === 'needs_attention') {
      await notifyHrAndMentor(req.user.user_id, 'Нужна помощь сотруднику', `${req.user.full_name} исчерпал лимит попыток по тесту «${task.title}».`);
    }
    res.status(201).json({ attempt: saved });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    next(error);
  }
});

router.post('/:id/manual', requireRole('employee'), uploadSubmission.single('file'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const visible = await assertTaskVisibleToEmployee(req.user, taskId);
    if (visible.error) return res.status(visible.error.status).json({ message: visible.error.message });
    const task = visible.task;
    if (!['manual_code', 'manual_file'].includes(task.type)) return res.status(400).json({ message: 'Это задание не предназначено для ручной проверки.' });
    if (task.type === 'manual_code' && !req.body.answer_text) return res.status(400).json({ message: 'Введите ответ или код.' });
    if (task.type === 'manual_file' && !req.file) return res.status(400).json({ message: 'Прикрепите файл.' });

    const attempt = await db.transaction(async (client) => {
      const attemptNumber = await nextAttemptNumber(client, req.user.user_id, task.task_id);
      const filePath = req.file ? `/uploads/submissions/${req.file.filename}` : null;
      const result = await client.query(
        `INSERT INTO attempts (user_id, task_id, attempt_number, status, answer_text, file_path, finished_at)
         VALUES ($1, $2, $3, 'pending_review', $4, $5, NOW())
         RETURNING *`,
        [req.user.user_id, task.task_id, attemptNumber, req.body.answer_text || null, filePath]
      );
      await client.query('INSERT INTO audit_logs (user_id, action, details) VALUES ($1, $2, $3)', [req.user.user_id, 'submit_manual_task', { task_id: task.task_id, attempt_id: result.rows[0].attempt_id }]);
      return result.rows[0];
    });

    await notifyHrAndMentor(req.user.user_id, 'Задание ждёт проверки', `${req.user.full_name} отправил задание «${task.title}» на ручную проверку.`);
    res.status(201).json({ attempt });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
