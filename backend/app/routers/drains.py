"""Drains & Risk Scoring router: GET /api/drains/risk and GET /api/drains/{drain_id}."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.db import get_supabase
from app.ml.hotspot_detector import compute_frequency_score, detect_hotspots
from app.ml.risk_predictor import risk_predictor
from app.schemas import DrainDetailResponse, DrainRiskItem, DrainsRiskResponse, PipelineSiltLogItem
from app.services.mpi_engine import evaluate_all_drains_state
from app.services.silt_log_service import fetch_pipeline_silt_logs
from app.services.weather_service import get_live_or_cached_weather

router = APIRouter(prefix="/api/drains", tags=["Drains & Risk"])


@router.get("/risk", response_model=DrainsRiskResponse)
async def get_drains_risk(
    sim_rainfall: float | None = Query(
        default=None,
        ge=0.0,
        le=200.0,
        description="Optional Monsoon Simulator override in mm/hr (0–200)",
    ),
) -> DrainsRiskResponse:
    """Return live or simulated flood risk, DBSCAN hotspot flags, MPI breakdown, and KPIs."""
    supabase = get_supabase()
    weather = await get_live_or_cached_weather(supabase)
    live_rain = float(weather["rainfall_mm_hr"])
    effective_rain = float(sim_rainfall) if sim_rainfall is not None else live_rain
    weather_source = (
        f"monsoon_simulator (live={live_rain} mm/hr via {weather['source']})"
        if sim_rainfall is not None
        else str(weather["source"])
    )

    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=effective_rain,
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    drains = state["scored_drains"]
    clusters = state["hotspot_res"]["clusters"]

    critical_count = sum(1 for d in drains if d["priority_tier"] == "CRITICAL")
    high_count = sum(1 for d in drains if d["priority_tier"] == "HIGH")
    routine_count = sum(1 for d in drains if d["priority_tier"] == "ROUTINE")
    avg_mpi = round(sum(d["mpi_score"] for d in drains) / len(drains), 1) if drains else 0.0

    return DrainsRiskResponse(
        kpis={
            "total_drains": len(drains),
            "critical_count": critical_count,
            "high_count": high_count,
            "routine_count": routine_count,
            "avg_mpi": avg_mpi,
            "active_hotspots": len(clusters),
            "live_rainfall_mm_hr": live_rain,
            "effective_rainfall_mm_hr": round(effective_rain, 2),
            "weather_source": weather_source,
            "inference_ms": state["inference_ms"],
        },
        drains=[DrainRiskItem(**d) for d in drains],
    )


@router.get("/{drain_id}", response_model=DrainDetailResponse)
async def get_drain_detail(
    drain_id: str,
    sim_rainfall: float | None = Query(default=None, ge=0.0, le=200.0),
) -> DrainDetailResponse:
    """Return full R/F/C/I breakdown, historical logs, citizen reports, and tasks for one drain."""
    supabase = get_supabase()
    weather = await get_live_or_cached_weather(supabase)
    effective_rain = float(sim_rainfall) if sim_rainfall is not None else float(weather["rainfall_mm_hr"])

    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=effective_rain,
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    drain = next((d for d in state["scored_drains"] if d["id"] == drain_id), None)
    if drain is None:
        raise HTTPException(status_code=404, detail=f"Drain {drain_id} not found")

    hist_res = (
        supabase.table("historical_logs")
        .select("*")
        .eq("drain_id", drain_id)
        .order("logged_at", desc=True)
        .limit(25)
        .execute()
    )
    rep_res = (
        supabase.table("citizen_reports")
        .select("*")
        .eq("drain_id", drain_id)
        .order("created_at", desc=True)
        .limit(20)
        .execute()
    )
    task_res = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("drain_id", drain_id)
        .order("created_at", desc=True)
        .limit(10)
        .execute()
    )
    silt_logs = fetch_pipeline_silt_logs(
        supabase=supabase,
        drain_id=drain_id,
        limit=20,
        drains_cache=[drain],
    )

    return DrainDetailResponse(
        drain=DrainRiskItem(**drain),
        historical_logs=hist_res.data or [],
        recent_reports=rep_res.data or [],
        maintenance_tasks=task_res.data or [],
        silt_logs=[PipelineSiltLogItem(**item) for item in silt_logs],
    )
