"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import CitizenFeedTab from "@/components/CitizenFeedTab";
import CollectivesBox from "@/components/CollectivesBox";
import CrewTasksBox, { type CrewTaskStatusFilter } from "@/components/CrewTasksBox";
import DateWiseReportsBox, {
  type DateWiseStatusFilter,
} from "@/components/DateWiseReportsBox";
import DrainDetailDrawer from "@/components/DrainDetailDrawer";
import LocationStrip from "@/components/LocationStrip";
import PravahShell, { type ShellNavItem } from "@/components/PravahShell";
import PriorityZonesBox, { type PrioritySubFilter } from "@/components/PriorityZonesBox";
import ReportDetailModal, {
  type InspectedEntity,
  type LocationSpotSummary,
} from "@/components/ReportDetailModal";
import UnresolvedBox, { type UnresolvedSubFilter } from "@/components/UnresolvedBox";
import WardAnalyticsTab from "@/components/WardAnalyticsTab";
import WeatherSimBar from "@/components/WeatherSimBar";
import {
  fetchCollectives,
  fetchDrainsRisk,
  fetchHotspots,
  fetchMaintenanceTasks,
  fetchReports,
} from "@/lib/api";
import { subscribeLiveSync } from "@/lib/liveSync";
import type {
  CollectiveClusterItem,
  DrainRiskItem,
  DrainRiskKPIs,
  HotspotCluster,
  MaintenanceTaskDetailItem,
  ReportItem,
} from "@/lib/types";

const OfficerGISMap = dynamic(() => import("@/components/OfficerGISMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[480px] items-center justify-center rounded-2xl border border-slate-200/80 bg-white text-xs font-medium text-slate-400">
      Loading KDMC GIS Map...
    </div>
  ),
});

type CommandTab =
  | "all"
  | "datewise"
  | "priority"
  | "unresolved"
  | "crew"
  | "analytics";

type BoardSubTab = "triage" | "priority" | "datewise" | "unresolved" | "tasks";
type AnalyticsSubTab = "charts" | "spam";

export default function OfficerCommandPage() {
  const [simRainfall, setSimRainfall] = useState<number | null>(null);
  const [debouncedSim, setDebouncedSim] = useState<number | null>(null);

  const [kpis, setKpis] = useState<DrainRiskKPIs | null>(null);
  const [drains, setDrains] = useState<DrainRiskItem[]>([]);
  const [clusters, setClusters] = useState<HotspotCluster[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [blockedSpamCount, setBlockedSpamCount] = useState(0);
  const [collectives, setCollectives] = useState<CollectiveClusterItem[]>([]);
  const [tasks, setTasks] = useState<MaintenanceTaskDetailItem[]>([]);

  const [selectedDrainId, setSelectedDrainId] = useState<string | null>(null);
  const [selectedSpotKey, setSelectedSpotKey] = useState<string | null>(null);
  const [inspectedEntity, setInspectedEntity] = useState<InspectedEntity | null>(null);
  const [focusLocation, setFocusLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  // Primary Category + Context-Specific Subcategories inside the Floating Bar
  const [activeTab, setActiveTab] = useState<CommandTab>("all");
  const [boardSubTab, setBoardSubTab] = useState<BoardSubTab>("triage");
  const [dateWiseSub, setDateWiseSub] = useState<DateWiseStatusFilter>("ALL");
  const [dateWiseSort, setDateWiseSort] = useState<"newest" | "oldest">("newest");
  const [prioritySub, setPrioritySub] = useState<PrioritySubFilter>("ALL");
  const [unresolvedSub, setUnresolvedSub] = useState<UnresolvedSubFilter>("ALL");
  const [crewTaskSub, setCrewTaskSub] = useState<CrewTaskStatusFilter>("ALL");
  const [analyticsSub, setAnalyticsSub] = useState<AnalyticsSubTab>("charts");

  const [search, setSearch] = useState("");
  const [actionToast, setActionToast] = useState<string | null>(null);

  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const knownReportIdsRef = useRef<Set<string> | null>(null);
  const knownResolvedIdsRef = useRef<Set<string> | null>(null);

  const requestKey = `${debouncedSim ?? "live"}:${refreshSignal}`;
  const isUpdating = loadedKey !== requestKey;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSim(simRainfall);
    }, 150);
    return () => clearTimeout(timer);
  }, [simRainfall]);

  useEffect(() => {
    let active = true;

    const loadDashboardData = (isBackgroundPoll: boolean) => {
      Promise.allSettled([
        fetchDrainsRisk(debouncedSim),
        fetchHotspots(),
        fetchReports(false),
        fetchCollectives(),
        fetchMaintenanceTasks("all"),
      ])
        .then(([riskRes, hotspotRes, reportsRes, collectivesRes, tasksRes]) => {
          if (!active) return;

          if (riskRes.status === "fulfilled") {
            setKpis(riskRes.value.kpis);
            setDrains(riskRes.value.drains);
          }
          if (hotspotRes.status === "fulfilled") {
            setClusters(hotspotRes.value.clusters);
          }
          if (reportsRes.status === "fulfilled") {
            const incoming = reportsRes.value.reports;
            const prevIds = knownReportIdsRef.current;
            const nextIds = new Set(incoming.map((r) => r.id));
            if (isBackgroundPoll && prevIds) {
              const newlyArrived = incoming.find((r) => r.is_valid && !prevIds.has(r.id));
              if (newlyArrived) {
                setActionToast(
                  `New citizen report received: ${newlyArrived.ticket_code} (${newlyArrived.drain_name || "Unmapped Spot"})`
                );
              }
            }
            knownReportIdsRef.current = nextIds;
            setReports(incoming);
            setBlockedSpamCount(reportsRes.value.blocked_spam_count);
          }
          if (collectivesRes.status === "fulfilled") {
            setCollectives(collectivesRes.value.collectives);
          }
          if (tasksRes.status === "fulfilled") {
            const incomingTasks = tasksRes.value.tasks;
            const resolvedSet = new Set(
              incomingTasks.filter((t) => t.status === "resolved").map((t) => t.id)
            );
            const prevResolved = knownResolvedIdsRef.current;
            if (isBackgroundPoll && prevResolved) {
              const newlyResolved = incomingTasks.find(
                (t) => t.status === "resolved" && !prevResolved.has(t.id)
              );
              if (newlyResolved) {
                setActionToast(
                  `Cleanup verified: ${newlyResolved.assigned_crew} settled ${newlyResolved.ticket_code || newlyResolved.drain_code}`
                );
              }
            }
            knownResolvedIdsRef.current = resolvedSet;
            setTasks(incomingTasks);
          }

          if (!isBackgroundPoll) {
            const coreFailed =
              riskRes.status === "rejected"
                ? riskRes.reason
                : hotspotRes.status === "rejected"
                  ? hotspotRes.reason
                  : reportsRes.status === "rejected"
                    ? reportsRes.reason
                    : null;

            if (coreFailed) {
              setErrorMsg(
                coreFailed instanceof Error
                  ? coreFailed.message
                  : "Failed to connect to Pravah AI backend"
              );
            } else {
              setErrorMsg(null);
            }
          }
        })
        .finally(() => {
          if (active && !isBackgroundPoll) setLoadedKey(requestKey);
        });
    };

    loadDashboardData(false);
    const pollTimer = setInterval(() => loadDashboardData(true), 4000);
    const unsub = subscribeLiveSync(() => loadDashboardData(true));
    const onFocus = () => loadDashboardData(true);
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      clearInterval(pollTimer);
      unsub();
      window.removeEventListener("focus", onFocus);
    };
  }, [debouncedSim, refreshSignal, requestKey]);

  const selectedDrain = useMemo(
    () => drains.find((d) => d.id === selectedDrainId) ?? null,
    [drains, selectedDrainId]
  );

  const isInspecting = Boolean(selectedDrain || inspectedEntity);

  const effectiveRainfall =
    debouncedSim ?? kpis?.effective_rainfall_mm_hr ?? kpis?.live_rainfall_mm_hr ?? 0;

  const verifiedReportsCount = useMemo(
    () => reports.filter((r) => r.is_valid).length,
    [reports]
  );
  const unresolvedCount = useMemo(
    () => reports.filter((r) => r.is_valid && r.status !== "cleared").length,
    [reports]
  );
  const priorityHighCount = useMemo(
    () =>
      drains.filter(
        (d) => d.priority_tier === "CRITICAL" || d.priority_tier === "HIGH"
      ).length,
    [drains]
  );
  const activeCrewTasksCount = useMemo(
    () => tasks.filter((t) => t.status !== "resolved").length,
    [tasks]
  );
  const resolvedCrewTasksCount = useMemo(
    () => tasks.filter((t) => t.status === "resolved").length,
    [tasks]
  );

  const triggerRefresh = (toastMsg?: string) => {
    if (toastMsg) setActionToast(toastMsg);
    setRefreshSignal((n) => n + 1);
  };

  const openDrainDrawer = (drainId: string) => {
    setInspectedEntity(null);
    setSelectedSpotKey(null);
    setSelectedDrainId(drainId);
  };

  const openEntityDrawer = (entity: InspectedEntity, spotKey: string | null = null) => {
    setSelectedDrainId(null);
    setSelectedSpotKey(spotKey);
    setInspectedEntity(entity);
  };

  const handleSelectTopLocation = (spot: LocationSpotSummary) => {
    setFocusLocation({ lat: spot.lat, lng: spot.lng });
    openEntityDrawer({ kind: "location", spot }, spot.spotKey);
  };

  const navItems: ShellNavItem[] = [
    { key: "all", label: "Dashboard", icon: "grid" },
    { key: "unresolved", label: "Locations", icon: "pin", badge: unresolvedCount },
    { key: "datewise", label: "Reports", icon: "doc", badge: verifiedReportsCount },
    { key: "priority", label: "Priority Zones", icon: "bolt", badge: priorityHighCount },
    { key: "crew", label: "Crew Tasks", icon: "check", badge: activeCrewTasksCount },
    { key: "analytics", label: "Analytics", icon: "chart" },
  ];

  const CATEGORY_TABS: { key: CommandTab; label: string; count?: number }[] = [
    { key: "all", label: "Command Board" },
    { key: "datewise", label: "Date-Wise", count: verifiedReportsCount },
    { key: "priority", label: "Priority Zones", count: priorityHighCount || drains.length },
    { key: "unresolved", label: "Unresolved", count: unresolvedCount },
    { key: "crew", label: "Tasks", count: activeCrewTasksCount },
    { key: "analytics", label: "Analytics" },
  ];

  return (
    <>
      <PravahShell
        role="officer"
        portalLabel="Officer Command"
        avatarLetter="O"
        navItems={navItems}
        activeNavKey={activeTab}
        onSelectNav={(k) => setActiveTab(k as CommandTab)}
        refreshSignal={refreshSignal}
      >
        {/* Calm Top Status Hero Card */}
        <WeatherSimBar
          kpis={kpis}
          simRainfall={simRainfall}
          pendingCount={collectives.reduce((sum, c) => sum + c.report_count, 0)}
          onSimChange={setSimRainfall}
          isUpdating={isUpdating}
        />

        {/* Top Reported Locations Strip */}
        <LocationStrip
          reports={reports}
          drains={drains}
          tasks={tasks}
          selectedSpotKey={selectedSpotKey}
          onSelectLocation={handleSelectTopLocation}
        />

        {errorMsg && (
          <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <span>API Connection Notice: {errorMsg}</span>
            <button
              type="button"
              onClick={() => triggerRefresh()}
              className="rounded-full bg-rose-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
            >
              Retry
            </button>
          </div>
        )}

        {/* Minimal 2-Card Split: Crisp Left GIS Map + Right Municipal Command */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          <div className="lg:sticky lg:top-[72px] lg:col-span-6 lg:h-[calc(100vh-110px)] lg:min-h-[520px] xl:col-span-7">
            <OfficerGISMap
              drains={drains}
              clusters={clusters}
              reports={reports}
              effectiveRainfallMmHr={effectiveRainfall}
              selectedDrainId={selectedDrainId}
              focusLocation={focusLocation}
              onSelectDrain={openDrainDrawer}
            />
          </div>

          <section
            aria-hidden={isInspecting}
            className={`rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] transition-all duration-200 sm:p-5 lg:col-span-6 xl:col-span-5 ${
              isInspecting
                ? "pointer-events-none select-none opacity-35 blur-[4px]"
                : ""
            }`}
          >
            {/* TIER 1: Primary Category Box (Unified Accent Container) */}
            <div className="rounded-2xl border border-sky-200/90 bg-[#EAF3FF] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B2545] text-white">
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                      <path d="M10 2L2 6v2h16V6l-8-4zM4 10v6h2v-6H4zm5 0v6h2v-6H9zm5 0v6h2v-6h-2zM2 18v1h16v-1H2z" />
                    </svg>
                  </span>
                  <h1 className="text-sm font-extrabold uppercase tracking-wide text-[#0B2545]">
                    Municipal Command
                  </h1>
                </div>

                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ticket, drain, crew..."
                  className="w-full rounded-full border border-sky-200 bg-white px-3.5 py-1.5 text-xs text-[#0B2545] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none sm:w-44"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_TABS.map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-[#0B2545] text-white shadow-xs"
                          : "bg-white/90 text-[#0B2545] hover:bg-white hover:text-[#0284C7]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                            active
                              ? "bg-[#0284C7] text-white"
                              : "bg-[#EAF3FF] text-[#0B2545]"
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* TIER 2: Floating Slightly Faded Subcategory Filter Bar (Zero Long Scrolling) */}
            <div className="mt-2.5 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-[#F5F9FF]/90 px-3 py-2 shadow-2xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Filter:
                </span>

                {activeTab === "all" &&
                  (
                    [
                      ["triage", `Area Triage (${collectives.length})`],
                      ["priority", `Priority Risks (${priorityHighCount})`],
                      ["datewise", `Date-Wise (${verifiedReportsCount})`],
                      ["unresolved", `Unresolved (${unresolvedCount})`],
                      ["tasks", `Crew Tasks (${activeCrewTasksCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBoardSubTab(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        boardSubTab === key
                          ? "bg-[#0284C7] text-white shadow-2xs"
                          : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                {activeTab === "datewise" && (
                  <>
                    {(
                      [
                        ["ALL", "All Verified"],
                        ["VERIFIED", "Pending"],
                        ["ASSIGNED", "With Crew"],
                        ["CLEARED", "Cleared"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDateWiseSub(key)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          dateWiseSub === key
                            ? "bg-[#0284C7] text-white shadow-2xs"
                            : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setDateWiseSort((s) => (s === "newest" ? "oldest" : "newest"))
                      }
                      className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B2545] hover:bg-sky-50"
                    >
                      {dateWiseSort === "newest" ? "Newest ↓" : "Oldest ↑"}
                    </button>
                  </>
                )}

                {activeTab === "priority" &&
                  (
                    [
                      ["ALL", `All (${drains.length})`],
                      ["CRITICAL", "Critical (≥80)"],
                      ["HIGH", "High (55–79)"],
                      ["ROUTINE", "Routine (<55)"],
                      ["HOTSPOTS", "DBSCAN Hotspots"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPrioritySub(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        prioritySub === key
                          ? "bg-[#0284C7] text-white shadow-2xs"
                          : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                {activeTab === "unresolved" &&
                  (
                    [
                      ["ALL", `All Open (${unresolvedCount})`],
                      ["AWAITING_DISPATCH", "Needs Crew"],
                      ["IN_PROGRESS", "With Crew"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setUnresolvedSub(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        unresolvedSub === key
                          ? "bg-[#0284C7] text-white shadow-2xs"
                          : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                {activeTab === "crew" &&
                  (
                    [
                      ["ALL", `All (${tasks.length})`],
                      ["ACTIVE", `Active (${activeCrewTasksCount})`],
                      ["RESOLVED", `Completed (${resolvedCrewTasksCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCrewTaskSub(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        crewTaskSub === key
                          ? "bg-[#0284C7] text-white shadow-2xs"
                          : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                {activeTab === "analytics" &&
                  (
                    [
                      ["charts", "Ward & Rainfall Charts"],
                      ["spam", `Spam Audit (${blockedSpamCount} blocked)`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAnalyticsSub(key)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        analyticsSub === key
                          ? "bg-[#0284C7] text-white shadow-2xs"
                          : "bg-white/80 text-slate-600 hover:bg-white hover:text-[#0B2545]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
              </div>
            </div>

            {actionToast && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                <span>{actionToast}</span>
                <button
                  type="button"
                  onClick={() => setActionToast(null)}
                  className="text-[11px] font-bold text-emerald-700 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Focused Active View (Switches cleanly based on Category + Subcategory above) */}
            <div className="space-y-4">
              {activeTab === "all" && (
                <>
                  {boardSubTab === "triage" &&
                    (collectives.length > 0 ? (
                      <CollectivesBox
                        collectives={collectives}
                        search={search}
                        onInspectCollective={(collective) =>
                          openEntityDrawer({ kind: "collective", collective })
                        }
                        onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                        onDispatched={triggerRefresh}
                      />
                    ) : (
                      <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-[#F2FBF9] px-4 py-4 text-xs text-[#0B2545]">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                          ✓
                        </span>
                        <div>
                          <div className="font-bold">No Pending Citizen Area Collectives</div>
                          <div className="text-slate-500">
                            Switch subcategories above to inspect Priority Risks, Date-Wise Feed, Unresolved Alerts, or Crew Tasks.
                          </div>
                        </div>
                      </div>
                    ))}

                  {boardSubTab === "priority" && (
                    <PriorityZonesBox
                      key="board:priority"
                      drains={drains}
                      effectiveRainfallMmHr={effectiveRainfall}
                      search={search}
                      onSelectDrain={openDrainDrawer}
                      onAssigned={triggerRefresh}
                    />
                  )}

                  {boardSubTab === "datewise" && (
                    <DateWiseReportsBox
                      key="board:datewise"
                      reports={reports}
                      drains={drains}
                      blockedSpamCount={blockedSpamCount}
                      search={search}
                      onInspectReport={(report) =>
                        openEntityDrawer({ kind: "report", report })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />
                  )}

                  {boardSubTab === "unresolved" && (
                    <UnresolvedBox
                      key="board:unresolved"
                      reports={reports}
                      search={search}
                      onInspectReport={(report) =>
                        openEntityDrawer({ kind: "report", report })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />
                  )}

                  {boardSubTab === "tasks" && (
                    <CrewTasksBox
                      key="board:tasks"
                      tasks={tasks}
                      search={search}
                      onSelectDrain={openDrainDrawer}
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />
                  )}
                </>
              )}

              {activeTab === "datewise" && (
                <DateWiseReportsBox
                  key={`datewise:${dateWiseSub}:${dateWiseSort}`}
                  reports={reports}
                  drains={drains}
                  blockedSpamCount={blockedSpamCount}
                  search={search}
                  controlledStatusFilter={dateWiseSub}
                  controlledSortOrder={dateWiseSort}
                  hideInternalFilters
                  onInspectReport={(report) =>
                    openEntityDrawer({ kind: "report", report })
                  }
                  onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                />
              )}

              {activeTab === "priority" && (
                <PriorityZonesBox
                  key={`priority:${prioritySub}`}
                  drains={drains}
                  effectiveRainfallMmHr={effectiveRainfall}
                  search={search}
                  controlledFilter={prioritySub}
                  hideInternalFilters
                  onSelectDrain={openDrainDrawer}
                  onAssigned={triggerRefresh}
                />
              )}

              {activeTab === "unresolved" && (
                <UnresolvedBox
                  key={`unresolved:${unresolvedSub}`}
                  reports={reports}
                  search={search}
                  controlledSubFilter={unresolvedSub}
                  hideInternalFilters
                  onInspectReport={(report) =>
                    openEntityDrawer({ kind: "report", report })
                  }
                  onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                />
              )}

              {activeTab === "crew" && (
                <CrewTasksBox
                  key={`crew:${crewTaskSub}`}
                  tasks={tasks}
                  search={search}
                  controlledStatusFilter={crewTaskSub}
                  hideInternalFilters
                  onSelectDrain={openDrainDrawer}
                  onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                />
              )}

              {activeTab === "analytics" && (
                <div className="space-y-4">
                  {analyticsSub === "charts" ? (
                    <WardAnalyticsTab
                      simRainfall={debouncedSim}
                      refreshSignal={refreshSignal}
                    />
                  ) : (
                    <div className="rounded-2xl border border-slate-200/80 bg-[#F8FBFF] p-3.5">
                      <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
                        Vision Gatekeeper Feed &amp; Spam Audit
                      </h3>
                      <CitizenFeedTab
                        onSelectDrain={openDrainDrawer}
                        onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                        onInspectReport={(report) =>
                          openEntityDrawer({ kind: "report", report })
                        }
                        refreshSignal={refreshSignal}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </PravahShell>

      <DrainDetailDrawer
        drain={selectedDrain}
        simRainfall={debouncedSim}
        onClose={() => setSelectedDrainId(null)}
        onAssigned={() => triggerRefresh()}
      />

      <ReportDetailModal
        entity={inspectedEntity}
        drains={drains}
        onClose={() => {
          setInspectedEntity(null);
          setSelectedSpotKey(null);
        }}
        onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
        onSelectDrain={openDrainDrawer}
        onDispatched={(msg) => {
          triggerRefresh(msg);
          setInspectedEntity(null);
          setSelectedSpotKey(null);
        }}
      />
    </>
  );
}
