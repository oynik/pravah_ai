"""Deterministic Maintenance Priority Index (MPI) formula, tier classification,
citizen severity scoring, and closed-loop reset helpers.
"""

from __future__ import annotations

import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import settings


def clamp_score(value: float) -> float:
    return min(100.0, max(0.0, float(value)))


def parse_iso_datetime(value: str | datetime | None) -> datetime:
    """Parse ISO timestamp string or datetime into a timezone-aware UTC datetime."""
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
    if not value:
        return datetime.fromtimestamp(0, tz=timezone.utc)
    normalized = value.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def compute_citizen_severity_score(
    reports: list[dict[str, Any]],
    drain_id: str,
    last_cleaned_at: str | datetime,
    now: datetime | None = None,
) -> float:
    """Compute Citizen Severity Score C in [0, 100].

    Takes max verified severity (is_valid=True, status!='cleared') linked to drain_id
    within the last 24 hours AND created strictly after last_cleaned_at, multiplied by 20.
    """
    current_time = now or datetime.now(timezone.utc)
    window_start = current_time - timedelta(hours=24)
    cleaned_dt = parse_iso_datetime(last_cleaned_at)
    effective_cutoff = max(window_start, cleaned_dt)

    max_severity = 0
    for rep in reports:
        if rep.get("drain_id") != drain_id:
            continue
        if not rep.get("is_valid", False):
            continue
        if rep.get("status") == "cleared":
            continue
        created_at = parse_iso_datetime(rep.get("created_at"))
        if created_at <= effective_cutoff or created_at > current_time:
            continue
        sev = int(rep.get("severity") or 0)
        if sev > max_severity:
            max_severity = sev

    return clamp_score(max_severity * 20.0)


def classify_mpi_tier(mpi: float) -> dict[str, str]:
    """Map numeric MPI (0-100) to priority tier, recommended action, and map color."""
    if mpi >= 80.0:
        return {
            "priority_tier": "CRITICAL",
            "recommended_action": "Dispatch Immediate Jetting / Suction Truck",
            "map_color": "#DC2626",
        }
    if mpi >= 55.0:
        return {
            "priority_tier": "HIGH",
            "recommended_action": "Schedule Pre-Monsoon Desilting Crew",
            "map_color": "#D97706",
        }
    return {
        "priority_tier": "ROUTINE",
        "recommended_action": "Standard Grate Check & Preventive Log",
        "map_color": "#059669",
    }


def compute_mpi(
    risk_score: float,
    frequency_score: float,
    citizen_score: float,
    importance_score: float,
    weights: tuple[float, float, float, float] | None = None,
) -> dict[str, Any]:
    """Compute deterministic Maintenance Priority Index:
    MPI = round(0.35*R + 0.25*F + 0.25*C + 0.15*I, 1)
    """
    r = clamp_score(risk_score)
    f = clamp_score(frequency_score)
    c = clamp_score(citizen_score)
    i = clamp_score(importance_score)

    w_r, w_f, w_c, w_i = weights or (
        settings.MPI_WEIGHT_RISK,
        settings.MPI_WEIGHT_FREQ,
        settings.MPI_WEIGHT_CITIZEN,
        settings.MPI_WEIGHT_IMPORTANCE,
    )

    raw_mpi = (w_r * r) + (w_f * f) + (w_c * c) + (w_i * i)
    mpi = round(clamp_score(raw_mpi), 1)
    tier_info = classify_mpi_tier(mpi)

    return {
        "mpi_score": mpi,
        "risk_score": round(r, 1),
        "frequency_score": round(f, 1),
        "citizen_score": round(c, 1),
        "importance_score": round(i, 1),
        **tier_info,
    }


def evaluate_all_drains_state(
    supabase: Any,
    rainfall_mm_hr: float,
    risk_predictor: Any,
    detect_hotspots_fn: Any,
    compute_frequency_fn: Any,
) -> dict[str, Any]:
    """Shared pipeline: fetches drains, historical_logs, active citizen_reports, and active tasks,
    runs DBSCAN + Random Forest (<15ms) + deterministic MPI, and returns unified scored state.
    """
    drains_res = supabase.table("drains").select("*").order("code").execute()
    drains = drains_res.data or []

    logs_res = supabase.table("historical_logs").select("id, drain_id, lat, lng, cause").execute()
    hist_logs = logs_res.data or []

    reports_res = (
        supabase.table("citizen_reports")
        .select("*")
        .eq("is_valid", True)
        .order("created_at", desc=True)
        .execute()
    )
    valid_reports = reports_res.data or []

    tasks_res = (
        supabase.table("maintenance_tasks")
        .select("*")
        .neq("status", "resolved")
        .order("created_at", desc=True)
        .execute()
    )
    active_tasks = tasks_res.data or []

    # Map latest active task per drain_id
    active_task_by_drain: dict[str, dict[str, Any]] = {}
    for task in active_tasks:
        did = str(task.get("drain_id"))
        if did not in active_task_by_drain:
            active_task_by_drain[did] = task

    # Combine historical logs + verified non-cleared reports for live DBSCAN
    active_verified_reports = [r for r in valid_reports if r.get("status") != "cleared"]
    combined_points = [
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
        for r in active_verified_reports
    ]

    hotspot_res = detect_hotspots_fn(combined_points, drains)
    hotspot_drain_ids: set[str] = hotspot_res["hotspot_drain_ids"]

    # Historical + verified active report incident counts & latest active photo per drain
    incident_counts: Counter[str] = Counter(str(l["drain_id"]) for l in hist_logs if l.get("drain_id"))
    active_report_count_by_drain: Counter[str] = Counter()
    latest_report_by_drain: dict[str, dict[str, Any]] = {}
    for rep in active_verified_reports:
        did_rep = rep.get("drain_id")
        if did_rep:
            key = str(did_rep)
            incident_counts[key] += 1
            active_report_count_by_drain[key] += 1
            if key not in latest_report_by_drain:
                latest_report_by_drain[key] = rep

    now = datetime.now(timezone.utc)
    t0 = time.perf_counter()
    rf_predictions = risk_predictor.predict_batch(
        drains=drains,
        rainfall_mm_hr=rainfall_mm_hr,
        past_flood_counts=dict(incident_counts),
        now=now,
    )
    inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    from app.services.silt_log_service import build_latest_silt_map

    latest_silt_map = build_latest_silt_map(supabase, drains)

    scored_drains: list[dict[str, Any]] = []
    for drain, rf in zip(drains, rf_predictions):
        did = str(drain["id"])
        in_hotspot = did in hotspot_drain_ids
        freq_score = compute_frequency_fn(incident_counts[did], in_hotspot)
        cit_score = compute_citizen_severity_score(
            reports=valid_reports,
            drain_id=did,
            last_cleaned_at=drain["last_cleaned_at"],
            now=now,
        )
        imp_score = float(drain.get("criticality_score") or 50)
        mpi_data = compute_mpi(rf["risk_score"], freq_score, cit_score, imp_score)
        task = active_task_by_drain.get(did)
        latest_rep = latest_report_by_drain.get(did)
        silt_meta = latest_silt_map.get(did, {})

        scored_drains.append(
            {
                "id": did,
                "code": drain["code"],
                "name": drain["name"],
                "ward": drain["ward"],
                "lat": float(drain["lat"]),
                "lng": float(drain["lng"]),
                "elevation_m": float(drain["elevation_m"]),
                "depression_score": float(drain["depression_score"]),
                "is_underpass": bool(drain["is_underpass"]),
                "pipe_diameter_cm": int(drain["pipe_diameter_cm"]),
                "drain_type": drain["drain_type"],
                "silt_level_pct": int(drain["silt_level_pct"]),
                "criticality_score": int(drain["criticality_score"]),
                "last_cleaned_at": str(drain["last_cleaned_at"]),
                "days_since_cleaned": rf["days_since_cleaned"],
                "past_flood_count": rf["past_flood_count"],
                "in_hotspot": in_hotspot,
                "top_factor": rf["top_factor"],
                "active_task_id": str(task["id"]) if task else None,
                "assigned_crew": task.get("assigned_crew") if task else None,
                "task_status": task.get("status") if task else None,
                "active_report_count": int(active_report_count_by_drain[did]),
                "latest_report_ticket": latest_rep.get("ticket_code") if latest_rep else None,
                "latest_report_image_url": latest_rep.get("image_url") if latest_rep else None,
                "latest_report_at": str(latest_rep["created_at"]) if latest_rep and latest_rep.get("created_at") else None,
                "last_silt_logged_at": silt_meta.get("last_silt_logged_at"),
                "last_silt_before_pct": silt_meta.get("last_silt_before_pct"),
                "last_silt_after_pct": silt_meta.get("last_silt_after_pct"),
                "last_silt_log_line": silt_meta.get("last_silt_log_line"),
                **mpi_data,
            }
        )

    scored_drains.sort(key=lambda d: d["mpi_score"], reverse=True)
    return {
        "scored_drains": scored_drains,
        "hotspot_res": hotspot_res,
        "hist_logs": hist_logs,
        "valid_reports": valid_reports,
        "inference_ms": inference_ms,
    }


KDMC_CREW_ROSTER: list[str] = [
    "Ward A (Kalyan West) — Desilting Crew 1",
    "Ward A (Kalyan West) — Jetting Suction Unit",
    "Ward B (Kalyan East) — Desilting Crew 2",
    "Ward B (Kalyan East) — Nallah Rapid Squad",
    "Ward C (Dombivli West) — Creek & Culvert Crew",
    "Ward D (Dombivli East) — MIDC Rapid Response",
    "Ward E (Shahad & Ambivli) — Underpass Unit",
    "KDMC Central — Emergency Heavy Vacuum Truck",
]


def recommend_dispatch_for_cluster(
    ward: str,
    max_severity: int,
    report_count: int,
) -> dict[str, str]:
    """Deterministically recommend municipal action, priority tier, and ward crew."""
    is_urgent = max_severity >= 4 or (max_severity >= 3 and report_count >= 3) or report_count >= 5
    is_moderate = max_severity >= 2 or report_count >= 2

    if is_urgent:
        tier = "CRITICAL"
        action = "Dispatch Immediate Jetting / Suction Truck"
    elif is_moderate:
        tier = "HIGH"
        action = "Schedule Pre-Monsoon Desilting Crew"
    else:
        tier = "ROUTINE"
        action = "Standard Grate Check & Preventive Log"

    w = ward.lower()
    if "ward a" in w or "kalyan west" in w:
        crew = (
            "Ward A (Kalyan West) — Jetting Suction Unit"
            if is_urgent
            else "Ward A (Kalyan West) — Desilting Crew 1"
        )
    elif "ward b" in w or "kalyan east" in w:
        crew = (
            "Ward B (Kalyan East) — Nallah Rapid Squad"
            if is_urgent
            else "Ward B (Kalyan East) — Desilting Crew 2"
        )
    elif "ward c" in w or "dombivli west" in w:
        crew = "Ward C (Dombivli West) — Creek & Culvert Crew"
    elif "ward d" in w or "dombivli east" in w:
        crew = "Ward D (Dombivli East) — MIDC Rapid Response"
    elif "ward e" in w or "shahad" in w or "ambivli" in w:
        crew = "Ward E (Shahad & Ambivli) — Underpass Unit"
    else:
        crew = (
            "KDMC Central — Emergency Heavy Vacuum Truck"
            if is_urgent
            else "Ward A (Kalyan West) — Desilting Crew 1"
        )

    return {
        "recommended_tier": tier,
        "recommended_action": action,
        "recommended_crew": crew,
    }
