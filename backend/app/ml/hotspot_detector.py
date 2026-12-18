"""Model 2: Unsupervised Chronic Blockage Detector via Haversine DBSCAN."""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
from sklearn.cluster import DBSCAN

from app.services.geo_math import EARTH_RADIUS_M, haversine_distance_m

HOTSPOT_EPS_METERS = 250.0
HOTSPOT_MIN_SAMPLES = 4
MAX_CLUSTER_RADIUS_M = 300.0


def compute_frequency_score(drain_incident_count: int, in_hotspot: bool) -> float:
    """Deterministic Frequency Score F in [0, 100]:
    F = min(100, drain_incident_count * 12 + (20 if in_hotspot else 0))
    """
    raw = (max(0, int(drain_incident_count)) * 12) + (20 if in_hotspot else 0)
    return float(min(100, raw))


def detect_hotspots(
    points: list[dict[str, Any]],
    drains: list[dict[str, Any]] | None = None,
    eps_meters: float = HOTSPOT_EPS_METERS,
    min_samples: int = HOTSPOT_MIN_SAMPLES,
) -> dict[str, Any]:
    """Run live Haversine DBSCAN across combined historical_logs + verified citizen_reports.

    Points labeled -1 are isolated noise; labels >= 0 represent chronic hotspot clusters.
    """
    if not points:
        return {
            "clusters": [],
            "noise_count": 0,
            "total_points": 0,
            "hotspot_drain_ids": set(),
        }

    coords_rad = np.radians([[float(pt["lat"]), float(pt["lng"])] for pt in points])
    db = DBSCAN(
        eps=eps_meters / EARTH_RADIUS_M,
        min_samples=min_samples,
        metric="haversine",
    ).fit(coords_rad)

    labels = db.labels_
    noise_count = int(np.sum(labels == -1))

    drain_lookup = {str(d["id"]): d for d in (drains or []) if d.get("id") is not None}

    grouped: dict[int, list[dict[str, Any]]] = {}
    for pt, label in zip(points, labels):
        lbl = int(label)
        if lbl < 0:
            continue
        grouped.setdefault(lbl, []).append(pt)

    clusters: list[dict[str, Any]] = []
    hotspot_drain_ids: set[str] = set()

    for cluster_id, cluster_pts in grouped.items():
        center_lat = sum(float(p["lat"]) for p in cluster_pts) / len(cluster_pts)
        center_lng = sum(float(p["lng"]) for p in cluster_pts) / len(cluster_pts)

        max_dist = max(
            haversine_distance_m(center_lat, center_lng, float(p["lat"]), float(p["lng"]))
            for p in cluster_pts
        )
        radius_m = round(min(MAX_CLUSTER_RADIUS_M, max(50.0, max_dist)), 1)

        causes = [
            str(p.get("cause") or p.get("detected_cause") or "").strip()
            for p in cluster_pts
        ]
        meaningful_causes = [c for c in causes if c and c.lower() != "none"]
        dominant_cause = (
            Counter(meaningful_causes).most_common(1)[0][0]
            if meaningful_causes
            else "recurring_waterlogging"
        )

        # Collect drains directly referenced by points OR physically inside cluster radius
        cluster_drain_ids: set[str] = {
            str(p["drain_id"]) for p in cluster_pts if p.get("drain_id")
        }
        if drains:
            for d in drains:
                did = str(d.get("id"))
                if haversine_distance_m(center_lat, center_lng, float(d["lat"]), float(d["lng"])) <= max(
                    radius_m, eps_meters
                ):
                    cluster_drain_ids.add(did)

        hotspot_drain_ids.update(cluster_drain_ids)

        affected_codes = sorted(
            str(drain_lookup[did]["code"])
            for did in cluster_drain_ids
            if did in drain_lookup and drain_lookup[did].get("code")
        )
        affected_names = sorted(
            str(drain_lookup[did]["name"])
            for did in cluster_drain_ids
            if did in drain_lookup and drain_lookup[did].get("name")
        )

        clusters.append(
            {
                "cluster_id": cluster_id,
                "center_lat": round(center_lat, 6),
                "center_lng": round(center_lng, 6),
                "radius_m": radius_m,
                "incident_count": len(cluster_pts),
                "dominant_cause": dominant_cause,
                "affected_drain_ids": sorted(cluster_drain_ids),
                "affected_drain_codes": affected_codes,
                "affected_drain_names": affected_names,
            }
        )

    clusters.sort(key=lambda c: c["incident_count"], reverse=True)
    return {
        "clusters": clusters,
        "noise_count": noise_count,
        "total_points": len(points),
        "hotspot_drain_ids": hotspot_drain_ids,
    }
