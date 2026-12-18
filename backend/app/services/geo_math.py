"""Deterministic geospatial calculations (Haversine distance, nearest-drain matching,
and Copernicus DEM Depression Index).
"""

from __future__ import annotations

import math
from typing import Any

EARTH_RADIUS_M = 6_371_000.0
MAX_DRAIN_MATCH_DISTANCE_M = 300.0


def haversine_distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return great-circle distance in meters using Earth radius R = 6,371,000 m."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    sin_half_phi = math.sin(d_phi / 2.0)
    sin_half_lambda = math.sin(d_lambda / 2.0)

    a = (sin_half_phi * sin_half_phi) + (
        math.cos(phi1) * math.cos(phi2) * sin_half_lambda * sin_half_lambda
    )
    # Guard against floating-point overshoot > 1.0 on near-antipodal inputs
    a = min(1.0, max(0.0, a))
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_M * c


def compute_depression_score(
    drain_elev_m: float,
    neighbor_elevs_m: list[float],
    is_underpass: bool = False,
) -> float:
    """Compute topographic depression score from drain and ~150m neighbor elevations."""
    if not neighbor_elevs_m:
        base = 0.0
    else:
        avg_neighbor = sum(neighbor_elevs_m) / len(neighbor_elevs_m)
        base = max(0.0, avg_neighbor - drain_elev_m)
    underpass_bonus = 2.5 if is_underpass else 0.0
    return round(base + underpass_bonus, 3)


def match_nearest_drain(
    lat: float,
    lng: float,
    drains: list[dict[str, Any]],
    max_distance_m: float = MAX_DRAIN_MATCH_DISTANCE_M,
) -> dict[str, Any]:
    """Match a citizen GPS coordinate to the closest drain within max_distance_m.

    If no drain exists within 300 m, returns drain_id=None and is_unmapped_zone=True.
    """
    if not drains:
        return {
            "matched_drain": None,
            "drain_id": None,
            "distance_to_drain_m": None,
            "is_unmapped_zone": True,
            "alert_label": "Unmapped Zone Alert",
        }

    closest_drain: dict[str, Any] | None = None
    closest_dist = float("inf")

    for drain in drains:
        dist = haversine_distance_m(lat, lng, float(drain["lat"]), float(drain["lng"]))
        if dist < closest_dist:
            closest_dist = dist
            closest_drain = drain

    rounded_dist = round(closest_dist, 2)
    if closest_drain is not None and closest_dist <= max_distance_m:
        return {
            "matched_drain": closest_drain,
            "drain_id": closest_drain.get("id"),
            "distance_to_drain_m": rounded_dist,
            "is_unmapped_zone": False,
            "alert_label": None,
        }

    return {
        "matched_drain": None,
        "drain_id": None,
        "distance_to_drain_m": rounded_dist,
        "is_unmapped_zone": True,
        "alert_label": "Unmapped Zone Alert",
    }
