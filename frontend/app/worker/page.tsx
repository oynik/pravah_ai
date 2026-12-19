"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import PravahShell, { type ShellNavItem } from "@/components/PravahShell";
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

  const crewFilteredActive = useMemo(() => {
    return priorities.filter((item) => {
      if (crewFilter === "ALL") return true;
      if (crewFilter === "ASSIGNED_ONLY") return Boolean(item.assigned_crew);
      return item.assigned_crew === crewFilter;
    });
  }, [priorities, crewFilter]);

  const todaysTasks = useMemo(() => {
    return crewFilteredActive.filter((item) => {
      if (!item.task_id) return false;
      const meta = taskById.get(item.task_id);
      const assignedAt = meta?.created_at ?? item.started_at ?? item.report_created_at;
      return isTodayIST(assignedAt);
    });
  }, [crewFilteredActive, taskById]);

  const earlierUnresolved = useMemo(() => {
    const todayTaskIds = new Set(todaysTasks.map((x) => x.task_id || x.drain.id));
    return crewFilteredActive.filter((item) => {
      const k = item.task_id || item.drain.id;
      return !todayTaskIds.has(k);
    });
  }, [crewFilteredActive, todaysTasks]);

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

  const navItems: ShellNavItem[] = [
    { key: "ordered", label: "Workboard", icon: "grid" },
    { key: "today", label: "Today's Tasks", icon: "clock", badge: todaysTasks.length },
    { key: "unresolved", label: "Unresolved", icon: "bolt", badge: earlierUnresolved.length },
    { key: "completed", label: "Completed", icon: "check", badge: completedTasks.length },
  ];

  const heroHeadline =
    todaysTasks.length > 0
      ? `${todaysTasks.length} Task${todaysTasks.length > 1 ? "s" : ""} Assigned Today — Ready for Action`
      : earlierUnresolved.length > 0
        ? `${earlierUnresolved.length} Unresolved Orders & Priority Drains Open`
        : "All Assigned Field Tasks Settled";

  return (
    <PravahShell
      role="worker"
      portalLabel="Worker Field Ops"
      avatarLetter="W"
      navItems={navItems}
      activeNavKey={activeTab}
      onSelectNav={(k) => setActiveTab(k as WorkerTab)}
      refreshSignal={refreshSignal}
    >
      {/* Calm Worker Hero Summary Card (matches Officer & Citizen) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  workerCoords ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    workerCoords ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                  }`}
                />
                {gpsStatus}
              </span>
              {workerCoords && (
                <span className="font-mono text-[11px] text-slate-400">
                  ({workerCoords.lat.toFixed(4)}, {workerCoords.lng.toFixed(4)})
                </span>
              )}
              <button
                type="button"
                onClick={requestGps}
                className="rounded-full border border-slate-200 bg-[#F8FBFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#0B2545] hover:bg-[#EAF3FF]"
              >
                {workerCoords ? "Refresh GPS" : "Lock GPS"}
              </button>
              <button
                type="button"
                onClick={() => setSimRain((prev) => (prev === 95 ? null : 95))}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  simRain === 95
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-[#F8FBFF] text-slate-600 hover:bg-slate-100"
                }`}
              >
                {simRain === 95 ? "95 mm/hr Storm ON" : "Preview 95mm Storm"}
              </button>
            </div>

            <h1 className="mt-1.5 text-lg font-bold tracking-tight text-[#0B2545] sm:text-xl">
              {heroHeadline}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              1. Today&apos;s Tasks → 2. Unresolved Backlog → 3. Completed History (≤10 per page • IP + GPS Geofence)
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-slate-100 pt-3 xl:w-[400px] xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-[#0284C7]">
                {todaysTasks.length}
              </div>
              <div className="text-[11px] text-slate-500">Today</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-amber-600">
                {earlierUnresolved.length}
              </div>
              <div className="text-[11px] text-slate-500">Unresolved</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-emerald-600">
                {completedTasks.length}
              </div>
              <div className="text-[11px] text-slate-500">Completed</div>
            </div>
          </div>
        </div>

        {/* Crew Selector + Calm View Pills */}
        <div className="mt-3.5 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <select
            value={crewFilter}
            onChange={(e) => {
              setCrewFilter(e.target.value);
              setTodayPage(1);
              setUnresolvedPage(1);
              setCompletedPage(1);
            }}
            aria-label="Filter by KDMC Worker Crew"
            className="min-h-[38px] rounded-full border border-slate-200 bg-[#F8FBFF] px-4 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0284C7] focus:outline-none sm:w-80"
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

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["ordered", "Ordered All"],
                ["today", `Today (${todaysTasks.length})`],
                ["unresolved", `Unresolved (${earlierUnresolved.length})`],
                ["completed", `Completed (${completedTasks.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === key
                    ? "bg-[#0B2545] text-white"
                    : "bg-[#F4F8FC] text-slate-600 hover:bg-[#EAF3FF] hover:text-[#0B2545]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Closed-Loop Reset Confirmation */}
      {resolvedBanner && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs text-emerald-900 shadow-2xs">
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
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {errorMsg}
        </div>
      )}

      {loading && priorities.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white py-12 text-center text-xs text-slate-400">
          Loading prioritized KDMC work orders...
        </div>
      ) : (
        <div className="space-y-5">
          {/* 1. TODAY'S TASKS (Shown First in Sky-Blue Box) */}
          {(activeTab === "ordered" || activeTab === "today") && (
            <section className="rounded-2xl border border-sky-200/80 bg-[#F4F9FF] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)] sm:p-5">
              <div className="mb-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
                  1. Today&apos;s Assigned Tasks ({todaysTasks.length})
                </h2>
                <p className="text-[11px] text-[#0369A1]">
                  Dispatched today (IST) • Priority queue for immediate field action
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
              </div>
              {visibleToday.length === 0 && (
                <p className="rounded-xl border border-dashed border-sky-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                  No tasks assigned today for the selected crew filter.
                </p>
              )}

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
            <section className="rounded-2xl border border-amber-200/80 bg-[#FFFDF4] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)] sm:p-5">
              <div className="mb-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wide text-amber-950">
                  2. Unresolved Tasks &amp; Drain Backlog ({earlierUnresolved.length})
                </h2>
                <p className="text-[11px] text-amber-800/80">
                  Earlier open assignments and preventive priority drains awaiting clearance
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
              </div>
              {visibleUnresolved.length === 0 && (
                <p className="rounded-xl border border-dashed border-amber-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                  Zero unresolved backlog tasks for this crew!
                </p>
              )}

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
            <section className="rounded-2xl border border-teal-200/80 bg-[#F2FBF9] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)] sm:p-5">
              <div className="mb-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wide text-teal-950">
                  3. Completed Tasks by Crew ({completedTasks.length})
                </h2>
                <p className="text-[11px] text-teal-800/80">
                  Verified clearances with Before / After photos &amp; timestamps
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {visibleCompleted.map((task) => (
                  <div
                    key={task.id}
                    className="rounded-xl border border-teal-200/80 bg-white p-3.5 text-xs shadow-2xs"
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
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        {task.before_image_url && (
                          <div>
                            <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                              Before Photo
                            </div>
                            <SafePhoto
                              src={task.before_image_url}
                              alt="Before cleanup"
                              className="h-24 w-full rounded-lg border border-slate-200 object-cover"
                            />
                          </div>
                        )}
                        {task.after_image_url && (
                          <div>
                            <div className="mb-1 text-[10px] font-bold uppercase text-emerald-700">
                              After Proof
                            </div>
                            <SafePhoto
                              src={task.after_image_url}
                              alt="After cleanup"
                              className="h-24 w-full rounded-lg border border-emerald-200 object-cover"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {visibleCompleted.length === 0 && (
                <p className="rounded-xl border border-dashed border-teal-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                  No completed cleanup tasks recorded yet for this crew filter.
                </p>
              )}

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
    </PravahShell>
  );
}
