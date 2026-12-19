"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import Navbar from "@/components/Navbar";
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
    <div className="flex h-[420px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-xs text-slate-500">
      Loading commuter safety map...
    </div>
  ),
});

type CitizenTab = "report" | "map" | "track";

export default function CitizenPortalPage() {
  const [activeTab, setActiveTab] = useState<CitizenTab>("report");
  const [drains, setDrains] = useState<DrainRiskItem[]>([]);
  const [clusters, setClusters] = useState<HotspotCluster[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [lastTicket, setLastTicket] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([fetchDrainsRisk(null), fetchHotspots(), fetchReports(false)])
      .then(([riskRes, hotspotRes, reportsRes]) => {
        if (!active) return;
        setDrains(riskRes.drains);
        setClusters(hotspotRes.clusters);
        setReports(reportsRes.reports);
      })
      .catch(() => {
        // Non-blocking on initial citizen form load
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
    <div className="min-h-screen bg-[#F4F8FC] text-[#0B2545]">
      <Navbar />

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-5">
        {/* Mobile-First 3-Tab Switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-sky-200 bg-white p-1.5 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("report")}
            className={`min-h-[42px] rounded-xl text-xs font-bold transition ${
              activeTab === "report"
                ? "bg-[#0B2545] text-white shadow-xs"
                : "text-[#0B2545]/75 hover:bg-sky-50"
            }`}
          >
            Report Issue
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("map")}
            className={`min-h-[42px] rounded-xl text-xs font-bold transition ${
              activeTab === "map"
                ? "bg-[#0B2545] text-white shadow-xs"
                : "text-[#0B2545]/75 hover:bg-sky-50"
            }`}
          >
            Flood Map
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("track")}
            className={`min-h-[42px] rounded-xl text-xs font-bold transition ${
              activeTab === "track"
                ? "bg-[#0B2545] text-white shadow-xs"
                : "text-[#0B2545]/75 hover:bg-sky-50"
            }`}
          >
            Track Report
          </button>
        </div>

        {activeTab === "report" && (
          <ReportForm
            drains={drains}
            onSubmitted={handleSubmitted}
            onTrackTicket={handleTrackTicket}
          />
        )}

        {activeTab === "map" && (
          <PublicFloodMap drains={drains} clusters={clusters} reports={reports} />
        )}

        {activeTab === "track" && (
          <TicketTracker key={lastTicket} initialTicket={lastTicket} />
        )}
      </main>
    </div>
  );
}
