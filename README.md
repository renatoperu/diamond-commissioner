# Diamond Commissioner

A customizable fantasy baseball league manager that runs entirely in the browser. Everything is configurable at the level of Fantrax's commissioner tools, then you draft, set lineups, score weeks and track standings on top of those rules.

Host it for free with GitHub Pages: Settings, Pages, deploy from branch `main`, folder `/docs`. Or run `python3 -m http.server -d docs` and visit `localhost:8000`. The page fetches `mlb-2025.json`, so it will not load player data from `file://`.

## What you can configure

- **Scoring:** H2H each category, H2H most categories, H2H points, season-long points, Rotisserie. About 55 batting and pitching stats, each usable as a category or given its own point value. Minimum innings, roto tie handling.
- **Roster:** 19 slot types (C, 1B, 2B, 3B, SS, MI, CI, IF, LF, CF, RF, OF, UT, SP, RP, P, BN, IL, minors), any count each. Position limits, roster size, multi-position eligibility by games played.
- **Schedule and playoffs:** any number of periods and custom lengths, divisions with extra division games, playoff size, rounds, byes, reseeding, consolation, tiebreakers, trade deadline.
- **Waivers and trades:** FAAB, rolling list, reverse standings or free agency. Trade checks for deadline, ownership, roster limits, FAAB.
- **Draft:** snake, linear, third-round reversal, auction (max-bid rules), manual order. Need-aware auto-pick.
- **Keepers and salary cap:** keepers by round or salary, escalation, max years; hard or soft cap.
- **Presets** for each format, and a JSON export and import of the rules.

## Real MLB data

`docs/mlb-2025.json` holds 918 players (hitters with 100+ AB, pitchers with 30+ IP), 30 teams, positions from 2025 games played, and full 2025 batting and pitching lines. Shohei Ohtani appears as separate hitter and pitcher entries.

Source: the Lahman Baseball Database (SABR) as bundled in the `pylahman` package. To rebuild or move to a newer season when the package updates:

```
pip install pylahman pandas pyarrow
python3 data/build_mlb_data.py            # latest season in the package
python3 data/build_mlb_data.py 2025       # a specific season
```

Known gaps in this source: no holds, quality starts, blown saves or no-hitters (they count as zero, and the app warns you when your scoring uses them). Lahman has season totals only, so **weekly results are simulated from season stats** unless you import real weekly stats from a CSV (Matchups tab). You can also import your own player list with a CSV in the Players tab.

## Develop

```
npm run build      # bundles src/ into docs/
npm test           # rules and scoring engine tests (no dependencies)
npm run test:ui    # browser tests, needs: npm i && npx playwright install chromium
```

Layout: `src/engine_*.js` (stats, scoring, schedule, draft, waivers, trades, keepers), `src/ui_*.js` (interface), `data/` (data pipeline), `test/`, `docs/` (built page and data).

## Not built yet

Live multi-owner drafts and shared leagues, a live MLB stats feed, daily lineup locks (weekly only), enforcement of max innings and max starts, trading draft picks in the interface.
