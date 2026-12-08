# Route Weather — Weather-Aware Truck Routing

A full-stack **React + Django** dispatch and driver decision-support app that evaluates up to 3 route corridors against hourly weather forecasts, payload wind-risk rules, and travel time.

---

## Key Capabilities

- **3 Route Options**: Fetches 3 distinct corridors via OpenRouteService (`driving-hgv`), Mapbox Directions, or zero-key OSRM (with perpendicular via-waypoint fallback when fewer than 3 corridors are returned).
- **10 / 25 / 50 Mile Weather Checkpoints**: Interpolates checkpoints along each route polyline using Haversine distances and matches each checkpoint's **estimated arrival time (ETA)** to the nearest hourly Open-Meteo forecast.
- **Exact Risk & Load Weight Engine**:
  - **Wind (mph)**: `< 25` Low · `25–34` Moderate · `35–44` High · `45–54` Severe · `≥ 55` No Travel
  - **Rain (in/hr)**: `< 0.10` Low · `0.10–0.25` Moderate · `0.25–0.50` High · `0.50–1.00` Severe · `> 1.00` No Travel
  - **Snow (in/hr)**: `< 0.5` Low · `0.5–1.0` Moderate · `1.0–2.0` High · `2.0–3.0` Severe · `> 3.0` No Travel
  - **Load Overrides**:
    - `≥ 55 mph` → **No Travel** (any load)
    - `45–54 mph` + `> 30,000 lb` → **No Travel**
    - `35–44 mph` + `> 40,000 lb` → **Severe**
- **Route Recommendation Ranking**: Ranks routes strictly by `(has_no_travel, no_travel_miles, severe_miles, high_miles, average_risk, duration_seconds)` using Voronoi distance spans across checkpoints. Routes with missing (`Unknown`) weather remain sorted in brief order, while recommendation auto-selection requires complete weather coverage.
- **0–48h Corridor Weather Heatmap**: Preloads 49 hourly frames (`0..48h`) and updates the MapLibre GL JS `heatmap` source in memory with Play/Pause playback and an interactive scrubber.
- **Demo & Live Modes**: Ships with a deterministic Trenton, NJ → Buffalo, NY winter storm demo corridor (evaluating the exact same geometry sampler & risk engine) and a Live API toggle backed by Photon/Nominatim + OSRM/ORS + Open-Meteo.

---

## Architecture

```
route-weather/
├── backend/                  # Django 5 + Django REST Framework
│   ├── config/               # Settings, root URLs, WSGI
│   └── routing/
│       ├── api/              # views, serializers, errors, schema, idempotency, urls
│       │                     # (/api/health/, /api/locations/, /api/route-analyses/)
│       ├── domain/           # analysis, risk rules, Haversine/Voronoi geometry, validators
│       └── services/         # geocoding, directions, weather batching, rate budget, demo
├── frontend/                 # React 19 + TypeScript + Tailwind CSS + MapLibre GL JS
│   └── src/
│       ├── api/              # Typed HTTP client & TanStack Query keys
│       ├── domain/           # Types, risk guidance, ET/brief formatting, playback
│       ├── features/
│       │   ├── controls/     # ControlBar, LocationCombobox, TopBar
│       │   ├── map/          # RouteMap, FallbackCorridorMap, CheckpointCard, pickers
│       │   └── results/      # RouteComparisonTable, CheckpointDetailPanel, skeletons
│       └── hooks/            # useRouteAnalysis, useForecastPlayer, useGeocodeSearch
├── docker-compose.yml        # Full-stack local container stack (nginx + Django + Valkey)
├── docker-compose.coolify.yml
└── render.yaml               # Render backend deployment blueprint
```

---

## Local Development

### 1. Backend (Django)

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py runserver 127.0.0.1:8000
```

Run backend tests & linter:

```bash
cd backend
.venv/bin/pytest -v
.venv/bin/ruff check .
```

### 2. Frontend (React + Vite)

```bash
cd frontend
pnpm install
cp .env.example .env
pnpm dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

Run frontend checks:

```bash
cd frontend
./node_modules/.bin/tsc -b --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/vite build
```

---

## Deployment

- **Backend (Coolify)**: Use the Docker Compose build pack with the repository root as the base directory and `/docker-compose.coolify.yml` as the Compose location. Assign the API domain to the `backend` service on internal port `8000`. Set `API_HOSTNAME` to that hostname and `FRONTEND_ORIGINS` to the comma-separated HTTPS origins of the Vercel frontend, including any custom domain. Coolify generates the Django secret. The stack runs Valkey on a private network. Both Gunicorn workers use `CACHE_URL=redis://cache:6379/0`. `/api/health/` returns `"cache": "shared"` and fails when Valkey is down.
- **Frontend (Vercel)**: Import the same repository with `frontend/` as the root directory, select the Vite preset, and set the production environment variable `VITE_API_BASE_URL` to the Coolify API origin (`https://…`, no trailing slash). The build command is `pnpm build` and the output directory is `dist`. The browser calls that origin directly. Confirm `GET /api/health/` shows `"cache": "shared"` before a Live analysis.
- **Backend (Render)**: `render.yaml` starts the API with two Gunicorn workers and a private Key Value instance. `CACHE_URL` is the internal connection string, and the instance uses `noeviction` so the daily call budget is not dropped. Optionally set `ORS_API_KEY` or `MAPBOX_ACCESS_TOKEN` for commercial heavy-truck routing; without keys, free OSRM + Photon + Open-Meteo are used automatically.
- **Docker Compose**: Run `docker compose up --build` and visit `http://localhost:3000`. Compose starts the same Valkey cache, and nginx proxies `/api/` to the backend, so this stack does not need `VITE_API_BASE_URL`.

---

## Decision Log & Assumptions

- **Weather Units & ETA Matching**: Open-Meteo is requested with `wind_speed_unit=mph` and `precipitation_unit=inch`, and `weather.py` dynamically reads `hourly_units` (`cm`/`mm` → `in/hr`, `km/h`/`m/s` → `mph`) before scoring. Checkpoint ETAs use per-segment OSRM step durations when available (falling back to distance proportion) and match the closest hourly forecast within 90 minutes.
- **Long-Haul Weather Site Sampling (80-Point Cap)**: To keep requests inside Open-Meteo's per-minute location-call quota on 1,000+ mile trips at 10-mile spacing, `weather.py` samples up to `80` evenly spaced unique sites per analysis (`MAX_WEATHER_LOCATIONS = 80`) and maps intermediate checkpoints to the nearest sampled site, tagging them `Est.` in the UI.
- **Missing Weather & Ranking Policy**: Missing or out-of-horizon forecast readings are marked `Unknown` (`unknown_miles`) rather than defaulting to `0.0` (Low). Routes sort strictly by `(has_no_travel, no_travel_miles, severe_miles, high_miles, average_risk, duration_seconds)`, while automatic green `"Recommended"` endorsement requires complete forecast coverage so unverified routes are flagged `Verify forecast` instead of being auto-approved.
- **Threshold Boundaries & Load Weight**: Load overrides use strict greater-than (`> 30,000 lb` at `45–54 mph`, `> 40,000 lb` at `35–44 mph`), and risk classification runs on **unrounded** forecast values before rounding for display. `load_weight_lbs` represents cargo payload used for wind-risk rules, not gross vehicle weight (GVW).
- **Weather Rule vs. Road Closures**: `No Travel` indicates a weather/load threshold breach from the assignment rubric, not a verified live DOT road-closure feed.
- **Preset Corridors**: Built-in preset corridors (`Trenton, NJ → Buffalo, NY` for the winter-storm demo replay and `Champaign, IL → Chicago, IL` for live routing) run through the exact same `geometry.py` sampler and `risk.py` engine.

---

## Loom Walkthrough Outline (5–6 min)

1. **0:00–0:30** — Open on the `Trenton, NJ → Buffalo, NY` winter storm replay; explain the trade-off banner and Demo vs. Live provenance.
2. **0:30–1:30** — Compare `R1 Recommended` vs. `R3 Fastest`; click a checkpoint row/dot to inspect the exact triggered wind/snow/load rule in the popup.
3. **1:30–2:15** — Scrub the `0–48h` Forecast slider & Play/Pause; highlight that the corridor heatmap updates at 60fps in memory while route scores remain locked to each checkpoint's truck ETA.
4. **2:15–3:15** — Demonstrate payload threshold boundaries (`30,000 lb` vs. `42,000 lb` vs. `15,000 lb`) and `10 / 25 / 50 mi` checkpoint sampling updates.
5. **3:15–5:30** — Switch to `Champaign, IL → Chicago, IL` (`Live API` with free OSRM + Open-Meteo), then walk through the boundary pytest suite and README decision log.

