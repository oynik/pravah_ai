"""Maintenance & Closed-Loop Reset router."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile

from app.db import get_supabase
from app.ml.hotspot_detector import compute_frequency_score, detect_hotspots
from app.ml.risk_predictor import risk_predictor
from app.ml.vision_gatekeeper import vision_gatekeeper
from app.schemas import (
    DrainRiskItem,
    MaintenanceAssignReportRequest,
    MaintenanceAssignRequest,
    MaintenancePrioritiesResponse,
    MaintenancePriorityItem,
    MaintenanceResolveResponse,
    MaintenanceTaskResponse,
)
from app.services.geo_math import (
    compute_depression_score,
    haversine_distance_m,
    match_nearest_drain,
)
from app.services.mpi_engine import evaluate_all_drains_state
from app.services.weather_service import get_live_or_cached_weather

router = APIRouter(prefix="/api/maintenance", tags=["Maintenance"])

MAX_PROOF_BYTES = 10 * 1024 * 1024


def _required_equipment(priority_tier: str, drain_type: str, is_underpass: bool) -> str:
    if priority_tier == "CRITICAL" or is_underpass:
        return "Jetting & Vacuum Suction Truck"
    if priority_tier == "HIGH" or drain_type in {"open", "culvert"}:
        return "Desilting Crew & Silt Excavator"
    return "Manual Grate Clearing Kit"


@router.get("/priorities", response_model=MaintenancePrioritiesResponse)
async def get_maintenance_priorities(
    sim_rainfall: float | None = Query(default=None, ge=0.0, le=200.0),
) -> MaintenancePrioritiesResponse:
    """Return drains sorted descending by MPI with active crew assignments & before-photos."""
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

    # Latest active verified report photo per drain for worker "before-photo" preview
    before_photo_by_drain: dict[str, str] = {}
    for rep in state["valid_reports"]:
        did = str(rep.get("drain_id") or "")
        if did and rep.get("status") != "cleared" and did not in before_photo_by_drain:
            before_photo_by_drain[did] = rep["image_url"]

    # Map active task started_at
    active_tasks = (
        supabase.table("maintenance_tasks")
        .select("id, drain_id, started_at")
        .neq("status", "resolved")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    started_by_task = {str(t["id"]): t.get("started_at") for t in active_tasks}

    items: list[MaintenancePriorityItem] = []
    for d in state["scored_drains"]:
        tid = d.get("active_task_id")
        items.append(
            MaintenancePriorityItem(
                drain=DrainRiskItem(**d),
                required_equipment=_required_equipment(
                    d["priority_tier"], d["drain_type"], d["is_underpass"]
                ),
                before_image_url=before_photo_by_drain.get(d["id"]),
                task_id=tid,
                assigned_crew=d.get("assigned_crew"),
                task_status=d.get("task_status"),
                started_at=str(started_by_task[tid]) if tid and started_by_task.get(tid) else None,
            )
        )

    return MaintenancePrioritiesResponse(
        effective_rainfall_mm_hr=round(effective_rain, 2),
        priorities=items,
    )


@router.post("/assign", response_model=MaintenanceTaskResponse)
async def assign_crew(payload: MaintenanceAssignRequest) -> MaintenanceTaskResponse:
    """Create or update an active maintenance task to 'assigned' and sync linked citizen reports."""
    supabase = get_supabase()
    drain_rows = (
        supabase.table("drains").select("id, code").eq("id", payload.drain_id).limit(1).execute().data
    )
    if not drain_rows:
        raise HTTPException(status_code=404, detail=f"Drain {payload.drain_id} not found")

    weather = await get_live_or_cached_weather(supabase)
    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=float(weather["rainfall_mm_hr"]),
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    drain_score = next((d for d in state["scored_drains"] if d["id"] == payload.drain_id), None)
    mpi_val = drain_score["mpi_score"] if drain_score else None

    existing = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("drain_id", payload.drain_id)
        .neq("status", "resolved")
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
    )

    if existing:
        task_id = existing[0]["id"]
        updated = (
            supabase.table("maintenance_tasks")
            .update(
                {
                    "assigned_crew": payload.assigned_crew.strip(),
                    "status": "assigned",
                    "mpi_at_dispatch": mpi_val,
                }
            )
            .eq("id", task_id)
            .execute()
            .data
        )
        task_row = updated[0]
    else:
        inserted = (
            supabase.table("maintenance_tasks")
            .insert(
                {
                    "drain_id": payload.drain_id,
                    "assigned_crew": payload.assigned_crew.strip(),
                    "status": "assigned",
                    "mpi_at_dispatch": mpi_val,
                }
            )
            .execute()
            .data
        )
        task_row = inserted[0]

    # Sync linked verified citizen reports for this drain
    supabase.table("citizen_reports").update({"status": "assigned"}).eq(
        "drain_id", payload.drain_id
    ).eq("is_valid", True).eq("status", "verified").execute()

    return MaintenanceTaskResponse(
        task=task_row,
        message=f"Assigned {payload.assigned_crew.strip()} to drain {drain_rows[0]['code']}.",
    )


async def _fetch_point_dem(lat: float, lng: float) -> tuple[float, float]:
    """Fetch Copernicus DEM 90m elevation + depression score for a newly reported spot."""
    coords = [
        (lat, lng),
        (lat + 0.00135, lng),
        (lat - 0.00135, lng),
        (lat, lng + 0.00143),
        (lat, lng - 0.00143),
    ]
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                "https://api.open-meteo.com/v1/elevation",
                params={
                    "latitude": ",".join(f"{x:.6f}" for x, _ in coords),
                    "longitude": ",".join(f"{y:.6f}" for _, y in coords),
                },
            )
            resp.raise_for_status()
            elevs = resp.json().get("elevation") or []
            if len(elevs) == 5 and all(e is not None for e in elevs):
                center = float(elevs[0])
                neighbors = [float(e) for e in elevs[1:]]
                return round(center, 2), compute_depression_score(center, neighbors, is_underpass=False)
    except Exception:
        pass
    return 10.0, 1.5


@router.post("/assign-report", response_model=MaintenanceTaskResponse)
async def assign_crew_to_unmapped_report(
    payload: MaintenanceAssignReportRequest,
) -> MaintenanceTaskResponse:
    """Register an unmapped citizen report zone as a tracked drain (or snap to an existing
    nearby drain), link all active unmapped reports within 300m, and dispatch the crew.
    """
    supabase = get_supabase()
    rep_rows = (
        supabase.table("citizen_reports")
        .select("*")
        .eq("id", payload.report_id)
        .limit(1)
        .execute()
        .data
    )
    if not rep_rows:
        raise HTTPException(status_code=404, detail=f"Citizen report {payload.report_id} not found")
    rep = rep_rows[0]
    if not rep.get("is_valid"):
        raise HTTPException(status_code=400, detail="Cannot dispatch crew to a rejected spam report")

    rep_lat = float(rep["lat"])
    rep_lng = float(rep["lng"])

    drains = supabase.table("drains").select("*").execute().data or []
    target_drain_id = str(rep["drain_id"]) if rep.get("drain_id") else None

    if not target_drain_id:
        match = match_nearest_drain(rep_lat, rep_lng, drains, max_distance_m=300.0)
        if match["drain_id"]:
            target_drain_id = str(match["drain_id"])

    created_new = False
    if not target_drain_id:
        # Infer nearest drain's ward so Ward Analytics keeps clean KDMC ward groupings
        nearest_ward = "Ward A - Kalyan West"
        if drains:
            closest = min(
                drains,
                key=lambda d: haversine_distance_m(rep_lat, rep_lng, float(d["lat"]), float(d["lng"])),
            )
            nearest_ward = closest["ward"]

        elev_m, dep_score = await _fetch_point_dem(rep_lat, rep_lng)
        new_code = f"KDMC-USR-{secrets.token_hex(2).upper()}"
        inserted_drain = (
            supabase.table("drains")
            .insert(
                {
                    "code": new_code,
                    "name": f"Citizen Alert Spot ({rep['ticket_code']})",
                    "ward": nearest_ward,
                    "lat": rep_lat,
                    "lng": rep_lng,
                    "elevation_m": elev_m,
                    "depression_score": dep_score,
                    "is_underpass": False,
                    "pipe_diameter_cm": 85,
                    "drain_type": "grate",
                    "silt_level_pct": 65,
                    "criticality_score": 75,
                    "last_cleaned_at": (datetime.now(timezone.utc) - timedelta(days=45)).isoformat(),
                }
            )
            .execute()
            .data
        )
        if not inserted_drain:
            raise HTTPException(status_code=500, detail="Failed to register drain for unmapped spot")
        target_drain_id = str(inserted_drain[0]["id"])
        created_new = True

    # Snap this report and any other active unmapped reports within 300m to target_drain_id
    unmapped_rows = (
        supabase.table("citizen_reports")
        .select("id, lat, lng")
        .eq("is_valid", True)
        .is_("drain_id", "null")
        .neq("status", "cleared")
        .execute()
        .data
        or []
    )
    target_drain_row = (
        supabase.table("drains").select("lat, lng, code").eq("id", target_drain_id).limit(1).execute().data[0]
    )
    t_lat = float(target_drain_row["lat"])
    t_lng = float(target_drain_row["lng"])

    for u in unmapped_rows:
        dist = round(haversine_distance_m(float(u["lat"]), float(u["lng"]), t_lat, t_lng), 2)
        if u["id"] == payload.report_id or dist <= 300.0:
            supabase.table("citizen_reports").update(
                {
                    "drain_id": target_drain_id,
                    "distance_to_drain_m": dist,
                    "is_unmapped_zone": False,
                }
            ).eq("id", u["id"]).execute()

    res = await assign_crew(
        MaintenanceAssignRequest(
            drain_id=target_drain_id,
            assigned_crew=payload.assigned_crew,
        )
    )
    if created_new:
        return MaintenanceTaskResponse(
            task=res.task,
            message=f"Mapped new drain {target_drain_row['code']} & assigned {payload.assigned_crew.strip()}.",
        )
    return res


@router.patch("/{task_id}/start", response_model=MaintenanceTaskResponse)
def start_task(task_id: str) -> MaintenanceTaskResponse:
    """Transition a maintenance task to 'in_progress' and record started_at = NOW()."""
    supabase = get_supabase()
    existing = (
        supabase.table("maintenance_tasks").select("*").eq("id", task_id).limit(1).execute().data
    )
    if not existing:
        raise HTTPException(status_code=404, detail=f"Maintenance task {task_id} not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = (
        supabase.table("maintenance_tasks")
        .update({"status": "in_progress", "started_at": now_iso})
        .eq("id", task_id)
        .execute()
        .data
    )
    task_row = updated[0]

    supabase.table("citizen_reports").update({"status": "in_progress"}).eq(
        "drain_id", task_row["drain_id"]
    ).eq("is_valid", True).in_("status", ["verified", "assigned"]).execute()

    return MaintenanceTaskResponse(
        task=task_row,
        message="Field work started.",
    )


@router.patch("/{drain_id}/resolve", response_model=MaintenanceResolveResponse)
async def resolve_drain(
    drain_id: str,
    after_image: UploadFile = File(...),
    worker_notes: str = Form(""),
) -> MaintenanceResolveResponse:
    """Closed-Loop Reset (Mark Cleaned):
    1. Upload cleanup proof image to cleanup-proofs bucket.
    2. Reset drains.last_cleaned_at = NOW() and silt_level_pct = 5.
    3. Mark active maintenance tasks 'resolved' & linked citizen reports 'cleared'.
    4. Recalculate R and MPI live (flipping Red/Amber -> Green).
    """
    supabase = get_supabase()
    drain_rows = (
        supabase.table("drains").select("*").eq("id", drain_id).limit(1).execute().data
    )
    if not drain_rows:
        raise HTTPException(status_code=404, detail=f"Drain {drain_id} not found")

    proof_bytes = await after_image.read()
    if not proof_bytes:
        raise HTTPException(status_code=400, detail="After-cleaning proof image is empty")
    if len(proof_bytes) > MAX_PROOF_BYTES:
        raise HTTPException(status_code=413, detail="Proof image exceeds 10 MB size limit")

    mime_type = after_image.content_type or "image/jpeg"
    cleanup_verdict = vision_gatekeeper.verify_cleanup_proof(
        image_bytes=proof_bytes,
        mime_type=mime_type,
    )
    if not cleanup_verdict.is_valid_drain_scene or not cleanup_verdict.is_cleaned:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "CLEANUP_VERIFICATION_FAILED",
                "message": cleanup_verdict.ai_summary,
                "verdict": cleanup_verdict.model_dump(),
            },
        )

    ext = Path(after_image.filename or "proof.jpg").suffix.lower().lstrip(".")
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        ext = "png" if mime_type == "image/png" else "jpg"

    storage_path = f"cleanup_{drain_id}_{uuid.uuid4().hex[:8]}.{ext}"
    supabase.storage.from_("cleanup-proofs").upload(
        path=storage_path,
        file=proof_bytes,
        file_options={"content-type": mime_type},
    )
    after_image_url = supabase.storage.from_("cleanup-proofs").get_public_url(storage_path)

    now_iso = datetime.now(timezone.utc).isoformat()

    # Deterministic drain reset
    supabase.table("drains").update(
        {
            "last_cleaned_at": now_iso,
            "silt_level_pct": 5,
        }
    ).eq("id", drain_id).execute()

    # Mark active task(s) resolved or record a direct field resolution
    active_tasks = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("drain_id", drain_id)
        .neq("status", "resolved")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )

    if active_tasks:
        task_id = active_tasks[0]["id"]
        resolved_rows = (
            supabase.table("maintenance_tasks")
            .update(
                {
                    "status": "resolved",
                    "after_image_url": after_image_url,
                    "worker_notes": worker_notes.strip(),
                    "resolved_at": now_iso,
                }
            )
            .eq("id", task_id)
            .execute()
            .data
        )
        # Close any other older open tasks for the same drain
        for extra in active_tasks[1:]:
            supabase.table("maintenance_tasks").update(
                {"status": "resolved", "resolved_at": now_iso}
            ).eq("id", extra["id"]).execute()
        task_row = resolved_rows[0]
    else:
        task_row = (
            supabase.table("maintenance_tasks")
            .insert(
                {
                    "drain_id": drain_id,
                    "assigned_crew": "Rapid Response Crew",
                    "status": "resolved",
                    "after_image_url": after_image_url,
                    "worker_notes": worker_notes.strip(),
                    "started_at": now_iso,
                    "resolved_at": now_iso,
                }
            )
            .execute()
            .data[0]
        )

    # Mark linked verified citizen reports as cleared
    supabase.table("citizen_reports").update({"status": "cleared"}).eq(
        "drain_id", drain_id
    ).eq("is_valid", True).neq("status", "cleared").execute()

    # Immediately recalculate R, C, and MPI live
    weather = await get_live_or_cached_weather(supabase)
    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=float(weather["rainfall_mm_hr"]),
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    updated_drain = next(d for d in state["scored_drains"] if d["id"] == drain_id)

    return MaintenanceResolveResponse(
        drain_id=drain_id,
        task=task_row,
        updated_drain=DrainRiskItem(**updated_drain),
        cleanup_verdict=cleanup_verdict,
        message="Cleanup verified by Gemini Vision AI. Drain marked cleaned and MPI recalculated live.",
    )
