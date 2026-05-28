# Adaptify — веб-приложение для адаптации новых сотрудников

## ВКР
- uploads/Doc/Adaptify_VKR.pdf
- uploads/Doc/Adaptify_VKR.docx

## Презинтация
- uploads/Doc/Adaptify.pptx

## Стек

- Frontend: HTML5, CSS3, Vanilla JavaScript ES6+.
- Backend: JavaScript, Node.js, Express.
- Database: PostgreSQL 18.
- Auth: JWT на 8 часов.
- Password hashing: bcrypt.
- Uploads: multer, проверка MIME-типа.
- Logs: Winston и таблица `audit_logs`.

## Роли

### Сотрудник

- Видит свой маршрут адаптации.
- Проходит информационные задания и тесты.
- Отправляет код/текст/файл на ручную проверку.
- Видит ачивки, лидерборд, уведомления.
- Добавляет сотрудников в друзья.
- Меняет аватар и пароль.
- Не может менять ФИО, рабочую почту, роль и чужие данные.

### Ментор

- Создаёт, редактирует и архивирует задания.
- Проверяет практические задания своих сотрудников или созданные им задания.
- Комментирует и отправляет на доработку.
- Видит сотрудников и прогресс.

### HR

- Создаёт сотрудников, менторов и HR-пользователей.
- Генерирует логин и временный пароль.
- Сбрасывает пароли, блокирует учётки.
- Создаёт/редактирует задания.
- Видит проверки, прогресс и CSV-выгрузку.

### Super Admin

- Имеет права HR.
- Просматривает audit logs.
- Меняет системные настройки.
- Получает команду для резервного копирования БД.


## Демо-аккаунты

Пароль для всех демо-аккаунтов:

```text
Password123!
```

| Роль | Логин |
|---|---|
| Super Admin | `admin` |
| HR | `hr` |
| Ментор | `mentor` |
| Сотрудник | `employee` |
| Сотрудник | `maria` |

## Основные API

### Auth

- `POST /api/auth/login`
- `GET /api/auth/me`
- `PATCH /api/auth/password`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/logout`

### Users

- `GET /api/users`
- `GET /api/users/mentors`
- `POST /api/users`
- `PATCH /api/users/:id`
- `PATCH /api/users/:id/reset-password`
- `PATCH /api/users/:id/block`

### Tasks

- `GET /api/tasks`
- `GET /api/tasks/:id`
- `POST /api/tasks`
- `PATCH /api/tasks/:id`
- `DELETE /api/tasks/:id` — архивирует задание.
- `POST /api/tasks/:id/complete`
- `POST /api/tasks/:id/test`
- `POST /api/tasks/:id/manual`

### Attempts / Reviews

- `GET /api/attempts/review`
- `PATCH /api/attempts/:id/review`
- `POST /api/attempts/users/:userId/tasks/:taskId/reset`

### Gamification / Social

- `GET /api/achievements`
- `GET /api/leaderboard`
- `GET /api/friends`
- `POST /api/friends`
- `PATCH /api/friends/:id`

### Notifications / Admin

- `GET /api/notifications`
- `PATCH /api/notifications/:id/read`
- `POST /api/notifications/read-all`
- `GET /api/admin/logs`
- `GET /api/admin/settings`
- `PATCH /api/admin/settings/:key`
- `POST /api/admin/backup`
- `GET /api/exports/employees-progress.csv`

## Как создавать тестовые вопросы

В форме создания задания выберите тип `Информационное + тест` и вставьте JSON:

```json
[
  {
    "question": "Можно ли передавать пароль коллеге?",
    "options": ["Да", "Нет"],
    "correct": ["Нет"]
  },
  {
    "question": "Какие действия безопасны?",
    "type": "checkbox",
    "options": ["Сложный пароль", "Открывать все вложения", "Проверять отправителя"],
    "correct": ["Сложный пароль", "Проверять отправителя"]
  }
]
```