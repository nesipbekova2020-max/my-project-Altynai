'use strict';
// База данных: SQLite, встроенный в Node.js. Внешних пакетов нет.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'afisha.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 4000;

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, name_kk TEXT DEFAULT '',
  icon TEXT DEFAULT 'star', color TEXT DEFAULT '#6a35ff', sort INTEGER DEFAULT 100, visible INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
  extra_categories TEXT DEFAULT '[]', description TEXT DEFAULT '', address TEXT DEFAULT '',
  lat REAL, lng REAL, hours TEXT, hours_note TEXT DEFAULT '', price_text TEXT DEFAULT '',
  price_min INTEGER, price_max INTEGER, payment TEXT DEFAULT '', age_limit TEXT DEFAULT '', kids INTEGER,
  phone TEXT DEFAULT '', website TEXT DEFAULT '', instagram TEXT DEFAULT '',
  photo TEXT DEFAULT '', photo_credit TEXT DEFAULT '', photo_source TEXT DEFAULT '',
  ages TEXT DEFAULT '[]', groups_fit TEXT DEFAULT '[]', weather TEXT DEFAULT '[]', tags TEXT DEFAULT '[]',
  featured INTEGER DEFAULT 0, published INTEGER DEFAULT 1,
  source TEXT DEFAULT '', source_url TEXT DEFAULT '', source_date TEXT DEFAULT '',
  booking_webhook TEXT DEFAULT '', wants INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT DEFAULT '', date TEXT NOT NULL, time TEXT DEFAULT '',
  venue TEXT DEFAULT '', address TEXT DEFAULT '', place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
  price_text TEXT DEFAULT '', price_min INTEGER, age_limit TEXT DEFAULT '', description TEXT DEFAULT '',
  url TEXT DEFAULT '', photo TEXT DEFAULT '', photo_credit TEXT DEFAULT '', source TEXT DEFAULT '', published INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
  place_name TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, people INTEGER NOT NULL,
  name TEXT NOT NULL, phone TEXT NOT NULL, comment TEXT DEFAULT '', status TEXT DEFAULT 'new',
  delivered INTEGER DEFAULT 0, admin_note TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  name TEXT NOT NULL, rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), text TEXT NOT NULL,
  status TEXT DEFAULT 'new', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, topic TEXT DEFAULT '', text TEXT NOT NULL,
  status TEXT DEFAULT 'new', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, text TEXT DEFAULT '', image TEXT DEFAULT '', url TEXT DEFAULT '',
  button TEXT DEFAULT '', advertiser TEXT DEFAULT '', placement TEXT DEFAULT 'home',
  date_from TEXT DEFAULT '', date_to TEXT DEFAULT '', active INTEGER DEFAULT 1, clicks INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tariffs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT DEFAULT 'internet', technology TEXT DEFAULT '',
  speed TEXT DEFAULT '', price INTEGER, price_first INTEGER, features TEXT DEFAULT '', note TEXT DEFAULT '',
  url TEXT DEFAULT '', sort INTEGER DEFAULT 100, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS i_places_cat ON places(category, published);
CREATE INDEX IF NOT EXISTS i_events_date ON events(date);
CREATE INDEX IF NOT EXISTS i_reviews_place ON reviews(place_id, status);
`);

const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

function insert(table, obj) {
  const k = Object.keys(obj);
  return run(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map((x) => obj[x])).lastInsertRowid;
}

const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ә: 'a', і: 'i', ң: 'n', ғ: 'g', ү: 'u', ұ: 'u', қ: 'k', ө: 'o', һ: 'h' };
function slugify(s) {
  return [...String(s).toLowerCase()].map((c) => (c in TR ? TR[c] : c)).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mesto';
}
function uniqueSlug(name, exceptId = 0) {
  const base = slugify(name);
  let s = base;
  for (let n = 2; get('SELECT 1 x FROM places WHERE slug=? AND id<>?', s, exceptId); n++) s = `${base}-${n}`;
  return s;
}

// Первое заполнение: выполняется один раз, на пустой базе.
function seed() {
  if (get('SELECT 1 x FROM settings WHERE key=?', 'seeded')) return;
  const s = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
  db.exec('BEGIN');
  try {
    s.categories.forEach((c) => insert('categories', c));
    s.places.forEach((p) => insert('places', { ...p, slug: uniqueSlug(p.name) }));
    s.events.forEach(({ place, ...e }) => {
      const pl = place && get('SELECT id FROM places WHERE name=?', place);
      insert('events', { ...e, place_id: pl ? pl.id : null });
    });
    s.tariffs.forEach((t) => insert('tariffs', t));
    Object.entries({ ...s.settings, seeded: new Date().toISOString() }).forEach(([key, value]) => insert('settings', { key, value }));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
seed();

module.exports = { db, all, get, run, insert, uniqueSlug, DATA_DIR, UPLOADS_DIR, ROOT };
