"""Citizen Reports router: POST /api/reports/submit, GET /api/reports, GET /api/reports/{ticket}."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile

from app.db import get_supabase
from app.ml.vision_gatekeeper import vision_gatekeeper
from app.schemas import (
    ReportItem,
    ReportSubmitResponse,
    ReportTicketResponse,
    ReportsListResponse,
)
from app.services.geo_math import match_nearest_drain

router = APIRouter(prefix="/api/reports", tags=["Citizen Reports"])

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB


def _generate_ticket_code() -> str:
    year = datetime.now(timezone.utc).year
    digits = 1000 + secrets.randbelow(9000)
    suffix = secrets.token_hex(2).upper()
    return f"PRV-{year}-{digits}{suffix[:2]}"


def _extract_extension(filename: str | None, content_type: str | None) -> str:
    if filename and "." in filename:
        ext = Path(filename).suffix.lower().lstrip(".")
        if ext in {"jpg", "jpeg", "png", "webp"}:
            return ext
    if content_type == "image/png":
        return "png"
    if content_type == "image/webp":
        return "webp"
    return "jpg"


@router.post("/submit", response_model=ReportSubmitResponse)
async def submit_report(
    image: UploadFile = File(...),
    lat: float = Form(...),
    lng: float = Form(...),
) -> ReportSubmitResponse:
    """Upload citizen photo to Supabase Storage, run Gemini Vision Gatekeeper,
    match nearest KDMC drain (<= 300 m), and persist report with ticket code.
    """
    image_bytes = await image.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds 10 MB size limit")

    mime_type = image.content_type or "image/jpeg"
    ext = _extract_extension(image.filename, mime_type)
    ticket_code = _generate_ticket_code()
    storage_path = f"{ticket_code}_{uuid.uuid4().hex[:8]}.{ext}"

    supabase = get_supabase()
    supabase.storage.from_("report-images").upload(
        path=storage_path,
        file=image_bytes,
        file_options={"content-type": mime_type},
    )
    image_url = supabase.storage.from_("report-images").get_public_url(storage_path)

    verdict = vision_gatekeeper.analyze_image(image_bytes=image_bytes, mime_type=mime_type)

    drains = supabase.table("drains").select("id, code, name, lat, lng").execute().data or []
    match = match_nearest_drain(lat=lat, lng=lng, drains=drains)
    matched_drain = match["matched_drain"]

    # Spam rule: rejected photos never link to or boost any drain
    if not verdict.is_valid:
        drain_id = None
        drain_code = None
        drain_name = None
        status = "rejected"
    else:
        drain_id = match["drain_id"]
        drain_code = matched_drain["code"] if matched_drain else None
        drain_name = matched_drain["name"] if matched_drain else None
        status = "verified"

    insert_payload = {
        "ticket_code": ticket_code,
        "drain_id": drain_id,
        "lat": lat,
        "lng": lng,
        "distance_to_drain_m": match["distance_to_drain_m"],
        "image_url": image_url,
        "is_valid": verdict.is_valid,
        "severity": verdict.severity,
        "estimated_depth": verdict.estimated_depth,
        "detected_cause": verdict.detected_cause,
        "confidence_score": verdict.confidence_score,
        "ai_summary": verdict.ai_summary,
        "is_unmapped_zone": bool(match["is_unmapped_zone"]),
        "status": status,
    }
    inserted = supabase.table("citizen_reports").insert(insert_payload).execute().data
    if not inserted:
        raise HTTPException(status_code=500, detail="Failed to store citizen report")
    row = inserted[0]

    return ReportSubmitResponse(
        id=str(row["id"]),
        ticket_code=row["ticket_code"],
        image_url=row["image_url"],
        drain_id=str(row["drain_id"]) if row.get("drain_id") else None,
        drain_code=drain_code,
        drain_name=drain_name,
        distance_to_drain_m=row.get("distance_to_drain_m"),
        is_unmapped_zone=bool(row.get("is_unmapped_zone")),
        alert_label=match["alert_label"] if verdict.is_valid else None,
        status=row["status"],
        verdict=verdict,
        created_at=str(row["created_at"]),
    )


@router.get("", response_model=ReportsListResponse)
def list_reports(
    include_rejected: bool = Query(default=False),
) -> ReportsListResponse:
    """List citizen reports newest first alongside total blocked spam count."""
    supabase = get_supabase()
    all_rows = (
        supabase.table("citizen_reports")
        .select("*")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    drains = supabase.table("drains").select("id, code, name").execute().data or []
    drain_map = {str(d["id"]): d for d in drains}

    blocked_spam_count = sum(1 for r in all_rows if not r.get("is_valid", False))
    filtered = all_rows if include_rejected else [r for r in all_rows if r.get("is_valid", False)]

    items: list[ReportItem] = []
    for r in filtered:
        did = str(r["drain_id"]) if r.get("drain_id") else None
        d_meta = drain_map.get(did) if did else None
        items.append(
            ReportItem(
                id=str(r["id"]),
                ticket_code=r["ticket_code"],
                drain_id=did,
                drain_code=d_meta["code"] if d_meta else None,
                drain_name=d_meta["name"] if d_meta else None,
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

    return ReportsListResponse(
        reports=items,
        total_count=len(items),
        blocked_spam_count=blocked_spam_count,
    )


@router.get("/{ticket_code}", response_model=ReportTicketResponse)
def lookup_ticket(ticket_code: str) -> ReportTicketResponse:
    """Public citizen status lookup including linked crew and after-cleaning proof URL."""
    supabase = get_supabase()
    clean_ticket = ticket_code.strip().upper()
    res = (
        supabase.table("citizen_reports")
        .select("*")
        .eq("ticket_code", clean_ticket)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    if not rows:
        raise HTTPException(status_code=404, detail=f"Ticket {clean_ticket} not found")
    r = rows[0]

    did = str(r["drain_id"]) if r.get("drain_id") else None
    d_meta = None
    latest_task = None

    if did:
        d_rows = supabase.table("drains").select("id, code, name").eq("id", did).limit(1).execute().data
        d_meta = d_rows[0] if d_rows else None

    # Always resolve task strictly for this specific report_id first
    rep_tasks = (
        supabase.table("maintenance_tasks")
        .select("*")
        .eq("report_id", r["id"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
        .data
    )
    if rep_tasks:
        latest_task = rep_tasks[0]
    elif did and r.get("status") != "verified":
        # Legacy fallback only for already-dispatched/cleared reports without report_id
        t_rows = (
            supabase.table("maintenance_tasks")
            .select("*")
            .eq("drain_id", did)
            .is_("report_id", "null")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
            .data
        )
        latest_task = t_rows[0] if t_rows else None

    report_item = ReportItem(
        id=str(r["id"]),
        ticket_code=r["ticket_code"],
        drain_id=did,
        drain_code=d_meta["code"] if d_meta else None,
        drain_name=d_meta["name"] if d_meta else None,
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

    return ReportTicketResponse(
        report=report_item,
        assigned_crew=latest_task.get("assigned_crew") if latest_task else None,
        task_status=latest_task.get("status") if latest_task else None,
        worker_notes=latest_task.get("worker_notes") if latest_task else None,
        after_image_url=latest_task.get("after_image_url") if latest_task else None,
        started_at=str(latest_task["started_at"]) if latest_task and latest_task.get("started_at") else None,
        resolved_at=str(latest_task["resolved_at"]) if latest_task and latest_task.get("resolved_at") else None,
    )
