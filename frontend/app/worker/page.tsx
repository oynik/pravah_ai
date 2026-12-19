"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MobilePortalHeader from "@/components/MobilePortalHeader";
import PaginationBar from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import WorkOrderCard from "@/components/WorkOrderCard";
import {
  fetchMaintenancePriorities,
  fetchMaintenanceTasks,
  fetchPipelineSiltLogs,
} from "@/lib/api";
import { KDMC_CREWS } from "@/lib/crews";
import { formatISTDateTime, isTodayIST } from "@/lib/format";
import { subscribeLiveSync } from "@/lib/liveSync";
import type {
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
  MaintenanceTaskDetailItem,
  PipelineSiltLogItem,
} from "@/lib/types";

type WorkerTab = "ordered" | "today" | "unresolved" | "completed";

export default function WorkerAppPage() {
  const [priorities, setPriorities] = useState<MaintenancePriorityItem[]>([]);
  const [allTasks, setAllTasks] = useState<MaintenanceTaskDetailItem[]>([]);
  const [siltLogs, setSiltLogs] = useState<PipelineSiltLogItem[]>([]);
  const [crewFilter, setCrewFilter] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<WorkerTab>("ordered");
  const [pageSize, setPageSize] = useState<5 | 10>(5);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [resolvedBanner, setResolvedBanner] =
    useState<MaintenanceResolveResponse | null>(null);
  const [liveTaskAlert, setLiveTaskAlert] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const knownActiveTaskIdsRef = useRef<Set<string> | null>(null);

  const [todayPage, setTodayPage] = useState(1);
  const [unresolvedPage, setUnresolvedPage] = useState(1);
  const [completedPage, setCompletedPage] = useState(1);
  const [siltLogPage, setSiltLogPage] = useState(1);

  const [workerCoords, setWorkerCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>("Checking location...");

  const requestGps = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("Location not available on this phone");
      return;
    }
    setGpsStatus("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setWorkerCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsStatus("Location On ✓");
      },
      () => {
        setGpsStatus("Tap 'Turn On Location' to allow GPS");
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
          setGpsStatus("Location On ✓");
        },
        () => {
          if (active) setGpsStatus("Turn on GPS before uploading work photo");
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
    return () => {
      active = false;
    };
  }, []);

  const requestKey = `worker:${refreshSignal}`;
  const loading = fetchedKey !== requestKey;

  useEffect(() => {
    let active = true;

    const loadWorkerTasks = (isBackgroundPoll: boolean) => {
      Promise.allSettled([
        fetchMaintenancePriorities(null),
        fetchMaintenanceTasks("all"),
        fetchPipelineSiltLogs(undefined, 30),
      ])
        .then(([prioRes, tasksRes, siltRes]) => {
          if (!active) return;
          if (prioRes.status === "fulfilled") {
            const items = prioRes.value.priorities;
            const openTaskIds = new Set(
              items.filter((i) => i.task_id).map((i) => i.task_id as string)
            );
            const prevIds = knownActiveTaskIdsRef.current;
            if (isBackgroundPoll && prevIds) {
              const added = items.find((i) => i.task_id && !prevIds.has(i.task_id));
              if (added) {
                setLiveTaskAlert(
                  `New task assigned by Officer: ${added.drain.name}${added.ticket_code ? ` (${added.ticket_code})` : ""}`
                );
              }
            }
            knownActiveTaskIdsRef.current = openTaskIds;
            setPriorities(items);
            if (!isBackgroundPoll) setErrorMsg(null);
          } else if (!isBackgroundPoll) {
            setErrorMsg(
              prioRes.reason instanceof Error
                ? prioRes.reason.message
                : "Could not load your tasks"
            );
          }
          if (tasksRes.status === "fulfilled") {
            setAllTasks(tasksRes.value.tasks);
          }
          if (siltRes.status === "fulfilled") {
            setSiltLogs(siltRes.value.logs);
          }
        })
        .finally(() => {
          if (active && !isBackgroundPoll) setFetchedKey(requestKey);
        });
    };

    loadWorkerTasks(false);
    const pollTimer = setInterval(() => loadWorkerTasks(true), 4000);
    const unsub = subscribeLiveSync(() => loadWorkerTasks(true));
    const onFocus = () => loadWorkerTasks(true);
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      clearInterval(pollTimer);
      unsub();
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshSignal, requestKey]);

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

  const todayTotalPages = Math.max(1, Math.ceil(todaysTasks.length / pageSize));
  const safeTodayPage = Math.min(todayPage, todayTotalPages);
  const visibleToday = todaysTasks.slice(
    (safeTodayPage - 1) * pageSize,
    safeTodayPage * pageSize
  );

  const unresolvedTotalPages = Math.max(
    1,
    Math.ceil(earlierUnresolved.length / pageSize)
  );
  const safeUnresolvedPage = Math.min(unresolvedPage, unresolvedTotalPages);
  const visibleUnresolved = earlierUnresolved.slice(
    (safeUnresolvedPage - 1) * pageSize,
    safeUnresolvedPage * pageSize
  );

  const completedTotalPages = Math.max(
    1,
    Math.ceil(completedTasks.length / pageSize)
  );
  const safeCompletedPage = Math.min(completedPage, completedTotalPages);
  const visibleCompleted = completedTasks.slice(
    (safeCompletedPage - 1) * pageSize,
    safeCompletedPage * pageSize
  );

  const siltLogsTotalPages = Math.max(1, Math.ceil(siltLogs.length / pageSize));
  const safeSiltLogPage = Math.min(siltLogPage, siltLogsTotalPages);
  const visibleSiltLogs = siltLogs.slice(
    (safeSiltLogPage - 1) * pageSize,
    safeSiltLogPage * pageSize
  );

  const handleUpdated = (resolvedInfo?: MaintenanceResolveResponse) => {
    if (resolvedInfo) setResolvedBanner(resolvedInfo);
    setRefreshSignal((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-[#F6FAFF] text-[#0B2545]">
      <MobilePortalHeader role="worker" subtitle="Field Worker" />

      {/* Strictly Mobile-First Single Column even on Desktop */}
      <main className="mx-auto w-full max-w-lg space-y-4 px-4 py-5">
        {/* Simple Top Worker Card */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-bold text-[#0B2545]">
                My Cleaning Tasks
              </h1>
              <p className="text-xs text-slate-500">
                1. Go to place → 2. Clean drain → 3. Upload photo
              </p>
            </div>
            <button
              type="button"
              onClick={requestGps}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                workerCoords
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {workerCoords ? "📍 Location On ✓" : "📍 Turn On Location"}
            </button>
          </div>

          {!workerCoords && (
            <p className="mt-1.5 text-[11px] font-medium text-amber-800">
              {gpsStatus}
            </p>
          )}

          {/* Simple Team Selector + Per-Page Size Switch */}
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Select Your Team
              </label>
              <select
                value={crewFilter}
                onChange={(e) => {
                  setCrewFilter(e.target.value);
                  setTodayPage(1);
                  setUnresolvedPage(1);
                  setCompletedPage(1);
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8FBFF] px-3 py-2 text-xs font-bold text-[#0B2545]"
              >
                <option value="ALL">All Teams ({priorities.length} open)</option>
                <option value="ASSIGNED_ONLY">
                  Only Officer-Assigned Tasks ({priorities.filter((p) => p.assigned_crew).length})
                </option>
                {crewOptions.map((crew) => (
                  <option key={crew} value={crew}>
                    {crew}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Tasks / Page
              </label>
              <div className="grid min-h-[44px] grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-[#F8FBFF] p-1">
                {([5, 10] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      setPageSize(sz);
                      setTodayPage(1);
                      setUnresolvedPage(1);
                      setCompletedPage(1);
                    }}
                    className={`rounded-lg px-3 text-xs font-bold transition ${
                      pageSize === sz
                        ? "bg-[#0B2545] text-white"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4 Simple Pill Tabs */}
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-full bg-[#F4F8FC] p-1">
            {(
              [
                ["ordered", "All Order"],
                ["today", `Today (${todaysTasks.length})`],
                ["unresolved", `Pending (${earlierUnresolved.length})`],
                ["completed", `Done (${completedTasks.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`min-h-[38px] rounded-full px-1.5 text-[11px] font-bold transition ${
                  activeTab === key
                    ? "bg-[#0B2545] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0B2545]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* Live New Assignment Notification Banner */}
        {liveTaskAlert && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-300 bg-[#EAF3FF] px-4 py-3 text-xs font-bold text-[#0B2545] shadow-2xs">
            <span>🔔 {liveTaskAlert}</span>
            <button
              type="button"
              onClick={() => setLiveTaskAlert(null)}
              className="text-[11px] font-semibold text-[#0284C7] hover:underline"
            >
              OK
            </button>
          </div>
        )}

        {/* Simple Green Completion Message + Confined Silt Audit Print Log */}
        {resolvedBanner && (
          <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <div className="font-bold text-emerald-950">
              ✓ Work Verified &amp; Completed!
            </div>
            <p>{resolvedBanner.cleanup_verdict.ai_summary}</p>
            <p className="font-semibold">
              {resolvedBanner.remaining_open_tasks > 0
                ? `${resolvedBanner.remaining_open_tasks} more task(s) left in this area.`
                : `Area cleared cleanly (${resolvedBanner.updated_drain.code}).`}
            </p>
            {resolvedBanner.silt_log && (
              <div className="rounded-xl border border-emerald-300/80 bg-white p-2.5 text-[11px] text-[#0B2545]">
                <div className="flex flex-wrap items-center justify-between gap-1 font-bold">
                  <span>
                    Pipe: {resolvedBanner.silt_log.drain_code} (Silt{" "}
                    {resolvedBanner.silt_log.silt_before_pct}% →{" "}
                    {resolvedBanner.silt_log.silt_after_pct}%)
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700">
                    {formatISTDateTime(resolvedBanner.silt_log.logged_at)}
                  </span>
                </div>
                <div className="mt-1 break-all font-mono text-[10px] text-slate-600">
                  {resolvedBanner.silt_log.log_line}
                </div>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {loading && priorities.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white py-10 text-center text-xs text-slate-400">
            Loading your tasks...
          </div>
        ) : (
          <div className="space-y-4">
            {/* 1. TODAY'S WORK (Sky Blue Box) */}
            {(activeTab === "ordered" || activeTab === "today") && (
              <section className="rounded-2xl border border-sky-200/80 bg-[#F4F9FF] p-3.5">
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-[#0B2545]">
                    1. Today&apos;s Tasks ({todaysTasks.length})
                  </h2>
                  <p className="text-xs text-[#0369A1]">
                    Finish these tasks first today
                  </p>
                </div>

                <div className="space-y-3">
                  {visibleToday.map((item, idx) => (
                    <WorkOrderCard
                      key={item.task_id || item.drain.id}
                      item={item}
                      rank={(safeTodayPage - 1) * pageSize + idx + 1}
                      isTodayTask
                      taskAssignedAt={item.task_id ? taskById.get(item.task_id)?.created_at : null}
                      workerCoords={workerCoords}
                      onRequestGps={requestGps}
                      onUpdated={handleUpdated}
                    />
                  ))}
                  {visibleToday.length === 0 && (
                    <p className="rounded-xl border border-dashed border-sky-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      No new tasks assigned today for this team.
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeTodayPage}
                  totalItems={todaysTasks.length}
                  pageSize={pageSize}
                  onPageChange={setTodayPage}
                  label="today's tasks"
                />
              </section>
            )}

            {/* 2. PENDING / UNRESOLVED WORK (Soft Amber Box) */}
            {(activeTab === "ordered" || activeTab === "unresolved") && (
              <section className="rounded-2xl border border-amber-200/80 bg-[#FFFDF4] p-3.5">
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-amber-950">
                    2. Pending / Unresolved Tasks ({earlierUnresolved.length})
                  </h2>
                  <p className="text-xs text-amber-800/80">
                    Remaining areas still waiting to be cleaned
                  </p>
                </div>

                <div className="space-y-3">
                  {visibleUnresolved.map((item, idx) => (
                    <WorkOrderCard
                      key={item.task_id || item.drain.id}
                      item={item}
                      rank={(safeUnresolvedPage - 1) * pageSize + idx + 1}
                      taskAssignedAt={item.task_id ? taskById.get(item.task_id)?.created_at : null}
                      workerCoords={workerCoords}
                      onRequestGps={requestGps}
                      onUpdated={handleUpdated}
                    />
                  ))}
                  {visibleUnresolved.length === 0 && (
                    <p className="rounded-xl border border-dashed border-amber-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      No pending tasks left!
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeUnresolvedPage}
                  totalItems={earlierUnresolved.length}
                  pageSize={pageSize}
                  onPageChange={setUnresolvedPage}
                  label="pending tasks"
                />
              </section>
            )}

            {/* 3. WORK COMPLETED BY WORKER (Soft Teal Box) */}
            {(activeTab === "ordered" || activeTab === "completed") && (
              <section className="rounded-2xl border border-teal-200/80 bg-[#F2FBF9] p-3.5">
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-teal-950">
                    3. Completed Work ({completedTasks.length})
                  </h2>
                  <p className="text-xs text-teal-800/80">
                    Cleanups already checked &amp; accepted
                  </p>
                </div>

                <div className="space-y-3">
                  {visibleCompleted.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-2xl border border-teal-200/80 bg-white p-3.5 text-xs shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          ✓ Completed
                        </span>
                        {task.ticket_code && (
                          <span className="rounded-full bg-[#0B2545] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {task.ticket_code}
                          </span>
                        )}
                      </div>

                      <h3 className="mt-1.5 text-sm font-bold text-[#0B2545]">
                        {task.drain_name}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {task.ward} • Cleaned {formatISTDateTime(task.resolved_at)}
                      </p>

                      {task.worker_notes && (
                        <p className="mt-1.5 rounded-xl bg-[#F4F8FC] px-3 py-1.5 text-[11px] text-slate-700">
                          {task.worker_notes}
                        </p>
                      )}

                      {(task.before_image_url || task.after_image_url) && (
                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          {task.before_image_url && (
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">
                                Before
                              </div>
                              <SafePhoto
                                src={task.before_image_url}
                                alt="Before"
                                className="h-24 w-full rounded-lg border border-slate-200 object-cover"
                              />
                            </div>
                          )}
                          {task.after_image_url && (
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-emerald-700">
                                After Cleaning
                              </div>
                              <SafePhoto
                                src={task.after_image_url}
                                alt="After"
                                className="h-24 w-full rounded-lg border border-emerald-200 object-cover"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {visibleCompleted.length === 0 && (
                    <p className="rounded-xl border border-dashed border-teal-200 bg-white/80 py-6 text-center text-xs text-slate-500">
                      No completed work yet for this team.
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeCompletedPage}
                  totalItems={completedTasks.length}
                  pageSize={pageSize}
                  onPageChange={setCompletedPage}
                  label="completed tasks"
                />
              </section>
            )}

            {/* 4. SAVED PIPELINE SILT AUDIT LOGS (Postgres History) */}
            {(activeTab === "ordered" || activeTab === "completed") && (
              <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_2px_10px_rgba(11,37,69,0.03)]">
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-[#0B2545]">
                    4. Pipeline Silt Audit Logs ({siltLogs.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Saved date &amp; silt % reading of last pipeline cleanups
                  </p>
                </div>

                <div className="space-y-2">
                  {visibleSiltLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-200/80 bg-[#F8FBFF] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono font-bold text-[#0B2545]">
                          {log.drain_code} • {log.drain_name}
                        </span>
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                          Silt {log.silt_before_pct}% → {log.silt_after_pct}%
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-slate-600">
                        Date: {formatISTDateTime(log.logged_at)} • {log.assigned_crew || "KDMC Crew"}
                      </div>
                      <div className="mt-1.5 break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-700">
                        {log.log_line}
                      </div>
                    </div>
                  ))}
                  {visibleSiltLogs.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
                      No pipeline silt logs recorded yet. Upload a clean photo to log one.
                    </p>
                  )}
                </div>

                <PaginationBar
                  currentPage={safeSiltLogPage}
                  totalItems={siltLogs.length}
                  pageSize={pageSize}
                  onPageChange={setSiltLogPage}
                  label="pipeline silt logs"
                />
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
