// Подбор мест: чистые функции без обращения к странице. Их проверяет tools/test.js.
export const WEATHER = [['sunny', 'Солнечно', 'sun'], ['rain', 'Дождь', 'rain'], ['snow', 'Снег', 'snow'], ['frost', 'Мороз', 'frost'], ['any', 'Любая погода', 'cloud']];
export const AGE = [['a0', 'Дети 0–3 года'], ['a4', 'Дети 4–6 лет'], ['a7', 'Дети 7–12 лет'], ['a13', 'Подростки 13–17 лет'], ['a18', 'Молодёжь 18–25 лет'], ['a26', 'Взрослые 26–45 лет'], ['a46', 'Взрослые 46–60 лет'], ['a60', 'Пожилые 60+']];
export const GROUP = [['solo', 'Один человек'], ['duo', 'Двое'], ['family', 'Семья с детьми'], ['g3', 'Компания 3–5 человек'], ['g6', 'Компания 6–10 человек'], ['big', 'Большая компания']];
export const BUDGET = [['free', 'Бесплатно'], ['b1', 'До 3 000 ₸'], ['b2', '3 000–7 000 ₸'], ['b3', '7 000–15 000 ₸'], ['b4', 'От 15 000 ₸']];
export const TIME = [['now', 'Открыто сейчас'], ['day', 'Днём'], ['evening', 'Вечером'], ['night', 'Ночью']];
export const KEYS = ['cat', 'q', 'weather', 'age', 'group', 'budget', 'time', 'tag'];

// Местное время Караганды (UTC+5) независимо от часового пояса посетителя.
export function cityNow(ms = Date.now()) {
  const d = new Date(ms + 5 * 3600e3);
  return { day: (d.getUTCDay() + 6) % 7, min: d.getUTCHours() * 60 + d.getUTCMinutes(), date: d.toISOString().slice(0, 10) };
}
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export function span(h) { // [начало, конец] в минутах; закрытие после полуночи больше 1440
  if (!h) return null;
  const a = mins(h[0]); let b = mins(h[1]);
  if (b <= a) b += 1440;
  return [a, b];
}
export function openState(hours, now = cityNow()) { // null — график неизвестен
  if (!hours) return null;
  const y = span(hours[(now.day + 6) % 7]);
  if (y && now.min + 1440 < y[1]) return { open: true, until: hours[(now.day + 6) % 7][1] };
  const t = span(hours[now.day]);
  if (t && now.min >= t[0] && now.min < t[1]) return { open: true, until: hours[now.day][1], round: t[1] - t[0] === 1440 };
  for (let i = 0; i < 8; i++) {
    const d = (now.day + i) % 7; const s = span(hours[d]);
    if (s && (i > 0 || now.min < s[0])) return { open: false, next: hours[d][0], inDays: i, day: d };
  }
  return { open: false };
}
const PART = { day: [720, 1020], evening: [1080, 1380], night: [1380, 1740] };
const RANGE = { free: [0, 0], b1: [0, 3000], b2: [3000, 7000], b3: [7000, 15000], b4: [15000, Infinity] };
export const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,]/g, ' ').replace(/\s+/g, ' ').trim();

// 'yes' — подходит; 'maybe' — подходит, но цена или график неизвестны; 'no' — не подходит.
export function match(p, f, now = cityNow(), catName = '') {
  if (f.cat && p.category !== f.cat && !p.extra_categories.includes(f.cat)) return 'no';
  if (f.q) { const hay = norm(`${p.name} ${p.address} ${catName} ${p.description}`); if (!norm(f.q).split(' ').every((w) => hay.includes(w))) return 'no'; }
  if (f.weather && f.weather !== 'any' && !p.weather.includes(f.weather)) return 'no';
  if (f.age && !p.ages.includes(f.age)) return 'no';
  if (f.group && !p.groups_fit.includes(f.group)) return 'no';
  if (f.tag === 'kids' ? p.kids !== 1 : f.tag && !p.tags.includes(f.tag)) return 'no';
  let r = 'yes';
  if (RANGE[f.budget]) {
    if (p.price_min === null) { if (p.price_max === 0) return 'no'; r = 'maybe'; } else {
      const [a, b] = RANGE[f.budget]; const hi = p.price_max ?? p.price_min;
      if (p.price_min > b || hi < a || (f.budget === 'free' && p.price_min > 0)) return 'no';
    }
  }
  if (f.time) {
    if (!p.hours) r = 'maybe';
    else if (f.time === 'now') { if (!openState(p.hours, now).open) return 'no'; } else {
      const s = span(p.hours[now.day]); const w = PART[f.time];
      if (!s || s[0] >= w[1] || s[1] <= w[0]) return 'no';
    }
  }
  return r;
}
export const isFree = (p) => p.price_min === 0 && p.price_max === 0;

// Погода Open-Meteo: адрес запроса и перевод ответа. Нужны и серверу, и версии для GitHub Pages.
export const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=49.8047&longitude=73.1094&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FAlmaty&forecast_days=3&wind_speed_unit=ms';
export function weatherOut(j) {
  const c = j.current;
  return {
    temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), code: c.weather_code, wind: Math.round(c.wind_speed_10m), day: !!c.is_day, time: c.time,
    daily: j.daily.time.map((t, i) => ({ date: t, code: j.daily.weather_code[i], max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]) })),
  };
}

export function weatherKind(w) {
  if (w.temp <= -10) return 'frost';
  if ((w.code >= 71 && w.code <= 77) || w.code === 85 || w.code === 86) return 'snow';
  if (w.code >= 51) return 'rain';
  if (w.code >= 45) return 'any';
  return w.temp < 0 ? 'snow' : 'sunny';
}
export function weatherText(code) {
  if (code === 0) return 'Ясно'; if (code <= 2) return 'Малооблачно'; if (code === 3) return 'Пасмурно'; if (code <= 48) return 'Туман';
  if (code <= 57) return 'Морось'; if (code <= 67) return 'Дождь'; if (code <= 77) return 'Снег'; if (code <= 82) return 'Ливень'; if (code <= 86) return 'Снегопад'; return 'Гроза';
}
export const ADVICE = {
  frost: ['Мороз: лучше под крышей', ['cinema', 'pool', 'games', 'food']], rain: ['Дождь: самое время для кино и боулинга', ['mall', 'cinema', 'games']],
  snow: ['Зимняя погода: каток, прогулка или горячий чай', ['rink', 'parks', 'food']], sunny: ['Хорошая погода: идём гулять', ['parks', 'sport', 'kids']], any: ['Погода не помеха', ['cinema', 'museum', 'food']],
};

// Что нарисовать в шапке главной: только по данным метеослужбы.
export function skyKind({ code }) {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code >= 58) return 'rain';
  if (code >= 45) return 'fog';
  if (code === 3) return 'cloudy';
  return code ? 'partly' : 'clear';
}
const CLOUD = '<svg viewBox="0 0 200 110"><path d="M48 100a34 34 0 0 1-3-68 50 50 0 0 1 95-6 37 37 0 0 1 12 74z"/></svg>';
const FLAKE = '<svg viewBox="0 0 24 24"><path d="M12 2v20M3.3 7l17.4 10M20.700 7L3.3 17M9.500 3.500L12 6l2.500-2.500M9.500 20.500L12 18l2.500 2.500M3.500 10.200l3.400-.9-.9-3.400M20.500 13.800l-3.400.9.9 3.400M20.500 10.200l-3.400-.9.9-3.400M3.500 13.800l3.400.9-.9 3.400"/></svg>';
export function skyHtml(w) {
  if (!w) return '';
  const k = skyKind(w); const r = (a, b) => (a + Math.random() * (b - a)).toFixed(2);
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const wet = { drizzle: 34, rain: 80, storm: 100 }[k]; const clouds = { partly: 2, cloudy: 6, snow: 3, drizzle: 4, rain: 5, storm: 6 }[k] || 0;
  let h = '';
  if (k === 'clear' || k === 'partly') h += w.day ? `<div class="sun"><svg viewBox="0 0 200 200">${many(12, (i) => `<path d="M100 8v26" transform="rotate(${i * 30} 100 100)"/>`)}</svg><i></i></div>` : `${many(40, () => `<i class="star" style="left:${r(0, 100)}%;top:${r(0, 75)}%;--s:${r(1.5, 3.5)}px;--t:${r(2.5, 6)}s;--d:-${r(0, 6)}s"></i>`)}<div class="moon"></div>`;
  h += many(clouds, (i) => `<div class="cloud" style="top:${r(-4, clouds > 3 ? 30 : 16)}%;--x:${Math.round((i + 0.4) * 100 / clouds)}%;--s:${r(170, 330)}px;--t:${r(16, 30)}s;--d:-${r(0, 30)}s">${CLOUD}</div>`);
  if (k === 'fog') h += many(5, (i) => `<div class="mist" style="top:${i * 20}%;--t:${r(14, 24)}s;--d:-${r(0, 20)}s"></div>`);
  if (k === 'snow') h += many(64, (i) => `<div class="drop flake" style="left:${r(0, 100)}%;--y:${r(0, 100)};--s:${i % 3 ? r(4, 8) : r(14, 26)}px;--t:${r(8, 17)}s;--d:-${r(0, 17)}s;--w:${r(-50, 50)}px;--o:${r(0.5, 0.95)}">${i % 3 ? '<i></i>' : FLAKE}</div>`);
  if (wet) h += many(wet, () => `<div class="drop rain" style="left:${r(0, 112)}%;--y:${r(0, 100)};--s:${k === 'drizzle' ? r(8, 14) : r(16, 32)}px;--t:${k === 'drizzle' ? r(1.3, 2) : r(0.65, 1.1)}s;--d:-${r(0, 2)}s;--o:${r(0.35, 0.75)}"><i></i></div>`);
  if (k === 'storm') h += '<div class="flash"></div>';
  return `<div class="sky ${k}" aria-hidden="true">${h}</div>`;
}

// ───────── Общий поиск по сайту ─────────
const STOP = new Set('в на и с у к по где куда для или ул пр мкр сходить пойти найти караганда караганде караганды'.split(' '));
const SYN = { каток: 'катки', коньки: 'катки', музей: 'музеи', ресторан: 'рестораны', клуб: 'клубы', цена: 'тариф', вайфай: 'интернет', wifi: 'интернет', дети: 'детские', ребенок: 'детские', ребенком: 'детские', детьми: 'детские', бассейн: 'бассейны', аквапарк: 'бассейны', сауна: 'сауны', баня: 'сауны', спектакль: 'театры', поесть: 'кафе', еда: 'кафе', погулять: 'прогулки', шопинг: 'торговые', тц: 'торговые', трц: 'торговые', казактелеком: 'казахтелеком' };
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`"; const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const layout = (s) => [...s.toLowerCase()].map((c) => (EN.includes(c) ? RU[EN.indexOf(c)] : c)).join(''); // «rbyj» → «кино»
const stem = (w) => (w.length > 4 ? w.replace(/(ами|ями|ого|ему|ой|ый|ая|ое|ые|ий|ов|ев|ам|ах|ом|ем|[аеиоуыэюяйь])$/, '') : w);
function near(a, b) { // отличие не больше чем в одной букве
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
function wordScore(w, title, rest) {
  const s = stem(w); const tw = title.split(' ');
  if (tw.includes(w)) return 100; if (tw.some((x) => x.startsWith(s))) return 80; if (s.length > 2 && title.includes(s)) return 50;
  if (rest.split(' ').some((x) => x.startsWith(s))) return 30; if (s.length > 2 && rest.includes(s)) return 20;
  if (w.length > 4 && tw.some((x) => near(w, x))) return 10; if (w.length > 4 && rest.split(' ').some((x) => near(w, x))) return 5;
  return 0;
}
// items: [{ title, text, ... }]. Каждое слово запроса должно найтись.
export function searchItems(items, query) {
  const run = (q) => {
    const all = norm(q).split(/[^\p{L}\p{N}+]+/u).filter(Boolean); const useful = all.filter((w) => !STOP.has(w)); const words = useful.length ? useful : all;
    if (!words.length) return [];
    return items.map((it) => {
      const title = norm(it.title); const rest = norm(it.text); let score = title.startsWith(norm(q)) ? 60 : 0;
      for (const w of words) { const x = Math.max(wordScore(w, title, rest), SYN[w] ? wordScore(SYN[w], title, rest) - 5 : 0); if (x <= 0) return null; score += x; }
      return { ...it, score: score + (it.boost || 0) };
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'ru'));
  };
  const r = run(query);
  return r.length || !/[a-z]/i.test(query) ? r : run(layout(query));
}