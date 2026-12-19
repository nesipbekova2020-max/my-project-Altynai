import { icon, iconNames } from '/icons.js';
import { WEATHER, AGE, GROUP } from '/logic.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'); const dialog = $('#dialog');
let cats = []; let places = []; let sum = {}; let section = 'home'; let rows = [];

let timer; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 3000); }
async function api(path, method = 'GET', body) {
  const raw = body instanceof Blob; let r;
  try { r = await fetch(`/api/admin/${path}`, { method, headers: { 'X-Requested-With': 'afisha-admin', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body && JSON.stringify(body) }); } catch { throw new Error('Нет связи с сервером'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') { auth(false); throw new Error('Войдите заново'); }
  if (!r.ok) throw new Error(j.error || 'Ошибка');
  return j;
}
async function submit(e, fn) {
  e.preventDefault(); const f = e.target; const b = $('button.btn:not([type=button])', f); $('.err', f)?.remove(); b.disabled = true;
  try { await fn(new FormData(f), f); } catch (x) { b.insertAdjacentHTML('beforebegin', `<p class="err full" role="alert">${esc(x.message)}</p>`); } finally { b.disabled = false; }
}

// Поля форм: [ключ, подпись, тип, подсказка]
const PLACES_OPT = () => [['', 'Не привязано'], ...places.map((p) => [p.id, p.name])];
const T = {
  places: { title: 'Заведения', add: 'Добавить заведение', cols: [['name', 'Название'], ['category', 'Категория', (v) => cats.find((c) => c.slug === v)?.name || v], ['address', 'Адрес'], ['price_text', 'Стоимость'], ['published', 'На сайте', (v) => (v ? 'Да' : 'Скрыто')]], def: { published: 1, kids: null, ages: [], groups_fit: [], weather: ['sunny', 'rain', 'snow', 'frost'], tags: [], extra_categories: [], hours: null }, fields: [
    ['name', 'Название', 'text!'], ['category', 'Категория', 'select', () => cats.map((c) => [c.slug, c.name])], ['description', 'Описание', 'area'], ['photo', 'Фотография', 'photo'], ['photo_credit', 'Автор фото', 'text'], ['photo_source', 'Ссылка на источник фото', 'text'],
    ['address', 'Адрес', 'text'], ['phone', 'Телефон', 'text'], ['lat', 'Широта (для карты)', 'num'], ['lng', 'Долгота (для карты)', 'num'], ['website', 'Сайт', 'text'], ['instagram', 'Ссылка на Instagram', 'text'],
    ['hours', 'График работы', 'hours'], ['hours_note', 'Примечание к графику', 'text'], ['price_text', 'Стоимость текстом', 'text'], ['price_min', 'Цена на человека от, ₸', 'num'], ['price_max', 'Цена на человека до, ₸', 'num'], ['payment', 'Способы оплаты', 'text'], ['age_limit', 'Возрастные ограничения', 'text'],
    ['kids', 'Подходит для детей', 'select', () => [['', 'Неизвестно'], [1, 'Да'], [0, 'Нет']]], ['ages', 'Возраст гостей', 'checks', AGE], ['groups_fit', 'Компания', 'checks', GROUP], ['weather', 'Погода', 'checks', WEATHER.slice(0, 4)], ['tags', 'Подборки', 'checks', [['date', 'Свидание'], ['free', 'Бесплатно'], ['group', 'Для компании']]], ['extra_categories', 'Дополнительные категории', 'checks', () => cats.map((c) => [c.slug, c.name])],
    ['booking_webhook', 'Адрес приёма заявок (webhook)', 'text'], ['source', 'Источник сведений', 'text'], ['source_url', 'Ссылка на источник', 'text'], ['source_date', 'Дата проверки', 'date'], ['featured', 'Показывать в популярных', 'flag'], ['published', 'Показывать на сайте', 'flag']] },
  events: { title: 'Мероприятия', add: 'Добавить мероприятие', cols: [['date', 'Дата'], ['title', 'Название'], ['venue', 'Площадка'], ['price_text', 'Цена'], ['published', 'На сайте', (v) => (v ? 'Да' : 'Скрыто')]], def: { published: 1 }, fields: [['title', 'Название', 'text!'], ['kind', 'Вид (концерт, спектакль)', 'text'], ['date', 'Дата', 'date!'], ['time', 'Время', 'time'], ['venue', 'Площадка', 'text'], ['address', 'Адрес', 'text'], ['place_id', 'Заведение из каталога', 'select', PLACES_OPT], ['price_text', 'Цена текстом', 'text'], ['price_min', 'Цена от, ₸', 'num'], ['age_limit', 'Возраст', 'text'], ['url', 'Ссылка на билеты', 'text'], ['source', 'Источник', 'text'], ['description', 'Описание', 'area'], ['published', 'Показывать на сайте', 'flag']] },
  bookings: { title: 'Заявки на бронь', cols: [['created_at', 'Получена', (v) => new Date(`${v.replace(' ', 'T')}Z`).toLocaleString('ru-RU', { timeZone: 'Etc/GMT-5', dateStyle: 'short', timeStyle: 'short' })], ['place_name', 'Заведение'], ['date', 'Когда', (v, r) => `${v} ${r.time}`], ['people', 'Гостей'], ['name', 'Гость', (v, r) => `${v}, ${r.phone}${r.comment ? `. ${r.comment}` : ''}`]], status: [['new', 'Новая'], ['sent', 'Передана заведению'], ['confirmed', 'Подтверждена'], ['declined', 'Отклонена'], ['cancelled', 'Отменена']], fields: [['status', 'Статус', 'select', () => T.bookings.status], ['admin_note', 'Сообщение гостю', 'area']] },
  reviews: { title: 'Отзывы', cols: [['place_name', 'Заведение'], ['name', 'Автор'], ['rating', 'Оценка'], ['text', 'Отзыв']], status: [['new', 'На проверке'], ['approved', 'Опубликован'], ['rejected', 'Отклонён']] },
  messages: { title: 'Сообщения', cols: [['topic', 'Тема'], ['name', 'Имя'], ['contact', 'Контакт'], ['text', 'Сообщение']], status: [['new', 'Новое'], ['done', 'Обработано']] },
  categories: { title: 'Категории', add: 'Добавить категорию', cols: [['name', 'Название'], ['slug', 'Код'], ['sort', 'Порядок'], ['visible', 'На сайте', (v) => (v ? 'Да' : 'Скрыта')]], def: { visible: 1, sort: 200, color: '#6a35ff', icon: 'star' }, fields: [['name', 'Название', 'text!'], ['name_kk', 'Название на казахском', 'text'], ['slug', 'Код латиницей (потом не меняется)', 'text!'], ['icon', 'Иконка', 'select', () => iconNames.map((x) => [x, x])], ['color', 'Цвет', 'color'], ['sort', 'Порядок', 'num'], ['visible', 'Показывать на сайте', 'flag']] },
  banners: { title: 'Реклама', add: 'Добавить баннер', cols: [['title', 'Заголовок'], ['advertiser', 'Рекламодатель'], ['placement', 'Место', (v) => ({ home: 'Главная', places: 'Каталог', internet: 'Интернет' })[v] || v], ['date_to', 'До'], ['clicks', 'Переходы'], ['active', 'Включён', (v) => (v ? 'Да' : 'Нет')]], def: { active: 1, placement: 'home' }, fields: [['title', 'Заголовок', 'text!'], ['text', 'Текст', 'area'], ['image', 'Картинка', 'photo'], ['url', 'Ссылка', 'text'], ['button', 'Надпись на кнопке', 'text'], ['advertiser', 'Рекламодатель', 'text'], ['placement', 'Где показывать', 'select', () => [['home', 'Главная'], ['places', 'Каталог'], ['internet', 'Интернет для дома']]], ['date_from', 'Показывать с', 'date'], ['date_to', 'Показывать до', 'date'], ['active', 'Включён', 'flag']] },
  tariffs: { title: 'Тарифы интернета', add: 'Добавить тариф', cols: [['name', 'Тариф'], ['kind', 'Вид', (v) => (v === 'bundle' ? 'Пакет' : 'Интернет')], ['speed', 'Скорость'], ['price', '₸ в месяц'], ['active', 'На сайте', (v) => (v ? 'Да' : 'Скрыт')]], def: { active: 1, kind: 'internet', sort: 200 }, fields: [['name', 'Название', 'text!'], ['kind', 'Вид', 'select', () => [['internet', 'Только интернет'], ['bundle', 'Пакет с ТВ или связью']]], ['speed', 'Скорость', 'text'], ['technology', 'Технология', 'text'], ['price', 'Абонентская плата, ₸', 'num'], ['price_first', 'Первый месяц, ₸', 'num'], ['features', 'Что входит (каждое с новой строки)', 'area'], ['note', 'Примечание', 'text'], ['url', 'Ссылка на условия', 'text'], ['sort', 'Порядок', 'num'], ['active', 'Показывать на сайте', 'flag']] },
};
const SET = {
  internet: ['Раздел «Интернет»', [['internet_title', 'Заголовок баннера', 'text'], ['internet_text', 'Текст баннера', 'area'], ['internet_terms', 'Условия подключения (каждое с новой строки)', 'area'], ['internet_equipment', 'Оборудование (каждое с новой строки)', 'area'], ['internet_checked', 'Дата сверки тарифов', 'date'], ['internet_source', 'Официальный источник тарифов', 'text'], ['internet_check_url', 'Страница проверки адреса', 'text'], ['internet_connect_url', 'Страница подключения', 'text']]],
  settings: ['Настройки', [['contact_phone', 'Телефон портала', 'text'], ['contact_email', 'Почта портала', 'text'], ['contact_instagram', 'Ссылка на Instagram', 'text'], ['contact_telegram', 'Ссылка на Telegram', 'text'], ['kk_enabled', 'Показывать переключатель на казахский язык (сначала вычитайте public/kk.js)', 'flag']]],
};
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function field([k, label, type, opt], v) {
  const req = type.endsWith('!') ? 'required' : ''; const ty = type.replace('!', '');
  const list = typeof opt === 'function' ? opt() : opt;
  if (ty === 'area') return `<label class="full">${label}<textarea name="${k}" rows="4">${esc(v)}</textarea></label>`;
  if (ty === 'select') return `<label>${label}<select name="${k}">${list.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v ?? '') ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
  if (ty === 'flag') return `<label class="flag"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}>${label}</label>`;
  if (ty === 'checks') return `<fieldset class="checks full"><legend>${label}</legend>${list.map(([a, b]) => `<label><input type="checkbox" name="${k}" value="${esc(a)}" ${(v || []).includes(a) ? 'checked' : ''}>${esc(b)}</label>`).join('')}</fieldset>`;
  if (ty === 'hours') return `<fieldset class="hours full"><legend>${label}. Пустой день: выходной. Все дни пустые: «Уточняйте у заведения». Круглосуточно: 00:00 и 24:00.</legend>${WD.map((d, i) => `<div><span>${d}</span><input name="h${i}a" aria-label="${d}, открытие" placeholder="10:00" pattern="([01]\\d|2[0-4]):[0-5]\\d" value="${esc(v?.[i]?.[0])}"><input name="h${i}b" aria-label="${d}, закрытие" placeholder="22:00" pattern="([01]\\d|2[0-4]):[0-5]\\d" value="${esc(v?.[i]?.[1])}"></div>`).join('')}<button type="button" class="mini" data-copyday>Как в понедельник, на всю неделю</button></fieldset>`;
  if (ty === 'photo') return `<div class="full"><label>${label}<input name="${k}" value="${esc(v)}" placeholder="Загрузите файл или вставьте ссылку"></label><div class="photo">${v ? `<img src="${esc(v)}" alt="">` : ''}<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="${k}" aria-label="Загрузить файл"></div></div>`;
  return `<label>${label}<input name="${k}" type="${{ num: 'number', date: 'date', time: 'time', color: 'color' }[ty] || 'text'}" ${ty === 'num' ? 'step="any"' : ''} value="${esc(v)}" ${req}></label>`;
}
function collect(fields, fd) {
  const o = {};
  for (const [k, , type] of fields) {
    if (type === 'flag') o[k] = fd.get(k) ? 1 : 0; else if (type === 'checks') o[k] = fd.getAll(k);
    else if (type === 'hours') {
      const h = WD.map((_, i) => [fd.get(`h${i}a`).trim(), fd.get(`h${i}b`).trim()]);
      if (h.some(([a, b]) => !a !== !b)) throw new Error('В графике укажите и открытие, и закрытие');
      o[k] = h.every(([a]) => !a) ? null : h.map((x) => (x[0] ? x : null));
    } else o[k] = fd.get(k);
  }
  return o;
}
async function upload(input) {
  const file = input.files[0]; if (!file) return;
  try {
    let blob = file;
    if (file.size > 400e3) { // уменьшаем большие снимки, чтобы сайт открывался быстро
      const bmp = await createImageBitmap(file); const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = bmp.width * k; c.height = bmp.height * k;
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); blob = await new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.84); });
    }
    const { url } = await api('upload', 'POST', blob); const f = input.form; f.elements[input.dataset.upload].value = url;
    for (const k of ['photo_credit', 'photo_source']) if (input.dataset.upload === 'photo' && f.elements[k]) f.elements[k].value = ''; // подпись относилась к старому снимку
    const box = input.parentElement; $('img', box)?.remove(); box.insertAdjacentHTML('afterbegin', `<img src="${esc(url)}" alt="">`); toast('Фото загружено. Не забудьте сохранить.');
  } catch (e) { toast(e.message || 'Фото не загрузилось'); }
}
function edit(row) {
  const s = T[section]; const v = row || s.def || {};
  dialog.innerHTML = `<button class="x" data-close aria-label="Закрыть">${icon('close')}</button><h2>${row ? esc(row.name || row.title || row.place_name) : s.add}</h2><form class="form">${s.fields.map((f) => field(f, v[f[0]])).join('')}<button class="btn big full">Сохранить</button></form>`;
  dialog.showModal();
  $('form', dialog).addEventListener('submit', (e) => submit(e, async (fd) => {
    const o = collect(s.fields, fd);
    if (row) await api(`${section}/${row.id}`, 'PUT', o); else await api(section, 'POST', o);
    dialog.close(); toast('Сохранено'); await open(section);
  }));
}

function table(filter = '') {
  const s = T[section]; const q = filter.toLowerCase();
  const list = rows.filter((r) => !q || s.cols.some(([k]) => String(r[k] ?? '').toLowerCase().includes(q)));
  $('#list').innerHTML = list.length ? `<table><thead><tr>${s.cols.map((c) => `<th>${c[1]}</th>`).join('')}${s.status ? '<th>Статус</th>' : ''}<th><span class="vh">Действия</span></th></tr></thead><tbody>${list.map((r) => `<tr>${s.cols.map(([k, , f]) => `<td>${esc(f ? f(r[k], r) : r[k])}</td>`).join('')}${s.status ? `<td><select data-status="${r.id}" aria-label="Статус">${s.status.map(([a, b]) => `<option value="${a}" ${a === r.status ? 'selected' : ''}>${b}</option>`).join('')}</select></td>` : ''}<td class="act">${s.fields ? `<button class="mini" data-edit="${r.id}">${s.status ? 'Ответить' : 'Изменить'}</button>` : ''}<button class="mini del" data-del="${r.id}">Удалить</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">Здесь пока пусто.</p>';
}
async function open(name) {
  section = name; sum = await api('summary');
  const nav = [['home', 'Обзор'], ['places', 'Заведения'], ['events', 'Мероприятия'], ['bookings', 'Заявки на бронь', sum.bookings], ['reviews', 'Отзывы', sum.reviews], ['messages', 'Сообщения', sum.messages], ['categories', 'Категории'], ['banners', 'Реклама'], ['tariffs', 'Тарифы интернета'], ['internet', 'Раздел «Интернет»'], ['settings', 'Настройки']];
  app.innerHTML = `<div class="side"><nav aria-label="Разделы панели"><a class="logo" href="/"><img src="/icon.svg" alt="" width="34" height="34"><span>Афиша <b>Караганды</b></span></a>${nav.map(([k, n, c]) => `<button data-open="${k}" ${k === name ? 'aria-current="page"' : ''}>${n}${c ? `<em>${c}</em>` : ''}</button>`).join('')}<a href="/" target="_blank">Открыть сайт</a><button data-logout>Выйти</button></nav><main class="work"></main></div>`;
  const w = $('.work');
  if (name === 'home') {
    const i = sum.integrations; const on = (x) => (x ? 'подключено' : 'не подключено');
    w.innerHTML = `<div class="top"><h1>Обзор</h1></div><div class="stats">${[['places', sum.places, 'заведений'], ['events', sum.events, 'будущих событий'], ['bookings', sum.bookings, 'новых заявок'], ['reviews', sum.reviews, 'отзывов на проверке'], ['messages', sum.messages, 'новых сообщений']].map(([k, n, l]) => `<button data-open="${k}"><b>${n}</b>${l}</button>`).join('')}</div><h2>Интеграции</h2><ul class="integ"><li>Погода Open-Meteo: подключено, ключ не нужен</li><li>Карта OpenStreetMap: подключено, ключ не нужен</li><li>Уведомления в Telegram: ${on(i.telegram)}</li><li>Проверка адреса Казахтелекома: ${on(i.telecom)}</li><li>Заведения с прямым приёмом заявок: ${i.webhooks}</li></ul><p class="hint">Как подключить, написано в файле README.md.</p>`;
    return;
  }
  if (SET[name]) {
    const [title, fields] = SET[name]; const v = await api('settings');
    w.innerHTML = `<div class="top"><h1>${title}</h1></div><form class="form setform" id="set">${fields.map((f) => field(f, v[f[0]])).join('')}<button class="btn big">Сохранить</button></form>${name === 'settings' ? '<form class="form setform" id="pw"><h2>Сменить пароль</h2><label>Текущий пароль<input type="password" name="current" required autocomplete="current-password"></label><label>Новый пароль, не короче 10 символов<input type="password" name="password" required minlength="10" autocomplete="new-password"></label><button class="btn">Сменить пароль</button></form>' : ''}`;
    $('#set').addEventListener('submit', (e) => submit(e, async (fd) => { const o = collect(fields, fd); if ('kk_enabled' in o) o.kk_enabled = o.kk_enabled ? '1' : ''; await api('settings', 'PUT', o); toast('Сохранено'); }));
    $('#pw')?.addEventListener('submit', (e) => submit(e, async (fd, f) => { await api('password', 'POST', Object.fromEntries(fd)); f.reset(); toast('Пароль изменён'); }));
    return;
  }
  const s = T[name]; w.innerHTML = `<div class="top"><h1>${s.title}</h1><input type="search" id="find" placeholder="Найти" aria-label="Найти в таблице">${s.add ? `<button class="btn" data-add>${s.add}</button>` : ''}</div><div class="tbl" id="list"></div>`;
  const [r, c, p] = await Promise.all([api(name), api('categories'), name === 'events' ? api('places') : null]); rows = r; cats = c; if (p) places = p;
  table(); $('#find').addEventListener('input', (e) => table(e.target.value));
}

function auth(setup) {
  if (dialog.open) dialog.close();
  app.innerHTML = `<div class="auth"><p class="logo"><img src="/icon.svg" alt="" width="38" height="38"><span>Афиша <b>Караганды</b></span></p><form class="form"><h1>${setup ? 'Первая настройка' : 'Вход'}</h1>${setup ? '<p>Код лежит в файле <b>data/setup-code.txt</b> в папке сайта. После настройки он перестанет действовать.</p><label>Код установки<input name="code" required autocomplete="off"></label>' : ''}<label>Логин<input name="login" required maxlength="40" autocomplete="username"></label><label>Пароль${setup ? ', не короче 10 символов' : ''}<input type="password" name="password" required ${setup ? 'minlength="10" autocomplete="new-password"' : 'autocomplete="current-password"'}></label><button class="btn big">${setup ? 'Создать администратора' : 'Войти'}</button></form></div>`;
  $('form', app).addEventListener('submit', (e) => submit(e, async (fd) => { await api(setup ? 'setup' : 'login', 'POST', Object.fromEntries(fd)); await open('home'); }));
}

document.addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  try {
    if (d.open) await open(d.open);
    else if ('logout' in d) { await api('logout', 'POST'); auth(false); } else if ('close' in d) dialog.close(); else if ('add' in d) edit(null);
    else if (d.edit) edit(rows.find((r) => r.id === Number(d.edit)));
    else if (d.del) { const r = rows.find((x) => x.id === Number(d.del)); if (confirm(`Удалить «${r.name || r.title || r.place_name}»? Вернуть запись не получится.`)) { await api(`${section}/${r.id}`, 'DELETE'); toast('Удалено'); await open(section); } } else if ('copyday' in d) { const f = e.target.form.elements; for (let i = 1; i < 7; i++) { f[`h${i}a`].value = f.h0a.value; f[`h${i}b`].value = f.h0b.value; } }
  } catch (x) { toast(x.message); }
});
document.addEventListener('change', async (e) => {
  if (e.target.dataset.upload) return upload(e.target);
  if (e.target.dataset.status) { try { await api(`${section}/${e.target.dataset.status}`, 'PUT', { status: e.target.value }); toast('Статус изменён'); await open(section); } catch (x) { toast(x.message); } }
});
(async () => { try { const s = await api('state'); if (s.user) await open('home'); else auth(s.setup); } catch (e) { app.innerHTML = `<p class="auth">${esc(e.message)}</p>`; } })();
