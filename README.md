# LatAm Google Maps Scraper

Free Google Maps business scraper for **Latin America**. No API key, no paid service: it drives a real browser (Playwright), searches your query across every town in a country, region or list of places, and exports a clean, deduplicated list of businesses.

Inspired by [growthenginenowoslawski/google-maps-scraper](https://github.com/growthenginenowoslawski/google-maps-scraper), which searches US zip codes through a paid API. This version is free and covers Latin America.

## Why a grid

One Google Maps search only shows the businesses near the map's center. To cover a whole country, this tool runs the same search at **every town** (and a **3×3 grid of points** inside big cities), then removes duplicates by Google Place ID.

## Included: 17,000+ LatAm places

`data/latam-places.csv` lists every town of 1,000+ people in 19 countries (from GeoNames):

| country | place | region | lat | lon | population |
|---|---|---|---|---|---|
| uy | Punta del Este | Maldonado | -34.94747 | -54.93382 | 9277 |

`lat`/`lon` tell the scraper where to center the map for each search (Google Maps searches by map position, not by town name). `population` decides which towns to include (`--min-pop`) and which get a grid (`--grid-pop`).

Countries: 🇲🇽 mx · 🇬🇹 gt · 🇸🇻 sv · 🇭🇳 hn · 🇳🇮 ni · 🇨🇷 cr · 🇵🇦 pa · 🇨🇺 cu · 🇩🇴 do · 🇵🇷 pr · 🇨🇴 co · 🇻🇪 ve · 🇪🇨 ec · 🇵🇪 pe · 🇧🇴 bo · 🇵🇾 py · 🇨🇱 cl · 🇦🇷 ar · 🇺🇾 uy

## Setup

```bash
git clone https://github.com/nchon-boop/latam-maps-scraper.git
cd latam-maps-scraper
npm install
npx playwright install chromium
```

## Usage

```bash
# Quick test: 10 gyms in Punta del Este
node scrape.mjs --query "gimnasio" --country uy --places "Punta del Este" --limit 10 --csv --site

# Building managers in Punta del Este
node scrape.mjs --query "administración de edificios" --country uy --places "Punta del Este" --csv

# Gyms in every town of 5,000+ people in Colombia
node scrape.mjs --query "gimnasio" --country co --csv

# Several queries, one region, only the 20 biggest places
node scrape.mjs --query "academia de inglés,instituto de idiomas" --country ar --region "Buenos Aires" --max-places 20 --csv

# Long runs on macOS (keeps the Mac awake; resumable if it stops)
nohup caffeinate -i node scrape.mjs --query "clínica dental" --country mx --csv > scrape.log 2>&1 &
```

### Options

| flag | what it does |
|---|---|
| `--query` | search terms, comma-separated (write them in Spanish) |
| `--country` | two-letter code from the list above |
| `--region` | only places in this state / province / department |
| `--places` | only these places, comma-separated |
| `--min-pop` | skip places under this population (default 5000) |
| `--max-places` | only the N biggest places |
| `--grid-pop` | cities above this population get a 3×3 grid (default 300000) |
| `--grid-km` | distance between grid points (default 4 km) |
| `--zoom` | map zoom for each search (default 14) |
| `--out` | output file (default `out/<country>-<query>.jsonl`) |
| `--csv` | also write a CSV when done |
| `--site` | also visit each business's website for WhatsApp numbers and emails (slower) |
| `--skip-closed` | leave out businesses Maps marks as permanently or temporarily closed |
| `--limit` | stop after N businesses (quick tests) |
| `--max-km` | leave out businesses farther than N km from the search point |
| `--fast` | skip opening each business's Maps page when its result card has no phone/website (faster, fewer phones) |
| `--headful` | show the browser |

## Output

One row per business, deduplicated by Place ID:

`name, category, address, phone, whatsapp, emails, website, rating, reviews, closed, searched_place, km_from_search, region, country, lat, lon, query, place_id, maps_url, scraped_at`

- `whatsapp` / `emails` (with `--site`): taken from the business's own website (wa.me links, contact page). Only emails on the business's own domain or a free-mail address are kept; web-designer, plugin and placeholder addresses are skipped.
- `closed` = `permanently` / `temporarily` when Maps says so (or use `--skip-closed` to leave them out).
- `lat` / `lon` = the business's own location on the map; `km_from_search` = distance from the search point (Maps also returns nearby towns).
- Some result cards (gyms, for example) hide phone and website, so the scraper opens that business's Maps page to fill them in.
- Names stay in Spanish (`hl=es`): Maps otherwise sometimes translates them to English.

## Use it as a Claude Code skill

`skills/maps-scrape/SKILL.md` lets Claude Code run the scraper for you ("find all the gyms in Medellín").

```bash
mkdir -p ~/.claude/skills/maps-scrape
cp skills/maps-scrape/SKILL.md ~/.claude/skills/maps-scrape/
```

Then ask Claude Code in plain words, or type `/maps-scrape`.

## Good to know

- **Resumable:** progress is saved after every search. Rerun the same command to continue.
- **Slow on purpose:** random pauses between searches. If Google shows a "sorry" page, it waits 15 minutes and retries.
- **Emails aren't on Maps.** Use `--site` to pull them from each business's website.
- **Works for any business type:** it scrapes whatever you search for, in any vertical. No filtering by industry.
- Google's Terms of Service restrict automated access to Maps. Use responsibly, at a gentle pace, and check the rules that apply to you.

## License

MIT. Place data © GeoNames, CC BY 4.0.
