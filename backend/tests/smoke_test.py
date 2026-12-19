"""End-to-end API smoke test for Pravah AI FastAPI backend.

Usage:
    ./backend/.venv/Scripts/python.exe backend/tests/smoke_test.py --base-url http://127.0.0.1:8000
    ./backend/.venv/Scripts/python.exe backend/tests/smoke_test.py --base-url http://127.0.0.1:8000 --full-lifecycle
"""

from __future__ import annotations

import argparse
import struct
import zlib

import httpx


def make_solid_png(rgb: tuple[int, int, int] = (195, 195, 195), size: int = 64) -> bytes:
    """Create a valid RGB PNG byte payload without external dependencies."""
    raw = b"".join(b"\x00" + bytes(rgb) * size for _ in range(size))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack("!IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def run_smoke_test(base_url: str, full_lifecycle: bool = False) -> None:
    base = base_url.rstrip("/")
    with httpx.Client(timeout=30.0) as client:
        # 1. /health
        r = client.get(f"{base}/health")
        r.raise_for_status()
        health = r.json()
        assert health["status"] == "ok", f"Unexpected health: {health}"
        assert health["model_loaded"] is True
        assert health["supabase_reachable"] is True
        print("[PASS] GET /health ->", health)

        # 2. /api/drains/risk sim_rainfall=0 vs 95
        r0 = client.get(f"{base}/api/drains/risk", params={"sim_rainfall": 0})
        r0.raise_for_status()
        data0 = r0.json()

        r95 = client.get(f"{base}/api/drains/risk", params={"sim_rainfall": 95})
        r95.raise_for_status()
        data95 = r95.json()

        assert data0["kpis"]["total_drains"] == 40
        assert data95["kpis"]["avg_mpi"] > data0["kpis"]["avg_mpi"]
        assert data95["kpis"]["inference_ms"] < 25.0
        print(
            f"[PASS] GET /api/drains/risk -> avg_mpi(0mm)={data0['kpis']['avg_mpi']} "
            f"vs avg_mpi(95mm)={data95['kpis']['avg_mpi']}, "
            f"inference={data95['kpis']['inference_ms']} ms"
        )

        # 3. /api/drains/{id}
        sample_drain = data95["drains"][0]
        rd = client.get(f"{base}/api/drains/{sample_drain['id']}", params={"sim_rainfall": 95})
        rd.raise_for_status()
        detail = rd.json()
        assert detail["drain"]["id"] == sample_drain["id"]
        print(f"[PASS] GET /api/drains/{{id}} -> {detail['drain']['code']} ({len(detail['historical_logs'])} logs)")

        # 4. /api/hotspots
        rh = client.get(f"{base}/api/hotspots")
        rh.raise_for_status()
        hotspots = rh.json()
        assert 3 <= len(hotspots["clusters"]) <= 6
        assert hotspots["noise_count"] > 0
        print(
            f"[PASS] GET /api/hotspots -> {len(hotspots['clusters'])} clusters, "
            f"noise={hotspots['noise_count']}, total={hotspots['total_points']}"
        )

        # 5. /api/analytics/summary
        ra = client.get(f"{base}/api/analytics/summary", params={"sim_rainfall": 95})
        ra.raise_for_status()
        analytics = ra.json()
        assert len(analytics["top_5_drains"]) == 5
        assert len(analytics["ward_averages"]) >= 4
        assert len(analytics["rainfall_risk_curve"]) == 6
        print(
            f"[PASS] GET /api/analytics/summary -> top={analytics['top_5_drains'][0]['code']}, "
            f"curve_end_avg_risk={analytics['rainfall_risk_curve'][-1]['avg_risk']}"
        )

        # 6. Spam gatekeeper test via POST /api/reports/submit
        spam_png = make_solid_png()
        rs = client.post(
            f"{base}/api/reports/submit",
            data={"lat": "19.2354", "lng": "73.1298"},
            files={"image": ("blank_spam.png", spam_png, "image/png")},
        )
        rs.raise_for_status()
        submitted = rs.json()
        assert submitted["verdict"]["is_valid"] is False
        assert submitted["status"] == "rejected"
        assert submitted["drain_id"] is None
        ticket = submitted["ticket_code"]
        print(f"[PASS] POST /api/reports/submit (spam gate) -> {ticket}, status={submitted['status']}")

        # 7. GET /api/reports and GET /api/reports/{ticket}
        rl = client.get(f"{base}/api/reports", params={"include_rejected": "false"})
        rl.raise_for_status()
        rep_list = rl.json()
        assert rep_list["blocked_spam_count"] >= 1
        assert all(rep["ticket_code"] != ticket for rep in rep_list["reports"])

        rt = client.get(f"{base}/api/reports/{ticket}")
        rt.raise_for_status()
        assert rt.json()["report"]["ticket_code"] == ticket
        print(f"[PASS] GET /api/reports & /{{ticket}} -> blocked_spam_count={rep_list['blocked_spam_count']}")

        # 8. GET /api/maintenance/priorities & /api/maintenance/collectives
        rm = client.get(f"{base}/api/maintenance/priorities", params={"sim_rainfall": 95})
        rm.raise_for_status()
        priorities = rm.json()["priorities"]
        assert len(priorities) >= 40
        assert priorities[0]["drain"]["mpi_score"] >= priorities[-1]["drain"]["mpi_score"]
        print(f"[PASS] GET /api/maintenance/priorities -> count={len(priorities)}, #1={priorities[0]['drain']['code']} (MPI={priorities[0]['drain']['mpi_score']})")

        rc = client.get(f"{base}/api/maintenance/collectives")
        rc.raise_for_status()
        coll_data = rc.json()
        assert "collectives" in coll_data and "total_pending_reports" in coll_data
        print(f"[PASS] GET /api/maintenance/collectives -> {len(coll_data['collectives'])} groups ({coll_data['total_pending_reports']} pending)")

        rtasks = client.get(f"{base}/api/maintenance/tasks")
        rtasks.raise_for_status()
        tasks_data = rtasks.json()
        assert "tasks" in tasks_data and "active_count" in tasks_data and "resolved_count" in tasks_data
        print(f"[PASS] GET /api/maintenance/tasks -> active={tasks_data['active_count']}, resolved={tasks_data['resolved_count']}")

        if full_lifecycle:
            # Exercise assign -> start -> GPS check -> Vision Gatekeeper on lowest-impact drain
            target_item = priorities[-1]
            target_id = target_item["drain"]["id"]
            target_lat = target_item.get("report_lat") or target_item["drain"]["lat"]
            target_lng = target_item.get("report_lng") or target_item["drain"]["lng"]

            ra_assign = client.post(
                f"{base}/api/maintenance/assign",
                json={"drain_id": target_id, "assigned_crew": "Ward A (Kalyan West) — Desilting Crew 1"},
            )
            ra_assign.raise_for_status()
            task_id = ra_assign.json()["task"]["id"]

            r_start = client.patch(f"{base}/api/maintenance/{task_id}/start")
            r_start.raise_for_status()
            assert r_start.json()["task"]["status"] == "in_progress"

            r_far = client.patch(
                f"{base}/api/maintenance/tasks/{task_id}/resolve",
                data={
                    "worker_notes": "Attempt remote upload",
                    "worker_lat": "19.0760",
                    "worker_lng": "72.8777",
                },
                files={"after_image": ("fake_proof.png", make_solid_png((20, 140, 80)), "image/png")},
            )
            assert r_far.status_code == 422, f"Expected 422 rejection for far GPS, got {r_far.status_code}"
            assert r_far.json()["detail"]["code"] == "WORKER_LOCATION_MISMATCH"
            print("[PASS] Worker Location Gatekeeper blocked remote upload -> 422 WORKER_LOCATION_MISMATCH")

            r_res = client.patch(
                f"{base}/api/maintenance/tasks/{task_id}/resolve",
                data={
                    "worker_notes": "Attempt fake blank upload",
                    "worker_lat": str(target_lat),
                    "worker_lng": str(target_lng),
                },
                files={"after_image": ("fake_proof.png", make_solid_png((20, 140, 80)), "image/png")},
            )
            assert r_res.status_code == 422, f"Expected 422 rejection for fake proof, got {r_res.status_code}"
            err_detail = r_res.json()["detail"]
            assert err_detail["code"] == "CLEANUP_VERIFICATION_FAILED"
            assert err_detail["verdict"]["is_cleaned"] is False
            print(
                f"[PASS] Worker Vision Gatekeeper blocked fake cleanup proof -> "
                f"422 ({err_detail['message']})"
            )

    print("\nALL SMOKE TESTS PASSED!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--full-lifecycle", action="store_true")
    args = parser.parse_args()
    run_smoke_test(args.base_url, full_lifecycle=args.full_lifecycle)
