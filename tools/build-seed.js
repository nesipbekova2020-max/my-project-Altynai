'use strict';
// Собирает server/seed.json из выгрузки OpenStreetMap (data-src/osm.json) и списка ниже.
// Факты (координаты, часы, телефоны) берутся из источника как есть; чего в источнике нет — остаётся пустым.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const osm = new Map(read('data-src/osm.json').elements.map((e) => [e.type[0] + e.id, e]));
const credits = read('data-src/photo-credits.json');

const categories = [
  ['cinema', 'Кинотеатры', 'Кинотеатрлар', 'film', '#6a35ff'], ['food', 'Кафе и рестораны', 'Кафе мен мейрамханалар', 'cup', '#e0186c'],
  ['games', 'Игровые центры', 'Ойын орталықтары', 'gamepad', '#0b8f7a'], ['karaoke', 'Караоке', 'Караоке', 'mic', '#c2261f'],
  ['club', 'Ночные клубы', 'Түнгі клубтар', 'disc', '#3b1c9c'], ['theatre', 'Театры', 'Театрлар', 'mask', '#a0268f'],
  ['circus', 'Цирк', 'Цирк', 'tent', '#d4570a'], ['pool', 'Бассейны', 'Бассейндер', 'waves', '#0a78c2'],
  ['spa', 'Спа и сауны', 'Спа және сауналар', 'steam', '#9a5b13'], ['rink', 'Катки', 'Мұз айдындары', 'skate', '#2f6fd6'],
  ['parks', 'Парки и прогулки', 'Саябақтар мен серуен', 'tree', '#25803a'], ['kids', 'Детские развлечения', 'Балаларға арналған', 'balloon', '#d6248a'],
  ['concerts', 'Концерты и мероприятия', 'Концерттер мен іс-шаралар', 'ticket', '#7a1fd1'], ['museum', 'Музеи', 'Мұражайлар', 'museum', '#6b5a2b'],
  ['sport', 'Спорт', 'Спорт', 'ball', '#1f7f8c'], ['mall', 'Торговые центры', 'Сауда орталықтары', 'bag', '#5a4b8a'],
].map(([slug, name, name_kk, icon, color], i) => ({ slug, name, name_kk, icon, color, sort: (i + 1) * 10 }));

// Подбор «кому подходит» — редакционные метки по типу места, не сведения от заведения.
const ANY = ['sunny', 'rain', 'snow', 'frost'];
const A = ['a0', 'a4', 'a7', 'a13', 'a18', 'a26', 'a46', 'a60'];
const G = ['solo', 'duo', 'family', 'g3', 'g6', 'big'];
const D = {
  cinema: [A.slice(1), G, ANY, 1, ['date', 'group']], food: [A.slice(1), G, ANY, null, ['date', 'group']],
  games: [A.slice(2, 7), ['duo', 'family', 'g3', 'g6', 'big'], ANY, 1, ['group']], karaoke: [A.slice(4, 7), ['duo', 'g3', 'g6', 'big'], ANY, 0, ['group']],
  club: [A.slice(4, 6), ['duo', 'g3', 'g6', 'big'], ANY, 0, ['group']], theatre: [A.slice(2), G.slice(0, 4), ANY, 1, ['date']],
  circus: [A.slice(1), G, ANY, 1, []], pool: [A.slice(1), G.slice(0, 5), ANY, 1, []], spa: [A.slice(4), ['duo', 'g3', 'g6'], ANY, 0, ['group']],
  rink: [A.slice(1, 7), G, ANY, 1, ['date', 'group']], parks: [A, G, ['sunny', 'snow'], 1, ['date', 'free']], kids: [A.slice(0, 3), ['family', 'g6', 'big'], ANY, 1, []],
  concerts: [A.slice(3), G, ANY, null, ['date', 'group']], museum: [A.slice(2), G.slice(0, 5), ANY, 1, ['date']], sport: [A.slice(2, 7), G, ANY, 1, []], mall: [A, G, ANY, 1, []],
};
const FREE = { price_text: 'Вход свободный', price_min: 0, price_max: 0 };
const CAT = { source: 'Открытые справочники', source_url: 'https://2gis.kz/karaganda', source_date: '' };
const CINE = { website: 'https://krgcinema.kz/ru', phone: '+7 7212 77 07 11', source: 'Сайт кинотеатра', source_url: 'https://krgcinema.kz/ru', source_date: '2026-12-19' };

// [код OSM или '', название, категория, уточнения]
const list = [
  ['n695791493', 'Sary Arka Cinema (Юго-Восток)', 'cinema', { address: 'пр. Строителей, 6', ...CINE, featured: 1 }],
  ['n1998345384', 'Sary Arka Cinema (Майкудук)', 'cinema', { address: '15-й мкр., 27А', ...CINE }],
  ['w1533610452', 'Kinoplexx City Mall', 'cinema', { address: 'пр. Бухар-жырау, 59/2, ТРЦ City Mall, 3 этаж', photo: 'citymall', ...CAT, featured: 1 }],
  ['w54417224', 'Kinoplexx Таир', 'cinema', { address: 'ул. Космонавтов, ст1/29, ТРЦ «Таир»', ...CAT }],
  ['w54420309', 'Кинотеатр «Ленина 3D»', 'cinema', { address: 'ул. Абая, 61/1', photo: 'lenin' }],

  ...[['n680078453', 'Карагандинец'], ['n688843735', 'Прованс'], ['n736132440', 'Pallermo'], ['w53436655', 'Life Garden'], ['n10108011167', 'Lanzhou'], ['n14073541848', 'Napo Pizza'],
    ['n14042199974', 'Doner Love'], ['n14081011938', 'Чайка'], ['n7861180885', 'Ақ Сарай'], ['n10064384667', 'Del Papa'], ['w1328242532', 'Turan-El', { address: '' }], ['n10575945413', 'Тапчан'],
    ['n11054461211', 'Столовая «Асай»'], ['w428697148', 'Кымызхана'], ['w54049106', "I'm"], ['w1533610454', 'KFC в City Mall', { address: 'пр. Бухар-жырау, 59/2, ТРЦ City Mall' }],
    ['n5733414321', 'Мята Fusion'], ['n11443113043', 'ЧебурекМи'], ['n6371770486', 'Чайхана'], ['n13027946102', 'Ricé'], ['n13074390901', 'Точка чебуреков'], ['n13273470648', 'Toi Grand'],
    ['w110971439', 'Каркаралы'], ['w987907525', 'Столовка'], ['w1034791243', 'Korean Town'], ['n765135632', 'Наири'], ['n12656752648', "I'm Cafe"], ['n14086616933', 'DD Coffee'],
    ['n6669822287', 'Tri Samuraya'], ['n4826846349', 'Blanco Coffee'], ['w1412811312', 'Two Brothers Burgers'], ['w1533610453', 'Бургер Кинг в City Mall', { address: 'пр. Бухар-жырау, 59/2, ТРЦ City Mall' }],
  ].map(([id, n, o]) => [id, n, 'food', o || {}]),
  ...[['n11051178209', 'Лондонъ'], ['w1328366903', 'Old School'], ['n1289303304', 'Forposter Brewery'], ['n1427602615', 'Лаунж-бар «Угли=Угли»']]
    .map(([id, n]) => [id, n, 'food', { website: '', ages: A.slice(4, 7), groups_fit: ['duo', 'g3', 'g6', 'big'], kids: 0 }]),

  ['n10824200762', 'Warpoint', 'games', { description: 'Арена виртуальной реальности для командной игры.', featured: 1 }],
  ['', 'Boomer', 'games', { address: 'пр. Строителей, 28', description: 'Боулинг-центр.', ...CAT }],
  ['', 'BonBon', 'games', { address: 'мкр. Восток-5, 24/1', description: 'Детский боулинг.', extra_categories: ['kids'], ages: A.slice(1, 4), ...CAT }],
  ['', 'Boxing Story', 'karaoke', { address: '19-й мкр., 43/2', ...CAT }], ['', 'Chocolate', 'karaoke', { address: '19-й мкр., 49/1', description: 'Кафе-караоке.', ...CAT }],
  ['', 'Aurora', 'karaoke', { address: 'ул. Садоводов, 3/2', description: 'Караоке-кафе.', ...CAT }],
  ['n984751138', 'Klondike', 'club', { phone: '+7 7212 56 08 90' }], ['n1282397650', 'Petroleum Club', 'club', {}],

  ['w53279669', 'Театр имени Станиславского', 'theatre', { address: 'пр. Нурсултана Назарбаева, 19/1', description: 'Областной русский драматический театр.', photo: 'stanislavsky', featured: 1 }],
  ['r21041558', 'Казахский драматический театр имени Сакена Сейфуллина', 'theatre', { website: '', photo: 'seifullin', featured: 1 }],
  ['', 'Театр музыкальной комедии', 'theatre', { photo: 'muzcomedy', description: 'Музыкальные спектакли и детские постановки.', source: 'Сайт акимата Карагандинской области', source_url: 'https://www.gov.kz/memleket/entities/karaganda/press/news/details/1129942' }],
  ['w1533602342', 'Карагандинский цирк', 'circus', { address: 'ул. Комиссарова, 45', photo: 'circus', extra_categories: ['kids'], featured: 1 }],
  ['n4209148099', 'Аквапарк «Дельфин»', 'pool', { extra_categories: ['kids'], featured: 1 }],
  ['n6015476487', 'Kedr Monsha', 'spa', {}], ['n1383419794', 'Respekt', 'spa', {}], ['n1383405833', 'Сауна «Гульдер»', 'spa', {}],

  ['n828843608', 'Ледовый дворец «Акжолтай»', 'rink', { address: 'пр. Бухар-жырау, 53а', photo: 'akzholtay', extra_categories: ['sport'] }],
  ['w215516722', 'Караганды-Арена', 'rink', { address: 'пр. Республики, 13', photo: 'arena', description: 'Крытый ледовый дворец. В справочнике указаны массовые катания и прокат коньков.', extra_categories: ['sport'], featured: 1 }],
  ['', 'Doszhan Sport', 'rink', { address: 'пр. Республики, 15/3', description: 'Крытый каток. В справочнике указаны массовые катания и прокат коньков.', extra_categories: ['sport'], source: '2ГИС', source_url: 'https://2gis.kz/karaganda/firm/70000001032453188' }],

  ['w71245565', 'Центральный парк', 'parks', { photo: 'park', description: 'Главный парк города с озером и аллеями. Аттракционы оплачиваются отдельно.', ...FREE, extra_categories: ['kids'], featured: 1 }],
  ['w157743588', 'Этнопарк', 'parks', { photo: 'ethnopark', description: 'Этнопарк имени 10-летия Независимости Казахстана.', ...FREE, featured: 1 }],
  ['w54044279', 'Парк Победы', 'parks', FREE], ['w490481894', 'Вечный огонь', 'parks', FREE], ['w81674512', 'Парк имени 50-летия Казахстана', 'parks', FREE],
  ['w94999921', 'Сквер памяти жертв политических репрессий', 'parks', { ...FREE, ages: A.slice(3), tags: ['free'] }],
  ['w112966009', 'Ботанический сад', 'parks', { tags: ['date'] }],
  ['', 'Бульвар Мира', 'parks', { photo: 'boulevard', ...FREE, geo: 'бульвар Мира, Караганда', source: 'Wikimedia Commons' }],
  ['', 'Площадь Независимости', 'parks', { photo: 'independence', ...FREE, geo: 'площадь Независимости', source: 'Wikimedia Commons' }],
  ['', 'Фёдоровское водохранилище', 'parks', { photo: 'fedorovka', ...FREE, weather: ['sunny'], geo: 'Фёдоровское водохранилище, Караганда', source: 'Wikimedia Commons' }],

  ['n10575864221', 'Bala Park', 'kids', { featured: 1 }], ['', 'Big Bala Park', 'kids', { address: 'пр. Строителей, 35', ...CAT }], ['', 'Kids Park', 'kids', { address: 'пр. Строителей, 35/2', ...CAT }],
  ['', 'Прыг-скок', 'kids', { address: 'ул. Гапеева, 12/1', description: 'Батутный центр.', ages: A.slice(1, 4), ...CAT }], ['', 'Bounce', 'kids', { address: 'ул. Гоголя, 43', description: 'Батутный парк.', ages: A.slice(1, 5), ...CAT }],
  ['w112966034', 'Карагандинский зоопарк', 'kids', { photo: 'zoo', ages: A, groups_fit: G, weather: ['sunny'], extra_categories: ['parks'], featured: 1 }],
  ['', 'Детская железная дорога', 'kids', { photo: 'railway', weather: ['sunny'], ages: A, description: 'Узкоколейная детская дорога. Работает сезонно.', extra_categories: ['parks'], geo: 'детская железная дорога, Караганда', source: 'Wikimedia Commons' }],

  ['', 'Дворец культуры горняков', 'concerts', { address: 'пр. Бухар-жырау, 32', lat: 49.8094586, lng: 73.0840354, photo: 'gornyakinight', source: 'OpenStreetMap', source_url: 'https://www.openstreetmap.org/node/984747882', featured: 1 }],
  ['w53841097', 'Шалқым', 'concerts', {}], ['', 'Dostar Alem Karaganda', 'concerts', { address: 'пр. Строителей, 28', source: 'Sxodim.com', source_url: 'https://sxodim.com/karaganda' }],
  ['w53369556', 'Экомузей', 'museum', { address: 'пр. Бухар-жырау, 47', featured: 1 }],
  ['n1013648966', 'Областной историко-краеведческий музей', 'museum', { address: 'ул. Ерубаева, 38' }],
  ['w85204366', 'Стадион «Шахтёр»', 'sport', { photo: 'stadium', weather: ['sunny'], description: 'Домашняя арена футбольного клуба «Шахтёр».' }],
  ['w215516723', 'Теннисный центр', 'sport', { address: 'пр. Республики, 11/1', photo: 'tennis' }],
  ['n757166643', 'Спорткомбинат имени Нуркена Абдирова', 'sport', { photo: 'sportkombinat' }], ['w1548299366', 'Nomad Arena', 'sport', {}],
  ['w1533610452', 'City Mall', 'mall', { address: 'пр. Бухар-жырау, 59/2', photo: 'citymall', extra_categories: [] }], ['w54417224', 'ТРЦ «Таир»', 'mall', { address: 'ул. Космонавтов, ст1/29', photo: 'tair' }],
  ['n738465926', 'ТД «Абзал»', 'mall', { photo: 'abzal' }], ['n765664755', 'ЦУМ', 'mall', { photo: 'cum' }], ['w727843961', 'Global City', 'mall', { address: '' }], ['w96597298', 'Умай', 'mall', {}],
];

// Год съёмки — из описаний на Wikimedia Commons.
const YEAR = { circus: 2006, lenin: 2006, citymall: 2006, tair: 2014, abzal: 2006, cum: 2002, park: 2022, ethnopark: 2022, zoo: 2006, akzholtay: 2006, arena: 2012, stadium: 2012, tennis: 2013, sportkombinat: 2006, seifullin: 2008, stanislavsky: 2014, muzcomedy: 2011, gornyakinight: 2013, boulevard: 2013, independence: 2014, railway: 2022, fedorovka: 2017 };
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
function hours(s) {
  if (!s) return null;
  if (s === '24/7') return DAYS.map(() => ['00:00', '24:00']);
  const out = Array(7).fill(null); let any = false;
  for (const rule of s.split(';').map((x) => x.trim()).filter(Boolean)) {
    const m = rule.match(/^(?:((?:PH|[A-Z][a-z](?:-[A-Z][a-z])?)(?:,\s*(?:PH|[A-Z][a-z](?:-[A-Z][a-z])?))*)\s+)?(\d\d:\d\d)-(\d\d:\d\d)$/);
    if (!m) return null;
    any = true;
    const days = new Set();
    for (const d of (m[1] || 'Mo-Su').split(',').map((x) => x.trim())) {
      if (d === 'PH') continue;
      const [a, b] = d.split('-').map((x) => DAYS.indexOf(x));
      for (let i = a; ; i = (i + 1) % 7) { days.add(i); if (b === undefined || i === b) break; }
    }
    days.forEach((i) => { out[i] = [m[2], m[3]]; });
  }
  return any ? out : null;
}
const phone = (p) => {
  const n = String(p || '').split(/[;,]/)[0].replace(/\D/g, '').replace(/^8(?=\d{10}$)/, '7');
  if (/^77212\d{6}$/.test(n)) return `+7 7212 ${n.slice(5, 7)} ${n.slice(7, 9)} ${n.slice(9)}`;
  return n.length === 11 && n[0] === '7' ? `+7 ${n.slice(1, 4)} ${n.slice(4, 7)} ${n.slice(7, 9)} ${n.slice(9)}` : '';
};
const addr = (t) => {
  if (!t['addr:street'] || !t['addr:housenumber']) return '';
  let s = t['addr:street'].trim().replace(/Нурсултана /, '');
  s = s.replace(/^проспект /i, 'пр. ').replace(/^улица /i, 'ул. ').replace(/^(.+) улица$/i, 'ул. $1');
  if (!/^(пр|ул)\./.test(s) && !/учётный|мкр/.test(s)) s = `ул. ${s}`;
  return `${s}, ${t['addr:housenumber'].trim()}`;
};

async function geocode(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=72.95,49.98,73.30,49.70&bounded=1&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'city-guide-import/1.0' } });
  await new Promise((ok) => { setTimeout(ok, 1100); });
  const j = await r.json();
  return j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : {};
}

(async () => {
  const places = [];
  for (const [id, name, category, over] of list) {
    const { photo, geo, ...o } = over;
    const e = id ? osm.get(id) : null;
    if (id && !e) throw new Error(`Нет в выгрузке: ${id} ${name}`);
    const t = e?.tags || {};
    let site = t.website || t['contact:website'] || t['contact:instagram'] || '';
    if (site && !/^https?:/.test(site)) site = `https://${site}`;
    if (/cafe_berkut|docs\.google/.test(site)) site = '';
    const insta = /instagram\.com/.test(site);
    const [ages, groups_fit, weather, kids, tags] = D[category];
    const p = {
      name, category, address: addr(t), lat: e ? e.lat ?? e.center.lat : null, lng: e ? e.lon ?? e.center.lon : null, hours: hours(t.opening_hours),
      phone: phone(t.phone || t['contact:phone']), website: insta ? '' : site, instagram: insta ? site : '', kids, ages, groups_fit, weather, tags, extra_categories: [], featured: 0, description: '',
      source: e ? 'OpenStreetMap' : '', source_url: e ? `https://www.openstreetmap.org/${e.type}/${e.id}` : '', source_date: e ? e.timestamp.slice(0, 10) : '',
      ...(geo ? await geocode(geo) : {}), ...o,
    };
    if (photo) {
      const c = credits[photo]; const y = YEAR[photo];
      Object.assign(p, { photo: c.file, photo_credit: `${c.author.replace(/^Photographed by /, '').replace(/^(User|Участник):/, '')}, ${c.license}, Wikimedia Commons${y ? `, ${y}` : ''}`, photo_source: c.source });
    }
    for (const k of ['hours', 'ages', 'groups_fit', 'weather', 'tags', 'extra_categories']) p[k] = p[k] === null ? null : JSON.stringify(p[k]);
    places.push(p);
  }
  const SX = 'https://sxodim.com/karaganda/event/';
  const events = [
    { title: 'Новогодний концерт Tynda Music', kind: 'Концерт', date: '2026-12-26', time: '18:30', venue: 'Дворец культуры горняков', place: 'Дворец культуры горняков', address: 'пр. Бухар-жырау, 32', price_text: 'от 7 000 ₸', price_min: 7000, description: 'Новогодняя программа камерного оркестра.', url: `${SX}novogodniy-koncert-ot-tyndamusic-v-karagande` },
    { title: 'Новогодний стендап-концерт', kind: 'Стендап', date: '2027-01-03', time: '19:00', venue: 'Dostar Alem Karaganda', place: 'Dostar Alem Karaganda', address: 'пр. Строителей, 28', price_text: 'от 7 000 ₸', price_min: 7000, age_limit: '18+', description: 'Сборный концерт комиков.', url: `${SX}novogodniy-stendap-koncert-v-karagande-3-yanvarya` },
    { title: 'Disco Legends от Tynda Music', kind: 'Концерт', date: '2027-01-10', time: '18:30', venue: 'Дворец культуры горняков', place: 'Дворец культуры горняков', address: 'пр. Бухар-жырау, 32', price_text: 'от 10 000 ₸', price_min: 10000, description: 'Хиты школьных дискотек в живом исполнении.', url: `${SX}koncert-disco-legends-ot-tynda-music-v-karagande` },
    { title: 'Стендап Славы Никифорова', kind: 'Стендап', date: '2027-01-16', time: '19:30', venue: 'Ресторан Old Money', address: 'ул. Таттимбета, 10/8', price_text: 'от 10 000 ₸', price_min: 10000, description: 'Новогодний концерт казахстанского комика.', url: `${SX}novogodniy-stendap-koncert-slavy-nikiforova-v-karagande` },
  ].map((e) => ({ ...e, source: 'Sxodim.com' }));

  const NET = 'https://telecom.kz/ru/common/internet'; const ID = 'https://telecom.kz/ru/common/idnet';
  const tariffs = [
    ['Keremet TV', 'bundle', 'до 300 Мбит/с', 8999, 4500, '150 телеканалов\n9 онлайн-кинотеатров\nПодписка Family', NET], ['Keremet Mobile', 'bundle', 'до 500 Мбит/с', 9999, 5000, 'Мобильная связь: 60 ГБ, 300 минут на другие сети\nTV+ для каждой SIM-карты\nПодписка Family', NET],
    ['Bereket', 'bundle', 'до 500 Мбит/с', 12999, 6500, '150 телеканалов\n11 онлайн-кинотеатров\nМобильная связь: 2 или 4 SIM, 60 ГБ, 250 минут\nПодписка Family', NET],
    ['Интернет 100', 'internet', 'до 100 Мбит/с', 5799, null, '', ID], ['Интернет 200', 'internet', 'до 200 Мбит/с', 7999, null, '', ID], ['Интернет 500', 'internet', 'до 500 Мбит/с', 9999, null, '', ID], ['Интернет 1000', 'internet', 'до 1000 Мбит/с', 20611, null, '', ID],
    ['Домашний', 'internet', '', 4142, null, 'Скорость указана в условиях контракта на telecom.kz', ID], ['Социальный', 'internet', '', 3624, null, 'Льготный тариф\nИнтернет и домашний телефон', ID],
  ].map(([name, kind, speed, price, price_first, features, url], i) => ({ name, kind, technology: kind === 'bundle' ? 'Оптика (FTTH)' : '', speed, price, price_first, features, url, sort: (i + 1) * 10 }));

  const settings = {
    contact_email: '', contact_phone: '', contact_instagram: '', contact_telegram: '', kk_enabled: '',
    internet_title: 'Подключи интернет для дома', internet_text: 'Сравните тарифы Казахтелекома, проверьте адрес и оставьте заявку на официальном сайте.',
    internet_terms: 'Подключение доступно при наличии технической возможности по вашему адресу.\nПакеты с телевидением и мобильной связью можно взять с контрактом на 3 года, который фиксирует цену, или без контракта.\nНовым абонентам на пакеты действует скидка 50% на первый месяц.\nАренда оборудования в абонентскую плату не входит.\nСкорость указана предельная.',
    internet_equipment: 'Для оптики нужен ONT-модем. Его можно арендовать у Казахтелекома за 414 ₸ в месяц.\nНовый ONT-модем можно купить за 47 500 ₸, тогда аренда не начисляется.\nПодойдёт и своё устройство, если оно совместимо с сетью. Совместимость уточняйте по номеру 160.\nПри переезде купленный модем может не подойти к станции по новому адресу.',
    internet_checked: '2026-12-19', internet_source: NET, internet_check_url: 'https://telecom.kz/ru/technical-check', internet_connect_url: NET,
  };
  fs.writeFileSync(path.join(root, 'server/seed.json'), JSON.stringify({ categories, places, events, tariffs, settings }, null, 1));
  const used = new Set(places.map((p) => p.photo).filter(Boolean)); used.add('/photos/avenue.jpg'); used.add('/photos/parknight.jpg');
  for (const f of fs.readdirSync(path.join(root, 'public/photos'))) if (!used.has(`/photos/${f}`)) fs.rmSync(path.join(root, 'public/photos', f));
  console.log('Мест:', places.length, '| с фото:', places.filter((p) => p.photo).length, '| с графиком:', places.filter((p) => p.hours).length, '| без точки на карте:', places.filter((p) => !p.lat).map((p) => p.name).join(', '));
  console.log(places.filter((p) => p.category === 'food').map((p) => `${p.name} | ${p.address} | ${p.phone} | ${p.hours ? 'ч' : ''}`).join('\n'));
})();
