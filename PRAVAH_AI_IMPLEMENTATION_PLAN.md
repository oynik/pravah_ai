# Pravah AI — Master Implementation Plan (PS20)

> Source: `Pravah AI — Master Implementation Blueprint.pdf`

## Agent Execution Protocol (Strict Rules)

1. **One Phase at a Time**: Never begin Phase `N + 1` until Phase `N` passes every item in its Perfection Gate and the developer explicitly approves and pushes the Git commit.
2. **Strict Separation of Concerns**: All ML models, spatial math, Vision AI calls, and Supabase Service Role writes live strictly inside `/backend` (FastAPI). `/frontend` (Next.js) is a pure UI/GIS layer calling FastAPI REST routes.
3. **Deterministic Core vs. Probabilistic AI**: Never replace deterministic math (Haversine distance, Depression Index, MPI scoring, Mark Cleaned resets) with LLM prompts.
4. **Zero Hardcoded Fake Flows**: Every endpoint must read/write real Supabase rows, run real `scikit-learn` inference, and call live Open-Meteo and Vision APIs (using `weather_cache` fallback only on external timeout).

---

## 1. Monorepo Structure

```text
pravah-ai/
├── PRAVAH_AI_IMPLEMENTATION_PLAN.md
├── .gitignore
├── README.md
│
├── database/
│   ├── schema.sql
│   └── seed_kdmc.py
│
├── backend/
│   ├── requirements.txt
│   ├── render.yaml
│   ├── .env.example
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── schemas.py
│   │   ├── ml/
│   │   │   ├── train_model.py
│   │   │   ├── risk_predictor.py
│   │   │   ├── hotspot_detector.py
│   │   │   └── vision_gatekeeper.py
│   │   ├── services/
│   │   │   ├── geo_math.py
│   │   │   ├── weather_service.py
│   │   │   └── mpi_engine.py
│   │   └── routers/
│   │       ├── drains.py
│   │       ├── hotspots.py
│   │       ├── reports.py
│   │       ├── maintenance.py
│   │       └── analytics.py
│   ├── models/
│   │   └── risk_model.pkl
│   └── tests/
│       ├── test_geo_mpi.py
│       └── smoke_test.py
│
└── frontend/
    ├── .env.example
    └── ... (Next.js + Tailwind + Leaflet + Recharts)
```

---

## 2. Database Schema Summary (Supabase PostgreSQL)

- **`drains`**: Static infrastructure specs, Copernicus DEM `elevation_m`, `depression_score`, `is_underpass`, `pipe_diameter_cm`, `drain_type`, `silt_level_pct`, `criticality_score`, `last_cleaned_at`.
- **`historical_logs`**: 220+ past monsoon flood incidents (`drain_id`, `lat`, `lng`, `logged_at`, `rainfall_mm`, `water_depth_cm`, `cause`, `cleared_in_hours`).
- **`citizen_reports`**: Live uploads + Vision AI verdicts (`ticket_code`, `drain_id` nullable, `lat`, `lng`, `distance_to_drain_m`, `image_url`, `is_valid`, `severity` 0–5, `estimated_depth`, `detected_cause`, `confidence_score`, `ai_summary`, `status` / `cleared` flag, `created_at`). *(Note: PDF page 4 code snippet truncated after `detected_cause`; exact remaining columns to be finalized cleanly in Phase 1 `database/schema.sql` based on Sections 2.1, 3.4, 3.5, and 4.)*
- **`maintenance_tasks`**: Officer dispatch & worker progress (`id`, `drain_id`, `assigned_crew`, `status` in `pending | assigned | in_progress | resolved`, `worker_notes`, `after_image_url`, `started_at`, `resolved_at`, `created_at`).
- **`weather_cache`**: Fail-safe cache (`id` / key, payload JSON, `rainfall_mm_hr`, `fetched_at`).
- **Storage Buckets (public-read)**: `report-images`, `cleanup-proofs`.

---

## 3. Core AI, ML & Deterministic Logic

### 3.1 Geo Math & Copernicus DEM Depression Index (`geo_math.py`)
- **Haversine Distance** (`R = 6,371,000 m`):
  - $a = \sin^2(\Delta\phi / 2) + \cos(\phi_1)\cos(\phi_2)\sin^2(\Delta\lambda / 2)$
  - $d = 2R \cdot \operatorname{atan2}(\sqrt{a}, \sqrt{1 - a})$
- **Nearest-Drain Matching**: Link closest drain if $d \le 300\text{ m}$; else flag as `Unmapped Zone Alert`.
- **Depression Score** (in `seed_kdmc.py` via Open-Meteo Elevation API, Copernicus DEM 90m):
  - Sample drain + 4 neighbors $\pm 0.00135^\circ$ lat, $\pm 0.00143^\circ$ lng (~150 m away).
  - `depression_score = max(0, avg_neighbor_elev - drain_elev) + (2.5 if is_underpass else 0)`

### 3.2 Model 1 — Supervised Flood Risk Predictor (`train_model.py`, `risk_predictor.py`)
- `RandomForestRegressor(n_estimators=120, max_depth=10, random_state=42)`
- **6-Feature Vector**: `[rainfall_mm_hr, depression_score, pipe_diameter_cm, days_since_cleaned, silt_level_pct, past_flood_count]` → `flood_risk_score` clipped to `[0.0, 100.0]`.
- Train on 1,500 physically calibrated monsoon rows (80/20 split, target $R^2 > 0.92$, $\text{MAE} < 4.5$), saved to `backend/models/risk_model.pkl` (`compress=3`, ~1.5–2.5 MB).
- Live batch inference for 40 drains in `< 15 ms` on CPU + top contributing-factor explanation string.

### 3.3 Model 2 — Unsupervised Chronic Blockage Detector (`hotspot_detector.py`)
- Live `DBSCAN(eps=250.0 / 6371000.0, min_samples=4, metric="haversine")` on `historical_logs` + verified `citizen_reports`.
- Noise (`-1`) ignored; clusters (`>= 0`) output center, radius (capped at 300 m), incident count, dominant cause, affected drains.
- **Frequency Score ($F \in [0, 100]$)**: `F = min(100, drain_incident_count * 12 + (20 if in_hotspot else 0))`

### 3.4 Model 3 — Vision AI Gatekeeper (`vision_gatekeeper.py`)
- Gemini Vision API (`response_mime_type="application/json"`): `is_valid`, `severity` (0–5), `estimated_depth` (`none|ankle|knee|waist`), `detected_cause`, `confidence_score`, `ai_summary`.
- Spam (selfies, dry roads, laptops, indoor rooms, blurry junk) → `is_valid: false` (blocked from boosting drain risk).
- **Citizen Severity Score ($C \in [0, 100]$)**: Max verified `severity` linked to drain within last 24h (and after `last_cleaned_at`) $\times 20$.

### 3.5 Deterministic MPI & Closed-Loop Reset (`mpi_engine.py`)
- $\text{MPI} = \text{round}(0.35 R + 0.25 F + 0.25 C + 0.15 I,\ 1)$
- Tiers: `MPI >= 80` → `CRITICAL` (`#DC2626`); `55 <= MPI < 80` → `HIGH` (`#D97706`); `MPI < 55` → `ROUTINE` (`#059669`).
- **Mark Cleaned Reset**: Sets `drains.last_cleaned_at = NOW()`, `silt_level_pct = 5`, saves `after_image_url`, marks active tasks `resolved` and linked reports `cleared`, and immediately recalculates `R` and `C`.

---

## 4. Backend REST API Contracts (FastAPI)

| Method & Endpoint | Inputs / Params | Core Action |
|---|---|---|
| `GET /health` | None | Verifies `risk_model.pkl` loaded & Supabase reachable |
| `GET /api/drains/risk` | `?sim_rainfall=<float>` | Weather + RF + DBSCAN + MPI; KPIs & drain list |
| `GET /api/hotspots` | None | Live Haversine DBSCAN clusters & noise count |
| `POST /api/reports/submit` | Multipart: `image`, `lat`, `lng` | Upload → Vision Gatekeeper → Snap ≤300m → Ticket |
| `GET /api/reports` | `?include_rejected=false` | List reports newest first + `blocked_spam_count` |
| `GET /api/reports/{ticket}` | Path: `ticket_code` | Public ticket lookup with crew & `after_image_url` |
| `GET /api/maintenance/priorities` | `?sim_rainfall=<float>` | Drains sorted desc by MPI + crew assignments |
| `POST /api/maintenance/assign` | JSON: `drain_id`, `assigned_crew` | Assign crew & update linked reports |
| `PATCH /api/maintenance/{id}/start` | Path: `task_id` | Set `in_progress` & `started_at = NOW()` |
| `PATCH /api/maintenance/{drain_id}/resolve` | Multipart: `after_image`, `worker_notes` | Upload proof, reset drain, recalculate MPI |
| `GET /api/analytics/summary` | `?sim_rainfall=<float>` | Top 5 MPI, ward avgs, causes, 0–100 rain curve |

---

## 5. Phased Implementation Plan & Perfection Gates

- **Phase 0: Repository Bootstrap & Environment Config**
  - Gate: `uvicorn` serves `/health` cleanly and `npm run dev` boots at `localhost:3000`.
  - Commit: `chore: scaffold monorepo structure for backend, frontend, and database`
- **Phase 1: Database Schema, Storage & Seed Data `[DEPLOY STATE 1]`**
  - Gate: 35–40 drains with non-null elevations, 220 `historical_logs`, working storage buckets.
  - Commit: `feat(db): add supabase schema and kdmc elevation seed script`
- **Phase 2: AI/ML Training & Core Deterministic Engines**
  - Gate: `pytest backend/tests/test_geo_mpi.py` passes 100%; `risk_model.pkl` < 3 MB; DBSCAN finds 3–4 clusters.
  - Commit: `feat(ml): train random forest risk model and implement dbscan + mpi engines`
- **Phase 3: FastAPI Backend & Vision AI Gatekeeper `[DEPLOY STATE 2]`**
  - Gate: Swagger UI `/docs` live on Render; `sim_rainfall=0` vs `95` updates scores; spam blocked; flood photo boosts MPI.
  - Commit: `feat(api): complete fastapi endpoints, vision gatekeeper, and render config`
- **Phase 4: Frontend Shell & Officer Command Center (`/officer`)**
  - Gate: Monsoon Simulator updates map/heatmap/queue; `npm run build` passes with zero TS/SSR errors.
  - Commit: `feat(frontend): build officer gis command dashboard and monsoon simulator`
- **Phase 5: Citizen Portal (`/citizen`) & Field Worker App (`/worker`)**
  - Gate: Full closed-loop E2E (Spam blocked → Photo verified → Crew assigned → Marked cleaned → Red flips to Green).
  - Commit: `feat(frontend): implement citizen reporting portal and field worker mobile app`
- **Phase 6: Production Deployment & Demo Readiness `[DEPLOY STATE 3]`**
  - Gate: Zero CORS errors, mobile touch targets verified, offline weather cache fallback confirmed.
  - Commit & Tag: `release: v1.0.0 pravah-ai hackathon production ready`
