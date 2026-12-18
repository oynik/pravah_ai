"""Live Open-Meteo rainfall telemetry with Supabase weather_cache fail-safe fallback."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx
from supabase import Client

FORECAST_API_URL = "https://api.open-meteo.com/v1/forecast"
KDMC_LAT = 19.2403
KDMC_LNG = 73.1305
WEATHER_CACHE_ID = "kdmc_current"


async def get_live_or_cached_weather(supabase: Client) -> dict[str, Any]:
    """Fetch live Open-Meteo rainfall for KDMC and cache it; fallback to weather_cache on timeout/error."""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                FORECAST_API_URL,
                params={
                    "latitude": KDMC_LAT,
                    "longitude": KDMC_LNG,
                    "current": "precipitation,rain,weather_code,temperature_2m,relative_humidity_2m",
                    "timezone": "Asia/Kolkata",
                },
            )
            resp.raise_for_status()
            payload = resp.json()
            current = payload.get("current", {})
            rain_val = float(current.get("rain") or current.get("precipitation") or 0.0)
            rainfall_mm_hr = round(max(0.0, rain_val), 2)
            now_iso = datetime.now(timezone.utc).isoformat()

            supabase.table("weather_cache").upsert(
                {
                    "id": WEATHER_CACHE_ID,
                    "lat": KDMC_LAT,
                    "lng": KDMC_LNG,
                    "rainfall_mm_hr": rainfall_mm_hr,
                    "payload": payload,
                    "fetched_at": now_iso,
                },
                on_conflict="id",
            ).execute()

            return {
                "rainfall_mm_hr": rainfall_mm_hr,
                "source": "open-meteo-live",
                "fetched_at": now_iso,
                "current": current,
            }
    except Exception:
        cached_res = (
            supabase.table("weather_cache")
            .select("*")
            .eq("id", WEATHER_CACHE_ID)
            .limit(1)
            .execute()
        )
        rows = cached_res.data or []
        if rows:
            row = rows[0]
            return {
                "rainfall_mm_hr": round(max(0.0, float(row.get("rainfall_mm_hr") or 0.0)), 2),
                "source": "weather_cache_fallback",
                "fetched_at": row.get("fetched_at"),
                "current": (row.get("payload") or {}).get("current", {}),
            }
        return {
            "rainfall_mm_hr": 0.0,
            "source": "default_zero_fallback",
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "current": {},
        }
