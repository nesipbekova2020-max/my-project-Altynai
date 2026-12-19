'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

// Настройки из файла .env (если он есть) — до подключения базы.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { all, get, run, insert, uniqueSlug, DATA_DIR, UPLOADS_DIR, ROOT } = require('./db');

const aizere = require('./aizere');

const env = process.env;
const AI_KEY = (env.ANTHROPIC_API_KEY || '').trim();
const AI_DAILY = Number(env.AI_DAILY_LIMIT || 300);
let aiDay = { date: '', n: 0 };
const PORT = Number(env.PORT || 3000);
const HOST = env.HOST || '127.0.0.1';
const SITE_URL = (env.SITE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const SECURE = SITE_URL.startsWith('https://');
const TRUST_PROXY = env.TRUST_PROXY === '1';
const PUBLIC = path.join(ROOT, 'public');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

// ───────────── Вспомогательное ─────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// В Казахстане с 2024 года единое время UTC+5.
const localNow = () => new Date(Date.now() + 5 * 3600e3);
const today = () => localNow().toISOString().slice(0, 10);
const str = (v, max, label, required = true) => {
  const s = String(v ?? '').trim();
  if (required && !s) throw bad(`Заполните поле «${label}»`);
  if (s.length > max) throw bad(`Поле «${label}» слишком длинное`);
  return s;
};
const phoneOk = (p) => { const n = p.replace(/\D/g, '').length; return /^[+\d\s()-]+$/.test(p) && n >= 10 && n <= 15; };
const safeUrl = (u) => {
  if (!u) return '';
  if (/^\/(?!\/)/.test(u)) return u;
  try { const x = new URL(u); if (x.protocol === 'https:' || x.protocol === 'http:') return x.href; } catch {}
  throw bad('Ссылка должна начинаться с https://');
};

const hits = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const h = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (h.length >= max) throw new HttpError(429, 'Слишком много попыток. Подождите несколько минут.');
  h.push(now); hits.set(key, h);
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.at(-1) > 3600e3) hits.delete(k); }, 600e3).unref();
const ipOf = (req) => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket.remoteAddress;

function readBody(req, max = 200e3) {
  return new Promise((ok, fail) => {
    const parts = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { fail(new HttpError(413, 'Слишком большой файл или запрос')); req.resume(); parts.length = 0; } else parts.push(c);
    });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', fail);
  });
}
async function readJson(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw bad('Ожидается JSON');
  let v;
  try { v = JSON.parse(await readBody(req)); } catch (e) { throw e instanceof HttpError ? e : bad('Некорректный запрос'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('Некорректный запрос');
  return v;
}

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: https:", "connect-src 'self' https://router.project-osrm.org",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function send(req, res, status, body, type, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = {
    'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()', ...headers,
  };
  if (SECURE) h['Strict-Transport-Security'] = 'max-age=31536000';
  if (/text|json|javascript|svg|xml/.test(type) && buf.length > 1000) {
    const ae = String(req.headers['accept-encoding'] || '');
    if (ae.includes('br')) { buf = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }); h['Content-Encoding'] = 'br'; }
    else if (ae.includes('gzip')) { buf = zlib.gzipSync(buf); h['Content-Encoding'] = 'gzip'; }
    h.Vary = 'Accept-Encoding';
  }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}
const json = (req, res, data, status = 200, headers = {}) =>
  send(req, res, status, JSON.stringify(data), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store', ...headers });

// ───────────── Данные для сайта ─────────────
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const PLACE_JSON = { extra_categories: [], ages: [], groups_fit: [], weather: [], tags: [], hours: null };
function placeOut(p, admin = false) {
  const o = { ...p };
  for (const k in PLACE_JSON) o[k] = parse(p[k], PLACE_JSON[k]);
  if (!admin) { o.can_send = !!p.booking_webhook; delete o.booking_webhook; delete o.published; }
  return o;
}
const PLACES_SQL = `SELECT p.*, r.rating, COALESCE(r.reviews,0) reviews FROM places p
  LEFT JOIN (SELECT place_id, ROUND(AVG(rating),1) rating, COUNT(*) reviews FROM reviews WHERE status='approved' GROUP BY place_id) r ON r.place_id=p.id`;
const settings = () => Object.fromEntries(all('SELECT key,value FROM settings').map((x) => [x.key, x.value]));
const PUBLIC_SETTINGS = ['contact_email', 'contact_phone', 'contact_instagram', 'contact_telegram', 'kk_enabled',
  'internet_title', 'internet_text', 'internet_terms', 'internet_equipment', 'internet_checked', 'internet_source', 'internet_check_url', 'internet_connect_url'];

function bootstrap() {
  const s = settings(); const d = today();
  return {
    today: d,
    assistant_ai: !!AI_KEY,
    categories: all('SELECT slug,name,name_kk,icon,color FROM categories WHERE visible=1 ORDER BY sort,id'),
    places: all(`${PLACES_SQL} WHERE p.published=1 ORDER BY p.featured DESC, p.photo<>'' DESC, p.wants DESC, p.name`).map((p) => placeOut(p)),
    events: all('SELECT * FROM events WHERE published=1 AND date>=? ORDER BY date,time', d),
    banners: all(`SELECT id,title,text,image,url,button,advertiser,placement FROM banners WHERE active=1 AND (date_from='' OR date_from<=?) AND (date_to='' OR date_to>=?)`, d, d),
    tariffs: all('SELECT * FROM tariffs WHERE active=1 ORDER BY sort,id'),
    settings: Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, s[k] || ''])),
  };
}

// ───────────── Погода: Open-Meteo, без ключа ─────────────
let weatherCache = null; let weatherJob = null;
async function weather() {
  if (weatherCache && Date.now() - weatherCache.at < 10 * 60e3) return weatherCache.data;
  weatherJob ??= (async () => {
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=49.8047&longitude=73.1094&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FAlmaty&forecast_days=3&wind_speed_unit=ms';
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
    const j = await r.json(); const c = j.current;
    const data = {
      temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), code: c.weather_code, wind: Math.round(c.wind_speed_10m), day: !!c.is_day, time: c.time,
      daily: j.daily.time.map((t, i) => ({ date: t, code: j.daily.weather_code[i], max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]) })),
    };
    weatherCache = { at: Date.now(), data };
    return data;
  })().finally(() => { weatherJob = null; });
  return weatherJob;
}

// ───────────── Отправка заявок ─────────────
async function post(url, body, headers = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}
async function notifyAdmin(text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  try { await post(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { chat_id: env.TELEGRAM_CHAT_ID, text }); }
  catch (e) { console.error('Telegram: уведомление не отправлено:', e.message); }
}

// ───────────── Публичное API ─────────────
const api = {
  'GET /api/bootstrap': () => bootstrap(),
  'GET /api/weather': async () => {
    try { return await weather(); } catch (e) { console.error('Погода:', e.message); throw new HttpError(503, 'Погода временно недоступна'); }
  },
  'GET /api/reviews': (req, url) => all(`SELECT name,rating,text,created_at FROM reviews WHERE place_id=? AND status='approved' ORDER BY id DESC LIMIT 50`, Number(url.searchParams.get('place')) || 0),
  'POST /api/reviews': async (req) => {
    limit(`rev:${ipOf(req)}`, 5, 3600e3);
    const b = await readJson(req);
    const rating = Number(b.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Поставьте оценку от 1 до 5');
    if (!get('SELECT 1 x FROM places WHERE id=? AND published=1', Number(b.place_id) || 0)) throw new HttpError(404, 'Заведение не найдено');
    insert('reviews', { place_id: Number(b.place_id), name: str(b.name, 60, 'Имя'), rating, text: str(b.text, 1500, 'Отзыв') });
    return { ok: true };
  },
  'POST /api/want': async (req) => {
    limit(`want:${ipOf(req)}`, 60, 3600e3);
    const b = await readJson(req);
    run('UPDATE places SET wants=MAX(0,wants+?) WHERE id=? AND published=1', b.on ? 1 : -1, Number(b.place_id) || 0);
    return { ok: true };
  },
  'POST /api/bookings': async (req) => {
    limit(`book:${ipOf(req)}`, 8, 3600e3);
    const b = await readJson(req);
    const p = get('SELECT * FROM places WHERE id=? AND published=1', Number(b.place_id) || 0);
    if (!p) throw new HttpError(404, 'Заведение не найдено');
    const date = str(b.date, 10, 'Дата'); const time = str(b.time, 5, 'Время'); const people = Number(b.people);
    const limitDate = new Date(localNow().getTime() + 180 * 864e5).toISOString().slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date < today() || date > limitDate) throw bad('Выберите дату: от сегодня до полугода вперёд');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw bad('Укажите время');
    if (date === today() && time <= localNow().toISOString().slice(11, 16)) throw bad('Это время уже прошло');
    if (!Number.isInteger(people) || people < 1 || people > 200) throw bad('Укажите количество человек: от 1 до 200');
    const phone = str(b.phone, 25, 'Телефон');
    if (!phoneOk(phone)) throw bad('Проверьте номер телефона');
    const token = crypto.randomBytes(16).toString('hex');
    const row = { token, place_id: p.id, place_name: p.name, date, time, people, name: str(b.name, 60, 'Имя'), phone, comment: str(b.comment, 500, 'Комментарий', false) };
    insert('bookings', row);
    if (p.booking_webhook) {
      try {
        const { token: id, place_id, ...rest } = row;
        await post(p.booking_webhook, { id, ...rest }, env.BOOKING_WEBHOOK_SECRET ? { 'X-Afisha-Secret': env.BOOKING_WEBHOOK_SECRET } : {});
        run(`UPDATE bookings SET delivered=1, status='sent' WHERE token=?`, token);
      } catch (e) { console.error(`Бронирование: ${p.name} не приняло заявку:`, e.message); }
    }
    // В уведомление не кладём имя и телефон: они остаются в админ-панели.
    notifyAdmin(`Новый запрос на бронирование: ${p.name}, ${date} ${time}, гостей: ${people}`);
    return bookingOut(get('SELECT * FROM bookings WHERE token=?', token));
  },
  'POST /api/bookings/status': async (req) => {
    const b = await readJson(req);
    const t = (Array.isArray(b.tokens) ? b.tokens : []).filter((x) => /^[0-9a-f]{32}$/.test(x)).slice(0, 50);
    return t.map((x) => get('SELECT * FROM bookings WHERE token=?', x)).filter(Boolean).map(bookingOut);
  },
  'POST /api/bookings/cancel': async (req) => {
    const b = await readJson(req);
    run(`UPDATE bookings SET status='cancelled' WHERE token=? AND status IN ('new','sent','confirmed')`, String(b.token));
    const x = get('SELECT * FROM bookings WHERE token=?', String(b.token));
    if (!x) throw new HttpError(404, 'Заявка не найдена');
    if (x.delivered) notifyAdmin(`Гость отменил заявку: ${x.place_name}, ${x.date} ${x.time}. Сообщите заведению.`);
    return bookingOut(x);
  },
  'POST /api/messages': async (req) => {
    limit(`msg:${ipOf(req)}`, 5, 3600e3);
    const b = await readJson(req);
    insert('messages', { name: str(b.name, 60, 'Имя'), contact: str(b.contact, 100, 'Телефон или почта'), topic: str(b.topic, 60, 'Тема', false), text: str(b.text, 3000, 'Сообщение') });
    notifyAdmin('Новое сообщение в форме обратной связи');
    return { ok: true };
  },
  'POST /api/banner-click': async (req) => {
    limit(`ban:${ipOf(req)}`, 60, 3600e3);
    run('UPDATE banners SET clicks=clicks+1 WHERE id=?', Number((await readJson(req)).id) || 0);
    return { ok: true };
  },
  // Айзере. Переписка не сохраняется. Без ключа или при сбое сайт сам подбирает места по настроению.
  'POST /api/assistant': async (req) => {
    if (!AI_KEY) return { mode: 'simple' };
    limit(`ai:${ipOf(req)}`, 30, 3600e3);
    const b = await readJson(req);
    const history = (Array.isArray(b.messages) ? b.messages : []).slice(-12).map((m) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: String(m?.text ?? '').trim().slice(0, m?.role === 'assistant' ? 3500 : 500) })).filter((m) => m.content);
    while (history[0]?.role === 'assistant') history.shift();
    if (history.at(-1)?.role !== 'user') throw bad('Напишите сообщение');
    if (aiDay.date !== today()) aiDay = { date: today(), n: 0 };
    if (aiDay.n >= AI_DAILY) { if (aiDay.n++ === AI_DAILY) console.error(`Айзере: дневной лимит ${AI_DAILY} ответов исчерпан`); return { mode: 'simple' }; }
    aiDay.n++;
    try {
      const w = await weather().catch(() => null);
      return { mode: 'ai', ...await aizere.ask({ key: AI_KEY, model: env.AI_MODEL || 'claude-opus-5-5', base: env.AI_BASE_URL || 'https://api.anthropic.com', history, data: bootstrap(), weather: w }) };
    } catch (e) { console.error('Айзере:', e.message); return { mode: 'simple' }; }
  },
  // Точка интеграции с Казахтелекомом. Адрес не сохраняется. Без согласованного API ответ о доступности не выдаётся.
  'POST /api/internet/check': async (req) => {
    limit(`net:${ipOf(req)}`, 20, 3600e3);
    const b = await readJson(req);
    const a = { city: str(b.city, 60, 'Город'), street: str(b.street, 100, 'Улица'), house: str(b.house, 20, 'Номер дома'), flat: str(b.flat, 10, 'Квартира', false) };
    const url = settings().internet_check_url || 'https://telecom.kz/';
    if (!env.TELECOM_API_URL) return { status: 'not_connected', url };
    try {
      const r = await post(env.TELECOM_API_URL, a, env.TELECOM_API_KEY ? { Authorization: `Bearer ${env.TELECOM_API_KEY}` } : {});
      const j = await r.json();
      if (typeof j.available !== 'boolean') throw new Error('нет поля available');
      return { status: j.available ? 'available' : 'unavailable', technology: String(j.technology || '').slice(0, 60), url };
    } catch (e) { console.error('API Казахтелеком:', e.message); return { status: 'error', url }; }
  },
};
const bookingOut = (b) => ({ token: b.token, place_id: b.place_id, place: b.place_name, date: b.date, time: b.time, people: b.people, status: b.status, delivered: !!b.delivered, note: b.admin_note });

// ───────────── Администратор: вход ─────────────
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
async function hashPassword(pw) { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(pw, salt)).toString('hex')}`; }
async function checkPassword(pw, stored) {
  const [salt, key] = (stored || `${'00'.repeat(16)}:${'00'.repeat(64)}`).split(':').map((x) => Buffer.from(x, 'hex'));
  return crypto.timingSafeEqual(await scrypt(pw, salt), key) && !!stored;
}
const COOKIE = SECURE ? '__Host-afisha' : 'afisha';
const cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${SECURE ? '; Secure' : ''}`;
const tokenOf = (req) => (String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`)) || [])[1];
function adminOf(req) {
  const t = tokenOf(req);
  return t && get('SELECT a.id,a.login FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires>?', sha(t), Date.now());
}
function startSession(res, adminId) {
  const t = crypto.randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  insert('sessions', { token_hash: sha(t), admin_id: adminId, expires: Date.now() + 7 * 864e5 });
  res.setHeader('Set-Cookie', cookie(t, 7 * 86400));
}
const SETUP_FILE = path.join(DATA_DIR, 'setup-code.txt');
function setupCode() {
  if (get('SELECT 1 x FROM admins')) { fs.rmSync(SETUP_FILE, { force: true }); return null; }
  if (!fs.existsSync(SETUP_FILE)) fs.writeFileSync(SETUP_FILE, crypto.randomBytes(6).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(SETUP_FILE, 'utf8').trim();
}
const password = (v) => { const p = String(v ?? ''); if (p.length < 10 || p.length > 200) throw bad('Пароль должен быть не короче 10 символов'); return p; };

// ───────────── Администратор: таблицы ─────────────
// Разрешённые поля: t текст, n число, b да/нет, j JSON, u ссылка, d дата. «!» — обязательное.
const F = {
  places: { name: 't!', category: 't!', extra_categories: 'j', description: 't', address: 't', lat: 'n', lng: 'n', hours: 'j', hours_note: 't', price_text: 't', price_min: 'n', price_max: 'n', payment: 't', age_limit: 't', kids: 'n', phone: 't', website: 'u', instagram: 'u', photo: 'u', photo_credit: 't', photo_source: 'u', ages: 'j', groups_fit: 'j', weather: 'j', tags: 'j', featured: 'b', published: 'b', source: 't', source_url: 'u', source_date: 't', booking_webhook: 'u' },
  events: { title: 't!', kind: 't', date: 'd!', time: 't', venue: 't', address: 't', place_id: 'n', price_text: 't', price_min: 'n', age_limit: 't', description: 't', url: 'u', photo: 'u', photo_credit: 't', source: 't', published: 'b' },
  categories: { slug: 't!', name: 't!', name_kk: 't', icon: 't', color: 't', sort: 'n', visible: 'b' },
  banners: { title: 't!', text: 't', image: 'u', url: 'u', button: 't', advertiser: 't', placement: 't', date_from: 'd', date_to: 'd', active: 'b' },
  tariffs: { name: 't!', kind: 't', technology: 't', speed: 't', price: 'n', price_first: 'n', features: 't', note: 't', url: 'u', sort: 'n', active: 'b' },
  bookings: { status: 't!', admin_note: 't' },
  reviews: { status: 't!' },
  messages: { status: 't!' },
};
const ORDER = { places: 'name', events: 'date DESC', categories: 'sort,id', banners: 'id DESC', tariffs: 'sort,id', bookings: 'id DESC', reviews: 'id DESC', messages: 'id DESC' };
const STATUS = { bookings: ['new', 'sent', 'confirmed', 'declined', 'cancelled'], reviews: ['new', 'approved', 'rejected'], messages: ['new', 'done'] };
function clean(table, b, partial) {
  const o = {};
  for (const [k, spec] of Object.entries(F[table])) {
    if (!(k in b)) { if (!partial && spec.endsWith('!')) throw bad(`Не заполнено поле: ${k}`); continue; }
    const v = b[k]; const type = spec[0];
    if (type === 'n') { o[k] = v === '' || v === null ? null : Number(v); if (Number.isNaN(o[k])) throw bad(`Поле ${k} должно быть числом`); }
    else if (type === 'b') o[k] = v ? 1 : 0;
    else if (type === 'j') o[k] = v === null ? null : JSON.stringify(v);
    else if (type === 'u') o[k] = safeUrl(str(v, 1000, k, false));
    else o[k] = str(v, 6000, k, spec.endsWith('!'));
    if (type === 'd' && o[k] && !/^\d{4}-\d\d-\d\d$/.test(o[k])) throw bad('Дата должна быть в виде ГГГГ-ММ-ДД');
  }
  if (STATUS[table] && !STATUS[table].includes(o.status)) throw bad('Неизвестный статус');
  if (table === 'categories') {
    if (o.slug && !/^[a-z0-9-]+$/.test(o.slug)) throw bad('Код категории: латинские буквы, цифры и дефис');
    if (o.color && !/^#[0-9a-f]{6}$/i.test(o.color)) throw bad('Цвет в виде #6a35ff');
  }
  if (o.hours && o.hours !== 'null') {
    const h = JSON.parse(o.hours); const t = /^([01]\d|2[0-4]):[0-5]\d$/;
    if (!Array.isArray(h) || h.length !== 7 || !h.every((d) => d === null || (Array.isArray(d) && d.length === 2 && d.every((x) => t.test(x))))) throw bad('Проверьте график работы');
  }
  return o;
}
function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function admin(req, res, url) {
  const parts = url.pathname.split('/').slice(3); const m = req.method;
  // Защита от поддельных запросов с чужих сайтов: свой заголовок + SameSite=Strict.
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'afisha-admin') throw new HttpError(403, 'Запрос отклонён');

  if (parts[0] === 'state' && m === 'GET') return { setup: !!setupCode(), user: adminOf(req)?.login || null };
  if (parts[0] === 'setup' && m === 'POST') {
    limit(`setup:${ipOf(req)}`, 10, 900e3);
    const b = await readJson(req); const code = setupCode();
    if (!code) throw new HttpError(403, 'Администратор уже создан');
    if (!crypto.timingSafeEqual(Buffer.from(sha(String(b.code || '').trim())), Buffer.from(sha(code)))) throw new HttpError(403, 'Неверный код установки');
    const login = str(b.login, 40, 'Логин'); const hash = await hashPassword(password(b.password));
    if (!setupCode()) throw new HttpError(403, 'Администратор уже создан');
    startSession(res, insert('admins', { login, hash })); setupCode();
    return { ok: true };
  }
  if (parts[0] === 'login' && m === 'POST') {
    const b = await readJson(req); const login = String(b.login || '').trim();
    limit(`login:${ipOf(req)}`, 8, 900e3); limit(`login-user:${login.slice(0, 40)}`, 20, 900e3);
    const a = get('SELECT * FROM admins WHERE login=?', login);
    if (!(await checkPassword(String(b.password || '').slice(0, 200), a?.hash))) throw new HttpError(401, 'Неверный логин или пароль');
    startSession(res, a.id);
    return { ok: true };
  }

  const me = adminOf(req);
  if (!me) throw new HttpError(401, 'Войдите в админ-панель');
  if (parts[0] === 'logout' && m === 'POST') { run('DELETE FROM sessions WHERE token_hash=?', sha(tokenOf(req))); res.setHeader('Set-Cookie', cookie('', 0)); return { ok: true }; }
  if (parts[0] === 'password' && m === 'POST') {
    limit(`pw:${me.id}`, 8, 900e3);
    const b = await readJson(req); const a = get('SELECT * FROM admins WHERE id=?', me.id);
    if (!(await checkPassword(String(b.current || '').slice(0, 200), a.hash))) throw new HttpError(403, 'Текущий пароль неверный');
    run('UPDATE admins SET hash=? WHERE id=?', await hashPassword(password(b.password)), me.id);
    run('DELETE FROM sessions WHERE admin_id=?', me.id); startSession(res, me.id);
    return { ok: true };
  }
  if (parts[0] === 'summary' && m === 'GET') {
    const n = (sql) => get(sql).n;
    return {
      places: n('SELECT COUNT(*) n FROM places'), events: get('SELECT COUNT(*) n FROM events WHERE date>=?', today()).n,
      bookings: n(`SELECT COUNT(*) n FROM bookings WHERE status='new'`), reviews: n(`SELECT COUNT(*) n FROM reviews WHERE status='new'`), messages: n(`SELECT COUNT(*) n FROM messages WHERE status='new'`),
      integrations: { telegram: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID), telecom: !!env.TELECOM_API_URL, webhooks: n(`SELECT COUNT(*) n FROM places WHERE booking_webhook<>''`) },
    };
  }
  if (parts[0] === 'upload' && m === 'POST') {
    const buf = await readBody(req, 8e6); const ext = imageType(buf);
    if (!ext) throw bad('Подходят только фотографии JPG, PNG или WebP');
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, name), buf);
    return { url: `/uploads/${name}` };
  }
  if (parts[0] === 'settings') {
    if (m === 'GET') { const s = settings(); return Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, s[k] || ''])); }
    if (m === 'PUT') {
      const b = await readJson(req);
      for (const k of PUBLIC_SETTINGS) if (k in b) {
        const v = /_url$|_source$/.test(k) ? safeUrl(str(b[k], 1000, k, false)) : str(b[k], 6000, k, false);
        run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
      }
      return { ok: true };
    }
  }

  const [table, idRaw] = parts; const id = Number(idRaw) || 0;
  if (!Object.hasOwn(F, table)) throw new HttpError(404, 'Не найдено');
  if (m === 'GET') {
    const join = table === 'reviews' ? 'SELECT r.*, p.name place_name FROM reviews r JOIN places p ON p.id=r.place_id ORDER BY r.id DESC' : `SELECT * FROM ${table} ORDER BY ${ORDER[table]}`;
    const rows = all(join);
    return table === 'places' ? rows.map((p) => placeOut(p, true)) : rows;
  }
  if (m === 'POST' && !STATUS[table]) {
    const o = clean(table, await readJson(req), false);
    if (table === 'places') o.slug = uniqueSlug(o.name);
    if (table === 'categories' && get('SELECT 1 x FROM categories WHERE slug=?', o.slug)) throw bad('Категория с таким кодом уже есть');
    return { id: Number(insert(table, o)) };
  }
  const old = id && get(`SELECT * FROM ${table} WHERE id=?`, id);
  if (!old) throw new HttpError(404, 'Запись не найдена');
  if (m === 'PUT') {
    const o = clean(table, await readJson(req), true);
    if (table === 'categories' && o.slug && o.slug !== old.slug) throw bad('Код категории нельзя менять: на него ссылаются заведения');
    const k = Object.keys(o); if (!k.length) return { ok: true };
    run(`UPDATE ${table} SET ${k.map((x) => `${x}=?`).join(',')}${table === 'places' ? ",updated_at=datetime('now')" : ''} WHERE id=?`, ...k.map((x) => o[x]), id);
    return { ok: true };
  }
  if (m === 'DELETE') {
    if (table === 'categories') { const n = get('SELECT COUNT(*) n FROM places WHERE category=?', old.slug).n; if (n) throw bad(`В категории ${n} заведений. Сначала перенесите их.`); }
    run(`DELETE FROM ${table} WHERE id=?`, id);
    return { ok: true };
  }
  throw new HttpError(405, 'Метод не поддерживается');
}

// ───────────── Страницы и SEO ─────────────
const PAGES = {
  '/': ['Афиша Караганды — куда сходить сегодня, завтра и на выходных', 'Подберём интересное место в Караганде за одну минуту: кино, кафе, театры, парки, детские центры, концерты. Карта, погода и фильтры по возрасту, бюджету и компании.'],
  '/places': ['Куда сходить в Караганде — все места и умный подбор', 'Кинотеатры, кафе, театры, парки, катки, бассейны и детские центры Караганды с адресами на карте. Фильтры по погоде, возрасту, компании, бюджету и времени.'],
  '/search': ['Поиск — Афиша Караганды', 'Поиск по местам, мероприятиям, категориям и тарифам интернета в Караганде.'],
  '/events': ['Мероприятия в Караганде — концерты и события', 'Ближайшие концерты, стендапы и события Караганды: даты, площадки и цены билетов.'],
  '/kids': ['Куда сходить с детьми в Караганде', 'Детские центры, парки, цирк, зоопарк, музеи и бассейны Караганды для детей разного возраста.'],
  '/map': ['Карта развлечений Караганды', 'Интерактивная карта: кафе, кинотеатры, детские центры, спорт и места отдыха Караганды с построением маршрута.'],
  '/favorites': ['Избранное и мои заявки — Афиша Караганды', 'Сохранённые места и статусы запросов на бронирование.'],
  '/internet': ['Какой интернет для дома можно подключить в Караганде — тарифы Казахтелеком', 'Домашний интернет Казахтелеком в Караганде: тарифы, скорость, GPON, интернет с телевидением, оборудование и проверка подключения по адресу.'],
  '/contacts': ['Контакты — Афиша Караганды', 'Обратная связь, добавление заведения и реклама на городском портале «Афиша Караганды».'],
  '/credits': ['Источники данных и фотографий — Афиша Караганды', 'Авторы и лицензии фотографий, источники сведений о заведениях.'],
  '/privacy': ['Персональные данные — Афиша Караганды', 'Какие данные собирает портал и для чего.'],
};
const shell = () => fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const ldType = { cinema: 'MovieTheater', food: 'FoodEstablishment', club: 'NightClub', theatre: 'PerformingArtsTheater', parks: 'Park', museum: 'Museum', mall: 'ShoppingCenter', sport: 'SportsActivityLocation' };

function page(req, res, url) {
  const p = url.pathname.replace(/(.)\/$/, '$1');
  let status = 200; let title; let desc; let body = ''; let image = '/photos/avenue.jpg'; const ld = [];
  const link = (x) => `<li><a href="/place/${x.slug}">${esc(x.name)}</a>${x.address ? ` — ${esc(x.address)}` : ''}</li>`;
  if (PAGES[p]) {
    [title, desc] = PAGES[p];
    body = `<h1>${esc(title)}</h1><p>${esc(desc)}</p>`;
    if (p === '/') ld.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Афиша Караганды', url: SITE_URL, inLanguage: 'ru' });
    if (['/', '/places', '/map'].includes(p)) body += `<ul>${all('SELECT slug,name,address FROM places WHERE published=1 ORDER BY name').map(link).join('')}</ul>`;
    if (p === '/kids') body += `<ul>${all('SELECT slug,name,address FROM places WHERE published=1 AND kids=1 ORDER BY name').map(link).join('')}</ul>`;
    if (p === '/internet') body += `<ul>${all('SELECT * FROM tariffs WHERE active=1 ORDER BY sort').map((t) => `<li>${esc(t.name)}: ${esc(t.speed)}, ${t.price ?? '—'} ₸/мес.</li>`).join('')}</ul>`;
    if (p === '/events') for (const e of all('SELECT * FROM events WHERE published=1 AND date>=? ORDER BY date', today())) {
      body += `<article><h2>${esc(e.title)}</h2><p>${esc(e.date)} ${esc(e.time)} · ${esc(e.venue)} · ${esc(e.price_text)}</p></article>`;
      ld.push({ '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: e.time ? `${e.date}T${e.time}+05:00` : e.date, location: { '@type': 'Place', name: e.venue, address: `${e.address}, Караганда` }, ...(e.url && { url: e.url }) });
    }
  } else {
    const slug = (p.match(/^\/place\/([a-z0-9-]+)$/) || [])[1];
    const x = slug && get(`${PLACES_SQL} WHERE p.slug=? AND p.published=1`, slug);
    if (x) {
      const cat = get('SELECT name FROM categories WHERE slug=?', x.category)?.name || '';
      title = `${x.name} — ${cat}, Караганда`;
      desc = x.description || `${x.name} в Караганде${x.address ? `: ${x.address}` : ''}. Адрес на карте, график работы, контакты и запрос на бронирование.`;
      if (x.photo) image = x.photo;
      body = `<h1>${esc(x.name)}</h1><p>${esc(cat)}</p><p>${esc(x.address || 'Адрес: уточняйте у заведения')}</p><p>${esc(x.phone || '')}</p><p>${esc(x.description)}</p>`;
      ld.push({
        '@context': 'https://schema.org', '@type': ldType[x.category] || 'EntertainmentBusiness', name: x.name, url: `${SITE_URL}/place/${x.slug}`,
        address: { '@type': 'PostalAddress', addressLocality: 'Караганда', addressCountry: 'KZ', ...(x.address && { streetAddress: x.address }) },
        ...(x.lat && { geo: { '@type': 'GeoCoordinates', latitude: x.lat, longitude: x.lng } }), ...(x.phone && { telephone: x.phone }), ...(x.photo && { image: new URL(x.photo, SITE_URL).href }),
        ...(x.reviews && { aggregateRating: { '@type': 'AggregateRating', ratingValue: x.rating, reviewCount: x.reviews } }),
      });
    } else { status = 404; title = 'Страница не найдена — Афиша Караганды'; desc = ''; body = '<h1>Страница не найдена</h1>'; }
  }
  const canonical = SITE_URL + (p === '/' ? '/' : p);
  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${status === 404 || p === '/favorites' || p === '/search' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(canonical)}">`}
<meta property="og:type" content="website"><meta property="og:locale" content="ru_KZ"><meta property="og:site_name" content="Афиша Караганды">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(new URL(image, SITE_URL).href)}"><meta name="twitter:card" content="summary_large_image">
${ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('')}`;
  send(req, res, status, shell().replace('<!--HEAD-->', () => head).replace('<!--BODY-->', () => `<div class="wrap prerender">${body}</div>`), 'text/html; charset=utf-8', { 'Cache-Control': 'no-cache' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
function file(req, res, base, rel) {
  const f = path.join(base, rel);
  if (!f.startsWith(base + path.sep)) return false;
  let st; try { st = fs.statSync(f); } catch { return false; }
  const type = MIME[path.extname(f).toLowerCase()];
  if (!st.isFile() || !type) return false;
  const etag = `"${st.size.toString(36)}-${Math.trunc(st.mtimeMs).toString(36)}"`;
  const long = /^(photos|vendor)[\\/]/.test(rel) || base === UPLOADS_DIR;
  const h = { ETag: etag, 'Cache-Control': long ? 'public, max-age=2592000' : 'no-cache' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); res.end(); return true; }
  send(req, res, 200, fs.readFileSync(f), type, h);
  return true;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'); let p;
  try { p = decodeURIComponent(url.pathname); } catch { throw bad('Некорректный адрес'); }
  if (p.startsWith('/api/admin/')) return json(req, res, await admin(req, res, url));
  if (p.startsWith('/api/')) {
    const f = api[`${req.method} ${p}`];
    if (!f) throw new HttpError(404, 'Не найдено');
    return json(req, res, await f(req, url));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Метод не поддерживается');
  if (p === '/robots.txt') return send(req, res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${SITE_URL}/sitemap.xml\n`, 'text/plain; charset=utf-8');
  if (p === '/sitemap.xml') {
    const u = [...Object.keys(PAGES).filter((x) => x !== '/favorites' && x !== '/search'), ...all('SELECT slug FROM places WHERE published=1').map((x) => `/place/${x.slug}`)];
    return send(req, res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u.map((x) => `<url><loc>${esc(SITE_URL + x)}</loc></url>`).join('')}</urlset>`, 'application/xml; charset=utf-8');
  }
  if (p === '/admin' || p === '/admin/') return file(req, res, PUBLIC, 'admin.html');
  if (p.startsWith('/uploads/') && file(req, res, UPLOADS_DIR, p.slice(9))) return;
  if (path.extname(p)) { if (p !== '/index.html' && file(req, res, PUBLIC, p.slice(1))) return; throw new HttpError(404, 'Файл не найден'); }
  page(req, res, url);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof HttpError)) console.error(e);
    if (res.headersSent) return res.destroy();
    json(req, res, { error: e instanceof HttpError ? e.message : 'Ошибка сервера. Попробуйте позже.' }, e.status || 500);
  });
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Порт ${PORT} занят. Возможно, сайт уже запущен: откройте http://localhost:${PORT}` : e);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`\n  Афиша Караганды работает:  http://localhost:${PORT}\n  Админ-панель:              http://localhost:${PORT}/admin`);
  if (setupCode()) console.log(`  Код первой настройки лежит в файле: ${SETUP_FILE}`);
  console.log('\n  Чтобы остановить сайт, закройте это окно.\n');
});
