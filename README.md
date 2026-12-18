# Pravah AI — Predictive Urban Waterlogging Intelligence (PS20)

**Pravah AI** is an end-to-end urban drainage & flood intelligence platform built for **Kalyan-Dombivli Municipal Corporation (KDMC)** under Problem Statement PS20. It combines **Copernicus DEM elevation terrain analysis**, **Random Forest flood-risk prediction**, **Haversine DBSCAN chronic-hotspot clustering**, **Gemini Vision spam & severity verification**, and a **deterministic Maintenance Priority Index (MPI)** with closed-loop field resolution.

---

## Architecture Overview

1. **Database (`/database`) — Supabase PostgreSQL + Storage**
   - `drains`: Master ward infrastructure registry with Copernicus DEM elevation & `depression_score`.
   - `historical_logs`: 220+ past monsoon waterlogging incidents for recurrence & DBSCAN clustering.
   - `citizen_reports`: Live geotagged photo reports verified by Gemini Vision AI.
   - `maintenance_tasks`: Officer dispatch & field worker lifecycle (`pending → assigned → in_progress → resolved`).
   - `weather_cache`: Fail-safe cache for Open-Meteo rainfall telemetry.
   - Storage buckets: `report-images` and `cleanup-proofs` (public-read, backend service-role writes).

2. **Backend (`/backend`) — FastAPI + AI/ML Engine**
   - **Deterministic Core**: Haversine distance (`R = 6,371,000 m`), nearest-drain snapping (`≤ 300 m`), DEM Depression Index, MPI scoring (`0.35·R + 0.25·F + 0.25·C + 0.15·I`), and closed-loop reset (`Mark Cleaned`).
   - **Model 1 (Supervised)**: `RandomForestRegressor` predicting drain flood risk (`0–100`) from rainfall, terrain depression, pipe diameter, days since cleaned, silt level, and past flood count.
   - **Model 2 (Unsupervised)**: Live Haversine `DBSCAN` (`eps = 250 m`, `min_samples = 4`) detecting chronic blockage clusters.
   - **Model 3 (Vision AI)**: Gemini Vision strict-JSON gatekeeper rejecting spam (selfies, dry roads, laptops) and scoring water depth severity (`0–5`).

3. **Frontend (`/frontend`) — Next.js + Tailwind + Leaflet + Recharts**
   - **Officer Command Center (`/officer`)**: Live weather + 0–120 mm/hr Monsoon Simulator slider, GIS map with DBSCAN rings, priority queue, crew dispatch, and ward analytics.
   - **Citizen Portal (`/citizen`)**: Geotagged flood reporting with instant AI verdict, public flood safety map, and ticket progress tracker.
   - **Field Worker App (`/worker`)**: Mobile-first work orders with Google Maps navigation and proof-of-cleaning closed-loop reset.

---

## Phased Build Plan

- **Phase 0**: Repository Bootstrap & Environment Config *(Current)*
- **Phase 1**: Supabase Schema, Storage Buckets & KDMC Seed Data (`Deploy State 1`)
- **Phase 2**: AI/ML Training (`risk_model.pkl`) & Deterministic Engines (`geo_math`, `DBSCAN`, `MPI`)
- **Phase 3**: FastAPI REST API, Weather Service & Vision AI Gatekeeper (`Deploy State 2`)
- **Phase 4**: Frontend Shell & Officer Command Center (`/officer`)
- **Phase 5**: Citizen Portal (`/citizen`) & Field Worker App (`/worker`)
- **Phase 6**: Production Deployment (Render + Vercel) & E2E Demo Readiness (`Deploy State 3`)

---

## Local Development (Phase 0)

### Backend
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Verify: `http://localhost:8000/health`

### Frontend
```bash
cd frontend
npm install
npm run dev
```
Verify: `http://localhost:3000`
