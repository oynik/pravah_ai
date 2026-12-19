"""Deterministic geospatial calculations (Haversine distance, nearest-drain matching,
and Copernicus DEM Depression Index).
"""

from __future__ import annotations

import ipaddress
import math
from typing import Any

import httpx

EARTH_RADIUS_M = 6_371_000.0
MAX_DRAIN_MATCH_DISTANCE_M = 300.0
MAX_WORKER_GPS_DISTANCE_M = 1_500.0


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


def extract_client_ip(headers: Any, client_host: str | None) -> str:
    """Extract client IP behind Render/Vercel proxies (X-Forwarded-For first hop)."""
    xff = headers.get("x-forwarded-for") if headers else None
    if xff:
        first = str(xff).split(",")[0].strip()
        if first:
            return first
    xri = headers.get("x-real-ip") if headers else None
    if xri:
        return str(xri).strip()
    return (client_host or "127.0.0.1").strip()


def _is_private_or_loopback(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved
    except ValueError:
        return True


async def verify_worker_location(
    client_ip: str,
    target_lat: float,
    target_lng: float,
    worker_lat: float | None = None,
    worker_lng: float | None = None,
    max_gps_distance_m: float = MAX_WORKER_GPS_DISTANCE_M,
) -> dict[str, Any]:
    """Dual worker proximity verification:
    1. Audits public client IP via ipwho.is (blocks foreign/VPN IPs outside India; logs ISP/city).
    2. Enforces exact Haversine GPS distance <= max_gps_distance_m from the reported site.
    """
    ip_info: dict[str, Any] = {
        "worker_ip": client_ip,
        "ip_city": "Unknown",
        "ip_region": "Unknown",
        "ip_country_code": "IN",
        "ip_distance_km": None,
    }

    lookup_url = (
        "https://ipwho.is/"
        if _is_private_or_loopback(client_ip)
        else f"https://ipwho.is/{client_ip}"
    )
    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            resp = await client.get(lookup_url)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("success", True):
                    ip_info["worker_ip"] = str(data.get("ip") or client_ip)
                    ip_info["ip_city"] = str(data.get("city") or "Unknown")
                    ip_info["ip_region"] = str(data.get("region") or "Unknown")
                    ip_info["ip_country_code"] = str(data.get("country_code") or "IN")
                    if data.get("latitude") is not None and data.get("longitude") is not None:
                        ip_dist_m = haversine_distance_m(
                            target_lat,
                            target_lng,
                            float(data["latitude"]),
                            float(data["longitude"]),
                        )
                        ip_info["ip_distance_km"] = round(ip_dist_m / 1000.0, 1)
    except Exception:
        # Never crash cleanup workflow if ipwho.is rate-limits or times out
        pass

    if ip_info["ip_country_code"] and ip_info["ip_country_code"] != "IN":
        return {
            **ip_info,
            "gps_distance_m": None,
            "verified": False,
            "reason": (
                f"Worker IP ({ip_info['worker_ip']} — {ip_info['ip_city']}, "
                f"{ip_info['ip_country_code']}) is outside the KDMC India service region."
            ),
        }

    if worker_lat is None or worker_lng is None:
        return {
            **ip_info,
            "gps_distance_m": None,
            "verified": False,
            "reason": (
                "On-site GPS coordinates are required to verify you are near the reported drain. "
                "Please allow browser location access and retry."
            ),
        }

    gps_dist_m = round(
        haversine_distance_m(target_lat, target_lng, float(worker_lat), float(worker_lng)),
        1,
    )
    if gps_dist_m > max_gps_distance_m:
        return {
            **ip_info,
            "gps_distance_m": gps_dist_m,
            "verified": False,
            "reason": (
                f"Worker location is {gps_dist_m:.0f}m away from the reported site "
                f"(must be within {int(max_gps_distance_m)}m; IP: {ip_info['worker_ip']} / {ip_info['ip_city']})."
            ),
        }

    return {
        **ip_info,
        "gps_distance_m": gps_dist_m,
        "verified": True,
        "reason": f"On-site GPS verified ({gps_dist_m:.0f}m from site) • IP {ip_info['worker_ip']} ({ip_info['ip_city']}).",
    }
