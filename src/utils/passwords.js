const crypto = require('crypto');

const map = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

function transliterate(value) {
  return String(value || '')
    .toLowerCase()
    .split('')
    .map((char) => map[char] ?? char)
    .join('')
    .replace(/[^a-z0-9\s.-]/g, '')
    .trim();
}

function makeLoginBase(fullName) {
  const parts = transliterate(fullName).split(/\s+/).filter(Boolean);
  if (!parts.length) return `user${Date.now()}`;
  if (parts.length === 1) return parts[0];
  return `${parts[0]}.${parts[1]}`.replace(/\.+/g, '.');
}

async function makeUniqueLogin(dbClient, fullName) {
  const base = makeLoginBase(fullName);
  let login = base;
  let counter = 1;
  while (true) {
    const existing = await dbClient.query('SELECT user_id FROM users WHERE login = $1', [login]);
    if (!existing.rows[0]) return login;
    counter += 1;
    login = `${base}${counter}`;
  }
}

function temporaryPassword() {
  const token = crypto.randomBytes(5).toString('base64url');
  return `P@ss-${token}1`;
}

module.exports = { makeUniqueLogin, temporaryPassword };
