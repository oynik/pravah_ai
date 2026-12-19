"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import CitizenFeedTab from "@/components/CitizenFeedTab";
import CollectivesBox from "@/components/CollectivesBox";
import CrewTasksBox from "@/components/CrewTasksBox";
import DateWiseReportsBox from "@/components/DateWiseReportsBox";
import DrainDetailDrawer from "@/components/DrainDetailDrawer";
import LocationStrip from "@/components/LocationStrip";
import Navbar from "@/components/Navbar";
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
    <div className="flex h-full min-h-[460px] items-center justify-center rounded-2xl border border-sky-200 bg-white text-xs font-medium text-slate-500">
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

const BRANCH_TABS: { key: CommandTab; label: string; badgeBg: string }[] = [
  { key: "all", label: "Command Board", badgeBg: "bg-[#0B2545] text-white" },
  { key: "datewise", label: "Date-Wise", badgeBg: "bg-[#0284C7] text-white" },
  { key: "priority", label: "Priority Zones", badgeBg: "bg-amber-600 text-white" },
  { key: "unresolved", label: "Unresolved", badgeBg: "bg-rose-600 text-white" },
  { key: "crew", label: "Crew Tasks", badgeBg: "bg-teal-600 text-white" },
  { key: "analytics", label: "Analytics", badgeBg: "bg-indigo-600 text-white" },
];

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

        // Only surface an error banner if core endpoints failed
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

  const getTabCount = (tabKey: CommandTab): number | null => {
    switch (tabKey) {
      case "datewise":
        return verifiedReportsCount;
      case "priority":
        return priorityHighCount || drains.length;
      case "unresolved":
        return unresolvedCount;
      case "crew":
        return activeCrewTasksCount;
      default:
        return null;
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F8FC] text-[#0B2545]">
      <Navbar />
      <WeatherSimBar
        kpis={kpis}
        simRainfall={simRainfall}
        onSimChange={setSimRainfall}
        isUpdating={isUpdating}
      />

      {/* Top Citizen Reported Locations + Crew Assignment Strip */}
      <LocationStrip
        reports={reports}
        drains={drains}
        tasks={tasks}
        selectedSpotKey={selectedSpotKey}
        onSelectLocation={handleSelectTopLocation}
      />

      {errorMsg && (
        <div className="mx-auto mt-3 w-full max-w-[1600px] px-4 sm:px-6">
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <span>API Connection Notice: {errorMsg}</span>
            <button
              type="button"
              onClick={() => triggerRefresh()}
              className="rounded-md bg-rose-700 px-3 py-1 font-semibold text-white hover:bg-rose-800"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Main Split Command Workspace: Sticky GIS Map + Branched Color-Coded Panels */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 items-start gap-5 p-4 sm:p-6 lg:grid-cols-12">
        {/* Left: Sticky KDMC GIS Map */}
        <div className="lg:sticky lg:top-[76px] lg:col-span-6 lg:h-[calc(100vh-110px)] lg:min-h-[540px] xl:col-span-7">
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

        {/* Right: Structured Branching Hierarchy Hub (blurred & inactive while inspecting) */}
        <aside
          aria-hidden={isInspecting}
          className={`flex flex-col gap-3 rounded-2xl border border-sky-200 bg-white p-4 shadow-sm transition-all duration-200 lg:col-span-6 xl:col-span-5 ${
            isInspecting
              ? "pointer-events-none select-none opacity-35 blur-[4px]"
              : ""
          }`}
        >
          {/* Architecture Header & Global Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-100 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#0284C7]" />
                <h1 className="text-sm font-extrabold uppercase tracking-wide text-[#0B2545]">
                  Municipal Command Hierarchy
                </h1>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                1. Intake (Date-Wise & Collectives) → 2. Monsoon Priority → 3. Unresolved → 4. Crew Audit
              </p>
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticket, drain, ward, crew..."
              className="w-full rounded-lg border border-sky-200 bg-[#F4F8FC] px-3 py-1.5 text-xs text-[#0B2545] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none sm:w-56"
            />
          </div>

          {/* Interactive Branching Tabs */}
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-sky-200 bg-[#F0F7FF] p-1.5">
            {BRANCH_TABS.map((tab) => {
              const active = activeTab === tab.key;
              const cnt = getTabCount(tab.key);
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                    active
                      ? "bg-[#0B2545] text-white shadow-xs"
                      : "bg-white/80 text-[#0B2545] hover:bg-white hover:text-[#0284C7]"
                  }`}
                >
                  <span>{tab.label}</span>
                  {cnt !== null && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                        active ? "bg-[#0284C7] text-white" : tab.badgeBg
                      }`}
                    >
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {actionToast && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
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

          {/* Color-Coded Workflow Boxes (Max 10 per page in each box) */}
          <div className="space-y-4">
            {activeTab === "all" && (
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
                <div className="rounded-2xl border border-sky-200 bg-[#F4F8FC] p-3.5">
                  <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
                    Vision Gatekeeper Feed & Spam Audit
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
        </aside>
      </main>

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
