"""Maintenance, Collective Dispatch & Verified Closed-Loop Resolution router."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile

from app.db import get_supabase
from app.ml.hotspot_detector import compute_frequency_score, detect_hotspots
from app.ml.risk_predictor import risk_predictor
from app.ml.vision_gatekeeper import vision_gatekeeper
from app.schemas import (
    CollectiveClusterItem,
    CollectivesResponse,
    DrainRiskItem,
    MaintenanceAssignCollectiveRequest,
    MaintenanceAssignCollectiveResponse,
    MaintenanceAssignReportRequest,
    MaintenanceAssignRequest,
    MaintenancePrioritiesResponse,
    MaintenancePriorityItem,
    MaintenanceResolveResponse,
    MaintenanceTaskDetailItem,
    MaintenanceTaskResponse,
    MaintenanceTasksListResponse,
    PipelineSiltLogItem,
    PipelineSiltLogsResponse,
    ReportItem,
)
from app.services.geo_math import (
    compute_depression_score,
    extract_client_ip,
    haversine_distance_m,
    match_nearest_drain,
    verify_worker_location,
)
from app.services.mpi_engine import (
    evaluate_all_drains_state,
    recommend_dispatch_for_cluster,
)
from app.services.silt_log_service import (
    fetch_pipeline_silt_logs,
    format_confined_silt_log,
    record_pipeline_silt_log,
)
from app.services.weather_service import get_live_or_cached_weather

router = APIRouter(prefix="/api/maintenance", tags=["Maintenance"])

MAX_PROOF_BYTES = 10 * 1024 * 1024
COLLECTIVE_RADIUS_M = 300.0


def _required_equipment(priority_tier: str, drain_type: str, is_underpass: bool) -> str:
    if priority_tier == "CRITICAL" or is_underpass:
        return "Jetting & Vacuum Suction Truck"
    if priority_tier == "HIGH" or drain_type in {"open", "culvert"}:
        return "Desilting Crew & Silt Excavator"
    return "Manual Grate Clearing Kit"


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


async def _ensure_drain_for_coordinates(
    supabase: Any,
    lat: float,
    lng: float,
    label_ticket: str,
) -> tuple[dict[str, Any], bool]:
    """Return an existing drain within 300m, or register a new tracked drain node."""
    drains = supabase.table("drains").select("*").execute().data or []
    match = match_nearest_drain(lat, lng, drains, max_distance_m=COLLECTIVE_RADIUS_M)
    if match["matched_drain"] is not None:
        return match["matched_drain"], False

    nearest_ward = "Ward A - Kalyan West"
    if drains:
        closest = min(
            drains,
            key=lambda d: haversine_distance_m(lat, lng, float(d["lat"]), float(d["lng"])),
        )
        nearest_ward = closest["ward"]

    elev_m, dep_score = await _fetch_point_dem(lat, lng)
    new_code = f"KDMC-USR-{secrets.token_hex(2).upper()}"
    inserted = (
        supabase.table("drains")
        .insert(
            {
                "code": new_code,
                "name": f"Citizen Cluster ({label_ticket})",
                "ward": nearest_ward,
                "lat": lat,
                "lng": lng,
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
    if not inserted:
        raise HTTPException(status_code=500, detail="Failed to register drain for collective")
    return inserted[0], True


@router.get("/collectives", response_model=CollectivesResponse)
def get_pending_collectives() -> CollectivesResponse:
    """Group pending verified citizen reports (<= 300m) into single collective reviews
    with AI-recommended ward, municipal action, and dispatch crew.
    """
    supabase = get_supabase()
    drains = supabase.table("drains").select("id, code, name, ward, lat, lng").execute().data or []
    drain_map = {str(d["id"]): d for d in drains}

    pending_rows = (
        supabase.table("citizen_reports")
        .select("*")
        .eq("is_valid", True)
        .eq("status", "verified")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )

    # Spatial grouping: cluster verified reports within 300m of cluster center
    clusters_raw: list[list[dict[str, Any]]] = []
    for rep in pending_rows:
        r_lat, r_lng = float(rep["lat"]), float(rep["lng"])
        placed = False
        for group in clusters_raw:
            c_lat = sum(float(x["lat"]) for x in group) / len(group)
            c_lng = sum(float(x["lng"]) for x in group) / len(group)
            if haversine_distance_m(r_lat, r_lng, c_lat, c_lng) <= COLLECTIVE_RADIUS_M:
                group.append(rep)
                placed = True
                break
        if not placed:
            clusters_raw.append([rep])

    collectives: list[CollectiveClusterItem] = []
    for idx, group in enumerate(clusters_raw):
        c_lat = round(sum(float(x["lat"]) for x in group) / len(group), 6)
        c_lng = round(sum(float(x["lng"]) for x in group) / len(group), 6)
        max_sev = max(int(x.get("severity") or 1) for x in group)

        nearest = None
        nearest_dist: float | None = None
        if drains:
            nearest = min(
                drains,
                key=lambda d: haversine_distance_m(c_lat, c_lng, float(d["lat"]), float(d["lng"])),
            )
            nearest_dist = round(
                haversine_distance_m(c_lat, c_lng, float(nearest["lat"]), float(nearest["lng"])),
                1,
            )

        rec_ward = nearest["ward"] if nearest else "Ward A - Kalyan West"
        rec = recommend_dispatch_for_cluster(rec_ward, max_sev, len(group))

        if nearest and nearest_dist is not None and nearest_dist <= COLLECTIVE_RADIUS_M:
            area_label = f"{nearest['name']} ({nearest['code']})"
        elif len(group) == 1:
            area_label = f"Unmapped Spot • {rec_ward.split(' - ')[0]}"
        else:
            area_label = f"New Unmapped Cluster • {rec_ward.split(' - ')[0]}"

        report_items: list[ReportItem] = []
        for r in group:
            did = str(r["drain_id"]) if r.get("drain_id") else None
            dm = drain_map.get(did) if did else None
            report_items.append(
                ReportItem(
                    id=str(r["id"]),
                    ticket_code=r["ticket_code"],
                    drain_id=did,
                    drain_code=dm["code"] if dm else None,
                    drain_name=dm["name"] if dm else None,
                    lat=float(r["lat"]),
                    lng=float(r["lng"]),
                    distance_to_drain_m=r.get("distance_to_drain_m"),
                    image_url=r["image_url"],
                    is_valid=bool(r["is_valid"]),
                    severity=int(r["severity"]),
                    estimated_depth=r["estimated_depth"],
                    detected_cause=r["detected_cause"],
                    confidence_score=float(r.get("confidence_score") or 0.0),
                    ai_summary=r.get("ai_summary") or "",
                    is_unmapped_zone=bool(r.get("is_unmapped_zone", False)),
                    status=r["status"],
                    created_at=str(r["created_at"]),
                )
            )

        collectives.append(
            CollectiveClusterItem(
                collective_id=f"col-{idx + 1}-{group[0]['ticket_code']}",
                area_label=area_label,
                center_lat=c_lat,
                center_lng=c_lng,
                report_count=len(group),
                max_severity=max_sev,
                nearest_drain_id=str(nearest["id"]) if nearest else None,
                nearest_drain_code=nearest["code"] if nearest else None,
                nearest_drain_name=nearest["name"] if nearest else None,
                nearest_drain_distance_m=nearest_dist,
                recommended_ward=rec_ward,
                recommended_action=rec["recommended_action"],
                recommended_crew=rec["recommended_crew"],
                recommended_tier=rec["recommended_tier"],  # type: ignore[arg-type]
                reports=report_items,
            )
        )

    collectives.sort(key=lambda c: (c.max_severity, c.report_count), reverse=True)
    return CollectivesResponse(
        collectives=collectives,
        total_pending_reports=len(pending_rows),
    )


@router.post("/assign-collective", response_model=MaintenanceAssignCollectiveResponse)
async def assign_collective_to_worker(
    payload: MaintenanceAssignCollectiveRequest,
) -> MaintenanceAssignCollectiveResponse:
    """Officer reviews 1 collective cluster & assigns a crew -> creates 1 individual
    work-order task per citizen report so the worker must verify and clear every spot.
    """
    supabase = get_supabase()
    reports = (
        supabase.table("citizen_reports")
        .select("*")
        .in_("id", payload.report_ids)
        .eq("is_valid", True)
        .execute()
        .data
        or []
    )
    if not reports:
        raise HTTPException(status_code=404, detail="No valid citizen reports found for collective")

    c_lat = sum(float(r["lat"]) for r in reports) / len(reports)
    c_lng = sum(float(r["lng"]) for r in reports) / len(reports)

    # Prefer already-linked drain if present; otherwise snap <=300m or register new drain
    existing_did = next((str(r["drain_id"]) for r in reports if r.get("drain_id")), None)
    if existing_did:
        drain_row = supabase.table("drains").select("*").eq("id", existing_did).limit(1).execute().data[0]
    else:
        drain_row, _ = await _ensure_drain_for_coordinates(
            supabase, c_lat, c_lng, reports[0]["ticket_code"]
        )

    drain_id = str(drain_row["id"])
    d_lat = float(drain_row["lat"])
    d_lng = float(drain_row["lng"])

    weather = await get_live_or_cached_weather(supabase)
    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=float(weather["rainfall_mm_hr"]),
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    drain_score = next((d for d in state["scored_drains"] if d["id"] == drain_id), None)
    mpi_val = drain_score["mpi_score"] if drain_score else None

    crew_name = payload.assigned_crew.strip()
    created_ids: list[str] = []

    for rep in reports:
        rid = str(rep["id"])
        dist = round(haversine_distance_m(float(rep["lat"]), float(rep["lng"]), d_lat, d_lng), 2)
        supabase.table("citizen_reports").update(
            {
                "drain_id": drain_id,
                "distance_to_drain_m": dist,
                "is_unmapped_zone": False,
                "status": "assigned" if rep.get("status") != "cleared" else "cleared",
            }
        ).eq("id", rid).execute()

        # Check if an unresolved task already exists for this exact report
        open_for_rep = (
            supabase.table("maintenance_tasks")
            .select("id")
            .eq("report_id", rid)
            .neq("status", "resolved")
            .limit(1)
            .execute()
            .data
        )
        if open_for_rep:
            tid = str(open_for_rep[0]["id"])
            supabase.table("maintenance_tasks").update(
                {"assigned_crew": crew_name, "status": "assigned", "mpi_at_dispatch": mpi_val}
            ).eq("id", tid).execute()
            created_ids.append(tid)
        else:
            ins = (
                supabase.table("maintenance_tasks")
                .insert(
                    {
                        "drain_id": drain_id,
                        "report_id": rid,
                        "assigned_crew": crew_name,
                        "status": "assigned",
                        "mpi_at_dispatch": mpi_val,
                    }
                )
                .execute()
                .data
            )
            created_ids.append(str(ins[0]["id"]))

    return MaintenanceAssignCollectiveResponse(
        drain_id=drain_id,
        drain_code=drain_row["code"],
        assigned_crew=crew_name,
        created_task_ids=created_ids,
        task_count=len(created_ids),
        message=(
            f"Dispatched {len(created_ids)} individual task(s) on {drain_row['code']} "
            f"to {crew_name}."
        ),
    )


@router.get("/priorities", response_model=MaintenancePrioritiesResponse)
async def get_maintenance_priorities(
    sim_rainfall: float | None = Query(default=None, ge=0.0, le=200.0),
) -> MaintenancePrioritiesResponse:
    """Return individual active per-report work orders + drain-level maintenance priorities."""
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

    report_by_id = {str(r["id"]): r for r in state["valid_reports"]}
    before_photo_by_drain: dict[str, str] = {}
    for rep in state["valid_reports"]:
        did = str(rep.get("drain_id") or "")
        if did and rep.get("status") != "cleared" and did not in before_photo_by_drain:
            before_photo_by_drain[did] = rep["image_url"]

    active_tasks = (
        supabase.table("maintenance_tasks")
        .select("*")
        .neq("status", "resolved")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )

    tasks_by_drain: dict[str, list[dict[str, Any]]] = {}
    for t in active_tasks:
        tasks_by_drain.setdefault(str(t["drain_id"]), []).append(t)

    items: list[MaintenancePriorityItem] = []
    for d in state["scored_drains"]:
        did = d["id"]
        equip = _required_equipment(d["priority_tier"], d["drain_type"], d["is_underpass"])
        drain_obj = DrainRiskItem(**d)
        drain_tasks = tasks_by_drain.get(did, [])

        # Individual per-report tasks must each be settled separately by the worker
        report_tasks = [t for t in drain_tasks if t.get("report_id")]
        if report_tasks:
            for t in report_tasks:
                rid = str(t["report_id"])
                rep = report_by_id.get(rid)
                items.append(
                    MaintenancePriorityItem(
                        drain=drain_obj,
                        required_equipment=equip,
                        before_image_url=rep["image_url"] if rep else before_photo_by_drain.get(did),
                        task_id=str(t["id"]),
                        assigned_crew=t.get("assigned_crew"),
                        task_status=t.get("status"),
                        started_at=str(t["started_at"]) if t.get("started_at") else None,
                        report_id=rid,
                        ticket_code=rep["ticket_code"] if rep else None,
                        report_lat=float(rep["lat"]) if rep else None,
                        report_lng=float(rep["lng"]) if rep else None,
                        report_created_at=str(rep["created_at"]) if rep else None,
                        estimated_depth=rep.get("estimated_depth") if rep else None,
                        report_ai_summary=rep.get("ai_summary") if rep else None,
                    )
                )
            continue

        # Single drain-level task or unscheduled preventive drain card
        first_task = drain_tasks[0] if drain_tasks else None
        items.append(
            MaintenancePriorityItem(
                drain=drain_obj,
                required_equipment=equip,
                before_image_url=before_photo_by_drain.get(did),
                task_id=str(first_task["id"]) if first_task else None,
                assigned_crew=first_task.get("assigned_crew") if first_task else None,
                task_status=first_task.get("status") if first_task else None,
                started_at=(
                    str(first_task["started_at"])
                    if first_task and first_task.get("started_at")
                    else None
                ),
            )
        )

    return MaintenancePrioritiesResponse(
        effective_rainfall_mm_hr=round(effective_rain, 2),
        priorities=items,
    )


@router.get("/tasks", response_model=MaintenanceTasksListResponse)
def list_maintenance_tasks(
    status_filter: str = Query(default="all", pattern="^(all|active|resolved)$"),
    crew: str | None = Query(default=None),
) -> MaintenanceTasksListResponse:
    """List all maintenance tasks (active & completed) enriched with drain and report metadata."""
    supabase = get_supabase()
    task_rows = (
        supabase.table("maintenance_tasks")
        .select("*")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    drains = supabase.table("drains").select("id, code, name, ward, lat, lng").execute().data or []
    drain_map = {str(d["id"]): d for d in drains}

    reports = (
        supabase.table("citizen_reports")
        .select("id, ticket_code, drain_id, image_url, lat, lng, created_at, estimated_depth, severity, ai_summary")
        .execute()
        .data
        or []
    )
    report_by_id = {str(r["id"]): r for r in reports}

    active_count = 0
    resolved_count = 0
    items: list[MaintenanceTaskDetailItem] = []

    for row in task_rows:
        st = str(row.get("status") or "assigned")
        if st == "resolved":
            resolved_count += 1
        else:
            active_count += 1

        if status_filter == "active" and st == "resolved":
            continue
        if status_filter == "resolved" and st != "resolved":
            continue
        if crew and crew != "ALL" and row.get("assigned_crew") != crew:
            continue

        did = str(row["drain_id"])
        drain = drain_map.get(did)
        rid = str(row["report_id"]) if row.get("report_id") else None
        rep = report_by_id.get(rid) if rid else None

        items.append(
            MaintenanceTaskDetailItem(
                id=str(row["id"]),
                drain_id=did,
                drain_code=drain["code"] if drain else "KDMC-DRAIN",
                drain_name=drain["name"] if drain else "KDMC Drain Node",
                ward=drain["ward"] if drain else "KDMC",
                drain_lat=float(drain["lat"]) if drain else 19.2335,
                drain_lng=float(drain["lng"]) if drain else 73.1165,
                assigned_crew=str(row.get("assigned_crew") or "Unassigned"),
                status=st,
                mpi_at_dispatch=row.get("mpi_at_dispatch"),
                worker_notes=str(row.get("worker_notes") or ""),
                after_image_url=row.get("after_image_url"),
                started_at=str(row["started_at"]) if row.get("started_at") else None,
                resolved_at=str(row["resolved_at"]) if row.get("resolved_at") else None,
                created_at=str(row["created_at"]),
                report_id=rid,
                ticket_code=rep["ticket_code"] if rep else None,
                before_image_url=rep["image_url"] if rep else None,
                report_lat=float(rep["lat"]) if rep else None,
                report_lng=float(rep["lng"]) if rep else None,
                report_created_at=str(rep["created_at"]) if rep else None,
                estimated_depth=rep.get("estimated_depth") if rep else None,
                report_severity=int(rep["severity"]) if rep and rep.get("severity") is not None else None,
                report_ai_summary=rep.get("ai_summary") if rep else None,
            )
        )

    return MaintenanceTasksListResponse(
        tasks=items,
        total_count=len(items),
        active_count=active_count,
        resolved_count=resolved_count,
    )


@router.get("/silt-logs", response_model=PipelineSiltLogsResponse)
def list_pipeline_silt_logs(
    drain_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> PipelineSiltLogsResponse:
    """Return latest pipeline silt cleanup audit logs (date cleaned, silt before/after %, crew)."""
    supabase = get_supabase()
    logs = fetch_pipeline_silt_logs(supabase=supabase, drain_id=drain_id, limit=limit)
    return PipelineSiltLogsResponse(
        logs=[PipelineSiltLogItem(**row) for row in logs],
        total_count=len(logs),
    )


@router.post("/assign", response_model=MaintenanceTaskResponse)
async def assign_crew(payload: MaintenanceAssignRequest) -> MaintenanceTaskResponse:
    """Create/update drain dispatch and expand any unassigned verified reports into individual tasks."""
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
    crew_name = payload.assigned_crew.strip()

    # Expand any verified citizen reports linked to this drain into per-report tasks
    linked_reports = (
        supabase.table("citizen_reports")
        .select("id")
        .eq("drain_id", payload.drain_id)
        .eq("is_valid", True)
        .neq("status", "cleared")
        .execute()
        .data
        or []
    )
    if linked_reports:
        collective_res = await assign_collective_to_worker(
            MaintenanceAssignCollectiveRequest(
                report_ids=[str(r["id"]) for r in linked_reports],
                assigned_crew=crew_name,
            )
        )
        first_task = (
            supabase.table("maintenance_tasks")
            .select("*")
            .eq("id", collective_res.created_task_ids[0])
            .limit(1)
            .execute()
            .data[0]
        )
        return MaintenanceTaskResponse(
            task=first_task,
            message=collective_res.message,
        )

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
        task_row = (
            supabase.table("maintenance_tasks")
            .update({"assigned_crew": crew_name, "status": "assigned", "mpi_at_dispatch": mpi_val})
            .eq("id", task_id)
            .execute()
            .data[0]
        )
    else:
        task_row = (
            supabase.table("maintenance_tasks")
            .insert(
                {
                    "drain_id": payload.drain_id,
                    "assigned_crew": crew_name,
                    "status": "assigned",
                    "mpi_at_dispatch": mpi_val,
                }
            )
            .execute()
            .data[0]
        )

    return MaintenanceTaskResponse(
        task=task_row,
        message=f"Assigned {crew_name} to drain {drain_rows[0]['code']}.",
    )


@router.post("/assign-report", response_model=MaintenanceTaskResponse)
async def assign_crew_to_unmapped_report(
    payload: MaintenanceAssignReportRequest,
) -> MaintenanceTaskResponse:
    """Backward-compatible single unmapped report dispatch."""
    col_res = await assign_collective_to_worker(
        MaintenanceAssignCollectiveRequest(
            report_ids=[payload.report_id],
            assigned_crew=payload.assigned_crew,
        )
    )
    supabase = get_supabase()
    task_row = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("id", col_res.created_task_ids[0])
        .limit(1)
        .execute()
        .data[0]
    )
    return MaintenanceTaskResponse(task=task_row, message=col_res.message)


@router.patch("/{task_id}/start", response_model=MaintenanceTaskResponse)
def start_task(task_id: str) -> MaintenanceTaskResponse:
    """Transition a specific maintenance task to 'in_progress'."""
    supabase = get_supabase()
    existing = (
        supabase.table("maintenance_tasks").select("*").eq("id", task_id).limit(1).execute().data
    )
    if not existing:
        raise HTTPException(status_code=404, detail=f"Maintenance task {task_id} not found")

    now_iso = datetime.now(timezone.utc).isoformat()
    task_row = (
        supabase.table("maintenance_tasks")
        .update({"status": "in_progress", "started_at": now_iso})
        .eq("id", task_id)
        .execute()
        .data[0]
    )

    if task_row.get("report_id"):
        supabase.table("citizen_reports").update({"status": "in_progress"}).eq(
            "id", task_row["report_id"]
        ).neq("status", "cleared").execute()
    else:
        supabase.table("citizen_reports").update({"status": "in_progress"}).eq(
            "drain_id", task_row["drain_id"]
        ).eq("is_valid", True).in_("status", ["verified", "assigned"]).execute()

    return MaintenanceTaskResponse(task=task_row, message="Field work started.")


async def _execute_verified_resolution(
    request: Request,
    supabase: Any,
    drain_row: dict[str, Any],
    target_task: dict[str, Any] | None,
    after_image: UploadFile,
    worker_notes: str,
    worker_lat: float | None,
    worker_lng: float | None,
) -> MaintenanceResolveResponse:
    """Shared verification + resolution engine:
    1. Dual Location Guard (Client IP audit + GPS <= 1,500m Haversine geofence)
    2. Gemini Vision Cleanup Proof Audit (rejects fake/garbage/still-blocked photos)
    3. Resolve ONLY this specific task & its linked citizen_report
    4. Full drain reset only once ALL open tasks at the drain are settled
    """
    drain_id = str(drain_row["id"])
    target_lat = float(drain_row["lat"])
    target_lng = float(drain_row["lng"])
    linked_report_id = str(target_task["report_id"]) if target_task and target_task.get("report_id") else None

    if linked_report_id:
        rep_rows = (
            supabase.table("citizen_reports")
            .select("lat, lng")
            .eq("id", linked_report_id)
            .limit(1)
            .execute()
            .data
        )
        if rep_rows:
            target_lat = float(rep_rows[0]["lat"])
            target_lng = float(rep_rows[0]["lng"])

    client_ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    loc_check = await verify_worker_location(
        client_ip=client_ip,
        target_lat=target_lat,
        target_lng=target_lng,
        worker_lat=worker_lat,
        worker_lng=worker_lng,
    )
    if not loc_check["verified"]:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "WORKER_LOCATION_MISMATCH",
                "message": loc_check["reason"],
                "location": loc_check,
            },
        )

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
    clean_notes = worker_notes.strip()
    crew_used = str(
        (target_task.get("assigned_crew") if target_task else None) or "KDMC Field Rapid Unit"
    )
    silt_before = max(0, min(100, int(drain_row.get("silt_level_pct") or 0)))
    silt_after = max(5, min(25, int(cleanup_verdict.residual_blockage_pct)))
    confined_log_line = format_confined_silt_log(
        logged_at=now_iso,
        drain_code=str(drain_row.get("code") or "KDMC-PIPE"),
        drain_name=str(drain_row.get("name") or "KDMC Drain Pipeline"),
        silt_before_pct=silt_before,
        silt_after_pct=silt_after,
        assigned_crew=crew_used,
        gps_distance_m=loc_check.get("gps_distance_m"),
        worker_ip=loc_check.get("worker_ip"),
    )
    combined_notes = (
        f"{clean_notes} | {confined_log_line}" if clean_notes else confined_log_line
    )

    if target_task:
        task_row = (
            supabase.table("maintenance_tasks")
            .update(
                {
                    "status": "resolved",
                    "after_image_url": after_image_url,
                    "worker_notes": combined_notes,
                    "resolved_at": now_iso,
                }
            )
            .eq("id", target_task["id"])
            .execute()
            .data[0]
        )
    else:
        task_row = (
            supabase.table("maintenance_tasks")
            .insert(
                {
                    "drain_id": drain_id,
                    "assigned_crew": crew_used,
                    "status": "resolved",
                    "after_image_url": after_image_url,
                    "worker_notes": combined_notes,
                    "started_at": now_iso,
                    "resolved_at": now_iso,
                }
            )
            .execute()
            .data[0]
        )

    silt_entry = record_pipeline_silt_log(
        supabase=supabase,
        drain_row=drain_row,
        task_id=str(task_row["id"]),
        assigned_crew=crew_used,
        residual_blockage_pct=cleanup_verdict.residual_blockage_pct,
        after_image_url=after_image_url,
        ai_summary=cleanup_verdict.ai_summary,
        worker_ip=loc_check.get("worker_ip"),
        gps_distance_m=loc_check.get("gps_distance_m"),
        logged_at=now_iso,
    )

    if linked_report_id:
        supabase.table("citizen_reports").update({"status": "cleared"}).eq(
            "id", linked_report_id
        ).execute()
    else:
        # Drain-level preventive resolution without individual report tasks
        supabase.table("citizen_reports").update({"status": "cleared"}).eq(
            "drain_id", drain_id
        ).eq("is_valid", True).neq("status", "cleared").execute()

    remaining_tasks = (
        supabase.table("maintenance_tasks")
        .select("id")
        .eq("drain_id", drain_id)
        .neq("status", "resolved")
        .execute()
        .data
        or []
    )
    remaining_count = len(remaining_tasks)

    if remaining_count == 0:
        supabase.table("drains").update(
            {"last_cleaned_at": now_iso, "silt_level_pct": silt_after}
        ).eq("id", drain_id).execute()

    weather = await get_live_or_cached_weather(supabase)
    state = evaluate_all_drains_state(
        supabase=supabase,
        rainfall_mm_hr=float(weather["rainfall_mm_hr"]),
        risk_predictor=risk_predictor,
        detect_hotspots_fn=detect_hotspots,
        compute_frequency_fn=compute_frequency_score,
    )
    updated_drain = next(d for d in state["scored_drains"] if d["id"] == drain_id)

    msg = (
        "Cleanup & location verified! All tasks at this drain settled and MPI reset live."
        if remaining_count == 0
        else f"Task verified & cleared! {remaining_count} task(s) still remaining in this cluster."
    )

    return MaintenanceResolveResponse(
        drain_id=drain_id,
        task=task_row,
        updated_drain=DrainRiskItem(**updated_drain),
        cleanup_verdict=cleanup_verdict,
        location_verification=loc_check,
        remaining_open_tasks=remaining_count,
        silt_log=PipelineSiltLogItem(**silt_entry),
        message=msg,
    )


@router.patch("/tasks/{task_id}/resolve", response_model=MaintenanceResolveResponse)
async def resolve_single_task(
    task_id: str,
    request: Request,
    after_image: UploadFile = File(...),
    worker_notes: str = Form(""),
    worker_lat: float | None = Form(None),
    worker_lng: float | None = Form(None),
) -> MaintenanceResolveResponse:
    """Resolve ONE specific worker task after IP+GPS proximity & Gemini Vision verification."""
    supabase = get_supabase()
    t_rows = (
        supabase.table("maintenance_tasks").select("*").eq("id", task_id).limit(1).execute().data
    )
    if not t_rows:
        raise HTTPException(status_code=404, detail=f"Maintenance task {task_id} not found")
    target_task = t_rows[0]
    drain_row = (
        supabase.table("drains").select("*").eq("id", target_task["drain_id"]).limit(1).execute().data[0]
    )
    return await _execute_verified_resolution(
        request=request,
        supabase=supabase,
        drain_row=drain_row,
        target_task=target_task,
        after_image=after_image,
        worker_notes=worker_notes,
        worker_lat=worker_lat,
        worker_lng=worker_lng,
    )


@router.patch("/{drain_id}/resolve", response_model=MaintenanceResolveResponse)
async def resolve_drain(
    drain_id: str,
    request: Request,
    after_image: UploadFile = File(...),
    worker_notes: str = Form(""),
    worker_lat: float | None = Form(None),
    worker_lng: float | None = Form(None),
) -> MaintenanceResolveResponse:
    """Resolve a drain-level task (or first open task on the drain) with IP+GPS & Vision verification."""
    supabase = get_supabase()
    drain_rows = (
        supabase.table("drains").select("*").eq("id", drain_id).limit(1).execute().data
    )
    if not drain_rows:
        raise HTTPException(status_code=404, detail=f"Drain {drain_id} not found")

    open_tasks = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("drain_id", drain_id)
        .neq("status", "resolved")
        .order("created_at", desc=False)
        .limit(1)
        .execute()
        .data
    )
    target_task = open_tasks[0] if open_tasks else None
    return await _execute_verified_resolution(
        request=request,
        supabase=supabase,
        drain_row=drain_rows[0],
        target_task=target_task,
        after_image=after_image,
        worker_notes=worker_notes,
        worker_lat=worker_lat,
        worker_lng=worker_lng,
    )
