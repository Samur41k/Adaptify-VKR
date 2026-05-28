const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../config/db');

async function insertUser(client, user) {
  const hash = await bcrypt.hash(user.password || 'Password123!', 10);
  const result = await client.query(
    `INSERT INTO users (full_name, email, phone, position, department, role, login, password_hash, start_branch, mentor_id, must_change_password, created_by, hire_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 'Общий онбординг'), $10, $11, $12, COALESCE($13::date, CURRENT_DATE))
     RETURNING *`,
    [user.full_name, user.email, user.phone, user.position, user.department, user.role, user.login, hash, user.start_branch, user.mentor_id || null, user.must_change_password ?? false, user.created_by || null, user.hire_date || null]
  );
  return result.rows[0];
}

async function main() {
  const schemaPath = path.join(__dirname, '../../database/schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  await db.transaction(async (client) => {
    await client.query(`
      DROP TABLE IF EXISTS password_reset_tokens CASCADE;
      DROP TABLE IF EXISTS system_settings CASCADE;
      DROP TABLE IF EXISTS audit_logs CASCADE;
      DROP TABLE IF EXISTS notifications CASCADE;
      DROP TABLE IF EXISTS friends CASCADE;
      DROP TABLE IF EXISTS user_achievements CASCADE;
      DROP TABLE IF EXISTS achievements CASCADE;
      DROP TABLE IF EXISTS attempts CASCADE;
      DROP TABLE IF EXISTS task_questions CASCADE;
      DROP TABLE IF EXISTS tasks CASCADE;
      DROP TABLE IF EXISTS users CASCADE;
    `);
    await client.query(schema);

    const admin = await insertUser(client, {
      full_name: 'София Админова', email: 'admin@company.local', phone: '+7 900 000-00-00',
      position: 'System Administrator', department: 'IT', role: 'admin', login: 'admin'
    });
    const hr = await insertUser(client, {
      full_name: 'Анна Морозова', email: 'hr@company.local', phone: '+7 900 100-10-10',
      position: 'HR-менеджер', department: 'People & Culture', role: 'hr', login: 'hr', created_by: admin.user_id
    });
    const mentor = await insertUser(client, {
      full_name: 'Дмитрий Соколов', email: 'mentor@company.local', phone: '+7 900 200-20-20',
      position: 'Team Lead', department: 'Product', role: 'mentor', login: 'mentor', created_by: hr.user_id
    });
    const employee = await insertUser(client, {
      full_name: 'Иван Петров', email: 'employee@company.local', phone: '+7 900 300-30-30',
      position: 'Junior Specialist', department: 'Product', role: 'employee', login: 'employee',
      start_branch: 'Разработка', mentor_id: mentor.user_id, created_by: hr.user_id, hire_date: new Date().toISOString().slice(0, 10)
    });
    const employee2 = await insertUser(client, {
      full_name: 'Мария Кузнецова', email: 'maria@company.local', phone: '+7 900 400-40-40',
      position: 'Sales Trainee', department: 'Sales', role: 'employee', login: 'maria',
      start_branch: 'Продажи', mentor_id: mentor.user_id, created_by: hr.user_id
    });

    await client.query(
      `INSERT INTO achievements (name, description, type, points, condition_type, condition_value, icon) VALUES
       ('Серебряный темп', 'Выполните 5 заданий.', 'silver', 5, 'tasks_total', 5, '🥈'),
       ('Золотой онбординг', 'Выполните 10 заданий.', 'gold', 15, 'tasks_total', 10, '🥇'),
       ('Платиновый маршрут', 'Выполните 15 заданий.', 'gold', 20, 'tasks_total', 15, '💎'),
       ('Идеальный тест', 'Пройдите тест на 100%.', 'special', 3, 'perfect_test', 100, '🎯'),
       ('Быстрый старт', 'Выполните 3 задания за первый день.', 'silver', 5, 'fast_start', 3, '⚡'),
       ('Марафонец', 'Выполните 5 заданий за неделю.', 'silver', 7, 'marathon', 5, '🏃')`
    );

    const infoTask = await client.query(
      `INSERT INTO tasks (title, description, type, content_text, content_url, due_days, branch, created_by)
       VALUES ($1, $2, 'info', $3, $4, 2, 'Общий онбординг', $5)
       RETURNING *`,
      [
        'Добро пожаловать в компанию',
        'Первый шаг адаптации: изучите базовые правила и подтвердите ознакомление.',
        'Изучите структуру компании, внутренние каналы связи, правила информационной безопасности и график работы. После прочтения нажмите «Выполнено».',
        'https://example.com/company-handbook',
        hr.user_id
      ]
    );

    const testTask = await client.query(
      `INSERT INTO tasks (title, description, type, content_text, min_score, attempts_limit, due_days, branch, parent_task_id, created_by)
       VALUES ($1, $2, 'test', $3, 70, 3, 5, 'Разработка', $4, $5)
       RETURNING *`,
      [
        'Основы безопасности',
        'Автоматический тест по правилам безопасности. Порог прохождения — 70%.',
        'Перед тестом повторите правила: не передавать пароли, блокировать рабочее место, не открывать подозрительные вложения.',
        infoTask.rows[0].task_id,
        hr.user_id
      ]
    );

    await client.query(
      `INSERT INTO task_questions (task_id, question_text, question_type, options, correct_answers) VALUES
       ($1, 'Что нужно сделать при уходе от рабочего места?', 'radio', $2::jsonb, $3::jsonb),
       ($1, 'Какие действия относятся к безопасной работе?', 'checkbox', $4::jsonb, $5::jsonb),
       ($1, 'Можно ли передавать пароль коллеге?', 'radio', $6::jsonb, $7::jsonb)`,
      [
        testTask.rows[0].task_id,
        JSON.stringify(['Оставить компьютер включённым', 'Заблокировать рабочее место', 'Выключить монитор']),
        JSON.stringify(['Заблокировать рабочее место']),
        JSON.stringify(['Использовать сложный пароль', 'Открывать все вложения из писем', 'Проверять отправителя письма']),
        JSON.stringify(['Использовать сложный пароль', 'Проверять отправителя письма']),
        JSON.stringify(['Да', 'Нет']),
        JSON.stringify(['Нет'])
      ]
    );

    await client.query(
      `INSERT INTO tasks (title, description, type, content_text, due_days, branch, created_by)
       VALUES
       ('Напишите функцию sum(a, b)', 'Практическое JS-задание с ручной проверкой ментором.', 'manual_code', 'Напишите функцию sum(a, b), которая возвращает сумму двух чисел. Вставьте код в поле ответа.', 7, 'Разработка', $1),
       ('Загрузите подписанный чек-лист', 'Практическое задание с файлом для HR-проверки.', 'manual_file', 'Скачайте чек-лист адаптации, заполните и загрузите PDF/DOCX/XLSX или скриншот.', 10, 'Общий онбординг', $2)`,
      [mentor.user_id, hr.user_id]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message) VALUES
       ($1, 'Добро пожаловать в Adaptify', 'Ваш маршрут адаптации уже доступен.'),
       ($2, 'Новый сотрудник', 'Иван Петров начал адаптацию по ветке «Разработка».')`,
      [employee.user_id, hr.user_id]
    );

    await client.query(
      `INSERT INTO friends (user_id, friend_id, status) VALUES ($1, $2, 'accepted')`,
      [employee.user_id, employee2.user_id]
    );

    await client.query(
      `INSERT INTO system_settings (key, value) VALUES
       ('default_min_score', '70'::jsonb),
       ('default_attempts_limit', '3'::jsonb),
       ('interface_language', '"ru"'::jsonb)`
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details) VALUES ($1, 'seed_database', $2)`,
      [admin.user_id, { demo: true }]
    );
  });

  console.log('Seed completed. Demo password for all accounts: Password123!');
  console.log('Logins: admin / hr / mentor / employee / maria');
  await db.pool.end();
}

main().catch(async (error) => {
  console.error(error);
  await db.pool.end();
  process.exit(1);
});
