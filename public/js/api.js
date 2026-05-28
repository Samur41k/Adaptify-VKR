const AdaptifyAPI = (() => {
  const tokenKey = 'adaptify_token';

  function token() {
    return localStorage.getItem(tokenKey);
  }

  function setToken(value) {
    if (value) localStorage.setItem(tokenKey, value);
    else localStorage.removeItem(tokenKey);
  }

  async function request(path, options = {}) {
    const headers = options.headers || {};
    const isForm = options.body instanceof FormData;
    if (!isForm) headers['Content-Type'] = 'application/json';
    if (token()) headers.Authorization = `Bearer ${token()}`;

    const response = await fetch(path, { ...options, headers });
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : await response.text();

    if (!response.ok) {
      const message = typeof data === 'string' ? data : data.message || 'Ошибка запроса.';
      const error = new Error(message);
      error.status = response.status;
      error.data = data;
      if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.dispatchEvent(new CustomEvent('password-change-required'));
      }
      throw error;
    }
    return data;
  }

  function get(path) { return request(path); }
  function post(path, body) { return request(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body || {}) }); }
  function patch(path, body) { return request(path, { method: 'PATCH', body: body instanceof FormData ? body : JSON.stringify(body || {}) }); }
  function del(path) { return request(path, { method: 'DELETE' }); }

  return { token, setToken, request, get, post, patch, del };
})();
