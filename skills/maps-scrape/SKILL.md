---
name: maps-scrape
description: Scrape businesses from Google Maps anywhere in Spanish-speaking Latin America (19 countries) with the free latam-maps-scraper, no API key. Use when the user asks to "scrape Google Maps", "find all the <gyms/clinics/…> in <city/country>", "pull businesses from Maps", "get a list of businesses in <LatAm place>", or wants names, phones, websites, WhatsApp or emails of local businesses in Latin America.
metadata:
  version: 1.0.0
---

# Google Maps scrape (Latin America)

Runs [latam-maps-scraper](https://github.com/nchon-boop/latam-maps-scraper): searches a query at every town
(and a grid inside big cities), dedupes by Place ID, exports CSV. Works for any business type.

## 1. Get the tool (once)

Look for an existing clone first (`~/Workspace/latam-maps-scraper`, or `find ~ -maxdepth 3 -name latam-maps-scraper -type d`). If none:

```bash
git clone https://github.com/nchon-boop/latam-maps-scraper.git ~/latam-maps-scraper
cd ~/latam-maps-scraper && npm install && npx playwright install chromium
```

## 2. Pin down the request

Ask only for what's missing:
- **What:** search terms, written in Spanish the way locals search ("gimnasio", "administración de edificios"). Suggest 2–3 synonyms; local wording differs by country (AR "consorcios", CO "propiedad horizontal").
- **Where:** country code (mx gt sv hn ni cr pa cu do pr co ve ec pe bo py cl ar uy), plus a region (`--region`) or towns (`--places`) if they named one. Place and region names come from `data/latam-places.csv`; grep it to match spelling.
- **Extras:** WhatsApp/emails → `--site` (slower). Drop closed businesses → `--skip-closed`.

## 3. Size it before running

For a quick test use `--limit 10`. Count search points: towns matching the filters (`--min-pop`, default 5000), ×9 for towns over `--grid-pop` (300k), × number of queries.
Each search takes ~10–20 s. Tell the user the estimate. Over ~200 searches: suggest `--max-places`, a region, or a higher `--min-pop`, and run it in the background.

## 4. Run

```bash
cd <clone> && node scrape.mjs --query "<q1>,<q2>" --country <cc> [--region "<r>" | --places "<a>,<b>"] --csv [--site] [--skip-closed] --out out/<name>.jsonl
```

Long runs: run in the background (on macOS wrap with `caffeinate -i`). It is resumable: rerun the same command to continue.
If the log says Google showed a "sorry" page, it pauses itself; if it stops after repeated blocks, wait and rerun later.

## 5. Report

- Total businesses, how many with phone / website / WhatsApp / email, how many closed
- Path to the CSV
- A short sample (5 rows), no wall of data
