"""Phase 2 Unit & Artifact Tests for Haversine Geo Math, DBSCAN, MPI, and RiskPredictor."""

from __future__ import annotations

import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ml.hotspot_detector import compute_frequency_score, detect_hotspots
from app.ml.risk_predictor import DEFAULT_MODEL_PATH, RiskPredictor
from app.services.geo_math import (
    compute_depression_score,
    haversine_distance_m,
    match_nearest_drain,
)
from app.services.mpi_engine import (
    classify_mpi_tier,
    compute_citizen_severity_score,
    compute_mpi,
)
from app.services.weather_service import get_live_or_cached_weather


def test_haversine_distance_properties() -> None:
    assert haversine_distance_m(19.2354, 73.1298, 19.2354, 73.1298) == 0.0

    # Kalyan Station Rd Underpass -> Bail Bazar Nallah (~200 m)
    d1 = haversine_distance_m(19.2354, 73.1298, 19.2368, 73.1286)
    d2 = haversine_distance_m(19.2368, 73.1286, 19.2354, 73.1298)
    assert abs(d1 - d2) < 1e-6
    assert 150.0 < d1 < 250.0

    # Kalyan Station -> Dombivli Kopar (~5.5 km)
    far = haversine_distance_m(19.2354, 73.1298, 19.2188, 73.0795)
    assert 5000.0 < far < 6200.0


def test_match_nearest_drain_within_and_outside_300m() -> None:
    drains = [
        {"id": "d-1", "code": "KDMC-W1-001", "lat": 19.2354, "lng": 73.1298},
        {"id": "d-2", "code": "KDMC-W3-001", "lat": 19.2188, "lng": 73.0795},
    ]

    near = match_nearest_drain(19.2362, 73.1303, drains)
    assert near["drain_id"] == "d-1"
    assert near["is_unmapped_zone"] is False
    assert near["distance_to_drain_m"] <= 300.0
    assert near["alert_label"] is None

    unmapped = match_nearest_drain(19.3000, 73.2000, drains)
    assert unmapped["drain_id"] is None
    assert unmapped["is_unmapped_zone"] is True
    assert unmapped["distance_to_drain_m"] > 300.0
    assert unmapped["alert_label"] == "Unmapped Zone Alert"


def test_depression_score_formula() -> None:
    # Neighbor average = 14.0, drain = 11.5 -> base 2.5; underpass +2.5 -> 5.0
    score_underpass = compute_depression_score(11.5, [13.0, 14.0, 15.0, 14.0], is_underpass=True)
    assert score_underpass == 5.0

    # Higher elevation than neighbors clamps base at 0.0
    score_ridge = compute_depression_score(22.0, [18.0, 19.0, 20.0, 19.0], is_underpass=False)
    assert score_ridge == 0.0


def test_dbscan_clustering_and_frequency_bounds() -> None:
    # 5 tight points (~30m apart) + 2 isolated points (>1 km away)
    points = [
        {"lat": 19.2354, "lng": 73.1298, "cause": "plastic_debris", "drain_id": "d-1"},
        {"lat": 19.2356, "lng": 73.1299, "cause": "plastic_debris", "drain_id": "d-1"},
        {"lat": 19.2355, "lng": 73.1297, "cause": "silt_buildup", "drain_id": "d-1"},
        {"lat": 19.2353, "lng": 73.1300, "cause": "plastic_debris", "drain_id": "d-1"},
        {"lat": 19.2357, "lng": 73.1296, "cause": "plastic_debris", "drain_id": "d-1"},
        {"lat": 19.2600, "lng": 73.1600, "cause": "leaf_litter", "drain_id": "d-99"},
        {"lat": 19.2050, "lng": 73.0700, "cause": "grate_clog", "drain_id": "d-98"},
    ]
    res = detect_hotspots(points)
    assert len(res["clusters"]) == 1
    assert res["noise_count"] == 2
    assert res["clusters"][0]["incident_count"] == 5
    assert res["clusters"][0]["dominant_cause"] == "plastic_debris"
    assert res["clusters"][0]["radius_m"] <= 300.0
    assert "d-1" in res["hotspot_drain_ids"]
    assert "d-99" not in res["hotspot_drain_ids"]

    assert compute_frequency_score(0, False) == 0.0
    assert compute_frequency_score(3, True) == 56.0
    assert compute_frequency_score(20, True) == 100.0


def test_mpi_formula_bounds_and_tiers() -> None:
    assert classify_mpi_tier(80.0)["priority_tier"] == "CRITICAL"
    assert classify_mpi_tier(79.9)["priority_tier"] == "HIGH"
    assert classify_mpi_tier(55.0)["priority_tier"] == "HIGH"
    assert classify_mpi_tier(54.9)["priority_tier"] == "ROUTINE"

    # 0.35*100 + 0.25*100 + 0.25*100 + 0.15*100 = 100.0
    top = compute_mpi(120.0, 110.0, 100.0, 100.0)
    assert top["mpi_score"] == 100.0
    assert top["priority_tier"] == "CRITICAL"
    assert top["map_color"] == "#DC2626"

    # 0.35*80 + 0.25*60 + 0.25*80 + 0.15*60 = 28 + 15 + 20 + 9 = 72.0
    mid = compute_mpi(80.0, 60.0, 80.0, 60.0)
    assert mid["mpi_score"] == 72.0
    assert mid["priority_tier"] == "HIGH"
    assert mid["map_color"] == "#D97706"

    zero = compute_mpi(-10.0, 0.0, 0.0, 0.0)
    assert zero["mpi_score"] == 0.0
    assert zero["priority_tier"] == "ROUTINE"
    assert zero["map_color"] == "#059669"


def test_citizen_severity_score_and_closed_loop_reset() -> None:
    now = datetime(2026, 7, 15, 12, 0, tzinfo=timezone.utc)
    last_cleaned = now - timedelta(days=30)

    reports = [
        # Spam report with severity 5 must be ignored
        {
            "drain_id": "d-1",
            "is_valid": False,
            "severity": 5,
            "status": "rejected",
            "created_at": (now - timedelta(hours=1)).isoformat(),
        },
        # Older than 24h must be ignored
        {
            "drain_id": "d-1",
            "is_valid": True,
            "severity": 5,
            "status": "verified",
            "created_at": (now - timedelta(hours=25)).isoformat(),
        },
        # Valid knee-deep report -> 4 * 20 = 80
        {
            "drain_id": "d-1",
            "is_valid": True,
            "severity": 4,
            "status": "verified",
            "created_at": (now - timedelta(hours=2)).isoformat(),
        },
    ]
    assert compute_citizen_severity_score(reports, "d-1", last_cleaned, now=now) == 80.0

    # After Mark Cleaned (last_cleaned = now - 30 min), earlier report must reset C to 0.0
    post_clean = now - timedelta(minutes=30)
    assert compute_citizen_severity_score(reports, "d-1", post_clean, now=now) == 0.0


def test_risk_model_artifact_and_batch_inference() -> None:
    assert DEFAULT_MODEL_PATH.exists(), "risk_model.pkl missing; run train_model.py"
    size_mb = DEFAULT_MODEL_PATH.stat().st_size / (1024 * 1024)
    assert size_mb < 3.0, f"risk_model.pkl exceeds 3 MB ({size_mb:.2f} MB)"

    predictor = RiskPredictor()
    predictor.load()
    assert predictor.is_loaded

    now = datetime(2026, 7, 15, 12, 0, tzinfo=timezone.utc)
    sample_drains = [
        {
            "id": f"d-{i}",
            "depression_score": 5.0 if i % 2 == 0 else 0.5,
            "pipe_diameter_cm": 80 if i % 2 == 0 else 130,
            "silt_level_pct": 70 if i % 2 == 0 else 10,
            "last_cleaned_at": (now - timedelta(days=60 if i % 2 == 0 else 2)).isoformat(),
        }
        for i in range(40)
    ]
    past_counts = {f"d-{i}": (15 if i % 2 == 0 else 1) for i in range(40)}

    # Warm-up call once, then verify <15ms CPU batch latency
    _ = predictor.predict_batch(sample_drains, rainfall_mm_hr=50.0, past_flood_counts=past_counts, now=now)
    t0 = time.perf_counter()
    dry_preds = predictor.predict_batch(sample_drains, rainfall_mm_hr=0.0, past_flood_counts=past_counts, now=now)
    wet_preds = predictor.predict_batch(sample_drains, rainfall_mm_hr=95.0, past_flood_counts=past_counts, now=now)
    elapsed_ms = ((time.perf_counter() - t0) / 2.0) * 1000.0

    assert len(wet_preds) == 40
    assert elapsed_ms < 15.0, f"Batch inference too slow: {elapsed_ms:.2f} ms"
    assert all(0.0 <= p["risk_score"] <= 100.0 for p in wet_preds)
    assert all(w["risk_score"] > d["risk_score"] for w, d in zip(wet_preds, dry_preds))
    assert wet_preds[0]["risk_score"] > wet_preds[1]["risk_score"]
    assert isinstance(wet_preds[0]["top_factor"], str) and len(wet_preds[0]["top_factor"]) > 0


def test_offline_weather_cache_fallback(monkeypatch) -> None:
    import asyncio
    import httpx
    from types import SimpleNamespace

    class FailingAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *args, **kwargs):
            raise httpx.ConnectTimeout("Simulated venue Wi-Fi timeout")

    class FakeQuery:
        def select(self, *_args):
            return self

        def eq(self, *_args):
            return self

        def limit(self, *_args):
            return self

        def execute(self):
            return SimpleNamespace(
                data=[
                    {
                        "id": "kdmc_current",
                        "rainfall_mm_hr": 42.5,
                        "fetched_at": "2026-07-15T10:00:00+00:00",
                        "payload": {"current": {"rain": 42.5}},
                    }
                ]
            )

    class FakeSupabase:
        def table(self, _name: str):
            return FakeQuery()

    monkeypatch.setattr(httpx, "AsyncClient", FailingAsyncClient)
    res = asyncio.run(get_live_or_cached_weather(FakeSupabase()))  # type: ignore[arg-type]
    assert res["source"] == "weather_cache_fallback"
    assert res["rainfall_mm_hr"] == 42.5


def test_cleanup_gatekeeper_deterministic_guardrails(monkeypatch) -> None:
    from app.ml.vision_gatekeeper import VisionGatekeeper

    gk = VisionGatekeeper()

    # Fake/non-drain scene must force is_cleaned=False and residual=100
    monkeypatch.setattr(
        gk,
        "_invoke_vision_json",
        lambda **_kwargs: {
            "is_valid_drain_scene": False,
            "is_cleaned": True,
            "residual_blockage_pct": 10,
            "confidence_score": 0.95,
            "ai_summary": "Indoor laptop screen detected.",
        },
    )
    fake_v = gk.verify_cleanup_proof(b"dummy-bytes", "image/png")
    assert fake_v.is_valid_drain_scene is False
    assert fake_v.is_cleaned is False
    assert fake_v.residual_blockage_pct == 100

    # Valid drain scene with >35% blockage must still block reset
    monkeypatch.setattr(
        gk,
        "_invoke_vision_json",
        lambda **_kwargs: {
            "is_valid_drain_scene": True,
            "is_cleaned": True,
            "residual_blockage_pct": 60,
            "confidence_score": 0.88,
            "ai_summary": "Plastic waste still covering drain grate.",
        },
    )
    dirty_v = gk.verify_cleanup_proof(b"dummy-bytes", "image/jpeg")
    assert dirty_v.is_valid_drain_scene is True
    assert dirty_v.is_cleaned is False

    # Valid cleared drain with <=25% residual passes
    monkeypatch.setattr(
        gk,
        "_invoke_vision_json",
        lambda **_kwargs: {
            "is_valid_drain_scene": True,
            "is_cleaned": True,
            "residual_blockage_pct": 10,
            "confidence_score": 0.94,
            "ai_summary": "Drain grate cleared of plastic and silt.",
        },
    )
    clean_v = gk.verify_cleanup_proof(b"dummy-bytes", "image/jpeg")
    assert clean_v.is_cleaned is True
    assert clean_v.residual_blockage_pct == 10


def test_recommend_dispatch_for_cluster() -> None:
    from app.services.mpi_engine import KDMC_CREW_ROSTER, recommend_dispatch_for_cluster

    urgent = recommend_dispatch_for_cluster("Ward A - Kalyan West", max_severity=4, report_count=1)
    assert urgent["recommended_tier"] == "CRITICAL"
    assert "Jetting" in urgent["recommended_action"]
    assert urgent["recommended_crew"] in KDMC_CREW_ROSTER
    assert "Ward A" in urgent["recommended_crew"]

    cluster_urgent = recommend_dispatch_for_cluster("Ward B - Kalyan East", max_severity=2, report_count=5)
    assert cluster_urgent["recommended_tier"] == "CRITICAL"
    assert "Ward B" in cluster_urgent["recommended_crew"]
    assert cluster_urgent["recommended_crew"] in KDMC_CREW_ROSTER

    moderate = recommend_dispatch_for_cluster("Ward D - Dombivli East", max_severity=2, report_count=2)
    assert moderate["recommended_tier"] == "HIGH"
    assert "Desilting" in moderate["recommended_action"]
    assert moderate["recommended_crew"] in KDMC_CREW_ROSTER

    routine = recommend_dispatch_for_cluster("Ward E - Shahad & Ambivli", max_severity=1, report_count=1)
    assert routine["recommended_tier"] == "ROUTINE"
    assert routine["recommended_crew"] in KDMC_CREW_ROSTER


def test_verify_worker_location(monkeypatch) -> None:
    import asyncio
    from app.services import geo_math

    class _FakeResponse:
        def __init__(self, payload: dict) -> None:
            self.status_code = 200
            self._payload = payload

        def json(self) -> dict:
            return self._payload

    def _mock_ip_lookup(payload: dict):
        class _FakeAsyncClient:
            def __init__(self, *args, **kwargs) -> None:
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb) -> None:
                return None

            async def get(self, url: str) -> _FakeResponse:
                return _FakeResponse(payload)

        monkeypatch.setattr(geo_math.httpx, "AsyncClient", _FakeAsyncClient)

    site_lat, site_lng = 19.2403, 73.1305

    # 1. Foreign VPN IP blocked even with on-site GPS
    _mock_ip_lookup({
        "success": True,
        "ip": "44.200.10.5",
        "city": "Ashburn",
        "region": "Virginia",
        "country_code": "US",
        "latitude": 39.0438,
        "longitude": -77.4874,
    })
    vpn_res = asyncio.run(
        geo_math.verify_worker_location("44.200.10.5", site_lat, site_lng, site_lat, site_lng)
    )
    assert vpn_res["verified"] is False
    assert vpn_res["ip_country_code"] == "US"
    assert "India service region" in vpn_res["reason"]

    # 2. Missing GPS coordinates blocked even from Indian IP
    _mock_ip_lookup({
        "success": True,
        "ip": "182.66.212.70",
        "city": "Kalyan",
        "region": "Maharashtra",
        "country_code": "IN",
        "latitude": 19.24,
        "longitude": 73.13,
    })
    no_gps_res = asyncio.run(
        geo_math.verify_worker_location("182.66.212.70", site_lat, site_lng, None, None)
    )
    assert no_gps_res["verified"] is False
    assert no_gps_res["gps_distance_m"] is None
    assert "GPS coordinates are required" in no_gps_res["reason"]

    # 3. Far GPS (>1500m) rejected
    far_res = asyncio.run(
        geo_math.verify_worker_location("182.66.212.70", site_lat, site_lng, 19.2183, 73.0867)
    )
    assert far_res["verified"] is False
    assert far_res["gps_distance_m"] is not None
    assert far_res["gps_distance_m"] > 1500.0
    assert "away from the reported site" in far_res["reason"]

    # 4. Indian IP + on-site GPS (within 1500m) approved
    ok_res = asyncio.run(
        geo_math.verify_worker_location("182.66.212.70", site_lat, site_lng, 19.2410, 73.1310)
    )
    assert ok_res["verified"] is True
    assert ok_res["gps_distance_m"] is not None
    assert ok_res["gps_distance_m"] <= 1500.0
    assert ok_res["worker_ip"] == "182.66.212.70"


def test_lookup_ticket_ignores_stale_resolved_drain_task(monkeypatch) -> None:
    from app.routers import reports as reports_router

    class _FakeTable:
        def __init__(self, name: str, db: dict) -> None:
            self.name = name
            self.db = db
            self.filters: list[tuple[str, str, object]] = []
            self._limit: int | None = None

        def select(self, *_args):
            return self

        def eq(self, col: str, val: object):
            self.filters.append(("eq", col, val))
            return self

        def is_(self, col: str, val: object):
            self.filters.append(("is", col, val))
            return self

        def order(self, *_args, **_kwargs):
            return self

        def limit(self, n: int):
            self._limit = n
            return self

        def execute(self):
            rows = list(self.db[self.name])
            for op, col, val in self.filters:
                if op == "eq":
                    rows = [r for r in rows if r.get(col) == val]
                elif op == "is" and val == "null":
                    rows = [r for r in rows if r.get(col) is None]
            if self._limit is not None:
                rows = rows[: self._limit]
            return type("Resp", (), {"data": rows})()

    class _FakeSupabase:
        def __init__(self, db: dict) -> None:
            self.db = db

        def table(self, name: str):
            return _FakeTable(name, self.db)

    fake_db = {
        "drains": [{"id": "d-1", "code": "KDMC-USR-3127", "name": "Citizen Spot"}],
        "citizen_reports": [
            {
                "id": "rep-new",
                "ticket_code": "PRV-2026-NEW",
                "drain_id": "d-1",
                "lat": 19.2403,
                "lng": 73.1305,
                "distance_to_drain_m": 4.0,
                "image_url": "https://example.com/new.jpg",
                "is_valid": True,
                "severity": 3,
                "estimated_depth": "ankle",
                "detected_cause": "road_waterlogging",
                "confidence_score": 0.9,
                "ai_summary": "Flooded street",
                "is_unmapped_zone": False,
                "status": "verified",
                "created_at": "2026-12-19T03:25:00+00:00",
            }
        ],
        "maintenance_tasks": [
            {
                "id": "task-old",
                "drain_id": "d-1",
                "report_id": "rep-old",
                "assigned_crew": "Jetting Unit Alpha",
                "status": "resolved",
                "created_at": "2026-12-18T12:00:00+00:00",
                "resolved_at": "2026-12-18T14:00:00+00:00",
            }
        ],
    }

    monkeypatch.setattr(reports_router, "get_supabase", lambda: _FakeSupabase(fake_db))

    # Newly verified report at a drain with an older resolved task must NOT look cleared!
    res = reports_router.lookup_ticket("PRV-2026-NEW")
    assert res.report.status == "verified"
    assert res.assigned_crew is None
    assert res.task_status is None

    # Once Officer assigns a task linked by report_id, lookup returns the live assignment
    fake_db["citizen_reports"][0]["status"] = "assigned"
    fake_db["maintenance_tasks"].append(
        {
            "id": "task-new",
            "drain_id": "d-1",
            "report_id": "rep-new",
            "assigned_crew": "Ward A (Kalyan West) — Desilting Crew 1",
            "status": "assigned",
            "created_at": "2026-12-19T03:28:00+00:00",
        }
    )
    res_assigned = reports_router.lookup_ticket("PRV-2026-NEW")
    assert res_assigned.report.status == "assigned"
    assert res_assigned.assigned_crew == "Ward A (Kalyan West) — Desilting Crew 1"
    assert res_assigned.task_status == "assigned"


def test_pipeline_silt_log_print_persist_and_fallback(capsys) -> None:
    from app.services.silt_log_service import (
        build_latest_silt_map,
        fetch_pipeline_silt_logs,
        record_pipeline_silt_log,
    )

    class _MockTable:
        def __init__(self, name: str, db: dict, fail_silt_table: bool = False) -> None:
            self.name = name
            self.db = db
            self.fail_silt_table = fail_silt_table
            self._eq_filters: list[tuple[str, object]] = []
            self._limit: int | None = None
            self._insert_payload: dict | None = None

        def select(self, *_args):
            return self

        def eq(self, col: str, val: object):
            self._eq_filters.append((col, val))
            return self

        def order(self, *_args, **_kwargs):
            return self

        def limit(self, n: int):
            self._limit = n
            return self

        def insert(self, payload: dict):
            self._insert_payload = dict(payload)
            return self

        def execute(self):
            if self.name == "pipeline_silt_logs" and self.fail_silt_table:
                raise RuntimeError("PGRST205: table pipeline_silt_logs does not exist")

            if self._insert_payload is not None:
                row = {"id": f"silt-{len(self.db[self.name]) + 1}", **self._insert_payload}
                self.db[self.name].append(row)
                return type("Resp", (), {"data": [row]})()

            rows = list(self.db.get(self.name, []))
            for col, val in self._eq_filters:
                rows = [r for r in rows if r.get(col) == val]
            if self._limit is not None:
                rows = rows[: self._limit]
            return type("Resp", (), {"data": rows})()

    class _MockSupabase:
        def __init__(self, db: dict, fail_silt_table: bool = False) -> None:
            self.db = db
            self.fail_silt_table = fail_silt_table

        def table(self, name: str):
            return _MockTable(name, self.db, fail_silt_table=self.fail_silt_table)

    drain = {
        "id": "drain-1",
        "code": "KDMC-W1-001",
        "name": "Kalyan Station Rd Underpass",
        "ward": "Ward A - Kalyan West",
        "silt_level_pct": 74,
        "last_cleaned_at": "2026-11-10T04:00:00+00:00",
    }
    db_state: dict[str, list[dict]] = {
        "drains": [drain],
        "pipeline_silt_logs": [],
        "maintenance_tasks": [
            {
                "id": "task-fallback-1",
                "drain_id": "drain-1",
                "assigned_crew": "Ward A (Kalyan West) — Desilting Crew 1",
                "status": "resolved",
                "worker_notes": "[SILT LOG] 19 Dec 2026, 10:15 AM IST | Pipe: KDMC-W1-001 (Kalyan Station Rd Underpass) | Silt: 74% -> 12% | Crew: Ward A",
                "resolved_at": "2026-12-19T04:45:00+00:00",
                "created_at": "2026-12-19T04:00:00+00:00",
            }
        ],
    }

    # 1) Normal Postgres persistence + confined stdout log line
    sb_ok = _MockSupabase(db_state, fail_silt_table=False)
    entry = record_pipeline_silt_log(
        supabase=sb_ok,
        drain_row=drain,
        task_id="task-1",
        assigned_crew="Ward A (Kalyan West) — Desilting Crew 1",
        residual_blockage_pct=12,
        after_image_url="https://example.com/after.jpg",
        ai_summary="Grate cleared cleanly.",
        worker_ip="182.66.212.70",
        gps_distance_m=42.5,
        logged_at="2026-12-19T04:45:00+00:00",
    )
    captured = capsys.readouterr()
    assert "[SILT LOG]" in captured.out
    assert "Pipe: KDMC-W1-001" in captured.out
    assert "Silt: 74% -> 12%" in captured.out
    assert entry["silt_before_pct"] == 74
    assert entry["silt_after_pct"] == 12
    assert len(db_state["pipeline_silt_logs"]) == 1

    logs_ok = fetch_pipeline_silt_logs(sb_ok, drain_id="drain-1", limit=10)
    assert len(logs_ok) >= 1
    assert logs_ok[0]["drain_code"] == "KDMC-W1-001"
    assert logs_ok[0]["silt_after_pct"] == 12

    latest_map = build_latest_silt_map(sb_ok, [drain])
    assert latest_map["drain-1"]["last_silt_after_pct"] == 12
    assert latest_map["drain-1"]["last_silt_logged_at"] == "2026-12-19T04:45:00+00:00"

    # 2) Pre-migration fallback: even if pipeline_silt_logs raises PGRST205, history still works
    sb_fallback = _MockSupabase(db_state, fail_silt_table=True)
    logs_fb = fetch_pipeline_silt_logs(sb_fallback, drain_id="drain-1", limit=10)
    assert len(logs_fb) == 1
    assert logs_fb[0]["silt_before_pct"] == 74
    assert logs_fb[0]["silt_after_pct"] == 12
