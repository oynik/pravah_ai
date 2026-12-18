"""Seed 40 real Kalyan-Dombivli (KDMC) drains, Copernicus DEM elevations,
220 clustered historical waterlogging logs, and 1 weather_cache row into Supabase.

Run from repo root:
    ./backend/.venv/Scripts/python.exe database/seed_kdmc.py
"""

from __future__ import annotations

import os
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from supabase import Client, create_client

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / "backend" / ".env")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

ELEVATION_API_URL = "https://api.open-meteo.com/v1/elevation"
FORECAST_API_URL = "https://api.open-meteo.com/v1/forecast"

# ~150 m neighbor offsets around Kalyan latitude (~19.23 N)
NEIGHBOR_LAT_DELTA = 0.00135
NEIGHBOR_LNG_DELTA = 0.00143

KDMC_CENTER = (19.2403, 73.1305)

# 40 real Kalyan-Dombivli (KDMC) drain locations across 5 wards.
# The first 12 drains form 4 tight hotspot belts (3 drains each within ~220 m);
# the remaining 28 drains are spatially separated (>450 m apart) across KDMC.
KDMC_DRAINS: list[dict[str, Any]] = [
    # --- Cluster 1: Ward A - Kalyan Station & Bail Bazar Belt ---
    {
        "code": "KDMC-W1-001",
        "name": "Kalyan Station Rd Underpass",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2354,
        "lng": 73.1298,
        "is_underpass": True,
        "pipe_diameter_cm": 90,
        "drain_type": "culvert",
        "silt_level_pct": 68,
        "criticality_score": 95,
        "days_since_cleaned": 64,
        "cluster_group": "c1",
    },
    {
        "code": "KDMC-W1-002",
        "name": "Bail Bazar Nallah Junction",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2368,
        "lng": 73.1286,
        "is_underpass": False,
        "pipe_diameter_cm": 110,
        "drain_type": "open",
        "silt_level_pct": 62,
        "criticality_score": 88,
        "days_since_cleaned": 58,
        "cluster_group": "c1",
    },
    {
        "code": "KDMC-W1-003",
        "name": "Shivaji Chowk Storm Culvert",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2361,
        "lng": 73.1309,
        "is_underpass": False,
        "pipe_diameter_cm": 75,
        "drain_type": "closed",
        "silt_level_pct": 55,
        "criticality_score": 90,
        "days_since_cleaned": 52,
        "cluster_group": "c1",
    },
    # --- Cluster 2: Ward B - Waldhuni & Kalyan East Nallah Belt ---
    {
        "code": "KDMC-W2-001",
        "name": "Waldhuni Bridge Nallah",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2292,
        "lng": 73.1404,
        "is_underpass": False,
        "pipe_diameter_cm": 120,
        "drain_type": "open",
        "silt_level_pct": 72,
        "criticality_score": 92,
        "days_since_cleaned": 71,
        "cluster_group": "c2",
    },
    {
        "code": "KDMC-W2-002",
        "name": "Kolsewadi Chakkinala Outfall",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2281,
        "lng": 73.1415,
        "is_underpass": False,
        "pipe_diameter_cm": 100,
        "drain_type": "open",
        "silt_level_pct": 65,
        "criticality_score": 85,
        "days_since_cleaned": 60,
        "cluster_group": "c2",
    },
    {
        "code": "KDMC-W2-003",
        "name": "Tisgaon Naka Culvert",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2301,
        "lng": 73.1419,
        "is_underpass": False,
        "pipe_diameter_cm": 80,
        "drain_type": "culvert",
        "silt_level_pct": 58,
        "criticality_score": 82,
        "days_since_cleaned": 49,
        "cluster_group": "c2",
    },
    # --- Cluster 3: Ward D - Dombivli East MIDC & Manpada Belt ---
    {
        "code": "KDMC-W4-001",
        "name": "Manpada Rd Rail Underpass",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2145,
        "lng": 73.0992,
        "is_underpass": True,
        "pipe_diameter_cm": 85,
        "drain_type": "culvert",
        "silt_level_pct": 66,
        "criticality_score": 91,
        "days_since_cleaned": 63,
        "cluster_group": "c3",
    },
    {
        "code": "KDMC-W4-002",
        "name": "MIDC Phase-2 Box Culvert",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2134,
        "lng": 73.1004,
        "is_underpass": False,
        "pipe_diameter_cm": 95,
        "drain_type": "closed",
        "silt_level_pct": 60,
        "criticality_score": 84,
        "days_since_cleaned": 54,
        "cluster_group": "c3",
    },
    {
        "code": "KDMC-W4-003",
        "name": "Sagaon Chowk Storm Grate",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2153,
        "lng": 73.1006,
        "is_underpass": False,
        "pipe_diameter_cm": 70,
        "drain_type": "grate",
        "silt_level_pct": 54,
        "criticality_score": 78,
        "days_since_cleaned": 46,
        "cluster_group": "c3",
    },
    # --- Cluster 4: Ward C - Dombivli West Kopar & Shastri Nagar Belt ---
    {
        "code": "KDMC-W3-001",
        "name": "Kopar Station Underpass",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2188,
        "lng": 73.0795,
        "is_underpass": True,
        "pipe_diameter_cm": 80,
        "drain_type": "culvert",
        "silt_level_pct": 64,
        "criticality_score": 89,
        "days_since_cleaned": 59,
        "cluster_group": "c4",
    },
    {
        "code": "KDMC-W3-002",
        "name": "Shastri Nagar Nallah Drain",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2197,
        "lng": 73.0808,
        "is_underpass": False,
        "pipe_diameter_cm": 105,
        "drain_type": "open",
        "silt_level_pct": 57,
        "criticality_score": 83,
        "days_since_cleaned": 50,
        "cluster_group": "c4",
    },
    {
        "code": "KDMC-W3-003",
        "name": "Vishnu Nagar Cross Culvert",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2179,
        "lng": 73.0806,
        "is_underpass": False,
        "pipe_diameter_cm": 75,
        "drain_type": "closed",
        "silt_level_pct": 51,
        "criticality_score": 79,
        "days_since_cleaned": 44,
        "cluster_group": "c4",
    },
    # --- Isolated Drains: Ward A - Kalyan West (7 more -> 10 total) ---
    {
        "code": "KDMC-W1-004",
        "name": "Patripul Flyover Approach",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2286,
        "lng": 73.1242,
        "is_underpass": True,
        "pipe_diameter_cm": 95,
        "drain_type": "culvert",
        "silt_level_pct": 42,
        "criticality_score": 87,
        "days_since_cleaned": 38,
    },
    {
        "code": "KDMC-W1-005",
        "name": "Lal Chowki Agra Rd Drain",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2428,
        "lng": 73.1262,
        "is_underpass": False,
        "pipe_diameter_cm": 100,
        "drain_type": "closed",
        "silt_level_pct": 35,
        "criticality_score": 76,
        "days_since_cleaned": 31,
    },
    {
        "code": "KDMC-W1-006",
        "name": "Khadakpada Circle Grate",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2512,
        "lng": 73.1338,
        "is_underpass": False,
        "pipe_diameter_cm": 110,
        "drain_type": "grate",
        "silt_level_pct": 22,
        "criticality_score": 72,
        "days_since_cleaned": 19,
    },
    {
        "code": "KDMC-W1-007",
        "name": "Birla College Rd Culvert",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2468,
        "lng": 73.1394,
        "is_underpass": False,
        "pipe_diameter_cm": 90,
        "drain_type": "closed",
        "silt_level_pct": 28,
        "criticality_score": 74,
        "days_since_cleaned": 25,
    },
    {
        "code": "KDMC-W1-008",
        "name": "Adharwadi Jail Rd Nallah",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2554,
        "lng": 73.1264,
        "is_underpass": False,
        "pipe_diameter_cm": 130,
        "drain_type": "open",
        "silt_level_pct": 40,
        "criticality_score": 68,
        "days_since_cleaned": 34,
    },
    {
        "code": "KDMC-W1-009",
        "name": "Subhash Maidan Grate",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2405,
        "lng": 73.1346,
        "is_underpass": False,
        "pipe_diameter_cm": 85,
        "drain_type": "grate",
        "silt_level_pct": 30,
        "criticality_score": 70,
        "days_since_cleaned": 27,
    },
    {
        "code": "KDMC-W1-010",
        "name": "Durgadi Creek Outfall",
        "ward": "Ward A - Kalyan West",
        "lat": 19.2462,
        "lng": 73.1168,
        "is_underpass": False,
        "pipe_diameter_cm": 150,
        "drain_type": "open",
        "silt_level_pct": 46,
        "criticality_score": 81,
        "days_since_cleaned": 41,
    },
    # --- Isolated Drains: Ward B - Kalyan East (5 more -> 8 total) ---
    {
        "code": "KDMC-W2-004",
        "name": "Katemanivali Main Culvert",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2224,
        "lng": 73.1476,
        "is_underpass": False,
        "pipe_diameter_cm": 90,
        "drain_type": "culvert",
        "silt_level_pct": 38,
        "criticality_score": 71,
        "days_since_cleaned": 33,
    },
    {
        "code": "KDMC-W2-005",
        "name": "Netivali Tekdi Storm Drain",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2356,
        "lng": 73.1472,
        "is_underpass": False,
        "pipe_diameter_cm": 100,
        "drain_type": "closed",
        "silt_level_pct": 24,
        "criticality_score": 64,
        "days_since_cleaned": 21,
    },
    {
        "code": "KDMC-W2-006",
        "name": "Poona Link Rd Junction",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2248,
        "lng": 73.1342,
        "is_underpass": False,
        "pipe_diameter_cm": 85,
        "drain_type": "grate",
        "silt_level_pct": 39,
        "criticality_score": 75,
        "days_since_cleaned": 36,
    },
    {
        "code": "KDMC-W2-007",
        "name": "Vithalwadi Station Culvert",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2288,
        "lng": 73.1538,
        "is_underpass": True,
        "pipe_diameter_cm": 80,
        "drain_type": "culvert",
        "silt_level_pct": 44,
        "criticality_score": 80,
        "days_since_cleaned": 39,
    },
    {
        "code": "KDMC-W2-008",
        "name": "Chakki Naka Grate",
        "ward": "Ward B - Kalyan East",
        "lat": 19.2178,
        "lng": 73.1386,
        "is_underpass": False,
        "pipe_diameter_cm": 95,
        "drain_type": "grate",
        "silt_level_pct": 32,
        "criticality_score": 67,
        "days_since_cleaned": 29,
    },
    # --- Isolated Drains: Ward C - Dombivli West (5 more -> 8 total) ---
    {
        "code": "KDMC-W3-004",
        "name": "Reti Bunder Creek Nallah",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2256,
        "lng": 73.0748,
        "is_underpass": False,
        "pipe_diameter_cm": 140,
        "drain_type": "open",
        "silt_level_pct": 48,
        "criticality_score": 77,
        "days_since_cleaned": 42,
    },
    {
        "code": "KDMC-W3-005",
        "name": "Thakurli Flyover West Drain",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2242,
        "lng": 73.0924,
        "is_underpass": False,
        "pipe_diameter_cm": 95,
        "drain_type": "closed",
        "silt_level_pct": 29,
        "criticality_score": 73,
        "days_since_cleaned": 24,
    },
    {
        "code": "KDMC-W3-006",
        "name": "Gupte Road Storm Grate",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2136,
        "lng": 73.0846,
        "is_underpass": False,
        "pipe_diameter_cm": 85,
        "drain_type": "grate",
        "silt_level_pct": 26,
        "criticality_score": 66,
        "days_since_cleaned": 22,
    },
    {
        "code": "KDMC-W3-007",
        "name": "Mothagaon Creek Culvert",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2122,
        "lng": 73.0736,
        "is_underpass": False,
        "pipe_diameter_cm": 125,
        "drain_type": "open",
        "silt_level_pct": 36,
        "criticality_score": 69,
        "days_since_cleaned": 32,
    },
    {
        "code": "KDMC-W3-008",
        "name": "Subhash Rd West Grate",
        "ward": "Ward C - Dombivli West",
        "lat": 19.2088,
        "lng": 73.0802,
        "is_underpass": False,
        "pipe_diameter_cm": 90,
        "drain_type": "grate",
        "silt_level_pct": 31,
        "criticality_score": 63,
        "days_since_cleaned": 28,
    },
    # --- Isolated Drains: Ward D - Dombivli East (5 more -> 8 total) ---
    {
        "code": "KDMC-W4-004",
        "name": "Phadke Road Central Grate",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2186,
        "lng": 73.0894,
        "is_underpass": False,
        "pipe_diameter_cm": 100,
        "drain_type": "grate",
        "silt_level_pct": 34,
        "criticality_score": 86,
        "days_since_cleaned": 26,
    },
    {
        "code": "KDMC-W4-005",
        "name": "Pendharkar College Culvert",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2082,
        "lng": 73.0958,
        "is_underpass": False,
        "pipe_diameter_cm": 95,
        "drain_type": "culvert",
        "silt_level_pct": 25,
        "criticality_score": 74,
        "days_since_cleaned": 20,
    },
    {
        "code": "KDMC-W4-006",
        "name": "Sunil Nagar Nallah",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2096,
        "lng": 73.1068,
        "is_underpass": False,
        "pipe_diameter_cm": 115,
        "drain_type": "open",
        "silt_level_pct": 41,
        "criticality_score": 70,
        "days_since_cleaned": 35,
    },
    {
        "code": "KDMC-W4-007",
        "name": "Gharda Circle Storm Drain",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2202,
        "lng": 73.1052,
        "is_underpass": False,
        "pipe_diameter_cm": 105,
        "drain_type": "closed",
        "silt_level_pct": 27,
        "criticality_score": 72,
        "days_since_cleaned": 23,
    },
    {
        "code": "KDMC-W4-008",
        "name": "Star Colony Cross Culvert",
        "ward": "Ward D - Dombivli East",
        "lat": 19.2044,
        "lng": 73.1022,
        "is_underpass": False,
        "pipe_diameter_cm": 85,
        "drain_type": "culvert",
        "silt_level_pct": 33,
        "criticality_score": 62,
        "days_since_cleaned": 30,
    },
    # --- Isolated Drains: Ward E - Shahad & Ambivli (6 total) ---
    {
        "code": "KDMC-W5-001",
        "name": "Shahad Flyover Underpass",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2478,
        "lng": 73.1562,
        "is_underpass": True,
        "pipe_diameter_cm": 90,
        "drain_type": "culvert",
        "silt_level_pct": 47,
        "criticality_score": 82,
        "days_since_cleaned": 43,
    },
    {
        "code": "KDMC-W5-002",
        "name": "Birla Gate Ulhas Outfall",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2536,
        "lng": 73.1514,
        "is_underpass": False,
        "pipe_diameter_cm": 135,
        "drain_type": "open",
        "silt_level_pct": 37,
        "criticality_score": 75,
        "days_since_cleaned": 31,
    },
    {
        "code": "KDMC-W5-003",
        "name": "Ambivli Station Rd Culvert",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2618,
        "lng": 73.1642,
        "is_underpass": False,
        "pipe_diameter_cm": 95,
        "drain_type": "culvert",
        "silt_level_pct": 43,
        "criticality_score": 71,
        "days_since_cleaned": 37,
    },
    {
        "code": "KDMC-W5-004",
        "name": "Mohone NRC Rd Nallah",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2662,
        "lng": 73.1578,
        "is_underpass": False,
        "pipe_diameter_cm": 120,
        "drain_type": "open",
        "silt_level_pct": 39,
        "criticality_score": 65,
        "days_since_cleaned": 34,
    },
    {
        "code": "KDMC-W5-005",
        "name": "Kalyan Murbad Rd Drain",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2422,
        "lng": 73.1544,
        "is_underpass": False,
        "pipe_diameter_cm": 100,
        "drain_type": "closed",
        "silt_level_pct": 21,
        "criticality_score": 68,
        "days_since_cleaned": 18,
    },
    {
        "code": "KDMC-W5-006",
        "name": "Gandhare Bridge Approach",
        "ward": "Ward E - Shahad & Ambivli",
        "lat": 19.2594,
        "lng": 73.1332,
        "is_underpass": False,
        "pipe_diameter_cm": 115,
        "drain_type": "open",
        "silt_level_pct": 29,
        "criticality_score": 66,
        "days_since_cleaned": 26,
    },
]

CLUSTER_CONFIG = {
    "c1": {"logs_per_drain": [18, 16, 16], "causes": ["plastic_debris", "silt_buildup", "plastic_debris"]},
    "c2": {"logs_per_drain": [16, 15, 14], "causes": ["encroachment_blockage", "silt_buildup", "encroachment_blockage"]},
    "c3": {"logs_per_drain": [16, 15, 14], "causes": ["industrial_sludge", "plastic_debris", "industrial_sludge"]},
    "c4": {"logs_per_drain": [14, 13, 13], "causes": ["tidal_backflow", "silt_buildup", "tidal_backflow"]},
}


def fetch_copernicus_elevations(drains: list[dict[str, Any]]) -> list[tuple[float, float]]:
    """Batch-fetch Copernicus DEM 90m elevations for each drain + 4 neighbors (~150m)."""
    coords: list[tuple[float, float]] = []
    for d in drains:
        lat, lng = d["lat"], d["lng"]
        coords.extend(
            [
                (lat, lng),
                (lat + NEIGHBOR_LAT_DELTA, lng),
                (lat - NEIGHBOR_LAT_DELTA, lng),
                (lat, lng + NEIGHBOR_LNG_DELTA),
                (lat, lng - NEIGHBOR_LNG_DELTA),
            ]
        )

    all_elevations: list[float] = []
    batch_size = 100  # 20 drains * 5 points per request (Open-Meteo max = 100)
    with httpx.Client(timeout=20.0) as client:
        for i in range(0, len(coords), batch_size):
            batch = coords[i : i + batch_size]
            lats = ",".join(f"{lat:.6f}" for lat, _ in batch)
            lngs = ",".join(f"{lng:.6f}" for _, lng in batch)
            resp = client.get(ELEVATION_API_URL, params={"latitude": lats, "longitude": lngs})
            resp.raise_for_status()
            elevs = resp.json().get("elevation")
            if not elevs or len(elevs) != len(batch) or any(e is None for e in elevs):
                raise RuntimeError(f"Invalid elevation response from Open-Meteo: {resp.text[:200]}")
            all_elevations.extend(float(e) for e in elevs)

    results: list[tuple[float, float]] = []
    for idx, drain in enumerate(drains):
        base = idx * 5
        drain_elev = all_elevations[base]
        neighbor_elevs = all_elevations[base + 1 : base + 5]
        avg_neighbor = sum(neighbor_elevs) / 4.0
        dep_score = max(0.0, avg_neighbor - drain_elev) + (2.5 if drain["is_underpass"] else 0.0)
        results.append((round(drain_elev, 2), round(dep_score, 3)))
    return results


def fetch_live_weather() -> dict[str, Any]:
    """Fetch live Open-Meteo weather for Kalyan center; fallback only on request timeout."""
    lat, lng = KDMC_CENTER
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(
                FORECAST_API_URL,
                params={
                    "latitude": lat,
                    "longitude": lng,
                    "current": "precipitation,rain,weather_code,temperature_2m,relative_humidity_2m",
                    "timezone": "Asia/Kolkata",
                },
            )
            resp.raise_for_status()
            payload = resp.json()
            current = payload.get("current", {})
            rain_val = float(current.get("rain") or current.get("precipitation") or 0.0)
            return {
                "id": "kdmc_current",
                "lat": lat,
                "lng": lng,
                "rainfall_mm_hr": max(0.0, rain_val),
                "payload": payload,
                "fetched_at": datetime.now(timezone.utc).isoformat(),
            }
    except Exception as exc:
        print(f"[WARN] Live Open-Meteo forecast failed ({exc}); seeding fallback weather_cache row.")
        return {
            "id": "kdmc_current",
            "lat": lat,
            "lng": lng,
            "rainfall_mm_hr": 0.0,
            "payload": {"source": "fallback_seed", "current": {"rain": 0.0, "precipitation": 0.0}},
            "fetched_at": datetime.now(timezone.utc).isoformat(),
        }


def ensure_storage_buckets(supabase: Client) -> None:
    existing = {b.name for b in supabase.storage.list_buckets()}
    for bucket in ("report-images", "cleanup-proofs"):
        if bucket not in existing:
            supabase.storage.create_bucket(bucket, options={"public": True})
            print(f"[STORAGE] Created public bucket: {bucket}")
        else:
            print(f"[STORAGE] Verified existing bucket: {bucket}")


def build_historical_logs(drain_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build exactly 220 historical monsoon logs: 180 in 4 tight clusters + 40 isolated noise."""
    rng = random.Random(42)
    now = datetime.now(timezone.utc)
    code_to_row = {row["code"]: row for row in drain_rows}

    logs: list[dict[str, Any]] = []
    cluster_indices: dict[str, int] = {"c1": 0, "c2": 0, "c3": 0, "c4": 0}
    isolated_drains: list[dict[str, Any]] = []

    for meta in KDMC_DRAINS:
        db_row = code_to_row[meta["code"]]
        group = meta.get("cluster_group")
        if group:
            pos = cluster_indices[group]
            cluster_indices[group] += 1
            count = CLUSTER_CONFIG[group]["logs_per_drain"][pos]
            causes = CLUSTER_CONFIG[group]["causes"]
            for j in range(count):
                days_ago = rng.randint(15, 720)
                rain = round(rng.uniform(42.0, 118.0), 1)
                depth = rng.randint(25, 95)
                logs.append(
                    {
                        "drain_id": db_row["id"],
                        "lat": round(db_row["lat"] + rng.uniform(-0.00045, 0.00045), 6),
                        "lng": round(db_row["lng"] + rng.uniform(-0.00045, 0.00045), 6),
                        "logged_at": (now - timedelta(days=days_ago, hours=rng.randint(0, 23))).isoformat(),
                        "rainfall_mm": rain,
                        "water_depth_cm": depth,
                        "cause": causes[j % len(causes)],
                        "cleared_in_hours": round(rng.uniform(2.5, 9.5), 1),
                    }
                )
        else:
            isolated_drains.append(db_row)

    # First 20 isolated drains receive 2 logs each -> 40 noise logs (20 * 2 = 40; total = 220)
    isolated_causes = ["leaf_litter", "grate_clog", "construction_silt", "heavy_downpour"]
    for db_row in isolated_drains[:20]:
        for _ in range(2):
            days_ago = rng.randint(30, 700)
            logs.append(
                {
                    "drain_id": db_row["id"],
                    "lat": round(db_row["lat"] + rng.uniform(-0.0003, 0.0003), 6),
                    "lng": round(db_row["lng"] + rng.uniform(-0.0003, 0.0003), 6),
                    "logged_at": (now - timedelta(days=days_ago, hours=rng.randint(0, 23))).isoformat(),
                    "rainfall_mm": round(rng.uniform(50.0, 105.0), 1),
                    "water_depth_cm": rng.randint(15, 48),
                    "cause": rng.choice(isolated_causes),
                    "cleared_in_hours": round(rng.uniform(1.5, 5.0), 1),
                }
            )

    assert len(logs) == 220, f"Expected 220 historical_logs, built {len(logs)}"
    return logs


def main() -> None:
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env")

    supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    ensure_storage_buckets(supabase)

    print(f"[DEM] Fetching Copernicus DEM 90m elevations for {len(KDMC_DRAINS)} drains (200 points)...")
    elev_results = fetch_copernicus_elevations(KDMC_DRAINS)

    now = datetime.now(timezone.utc)
    drain_payloads: list[dict[str, Any]] = []
    for meta, (elev_m, dep_score) in zip(KDMC_DRAINS, elev_results):
        last_cleaned = (now - timedelta(days=meta["days_since_cleaned"])).isoformat()
        drain_payloads.append(
            {
                "code": meta["code"],
                "name": meta["name"],
                "ward": meta["ward"],
                "lat": meta["lat"],
                "lng": meta["lng"],
                "elevation_m": elev_m,
                "depression_score": dep_score,
                "is_underpass": meta["is_underpass"],
                "pipe_diameter_cm": meta["pipe_diameter_cm"],
                "drain_type": meta["drain_type"],
                "silt_level_pct": meta["silt_level_pct"],
                "criticality_score": meta["criticality_score"],
                "last_cleaned_at": last_cleaned,
            }
        )

    upsert_res = supabase.table("drains").upsert(drain_payloads, on_conflict="code").execute()
    drain_rows = upsert_res.data or []
    print(f"[DB] Upserted {len(drain_rows)} drains.")

    # Re-fetch drains to ensure full UUID mapping even if upsert returned partial fields
    all_drains = supabase.table("drains").select("id, code, lat, lng, elevation_m, depression_score").execute().data
    print(f"[DB] Total drains in Supabase: {len(all_drains)}")

    # Idempotently reset historical_logs for the seeded set so re-runs stay at exact 220 rows
    supabase.table("historical_logs").delete().neq("id", "00000000-0000-0000-0000-000000000000").execute()
    hist_logs = build_historical_logs(all_drains)
    # Insert in 2 batches for clean payload sizing
    for i in range(0, len(hist_logs), 110):
        supabase.table("historical_logs").insert(hist_logs[i : i + 110]).execute()
    print(f"[DB] Inserted {len(hist_logs)} historical_logs.")

    weather_row = fetch_live_weather()
    supabase.table("weather_cache").upsert(weather_row, on_conflict="id").execute()
    print(f"[DB] Upserted weather_cache row (rainfall_mm_hr={weather_row['rainfall_mm_hr']}).")

    sample = all_drains[:3]
    print("[SAMPLE DRAINS]", [(d["code"], d["elevation_m"], d["depression_score"]) for d in sample])
    print("Phase 1 seed complete!")


if __name__ == "__main__":
    main()
