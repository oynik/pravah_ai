"""Hotspots router: GET /api/hotspots (live Haversine DBSCAN clustering)."""

from __future__ import annotations

from fastapi import APIRouter

from app.db import get_supabase
from app.ml.hotspot_detector import detect_hotspots
from app.schemas import HotspotCluster, HotspotsResponse

router = APIRouter(prefix="/api/hotspots", tags=["Hotspots"])


@router.get("", response_model=HotspotsResponse)
def get_hotspots() -> HotspotsResponse:
    """Run live Haversine DBSCAN (eps=250m, min_samples=4) across historical + verified reports."""
    supabase = get_supabase()
    drains = supabase.table("drains").select("id, code, name, lat, lng").execute().data or []
    hist_logs = supabase.table("historical_logs").select("drain_id, lat, lng, cause").execute().data or []
    valid_reports = (
        supabase.table("citizen_reports")
        .select("drain_id, lat, lng, detected_cause, status")
        .eq("is_valid", True)
        .neq("status", "cleared")
        .execute()
        .data
        or []
    )

    points = [
        {
            "lat": l["lat"],
            "lng": l["lng"],
            "cause": l.get("cause"),
            "drain_id": l.get("drain_id"),
        }
        for l in hist_logs
    ] + [
        {
            "lat": r["lat"],
            "lng": r["lng"],
            "cause": r.get("detected_cause"),
            "drain_id": r.get("drain_id"),
        }
        for r in valid_reports
    ]

    result = detect_hotspots(points, drains)
    return HotspotsResponse(
        clusters=[HotspotCluster(**c) for c in result["clusters"]],
        noise_count=result["noise_count"],
        total_points=result["total_points"],
    )
