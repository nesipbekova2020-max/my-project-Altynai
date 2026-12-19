import { icon } from './icons.js';
import kk from './kk.js';
import * as L10 from './logic.js';
import { mountAizere, FACE, START } from './aizere.js';

const { WEATHER, AGE, GROUP, BUDGET, TIME, KEYS, match, openState, isFree, cityNow, weatherKind, weatherText, ADVICE, searchItems, skyKind, skyHtml, WEATHER_URL, weatherOut } = L10;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ASK = 'Уточняйте у заведения';
const main = $('#main'); const dialog = $('#dialog');
// Версия для GitHub Pages: сайт лежит в подпапке (BASE) и работает без сервера (STATIC). Её собирает tools/build-pages.mjs.
const { base: BASE = '', static: STATIC } = document.documentElement.dataset;
const at = (u) => (BASE && /^\/(?!\/)/.test(u) ? BASE + u : u);
const here = () => location.pathname.slice(BASE.length) || '/';

// ───────── Хранилище посетителя ─────────
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`afisha.${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`afisha.${k}`, JSON.stringify(v)); } catch { toast('Браузер не разрешает сохранять данные'); } },
};
let fav = new Set(store.get('fav', [])); let want = new Set(store.get('want', [])); let tokens = store.get('bookings', []);
let data = null; let weather = null; let lang = 'ru'; let filters = {}; let stopMap = null;
const t = (s) => (lang === 'kk' && kk[s]) || s;

// ───────── Мелочи ─────────
let toastTimer;
function toast(m) { const el = $('#toast'); el.textContent = m; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 3200); }
async function noServer(url) {
  if (url === '/api/assistant') return { mode: 'simple' };
  if (url === '/api/internet/check') return { status: 'not_connected', url: data.settings.internet_check_url || 'https://telecom.kz/' };
  if (url === '/api/want' || url === '/api/banner-click') return { ok: true };
  const w = url === '/api/weather'; if (!w && url !== '/api/bootstrap') throw new Error('На этой версии сайта это не работает.');
  const r = await fetch(w ? WEATHER_URL : at('/data.json'), w ? { referrerPolicy: 'no-referrer' } : {}); if (!r.ok) throw new Error('Не получилось загрузить данные. Попробуйте позже.');
  const j = await r.json(); if (w) return weatherOut(j);
  const d = cityNow().date; return { ...j, events: j.events.filter((e) => e.date >= d) };
}
async function call(url, body) {
  if (STATIC) return noServer(url);
  let r;
  try { r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error('Нет связи с сайтом. Проверьте интернет и попробуйте ещё раз.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Не получилось. Попробуйте позже.');
  return j;
}
// В бесплатный парк и торговый центр столик не бронируют.
const bookable = (p) => !STATIC && !isFree(p) && p.category !== 'mall';
const money = (n) => `${Number(n).toLocaleString('ru-RU')} ₸`;
const plural = (n, a, b, c) => { const x = n % 100; const y = n % 10; return `${n} ${x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c}`; };
const places = (n) => plural(n, 'место', 'места', 'мест');
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const dm = (d) => `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const wd = (d) => WD[(new Date(`${d}T00:00Z`).getUTCDay() + 6) % 7];
const cat = (s) => data.categories.find((c) => c.slug === s) || { slug: s, name: 'Другое', name_kk: '', icon: 'star', color: '#6a35ff' };
const catName = (c) => (lang === 'kk' && c.name_kk) || c.name;
const tel = (p) => `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}">${esc(p)}</a>`;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'сайт'; } };
const mapLink = (p) => (p.lat ? at(`/map?place=${p.slug}`) : `https://2gis.kz/karaganda/search/${encodeURIComponent(`${p.name} ${p.address}`.trim())}`);
const ext = 'target="_blank" rel="noopener"';

function status(p) {
  const s = openState(p.hours);
  if (!s) return '';
  if (s.open) return `<span class="st on">${s.round ? 'Круглосуточно' : `Открыто до ${s.until === '24:00' ? '00:00' : s.until}`}</span>`;
  return `<span class="st off">Закрыто${s.next ? `, откроется ${s.inDays === 0 ? '' : s.inDays === 1 ? 'завтра ' : `в ${WD[s.day]} `}в ${s.next}` : ''}</span>`;
}
function hoursText(p) {
  if (!p.hours) return p.hours_note || '';
  const f = (h) => (h ? (h[0] === '00:00' && h[1] === '24:00' ? 'круглосуточно' : `${h[0]}–${h[1] === '24:00' ? '00:00' : h[1]}`) : 'выходной');
  const out = [];
  for (let i = 0; i < 7;) { let j = i; while (j < 6 && f(p.hours[j + 1]) === f(p.hours[i])) j++; out.push(`${i === 0 && j === 6 ? 'ежедневно' : i === j ? WD[i] : `${WD[i]}–${WD[j]}`} ${f(p.hours[i])}`); i = j + 1; }
  return out.join(', ') + (p.hours_note ? `. ${p.hours_note}` : '');
}

// ───────── Карточки ─────────
function cover(p, big = false) {
  const c = cat(p.category);
  return p.photo
    ? `<img src="${esc(at(p.photo))}" alt="${esc(p.name)}" ${big ? '' : 'loading="lazy"'} decoding="async">`
    : `<span class="nophoto" style="--c:${esc(c.color)}">${icon(c.icon)}<small>Фото пока нет</small></span>`;
}
const heart = (p) => `<button class="heart ${fav.has(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-pressed="${fav.has(p.id)}" aria-label="${fav.has(p.id) ? 'Убрать из избранного' : 'Добавить в избранное'}: ${esc(p.name)}">${icon('heart')}</button>`;
const wantBtn = (p) => `<button class="btn soft ${want.has(p.id) ? 'on' : ''}" data-want="${p.id}" aria-pressed="${want.has(p.id)}">${want.has(p.id) ? `${icon('check')}Пойду` : t('Хочу пойти')}</button>`;
const rating = (p) => (p.reviews ? `<span class="rate">${icon('star')}${p.rating} <small>(${p.reviews})</small></span>` : '');

function card(p) {
  const c = cat(p.category);
  const rows = []; const unknown = [];
  const add = (ic, label, v) => { if (v) rows.push(`<li>${icon(ic)}<span><span class="vh">${label}: </span>${v}</span></li>`); else unknown.push(label.toLowerCase()); };
  add('pin', 'Адрес', esc(p.address));
  add('clock', 'График', esc(hoursText(p)));
  add('money', 'Стоимость', esc(p.price_text));
  add('card', 'Оплата', esc(p.payment));
  add('family', 'Возраст', esc([p.kids === 1 ? 'Можно с детьми' : p.kids === 0 ? 'Не для детей' : '', p.age_limit].filter(Boolean).join(', ')));
  add('phone', 'Телефон', p.phone && tel(p.phone));
  const site = p.instagram || p.website;
  if (site) rows.push(`<li>${icon(p.instagram ? 'insta' : 'link')}<span><a href="${esc(site)}" ${ext}>${p.instagram ? 'Instagram' : esc(host(site))}</a></span></li>`); else unknown.push('сайт');
  return `<article class="card">
    <div class="cover"><a href="/my-project-Altynai/place/${p.slug}" tabindex="-1" aria-hidden="true">${cover(p)}</a>${heart(p)}</div>
    <div class="cbody">
      <p class="kind" style="--c:${esc(c.color)}">${esc(catName(c))}${rating(p)}</p>
      <h3><a href="/my-project-Altynai/place/${p.slug}">${esc(p.name)}</a></h3>
      ${status(p)}
      <ul class="facts">${rows.join('')}</ul>
      ${unknown.length ? `<p class="ask">${t(ASK)}: ${unknown.join(', ')}</p>` : ''}
      <a class="maplink" href="${esc(mapLink(p))}" ${p.lat ? '' : ext}>${icon('map')}${t('Показать на карте')}</a>
      <div class="acts">${wantBtn(p)}${!bookable(p) ? '' : `<button class="btn" data-book="${p.id}">${t('Забронировать')}</button>`}</div>
    </div></article>`;
}
const grid = (a) => `<div class="grid">${a.map(card).join('')}</div>`;
const rail = (a) => `<div class="rail" tabindex="0" role="group" aria-label="Список мест, прокручивается вбок">${a.map(card).join('')}</div>`;
function eventCard(e) {
  const pl = data.places.find((p) => p.id === e.place_id);
  return `<article class="event">
    <div class="edate"><b>${Number(e.date.slice(8))}</b><span>${MON[Number(e.date.slice(5, 7)) - 1]}</span><small>${wd(e.date)}${e.time ? `, ${esc(e.time)}` : ''}</small></div>
    <div class="ebody"><p class="kind" style="--c:#7a1fd1">${esc(e.kind || 'Событие')}${e.age_limit ? `<span class="age">${esc(e.age_limit)}</span>` : ''}</p>
    <h3>${esc(e.title)}</h3><p>${esc(e.description)}</p>
    <p class="eplace">${icon('pin')}<span>${pl ? `<a href="/my-project-Altynai/place/${pl.slug}">${esc(e.venue)}</a>` : esc(e.venue)}${e.address ? `, ${esc(e.address)}` : ''}</span></p>
    <div class="efoot"><strong>${esc(e.price_text || ASK)}</strong>${e.url ? `<a class="btn" href="${esc(e.url)}" ${ext}>Билеты и подробности</a>` : ''}</div>
    ${e.source ? `<small class="src">Источник: ${esc(e.source)}</small>` : ''}</div></article>`;
}
function banner(where) {
  const b = data.banners.filter((x) => x.placement === where);
  return b.length ? `<section class="wrap">${b.map((x) => `<a class="ad" href="${esc(at(x.url || '/contacts'))}" data-ad="${x.id}" ${/^https?:/.test(x.url) ? 'target="_blank" rel="noopener sponsored"' : ''}>${x.image ? `<img src="${esc(at(x.image))}" alt="" loading="lazy">` : ''}<span><small>Реклама${x.advertiser ? `. ${esc(x.advertiser)}` : ''}</small><b>${esc(x.title)}</b>${x.text ? `<span>${esc(x.text)}</span>` : ''}${x.button ? `<i class="btn">${esc(x.button)}</i>` : ''}</span></a>`).join('')}</section>` : '';
}

// ───────── Каркас ─────────
const NAV = [['/', 'Главная'], ['/places', 'Куда сходить'], ['/events', 'Мероприятия'], ['/kids', 'Для детей'], ['/favorites', 'Избранное'], ['/internet', 'Интернет для дома'], ['/contacts', 'Контакты']].filter(([h]) => !STATIC || h !== '/contacts');
function chrome(path) {
  const cur = (h) => (h === path ? 'aria-current="page"' : '');
  $('#header').innerHTML = `<div class="wrap bar"><a class="logo" href="/my-project-Altynai/"><img src="/my-project-Altynai/icon.svg" alt="" width="38" height="38"><span>Афиша <b>Караганды</b></span></a>
    <nav id="nav" aria-label="Основное меню">${NAV.map(([h, n]) => `<a href="${at(h)}" ${cur(h)}>${t(n)}${h === '/favorites' && fav.size ? `<em>${fav.size}</em>` : ''}</a>`).join('')}</nav>
    <button class="sbtn" data-search aria-label="Поиск по сайту">${icon('search')}</button>${data?.settings.kk_enabled ? `<button class="lang" data-lang>${lang === 'ru' ? 'ҚАЗ' : 'РУС'}</button>` : ''}
    <button class="burger" aria-label="${t('Меню')}" aria-expanded="false" aria-controls="nav">${icon('menu')}</button></div>`;
  $('#tabs').innerHTML = [['/', 'home', 'Главная'], ['/places', 'search', 'Найти'], ['/map', 'map', 'Карта'], ['/favorites', 'heart', 'Избранное'], ['/internet', 'wifi', 'Интернет']].map(([h, i, n]) => `<a href="${at(h)}" ${cur(h)}>${icon(i)}<span>${t(n)}</span></a>`).join('');
  $('#footer').innerHTML = `<div class="wrap foot"><div><p class="logo"><img src="/my-project-Altynai/icon.svg" alt="" width="38" height="38"><span>Афиша <b>Караганды</b></span></p><p>Не знаешь, куда сходить? Афиша Караганды подскажет!</p></div>
    <nav aria-label="Разделы">${NAV.map(([h, n]) => `<a href="${at(h)}">${t(n)}</a>`).join('')}<a href="/my-project-Altynai/map">${t('Карта')}</a></nav>
    <nav aria-label="О портале">${STATIC ? '' : '<a href="/my-project-Altynai/contacts?topic=place">Добавить заведение</a><a href="/my-project-Altynai/contacts?topic=ad">Реклама и партнёрство</a>'}<a href="/my-project-Altynai/credits">Источники и фото</a><a href="/my-project-Altynai/privacy">Персональные данные</a></nav></div>`;
}

// ───────── Фильтры ─────────
const PICK = [['weather', 'Погода', WEATHER], ['age', 'Возраст', AGE], ['group', 'Компания', GROUP], ['budget', 'Бюджет', BUDGET], ['time', 'Время', TIME]];
const options = (list, v, empty) => `<option value="">${empty}</option>${list.map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t(n)}</option>`).join('')}`;
const cats = (active) => `<div class="cats" role="group" aria-label="Категории">${[{ slug: '', name: 'Все', name_kk: 'Барлығы', icon: 'all', color: '#2a1070' }, ...data.categories].map((c) => `<button data-cat="${c.slug}" style="--c:${esc(c.color)}" aria-pressed="${(active || '') === c.slug}"><span>${icon(c.icon)}</span>${esc(catName(c))}</button>`).join('')}</div>`;
const query = (f) => { const u = new URLSearchParams(); KEYS.forEach((k) => f[k] && u.set(k, f[k])); const s = u.toString(); return s ? `?${s}` : ''; };
function select(f) {
  const now = cityNow(); const yes = []; const maybe = [];
  for (const p of data.places) { const r = match(p, f, now, cat(p.category).name); if (r === 'yes') yes.push(p); else if (r === 'maybe') maybe.push(p); }
  return { yes, maybe };
}

// ───────── Главная ─────────
function weatherCard() {
  if (weather === null) return '<p class="wload">Узнаём погоду…</p>';
  if (weather === false) return '<p class="wload">Погода сейчас недоступна. Подбор работает и без неё.</p>';
  const k = weatherKind(weather); const sk = skyKind(weather); const ic = { clear: weather.day ? 'sun' : 'moon', partly: weather.day ? 'sun' : 'moon', cloudy: 'cloud', fog: 'cloud', snow: 'snow' }[sk] || 'rain';
  return `<div class="wnow">${icon(ic)}<b>${weather.temp > 0 ? '+' : ''}${weather.temp}°</b><span>${weatherText(weather.code)}<small>ощущается как ${weather.feels > 0 ? '+' : ''}${weather.feels}°, ветер ${weather.wind} м/с</small></span></div>
    <p class="wadv">${ADVICE[k][0]}</p><div class="wcats">${ADVICE[k][1].map((s) => cat(s)).map((c) => `<a href="/my-project-Altynai/places?cat=${c.slug}&weather=${k}">${icon(c.icon)}${esc(catName(c))}</a>`).join('')}</div>`;
}
function block(title, list, href, how = rail) {
  return list.length ? `<section class="wrap block"><div class="bhead"><h2>${t(title)}</h2>${href ? `<a class="more" href="${at(href)}">Смотреть все${icon('arrow')}</a>` : ''}</div>${how(list)}</section>` : '';
}
const mixed = (list, n) => { // чередуем категории, чтобы блок не состоял из одних кафе
  const by = new Map(); [...list].sort((a, b) => !!b.photo - !!a.photo).forEach((p) => by.set(p.category, [...(by.get(p.category) || []), p]));
  const out = []; while (out.length < Math.min(n, list.length)) for (const a of by.values()) if (a.length && out.length < n) out.push(a.shift());
  return out;
};
function todayList() {
  const k = weather ? weatherKind(weather) : 'any'; const s = select({ weather: k, time: 'now' });
  return mixed([...s.yes, ...s.maybe.filter((p) => p.featured)], 8);
}
function home() {
  const by = (f) => data.places.filter(f);
  const d = cityNow().date; const week = new Date(Date.parse(d) + 7 * 864e5).toISOString().slice(0, 10);
  const soon = data.events.filter((e) => e.date <= week); const later = data.events.filter((e) => e.date > week).slice(0, 3);
  main.innerHTML = `<section class="hero"><div class="hbg"></div><div id="sky">${skyHtml(weather)}</div><div class="wrap heroin">
      <div class="htext"><h1>${t('Караганда — город возможностей!')}</h1><p>${t('Не знаешь, куда сходить? Подберём интересное место за одну минуту!')}</p>${searchForm()}</div>
      <form class="pass" id="quick"><div class="pform">${PICK.map(([k, n, l]) => `<label><span>${t(n)}</span><select name="${k}">${options(l, k === 'weather' && weather ? weatherKind(weather) : '', 'Не важно')}</select></label>`).join('')}
        <button class="btn big">${t('Найти, куда сходить')}${icon('arrow')}</button><p class="pcount" id="pcount" aria-live="polite"></p></div>
        <aside class="pstub"><h2>Сейчас в Караганде</h2><div id="weather">${weatherCard()}</div></aside></form>
    </div></section>
    <section class="wrap block first"><h2 class="vh">Категории развлечений</h2>${cats('')}</section>
    <section class="wrap block azcta"><div>${FACE}<div><h2>Айзере подскажет, куда сходить</h2><p>Выбери настроение или напиши своими словами.</p></div></div><div class="azchips">${START.map((x) => `<button data-az="${x}">${x}</button>`).join('')}<button class="own" data-az="">Написать своё</button></div></section>
    <div id="today">${block('Куда сходить сегодня?', todayList(), '/places?time=now')}</div>
    ${banner('home')}
    <section class="wrap block"><div class="bhead"><h2>${t('События этой недели')}</h2><a class="more" href="/my-project-Altynai/events">Все мероприятия${icon('arrow')}</a></div>
      ${soon.length ? `<div class="events">${soon.map(eventCard).join('')}</div>` : '<p class="empty">На ближайшие 7 дней событий пока нет.</p>'}
      ${later.length ? `<h3 class="sub">Позже</h3><div class="events">${later.map(eventCard).join('')}</div>` : ''}</section>
    ${block('Популярные места Караганды', mixed(by((p) => p.featured || p.wants > 2).sort((a, b) => b.wants - a.wants), 10), '/places')}
    <section class="netcta"><div class="wrap"><div><h2>Какой интернет можно подключить в Караганде?</h2><p>Тарифы Казахтелекома, оборудование и проверка вашего адреса.</p></div><a class="btn big" href="/my-project-Altynai/internet">Выбрать интернет${icon('arrow')}</a></div></section>
    ${block('Куда сходить с детьми?', mixed(by((p) => p.kids === 1 && p.category !== 'mall'), 10), '/kids')}
    ${block('Идеи для свидания', mixed(by((p) => p.tags.includes('date')), 10), '/places?tag=date')}
    ${block('Бесплатные развлечения', by(isFree), '/places?budget=free')}
    ${block('Куда сходить большой компанией?', mixed(by((p) => p.groups_fit.includes('big') && p.tags.includes('group')), 10), '/places?group=big')}`;
  const form = $('#quick');
  const count = () => { const s = select(Object.fromEntries(new FormData(form))); const n = s.yes.length + s.maybe.length; $('#pcount').textContent = n ? `Подходит: ${places(n)}` : 'Таких мест пока нет, смягчите условия'; };
  form.addEventListener('change', count); count();
  form.addEventListener('submit', (e) => { e.preventDefault(); go(`/places${query(Object.fromEntries(new FormData(form)))}`); });
}

// ───────── Куда сходить ─────────
const TAGS = { date: 'Идеи для свидания', free: 'Бесплатные развлечения', group: 'Для компании', kids: 'Можно с детьми' };
function placesPage(kids = false) {
  const u = new URLSearchParams(location.search); filters = {}; KEYS.forEach((k) => { if (u.get(k)) filters[k] = u.get(k); });
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>${kids ? t('Куда сходить с детьми?') : t('Куда сходить')}</h1>
      <label class="search">${icon('search')}<span class="vh">Поиск по названию и адресу</span><input id="q" type="search" placeholder="Название или адрес" value="${esc(filters.q)}" autocomplete="off"></label></div></section>
    <div class="wrap">${cats(filters.cat)}
      <form class="filters" id="filters" aria-label="Умный подбор">${PICK.filter(([k]) => !kids || k !== 'age').map(([k, n, l]) => `<label><span>${t(n)}</span><select name="${k}">${options(l, filters[k], 'Не важно')}</select></label>`).join('')}
      ${kids ? `<fieldset><legend>Возраст ребёнка</legend>${AGE.slice(0, 4).map(([k, n]) => `<label class="chip"><input type="radio" name="age" value="${k}" ${filters.age === k ? 'checked' : ''}>${n.replace('Дети ', '').replace('Подростки ', '')}</label>`).join('')}</fieldset>` : ''}
      <button type="button" class="reset" id="reset">${t('Сбросить')}</button></form>${kids ? '' : banner('places')}<div id="results" aria-live="polite"></div></div>`;
  const draw = () => {
    const f = kids ? { ...filters, tag: 'kids' } : filters; const { yes, maybe } = select(f);
    const why = [f.budget && 'стоимость', f.time && 'график'].filter(Boolean).join(' или ');
    $('#results').innerHTML = `<p class="count">${yes.length || !maybe.length ? `<b>${yes.length ? `Подходит: ${places(yes.length)}` : 'Ничего не нашлось'}</b>` : ''}${!kids && TAGS[f.tag] ? `<button class="tagx" data-untag>${TAGS[f.tag]}${icon('close')}</button>` : ''}</p>
      ${yes.length ? grid(yes) : maybe.length ? '' : `<div class="empty"><p>По этим условиям мест в каталоге нет. Уберите один из фильтров или сбросьте все.</p><button class="btn" data-reset>${t('Сбросить')}</button></div>`}
      ${maybe.length ? `<div class="maybe"><h2>Может подойти: ${places(maybe.length)}</h2><p>По остальным условиям совпадает, но заведение не указало ${why}. Уточните по телефону.</p></div>${grid(maybe)}` : ''}`;
    $$('[data-cat]', main).forEach((b) => b.setAttribute('aria-pressed', String((filters.cat || '') === b.dataset.cat)));
  };
  const update = () => { history.replaceState(null, '', location.pathname + query(filters)); draw(); };
  const set = (k, v) => { if (v) filters[k] = v; else delete filters[k]; update(); };
  $('#q').addEventListener('input', (e) => set('q', e.target.value.trim()));
  $('#filters').addEventListener('change', (e) => set(e.target.name, e.target.value));
  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  const reset = () => { filters = {}; $('#filters').reset(); $$('#filters select').forEach((s) => { s.value = ''; }); $$('#filters input').forEach((s) => { s.checked = false; }); $('#q').value = ''; update(); };
  $('#reset').addEventListener('click', reset);
  main.onclick = (e) => { const c = e.target.closest('[data-cat]'); if (c) set('cat', c.dataset.cat); if (e.target.closest('[data-untag]')) set('tag', ''); if (e.target.closest('[data-reset]')) reset(); };
  draw();
}

function eventsPage() {
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>${t('Мероприятия')}</h1><p>Концерты, спектакли и события города. Прошедшие исчезают сами.</p></div></section>
    <div class="wrap block">${data.events.length ? `<div class="events">${data.events.map(eventCard).join('')}</div>` : '<p class="empty">Сейчас в афише нет событий. Загляните позже.</p>'}
    ${STATIC ? '' : '<p class="note">Проводите мероприятие в Караганде? <a href="/my-project-Altynai/contacts?topic=event">Расскажите нам</a>, добавим в афишу.</p>'}</div>
    ${block('Площадки города', data.places.filter((p) => ['theatre', 'circus', 'concerts'].includes(p.category)), '')}`;
}

// ───────── Страница заведения ─────────
async function placePage(slug) {
  const p = data.places.find((x) => x.slug === slug);
  if (!p) return notFound();
  const c = cat(p.category); const unk = `<span class="unk">${t(ASK)}</span>`; const site = [p.website && `<a href="${esc(p.website)}" ${ext}>${esc(host(p.website))}</a>`, p.instagram && `<a href="${esc(p.instagram)}" ${ext}>Instagram</a>`].filter(Boolean).join(', ');
  const row = (ic, n, v) => `<div>${icon(ic)}<dt>${n}</dt><dd>${v || unk}</dd></div>`;
  const near = data.places.filter((x) => x.id !== p.id && x.category === p.category).slice(0, 8);
  main.innerHTML = `<div class="wrap place"><nav class="crumbs" aria-label="Путь"><a href="/my-project-Altynai/places">${t('Куда сходить')}</a> / <a href="/my-project-Altynai/places?cat=${c.slug}">${esc(catName(c))}</a></nav>
    <div class="pgrid"><figure class="pphoto">${cover(p, true)}${p.photo_credit ? `<figcaption>Фото: ${p.photo_source ? `<a href="${esc(p.photo_source)}" ${ext}>${esc(p.photo_credit)}</a>` : esc(p.photo_credit)}</figcaption>` : ''}</figure>
    <div><p class="kind" style="--c:${esc(c.color)}">${esc(catName(c))}${rating(p)}</p><h1>${esc(p.name)}</h1>${status(p)}${p.description ? `<p class="pdesc">${esc(p.description)}</p>` : ''}
      <div class="pacts">${!bookable(p) ? '' : `<button class="btn big" data-book="${p.id}">${t('Забронировать')}</button>`}${wantBtn(p)}${heart(p)}</div>
      <dl class="info">${row('pin', 'Адрес', esc(p.address))}${row('clock', 'График работы', esc(hoursText(p)))}${row('money', 'Стоимость', esc(p.price_text))}${row('card', 'Способы оплаты', esc(p.payment))}${row('ticket', 'Возрастные ограничения', esc(p.age_limit))}${row('family', 'Подходит для детей', p.kids === 1 ? 'Да' : p.kids === 0 ? 'Нет' : '')}${row('phone', 'Телефон', p.phone && tel(p.phone))}${row('link', 'Сайт и Instagram', site)}</dl>
      <div class="plinks"><a class="btn soft" href="${esc(mapLink(p))}" ${p.lat ? '' : ext}>${icon('map')}${t('Показать на карте')}</a>${p.lat ? `<a class="btn soft" href="https://2gis.kz/karaganda/directions/points/%7C${p.lng}%2C${p.lat}" ${ext}>${icon('route')}Маршрут в 2ГИС</a>` : ''}</div>
      ${p.source ? `<p class="src">Источник: ${p.source_url ? `<a href="${esc(p.source_url)}" ${ext}>${esc(p.source)}</a>` : esc(p.source)}${p.source_date ? `, сведения от ${dm(p.source_date)} ${p.source_date.slice(0, 4)}` : ''}. Позвоните перед визитом: данные могли измениться.${STATIC ? '' : ` <a href="/my-project-Altynai/contacts?topic=fix&place=${p.slug}">Сообщить об ошибке</a>`}</p>` : ''}
    </div></div>
    ${STATIC ? '' : `<section class="reviews"><h2>Отзывы</h2><div id="revs"><p class="empty">Загружаем отзывы…</p></div>
      <form class="form" id="revform"><h3>Оставить отзыв</h3><fieldset class="stars"><legend>Ваша оценка</legend>${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="s${n}" value="${n}" required><label for="s${n}" title="${n}">${icon('star')}<span class="vh">${n} из 5</span></label>`).join('')}</fieldset>
      <label>Имя<input name="name" required maxlength="60" autocomplete="given-name"></label><label>Отзыв<textarea name="text" required maxlength="1500" rows="4"></textarea></label><button class="btn">Отправить отзыв</button><p class="hint">Отзыв появится после проверки модератором.</p></form></section>`}</div>
    ${block('Похожие места', near, `/places?cat=${c.slug}`)}`;
  if (STATIC) return;
  $('#revform').addEventListener('submit', (e) => submit(e, async (v) => { await call('/api/reviews', { ...v, rating: Number(v.rating), place_id: p.id }); e.target.innerHTML = '<p class="ok">Спасибо! Отзыв отправлен на проверку.</p>'; }));
  try {
    const r = await call(`/api/reviews?place=${p.id}`);
    if ($('#revs')) $('#revs').innerHTML = r.length ? r.map((x) => `<article class="rev"><p><b>${esc(x.name)}</b><span class="rate">${icon('star')}${x.rating}</span><small>${dm(x.created_at.slice(0, 10))} ${x.created_at.slice(0, 4)}</small></p><p>${esc(x.text)}</p></article>`).join('') : '<p class="empty">Отзывов пока нет. Были здесь? Расскажите первым.</p>';
  } catch (e) { if ($('#revs')) $('#revs').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

// ───────── Формы ─────────
async function submit(e, fn) {
  e.preventDefault();
  const f = e.target; const b = $('button:not([type=button])', f); $('.err', f)?.remove(); b.disabled = true;
  try { await fn(Object.fromEntries(new FormData(f))); } catch (x) { b.insertAdjacentHTML('beforebegin', `<p class="err" role="alert">${esc(x.message)}</p>`); } finally { b.disabled = false; }
}
const ST = {
  new: ['Запрос принят порталом', 'Это ещё не бронь. Дождитесь подтверждения или позвоните в заведение.'], sent: ['Запрос передан заведению', 'Это ещё не бронь. Ждём ответа заведения.'],
  confirmed: ['Бронь подтверждена', 'Заведение вас ждёт.'], declined: ['Заведение не смогло принять', 'Попробуйте другое время или место.'], cancelled: ['Заявка отменена', ''],
};
function booking(id) {
  const p = data.places.find((x) => x.id === id); if (!p) return;
  const d = cityNow().date; const max = new Date(Date.parse(d) + 180 * 864e5).toISOString().slice(0, 10);
  dialog.innerHTML = `<button class="x" data-close aria-label="Закрыть">${icon('close')}</button><form class="form" id="bform"><h2>${esc(p.name)}</h2>
    <p class="warn">${p.can_send ? 'Запрос уйдёт напрямую в заведение.' : `Прямой связи с этим заведением пока нет: запрос получит администратор портала.${p.phone ? ` Быстрее позвонить: ${tel(p.phone)}.` : ''}`} Это запрос на бронирование, а не подтверждённая бронь.</p>
    <div class="two"><label>Дата<input type="date" name="date" required min="${d}" max="${max}" value="${d}"></label><label>Время<input type="time" name="time" required></label></div>
    <label>Количество человек<input type="number" name="people" required min="1" max="200" value="2" inputmode="numeric"></label>
    <div class="two who"><label>Имя<input name="name" required maxlength="60" autocomplete="name"></label><label>Телефон<input name="phone" type="tel" required maxlength="25" placeholder="+7 700 000 00 00" autocomplete="tel"></label></div>
    <label>Комментарий (необязательно)<textarea name="comment" rows="2" maxlength="500"></textarea></label>
    <label class="agree"><input type="checkbox" required><span>Согласен на обработку имени и телефона для этой заявки. <a href="/my-project-Altynai/privacy">Подробнее</a></span></label>
    <button class="btn big">Отправить запрос</button></form>`;
  dialog.showModal();
  $('#bform').addEventListener('submit', (e) => submit(e, async (v) => {
    const b = await call('/api/bookings', { ...v, people: Number(v.people), place_id: p.id });
    tokens = [b.token, ...tokens].slice(0, 50); store.set('bookings', tokens);
    dialog.innerHTML = `<button class="x" data-close aria-label="Закрыть">${icon('close')}</button><div class="done"><span>${icon('check')}</span><h2>${ST[b.status][0]}</h2><p>${esc(b.place)}, ${dm(b.date)} в ${b.time}, ${plural(b.people, 'гость', 'гостя', 'гостей')}.</p><p>${ST[b.status][1]}</p><a class="btn" href="/my-project-Altynai/favorites">Смотреть статус заявки</a></div>`;
  }));
}

// ───────── Избранное ─────────
async function favoritesPage() {
  const pick = (s) => data.places.filter((p) => s.has(p.id));
  const f = pick(fav); const w = pick(want);
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>${t('Избранное')}</h1><p>Хранится в этом браузере, входить никуда не нужно.</p></div></section><div class="wrap">
    ${STATIC ? '' : `<section class="block"><h2>Мои заявки</h2><div id="mybook">${tokens.length ? '<p class="empty">Проверяем статусы…</p>' : '<p class="empty">Заявок на бронирование пока нет.</p>'}</div></section>`}
    <section class="block"><h2>Сохранённые места</h2>${f.length ? grid(f) : '<div class="empty"><p>Нажмите на сердечко на карточке, и место появится здесь.</p><a class="btn" href="/my-project-Altynai/places">Выбрать место</a></div>'}</section>
    ${w.length ? `<section class="block"><h2>Хочу пойти</h2>${grid(w)}</section>` : ''}</div>`;
  if (STATIC || !tokens.length) return;
  const draw = (r) => { if ($('#mybook')) $('#mybook').innerHTML = r.length ? `<ul class="books">${r.map((b) => `<li class="s-${b.status}"><div><b>${esc(b.place)}</b><span>${dm(b.date)} в ${esc(b.time)}, ${plural(b.people, 'гость', 'гостя', 'гостей')}</span></div><div><strong>${ST[b.status][0]}</strong><span>${esc(b.note || ST[b.status][1])}</span></div>${['new', 'sent', 'confirmed'].includes(b.status) ? `<button class="btn soft" data-cancel="${b.token}">Отменить</button>` : ''}</li>`).join('')}</ul>` : '<p class="empty">Заявок на бронирование пока нет.</p>'; };
  try { draw(await call('/api/bookings/status', { tokens })); } catch (e) { $('#mybook').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  main.onclick = async (e) => {
    const b = e.target.closest('[data-cancel]'); if (!b) return; b.disabled = true;
    try { await call('/api/bookings/cancel', { token: b.dataset.cancel }); draw(await call('/api/bookings/status', { tokens })); toast('Заявка отменена'); } catch (x) { b.disabled = false; toast(x.message); }
  };
}

// ───────── Интернет ─────────
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
function internetPage() {
  const s = data.settings; const li = (x) => `<ul class="ticks">${lines(x).map((l) => `<li>${icon('check')}${esc(l)}</li>`).join('')}</ul>`;
  const tar = (x) => `<article class="tariff"><h3>${esc(x.name)}</h3><p class="speed">${esc(x.speed || 'Скорость: в условиях тарифа')}</p>${x.technology ? `<p class="tech">${esc(x.technology)}</p>` : ''}${li(x.features)}
    <p class="price"><b>${x.price === null ? 'Уточняйте на telecom.kz' : `${x.kind === 'bundle' ? 'от ' : ''}${money(x.price)}`}</b>${x.price === null ? '' : ' в месяц'}${x.price_first ? `<small>Первый месяц для новых абонентов: от ${money(x.price_first)}</small>` : ''}</p>${x.note ? `<p class="hint">${esc(x.note)}</p>` : ''}<a class="btn" href="${esc(x.url || s.internet_connect_url)}" ${ext}>Условия и подключение</a></article>`;
  const group = (k) => data.tariffs.filter((x) => x.kind === k).map(tar).join('');
  main.innerHTML = `<div class="net"><section class="nhero"><div class="wrap"><div><h1>${esc(s.internet_title || 'Подключи интернет для дома')}</h1><p>${esc(s.internet_text)}</p><div class="nbtn"><a class="btn big" href="${esc(s.internet_connect_url || 'https://telecom.kz/')}" ${ext}>Подключить интернет</a><a class="btn big ghost" href="#check">Проверить адрес</a></div></div>
    <svg class="fiber" viewBox="0 0 420 300" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<path style="--i:${i}" d="M0 ${150 + (i - 3) * 6}C150 ${150 + (i - 3) * 6} 190 ${30 + i * 40} 400 ${30 + i * 40}"/><circle style="--i:${i}" cx="404" cy="${30 + i * 40}" r="6"/>`).join('')}</svg></div></section>
    <div class="wrap">
    <section class="block"><h2>Какой интернет можно подключить в Караганде?</h2><div class="techs">
      <article>${icon('fiber')}<h3>Оптический интернет</h3><p>Кабель из оптоволокна доходит до квартиры (FTTH). По данным Казахтелекома, скорость до 500 Мбит/с, а на тарифе «Интернет 1000» до 1000 Мбит/с.</p></article>
      <article>${icon('router')}<h3>GPON</h3><p>Технология, по которой работает домашняя оптика: одно волокно делится между квартирами. В квартире ставят ONT-модем.</p></article>
      <article>${icon('tv')}<h3>Интернет + телевидение</h3><p>Пакеты с телеканалами TV+ и онлайн-кинотеатрами, а в старших есть и мобильная связь.</p></article>
      <article>${icon('phone')}<h3>ADSL</h3><p>Интернет по телефонной линии для домов, куда оптика ещё не дошла. Условия уточняйте на telecom.kz.</p></article></div></section>
    <section class="block" id="check"><div class="ncheck"><div><h2>Проверка подключения по адресу</h2><p>Точный ответ о технической возможности даёт только Казахтелеком.</p><p class="hint">Адрес нужен для проверки и на портале не сохраняется.</p></div>
      <form class="form" id="nform"><label>Город<input name="city" value="Караганда" required maxlength="60"></label><label>Улица<input name="street" required maxlength="100" autocomplete="off"></label><div class="two"><label>Номер дома<input name="house" required maxlength="20"></label><label>Квартира<input name="flat" maxlength="10"></label></div><button class="btn big">Проверить возможность подключения</button><div id="nres" role="status"></div></form></div></section>
    ${group('bundle') ? `<section class="block"><h2>Интернет с телевидением и мобильной связью</h2><div class="tariffs">${group('bundle')}</div></section>` : ''}
    ${group('internet') ? `<section class="block"><h2>Только интернет</h2><div class="tariffs">${group('internet')}</div></section>` : ''}
    ${s.internet_checked ? `<p class="src">Тарифы для Карагандинской области сверены с <a href="${esc(s.internet_source)}" ${ext}>официальным сайтом</a> ${dm(s.internet_checked)} ${s.internet_checked.slice(0, 4)}. Перед подключением проверьте цену на telecom.kz.</p>` : ''}
    ${banner('internet')}
    <section class="block ncols"><div><h2>Условия подключения</h2>${li(s.internet_terms)}</div><div><h2>Оборудование и роутер</h2>${li(s.internet_equipment)}</div></section>
    <p class="note">«Афиша Караганды» не является сайтом АО «Казахтелеком». Договор и оплата оформляются только у оператора: <a href="https://telecom.kz/" ${ext}>telecom.kz</a>, телефон <a href="tel:160">160</a>.</p></div></div>`;
  $('#nform').addEventListener('submit', (e) => submit(e, async (v) => {
    const r = await call('/api/internet/check', v); const a = `${v.city}, ${v.street}, ${v.house}${v.flat ? `, кв. ${v.flat}` : ''}`;
    const go2 = (txt) => `<a class="btn" href="${esc(r.url)}" ${ext}>${txt}</a>`;
    $('#nres').innerHTML = `<div class="nres"><p class="addr">${esc(a)}</p>${{
      available: `<p><b>Подключение возможно.</b> ${esc(r.technology)} По данным Казахтелекома.</p>${go2('Подключить интернет')}`, unavailable: `<p><b>По данным Казахтелекома, подключить пока нельзя.</b> Уточните другие варианты по номеру 160.</p>${go2('Открыть telecom.kz')}`,
      not_connected: `<p>Автоматическая проверка на нашем сайте пока не подключена, поэтому ответа о доступности у нас нет. Проверьте этот адрес на официальной странице Казахтелекома.</p>${go2('Проверить на telecom.kz')}<button type="button" class="btn soft" data-copy="${esc(a)}">Скопировать адрес</button>`,
      error: `<p>Сервис Казахтелекома не ответил. Проверьте адрес на официальном сайте или по номеру 160.</p>${go2('Проверить на telecom.kz')}`,
    }[r.status]}</div>`;
  }));
}

// ───────── Карта ─────────
let leaflet;
const loadLeaflet = () => (leaflet ??= new Promise((ok, no) => {
  document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/my-project-Altynai/vendor/leaflet/leaflet.css">');
  const s = document.createElement('script'); s.src = at('/vendor/leaflet/leaflet.js'); s.onload = () => ok(window.L); s.onerror = () => { leaflet = null; no(new Error('Карта не загрузилась')); }; document.head.append(s);
}));
async function mapPage() {
  const start = new URLSearchParams(location.search).get('place'); let active = '';
  main.innerHTML = `<h1 class="vh">Карта развлечений Караганды</h1><div class="mapwrap"><div class="mapcats">${cats('')}</div><div id="map"></div><aside id="mcard" aria-live="polite"></aside></div>`;
  let L; try { L = await loadLeaflet(); } catch (e) { $('#map').innerHTML = `<p class="empty">${esc(e.message)}. Обновите страницу.</p>`; return; }
  if (!$('#map')) return;
  const m = L.map('map', { zoomControl: false }).setView([49.805, 73.1], 13);
  L.control.zoom({ position: 'bottomright' }).addTo(m);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  stopMap = () => m.remove();
  const layer = L.layerGroup().addTo(m); let line = null;
  const show = (p) => {
    line?.remove(); line = null;
    $('#mcard').innerHTML = `<button class="x" data-mclose aria-label="Закрыть">${icon('close')}</button>${card(p)}<div class="proute"><button class="btn soft" data-route>${icon('route')}Маршрут от меня</button><a class="btn soft" href="https://2gis.kz/karaganda/directions/points/%7C${p.lng}%2C${p.lat}" ${ext}>Открыть в 2ГИС</a></div><p id="rinfo" class="hint"></p>`;
    $('#mcard').classList.add('on');
    $('[data-route]').onclick = () => route(p);
  };
  const route = (p) => {
    const info = $('#rinfo'); info.textContent = 'Определяем ваше место…';
    if (!navigator.geolocation) { info.textContent = 'Браузер не умеет определять место. Откройте маршрут в 2ГИС.'; return; }
    navigator.geolocation.getCurrentPosition(async ({ coords: c }) => {
      try {
        const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${c.longitude},${c.latitude};${p.lng},${p.lat}?overview=full&geometries=geojson`, { referrerPolicy: 'no-referrer' }); const j = await r.json(); const x = j.routes?.[0];
        if (!x) throw new Error();
        line?.remove(); line = L.geoJSON(x.geometry, { style: { color: '#d9127a', weight: 6, opacity: 0.85 } }).addTo(m); m.fitBounds(line.getBounds(), { padding: [50, 50] });
        info.textContent = `На машине: ${(x.distance / 1000).toFixed(1).replace('.', ',')} км, около ${Math.max(1, Math.round(x.duration / 60))} мин без пробок.`;
      } catch { info.textContent = 'Маршрут не построился. Откройте его в 2ГИС.'; }
    }, () => { info.textContent = 'Нет доступа к вашему месту. Разрешите его в браузере или откройте маршрут в 2ГИС.'; }, { timeout: 12000 });
  };
  const draw = () => {
    layer.clearLayers();
    for (const p of data.places) {
      if (!p.lat || (active && p.category !== active && !p.extra_categories.includes(active))) continue;
      const c = cat(p.category);
      L.marker([p.lat, p.lng], { title: p.name, alt: p.name, icon: L.divIcon({ className: 'mk', html: `<span style="--c:${esc(c.color)}">${icon(c.icon)}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] }) }).on('click', () => show(p)).addTo(layer);
    }
    $$('[data-cat]', main).forEach((b) => b.setAttribute('aria-pressed', String(active === b.dataset.cat)));
  };
  main.onclick = (e) => { const c = e.target.closest('[data-cat]'); if (c) { active = c.dataset.cat; draw(); } if (e.target.closest('[data-mclose]')) { $('#mcard').classList.remove('on'); line?.remove(); } };
  draw();
  const p = start && data.places.find((x) => x.slug === start && x.lat); if (p) { m.setView([p.lat, p.lng], 16); show(p); }
}

// ───────── Остальные страницы ─────────
const TOPICS = [['question', 'Вопрос'], ['place', 'Добавить заведение'], ['event', 'Добавить мероприятие'], ['ad', 'Реклама и партнёрство'], ['fix', 'Ошибка на сайте']];
function contactsPage() {
  const s = data.settings; const u = new URLSearchParams(location.search); const pl = data.places.find((p) => p.slug === u.get('place'));
  const c = [s.contact_phone && `<li>${icon('phone')}${tel(s.contact_phone)}</li>`, s.contact_email && `<li>${icon('link')}<a href="mailto:${esc(s.contact_email)}">${esc(s.contact_email)}</a></li>`, s.contact_instagram && `<li>${icon('insta')}<a href="${esc(s.contact_instagram)}" ${ext}>Instagram</a></li>`, s.contact_telegram && `<li>${icon('link')}<a href="${esc(s.contact_telegram)}" ${ext}>Telegram</a></li>`].filter(Boolean);
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>${t('Контакты')}</h1><p>Добавить заведение, разместить рекламу или сообщить об ошибке.</p></div></section><div class="wrap contact block"><form class="form" id="cform"><h2>Написать нам</h2><label>Тема<select name="topic">${TOPICS.map(([k, n]) => `<option ${k === u.get('topic') ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>Имя<input name="name" required maxlength="60" autocomplete="name"></label><label>Телефон или почта<input name="contact" required maxlength="100"></label><label>Сообщение<textarea name="text" rows="5" required maxlength="3000">${pl ? `${esc(pl.name)}: ` : ''}</textarea></label><label class="agree"><input type="checkbox" required><span>Согласен на обработку данных для ответа. <a href="/my-project-Altynai/privacy">Подробнее</a></span></label><button class="btn big">Отправить</button></form>
    <div>${c.length ? `<h2>Связаться</h2><ul class="facts bigf">${c.join('')}</ul>` : ''}<h2>Владельцам заведений</h2><p>Пришлите фотографии, график, цены и телефон. Мы обновим карточку и подключим приём заявок на бронирование.</p><h2>Рекламодателям</h2><p>Баннеры есть на главной, в каталоге и в разделе интернета. Все рекламные блоки помечены.</p></div></div>`;
  $('#cform').addEventListener('submit', (e) => submit(e, async (v) => { await call('/api/messages', v); e.target.innerHTML = '<p class="ok">Сообщение отправлено. Ответим на указанный контакт.</p>'; }));
}
function creditsPage() {
  const ph = data.places.filter((p) => p.photo_credit);
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>Источники данных и фотографий</h1></div></section><div class="wrap block text"><h2>Заведения</h2><p>Координаты, адреса, часы и телефоны взяты из <a href="https://www.openstreetmap.org/copyright" ${ext}>OpenStreetMap</a> (лицензия ODbL), с сайтов заведений и из открытых справочников. Источник и дата указаны на странице каждого места. Кому подходит место, определяет редакция по его типу.</p><h2>Погода</h2><p><a href="https://open-meteo.com/" ${ext}>Open-Meteo</a>, лицензия CC BY 4.0.</p><h2>Фотографии</h2><p>Снимки уменьшены, других изменений нет.</p><ul class="cred">${ph.map((p) => `<li><a href="/my-project-Altynai/place/${p.slug}">${esc(p.name)}</a>: ${p.photo_source ? `<a href="${esc(p.photo_source)}" ${ext}>${esc(p.photo_credit)}</a>` : esc(p.photo_credit)}</li>`).join('')}<li>Фон главной страницы: <a href="https://commons.wikimedia.org/wiki/File:%D0%9A%D0%B0%D1%80%D0%B0%D0%B3%D0%B0%D0%BD%D0%B4%D0%B0,_%D0%BF%D1%80%D0%BE%D1%81%D0%BF%D0%B5%D0%BA%D1%82_%D0%91%D1%83%D1%85%D0%B0%D1%80-%D0%96%D1%8B%D1%80%D0%B0%D1%83_%D1%81%D0%B2%D0%B5%D1%80%D1%85%D1%83.jpg" ${ext}>Nikolai Bulykin, CC BY-SA 4.0, Wikimedia Commons, 2022</a></li></ul></div>`;
}
function privacyPage() {
  if (STATIC) { main.innerHTML = `<section class="phead"><div class="wrap"><h1>Персональные данные</h1></div></section><div class="wrap block text"><h2>Что мы получаем</h2><p>Ничего. На этой версии сайта нет заявок, отзывов и форм, которые отправляют нам ваши данные. Рекламных счётчиков тоже нет.</p><h2>Что хранится в вашем браузере</h2><p>Избранное и отметки «Хочу пойти». Переписка с Айзере остаётся в этой вкладке и исчезает, когда вы её закрываете. Ответы подбирает сам сайт, сообщения никуда не отправляются.</p><h2>Адрес для проверки интернета</h2><p>Никуда не отправляется и не сохраняется. Проверка идёт на сайте Казахтелекома.</p><h2>Другие сервисы</h2><p>Сайт размещён на GitHub Pages. Шрифты загружаются с Google Fonts, погода с Open-Meteo, карта с OpenStreetMap. Эти сервисы видят ваш IP-адрес, как при открытии любой страницы.</p><h2>Ваше место на карте</h2><p>Запрашивается по кнопке «Маршрут от меня» и передаётся сервису маршрутов OSRM.</p></div>`; return; }
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>Персональные данные</h1></div></section><div class="wrap block text"><h2>Что мы получаем</h2><p>При запросе на бронирование: имя, телефон, дату, время и число гостей. В форме обратной связи: имя, контакт и текст. В отзыве: имя и текст, они публикуются после проверки.</p><h2>Зачем</h2><p>Только чтобы обработать вашу заявку или ответить. Если у заведения подключён приём заявок, запрос передаётся ему.</p><h2>Что хранится в вашем браузере</h2><p>Избранное, отметки «Хочу пойти» и коды заявок. Рекламных счётчиков на сайте нет.</p><h2>Чат с Айзере</h2><p>${data.assistant_ai ? 'Ваши сообщения передаются компании Anthropic, её модель Claude составляет ответ. Портал переписку не сохраняет.' : 'Ответы подбирает сам сайт, сообщения никуда не отправляются.'} История остаётся в этой вкладке браузера и исчезает, когда вы её закрываете.</p><h2>Адрес для проверки интернета</h2><p>Не сохраняется. Он уходит Казахтелекому, только если подключена официальная интеграция.</p><h2>Ваше место на карте</h2><p>Запрашивается по кнопке «Маршрут от меня» и передаётся сервису маршрутов OSRM.</p><h2>Удаление</h2><p>Напишите через <a href="/my-project-Altynai/contacts">форму контактов</a>, и мы удалим ваши данные.</p></div>`;
}
function notFound() { main.innerHTML = '<div class="wrap nf"><h1>Где-где? Не в Караганде</h1><p>Такой страницы нет. Зато есть куда сходить.</p><a class="btn big" href="/my-project-Altynai/places">Выбрать место</a></div>'; document.title = 'Страница не найдена — Афиша Караганды'; }

// ───────── Общий поиск ─────────
let indexCache;
function searchIndex() {
  if (indexCache) return indexCache;
  const tagWords = { date: 'свидание романтика', free: 'бесплатно', group: 'компания друзья' };
  const items = [];
  for (const c of data.categories) items.push({ type: 'cat', title: c.name, text: c.name_kk, url: `/places?cat=${c.slug}`, ic: c.icon, color: c.color, sub: places(data.places.filter((p) => p.category === c.slug || p.extra_categories.includes(c.slug)).length), boost: 30 });
  for (const p of data.places) {
    const c = cat(p.category); const extra = p.extra_categories.map((s) => cat(s).name).join(' ');
    items.push({ type: 'place', title: p.name, text: `${c.name} ${c.name_kk} ${extra} ${p.address} ${p.description} ${p.tags.map((x) => tagWords[x] || '').join(' ')} ${isFree(p) ? 'бесплатно' : ''} ${p.phone.replace(/\D/g, '')}`, url: `/place/${p.slug}`, ic: c.icon, color: c.color, sub: [c.name, p.address].filter(Boolean).join(', '), p, boost: p.featured ? 4 : 0 });
  }
  for (const e of data.events) items.push({ type: 'event', title: e.title, text: `${e.kind} ${e.venue} ${e.address} ${e.description} мероприятия события афиша билеты ${dm(e.date)}`, url: '/events', ic: 'ticket', color: '#7a1fd1', sub: `${dm(e.date)}${e.time ? `, ${e.time}` : ''}, ${e.venue}`, e });
  for (const x of data.tariffs) items.push({ type: 'net', title: x.name, text: `тариф интернет для дома казахтелеком ${x.speed} ${x.features} ${x.kind === 'bundle' ? 'телевидение тв пакет' : ''}`, url: '/internet', ic: 'wifi', color: '#0a5fc0', sub: [x.speed, x.price === null ? '' : `${money(x.price)} в месяц`].filter(Boolean).join(', ') });
  for (const [url, title, text, ic] of [['/internet', 'Интернет для дома', 'казахтелеком gpon оптика роутер модем подключить проверка адреса тарифы', 'wifi'], ['/events', 'Мероприятия', 'концерты события афиша билеты', 'ticket'], ['/kids', 'Куда сходить с детьми', 'дети ребенок детские развлечения', 'balloon'], ['/map', 'Карта Караганды', 'маршрут адреса', 'map'], ['/favorites', STATIC ? 'Избранное' : 'Избранное и мои заявки', STATIC ? 'сохраненные' : 'бронь бронирование сохраненные', 'heart'], ['/contacts', 'Контакты', 'реклама добавить заведение обратная связь сотрудничество', 'phone'], ['/places?budget=free', 'Бесплатные развлечения', 'бесплатно даром', 'tree'], ['/places?tag=date', 'Идеи для свидания', 'свидание романтика вдвоем', 'heart']]) if (!STATIC || url !== '/contacts') items.push({ type: 'page', title, text, url, ic, color: '#5a24e0', sub: 'Раздел сайта', boost: 10 });
  return (indexCache = items);
}
const GROUPS = [['cat', 'Категории'], ['page', 'Разделы'], ['place', 'Места'], ['event', 'Мероприятия'], ['net', 'Интернет для дома']];
const hit = (x) => `<a class="hit" href="${esc(at(x.url))}"><span style="--c:${esc(x.color)}">${icon(x.ic)}</span><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></a>`;
const searchForm = (q = '') => `<form class="sbox" role="search" action="/my-project-Altynai/search"><label class="search">${icon('search')}<span class="vh">Поиск по сайту</span><input type="search" name="q" value="${esc(q)}" placeholder="${t('Поиск: кино, Абая, концерт')}" autocomplete="off" maxlength="80"><button class="btn">${t('Найти')}</button></label><div class="hits" hidden></div></form>`;
function openSearch() {
  if (!data) return;
  dialog.innerHTML = `<button class="x" data-close aria-label="Закрыть">${icon('close')}</button><h2>Поиск по сайту</h2>${searchForm()}`;
  dialog.showModal(); $('input', dialog).focus();
}
document.addEventListener('input', (e) => {
  const box = e.target.closest('.sbox'); if (!box || !data) return;
  const q = e.target.value.trim(); const out = $('.hits', box);
  if (here() === '/search' && !box.closest('dialog')) { history.replaceState(null, '', at(`/search${q ? `?q=${encodeURIComponent(q)}` : ''}`)); drawSearch(q); return; }
  const r = q.length > 1 ? searchItems(searchIndex(), q) : []; out.hidden = q.length < 2;
  out.innerHTML = r.length ? `${r.slice(0, 6).map(hit).join('')}<a class="allhits" href="/my-project-Altynai/search?q=${encodeURIComponent(q)}">Все результаты: ${r.length}</a>` : '<p>Ничего не нашлось. Попробуйте другое слово.</p>';
});
document.addEventListener('submit', (e) => {
  const box = e.target.closest('.sbox'); if (!box) return; e.preventDefault();
  const q = $('input', box).value.trim(); if (q) go(`/search?q=${encodeURIComponent(q)}`); else $('input', box).focus();
});
document.addEventListener('keydown', (e) => {
  const box = e.target.closest?.('.sbox'); if (!box) return; const l = $$('.hits a', box); const i = l.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' && l.length) { e.preventDefault(); l[Math.min(i + 1, l.length - 1)].focus(); } else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (i ? l[i - 1] : $('input', box)).focus(); } else if (e.key === 'Escape' && !box.closest('dialog')) $('.hits', box).hidden = true;
});
document.addEventListener('click', (e) => { if (e.target.closest('[data-search]')) openSearch(); $$('main .sbox').forEach((b) => { if (!b.contains(e.target)) $('.hits', b).hidden = true; }); });
function drawSearch(q) {
  const out = $('#found'); if (!out) return;
  if (!q) { out.innerHTML = `<p class="empty">Введите название, адрес, категорию или событие.</p><div class="block">${cats('')}</div>`; return; }
  const r = searchItems(searchIndex(), q);
  out.innerHTML = r.length ? `<p class="count"><b>Найдено: ${r.length}</b></p>${GROUPS.map(([k, n]) => { const l = r.filter((x) => x.type === k); if (!l.length) return ''; return `<section class="found"><h2>${n}</h2>${k === 'place' ? grid(l.map((x) => x.p)) : k === 'event' ? `<div class="events">${l.map((x) => eventCard(x.e)).join('')}</div>` : `<div class="hitgrid">${l.map(hit).join('')}</div>`}</section>`; }).join('')}`
    : `<div class="empty"><p>По запросу «${esc(q)}» ничего не нашлось. Проверьте написание или выберите категорию.</p></div><div class="block">${cats('')}</div>`;
}
function searchPage() {
  const q = (new URLSearchParams(location.search).get('q') || '').trim();
  main.innerHTML = `<section class="phead"><div class="wrap"><h1>Поиск по сайту</h1>${searchForm(q)}</div></section><div class="wrap" id="found" aria-live="polite"></div>`;
  main.onclick = (e) => { const c = e.target.closest('[data-cat]'); if (c) go(`/places${c.dataset.cat ? `?cat=${c.dataset.cat}` : ''}`); };
  drawSearch(q); if (!q) $('.sbox input').focus();
}

// ───────── Переходы ─────────
const TITLES = { '/search': 'Поиск по сайту', '/': 'Афиша Караганды — куда сходить сегодня, завтра и на выходных', '/places': 'Куда сходить в Караганде', '/events': 'Мероприятия в Караганде', '/kids': 'Куда сходить с детьми в Караганде', '/map': 'Карта развлечений Караганды', '/favorites': STATIC ? 'Избранное' : 'Избранное и мои заявки', '/internet': 'Интернет для дома в Караганде — тарифы Казахтелеком', '/contacts': 'Контакты', '/credits': 'Источники данных и фотографий', '/privacy': 'Персональные данные' };
const ROUTES = { '/search': searchPage, '/': home, '/places': () => placesPage(), '/events': eventsPage, '/kids': () => placesPage(true), '/map': mapPage, '/favorites': favoritesPage, '/internet': internetPage, '/contacts': contactsPage, '/credits': creditsPage, '/privacy': privacyPage };
if (STATIC) delete ROUTES['/contacts'];
function render() {
  stopMap?.(); stopMap = null; main.onclick = null; if (dialog.open) dialog.close();
  const p = here().replace(/(.)\/$/, '$1'); const slug = (p.match(/^\/place\/([a-z0-9-]+)$/) || [])[1];
  const pl = slug && data.places.find((x) => x.slug === slug);
  document.title = pl ? `${pl.name} — ${cat(pl.category).name}, Караганда` : TITLES[p] || 'Афиша Караганды';
  document.body.classList.toggle('onmap', p === '/map');
  chrome(p);
  if (slug) placePage(slug); else (ROUTES[p] || notFound)();
}
function go(url) { history.pushState(null, '', BASE && url.startsWith(`${BASE}/`) ? url : at(url)); render(); scrollTo(0, 0); main.focus({ preventScroll: true }); }
addEventListener('popstate', () => data && render());

document.addEventListener('click', (e) => {
  const el = (s) => e.target.closest(s); let b;
  if ((b = el('[data-ad]'))) call('/api/banner-click', { id: Number(b.dataset.ad) }).catch(() => {});
  if ((b = el('[data-fav]'))) {
    const id = Number(b.dataset.fav); const on = !fav.has(id); if (on) fav.add(id); else fav.delete(id); store.set('fav', [...fav]);
    $$(`[data-fav="${id}"]`).forEach((x) => { x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); x.setAttribute('aria-label', x.getAttribute('aria-label').replace(/^[^:]+/, on ? 'Убрать из избранного' : 'Добавить в избранное')); });
    chrome(here()); toast(on ? 'Добавлено в избранное' : 'Убрано из избранного'); if (here() === '/favorites') favoritesPage(); return;
  }
  if ((b = el('[data-want]'))) {
    const id = Number(b.dataset.want); const on = !want.has(id); if (on) want.add(id); else want.delete(id); store.set('want', [...want]);
    call('/api/want', { place_id: id, on }).catch(() => {}); const p = data.places.find((x) => x.id === id);
    $$(`[data-want="${id}"]`).forEach((x) => { x.outerHTML = wantBtn(p); }); toast(on ? 'Сохранили в «Хочу пойти»' : 'Убрали из «Хочу пойти»'); if (here() === '/favorites') favoritesPage(); return;
  }
  if ((b = el('[data-book]'))) return booking(Number(b.dataset.book));
  if (el('[data-close]') || e.target === dialog) return dialog.close();
  if ((b = el('[data-copy]'))) { navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Адрес скопирован'), () => toast('Не удалось скопировать')); return; }
  if (el('[data-lang]')) { lang = lang === 'ru' ? 'kk' : 'ru'; store.set('lang', lang); document.documentElement.lang = lang; render(); return; }
  if ((b = el('.burger'))) { const on = $('#header').classList.toggle('open'); b.setAttribute('aria-expanded', String(on)); return; }
  if (here() === '/' && (b = el('[data-cat]'))) return go(`/places${b.dataset.cat ? `?cat=${b.dataset.cat}` : ''}`);
  const a = el('a[href^="/"]');
  if (a && !a.target && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); $('#header').classList.remove('open'); go(a.getAttribute('href')); }
});

async function loadWeather() {
  try { weather = await call('/api/weather'); } catch { weather ||= false; }
  if (!$('#weather')) return;
  $('#weather').innerHTML = weatherCard(); $('#sky').innerHTML = skyHtml(weather);
}
(async () => {
  chrome(here());
  try { data = await call('/api/bootstrap'); } catch (e) { main.innerHTML = `<div class="wrap nf"><h1>Не удалось загрузить афишу</h1><p>${esc(e.message)}</p><a class="btn big" href="" target="_self">Обновить страницу</a></div>`; return; }
  if (data.settings.kk_enabled && store.get('lang', 'ru') === 'kk') { lang = 'kk'; document.documentElement.lang = 'kk'; }
  render();
  mountAizere({ at, esc, icon, call, cat, cover, status, hit, data: () => data, weather: () => weather, index: searchIndex });
  await loadWeather(); setInterval(() => { if (!document.hidden) loadWeather(); }, 10 * 60e3);
  if ($('#weather')) {
    $('#today').innerHTML = block('Куда сходить сегодня?', todayList(), '/places?time=now');
    const s = $('#quick select[name=weather]'); if (weather && !s.value) { s.value = weatherKind(weather); s.dispatchEvent(new Event('change', { bubbles: true })); }
  }
})();
