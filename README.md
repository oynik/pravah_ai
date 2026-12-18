# Pravah AI — Predictive Urban Waterlogging Intelligence (PS20)

**Pravah AI** is an end-to-end urban drainage & flood intelligence platform built for **Kalyan-Dombivli Municipal Corporation (KDMC)** under Problem Statement PS20. It combines **Copernicus DEM 90m elevation analysis**, **Random Forest flood-risk prediction (`1.86 ms` batch inference)**, **Haversine DBSCAN chronic-hotspot clustering**, **Gemini 2.5 Flash Vision spam & severity verification**, and a **deterministic Maintenance Priority Index (MPI)** with closed-loop field resolution.

---

## Live Services & Documentation

- **Technical Reference Sheet (3-Page PDF)**: [Pravah AI — DevDocs Technical Sheet.pdf](./Pravah%20AI%20%E2%80%94%20DevDocs%20Technical%20Sheet.pdf)
- **Master Blueprint**: [PRAVAH_AI_IMPLEMENTATION_PLAN.md](./PRAVAH_AI_IMPLEMENTATION_PLAN.md)
- **Backend API (Render)**: `https://pravah-ai-yoe6.onrender.com` (`/docs` for Swagger UI, `/health` for readiness)

---

## Architecture Overview

1. **Database (`/database`) — Supabase PostgreSQL + Storage**
   - `drains` (40 KDMC drains with Copernicus DEM `elevation_m` & `depression_score`)
   - `historical_logs` (220 monsoon flood incidents across 4 chronic belts + isolated noise)
   - `citizen_reports` (geotagged photos + Gemini Vision verdicts)
   - `maintenance_tasks` (`pending → assigned → in_progress → resolved` + cleanup proofs)
   - `weather_cache` (fail-safe cache for Open-Meteo rainfall telemetry)
   - Public-read Storage buckets: `report-images`, `cleanup-proofs` (writes strictly via backend `SUPABASE_SERVICE_ROLE_KEY`).

2. **Backend (`/backend`) — FastAPI + AI/ML Engine**
   - **Deterministic Core**: Haversine distance (`R = 6,371,000 m`), nearest-drain snapping (`≤ 300 m` or `Unmapped Zone Alert`), Copernicus DEM Depression Index, MPI (`0.35·R + 0.25·F + 0.25·C + 0.15·I`), and closed-loop reset (`Mark Cleaned`).
   - **Model 1 (Supervised)**: `RandomForestRegressor` (`R² = 0.9817`, `MAE = 2.9041`, `2.27 MB`) predicting flood risk (`0–100`).
   - **Model 2 (Unsupervised)**: Live Haversine `DBSCAN` (`eps = 250 m`, `min_samples = 4`) detecting chronic blockage clusters.
   - **Model 3 (Vision AI)**: Gemini `2.5-flash` strict-JSON gatekeeper rejecting spam and scoring water depth severity (`0–5`).

3. **Frontend (`/frontend`) — Next.js 16 + Tailwind v4 + Leaflet + Recharts**
   - **Officer Command Center (`/officer`)**: Live Open-Meteo + `0–120 mm/hr` Monsoon Simulator slider, interactive OpenStreetMap GIS map (`next/dynamic` `ssr: false`), DBSCAN hotspot rings, `DrainDetailDrawer`, Priority Queue crew dispatch, Citizen Feed with Blocked Spam counter, and Recharts Ward Analytics.
   - **Citizen Portal (`/citizen`)**: Geotagged photo upload (`PinPickerMap`), instant Vision AI verdict card, public commuter safety map, and 3-stage ticket timeline (`Verified → Crew Assigned → Cleared`) with Before/After photos.
   - **Field Worker App (`/worker`)**: Mobile-first work orders sorted by MPI, crew filter, Google Maps navigation, Start Work, and `Mark Cleaned` closed-loop proof upload.

---

## Local Development

### Backend
```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env   # fill SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000
```
Run unit tests: `pytest backend/tests/test_geo_mpi.py -v`

### Frontend
```bash
cd frontend
npm install
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL
npm run dev
```
Open `http://localhost:3000/officer`, `/citizen`, or `/worker`.
