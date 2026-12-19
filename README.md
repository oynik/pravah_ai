# Pravah AI — Predictive Urban Waterlogging & Drainage Intelligence (PS20)

> **Smart Water. A Better Tomorrow.**  
> **Live Officer Dashboard (Judges):** **https://pravah-ai-black.vercel.app/officer**  
> **Live Citizen App:** https://pravah-ai-black.vercel.app/citizen • **Live Worker App:** https://pravah-ai-black.vercel.app/worker • **API Docs:** https://pravah-ai-yoe6.onrender.com/docs
>
> An end-to-end urban flood intelligence, citizen verification, and closed-loop municipal maintenance platform built for **Kalyan-Dombivli Municipal Corporation (KDMC)** under Problem Statement **PS20**.

---

## Judge Quick-Start Guide (2-Minute Demo Script)

| Portal | Live URL | Target User | Core Capabilities |
| :--- | :--- | :--- | :--- |
| **Officer GIS Command** | https://pravah-ai-black.vercel.app/officer | Municipal Engineers & Ward Officers | Live OSM GIS map, 0–120 mm/hr Monsoon Simulator, DBSCAN hotspot rings, Collective triage (≤300m) with deterministic ward/crew dispatch, 2-tier Command Board, and live Worker audit. |
| **Citizen App** | https://pravah-ai-black.vercel.app/citizen | Daily Commuters & Residents | Mobile-first 2-step upload (`1-Tap GPS` + camera), soothing real-time AI progress wave, instant Gemini Vision spam filter, and auto-updating 3-stage live Ticket Tracker. |
| **Field Worker App** | https://pravah-ai-black.vercel.app/worker | Drainage Cleanup Crews | Mobile-first plain-language workboard ordered strictly **Today → Pending → Completed**, Google Maps turn-by-turn navigation, 1,500m GPS geofence, and AI Vision cleanup proof gatekeeper. |

### 60-Second Live Walkthrough
1. **Predict Surge (`/officer`)**: Open `/officer` and drag the **Monsoon Simulator** to `95 mm/hr`. Watch Random Forest risk scores recalculate across 40+ KDMC drains cleanly in under **2 ms**, highlighting escalated **Priority Zones** on both the GIS map and the amber queue.
2. **Citizen Report + AI Filtering (`/citizen`)**: Upload a flood photo at `Kalyan Station Rd` or `Birla College`. Watch **Gemini 2.5 Flash** verify road waterlogging, reject spam (e.g., indoor laptops/selfies), snap to the nearest drain (≤300m) or flag an `Unmapped Spot`, and return a live tracking ticket (`PRV-2026-...`).
3. **Collective Dispatch Without Collapsing Work (`/officer`)**: Nearby pending reports (≤300m) group into one clean **Area Triage Collective** card for the Officer with deterministic Ward & Crew recommendations. Clicking **Dispatch** splits 1 collective into **N individual worker tasks**.
4. **Anti-Fake Field Resolution (`/worker`)**: Open `/worker` on mobile or desktop. A worker sees **Today's Tasks** first, opens navigation, uploads a proof photo (verified by **IP region + ≤1,500m GPS geofence + Gemini Cleanup Gatekeeper** rejecting fake/uncleaned photos with `HTTP 422`), and resolves each ticket individually.
5. **Instant Cross-Portal Sync**: Watch `/citizen` and `/officer` update notifications and status timelines automatically without refreshing the page.

---

## Live Services & Project Documentation

- **Live Web App (Vercel)**: https://pravah-ai-black.vercel.app (`/officer`, `/citizen`, `/worker`)
- **Live Backend API (Render)**: https://pravah-ai-yoe6.onrender.com (`/docs` for Swagger UI, `/health` for readiness)
- **Technical Reference Sheet (3-Page PDF)**: [Pravah AI — DevDocs Technical Sheet.pdf](./Pravah%20AI%20%E2%80%94%20DevDocs%20Technical%20Sheet.pdf)
- **Master Architecture Blueprint**: [PRAVAH_AI_IMPLEMENTATION_PLAN.md](./PRAVAH_AI_IMPLEMENTATION_PLAN.md)

---

## System Architecture & Working Flowcharts

### 1. Closed-Loop Citizen → Officer → Worker Resolution Flow

```mermaid
flowchart LR
    C["Citizen App (/citizen): 1-Tap GPS + Flood Photo"] --> VG1["Model 3: Gemini 2.5 Flash Vision Gatekeeper"]
    VG1 -->|"Spam / Dry / Indoor"| REJ["Rejected & Logged in Spam Audit"]
    VG1 -->|"Valid Flood (Severity 1-5)"| GEO["Geo Snap: Nearest Drain <= 300m or Unmapped Alert"]
    GEO --> COL["Officer Command (/officer): Area Collective <= 300m"]
    COL -->|"Deterministic Ward + Crew Dispatch"| SPLIT["Expand 1 Collective into N Individual Worker Tasks"]
    SPLIT --> WRK["Worker App (/worker): Today -> Pending -> Done"]
    WRK --> LOC["Dual Proximity Guard: Client IP Audit + GPS <= 1500m"]
    LOC -->|"Outside Region / > 1500m"| BLK1["HTTP 422 Location Mismatch"]
    LOC -->|"Verified On-Site"| VG2["Worker Cleanup Audit (Gemini Vision)"]
    VG2 -->|"Fake / Still Blocked"| BLK2["HTTP 422 Cleanup Rejected"]
    VG2 -->|"Verified Cleaned <= 25% Silt"| CLR["Resolve Task + Update Citizen Ticket + Reset Drain MPI"]
```

### 2. Hybrid Predictive AI & Deterministic Priority Scoring (MPI)

```mermaid
flowchart TD
    IN1["Live Rainfall (Open-Meteo or 0-120 mm/hr Simulator)"] --> RF["Model 1: RandomForestRegressor (R in 0-100)"]
    IN2["Copernicus DEM 90m Depression Score + Silt + Pipe Diameter"] --> RF
    IN3["Historical Logs (220) + Live Verified Citizen Reports"] --> DB["Model 2: Haversine DBSCAN (eps 250m, min_samples 4)"]
    DB --> FS["Frequency Score F in 0-100"]
    CIT["24h Active Citizen Reports x 20"] --> CS["Citizen Severity Score C in 0-100"]
    IMP["Infrastructure Underpass & Criticality"] --> IS["Importance Score I in 0-100"]

    RF --> MPI["Deterministic MPI = 0.35R + 0.25F + 0.25C + 0.15I"]
    FS --> MPI
    CS --> MPI
    IS --> MPI

    MPI -->|"MPI >= 80"| T1["CRITICAL: Dispatch Immediate Jetting / Suction Truck"]
    MPI -->|"MPI 55 - 79"| T2["HIGH: Schedule Pre-Monsoon Desilting Crew"]
    MPI -->|"MPI < 55"| T3["ROUTINE: Standard Grate Check & Preventive Log"]
```

---

## What Makes Pravah AI Unique?

1. **Deterministic Core + Probabilistic AI (Zero LLM Hallucinations in Dispatch)**:
   - Critical municipal math—**Haversine distances**, **Copernicus DEM Depression Index**, **MPI priority weights**, **Ward/Crew routing**, and **Closed-loop reset triggers**—runs deterministically in Python ([geo_math.py](./backend/app/services/geo_math.py), [mpi_engine.py](./backend/app/services/mpi_engine.py)), while AI handles only unstructured visual perception (`Gemini Vision`) and multi-feature runoff regression (`Random Forest`).
2. **Two-Way Vision AI Gatekeeper (Anti-Spam + Anti-Fake Cleanup)**:
   - Stops prank/irrelevant uploads at Citizen intake *and* audits the field worker's "After" cleanup photo so no fake photo can falsely close a municipal work order.
3. **Collective Officer Review → Individual Worker Accountability**:
   - Prevents dashboard flooding for Officers by grouping nearby reports (`≤ 300 m`) into a single reviewable **Collective** card, while automatically expanding upon dispatch into **N individual tasks** so a worker must verify and settle every single reported spot instead of closing 5 citizen complaints with 1 upload.
4. **Dual Worker Verification (IP Audit + On-Site 1,500m GPS Geofence)**:
   - Audits client IP geolocation via `ipwho.is` (blocking foreign VPN traffic while remaining resilient to Indian cellular CGNAT routing) paired with an exact `<= 1,500 m` Haversine GPS proximity check to the exact report coordinates.
5. **10th-Pass Friendly Mobile UX**:
   - Deliberately avoids complex GIS tables on `/citizen` and `/worker`—giving citizens **1-tap GPS + upload** and giving workers plain **Today → Pending → Completed** task steps with clear maps links and real-time flowing progress bars.

---

## Impact of Solution

| Challenge in Municipal Urban Flooding | Pravah AI Impact |
| :--- | :--- |
| Reactive fire-fighting after roads submerge | **Proactive Risk Simulation**: Simulates `0–120 mm/hr` rainfall surges in `< 2 ms` CPU time so teams pre-desilt critical bottlenecks *before* cloudbursts hit. |
| Noisy, duplicate citizen complaints & fake reports | **Automated Vision Gatekeeper + 300m Spatial Grouping**: Filters spam automatically (`Blocked Spam` audit counter) and consolidates duplicate ward alerts into clean area collectives. |
| Unverified or incomplete field drain cleaning | **GPS + Visual Proof Closure**: Prevents closing a citizen ticket until on-site presence (`≤ 1,500 m`) and clean drain photo verification succeed. |
| High-friction citizen reporting & zero status visibility | **Real-Time Closed-Loop Transparency**: Citizens get instant AI depth triage and a live auto-updating Before/After photo timeline (`Verified → Crew Assigned → Cleared`). |

---

## Datasets, AI Models & External References

| Component | Data / Model Source | Exact Details & Attribution |
| :--- | :--- | :--- |
| **Terrain & Elevation** | Copernicus DEM GLO-90 (90m) via Open-Meteo | Sampled in [seed_kdmc.py](./database/seed_kdmc.py) & [maintenance.py](./backend/app/routers/maintenance.py) (`https://api.open-meteo.com/v1/elevation`) to compute physical depression scores. [DOI: 10.5270/ESA-c5d3d65](https://doi.org/10.5270/ESA-c5d3d65) • [Docs](https://open-meteo.com/en/docs/elevation-api) |
| **Live Weather** | Open-Meteo Weather Forecast API | Live `rain` & `precipitation` (`mm/hr`) at KDMC (`19.2403° N, 73.1305° E`) cached fail-safe in Supabase `weather_cache`. [Docs](https://open-meteo.com/en/docs) |
| **GIS Locations & Map** | OpenStreetMap (OSM) | Real Kalyan-Dombivli underpasses, nallahs, and street culverts + live raster tiles. [openstreetmap.org](https://www.openstreetmap.org/) |
| **Flood Risk Model (M1)** | Calibrated Hydrological Generator + `scikit-learn` | `RandomForestRegressor` (`n_estimators=120`, `max_depth=10`) trained on 1,500 physically calibrated monsoon scenarios ([train_model.py](./backend/app/ml/train_model.py), `R² = 0.9817`, `MAE = 2.9041`, `2.27 MB`). |
| **Hotspot Clustering (M2)** | Live `DBSCAN` (`metric="haversine"`) | Computed dynamically over `220` historical monsoon logs + live verified `citizen_reports` (`eps = 250 m`, `min_samples = 4`). |
| **Vision Gatekeeper (M3)** | Pre-trained Gemini 2.5 Flash (`google-genai`) | Zero-shot structured JSON evaluation (`VisionVerdict`, `CleanupVerdict`) for citizen flood grading & cleanup proof verification. [ai.google.dev](https://ai.google.dev) |
| **Worker Origin Guard** | `ipwho.is` + Browser Geolocation API | Client IP audit (`X-Forwarded-For` aware) + `<= 1,500 m` Haversine GPS geofence ([geo_math.py](./backend/app/services/geo_math.py)). [ipwho.is](https://ipwho.is/) |

---

## Monorepo Layout & Local Development

- **`/database`**: PostgreSQL schema ([schema.sql](./database/schema.sql)) + KDMC seed pipeline ([seed_kdmc.py](./database/seed_kdmc.py)) using Supabase Storage (`report-images`, `cleanup-proofs`).
- **`/backend`**: FastAPI REST server, scikit-learn models, Gemini Vision integration, Haversine & MPI engine, and automated tests ([test_geo_mpi.py](./backend/tests/test_geo_mpi.py), [smoke_test.py](./backend/tests/smoke_test.py)).
- **`/frontend`**: Next.js 16 + Tailwind CSS v4 + Leaflet (`next/dynamic` `ssr: false`) + Recharts + live auto-sync (`BroadcastChannel` + background polling).

### Run Backend Locally
```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env   # configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000
```
Run unit tests: `pytest backend/tests/test_geo_mpi.py -v` (`12` passing unit & integration tests).

### Run Frontend Locally
```bash
cd frontend
npm install
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 or Render URL
npm run dev
```
Open `http://localhost:3000/officer`, `/citizen`, or `/worker`.
