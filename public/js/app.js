let currentUser = null;
let currentView = 'dashboard';
let showAllNotifications = false;
let hideReadNotifications = false;
const app = document.querySelector('#app');
const nav = document.querySelector('#nav');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modalContent');
const pageTitle = document.querySelector('#pageTitle');

const roleLabels = { employee: 'Сотрудник', mentor: 'Ментор', hr: 'HR', admin: 'Super Admin' };
const typeLabels = { info: 'Информация', test: 'Тест', manual_code: 'Код / текст', manual_file: 'Файл' };
const statusLabels = {
  success: 'Выполнено', failed: 'Не зачтено', pending_review: 'На проверке', needs_attention: 'Нужна помощь', revision_requested: 'Доработка'
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

function formatDeadline(value) {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long'
  }).format(date);
}

function avatar(user = {}) {
  return user.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.full_name || 'A')}&background=d7b56d&color=161105`;
}

function setMessage(text, type = 'warning') {
  const block = document.querySelector('#pageMessage');
  if (block) block.innerHTML = `<span class="badge ${type}">${escapeHtml(text)}</span>`;
}

function openModal(html) {
  modalContent.innerHTML = html;
  modal.classList.remove('hidden');
}

function closeModal() {
  modal.classList.add('hidden');
  modalContent.innerHTML = '';
}

document.querySelector('#modalClose').addEventListener('click', closeModal);
modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });

function navItems() {
  const common = [
    ['dashboard', '✦', 'Панель'],
    ['tasks', '◆', 'Задания'],
    ['leaderboard', '♕', 'Лидерборд'],
    ['achievements', '◈', 'Ачивки'],
    ['notifications', '●', 'Уведомления'],
    ['profile', '◎', 'Профиль']
  ];
  if (currentUser.role === 'employee') return [...common.slice(0, 4), ['friends', '☉', 'Друзья'], ...common.slice(4)];
  const manager = [
    ['dashboard', '✦', 'Панель'], ['tasks', '◆', 'Задания'], ['reviews', '✓', 'Проверки'], ['employees', '◌', 'Сотрудники'], ['leaderboard', '♕', 'Лидерборд'], ['achievements', '◈', 'Ачивки'], ['notifications', '●', 'Уведомления'], ['profile', '◎', 'Профиль']
  ];
  if (currentUser.role === 'admin') manager.push(['admin', '⚙', 'Администрирование']);
  return manager;
}

function renderNav() {
  nav.innerHTML = navItems().map(([id, icon, label]) => `
    <button class="nav-button ${currentView === id ? 'active' : ''}" data-view="${id}"><span>${icon}</span>${label}</button>
  `).join('');
  document.querySelectorAll('.nav-button').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.view)));
}

async function navigate(view) {
  currentView = view;
  renderNav();
  const labels = Object.fromEntries(navItems().map(([id, icon, label]) => [id, label]));
  pageTitle.textContent = labels[view] || 'Панель';
  app.innerHTML = '<div class="empty">Загрузка...</div>';
  try {
    if (view === 'dashboard') await renderDashboard();
    if (view === 'tasks') await renderTasks();
    if (view === 'reviews') await renderReviews();
    if (view === 'employees') await renderEmployees();
    if (view === 'leaderboard') await renderLeaderboard();
    if (view === 'achievements') await renderAchievements();
    if (view === 'friends') await renderFriends();
    if (view === 'notifications') await renderNotifications();
    if (view === 'profile') await renderProfile();
    if (view === 'admin') await renderAdmin();
  } catch (error) {
    app.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

async function renderDashboard() {
  const { dashboard } = await AdaptifyAPI.get('/api/dashboard');
  const isEmployee = currentUser.role === 'employee';

  const missionBlock = isEmployee ? `
    <div class="panel-card">
      <p class="eyebrow">Mission</p>
      <h2>«Превратить хаос первого рабочего дня в понятный маршрут роста»</h2>
      <div class="card-actions">
        <button class="primary-button" onclick="navigate('tasks')">Перейти к заданиям</button>
        <button class="secondary-button" onclick="navigate('leaderboard')">Открыть лидерборд</button>
      </div>
    </div>
  ` : '';

  app.innerHTML = `
    <div class="grid-4">
      <div class="metric-card"><strong>${dashboard.total_tasks ?? dashboard.active_tasks ?? 0}</strong><span>${isEmployee ? 'заданий в маршруте' : 'активных заданий'}</span></div>
      <div class="metric-card"><strong>${dashboard.completed_tasks ?? dashboard.active_employees ?? 0}</strong><span>${isEmployee ? 'выполнено' : 'активных сотрудников'}</span></div>
      <div class="metric-card"><strong>${dashboard.total_score ?? dashboard.pending_reviews ?? 0}</strong><span>${isEmployee ? 'баллов' : 'ожидают проверки'}</span></div>
      <div class="metric-card"><strong>${dashboard.needs_attention ?? 0}</strong><span>требуют внимания</span></div>
    </div>
    ${missionBlock}
  `;
}

function taskStatusBadge(task) {
  if (task.is_locked) return '<span class="badge">Заблокировано</span>';
  if (task.is_overdue) return '<span class="badge danger">Просрочено</span>';
  if (!task.my_status) return '<span class="badge">Active</span>';
  const cls = task.my_status === 'success' ? 'success' : task.my_status === 'needs_attention' ? 'danger' : task.my_status === 'pending_review' ? 'warning' : '';
  return `<span class="badge ${cls}">${statusLabels[task.my_status] || task.my_status}</span>`;
}

async function renderTasks() {
  const { tasks } = await AdaptifyAPI.get('/api/tasks');
  if (currentUser.role === 'employee') {
    app.innerHTML = `
      <div id="pageMessage"></div>
      <div class="grid-2">
        ${tasks.map((task) => `
          <article class="task-card ${task.is_locked ? 'locked' : ''} ${task.is_overdue ? 'overdue' : ''}">
            <div class="panel-header"><span class="badge gold">${typeLabels[task.type]}</span>${taskStatusBadge(task)}</div>
            <h3>${escapeHtml(task.title)}</h3>
            <p class="muted">${escapeHtml(task.description || '')}</p>
            ${task.due_days ? `<p><span class="badge">Дедлайн: ${escapeHtml(formatDeadline(task.due_at))}</span></p>` : ''}
            ${task.hr_comment ? `<pre>${escapeHtml(task.hr_comment)}</pre>` : ''}
            <div class="card-actions">
              <button class="secondary-button" onclick="showTask(${task.task_id})">Открыть</button>
              ${!task.is_locked && task.type === 'info' && task.my_status !== 'success' ? `<button class="primary-button" onclick="completeInfo(${task.task_id})">Выполнено</button>` : ''}
              ${!task.is_locked && task.type === 'test' && task.my_status !== 'success' ? `<button class="primary-button" onclick="startTest(${task.task_id})">Начать тест</button>` : ''}
              ${!task.is_locked && ['manual_code','manual_file'].includes(task.type) && task.my_status !== 'success' ? `<button class="primary-button" onclick="submitManual(${task.task_id}, '${task.type}')">Отправить</button>` : ''}
            </div>
          </article>`).join('') || '<div class="empty">Заданий пока нет.</div>'}
      </div>`;
    return;
  }

  app.innerHTML = `
    <div id="pageMessage"></div>
    <div class="panel-card">
      <div class="panel-header"><div><p class="eyebrow">Task constructor</p><h2>Создать задание</h2></div></div>
      <form id="taskForm" class="form-grid">
        <label>Название<input name="title" required /></label>
        <label>Тип<select name="type"><option value="info">Информационное</option><option value="test">Информационное + тест</option><option value="manual_code">Код / текст</option><option value="manual_file">Файл</option></select></label>
        <label>Ветка<input name="branch" value="Общий онбординг" /></label>
        <label>Срок, дней<input name="due_days" type="number" min="1" /></label>
        <label>Порог теста, %<input name="min_score" type="number" value="70" min="0" max="100" /></label>
        <label>Лимит попыток<input name="attempts_limit" type="number" value="3" min="1" /></label>
        <label class="wide">Описание<textarea name="description"></textarea></label>
        <label class="wide">Материал<textarea name="content_text"></textarea></label>
        <label class="wide">Вопросы теста JSON <textarea name="questions" placeholder='[{"question":"Можно ли передавать пароль?","options":["Да","Нет"],"correct":["Нет"]}]'></textarea></label>
        <button class="primary-button" type="submit">Создать</button>
      </form>
    </div>
    <div class="panel-card"><h2>Все задания</h2><table class="table"><thead><tr><th>Название</th><th>Тип</th><th>Ветка</th><th>Статус</th><th>Готово</th><th></th></tr></thead><tbody>
      ${tasks.map((task) => `<tr><td>${escapeHtml(task.title)}</td><td>${typeLabels[task.type]}</td><td>${escapeHtml(task.branch)}</td><td>${task.is_active ? 'Активно' : 'Архив'}</td><td>${task.completed_count}</td><td><button class="secondary-button" onclick="showTask(${task.task_id})">Открыть</button> <button class="danger-button" onclick="archiveTask(${task.task_id})">Архив</button></td></tr>`).join('')}
    </tbody></table></div>`;

  document.querySelector('#taskForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    let questions = [];
    try { questions = form.get('questions') ? JSON.parse(form.get('questions')) : []; } catch (error) { return setMessage('JSON вопросов заполнен неверно.', 'danger'); }
    try {
      await AdaptifyAPI.post('/api/tasks', {
        title: form.get('title'), type: form.get('type'), branch: form.get('branch'), due_days: Number(form.get('due_days')) || null,
        min_score: Number(form.get('min_score')) || 70, attempts_limit: Number(form.get('attempts_limit')) || 3,
        description: form.get('description'), content_text: form.get('content_text'), questions
      });
      await renderTasks();
    } catch (error) { setMessage(error.message, 'danger'); }
  });
}

async function showTask(taskId) {
  const { task, questions } = await AdaptifyAPI.get(`/api/tasks/${taskId}`);
  openModal(`
    <p class="eyebrow">${typeLabels[task.type]}</p>
    <h2>${escapeHtml(task.title)}</h2>
    <p class="muted">${escapeHtml(task.description || '')}</p>
    ${task.content_url ? `<p><a class="badge gold" href="${escapeHtml(task.content_url)}" target="_blank">Открыть материал</a></p>` : ''}
    ${task.content_text ? `<pre>${escapeHtml(task.content_text)}</pre>` : ''}
    ${questions.length ? `<h3>Вопросы</h3>${questions.map((q) => `<div class="question"><strong>${escapeHtml(q.question_text)}</strong><p class="muted">${(q.options || []).map(escapeHtml).join(' / ')}</p>${q.correct_answers ? `<p><span class="badge success">Ответ: ${(q.correct_answers || []).map(escapeHtml).join(', ')}</span></p>` : ''}</div>`).join('')}` : ''}
  `);
}

async function completeInfo(taskId) {
  try { await AdaptifyAPI.post(`/api/tasks/${taskId}/complete`, {}); await renderTasks(); } catch (error) { setMessage(error.message, 'danger'); }
}

async function startTest(taskId) {
  const { task, questions } = await AdaptifyAPI.get(`/api/tasks/${taskId}`);
  openModal(`
    <h2>${escapeHtml(task.title)}</h2>
    <form id="testForm">
      ${questions.map((q) => `<div class="question"><strong>${escapeHtml(q.question_text)}</strong>${(q.options || []).map((option) => `<label><input type="${q.question_type === 'checkbox' ? 'checkbox' : 'radio'}" name="q_${q.question_id}" value="${escapeHtml(option)}" /> ${escapeHtml(option)}</label>`).join('')}</div>`).join('')}
      <button class="primary-button" type="submit">Отправить ответы</button>
    </form>
  `);
  document.querySelector('#testForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const answers = {};
    questions.forEach((q) => {
      const selected = [...document.querySelectorAll(`[name="q_${q.question_id}"]:checked`)].map((input) => input.value);
      answers[q.question_id] = selected;
    });
    try {
      const result = await AdaptifyAPI.post(`/api/tasks/${taskId}/test`, { answers });
      closeModal();
      alert(`Результат: ${result.attempt.score_percent}%. Статус: ${statusLabels[result.attempt.status] || result.attempt.status}`);
      await renderTasks();
    } catch (error) { alert(error.message); }
  });
}

async function submitManual(taskId, type) {
  const fileInput = type === 'manual_file' ? '<label>Файл<input name="file" type="file" required /></label>' : '';
  openModal(`
    <h2>Отправка задания</h2>
    <form id="manualForm" class="form-stack">
      <label>Ответ / код<textarea name="answer_text" ${type === 'manual_code' ? 'required' : ''}></textarea></label>
      ${fileInput}
      <button class="primary-button" type="submit">Отправить на проверку</button>
    </form>`);
  document.querySelector('#manualForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try { await AdaptifyAPI.post(`/api/tasks/${taskId}/manual`, form); closeModal(); await renderTasks(); } catch (error) { alert(error.message); }
  });
}

async function archiveTask(taskId) {
  if (!confirm('Архивировать задание? История сохранится.')) return;
  try { await AdaptifyAPI.del(`/api/tasks/${taskId}`); await renderTasks(); } catch (error) { setMessage(error.message, 'danger'); }
}

async function renderReviews() {
  const { attempts } = await AdaptifyAPI.get('/api/attempts/review');
  app.innerHTML = `<div id="pageMessage"></div><div class="panel-card"><h2>Ручные проверки и проблемные тесты</h2><table class="table"><thead><tr><th>Сотрудник</th><th>Задание</th><th>Статус</th><th>Ответ</th><th>Действие</th></tr></thead><tbody>
    ${attempts.map((a) => `<tr><td>${escapeHtml(a.full_name)}<br><span class="muted">${escapeHtml(a.email)}</span></td><td>${escapeHtml(a.task_title)}</td><td>${statusLabels[a.status] || a.status}</td><td>${a.file_path ? `<a class="badge" href="${a.file_path}" target="_blank">Файл</a>` : `<pre>${escapeHtml(a.answer_text || JSON.stringify(a.answers || {}, null, 2))}</pre>`}</td><td><button class="primary-button" onclick="reviewAttempt(${a.attempt_id}, 'success')">Принять</button><br><br><button class="secondary-button" onclick="reviewAttempt(${a.attempt_id}, 'revision_requested')">Доработка</button></td></tr>`).join('') || '<tr><td colspan="5">Проверок нет.</td></tr>'}
  </tbody></table></div>`;
}

async function reviewAttempt(id, status) {
  const comment = status === 'success' ? '' : prompt('Комментарий для сотрудника') || '';
  try { await AdaptifyAPI.patch(`/api/attempts/${id}/review`, { status, hr_comment: comment }); await renderReviews(); } catch (error) { setMessage(error.message, 'danger'); }
}

async function renderEmployees() {
  const [{ users }, mentorsData] = await Promise.all([AdaptifyAPI.get('/api/users'), currentUser.role === 'admin' || currentUser.role === 'hr' ? AdaptifyAPI.get('/api/users/mentors') : Promise.resolve({ mentors: [] })]);
  app.innerHTML = `
    <div id="pageMessage"></div>
    <div class="panel-card">
      <div class="panel-header"><div><p class="eyebrow">HR registration</p><h2>Создать учётную запись</h2></div></div>
      <form id="userForm" class="form-grid">
        <label>ФИО<input name="full_name" required /></label><label>Рабочая почта<input name="email" type="email" required /></label>
        <label>Телефон<input name="phone" /></label><label>Должность<input name="position" /></label>
        <label>Отдел<input name="department" /></label><label>Роль<select name="role"><option value="employee">Сотрудник</option><option value="mentor">Ментор</option><option value="hr">HR</option>${currentUser.role === 'admin' ? '<option value="admin">Super Admin</option>' : ''}</select></label>
        <label>Ветка<input name="start_branch" value="Общий онбординг" /></label>
        <label>Ментор<select name="mentor_id"><option value="">Без ментора</option>${mentorsData.mentors.map((m) => `<option value="${m.user_id}">${escapeHtml(m.full_name)}</option>`).join('')}</select></label>
        <button class="primary-button" type="submit">Создать и выдать пароль</button>
      </form>
    </div>
    <div class="panel-card"><div class="panel-header"><h2>Пользователи</h2><button class="secondary-button" onclick="downloadCsv()">Экспорт CSV</button></div><table class="table"><thead><tr><th>ФИО</th><th>Роль</th><th>Контакты</th><th>Ветка</th><th>Статус</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td>${escapeHtml(u.full_name)}<br><span class="muted">${escapeHtml(u.position || '')}</span></td><td>${roleLabels[u.role]}</td><td>${escapeHtml(u.email)}<br>${escapeHtml(u.phone || '')}</td><td>${escapeHtml(u.start_branch || '')}</td><td>${u.status}</td><td><button class="secondary-button" onclick="resetPassword(${u.user_id})">Сброс пароля</button> <button class="danger-button" onclick="toggleBlock(${u.user_id}, '${u.status === 'active' ? 'blocked' : 'active'}')">${u.status === 'active' ? 'Блок' : 'Активировать'}</button></td></tr>`).join('')}
    </tbody></table></div>`;

  document.querySelector('#userForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      const result = await AdaptifyAPI.post('/api/users', Object.fromEntries(form.entries()));
      setMessage(`Создан пользователь. Логин: ${result.credentials.login}, временный пароль: ${result.credentials.temporary_password}`, 'success');
      event.target.reset();
    } catch (error) { setMessage(error.message, 'danger'); }
  });
}

async function resetPassword(userId) {
  try { const result = await AdaptifyAPI.patch(`/api/users/${userId}/reset-password`, {}); alert(`Логин: ${result.credentials.login}\nВременный пароль: ${result.credentials.temporary_password}`); } catch (error) { setMessage(error.message, 'danger'); }
}
async function toggleBlock(userId, status) { try { await AdaptifyAPI.patch(`/api/users/${userId}/block`, { status }); await renderEmployees(); } catch (error) { setMessage(error.message, 'danger'); } }


async function downloadCsv() {
  try {
    const response = await fetch('/api/exports/employees-progress.csv', { headers: { Authorization: `Bearer ${AdaptifyAPI.token()}` } });
    if (!response.ok) throw new Error('Не удалось выгрузить CSV.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'adaptify-progress.csv';
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    setMessage(error.message, 'danger');
  }
}

async function renderLeaderboard() {
  const { top, me } = await AdaptifyAPI.get('/api/leaderboard');
  app.innerHTML = `<div class="panel-card"><div class="panel-header"><div><p class="eyebrow">Top 20</p><h2>Лидерборд</h2></div>${me ? `<span class="badge gold">Ваше место: ${me.rank}</span>` : ''}</div><table class="table"><thead><tr><th>Место</th><th>Сотрудник</th><th>Баллы</th><th>Ачивки</th></tr></thead><tbody>${top.map((u) => `<tr><td>#${u.rank}</td><td><img class="avatar" src="${avatar(u)}" /> ${escapeHtml(u.full_name)}<br><span class="muted">${escapeHtml(u.position || '')}</span></td><td>${u.total_score}</td><td>${u.achievements_count}</td></tr>`).join('')}</tbody></table></div>`;
}

async function renderAchievements() {
  const { achievements } = await AdaptifyAPI.get('/api/achievements');
  app.innerHTML = `<div class="grid-3">${achievements.map((a) => `<div class="panel-card" style="opacity:${a.earned ? '1' : '.46'}"><span class="badge ${a.earned ? 'gold' : ''}">${a.type}</span><h2>${a.icon} ${escapeHtml(a.name)}</h2><p class="muted">${escapeHtml(a.description || '')}</p><strong>+${a.points}</strong>${a.earned_at ? `<p class="badge success">Получено</p>` : `<p class="badge">Недоступно</p>`}</div>`).join('')}</div>`;
}

async function renderFriends() {
  const [{ friends }, { users }] = await Promise.all([
    AdaptifyAPI.get('/api/friends'),
    AdaptifyAPI.get('/api/users')
  ]);

  const existingFriendIds = new Set(
      friends
          .filter((friend) => friend.status !== 'rejected')
          .map((friend) => Number(friend.other_user_id))
  );

  const candidates = users.filter((user) => !existingFriendIds.has(Number(user.user_id)));

  app.innerHTML = `
    <div id="pageMessage"></div>

    <div class="panel-card">
      <div class="panel-header">
        <div>
          <p class="eyebrow">Search</p>
          <h2>Найти сотрудника</h2>
        </div>
      </div>

      <label class="wide">
        Поиск по имени, фамилии или почте
        <input
          id="friendSearchInput"
          type="text"
          placeholder="Например: Мария Кузнецова"
          oninput="filterFriendCandidates()"
        />
      </label>

      <div id="friendCandidates" class="grid-3 friend-candidates">
        ${candidates.map((u) => `
          <div
            class="task-card friend-candidate"
            data-search="${escapeHtml(`${u.full_name} ${u.email || ''}`.toLowerCase())}"
          >
            <img class="avatar" src="${avatar(u)}" />
            <h3>${escapeHtml(u.full_name)}</h3>
            <p class="muted">${escapeHtml(u.position || '')}</p>
            <p class="muted">${escapeHtml(u.email || '')}</p>
            <button class="secondary-button" onclick="addFriend(${u.user_id})">Добавить</button>
          </div>
        `).join('') || '<div class="empty">Нет сотрудников для добавления.</div>'}
      </div>
    </div>

    <div class="panel-card">
      <h2>Друзья и заявки</h2>
      <table class="table">
        <thead>
          <tr>
            <th>Сотрудник</th>
            <th>Статус</th>
            <th>Статистика</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${friends.map((f) => `
            <tr>
              <td>
                ${escapeHtml(f.full_name)}
                <br>
                <span class="muted">${escapeHtml(f.position || '')}</span>
              </td>
              <td>
                <span class="badge ${f.status === 'accepted' ? 'success' : f.status === 'pending' ? 'warning' : ''}">
                  ${f.status === 'pending' ? 'ожидает подтверждения' : f.status === 'accepted' ? 'друг' : 'отклонено'}
                </span>
              </td>
              <td>
                ${f.completed_tasks} заданий · ${f.total_score} баллов · ${f.achievements_count} ачивок
              </td>
              <td>
                ${f.status === 'pending' && f.friend_id === currentUser.user_id
      ? `<button class="primary-button" onclick="answerFriend(${f.id}, 'accepted')">Принять</button>
                     <button class="danger-button" onclick="answerFriend(${f.id}, 'rejected')">Отклонить</button>`
      : ''}
              </td>
            </tr>
          `).join('') || '<tr><td colspan="4">Друзей и заявок пока нет.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function filterFriendCandidates() {
  const input = document.querySelector('#friendSearchInput');
  const query = (input?.value || '').trim().toLowerCase();
  const cards = document.querySelectorAll('.friend-candidate');

  let visibleCount = 0;

  cards.forEach((card) => {
    const searchText = card.dataset.search || '';
    const isVisible = !query || searchText.includes(query);

    card.style.display = isVisible ? '' : 'none';

    if (isVisible) {
      visibleCount += 1;
    }
  });

  const list = document.querySelector('#friendCandidates');
  let empty = document.querySelector('#friendSearchEmpty');

  if (!visibleCount && list) {
    if (!empty) {
      empty = document.createElement('div');
      empty.id = 'friendSearchEmpty';
      empty.className = 'empty';
      empty.textContent = 'По вашему запросу сотрудники не найдены.';
      list.appendChild(empty);
    }
  } else if (empty) {
    empty.remove();
  }
}

async function addFriend(userId) { try { await AdaptifyAPI.post('/api/friends', { friend_id: userId }); await renderFriends(); } catch (error) { setMessage(error.message, 'danger'); } }
async function answerFriend(id, status) { try { await AdaptifyAPI.patch(`/api/friends/${id}`, { status }); await renderFriends(); } catch (error) { setMessage(error.message, 'danger'); } }

async function renderNotifications() {
  const { notifications } = await AdaptifyAPI.get('/api/notifications');

  const preparedNotifications = hideReadNotifications
      ? notifications.filter((notification) => !notification.is_read)
      : notifications;

  const visibleNotifications = showAllNotifications
      ? preparedNotifications
      : preparedNotifications.slice(0, 3);

  const hiddenCount = Math.max(preparedNotifications.length - 3, 0);

  app.innerHTML = `
    <div class="panel-card">
      <div class="panel-header">
        <div>
          <p class="eyebrow">Notifications</p>
          <h2>Уведомления</h2>
        </div>

        <div class="card-actions">
          <button class="secondary-button" onclick="readAllNotifications()">Прочитать все</button>
          <button class="secondary-button" onclick="toggleHideReadNotifications()">
            ${hideReadNotifications ? 'Показать прочитанное' : 'Скрыть прочитанное'}
          </button>
        </div>
      </div>

      <div class="notification-list">
        ${visibleNotifications.map((n) => `
          <div class="task-card notification-card ${n.is_read ? 'notification-read' : ''}">
            <div class="panel-header">
              <span class="badge ${n.is_read ? '' : 'gold'}">
                ${n.is_read ? 'прочитано' : 'новое'}
              </span>
              ${n.is_read ? '' : `<button class="secondary-button" onclick="readNotification(${n.notif_id})">Ок</button>`}
            </div>

            <h3>${escapeHtml(n.title)}</h3>
            <p class="muted">${escapeHtml(n.message)}</p>
          </div>
        `).join('') || '<div class="empty">Уведомлений нет.</div>'}
      </div>

      ${hiddenCount > 0 ? `
        <div class="card-actions">
          <button class="secondary-button" onclick="toggleAllNotifications()">
            ${showAllNotifications ? 'Свернуть список' : `Показать остальные (${hiddenCount})`}
          </button>
        </div>
      ` : ''}
    </div>
  `;
}

function toggleAllNotifications() {
  showAllNotifications = !showAllNotifications;
  renderNotifications();
}

function toggleHideReadNotifications() {
  hideReadNotifications = !hideReadNotifications;
  showAllNotifications = false;
  renderNotifications();
}

async function readNotification(id) {
  await AdaptifyAPI.patch(`/api/notifications/${id}/read`, {});
  await renderNotifications();
}

async function readAllNotifications() {
  await AdaptifyAPI.post('/api/notifications/read-all', {});
  await renderNotifications();
}

async function renderProfile() {
  const { user } = await AdaptifyAPI.get('/api/profile');
  app.innerHTML = `<div id="pageMessage"></div><div class="grid-2"><div class="panel-card"><p class="eyebrow">Profile</p><img class="avatar" src="${avatar(user)}" /><h2>${escapeHtml(user.full_name)}</h2><p>${escapeHtml(user.email)} · ${escapeHtml(user.phone || '')}</p><p class="muted">${escapeHtml(user.position || '')}, ${escapeHtml(user.department || '')}</p><p><span class="badge gold">${roleLabels[user.role]}</span> <span class="badge">${escapeHtml(user.start_branch || '')}</span></p><form id="avatarForm" class="form-stack"><label>Аватар JPG/PNG до 2 МБ<input name="avatar" type="file" accept="image/png,image/jpeg" required /></label><button class="secondary-button" type="submit">Обновить аватар</button></form></div><div class="panel-card"><h2>Смена пароля</h2><form id="passwordForm" class="form-stack"><label>Старый пароль<input name="old_password" type="password" /></label><label>Новый пароль<input name="new_password" type="password" required minlength="8" /></label><button class="primary-button" type="submit">Сохранить</button></form></div></div>`;
  document.querySelector('#avatarForm').addEventListener('submit', async (event) => { event.preventDefault(); try { await AdaptifyAPI.post('/api/profile/avatar', new FormData(event.target)); await init(); } catch (error) { setMessage(error.message, 'danger'); } });
  document.querySelector('#passwordForm').addEventListener('submit', async (event) => { event.preventDefault(); const form = new FormData(event.target); try { await AdaptifyAPI.patch('/api/auth/password', Object.fromEntries(form.entries())); setMessage('Пароль изменён.', 'success'); } catch (error) { setMessage(error.message, 'danger'); } });
}

async function renderAdmin() {
  const [{ logs }, { settings }] = await Promise.all([AdaptifyAPI.get('/api/admin/logs'), AdaptifyAPI.get('/api/admin/settings')]);
  app.innerHTML = `<div class="grid-2"><div class="panel-card"><h2>Настройки</h2>${settings.map((s) => `<p><span class="badge gold">${escapeHtml(s.key)}</span> ${escapeHtml(JSON.stringify(s.value))}</p>`).join('')}<button class="secondary-button" onclick="requestBackup()">Сформировать команду бэкапа</button></div><div class="panel-card"><h2>Audit logs</h2><table class="table"><thead><tr><th>Дата</th><th>Пользователь</th><th>Действие</th></tr></thead><tbody>${logs.map((l) => `<tr><td>${new Date(l.created_at).toLocaleString('ru-RU')}</td><td>${escapeHtml(l.full_name || 'system')}</td><td>${escapeHtml(l.action)}<br><span class="muted">${escapeHtml(JSON.stringify(l.details || {}))}</span></td></tr>`).join('')}</tbody></table></div></div>`;
}
async function requestBackup() { const r = await AdaptifyAPI.post('/api/admin/backup', {}); alert(`${r.message}\n${r.command}`); }

async function forcePasswordChange() {
  openModal(`<h2>Смените временный пароль</h2><p class="muted">Это обязательное правило первого входа.</p><form id="forcePasswordForm" class="form-stack"><label>Новый пароль<input name="new_password" type="password" required minlength="8" /></label><button class="primary-button" type="submit">Сохранить</button></form>`);
  document.querySelector('#forcePasswordForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try { await AdaptifyAPI.patch('/api/auth/password', { new_password: form.get('new_password') }); closeModal(); await init(); } catch (error) { alert(error.message); }
  });
}

async function init() {
  if (!AdaptifyAPI.token()) return location.href = '/';
  try {
    const { user } = await AdaptifyAPI.get('/api/auth/me');
    currentUser = user;
    document.querySelector('#headerName').textContent = user.full_name;
    document.querySelector('#headerRole').textContent = roleLabels[user.role];
    document.querySelector('#headerAvatar').src = avatar(user);
    renderNav();
    if (user.must_change_password) {
      pageTitle.textContent = 'Первый вход';
      app.innerHTML = '<div class="empty">Для продолжения смените временный пароль.</div>';
      await forcePasswordChange();
      return;
    }
    await navigate(currentView);
  } catch (error) {
    AdaptifyAPI.setToken(null);
    location.href = '/';
  }
}

document.querySelector('#logoutBtn').addEventListener('click', async () => {
  try { await AdaptifyAPI.post('/api/auth/logout', {}); } catch (error) {}
  AdaptifyAPI.setToken(null);
  location.href = '/';
});

window.addEventListener('password-change-required', forcePasswordChange);
init();
