"""Pipeline silt audit logging, confined print formatting, and Postgres persistence."""

from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.services.mpi_engine import parse_iso_datetime

logger = logging.getLogger("pravah.silt")

IST_TZ = timezone(timedelta(hours=5, minutes=30))
SILT_PAIR_RE = re.compile(r"Silt:\s*(\d+)\s*%\s*->\s*(\d+)\s*%")


def format_ist_log_timestamp(value: str | datetime) -> str:
    """Format UTC ISO string or datetime cleanly in IST for confined log lines."""
    dt = parse_iso_datetime(value).astimezone(IST_TZ)
    return dt.strftime("%d %b %Y, %I:%M %p IST")


def format_confined_silt_log(
    logged_at: str | datetime,
    drain_code: str,
    drain_name: str,
    silt_before_pct: int,
    silt_after_pct: int,
    assigned_crew: str,
    gps_distance_m: float | None = None,
    worker_ip: str | None = None,
) -> str:
    """Build a single-line confined audit entry recording pipeline, silt delta, and IST timestamp."""
    ist_str = format_ist_log_timestamp(logged_at)
    loc_parts: list[str] = []
    if gps_distance_m is not None:
        loc_parts.append(f"{round(float(gps_distance_m), 1)}m")
    if worker_ip:
        loc_parts.append(f"IP {worker_ip}")
    loc_suffix = f" | Loc: {' • '.join(loc_parts)}" if loc_parts else ""
    crew_label = (assigned_crew or "KDMC Field Rapid Unit").strip()
    return (
        f"[SILT LOG] {ist_str} | Pipe: {drain_code} ({drain_name}) | "
        f"Silt: {int(silt_before_pct)}% -> {int(silt_after_pct)}% | "
        f"Crew: {crew_label}{loc_suffix}"
    )


def _normalize_silt_after(residual_blockage_pct: int) -> int:
    """Clamp verified residual silt percentage cleanly to operational baseline (5-25%)."""
    return max(5, min(25, int(residual_blockage_pct)))


def record_pipeline_silt_log(
    supabase: Any,
    drain_row: dict[str, Any],
    task_id: str | None,
    assigned_crew: str,
    residual_blockage_pct: int,
    after_image_url: str | None,
    ai_summary: str,
    worker_ip: str | None,
    gps_distance_m: float | None,
    logged_at: str,
) -> dict[str, Any]:
    """Emit confined stdout log + persist audit record into Supabase Postgres `pipeline_silt_logs`."""
    drain_id = str(drain_row["id"])
    drain_code = str(drain_row.get("code") or "KDMC-PIPE")
    drain_name = str(drain_row.get("name") or "KDMC Drain Pipeline")
    ward = str(drain_row.get("ward") or "")
    silt_before = max(0, min(100, int(drain_row.get("silt_level_pct") or 0)))
    silt_after = _normalize_silt_after(residual_blockage_pct)

    log_line = format_confined_silt_log(
        logged_at=logged_at,
        drain_code=drain_code,
        drain_name=drain_name,
        silt_before_pct=silt_before,
        silt_after_pct=silt_after,
        assigned_crew=assigned_crew,
        gps_distance_m=gps_distance_m,
        worker_ip=worker_ip,
    )
    print(log_line, flush=True)
    logger.info(log_line)

    payload: dict[str, Any] = {
        "drain_id": drain_id,
        "task_id": task_id,
        "drain_code": drain_code,
        "drain_name": drain_name,
        "ward": ward,
        "silt_before_pct": silt_before,
        "silt_after_pct": silt_after,
        "assigned_crew": assigned_crew,
        "after_image_url": after_image_url,
        "ai_summary": ai_summary,
        "worker_ip": worker_ip,
        "gps_distance_m": gps_distance_m,
        "log_line": log_line,
        "logged_at": logged_at,
    }

    try:
        res = supabase.table("pipeline_silt_logs").insert(payload).execute()
        if res.data and isinstance(res.data, list) and "silt_after_pct" in res.data[0]:
            row = dict(res.data[0])
            row["drain_id"] = str(row["drain_id"])
            row["task_id"] = str(row["task_id"]) if row.get("task_id") else None
            row["id"] = str(row["id"])
            row["logged_at"] = str(row["logged_at"])
            return row
    except Exception as exc:
        print(
            f"[SILT LOG FALLBACK] Postgres table pipeline_silt_logs unavailable ({exc}); "
            f"persisted inside maintenance_tasks & drains.",
            flush=True,
        )

    return {
        "id": str(uuid.uuid4()),
        **payload,
    }


def _extract_silt_from_notes(notes: str, fallback_after: int) -> tuple[int, int]:
    """Recover silt_before_pct and silt_after_pct from stored worker_notes if present."""
    match = SILT_PAIR_RE.search(notes or "")
    if match:
        return int(match.group(1)), int(match.group(2))
    return fallback_after, fallback_after


def fetch_pipeline_silt_logs(
    supabase: Any,
    drain_id: str | None = None,
    limit: int = 50,
    drains_cache: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Fetch pipeline silt audit logs from Postgres (`pipeline_silt_logs` with `maintenance_tasks` fallback)."""
    logs: list[dict[str, Any]] = []
    seen_task_ids: set[str] = set()

    try:
        q = supabase.table("pipeline_silt_logs").select("*").order("logged_at", desc=True).limit(limit)
        if drain_id:
            q = (
                supabase.table("pipeline_silt_logs")
                .select("*")
                .eq("drain_id", drain_id)
                .order("logged_at", desc=True)
                .limit(limit)
            )
        rows = q.execute().data or []
        for row in rows:
            if "silt_after_pct" not in row:
                continue
            tid = str(row["task_id"]) if row.get("task_id") else None
            if tid:
                seen_task_ids.add(tid)
            logs.append(
                {
                    "id": str(row["id"]),
                    "drain_id": str(row["drain_id"]),
                    "task_id": tid,
                    "drain_code": str(row.get("drain_code") or "KDMC-PIPE"),
                    "drain_name": str(row.get("drain_name") or "KDMC Drain Pipeline"),
                    "ward": str(row.get("ward") or ""),
                    "silt_before_pct": int(row.get("silt_before_pct") or 0),
                    "silt_after_pct": int(row.get("silt_after_pct") or 5),
                    "assigned_crew": str(row.get("assigned_crew") or ""),
                    "after_image_url": row.get("after_image_url"),
                    "ai_summary": str(row.get("ai_summary") or ""),
                    "worker_ip": row.get("worker_ip"),
                    "gps_distance_m": row.get("gps_distance_m"),
                    "log_line": str(row.get("log_line") or ""),
                    "logged_at": str(row.get("logged_at") or ""),
                }
            )
    except Exception:
        pass

    if len(logs) >= limit:
        return logs[:limit]

    # Fallback / backfill from resolved maintenance_tasks so pre-migration environments still show history
    try:
        drains = drains_cache
        if drains is None:
            drains = supabase.table("drains").select("id, code, name, ward, silt_level_pct").execute().data or []
        drain_map = {str(d["id"]): d for d in drains if d.get("id") is not None}

        tq = (
            supabase.table("maintenance_tasks")
            .select("*")
            .eq("status", "resolved")
            .order("resolved_at", desc=True)
            .limit(limit)
        )
        if drain_id:
            tq = (
                supabase.table("maintenance_tasks")
                .select("*")
                .eq("drain_id", drain_id)
                .eq("status", "resolved")
                .order("resolved_at", desc=True)
                .limit(limit)
            )
        task_rows = tq.execute().data or []
        for t in task_rows:
            tid = str(t.get("id") or "")
            if tid and tid in seen_task_ids:
                continue
            did = str(t.get("drain_id") or "")
            d = drain_map.get(did)
            if not d:
                continue
            logged_at = str(t.get("resolved_at") or t.get("created_at") or "")
            notes = str(t.get("worker_notes") or "")
            fallback_after = int(d.get("silt_level_pct") or 5)
            s_before, s_after = _extract_silt_from_notes(notes, fallback_after)
            line = (
                notes[notes.index("[SILT LOG]") :]
                if "[SILT LOG]" in notes
                else format_confined_silt_log(
                    logged_at=logged_at,
                    drain_code=str(d.get("code") or "KDMC-PIPE"),
                    drain_name=str(d.get("name") or "KDMC Drain"),
                    silt_before_pct=s_before,
                    silt_after_pct=s_after,
                    assigned_crew=str(t.get("assigned_crew") or "KDMC Crew"),
                )
            )
            logs.append(
                {
                    "id": tid or str(uuid.uuid4()),
                    "drain_id": did,
                    "task_id": tid or None,
                    "drain_code": str(d.get("code") or "KDMC-PIPE"),
                    "drain_name": str(d.get("name") or "KDMC Drain"),
                    "ward": str(d.get("ward") or ""),
                    "silt_before_pct": s_before,
                    "silt_after_pct": s_after,
                    "assigned_crew": str(t.get("assigned_crew") or "KDMC Crew"),
                    "after_image_url": t.get("after_image_url"),
                    "ai_summary": notes,
                    "worker_ip": None,
                    "gps_distance_m": None,
                    "log_line": line,
                    "logged_at": logged_at,
                }
            )
    except Exception:
        pass

    logs.sort(key=lambda item: parse_iso_datetime(item.get("logged_at")), reverse=True)
    return logs[:limit]


def build_latest_silt_map(
    supabase: Any,
    drains: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Build per-drain latest silt log map using `pipeline_silt_logs` + `drains` baseline."""
    latest: dict[str, dict[str, Any]] = {}
    for d in drains:
        did = str(d.get("id"))
        silt_pct = int(d.get("silt_level_pct") or 0)
        cleaned_at = str(d.get("last_cleaned_at") or "")
        latest[did] = {
            "last_silt_logged_at": cleaned_at or None,
            "last_silt_before_pct": None,
            "last_silt_after_pct": silt_pct,
            "last_silt_log_line": (
                f"Pipe {d.get('code')} • Last Clean {format_ist_log_timestamp(cleaned_at)} • Current Silt {silt_pct}%"
                if cleaned_at
                else None
            ),
        }

    recent_logs = fetch_pipeline_silt_logs(supabase, drain_id=None, limit=200, drains_cache=drains)
    seen: set[str] = set()
    for log in recent_logs:
        did = str(log.get("drain_id") or "")
        if not did or did in seen:
            continue
        seen.add(did)
        latest[did] = {
            "last_silt_logged_at": log.get("logged_at"),
            "last_silt_before_pct": log.get("silt_before_pct"),
            "last_silt_after_pct": log.get("silt_after_pct"),
            "last_silt_log_line": log.get("log_line"),
        }

    return latest
