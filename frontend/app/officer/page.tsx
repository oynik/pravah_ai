"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import CitizenFeedTab from "@/components/CitizenFeedTab";
import CollectivesBox from "@/components/CollectivesBox";
import CrewTasksBox from "@/components/CrewTasksBox";
import DateWiseReportsBox from "@/components/DateWiseReportsBox";
import DrainDetailDrawer from "@/components/DrainDetailDrawer";
import LocationStrip from "@/components/LocationStrip";
import OfficerSidebar, { type OfficerSection } from "@/components/OfficerSidebar";
import PriorityZonesBox from "@/components/PriorityZonesBox";
import ReportDetailModal, {
  type InspectedEntity,
  type LocationSpotSummary,
} from "@/components/ReportDetailModal";
import UnresolvedBox from "@/components/UnresolvedBox";
import WardAnalyticsTab from "@/components/WardAnalyticsTab";
import WeatherSimBar from "@/components/WeatherSimBar";
import {
  fetchCollectives,
  fetchDrainsRisk,
  fetchHealth,
  fetchHotspots,
  fetchMaintenanceTasks,
  fetchReports,
} from "@/lib/api";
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

export default function OfficerCommandPage() {
  const [simRainfall, setSimRainfall] = useState<number | null>(null);
  const [debouncedSim, setDebouncedSim] = useState<number | null>(null);
  const [apiState, setApiState] = useState<"checking" | "live" | "offline">("checking");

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

  const [sidebarSection, setSidebarSection] = useState<OfficerSection>("dashboard");
  const [activeTab, setActiveTab] = useState<CommandTab>("all");
  const [search, setSearch] = useState("");
  const [actionToast, setActionToast] = useState<string | null>(null);

  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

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
    fetchHealth()
      .then((res) => {
        if (active) setApiState(res.status === "ok" ? "live" : "offline");
      })
      .catch(() => {
        if (active) setApiState("offline");
      });
    return () => {
      active = false;
    };
  }, [refreshSignal]);

  useEffect(() => {
    let active = true;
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
          setReports(reportsRes.value.reports);
          setBlockedSpamCount(reportsRes.value.blocked_spam_count);
        }
        if (collectivesRes.status === "fulfilled") {
          setCollectives(collectivesRes.value.collectives);
        }
        if (tasksRes.status === "fulfilled") {
          setTasks(tasksRes.value.tasks);
        }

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
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey);
      });
    return () => {
      active = false;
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

  const handleSidebarSelect = (section: OfficerSection) => {
    setSidebarSection(section);
    if (section === "dashboard") setActiveTab("all");
    else if (section === "locations") setActiveTab("unresolved");
    else if (section === "reports") setActiveTab("datewise");
    else if (section === "priority") setActiveTab("priority");
    else if (section === "tasks") setActiveTab("crew");
    else if (section === "analytics") setActiveTab("analytics");
  };

  const handlePillTabSelect = (tab: CommandTab) => {
    setActiveTab(tab);
    if (tab === "all") setSidebarSection("dashboard");
    else if (tab === "datewise") setSidebarSection("reports");
    else if (tab === "priority") setSidebarSection("priority");
    else if (tab === "unresolved") setSidebarSection("locations");
    else if (tab === "crew") setSidebarSection("tasks");
    else if (tab === "analytics") setSidebarSection("analytics");
  };

  const PILL_TABS: { key: CommandTab; label: string; count?: number }[] = [
    { key: "all", label: "Command Board" },
    { key: "datewise", label: "Date-Wise", count: verifiedReportsCount },
    { key: "priority", label: "Priority Zones", count: priorityHighCount || drains.length },
    { key: "unresolved", label: "Unresolved", count: unresolvedCount },
    { key: "crew", label: "Tasks", count: activeCrewTasksCount },
    { key: "analytics", label: "Analytics" },
  ];

  return (
    <div className="flex min-h-screen bg-[#F6FAFF] text-[#0B2545]">
      {/* Left Minimal Rail matching reference */}
      <OfficerSidebar
        activeSection={sidebarSection}
        onSelectSection={handleSidebarSelect}
        counts={{
          locations: unresolvedCount,
          reports: verifiedReportsCount,
          priority: priorityHighCount,
          tasks: activeCrewTasksCount,
        }}
      />

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Minimal Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/officer" className="flex items-center lg:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/pravah-logo.png"
                alt="Pravah AI"
                className="h-8 w-auto object-contain"
              />
            </Link>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-[#F8FBFF] px-3 py-1 text-xs font-semibold text-[#0B2545]">
              <span>KDMC • PS20</span>
              <span className="text-slate-400">•</span>
              <span className="text-[#0284C7]">Officer Command</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Role Pills */}
            <nav className="hidden items-center gap-1 rounded-full border border-slate-200/80 bg-[#F8FBFF] p-0.5 sm:flex">
              <Link
                href="/citizen"
                className="rounded-full px-3 py-1 text-[11px] font-semibold text-slate-600 hover:bg-white hover:text-[#0B2545]"
              >
                Citizen
              </Link>
              <Link
                href="/officer"
                className="rounded-full bg-[#0B2545] px-3 py-1 text-[11px] font-semibold text-white"
              >
                Officer
              </Link>
              <Link
                href="/worker"
                className="rounded-full px-3 py-1 text-[11px] font-semibold text-slate-600 hover:bg-white hover:text-[#0B2545]"
              >
                Worker
              </Link>
            </nav>

            {/* Minimal Live Dot Badge */}
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
              <span
                className={`h-2 w-2 rounded-full ${
                  apiState === "live"
                    ? "bg-emerald-500"
                    : apiState === "offline"
                      ? "bg-rose-500"
                      : "bg-amber-400 animate-pulse"
                }`}
              />
              <span>
                {apiState === "live"
                  ? "Live"
                  : apiState === "offline"
                    ? "Offline"
                    : "Connecting"}
              </span>
            </div>

            <div
              title="KDMC Officer"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EAF3FF] text-xs font-bold text-[#0B2545]"
            >
              O
            </div>
          </div>
        </header>

        {/* Padded Dashboard Canvas */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 p-4 sm:p-6">
          {/* Calm Top Status Hero Card */}
          <WeatherSimBar
            kpis={kpis}
            simRainfall={simRainfall}
            pendingCount={collectives.reduce((sum, c) => sum + c.report_count, 0)}
            onSimChange={setSimRainfall}
            isUpdating={isUpdating}
          />

          {/* Top Reported Locations Strip (click zooms map & opens report details) */}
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
            {/* Left Map Card (Always crisp, unblurred, clickable) */}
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

            {/* Right Municipal Command Card (Blurs & locks while inspecting report/drain) */}
            <section
              aria-hidden={isInspecting}
              className={`rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] transition-all duration-200 sm:p-5 lg:col-span-6 xl:col-span-5 ${
                isInspecting
                  ? "pointer-events-none select-none opacity-35 blur-[4px]"
                  : ""
              }`}
            >
              {/* Card Title + Search Pill */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EAF3FF] text-[#0B2545]">
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                      <path d="M10 2L2 6v2h16V6l-8-4zM4 10v6h2v-6H4zm5 0v6h2v-6H9zm5 0v6h2v-6h-2zM2 18v1h16v-1H2z" />
                    </svg>
                  </span>
                  <h1 className="text-base font-bold text-[#0B2545]">
                    Municipal Command
                  </h1>
                </div>

                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ticket, drain, crew..."
                  className="w-full rounded-full border border-slate-200 bg-[#F8FBFF] px-3.5 py-1.5 text-xs text-[#0B2545] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none sm:w-48"
                />
              </div>

              {/* Clean Rounded Pill Navigation Tabs matching mockup */}
              <div className="mb-4 flex flex-wrap gap-1.5">
                {PILL_TABS.map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => handlePillTabSelect(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-[#0B2545] text-white shadow-xs"
                          : "bg-[#F4F8FC] text-slate-600 hover:bg-[#EAF3FF] hover:text-[#0B2545]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                            active
                              ? "bg-[#0284C7] text-white"
                              : "bg-white text-[#0B2545]"
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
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

              {/* Minimal Color-Separated Panels (Max 10/page pagination inside each) */}
              <div className="space-y-4">
                {activeTab === "all" && (
                  <>
                    {collectives.length === 0 &&
                      priorityHighCount === 0 &&
                      unresolvedCount === 0 && (
                        <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-[#F2FBF9] px-4 py-3 text-xs text-[#0B2545]">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                            ✓
                          </span>
                          <div>
                            <div className="font-bold">All Priority Zones Under Control</div>
                            <div className="text-slate-500">
                              Explore drains, historical reports, or use Monsoon Simulator above.
                            </div>
                          </div>
                        </div>
                      )}

                    <CollectivesBox
                      collectives={collectives}
                      search={search}
                      onInspectCollective={(collective) =>
                        openEntityDrawer({ kind: "collective", collective })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                      onDispatched={triggerRefresh}
                    />

                    <PriorityZonesBox
                      drains={drains}
                      effectiveRainfallMmHr={effectiveRainfall}
                      search={search}
                      onSelectDrain={openDrainDrawer}
                      onAssigned={triggerRefresh}
                    />

                    <DateWiseReportsBox
                      reports={reports}
                      blockedSpamCount={blockedSpamCount}
                      search={search}
                      onInspectReport={(report) =>
                        openEntityDrawer({ kind: "report", report })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />

                    <UnresolvedBox
                      reports={reports}
                      search={search}
                      onInspectReport={(report) =>
                        openEntityDrawer({ kind: "report", report })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />

                    <CrewTasksBox
                      tasks={tasks}
                      search={search}
                      onSelectDrain={openDrainDrawer}
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />
                  </>
                )}

                {activeTab === "datewise" && (
                  <>
                    <CollectivesBox
                      collectives={collectives}
                      search={search}
                      onInspectCollective={(collective) =>
                        openEntityDrawer({ kind: "collective", collective })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                      onDispatched={triggerRefresh}
                    />
                    <DateWiseReportsBox
                      reports={reports}
                      blockedSpamCount={blockedSpamCount}
                      search={search}
                      onInspectReport={(report) =>
                        openEntityDrawer({ kind: "report", report })
                      }
                      onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                    />
                  </>
                )}

                {activeTab === "priority" && (
                  <PriorityZonesBox
                    drains={drains}
                    effectiveRainfallMmHr={effectiveRainfall}
                    search={search}
                    onSelectDrain={openDrainDrawer}
                    onAssigned={triggerRefresh}
                  />
                )}

                {activeTab === "unresolved" && (
                  <UnresolvedBox
                    reports={reports}
                    search={search}
                    onInspectReport={(report) =>
                      openEntityDrawer({ kind: "report", report })
                    }
                    onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                  />
                )}

                {activeTab === "crew" && (
                  <CrewTasksBox
                    tasks={tasks}
                    search={search}
                    onSelectDrain={openDrainDrawer}
                    onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                  />
                )}

                {activeTab === "analytics" && (
                  <div className="space-y-4">
                    <WardAnalyticsTab
                      simRainfall={debouncedSim}
                      refreshSignal={refreshSignal}
                    />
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
                  </div>
                )}
              </div>
            </section>
          </div>
        </main>
      </div>

      {/* Focused Right Inspection Drawers (map remains crisp & interactive) */}
      <DrainDetailDrawer
        drain={selectedDrain}
        simRainfall={debouncedSim}
        onClose={() => setSelectedDrainId(null)}
        onAssigned={() => triggerRefresh()}
      />

      <ReportDetailModal
        entity={inspectedEntity}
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
    </div>
  );
}
