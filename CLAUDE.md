# 해길 (haegil)

Sun-path map PWA for photo planning, hosted on GitHub Pages from `main` (root). Owner uses an iPhone (iOS 18) home-screen install.
Talk to the owner in Korean.

- `sun.js` — NOAA sun position/events + shadow geometry. `parse.js` — free-text plan parser (menu → 가져오기). Tests: `node --test test/sun.test.js test/parse.test.js`.
- `app.js` / `index.html` — MapLibre + OpenFreeMap liberty style; plans live in the phone's localStorage (`haegil.plans`).
- Bump the cache name in `sw.js` on every release so the installed app picks up changes.
- Local UI checks: serve the repo and open `index.html?demo` (fake buildings, no tiles needed).

## When the owner sends a shooting plan (text/doc with places and times)
1. Turn it into `plans.json` (fields: name, place or lat/lng, date YYYY-MM-DD, time HH:MM, memo). Ask only if a date/time is missing.
2. Run `NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/plan-report.js plans.json <out>`.
3. Check the geocoded places printed in the log look right; fix with explicit lat/lng if not. Look at the map PNGs.
4. Send `report.pdf` and give the contents of `code.txt` in the reply so it can be copied into the app (메뉴 → 가져오기).
