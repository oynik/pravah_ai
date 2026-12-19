"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Navbar from "@/components/Navbar";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import WorkOrderCard from "@/components/WorkOrderCard";
import { fetchMaintenancePriorities, fetchMaintenanceTasks } from "@/lib/api";
import { KDMC_CREWS } from "@/lib/crews";
import { formatISTDateTime, isTodayIST } from "@/lib/format";
import type {
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
  MaintenanceTaskDetailItem,
} from "@/lib/types";

type WorkerTab = "ordered" | "today" | "unresolved" | "completed";

export default function WorkerAppPage() {
  const [priorities, setPriorities] = useState<MaintenancePriorityItem[]>([]);
  const [allTasks, setAllTasks] = useState<MaintenanceTaskDetailItem[]>([]);
  const [crewFilter, setCrewFilter] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<WorkerTab>("ordered");
  const [simRain, setSimRain] = useState<number | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [resolvedBanner, setResolvedBanner] =
    useState<MaintenanceResolveResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [todayPage, setTodayPage] = useState(1);
  const [unresolvedPage, setUnresolvedPage] = useState(1);
  const [completedPage, setCompletedPage] = useState(1);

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
    Promise.allSettled([
      fetchMaintenancePriorities(simRain),
      fetchMaintenanceTasks("all"),
    ])
      .then(([prioRes, tasksRes]) => {
        if (!active) return;
        if (prioRes.status === "fulfilled") {
          setPriorities(prioRes.value.priorities);
          setErrorMsg(null);
        } else {
          setErrorMsg(
            prioRes.reason instanceof Error
              ? prioRes.reason.message
              : "Failed to load work orders"
          );
        }
        if (tasksRes.status === "fulfilled") {
          setAllTasks(tasksRes.value.tasks);
        }
      })
      .finally(() => {
        if (active) setFetchedKey(requestKey);
      });
    return () => {
      active = false;
    };
  }, [simRain, refreshSignal, requestKey]);

  const crewOptions = useMemo(() => {
    const names = new Set<string>(KDMC_CREWS);
    for (const item of priorities) {
      if (item.assigned_crew) names.add(item.assigned_crew);
    }
    for (const t of allTasks) {
      if (t.assigned_crew) names.add(t.assigned_crew);
    }
    return Array.from(names).sort();
  }, [priorities, allTasks]);

  const taskById = useMemo(
    () => new Map(allTasks.map((t) => [t.id, t])),
    [allTasks]
  );

  // Filter active priorities by selected crew
  const crewFilteredActive = useMemo(() => {
    return priorities.filter((item) => {
      if (crewFilter === "ALL") return true;
      if (crewFilter === "ASSIGNED_ONLY") return Boolean(item.assigned_crew);
      return item.assigned_crew === crewFilter;
    });
  }, [priorities, crewFilter]);

  // 1. Today's Tasks (assigned/dispatched today in IST) shown FIRST
  const todaysTasks = useMemo(() => {
    return crewFilteredActive.filter((item) => {
      if (!item.task_id) return false;
      const meta = taskById.get(item.task_id);
      const assignedAt = meta?.created_at ?? item.started_at ?? item.report_created_at;
      return isTodayIST(assignedAt);
    });
  }, [crewFilteredActive, taskById]);

  // 2. Earlier / Unresolved Tasks (not dispatched today, or preventive priority drains) shown SECOND
  const earlierUnresolved = useMemo(() => {
    const todayTaskIds = new Set(todaysTasks.map((x) => x.task_id || x.drain.id));
    return crewFilteredActive.filter((item) => {
      const k = item.task_id || item.drain.id;
      return !todayTaskIds.has(k);
    });
  }, [crewFilteredActive, todaysTasks]);

  // 3. Completed Tasks History (resolved tasks by worker/crew) shown THIRD
  const completedTasks = useMemo(() => {
    return allTasks
      .filter((t) => {
        if (t.status !== "resolved") return false;
        if (crewFilter === "ALL" || crewFilter === "ASSIGNED_ONLY") return true;
        return t.assigned_crew === crewFilter;
      })
      .sort((a, b) => {
        const ta = new Date(a.resolved_at || a.created_at).getTime();
        const tb = new Date(b.resolved_at || b.created_at).getTime();
        return tb - ta;
      });
  }, [allTasks, crewFilter]);

  // Paginated slices (strict max 10 items per page)
  const todayTotalPages = Math.max(1, Math.ceil(todaysTasks.length / DEFAULT_PAGE_SIZE));
  const safeTodayPage = Math.min(todayPage, todayTotalPages);
  const visibleToday = todaysTasks.slice(
    (safeTodayPage - 1) * DEFAULT_PAGE_SIZE,
    safeTodayPage * DEFAULT_PAGE_SIZE
  );

  const unresolvedTotalPages = Math.max(
    1,
    Math.ceil(earlierUnresolved.length / DEFAULT_PAGE_SIZE)
  );
  const safeUnresolvedPage = Math.min(unresolvedPage, unresolvedTotalPages);
  const visibleUnresolved = earlierUnresolved.slice(
    (safeUnresolvedPage - 1) * DEFAULT_PAGE_SIZE,
    safeUnresolvedPage * DEFAULT_PAGE_SIZE
  );

  const completedTotalPages = Math.max(
    1,
    Math.ceil(completedTasks.length / DEFAULT_PAGE_SIZE)
  );
  const safeCompletedPage = Math.min(completedPage, completedTotalPages);
  const visibleCompleted = completedTasks.slice(
    (safeCompletedPage - 1) * DEFAULT_PAGE_SIZE,
    safeCompletedPage * DEFAULT_PAGE_SIZE
  );

  const handleUpdated = (resolvedInfo?: MaintenanceResolveResponse) => {
    if (resolvedInfo) setResolvedBanner(resolvedInfo);
    setRefreshSignal((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-[#0B2545]">
      <Navbar />

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-5">
        {/* Field Header & Crew Selector + Live GPS Status */}
        <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-[#0B2545]">
                Field Crew Workboard
              </h1>
              <p className="text-xs text-slate-500">
                1. Today&apos;s Tasks → 2. Unresolved Backlog → 3. Completed History (≤10 per page)
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={requestGps}
                className="min-h-[38px] rounded-xl border border-sky-200 bg-[#F0F7FF] px-3 py-1.5 text-xs font-bold text-[#0B2545] hover:bg-sky-100"
              >
                {workerCoords ? "Refresh GPS" : "Lock GPS"}
              </button>
              <button
                type="button"
                onClick={() => setSimRain((prev) => (prev === 95 ? null : 95))}
                className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  simRain === 95
                    ? "border-amber-500 bg-amber-50 text-amber-800"
                    : "border-sky-200 bg-[#F4F8FC] text-[#0B2545]"
                }`}
              >
                {simRain === 95 ? "Sim: 95 mm/hr ON" : "Preview 95mm Storm"}
              </button>
            </div>
          </div>

          {/* Live GPS + Worker Crew Summary Pills */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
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

            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 font-bold text-[#0369A1]">
                Today: {todaysTasks.length}
              </span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-900">
                Unresolved: {earlierUnresolved.length}
              </span>
              <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-bold text-teal-800">
                Completed: {completedTasks.length}
              </span>
            </div>
          </div>

          {/* Crew Identity Filter + View Tabs */}
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              value={crewFilter}
              onChange={(e) => {
                setCrewFilter(e.target.value);
                setTodayPage(1);
                setUnresolvedPage(1);
                setCompletedPage(1);
              }}
              aria-label="Filter by KDMC Worker Crew"
              className="min-h-[40px] rounded-xl border border-sky-200 bg-[#F4F8FC] px-3 py-1.5 text-xs font-bold text-[#0B2545]"
            >
              <option value="ALL">All KDMC Field Crews ({priorities.length} open)</option>
              <option value="ASSIGNED_ONLY">
                Dispatched Orders Only ({priorities.filter((p) => p.assigned_crew).length})
              </option>
              {crewOptions.map((crew) => (
                <option key={crew} value={crew}>
                  Crew: {crew}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-4 gap-1 rounded-xl border border-sky-200 bg-[#F0F7FF] p-1">
              {(
                [
                  ["ordered", "Ordered All"],
                  ["today", `Today (${todaysTasks.length})`],
                  ["unresolved", `Open (${earlierUnresolved.length})`],
                  ["completed", `Done (${completedTasks.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                    activeTab === key
                      ? "bg-[#0B2545] text-white shadow-xs"
                      : "text-[#0B2545]/80 hover:bg-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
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
          <div className="space-y-5">
            {/* 1. TODAY'S TASKS (Shown First in Sky-Blue Box) */}
            {(activeTab === "ordered" || activeTab === "today") && (
              <section className="rounded-2xl border border-sky-300 bg-[#EFF6FF] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
                      1. Today&apos;s Assigned Tasks ({todaysTasks.length})
                    </h2>
                    <p className="text-[11px] text-[#0369A1]">
                      Dispatched today (IST) • Priority queue for immediate field action
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {visibleToday.map((item, idx) => (
                    <WorkOrderCard
                      key={item.task_id || item.drain.id}
                      item={item}
                      rank={(safeTodayPage - 1) * DEFAULT_PAGE_SIZE + idx + 1}
                      taskAssignedAt={item.task_id ? taskById.get(item.task_id)?.created_at : null}
                      workerCoords={workerCoords}
                      onRequestGps={requestGps}
                      onUpdated={handleUpdated}
                    />
                  ))}
                  {visibleToday.length === 0 && (
                    <p className="rounded-xl border border-dashed border-sky-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      No tasks assigned today for the selected crew filter.
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeTodayPage}
                  totalItems={todaysTasks.length}
                  onPageChange={setTodayPage}
                  label="today's tasks"
                />
              </section>
            )}

            {/* 2. UNRESOLVED BACKLOG (Shown Second in Amber Box) */}
            {(activeTab === "ordered" || activeTab === "unresolved") && (
              <section className="rounded-2xl border border-amber-300 bg-[#FFFBEB] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-amber-950">
                      2. Unresolved Tasks &amp; Drain Backlog ({earlierUnresolved.length})
                    </h2>
                    <p className="text-[11px] text-amber-800/80">
                      Previously assigned open orders and preventive priority drains awaiting clearance
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {visibleUnresolved.map((item, idx) => (
                    <WorkOrderCard
                      key={item.task_id || item.drain.id}
                      item={item}
                      rank={(safeUnresolvedPage - 1) * DEFAULT_PAGE_SIZE + idx + 1}
                      taskAssignedAt={item.task_id ? taskById.get(item.task_id)?.created_at : null}
                      workerCoords={workerCoords}
                      onRequestGps={requestGps}
                      onUpdated={handleUpdated}
                    />
                  ))}
                  {visibleUnresolved.length === 0 && (
                    <p className="rounded-xl border border-dashed border-amber-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      Zero unresolved backlog tasks for this crew!
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeUnresolvedPage}
                  totalItems={earlierUnresolved.length}
                  onPageChange={setUnresolvedPage}
                  label="unresolved tasks"
                />
              </section>
            )}

            {/* 3. COMPLETED TASKS HISTORY (Shown Third in Hydro-Teal Box) */}
            {(activeTab === "ordered" || activeTab === "completed") && (
              <section className="rounded-2xl border border-teal-300 bg-[#F0FDFA] p-4">
                <div className="mb-3">
                  <h2 className="text-xs font-extrabold uppercase tracking-wide text-teal-950">
                    3. Completed Tasks by Crew ({completedTasks.length})
                  </h2>
                  <p className="text-[11px] text-teal-800/80">
                    Verified clearances with Before / After photos &amp; timestamps
                  </p>
                </div>

                <div className="space-y-3">
                  {visibleCompleted.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-xl border border-teal-200 bg-white p-3.5 text-xs shadow-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                            ✓ Cleared
                          </span>
                          <span className="font-mono font-bold text-[#0B2545]">
                            {task.drain_code}
                          </span>
                          {task.ticket_code && (
                            <span className="rounded bg-[#0B2545] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                              {task.ticket_code}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-semibold text-teal-800">
                          {task.assigned_crew}
                        </span>
                      </div>

                      <h3 className="mt-1 text-sm font-bold text-[#0B2545]">
                        {task.drain_name}
                      </h3>
                      <div className="mt-0.5 flex flex-wrap gap-3 text-[11px] text-slate-500">
                        <span>Dispatched: {formatISTDateTime(task.created_at)}</span>
                        <span>Cleared: {formatISTDateTime(task.resolved_at)}</span>
                      </div>

                      {task.worker_notes && (
                        <p className="mt-1.5 rounded-lg bg-[#F4F8FC] px-2.5 py-1.5 text-[11px] text-slate-700">
                          <strong>Notes:</strong> {task.worker_notes}
                        </p>
                      )}

                      {(task.before_image_url || task.after_image_url) && (
                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {task.before_image_url && (
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                                Reported Before Photo
                              </div>
                              <SafePhoto
                                src={task.before_image_url}
                                alt="Before cleanup"
                                className="h-28 w-full rounded-lg border border-slate-200 object-cover"
                              />
                            </div>
                          )}
                          {task.after_image_url && (
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-emerald-700">
                                Verified After Cleanup Proof
                              </div>
                              <SafePhoto
                                src={task.after_image_url}
                                alt="After cleanup"
                                className="h-28 w-full rounded-lg border border-emerald-200 object-cover"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {visibleCompleted.length === 0 && (
                    <p className="rounded-xl border border-dashed border-teal-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      No completed cleanup tasks recorded yet for this crew filter.
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeCompletedPage}
                  totalItems={completedTasks.length}
                  onPageChange={setCompletedPage}
                  label="completed tasks"
                />
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
