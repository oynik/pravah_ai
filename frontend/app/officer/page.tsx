"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import CitizenFeedTab from "@/components/CitizenFeedTab";
import DrainDetailDrawer from "@/components/DrainDetailDrawer";
import Navbar from "@/components/Navbar";
import PriorityQueueTab from "@/components/PriorityQueueTab";
import WardAnalyticsTab from "@/components/WardAnalyticsTab";
import WeatherSimBar from "@/components/WeatherSimBar";
import {
  fetchCollectives,
  fetchDrainsRisk,
  fetchHotspots,
  fetchReports,
} from "@/lib/api";
import type {
  CollectiveClusterItem,
  DrainRiskItem,
  DrainRiskKPIs,
  HotspotCluster,
  ReportItem,
} from "@/lib/types";

const OfficerGISMap = dynamic(() => import("@/components/OfficerGISMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[460px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-xs font-medium text-slate-500">
      Loading KDMC GIS Map...
    </div>
  ),
});

type SidebarTab = "queue" | "feed" | "analytics";

export default function OfficerCommandPage() {
  const [simRainfall, setSimRainfall] = useState<number | null>(null);
  const [debouncedSim, setDebouncedSim] = useState<number | null>(null);

  const [kpis, setKpis] = useState<DrainRiskKPIs | null>(null);
  const [drains, setDrains] = useState<DrainRiskItem[]>([]);
  const [clusters, setClusters] = useState<HotspotCluster[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [collectives, setCollectives] = useState<CollectiveClusterItem[]>([]);
  const [selectedDrainId, setSelectedDrainId] = useState<string | null>(null);
  const [focusLocation, setFocusLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<SidebarTab>("queue");

  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const requestKey = `${debouncedSim ?? "live"}:${refreshSignal}`;
  const isUpdating = loadedKey !== requestKey;

  // Smoothly debounce rapid slider drags
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSim(simRainfall);
    }, 150);
    return () => clearTimeout(timer);
  }, [simRainfall]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchDrainsRisk(debouncedSim),
      fetchHotspots(),
      fetchReports(false),
      fetchCollectives(),
    ])
      .then(([riskRes, hotspotRes, reportsRes, collectivesRes]) => {
        if (!active) return;
        setKpis(riskRes.kpis);
        setDrains(riskRes.drains);
        setClusters(hotspotRes.clusters);
        setReports(reportsRes.reports);
        setCollectives(collectivesRes.collectives);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Failed to connect to Pravah AI backend"
        );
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

  const triggerRefresh = () => setRefreshSignal((n) => n + 1);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Navbar />
      <WeatherSimBar
        kpis={kpis}
        simRainfall={simRainfall}
        onSimChange={setSimRainfall}
        isUpdating={isUpdating}
      />

      {errorMsg && (
        <div className="mx-auto mt-3 w-full max-w-[1600px] px-4 sm:px-6">
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <span>API Connection Notice: {errorMsg}</span>
            <button
              type="button"
              onClick={triggerRefresh}
              className="rounded-md bg-rose-700 px-3 py-1 font-semibold text-white hover:bg-rose-800"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Desktop 65% / 35% Split */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-12">
        <div className="lg:col-span-8 lg:h-[calc(100vh-220px)] lg:min-h-[540px]">
          <OfficerGISMap
            drains={drains}
            clusters={clusters}
            reports={reports}
            selectedDrainId={selectedDrainId}
            focusLocation={focusLocation}
            onSelectDrain={(id) => setSelectedDrainId(id)}
          />
        </div>

        <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-4 lg:h-[calc(100vh-220px)] lg:min-h-[540px]">
          {/* Sidebar Tabs */}
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                activeTab === "queue"
                  ? "bg-[#0F172A] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white hover:text-[#0F172A]"
              }`}
            >
              Priority Queue
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("feed")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                activeTab === "feed"
                  ? "bg-[#0F172A] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white hover:text-[#0F172A]"
              }`}
            >
              Citizen Feed
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("analytics")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                activeTab === "analytics"
                  ? "bg-[#0F172A] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white hover:text-[#0F172A]"
              }`}
            >
              Ward Analytics
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {activeTab === "queue" && (
              <PriorityQueueTab
                drains={drains}
                collectives={collectives}
                onSelectDrain={(id) => setSelectedDrainId(id)}
                onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                onAssigned={triggerRefresh}
              />
            )}
            {activeTab === "feed" && (
              <CitizenFeedTab
                onSelectDrain={(id) => setSelectedDrainId(id)}
                onFocusLocation={(lat, lng) => setFocusLocation({ lat, lng })}
                refreshSignal={refreshSignal}
              />
            )}
            {activeTab === "analytics" && (
              <WardAnalyticsTab
                simRainfall={debouncedSim}
                refreshSignal={refreshSignal}
              />
            )}
          </div>
        </aside>
      </main>

      <DrainDetailDrawer
        drain={selectedDrain}
        simRainfall={debouncedSim}
        onClose={() => setSelectedDrainId(null)}
        onAssigned={triggerRefresh}
      />
    </div>
  );
}
