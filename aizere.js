// Айзере: окно чата и простой подбор по настроению, который работает без ИИ.
import { match, openState, isFree, norm, weatherKind, weatherText, searchItems } from './logic.js';

// ───────── Простой подбор: чистая функция, её проверяет tools/test.mjs ─────────
const has = (s, words) => words.split('|').some((w) => s.includes(w));
const MOODS = [
  [' груст| плохо| тоск| печал| одинок| плач| хандр| депресс', ['food', 'cinema', 'museum', 'spa', 'parks'], 'Мне жаль, что сейчас невесело. Давай начнём с чего-то тёплого и спокойного.'],
  [' устал| выгор| нет сил| стресс| расслаб| отдохн| нерв', ['spa', 'pool', 'cinema', 'food'], 'Похоже, пора выдохнуть. Вот где можно расслабиться.'],
  [' злюсь| злой| злая| бесит| разозл| раздраж', ['sport', 'rink', 'pool', 'games'], 'Злость хорошо уходит через движение. Попробуй вот это.'],
  [' скучн| скука| нечего делать| надоело', ['games', 'rink', 'karaoke', 'cinema', 'circus'], 'Скуку сейчас разгоним.'],
  [' романти| свидан| любим| влюбл| вдвоем| девушк| парнем| с мужем| с женой', null, 'Для двоих подойдут вот эти места.', { tag: 'date' }],
  [' весел| радост| праздн| отметить| день рожд| тусов| потус| друзья| с друз| компани', ['karaoke', 'games', 'food', 'club', 'rink'], 'Отличный настрой! Вот где весело вместе.'],
  [' движен| энерг| активн| спорт| трениров| размять', ['sport', 'rink', 'pool', 'games'], 'Энергию есть куда потратить.'],
  [' тишин| спокойн| тихо| подумать| побыть одн', ['museum', 'parks', 'theatre', 'food'], 'Вот места поспокойнее.'],
  [' культур| искусств| вдохнов| красив', ['theatre', 'museum', 'concerts', 'parks'], 'За вдохновением сюда.'],
  [' дети| детьми| детей| ребен| сын| дочк| малыш| семь', ['kids', 'circus', 'pool', 'parks', 'cinema', 'rink'], 'С детьми здесь будет интересно.', { tag: 'kids' }],
];
const KINDS = [[' кино| фильм', 'cinema'], [' каток| катк| коньк', 'rink'], [' караоке| попеть', 'karaoke'], [' клуб| танц', 'club'], [' театр| спектак', 'theatre'], [' музе| выстав', 'museum'], [' бассейн| аквапарк| поплав', 'pool'], [' саун| бан| спа ', 'spa'], [' парк| погуля| прогул| свежий воздух', 'parks'], [' игр| боулинг| бильярд', 'games'], [' торгов| шопинг| трц| тц ', 'mall'], [' цирк', 'circus'], [' фитнес', 'sport'], [' есть | поесть| голод| еда| кафе| ресторан| кофе| ужин| обед| завтрак', 'food']];
const LIMITS = [[' бесплат| без денег| нет денег', { budget: 'free' }], [' недорог| дешев| эконом', { budget: 'b1' }], [' сейчас| открыто', { time: 'now' }], [' вечер', { time: 'evening' }], [' ночь', { time: 'night' }]];
const none = { reply: '', places: [], events: [], links: [], suggestions: [] };

export function simpleAnswer(text, { data, weather, ctx = {}, index = [], now }) {
  const s = ` ${norm(text).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()} `; const out = (o) => ({ ...none, ctx, ...o });
  if (has(s, ' не хочу жить| не хочется жить| покончить с| суицид| убить себя| хочу умереть| самоубий')) return out({ reply: 'Мне очень жаль, что тебе сейчас так тяжело. Пожалуйста, не оставайся с этим в одиночестве: позвони близкому человеку или врачу. Если есть опасность для жизни, звони 112 прямо сейчас.' });
  if (has(s, ' интернет| тариф| вайфай| wifi| wi fi| роутер| казахтелеком')) return out({ reply: 'Тарифы Казахтелекома и проверка адреса собраны в разделе «Интернет для дома». Доступность по адресу подтверждает только сам оператор.', links: ['/internet'] });
  if (has(s, ' заброн| бронь| брони| столик')) return out(data.static ? { reply: 'Через эту версию сайта забронировать нельзя. Открой страницу места: если телефон известен, он там есть.', links: ['/places'] } : { reply: 'Открой страницу места и нажми «Забронировать». Это запрос: бронью он станет после подтверждения. Статус виден в «Избранном».', links: ['/places', '/favorites'] });
  if (has(s, ' концерт| событи| мероприят| афиш| билет')) return out(data.events.length ? { reply: 'Вот ближайшие события в Караганде.', events: data.events.slice(0, 3).map((e) => e.id), links: ['/events'] } : { reply: 'Ближайших событий в афише пока нет.', links: ['/events'] });

  const moods = MOODS.filter(([w]) => has(s, w)); const kinds = KINDS.filter(([w]) => has(s, w)).map((x) => x[1]); const more = has(s, ' еще | другое | другие | не подходит');
  const lim = Object.assign({}, ...LIMITS.filter(([w]) => has(s, w)).map((x) => x[1]));
  let { cats = null, f = {}, shown = [] } = ctx; let lead = more ? 'Вот ещё варианты.' : 'Вот что нашлось.'; let sure = !!ctx.f && (more || Object.keys(lim).length > 0);
  if (kinds.length || moods.length) {
    sure = true; shown = []; cats = kinds.length ? kinds : moods[0][1]; f = Object.assign({}, ...moods.map((m) => m[3] || {})); if (moods.length) lead = moods[0][2];
  } else if (Object.keys(lim).length && !ctx.f) { sure = true; cats = null; f = {}; }
  if (Object.keys(lim).length && !more) shown = []; // новое условие: подбираем заново
  f = { ...f, ...lim };
  if (!sure) {
    if (has(s, ' погод| холодн| мороз| дожд| снег| жарк')) {
      if (!weather) return out({ reply: 'Погода сейчас недоступна. Скажи, какое настроение, и я подберу место.' });
      lead = `Сейчас ${weather.temp > 0 ? '+' : ''}${weather.temp}°, ${weatherText(weather.code).toLowerCase()}. Под такую погоду подойдёт вот что.`; cats = null; f = {};
    } else {
      const found = searchItems(index, text).filter((x) => x.type === 'place').slice(0, 4).map((x) => x.p.id);
      if (found.length) return out({ reply: 'Вот что есть в афише по этим словам.', places: found });
      if (has(s, ' привет| здравств| салем| сәлем| добрый')) return out({ reply: 'Привет! Расскажи, какое сейчас настроение и с кем идёшь.', suggestions: ['Мне грустно', 'Мне скучно', 'Хочу романтики'] });
      if (has(s, ' спасибо| рахмет| благодар')) return out({ reply: 'Пожалуйста! Хорошо провести время.' });
      return out({ reply: 'Пока не получилось понять запрос. Назови настроение или занятие, например «мне скучно» или «каток вечером».', suggestions: ['Мне скучно', 'Хочу тишины', 'С детьми'] });
    }
  }
  const pick = (g) => {
    // Неизвестная цена не значит «бесплатно».
    const list = data.places.filter((p) => !shown.includes(p.id) && (g.budget !== 'free' || isFree(p)) && (!cats || [p.category, ...p.extra_categories].some((c) => cats.includes(c)))).map((p) => ({ p, m: match(p, g, now), o: openState(p.hours, now) })).filter((x) => x.m !== 'no');
    const rank = (x) => (x.m === 'yes' ? 0 : 4) + (x.o ? (x.o.open ? 0 : 6) : 2) + (x.p.featured ? 0 : 1) + (x.p.photo ? 0 : 1);
    const by = new Map(); list.sort((a, b) => rank(a) - rank(b)).forEach((x) => { const c = cats?.find((k) => [x.p.category, ...x.p.extra_categories].includes(k)) || x.p.category; by.set(c, [...(by.get(c) || []), x]); });
    const res = []; while (res.length < Math.min(4, list.length)) for (const a of by.values()) if (a.length && res.length < 4) res.push(a.shift());
    return res;
  };
  const w = weather ? weatherKind(weather) : 'any'; let list = pick({ ...f, weather: w });
  if (!list.length && f.budget === 'free' && !shown.length) {
    if (cats) { cats = null; list = pick({ budget: 'free', weather: w }); if (list.length) lead = 'Похожего бесплатного нет, зато вход свободный здесь.'; }
    if (!list.length) { list = pick({ budget: 'free' }); if (list.length) lead = 'Бесплатные места в афише сейчас под открытым небом, поэтому одевайся по погоде.'; }
  }
  const next = { cats, f, shown: [...shown, ...list.map((x) => x.p.id)] };
  if (!list.length) return out({ ctx: next, reply: shown.length ? 'Больше ничего похожего в афише нет. Попробуем другое настроение?' : 'С такими условиями в афише ничего не нашлось. Попробуй смягчить условия.', links: ['/places'], suggestions: ['Мне скучно', 'Хочу тишины'] });
  const unsure = list.some((x) => x.m === 'maybe'); const shut = list.some((x) => x.o && !x.o.open);
  return out({ ctx: next, reply: [lead, shut && 'Часть мест сейчас закрыта, время открытия есть в карточке.', unsure && 'Цену или график некоторых мест уточните у заведения.'].filter(Boolean).join(' '), places: list.map((x) => x.p.id), suggestions: ['Ещё варианты', f.budget ? 'С детьми' : 'Бесплатно'] });
}

// ───────── Окно чата ─────────
export const FACE = '<svg class="azface" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#ffd23f"/><path d="M11 44V22a13 13 0 0 1 26 0v22a24 24 0 0 1-26 0z" fill="#2a1070"/><path d="M14 45.800c1-6 5-8.800 10-8.800s9 2.800 10 8.800a24 24 0 0 1-20 0z" fill="#d9127a"/><path d="M20.500 32h7v5.500a3.500 3.500 0 0 1-7 0z" fill="#e9b08d"/><ellipse cx="24" cy="25" rx="8.500" ry="9.800" fill="#f6c7a5"/><path d="M15 25c0-8 4-11.500 9.500-11.500S33 17 33 25c-2.500-1-5.500-4-6.500-7-2 3.500-7 6.500-11.500 7z" fill="#2a1070"/><path d="M19.300 26.500q1.200-1.300 2.400 0M26.300 26.500q1.200-1.300 2.400 0M21.300 30.300q2.700 2.400 5.400 0" fill="none" stroke="#2a1070" stroke-width="1.300" stroke-linecap="round"/></svg>';
export const START = ['Мне грустно', 'Мне скучно', 'Хочу романтики', 'Хочу движения', 'Хочу тишины', 'Мы с детьми'];
const PAGE = { '/places': 'Все места', '/events': 'Мероприятия', '/kids': 'Для детей', '/map': 'Карта', '/favorites': 'Избранное', '/internet': 'Интернет для дома', '/contacts': 'Контакты' };

export function mountAizere(h) { // h: помощники из app.js
  const { esc, icon, call, cat, cover, status, hit } = h; const data = h.data();
  const load = () => { try { return JSON.parse(sessionStorage.getItem('afisha.aizere')) || []; } catch { return []; } };
  let log = load(); let ctx = {}; let busy = false; let back = null;
  const btn = document.createElement('button'); btn.id = 'azbtn'; btn.innerHTML = `${FACE}<span>Спросить Айзере</span>`; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'az');
  const box = document.createElement('section'); box.id = 'az'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Чат с Айзере');
  box.innerHTML = `<header>${FACE}<div><h2>Айзере</h2><p>${data.assistant_ai ? 'ИИ-помощница. Может ошибаться' : 'Подбирает места по настроению'}</p></div><button data-azclear aria-label="Начать заново" title="Начать заново">${icon('refresh')}</button><button data-azclose aria-label="Закрыть чат">${icon('close')}</button></header>
    <div class="azlog" role="log" aria-live="polite" tabindex="0"></div>
    <form><label class="vh" for="azq">Сообщение для Айзере</label><input id="azq" maxlength="500" autocomplete="off" placeholder="Какое у тебя настроение?"><button class="btn" aria-label="Отправить">${icon('arrow')}</button></form>${data.assistant_ai ? '<small>Сообщения обрабатывает сервис Claude. Не пишите личные данные.</small>' : ''}`;
  document.body.append(btn, box);
  const list = box.querySelector('.azlog'); const input = box.querySelector('input');

  const placeRow = (p) => `<a class="azplace" href="/my-project-Altynai/place/${p.slug}"><span class="azpic">${cover(p)}</span><span><b>${esc(p.name)}</b><small>${esc([cat(p.category).name, p.address].filter(Boolean).join(', '))}</small>${status(p)}</span></a>`;
  const chips = (a) => (a?.length ? `<div class="azchips">${a.map((x) => `<button data-az="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '');
  function bubble(m, last) {
    if (m.role === 'user') return `<div class="azme"><p>${esc(m.text)}</p></div>`;
    const pl = (m.places || []).map((id) => data.places.find((p) => p.id === id)).filter(Boolean); const ev = (m.events || []).map((id) => h.index().find((x) => x.type === 'event' && x.e.id === id)).filter(Boolean);
    return `<div class="azshe"><p>${esc(m.text).replace(/\n+/g, '<br>')}</p>${pl.map(placeRow).join('')}${ev.map(hit).join('')}${m.links?.length ? `<div class="azlinks">${m.links.map((u) => `<a href="${h.at(u)}">${PAGE[u]}${icon('arrow')}</a>`).join('')}</div>` : ''}${last ? chips(m.suggestions) : ''}</div>`;
  }
  function draw() {
    const hello = `<div class="azshe"><p>Привет! Я Айзере. Расскажи, какое у тебя настроение и с кем идёшь, а я подберу место в Караганде.</p>${log.length ? '' : chips(START)}</div>`;
    list.innerHTML = hello + log.map((m, i) => bubble(m, i === log.length - 1)).join('') + (busy ? '<div class="azshe"><p class="azdots"><span class="vh">Айзере думает</span><i></i><i></i><i></i></p></div>' : '');
    const end = list.lastElementChild; list.scrollTop = busy || log.at(-1)?.role === 'user' ? list.scrollHeight : end.offsetTop - 70;
  }
  function open(text) {
    if (box.hidden) { back = document.activeElement; box.hidden = false; btn.hidden = true; document.body.classList.add('azopen'); draw(); }
    if (text) send(text); else input.focus();
  }
  function close() { box.hidden = true; btn.hidden = false; document.body.classList.remove('azopen'); (back?.isConnected && back !== document.body ? back : btn).focus(); }
  async function send(text) {
    text = text.trim().slice(0, 500); if (!text || busy) return;
    log.push({ role: 'user', text }); busy = true; draw();
    let a = null; let notice = '';
    if (data.assistant_ai) {
      const name = (id) => data.places.find((p) => p.id === id)?.name;
      const messages = log.slice(-12).map((m) => ({ role: m.role, text: m.text + (m.places?.length ? `\n(Показаны карточки: ${m.places.map(name).filter(Boolean).join(', ')})` : '') }));
      try { a = await call('/api/assistant', { messages }); if (a.mode !== 'ai') a = null; } catch (e) { console.warn('Айзере:', e.message); }
      if (!a) notice = 'ИИ сейчас не отвечает, поэтому подбираю по афише сама. ';
    }
    if (!a) { a = simpleAnswer(text, { data, weather: h.weather(), ctx, index: h.index() }); ctx = a.ctx; }
    busy = false; log.push({ role: 'assistant', text: notice + a.reply, places: a.places, events: a.events, links: a.links, suggestions: a.suggestions }); log = log.slice(-40);
    try { sessionStorage.setItem('afisha.aizere', JSON.stringify(log)); } catch { /* история просто не сохранится */ }
    draw(); if (!matchMedia('(pointer: coarse)').matches) input.focus();
  }
  btn.addEventListener('click', () => open());
  box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); if (busy) return; const v = input.value; input.value = ''; send(v); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-az]'); if (c) return open(c.dataset.az);
    if (e.target.closest('[data-azclose]')) return close();
    if (e.target.closest('[data-azclear]') && !busy) { log = []; ctx = {}; sessionStorage.removeItem('afisha.aizere'); draw(); input.focus(); return; }
    if (box.contains(e.target) && e.target.closest('a') && matchMedia('(max-width: 760px)').matches) close();
  });
}
