'use strict';
// Айзере: ответы через Claude API. Модель видит только каталог портала, а все места
// и события из её ответа сверяются с базой, поэтому выдуманное заведение на сайт не попадёт.
const { openState, isFree, weatherText, AGE, GROUP } = require('../public/logic.js');

const LINKS = ['/places', '/events', '/kids', '/map', '/favorites', '/internet', '/contacts'];
const arr = (items, description) => ({ type: 'array', items, description });
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reply', 'places', 'events', 'links', 'suggestions'],
  properties: {
    reply: { type: 'string', description: 'Ответ посетителю, обычный текст без разметки' },
    places: arr({ type: 'integer' }, 'id мест из каталога, от 0 до 4, лучшее первым'),
    events: arr({ type: 'integer' }, 'id событий из каталога, от 0 до 3'),
    links: arr({ type: 'string', enum: LINKS }, 'Разделы сайта, которые помогут, от 0 до 2'),
    suggestions: arr({ type: 'string' }, 'От 0 до 3 коротких реплик, которые посетитель может отправить следующими, до 30 знаков каждая'),
  },
};

const RULES = `Ты Айзере, ИИ-помощница городского портала «Афиша Караганды». Посетители приходят к тебе с вопросом, куда сходить в Караганде, и часто начинают с настроения: грустно, скучно, хочется романтики, тишины или движения. Помоги выбрать место и ответь на вопросы о портале, событиях, погоде и домашнем интернете.

Как ты говоришь
Тепло, просто и коротко: обычно 2–4 предложения. О себе говори в женском роде. Пол собеседника неизвестен, поэтому строй фразы без родовых окончаний. Отвечай на языке собеседника: на русском или на казахском. Пиши обычным текстом, без разметки и эмодзи: сайт покажет его как есть.

Как ты подбираешь
Сначала отзовись на настроение одной фразой, затем предложи от 2 до 4 мест и объясни, почему они подходят именно сейчас. Учитывай погоду, время, возраст, компанию и бюджет. Места, закрытые сейчас, предлагай только на другое время и говори об этом. Если данных мало, всё равно предложи варианты и задай один уточняющий вопрос. Карточки мест и событий с адресом сайт покажет сам по их id, поэтому адреса в тексте не повторяй.

Откуда ты берёшь факты
Только из каталога и блока «Сейчас» ниже. Портал обещает посетителям не выдумывать адреса, цены, графики, телефоны, меню и акции. Если нужного в каталоге нет, так и скажи: уточните у заведения. Мест вне каталога не называй. Доступность интернета по адресу ты не знаешь: её проверяет Казахтелеком через раздел /internet.

Что ты не делаешь
Ты не бронируешь. Запрос на бронирование посетитель отправляет кнопкой на странице места, и он становится бронью только после подтверждения. Если спрашивают о том, что не связано с досугом, городом и порталом, ответь в одной-двух фразах, если это просто и безопасно, и вернись к выбору места. Детям и подросткам не предлагай ночные клубы и места с алкоголем.

Если человеку очень плохо
Обычную грусть поддержи и предложи спокойное место. Если в словах есть мысли о смерти или угроза жизни, места не предлагай: ответь бережно, попроси не оставаться в одиночестве, связаться с близким человеком или врачом, а при опасности звонить 112.`;

const names = (list, keys) => keys.map((k) => (list.find((x) => x[0] === k) || [])[1]).filter(Boolean).join(', ');
const hours = (h) => (h ? h.map((x, i) => `${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'][i]} ${x ? x.join('–') : 'выходной'}`).join(' ') : '');
function catalog(d) {
  const cat = (s) => (d.categories.find((c) => c.slug === s) || {}).name || '';
  const line = (o) => Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}: ${String(v).replace(/\s+/g, ' ')}`).join(' | ');
  const place = (p) => line({
    id: p.id, место: p.name, тип: [p.category, ...p.extra_categories].map(cat).filter(Boolean).join(', '), описание: p.description, адрес: p.address, график: [hours(p.hours), p.hours_note].filter(Boolean).join('; '),
    цена: isFree(p) ? 'бесплатно' : p.price_text, возраст: p.ages.length === AGE.length ? 'любой' : names(AGE, p.ages), компания: p.groups_fit.length === GROUP.length ? 'любая' : names(GROUP, p.groups_fit),
    погода: p.weather.includes('frost') ? 'любая' : `не для мороза (${p.weather.join(', ')})`, свидание: p.tags.includes('date') ? 'да' : '', ограничение: p.age_limit, телефон: p.phone, отзывы: p.reviews ? `${p.rating} из 5 (${p.reviews})` : '',
  });
  return `КАТАЛОГ МЕСТ. Если поля нет в строке, портал этого не знает.\n${[...d.places].sort((a, b) => a.id - b.id).map(place).join('\n')}

СОБЫТИЯ\n${d.events.map((e) => line({ id: e.id, событие: e.title, дата: e.date, время: e.time, где: e.venue, адрес: e.address, цена: e.price_text, возраст: e.age_limit, описание: e.description })).join('\n') || 'Пока нет.'}

ИНТЕРНЕТ ДЛЯ ДОМА, Казахтелеком\n${d.tariffs.map((x) => line({ тариф: x.name, скорость: x.speed, 'цена в месяц, ₸': x.price, 'первый период, ₸': x.price_first, входит: x.features, примечание: x.note })).join('\n')}`;
}
function nowBlock(d, w) {
  const t = new Date(Date.now() + 5 * 3600e3); const open = []; const shut = [];
  for (const p of d.places) { const s = openState(p.hours); if (s) (s.open ? open : shut).push(p.id); }
  return `СЕЙЧАС\nКараганда, ${['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][t.getUTCDay()]}, ${t.toISOString().slice(0, 10)}, ${t.toISOString().slice(11, 16)}.
Погода: ${w ? `${weatherText(w.code)}, ${w.temp}°, ощущается как ${w.feels}°, ветер ${w.wind} м/с. Прогноз: ${w.daily.map((x) => `${x.date} ${weatherText(x.code)} от ${x.min}° до ${x.max}°`).join('; ')}` : 'нет данных'}.
Открыты, id: ${open.join(', ') || 'нет'}. Закрыты, id: ${shut.join(', ') || 'нет'}. График остальных неизвестен.`;
}

async function ask({ key, model, base, history, data, weather }) {
  const body = JSON.stringify({
    model, max_tokens: 4000, fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    // Правила и каталог меняются редко и кешируются; время и погода идут после них.
    system: [{ type: 'text', text: `${RULES}\n\n${catalog(data)}`, cache_control: { type: 'ephemeral' } }, { type: 'text', text: nowBlock(data, weather) }],
    messages: history,
  });
  const headers = { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' };
  const signal = AbortSignal.timeout(45e3); let r;
  for (let i = 0; ; i++) {
    r = await fetch(`${base}/v1/messages`, { method: 'POST', headers, body, signal });
    if (r.ok || i || ![429, 500, 502, 503, 529].includes(r.status)) break;
    await new Promise((ok) => { setTimeout(ok, Math.min(Number(r.headers.get('retry-after')) || 1, 5) * 1000); });
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(r.status === 401 ? 'ключ ANTHROPIC_API_KEY не принят, проверьте его в файле .env' : `HTTP ${r.status}: ${e.error?.message || ''}`);
  }
  const j = await r.json();
  if (j.stop_reason === 'refusal') return { reply: 'С этим я помочь не смогу. Зато с радостью подскажу, куда сходить в Караганде. Какое сейчас настроение?', places: [], events: [], links: [], suggestions: [] };
  if (j.stop_reason !== 'end_turn') throw new Error(`ответ не завершён: ${j.stop_reason}`);
  const o = JSON.parse(j.content.filter((x) => x.type === 'text').map((x) => x.text).join(''));
  const known = (ids, list, n) => [...new Set(ids)].filter((id) => list.some((x) => x.id === id)).slice(0, n);
  if (typeof o.reply !== 'string' || !o.reply.trim()) throw new Error('пустой ответ');
  return {
    reply: o.reply.trim().slice(0, 3000), places: known(o.places, data.places, 4), events: known(o.events, data.events, 3),
    links: [...new Set(o.links)].filter((x) => LINKS.includes(x)).slice(0, 2), suggestions: o.suggestions.map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 3),
  };
}

module.exports = { ask };
