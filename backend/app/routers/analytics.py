"""Analytics router: GET /api/analytics/summary."""

from __future__ import annotations

from collections import Counter, defaultdict

from fastapi import APIRouter, Query

from app.db import get_supabase
from app.ml.hotspot_detector import compute_frequency_score, detect_hotspots
from app.ml.risk_predictor import risk_predictor
from app.schemas import (
    AnalyticsSummaryResponse,
    CauseBreakdownItem,
    DrainRiskItem,
    RainfallCurvePoint,
    WardAverageItem,
)
from app.services.mpi_engine import evaluate_all_drains_state
from app.services.weather_service import get_live_or_cached_weather

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])

CURVE_RAINFALL_STEPS = [0, 20, 40, 60, 80, 100]


@router.get("/summary", response_model=AnalyticsSummaryResponse)
async def get_analytics_summary(
    sim_rainfall: float | None = Query(default=None, ge=0.0, le=200.0),
) -> AnalyticsSummaryResponse:
    """Return top 5 MPI drains, ward averages, cause breakdown, and 0-100 mm/hr risk curve."""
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
    drains = state["scored_drains"]

    # 1. Top 5 MPI drains (already sorted descending)
    top_5 = [DrainRiskItem(**d) for d in drains[:5]]

    # 2. Ward averages
    by_ward: dict[str, list[dict]] = defaultdict(list)
    for d in drains:
        by_ward[d["ward"]].append(d)

    ward_averages = [
        WardAverageItem(
            ward=ward,
            drain_count=len(items),
            avg_mpi=round(sum(x["mpi_score"] for x in items) / len(items), 1),
            avg_risk=round(sum(x["risk_score"] for x in items) / len(items), 1),
            critical_count=sum(1 for x in items if x["priority_tier"] == "CRITICAL"),
        )
        for ward, items in sorted(by_ward.items())
    ]

    # 3. Cause breakdown across historical logs + verified citizen reports
    cause_counter: Counter[str] = Counter()
    for log in state["hist_logs"]:
        c = str(log.get("cause") or "").strip()
        if c:
            cause_counter[c] += 1
    for rep in state["valid_reports"]:
        c = str(rep.get("detected_cause") or "").strip()
        if c and c.lower() != "none":
            cause_counter[c] += 1

    cause_breakdown = [
        CauseBreakdownItem(cause=cause, count=cnt)
        for cause, cnt in cause_counter.most_common()
    ]

    # 4. 0-100 mm/hr rainfall risk curve evaluated via live Random Forest predictor
    raw_drains = supabase.table("drains").select("*").execute().data or []
    past_counts = {d["id"]: d["past_flood_count"] for d in drains}

    rainfall_curve: list[RainfallCurvePoint] = []
    for rain_step in CURVE_RAINFALL_STEPS:
        preds = risk_predictor.predict_batch(
            drains=raw_drains,
            rainfall_mm_hr=float(rain_step),
            past_flood_counts=past_counts,
        )
        scores = [p["risk_score"] for p in preds]
        rainfall_curve.append(
            RainfallCurvePoint(
                rainfall_mm_hr=rain_step,
                avg_risk=round(sum(scores) / len(scores), 1) if scores else 0.0,
                max_risk=round(max(scores), 1) if scores else 0.0,
                critical_drains=sum(1 for s in scores if s >= 75.0),
            )
        )

    return AnalyticsSummaryResponse(
        effective_rainfall_mm_hr=round(effective_rain, 2),
        top_5_drains=top_5,
        ward_averages=ward_averages,
        cause_breakdown=cause_breakdown,
        rainfall_risk_curve=rainfall_curve,
    )
