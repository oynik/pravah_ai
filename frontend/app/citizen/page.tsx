"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import MobilePortalHeader from "@/components/MobilePortalHeader";
import ReportForm from "@/components/ReportForm";
import TicketTracker from "@/components/TicketTracker";
import { fetchDrainsRisk, fetchHotspots, fetchReports } from "@/lib/api";
import type {
  DrainRiskItem,
  HotspotCluster,
  ReportItem,
  ReportSubmitResponse,
} from "@/lib/types";

const PublicFloodMap = dynamic(() => import("@/components/PublicFloodMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-xs text-slate-400">
      Loading area flood map...
    </div>
  ),
});

type CitizenTab = "report" | "track" | "map";

export default function CitizenPortalPage() {
  const [activeTab, setActiveTab] = useState<CitizenTab>("report");
  const [drains, setDrains] = useState<DrainRiskItem[]>([]);
  const [clusters, setClusters] = useState<HotspotCluster[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [lastTicket, setLastTicket] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      fetchDrainsRisk(null),
      fetchHotspots(),
      fetchReports(false),
    ]).then(([riskRes, hotspotRes, reportsRes]) => {
      if (!active) return;
      if (riskRes.status === "fulfilled") setDrains(riskRes.value.drains);
      if (hotspotRes.status === "fulfilled") setClusters(hotspotRes.value.clusters);
      if (reportsRes.status === "fulfilled") setReports(reportsRes.value.reports);
    });
    return () => {
      active = false;
    };
  }, [refreshSignal]);

  const handleSubmitted = (res: ReportSubmitResponse) => {
    setLastTicket(res.ticket_code);
    setRefreshSignal((n) => n + 1);
  };

  const handleTrackTicket = (ticketCode: string) => {
    setLastTicket(ticketCode);
    setActiveTab("track");
  };

  return (
    <div className="min-h-screen bg-[#F6FAFF] text-[#0B2545]">
      <MobilePortalHeader role="citizen" subtitle="Citizen App" />

      {/* Mobile-First Centered Frame (even on Desktop) */}
      <main className="mx-auto w-full max-w-lg space-y-4 px-4 py-5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
          <h1 className="text-base font-bold text-[#0B2545]">
            Report Flooded Street or Drain
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            1. Get Location → 2. Upload Photo → 3. Track Cleanup Status
          </p>

          {/* Clean Pill Tabs */}
          <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-full bg-[#F4F8FC] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("report")}
              className={`min-h-[40px] rounded-full text-xs font-bold transition ${
                activeTab === "report"
                  ? "bg-[#0B2545] text-white shadow-2xs"
                  : "text-slate-600 hover:text-[#0B2545]"
              }`}
            >
              Report Flood
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("track")}
              className={`min-h-[40px] rounded-full text-xs font-bold transition ${
                activeTab === "track"
                  ? "bg-[#0B2545] text-white shadow-2xs"
                  : "text-slate-600 hover:text-[#0B2545]"
              }`}
            >
              Track Status
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("map")}
              className={`min-h-[40px] rounded-full text-xs font-bold transition ${
                activeTab === "map"
                  ? "bg-[#0B2545] text-white shadow-2xs"
                  : "text-slate-600 hover:text-[#0B2545]"
              }`}
            >
              Area Map
            </button>
          </div>
        </div>

        {activeTab === "report" && (
          <ReportForm
            drains={drains}
            onSubmitted={handleSubmitted}
            onTrackTicket={handleTrackTicket}
          />
        )}

        {activeTab === "track" && (
          <TicketTracker key={lastTicket} initialTicket={lastTicket} />
        )}

        {activeTab === "map" && (
          <PublicFloodMap drains={drains} clusters={clusters} reports={reports} />
        )}
      </main>
    </div>
  );
}
