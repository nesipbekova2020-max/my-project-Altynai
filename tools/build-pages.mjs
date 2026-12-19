// Собирает версию сайта для GitHub Pages: готовые страницы без сервера.
// Запуск: runtime\node.exe tools\build-pages.mjs <новая папка> <адрес сайта>
// Берутся только опубликованные места, события и тарифы. Заявки, отзывы, админка и ключи сюда не попадают.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..'); const pub = path.join(root, 'public');
const [outArg, site = ''] = process.argv.slice(2); const SITE = site.replace(/\/$/, '');
if (!outArg || !/^https:\/\//.test(SITE)) { console.error('Укажите папку и адрес: tools\\build-pages.mjs dist https://имя.github.io/репозиторий'); process.exit(1); }
const out = path.resolve(outArg); const BASE = new URL(SITE).pathname.replace(/\/$/, '');
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`Папка ${out} не пустая. Укажите новую.`); process.exit(1); }

const port = 20000 + Math.floor(Math.random() * 20000); const local = `http://127.0.0.1:${port}`;
const srv = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', SITE_URL: SITE, ANTHROPIC_API_KEY: '', TELEGRAM_BOT_TOKEN: '' }, stdio: ['ignore', 'ignore', 'inherit'] });
const write = (rel, body) => { const f = path.join(out, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const links = (s) => s.replace(/(href|src|action)="\/(?!\/)/g, `$1="${BASE}/`);
try {
  for (let i = 0; ; i++) { try { await fetch(`${local}/robots.txt`); break; } catch (e) { if (i > 100 || srv.exitCode !== null) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  const data = await (await fetch(`${local}/api/bootstrap`)).json();
  write('data.json', JSON.stringify({ ...data, assistant_ai: false, static: true }));

  const html = async (url, status = 200) => {
    const r = await fetch(local + url); if (r.status !== status) throw new Error(`${url}: ${r.status}`);
    return links(await r.text()).replace('<html lang="ru">', `<html lang="ru" data-base="${BASE}" data-static="1">`)
      .replaceAll(`${new URL(SITE).origin}/photos/`, `${SITE}/photos/`).replaceAll(`${new URL(SITE).origin}/uploads/`, `${SITE}/uploads/`)
      .replaceAll('график работы, контакты и запрос на бронирование', 'график работы и контакты').replaceAll('Избранное и мои заявки', 'Избранное').replaceAll('Сохранённые места и статусы запросов на бронирование', 'Сохранённые места');
  };
  const pages = ['/', '/places', '/search', '/events', '/kids', '/map', '/favorites', '/internet', '/credits', '/privacy', ...data.places.map((p) => `/place/${p.slug}`)];
  for (const p of pages) write(p === '/' ? 'index.html' : `${p.slice(1)}.html`, await html(p));
  write('404.html', await html('/net-takoy-stranitsy', 404));
  const map = await (await fetch(`${local}/sitemap.xml`)).text();
  write('sitemap.xml', map.replace(`<url><loc>${SITE}/contacts</loc></url>`, ''));
  write('.nojekyll', '');

  for (const f of ['app.js', 'aizere.js']) write(f, links(fs.readFileSync(path.join(pub, f), 'utf8')));
  for (const f of ['logic.js', 'icons.js', 'kk.js', 'icon.svg']) write(f, fs.readFileSync(path.join(pub, f)));
  write('styles.css', fs.readFileSync(path.join(pub, 'styles.css'), 'utf8').replace(/url\(\/(?!\/)/g, `url(${BASE}/`));
  write('site.webmanifest', fs.readFileSync(path.join(pub, 'site.webmanifest'), 'utf8').replace(/":"\//g, `":"${BASE}/`));
  for (const d of ['photos', 'vendor']) fs.cpSync(path.join(pub, d), path.join(out, d), { recursive: true });
  // Из загруженных фотографий берём только те, что стоят на опубликованных карточках.
  const uploads = path.join(path.resolve(process.env.DATA_DIR || path.join(root, 'data')), 'uploads');
  for (const u of [...data.places.map((p) => p.photo), ...data.events.map((e) => e.photo), ...data.banners.map((b) => b.image)]) if (u?.startsWith('/uploads/')) { fs.mkdirSync(path.join(out, 'uploads'), { recursive: true }); fs.copyFileSync(path.join(uploads, path.basename(u)), path.join(out, 'uploads', path.basename(u))); }
  console.log(`Готово: страниц ${pages.length}, папка ${out}`);
} finally { srv.kill(); }
