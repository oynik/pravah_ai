"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Navbar from "@/components/Navbar";
import WorkOrderCard from "@/components/WorkOrderCard";
import { fetchMaintenancePriorities } from "@/lib/api";
import type {
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
} from "@/lib/types";

export default function WorkerAppPage() {
  const [priorities, setPriorities] = useState<MaintenancePriorityItem[]>([]);
  const [crewFilter, setCrewFilter] = useState<string>("ALL");
  const [simRain, setSimRain] = useState<number | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [resolvedBanner, setResolvedBanner] =
    useState<MaintenanceResolveResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [workerCoords, setWorkerCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>("Checking GPS...");

  const requestGps = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("GPS unavailable on this device");
      return;
    }
    setGpsStatus("Locking GPS...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setWorkerCoords({ lat, lng });
        setGpsStatus(`GPS Locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus("GPS permission denied — allow location to verify site");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!active) return;
          setWorkerCoords({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          });
          setGpsStatus(`GPS Locked (±${Math.round(pos.coords.accuracy)}m)`);
        },
        () => {
          if (active) setGpsStatus("GPS permission needed for on-site verification");
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
    return () => {
      active = false;
    };
  }, []);

  const requestKey = `${simRain ?? "live"}:${refreshSignal}`;
  const loading = fetchedKey !== requestKey;

  useEffect(() => {
    let active = true;
    fetchMaintenancePriorities(simRain)
      .then((res) => {
        if (!active) return;
        setPriorities(res.priorities);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load work orders"
        );
      })
      .finally(() => {
        if (active) setFetchedKey(requestKey);
      });
    return () => {
      active = false;
    };
  }, [simRain, refreshSignal, requestKey]);

  const crewOptions = useMemo(() => {
    const names = new Set<string>();
    for (const item of priorities) {
      if (item.assigned_crew) names.add(item.assigned_crew);
    }
    return Array.from(names).sort();
  }, [priorities]);

  const filtered = useMemo(() => {
    return priorities.filter((item) => {
      if (crewFilter === "ALL") return true;
      if (crewFilter === "ASSIGNED") return Boolean(item.assigned_crew);
      return item.assigned_crew === crewFilter;
    });
  }, [priorities, crewFilter]);

  const handleUpdated = (resolvedInfo?: MaintenanceResolveResponse) => {
    if (resolvedInfo) setResolvedBanner(resolvedInfo);
    setRefreshSignal((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <Navbar />

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-5">
        {/* Field Header & Crew Filter + Live GPS Status */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-[#0F172A]">
                Field Crew Work Orders
              </h1>
              <p className="text-xs text-slate-500">
                Individual tasks sorted by MPI • IP + GPS geofence enforced
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={requestGps}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {workerCoords ? "Refresh GPS" : "Lock GPS"}
              </button>
              <button
                type="button"
                onClick={() => setSimRain((prev) => (prev === 95 ? null : 95))}
                className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  simRain === 95
                    ? "border-amber-600 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-[#F8FAFC] text-slate-700"
                }`}
              >
                {simRain === 95 ? "Sim: 95 mm/hr ON" : "Preview 95mm Storm"}
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`rounded-full px-2.5 py-0.5 font-semibold ${
                workerCoords
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-800"
              }`}
            >
              {gpsStatus}
            </span>
            {workerCoords && (
              <span className="font-mono text-slate-500">
                {workerCoords.lat.toFixed(5)}, {workerCoords.lng.toFixed(5)}
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCrewFilter("ALL")}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold ${
                crewFilter === "ALL"
                  ? "bg-[#0F172A] text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              All ({priorities.length})
            </button>
            <button
              type="button"
              onClick={() => setCrewFilter("ASSIGNED")}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold ${
                crewFilter === "ASSIGNED"
                  ? "bg-[#0F172A] text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              Active Dispatch ({priorities.filter((p) => p.assigned_crew).length})
            </button>
            {crewOptions.map((crew) => (
              <button
                key={crew}
                type="button"
                onClick={() => setCrewFilter(crew)}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  crewFilter === crew
                    ? "bg-sky-700 text-white"
                    : "bg-sky-50 text-sky-800"
                }`}
              >
                {crew}
              </button>
            ))}
          </div>
        </div>

        {/* Closed-Loop Reset Confirmation */}
        {resolvedBanner && (
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-900 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>
                {resolvedBanner.remaining_open_tasks > 0
                  ? `Task Settled — ${resolvedBanner.remaining_open_tasks} Task(s) Remaining in Area`
                  : `All Area Requests Settled — ${resolvedBanner.updated_drain.code}`}
              </span>
              <span className="font-mono text-[11px]">
                Residual blockage: {resolvedBanner.cleanup_verdict.residual_blockage_pct}%
              </span>
            </div>
            <p className="mt-1">{resolvedBanner.cleanup_verdict.ai_summary}</p>
            {resolvedBanner.location_verification && (
              <p className="mt-1 text-[11px] font-medium text-emerald-800">
                {resolvedBanner.location_verification.reason}
              </p>
            )}
            <p className="mt-1">
              Silt: <strong>{resolvedBanner.updated_drain.silt_level_pct}%</strong> • Live MPI:{" "}
              <strong className="font-mono">
                {resolvedBanner.updated_drain.mpi_score} ({resolvedBanner.updated_drain.priority_tier})
              </strong>
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {loading && priorities.length === 0 ? (
          <p className="py-12 text-center text-xs text-slate-500">
            Loading prioritized KDMC work orders...
          </p>
        ) : (
          <div className="space-y-3">
            {filtered.map((item, idx) => (
              <WorkOrderCard
                key={item.task_id || item.drain.id}
                item={item}
                rank={idx + 1}
                workerCoords={workerCoords}
                onRequestGps={requestGps}
                onUpdated={handleUpdated}
              />
            ))}
            {filtered.length === 0 && (
              <p className="py-10 text-center text-xs text-slate-500">
                No work orders match the selected crew filter.
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
