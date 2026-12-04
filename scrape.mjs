// LatAm Google Maps scraper: free (no API key), grid-based, resumable.
// Searches a query at every place (and, for big cities, a grid of points around them),
// reads the result cards, and writes one JSON line per unique business.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const has = k => args.includes(k);
if (has('--help') || !opt('--query') || !opt('--country')) {
  console.log(`Usage:
  node scrape.mjs --query "gimnasio" --country uy [options]

Options:
  --query, comma-separated      search terms, e.g. "gimnasio,crossfit"
  --country <cc>                mx gt sv hn ni cr pa cu do pr co ve ec pe bo py cl ar uy
  --region <name>               only places in this state/province/department (e.g. Maldonado)
  --places <a,b,c>              only these places (names from data/latam-places.csv)
  --min-pop <n>                 skip places under n people (default 5000)
  --max-places <n>              stop after n places (biggest first)
  --grid-pop <n>                cities over n people get a 3x3 grid of points (default 300000)
  --grid-km <n>                 spacing between grid points in km (default 4)
  --zoom <n>                    map zoom per search (default 14)
  --out <file>                  output .jsonl (default out/<cc>-<query>.jsonl)
  --csv                         also write a .csv next to the .jsonl when done
  --site                        also visit each business's website for WhatsApp numbers and emails
  --skip-closed                 leave out businesses Maps marks as permanently or temporarily closed
  --limit <n>                   stop after n businesses (good for quick tests)
  --max-km <n>                  leave out businesses more than n km from the search point
  --fast                        don't open each business's Maps page when the card lacks phone/website
  --headful                     show the browser`);
  process.exit(0);
}

const COUNTRY = opt('--country').toLowerCase();
const QUERIES = opt('--query').split(',').map(s => s.trim()).filter(Boolean);
const REGION = (opt('--region', '') || '').toLowerCase();
const ONLY = opt('--places', '') ? opt('--places').split(',').map(s => s.trim().toLowerCase()) : null;
const MIN_POP = +opt('--min-pop', ONLY ? 0 : 5000);
const MAX_PLACES = +opt('--max-places', 0);
const GRID_POP = +opt('--grid-pop', 300000);
const GRID_KM = +opt('--grid-km', 4);
const ZOOM = +opt('--zoom', 14);
const LOCALE = { mx: 'es-MX', gt: 'es-GT', sv: 'es-SV', hn: 'es-HN', ni: 'es-NI', cr: 'es-CR', pa: 'es-PA', cu: 'es-CU', do: 'es-DO', pr: 'es-PR',
  co: 'es-CO', ve: 'es-VE', ec: 'es-EC', pe: 'es-PE', bo: 'es-BO', py: 'es-PY', cl: 'es-CL', ar: 'es-AR', uy: 'es-UY' }[COUNTRY];
if (!LOCALE) { console.error('Unknown country:', COUNTRY); process.exit(1); }

// places from the bundled GeoNames data
const here = path.dirname(new URL(import.meta.url).pathname);
const splitCsv = l => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).slice(0, -1).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
const lines = fs.readFileSync(path.join(here, 'data/latam-places.csv'), 'utf8').replace(/\r/g, '').trim().split('\n');
const head = splitCsv(lines.shift());
let places = lines.map(l => { const v = splitCsv(l); return Object.fromEntries(head.map((h, i) => [h, v[i]])); })
  .filter(p => p.country === COUNTRY)
  .filter(p => !REGION || p.region.toLowerCase() === REGION)
  .filter(p => !ONLY || ONLY.includes(p.place.toLowerCase()))
  .filter(p => +p.population >= MIN_POP);
if (MAX_PLACES) places = places.slice(0, MAX_PLACES);
if (!places.length) { console.error('No places match. Check --country/--region/--places/--min-pop.'); process.exit(1); }

// grid points: one per place, a 3x3 grid for big cities
const points = [];
for (const p of places) {
  const lat = +p.lat, lon = +p.lon;
  if (+p.population >= GRID_POP) {
    const dLat = GRID_KM / 111, dLon = GRID_KM / (111 * Math.cos(lat * Math.PI / 180));
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) points.push({ place: p.place, region: p.region, lat: +(lat + a * dLat).toFixed(5), lon: +(lon + b * dLon).toFixed(5) });
  } else points.push({ place: p.place, region: p.region, lat, lon });
}

const slug = s => s.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
const OUT = opt('--out', `out/${COUNTRY}-${slug(QUERIES.join('-'))}.jsonl`);
const PROG = OUT.replace(/\.jsonl$/, '') + '.progress.json';
fs.mkdirSync(path.dirname(OUT) || '.', { recursive: true });

const LOG = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const done = new Set(fs.existsSync(PROG) ? JSON.parse(fs.readFileSync(PROG, 'utf8')) : []);
const seen = new Set();
if (fs.existsSync(OUT)) for (const l of fs.readFileSync(OUT, 'utf8').split('\n')) if (l.trim()) seen.add(JSON.parse(l).place_id);
LOG(`${places.length} places → ${points.length} search points × ${QUERIES.length} queries; have ${seen.size} businesses, ${done.size} searches done`);

const browser = await chromium.launch({ headless: !has('--headful') });
const ctx = await browser.newContext({ locale: LOCALE, viewport: { width: 1280, height: 900 },
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36' });
const page = await ctx.newPage();
const fd = fs.openSync(OUT, 'a');

async function search(q, pt) {
  // hl=es keeps names in Spanish (Maps otherwise may translate them to English)
  const url = `https://www.google.com/maps/search/${encodeURIComponent(q)}/@${pt.lat},${pt.lon},${ZOOM}z?hl=es`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);
  if (page.url().includes('/sorry/')) return null;
  const consent = page.locator('button:has-text("Aceptar todo"), button:has-text("Accept all")').first();
  if (await consent.count()) { await consent.click().catch(() => {}); await page.waitForTimeout(2000); }
  const feed = page.locator('div[role="feed"]');
  if (!(await feed.count())) return [];
  let last = 0, same = 0;
  for (let i = 0; i < 40; i++) {
    await feed.evaluate(e => e.scrollBy(0, 5000)).catch(() => {});
    await page.waitForTimeout(jitter(900, 1500));
    const n = await page.locator('div[role="feed"] a[href*="/maps/place/"]').count();
    if (await page.locator('text=/Has llegado al final|reached the end/').count()) break;
    same = n === last ? same + 1 : 0; if (same >= 4) break; last = n;
  }
  return page.evaluate(() => [...document.querySelectorAll('div[role="feed"] > div')]
    .filter(d => d.querySelector('a[href*="/maps/place/"]'))
    .map(d => {
      const a = d.querySelector('a[href*="/maps/place/"]');
      const txt = d.innerText;
      const lines = txt.split('\n').map(s => s.trim()).filter(Boolean);
      const site = d.querySelector('a[data-value="Sitio web"], a[data-value="Website"], a[aria-label^="Visitar el sitio web"]');
      const rm = txt.match(/(\d[,.]\d)\s*\(([\d.,]+)\)/);
      const ph = txt.match(/\+\d{1,3}[\s\d-]{7,}|\b\d{2,4}[\s-]\d{3,4}[\s-]\d{3,4}\b/);
      const catLine = lines.find(l => l.includes(' · ') && !/Abierto|Cerrado|Apertura|Cierra|\+\d{2,3}\s|a\. m\.|p\. m\./.test(l)) || '';
      const parts = catLine.split(' · ').map(s => s.trim()).filter(s => s && !/^[$€]+$/.test(s));
      const category = parts[0] || '', address = parts.length > 1 ? parts[parts.length - 1] : '';
      const placeId = (a.href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/) || [])[1] || a.href.split('?')[0];
      return {
        place_id: placeId,
        name: a.getAttribute('aria-label') || lines[0],
        category: category || '',
        address: address || '',
        rating: rm ? +rm[1].replace(',', '.') : null,
        reviews: rm ? +rm[2].replace(/[.,]/g, '') : 0,
        phone: ph ? ph[0].replace(/\s|-/g, '') : '',
        website: site ? site.href : '',
        closed: /Cerrado permanentemente|Permanently closed/i.test(txt) ? 'permanently' : /Cerrado temporalmente|Temporarily closed/i.test(txt) ? 'temporarily' : '',
        lat: +((a.href.match(/!3d(-?\d+\.\d+)/) || [])[1] || 0) || null,
        lon: +((a.href.match(/!4d(-?\d+\.\d+)/) || [])[1] || 0) || null,
        maps_url: a.href.split('?')[0],
      };
    }));
}

// optional website pass: WhatsApp numbers (wa.me / api.whatsapp.com links) and emails on the business's own site
const FREEMAIL = /@(gmail|hotmail|outlook|live|yahoo|icloud|msn|protonmail)\./i;
const JUNK = /(ejemplo|example|usuario|nombre|correo@|email@|tu@|your@|sentry|wixpress|godaddy|domain\.com|\.(png|jpe?g|gif|webp|svg)$)/i;
const DIRECTORY = /(facebook|instagram|linktr\.ee|linktree|doctoralia|wa\.me|whatsapp|google\.|tripadvisor|mercadolibre)/i;
async function siteInfo(website) {
  const out = { whatsapp: '', emails: '' };
  if (!website || DIRECTORY.test(website)) return out;
  let host; try { host = new URL(website).hostname.replace(/^www\./, ''); } catch { return out; }
  const pages = [website, new URL('/contacto', website).href, new URL('/contact', website).href];
  const wa = new Set(), em = new Set();
  for (const u of pages) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(12000), redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' } });
      if (!r.ok) continue;
      const html = (await r.text()).slice(0, 2_000_000);
      for (const m of html.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp\.com\/send\?phone=)\+?(\d{8,15})/gi)) wa.add('+' + m[1]);
      for (const m of html.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
        const e = m[0].toLowerCase();
        if (JUNK.test(e)) continue;
        const d = e.split('@')[1];
        if (d === host || d.endsWith('.' + host) || host.endsWith('.' + d) || FREEMAIL.test(e)) em.add(e);   // only the business's own emails
      }
    } catch {}
    if (wa.size && em.size) break;
  }
  out.whatsapp = [...wa].join(' | '); out.emails = [...em].slice(0, 5).join(' | ');
  return out;
}

// some result cards (e.g. gyms) show no phone or website: open the place page for them
const detail = await ctx.newPage();
async function placeDetails(url) {
  try {
    await detail.goto(url + '?hl=es', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await detail.waitForFunction(() => document.querySelector('h1')?.textContent?.trim(), { timeout: 15000 }).catch(() => {});
    await detail.waitForTimeout(800);
    return await detail.evaluate(() => ({
      phone: (document.querySelector('button[data-item-id^="phone:tel:"]')?.getAttribute('data-item-id') || '').replace('phone:tel:', ''),
      website: document.querySelector('a[data-item-id="authority"]')?.href || '',
      address: document.querySelector('button[data-item-id="address"]')?.getAttribute('aria-label')?.replace(/^Dirección:\s*/, '') || '',
    }));
  } catch { return {}; }
}
const km = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
const MAX_KM = +opt('--max-km', 0);

const LIMIT = +opt('--limit', 0);

let added = 0, blocked = 0;
outer: for (const q of QUERIES) for (const pt of points) {
  if (LIMIT && seen.size >= LIMIT) break outer;
  const key = `${q}|${pt.lat},${pt.lon}`;
  if (done.has(key)) continue;
  let cards;
  try { cards = await search(q, pt); }
  catch (e) { LOG('error', key, e.message.split('\n')[0].slice(0, 80), '→ will retry next run'); await sleep(20000); continue; }
  if (cards === null) {
    blocked++; LOG('Google showed a "sorry" page; pausing 15 min');
    if (blocked > 4) { LOG('blocked too often, stopping. Rerun later to resume.'); break; }
    await sleep(15 * 60000); continue;
  }
  let n = 0;
  for (const c of cards) {
    if (!c.place_id || seen.has(c.place_id)) continue;
    if (LIMIT && seen.size >= LIMIT) break;
    if (has('--skip-closed') && c.closed) continue;
    c.km_from_search = c.lat ? +km(pt.lat, pt.lon, c.lat, c.lon).toFixed(1) : null;
    if (MAX_KM && c.km_from_search != null && c.km_from_search > MAX_KM) continue;
    if (!has('--fast') && (!c.phone || !c.website)) {
      const d = await placeDetails(c.maps_url);
      c.phone = c.phone || d.phone || ''; c.website = c.website || d.website || ''; if (d.address) c.address = d.address;
    }
    seen.add(c.place_id);
    if (has('--site')) Object.assign(c, await siteInfo(c.website));
    fs.writeSync(fd, JSON.stringify({ query: q, country: COUNTRY, searched_place: pt.place, region: pt.region, ...c, scraped_at: new Date().toISOString() }) + '\n');
    n++; added++;
  }
  done.add(key); fs.writeFileSync(PROG, JSON.stringify([...done]));
  LOG(`${q} | ${pt.place} (${pt.lat},${pt.lon}) → ${cards.length} cards, ${n} new (total ${seen.size})`);
  await sleep(jitter(2500, 6000));
}
await browser.close();
LOG(`done. added ${added}, total ${seen.size} → ${OUT}`);

if (has('--csv')) {
  const rows = fs.readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  const cols = ['name', 'category', 'address', 'phone', 'whatsapp', 'emails', 'website', 'rating', 'reviews', 'closed', 'searched_place', 'km_from_search', 'region', 'country', 'lat', 'lon', 'query', 'place_id', 'maps_url', 'scraped_at'];
  const esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  fs.writeFileSync(OUT.replace(/\.jsonl$/, '.csv'), [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n') + '\n');
  LOG('csv →', OUT.replace(/\.jsonl$/, '.csv'));
}
