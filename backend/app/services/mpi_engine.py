"""Deterministic Maintenance Priority Index (MPI) formula, tier classification,
citizen severity scoring, and closed-loop reset helpers.
"""

from __future__ import annotations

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
