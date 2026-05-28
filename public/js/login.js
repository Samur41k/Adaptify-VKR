const loginForm = document.querySelector('#loginForm');
const authMessage = document.querySelector('#authMessage');
const forgotButton = document.querySelector('#forgotButton');

const params = new URLSearchParams(location.search);
const resetToken = params.get('reset');

if (resetToken) {
  document.querySelector('#authCard').innerHTML = `
    <p class="eyebrow">Password recovery</p>
    <h2>Новый пароль</h2>
    <form id="resetForm" class="form-stack">
      <label>Новый пароль<input name="new_password" type="password" required minlength="8" /></label>
      <button class="primary-button" type="submit">Сохранить пароль</button>
    </form>
    <div id="authMessage" class="message"></div>
  `;
  document.querySelector('#resetForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = document.querySelector('#authMessage');
    try {
      const form = new FormData(event.target);
      const result = await AdaptifyAPI.post('/api/auth/reset-password', { token: resetToken, new_password: form.get('new_password') });
      message.textContent = result.message;
      setTimeout(() => location.href = '/', 1200);
    } catch (error) {
      message.textContent = error.message;
    }
  });
}

if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    authMessage.textContent = '';
    try {
      const form = new FormData(loginForm);
      const result = await AdaptifyAPI.post('/api/auth/login', {
        login: form.get('login'),
        password: form.get('password')
      });
      AdaptifyAPI.setToken(result.token);
      location.href = '/app.html';
    } catch (error) {
      authMessage.textContent = error.message;
    }
  });
}

if (forgotButton) {
  forgotButton.addEventListener('click', async () => {
    const email = prompt('Введите рабочую почту для восстановления пароля');
    if (!email) return;
    try {
      const result = await AdaptifyAPI.post('/api/auth/forgot-password', { email });
      authMessage.innerHTML = `${result.message}${result.reset_url ? `<br><small>${result.reset_url}</small>` : ''}`;
    } catch (error) {
      authMessage.textContent = error.message;
    }
  });
}
