// Проверки: node tools/test.mjs. Работают на временной базе, рабочие данные не трогают.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { match, openState, weatherKind, searchItems, skyKind, skyHtml } from '../public/logic.js';
import { simpleAnswer } from '../public/aizere.js';

const root = path.join(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afisha-test-'));
const PORT = 41873; const base = `http://127.0.0.1:${PORT}`;
let n = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('  ok  ', name); });

// Логика подбора
const week = (h) => Array(7).fill(h);
const P = { category: 'food', extra_categories: ['kids'], name: 'Кафе «Ёлка»', address: 'ул. Ерубаева, 1', description: '', weather: ['sunny'], ages: ['a18'], groups_fit: ['duo'], tags: ['date'], kids: 1, price_min: null, price_max: null, hours: null };
const at = (day, h, m = 0) => ({ day, min: h * 60 + m, date: '' });
await ok('работа после полуночи', () => { const h = week(null); h[4] = ['20:00', '02:00']; assert.equal(openState(h, at(4, 23)).open, true); assert.equal(openState(h, at(5, 1, 59)).open, true); assert.equal(openState(h, at(5, 2)).open, false); assert.equal(openState(h, at(4, 1)).open, false); });
await ok('круглосуточно и неизвестный график', () => { assert.equal(openState(week(['00:00', '24:00']), at(6, 23, 59)).round, true); assert.equal(openState(null), null); });
await ok('неизвестная цена или график не выдаются за совпадение', () => { assert.equal(match(P, { budget: 'b1' }), 'maybe'); assert.equal(match(P, { time: 'now' }), 'maybe'); assert.equal(match({ ...P, price_min: 9000 }, { budget: 'b1' }), 'no'); assert.equal(match({ ...P, price_min: 0, price_max: 0 }, { budget: 'free' }), 'yes'); assert.equal(match({ ...P, price_min: 0, price_max: 0 }, { budget: 'b4' }), 'no'); });
await ok('поиск по названию и адресу, ё = е', () => { assert.equal(match(P, { q: 'елка' }), 'yes'); assert.equal(match(P, { q: 'ерубаева 1' }), 'yes'); assert.equal(match(P, { q: 'абая' }), 'no'); });
await ok('погода, возраст, компания, категория', () => { assert.equal(match(P, { weather: 'frost' }), 'no'); assert.equal(match(P, { weather: 'any', age: 'a18', group: 'duo', cat: 'kids' }), 'yes'); assert.equal(match(P, { age: 'a0' }), 'no'); assert.equal(weatherKind({ temp: -20, code: 0 }), 'frost'); assert.equal(weatherKind({ temp: 15, code: 61 }), 'rain'); });

await ok('общий поиск: формы слов, опечатки, раскладка, адрес', () => { const it = [{ title: 'Кинотеатры', text: '' }, { title: 'Карагандинский цирк', text: 'Цирк ул. Комиссарова, 45' }, { title: 'Караганды-Арена', text: 'Катки пр. Республики, 13' }, { title: 'Новогодний концерт', text: '26 декабря' }]; const f = (q) => searchItems(it, q).map((x) => x.title)[0]; assert.equal(f('кино'), 'Кинотеатры'); assert.equal(f('rbyj'), 'Кинотеатры'); assert.equal(f('в цирке'), 'Карагандинский цирк'); assert.equal(f('каток'), 'Караганды-Арена'); assert.equal(f('республики 13'), 'Караганды-Арена'); assert.equal(f('концрет'), 'Новогодний концерт'); assert.equal(f('концерты'), 'Новогодний концерт'); assert.equal(f('абракадабра'), undefined); assert.equal(f('  ,. '), undefined); });

await ok('погода в шапке соответствует коду метеослужбы', () => { for (const [c, k] of [[0, 'clear'], [2, 'partly'], [3, 'cloudy'], [45, 'fog'], [53, 'drizzle'], [63, 'rain'], [73, 'snow'], [81, 'rain'], [86, 'snow'], [95, 'storm']]) assert.equal(skyKind({ code: c }), k); assert.match(skyHtml({ code: 0, day: true }), /class="sun"/); assert.doesNotMatch(skyHtml({ code: 0, day: false }), /class="sun"/); assert.equal(skyHtml(false), ''); });

await ok('Айзере без ИИ: настроение, условия, продолжение', () => {
  const mk = (id, category, o = {}) => ({ ...P, id, category, extra_categories: [], name: `М${id}`, weather: ['sunny', 'frost'], ages: [], tags: [], kids: 0, ...o });
  const data = { events: [{ id: 7 }], places: [mk(1, 'games'), mk(2, 'food'), mk(3, 'parks', { price_min: 0, price_max: 0, weather: ['sunny'] }), mk(4, 'rink', { tags: ['date'] }), mk(5, 'kids', { kids: 1 }), mk(6, 'club')] };
  const q = (s, o = {}) => simpleAnswer(s, { data, ...o });
  assert.deepEqual(q('Мне скучно').places.sort(), [1, 4]); assert.deepEqual(q('Хочу романтики').places, [4]); assert.deepEqual(q('мы с детьми').places, [5]); assert.deepEqual(q('я голодный, хочу поесть').places, [2]);
  assert.deepEqual(q('хочу погулять', { weather: { temp: -20, code: 0 } }).places, []); assert.deepEqual(q('погулять бесплатно').places, [3]); assert.deepEqual(q('бесплатно', { ctx: q('мне скучно').ctx, weather: { temp: -20, code: 0 } }).places, [3]);
  const a = q('мне скучно'); assert.equal(q('ещё варианты', { ctx: a.ctx }).places.length, 0); assert.deepEqual(q('какие концерты?').events, [7]); assert.deepEqual(q('какой тариф?').links, ['/internet']);
  const c = q('я не хочу жить'); assert.match(c.reply, /112/); assert.equal(c.places.length, 0); assert.equal(q('абырвалг').places.length, 0);
});

// Заведение-приёмник заявок
let got = null; const hook = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { got = { body: JSON.parse(b), secret: q.headers['x-afisha-secret'] }; r.end('ok'); }); }).listen(0, '127.0.0.1');
await new Promise((r) => { hook.on('listening', r); });
// Подставной сервер вместо Claude API
const ai = { reply: { reply: 'Привет', places: [1, 1, 99999, 'x'], events: [88888], links: ['/events', 'https://evil.example'], suggestions: ['а'] }, stop: 'end_turn', status: 200, seen: null, n: 0 };
const brain = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { ai.n++; ai.seen = { body: JSON.parse(b), key: q.headers['x-api-key'] }; r.statusCode = ai.status; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ stop_reason: ai.stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(ai.reply) }] })); }); }).listen(0, '127.0.0.1');
await new Promise((r) => { brain.on('listening', r); });
const srv = spawn(process.execPath, [path.join(root, 'server/server.js')], { env: { ...process.env, PORT, HOST: '127.0.0.1', DATA_DIR: dir, SITE_URL: base, BOOKING_WEBHOOK_SECRET: 's1', TELECOM_API_URL: '', TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', ANTHROPIC_API_KEY: 'test-key', AI_BASE_URL: `http://127.0.0.1:${brain.address().port}`, AI_DAILY_LIMIT: '5', AI_MODEL: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r, no) => { srv.stdout.on('data', (d) => String(d).includes('работает') && r()); srv.on('exit', () => no(new Error('сервер не запустился'))); });

let cookie = '';
const call = async (p, method = 'GET', body, h = {}) => { const r = await fetch(base + p, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...h }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, h: r.headers }; };
const X = { 'X-Requested-With': 'afisha-admin' };
const adm = (p, m, b) => call(`/api/admin/${p}`, m, b, X);
try {
  const boot = (await call('/api/bootstrap')).j; const p1 = boot.places[0];
  await ok('каталог загружается, служебные поля скрыты', () => { assert.ok(boot.places.length > 80); assert.ok(!('booking_webhook' in p1)); assert.equal(boot.categories.length, 16); });
  await ok('все страницы и карта сайта отвечают', async () => { const xml = (await call('/sitemap.xml')).j; const u = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].slice(base.length)); assert.ok(u.length > 90); for (const x of u) { const r = await call(x); assert.equal(r.s, 200, x); assert.match(r.j, /<h1>/); } assert.equal((await call('/place/net-takogo')).s, 404); });
  await ok('чужие файлы недоступны', async () => { for (const x of ['/../server/db.js', '/%2e%2e/server/db.js', '/..%5cserver%5cdb.js', '/uploads/%2e%2e%2fafisha.db', '/uploads/..%5csetup-code.txt']) { const r = await call(x); assert.ok(r.s >= 400, `${x} → ${r.s}`); } });
  await ok('админка закрыта без входа', async () => { for (const t of ['places', 'bookings', 'messages', 'settings', 'summary']) assert.equal((await adm(t)).s, 401); assert.equal((await adm('places/1', 'DELETE')).s, 401); });
  await ok('первая настройка только по коду', async () => { assert.equal((await adm('setup', 'POST', { code: 'x', login: 'a', password: 'test-password-1' })).s, 403); const code = fs.readFileSync(path.join(dir, 'setup-code.txt'), 'utf8'); assert.equal((await adm('setup', 'POST', { code, login: 'tester', password: 'short' })).s, 400); const r = await adm('setup', 'POST', { code, login: 'tester', password: 'test-password-1' }); assert.equal(r.s, 200); const c = r.h.get('set-cookie'); assert.match(c, /HttpOnly; SameSite=Strict/); cookie = c.split(';')[0]; assert.ok(!fs.existsSync(path.join(dir, 'setup-code.txt'))); assert.equal((await adm('setup', 'POST', { code, login: 'b', password: 'test-password-1' })).s, 403); });
  await ok('запрос без защитного заголовка отклонён', async () => assert.equal((await call('/api/admin/places/1', 'DELETE')).s, 403));
  let id;
  await ok('добавить, изменить и удалить заведение', async () => { id = (await adm('places', 'POST', { name: 'Тест <b>', category: 'food', hours: Array(7).fill(['10:00', '22:00']), published: 1, booking_webhook: `http://127.0.0.1:${hook.address().port}/` })).j.id; assert.ok(id); assert.equal((await adm(`places/${id}`, 'PUT', { price_text: '1 000 ₸', price_min: 1000 })).s, 200); const x = (await call('/api/bootstrap')).j.places.find((q) => q.id === id); assert.equal(x.price_min, 1000); assert.equal(x.can_send, true); assert.ok(!(await call(`/place/${x.slug}`)).j.includes('Тест <b>')); assert.equal((await adm('places', 'POST', { name: 'x', category: 'food', website: 'javascript:alert(1)' })).s, 400); assert.equal((await adm(`places/${id}`, 'PUT', { hours: [['25:00', '1']] })).s, 400); });
  const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); const bk = { place_id: id, date: day, time: '19:00', people: 3, name: 'Гость', phone: '+7 700 000 00 00' };
  await ok('заявка уходит заведению и не считается бронью', async () => { const r = await call('/api/bookings', 'POST', bk); assert.equal(r.j.status, 'sent'); assert.equal(got.body.people, 3); assert.equal(got.secret, 's1'); const s = await call('/api/bookings', 'POST', { ...bk, place_id: p1.id }); assert.equal(s.j.status, 'new'); const list = (await adm('bookings')).j; assert.equal(list.length, 2); await adm(`bookings/${list[0].id}`, 'PUT', { status: 'confirmed' }); assert.equal((await call('/api/bookings/status', 'POST', { tokens: [s.j.token] })).j[0].status, 'confirmed'); assert.equal((await call('/api/bookings/cancel', 'POST', { token: s.j.token })).j.status, 'cancelled'); });
  await ok('ошибочные заявки отклоняются', async () => { for (const b of [{ date: '2020-01-01' }, { time: '99:00' }, { people: 0 }, { phone: 'abc' }]) assert.equal((await call('/api/bookings', 'POST', { ...bk, ...b })).s, 400); });
  await ok('отзыв виден только после проверки', async () => { await call('/api/reviews', 'POST', { place_id: id, name: 'А', rating: 4, text: 'Хорошо' }); assert.equal((await call(`/api/reviews?place=${id}`)).j.length, 0); const r = (await adm('reviews')).j[0]; await adm(`reviews/${r.id}`, 'PUT', { status: 'approved' }); assert.equal((await call(`/api/reviews?place=${id}`)).j.length, 1); assert.equal((await call('/api/bootstrap')).j.places.find((q) => q.id === id).rating, 4); });
  await ok('загрузка: только настоящие картинки', async () => { assert.equal((await adm('upload', 'POST', Buffer.from('<svg onload=alert(1)>'))).s, 400); const u = await adm('upload', 'POST', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')); assert.match(u.j.url, /^\/uploads\/\w+\.png$/); assert.equal((await call(u.j.url)).h.get('content-type'), 'image/png'); });
  await ok('события, баннеры, тарифы, категории', async () => { assert.ok((await adm('events', 'POST', { title: 'Т', date: day, published: 1 })).j.id); assert.ok((await adm('banners', 'POST', { title: 'Р', placement: 'home', date_from: '', date_to: '', active: 1 })).j.id); assert.ok((await adm('tariffs', 'POST', { name: 'Т', price: 1, active: 1 })).j.id); assert.ok((await adm('categories', 'POST', { slug: 'new-cat', name: 'Н', color: '#123456', visible: 1 })).j.id); assert.equal((await adm('categories/1', 'DELETE')).s, 400); const b = (await call('/api/bootstrap')).j; assert.ok(b.banners.length && b.events.some((e) => e.title === 'Т')); });
  await ok('проверка адреса не выдумывает ответ', async () => { const r = (await call('/api/internet/check', 'POST', { city: 'Караганда', street: 'Абая', house: '1' })).j; assert.equal(r.status, 'not_connected'); assert.match(r.url, /^https:\/\/telecom\.kz\//); });
  await ok('Айзере с ИИ: только места из базы, сбой не ломает чат', async () => {
    const say = (messages) => call('/api/assistant', 'POST', { messages }); const one = [{ role: 'user', text: 'а' }];
    const r = (await say([{ role: 'assistant', text: 'x' }, { role: 'user', text: 'мне грустно' }])).j;
    assert.equal(r.mode, 'ai'); assert.deepEqual(r.places, [1]); assert.deepEqual(r.events, []); assert.deepEqual(r.links, ['/events']);
    const b = ai.seen.body; assert.equal(ai.seen.key, 'test-key'); assert.equal(b.model, 'claude-opus-5-5'); assert.deepEqual(b.messages, [{ role: 'user', content: 'мне грустно' }]);
    assert.ok(b.system[0].cache_control && b.system[0].text.includes('КАТАЛОГ МЕСТ') && !b.system[0].text.includes('СЕЙЧАС\n')); assert.ok(!JSON.stringify(b).includes('webhook'));
    console.log('       знаков в подсказке для ИИ:', b.system[0].text.length);
    assert.equal((await say([])).s, 400); ai.stop = 'refusal'; assert.equal((await say(one)).j.mode, 'ai'); ai.stop = 'max_tokens'; assert.equal((await say(one)).j.mode, 'simple');
    ai.stop = 'end_turn'; ai.status = 401; const n = ai.n; assert.equal((await say(one)).j.mode, 'simple'); assert.equal(ai.n, n + 1); ai.status = 200;
    await say(one); const k = ai.n; assert.equal((await say(one)).j.mode, 'simple'); assert.equal(ai.n, k);
  });
  await ok('сообщение и удаление', async () => { assert.equal((await call('/api/messages', 'POST', { name: 'А', contact: 'a@b.kz', text: 'т' })).s, 200); assert.equal((await adm(`places/${id}`, 'DELETE')).s, 200); });
  await ok('выход и перебор пароля', async () => { await adm('logout', 'POST'); assert.equal((await adm('places')).s, 401); cookie = ''; let s; for (let i = 0; i < 9; i++) s = (await adm('login', 'POST', { login: 'tester', password: 'wrong' })).s; assert.equal(s, 429); });
  console.log(`\nПройдено проверок: ${n}`);
} catch (e) { console.error('\nОШИБКА:', e); process.exitCode = 1; } finally { srv.removeAllListeners('exit'); srv.kill(); hook.close(); brain.close(); await new Promise((r) => { srv.on('exit', r); }); fs.rmSync(dir, { recursive: true, force: true }); }
