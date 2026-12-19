"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import PravahShell, { type ShellNavItem } from "@/components/PravahShell";
import ReportForm from "@/components/ReportForm";
import TicketTracker from "@/components/TicketTracker";
import { fetchDrainsRisk, fetchHotspots, fetchReports } from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import type {
  DrainRiskItem,
  HotspotCluster,
  ReportItem,
  ReportSubmitResponse,
} from "@/lib/types";

const PublicFloodMap = dynamic(() => import("@/components/PublicFloodMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[440px] items-center justify-center rounded-2xl border border-slate-200/80 bg-white text-xs text-slate-400">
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

  const activeAlertCount = useMemo(
    () => reports.filter((r) => r.is_valid && r.status !== "cleared").length,
    [reports]
  );
  const floodWarningCount = useMemo(
    () =>
      drains.filter(
        (d) => d.priority_tier === "CRITICAL" || d.priority_tier === "HIGH"
      ).length,
    [drains]
  );
  const clearedCount = useMemo(
    () => reports.filter((r) => r.is_valid && r.status === "cleared").length,
    [reports]
  );

  const handleSubmitted = (res: ReportSubmitResponse) => {
    setLastTicket(res.ticket_code);
    setRefreshSignal((n) => n + 1);
  };

  const handleTrackTicket = (ticketCode: string) => {
    setLastTicket(ticketCode);
    setActiveTab("track");
  };

  const navItems: ShellNavItem[] = [
    { key: "report", label: "Report Issue", icon: "camera" },
    { key: "map", label: "Flood Map", icon: "map", badge: floodWarningCount },
    { key: "track", label: "Track Report", icon: "search", badge: activeAlertCount },
  ];

  return (
    <PravahShell
      role="citizen"
      portalLabel="Citizen Portal"
      avatarLetter="C"
      navItems={navItems}
      activeNavKey={activeTab}
      onSelectNav={(key) => setActiveTab(key as CitizenTab)}
      refreshSignal={refreshSignal}
    >
      {/* Calm Citizen Hero Summary Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0284C7]">
                <span className="h-2 w-2 rounded-full bg-[#0284C7]" />
                Citizen Flood Intake • Gemini Vision Gatekeeper
              </span>
            </div>
            <h1 className="mt-1.5 text-lg font-bold tracking-tight text-[#0B2545] sm:text-xl">
              Report Waterlogging &amp; Track Municipal Clearance
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Geotagged photos are verified instantly by AI and routed to the nearest KDMC drain crew.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-slate-100 pt-3 xl:w-[400px] xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-[#0284C7]">
                {activeAlertCount}
              </div>
              <div className="text-[11px] text-slate-500">Open Alerts</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-amber-600">
                {floodWarningCount}
              </div>
              <div className="text-[11px] text-slate-500">Watch Zones</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-lg font-bold text-emerald-600">
                {clearedCount}
              </div>
              <div className="text-[11px] text-slate-500">Cleared</div>
            </div>
          </div>
        </div>
      </section>

      {activeTab === "report" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left Primary Upload Card */}
          <div className="lg:col-span-7">
            <ReportForm
              drains={drains}
              onSubmitted={handleSubmitted}
              onTrackTicket={handleTrackTicket}
            />
          </div>

          {/* Right Quick Tracker + Recent Live Submissions Card */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#0B2545]">
                  Live Ticket Status Lookup
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("track")}
                  className="text-xs font-semibold text-[#0284C7] hover:underline"
                >
                  Full View →
                </button>
              </div>
              <TicketTracker key={`side:${lastTicket}`} initialTicket={lastTicket} />
            </div>

            {reports.length > 0 && (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] sm:p-5">
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-[#0B2545]">
                  Recent Verified Community Alerts
                </h3>
                <div className="space-y-2">
                  {reports.slice(0, 4).map((rep) => (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => handleTrackTicket(rep.ticket_code)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#F8FBFF] px-3 py-2 text-left text-xs transition hover:border-[#0284C7]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0B2545]">
                          {rep.ticket_code}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {rep.drain_name || "Unmapped Zone"} • {formatISTDateTime(rep.created_at)}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          rep.status === "cleared"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-[#EAF3FF] text-[#0284C7]"
                        }`}
                      >
                        {rep.status}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "map" && (
        <PublicFloodMap drains={drains} clusters={clusters} reports={reports} />
      )}

      {activeTab === "track" && (
        <div className="mx-auto max-w-2xl">
          <TicketTracker key={lastTicket} initialTicket={lastTicket} />
        </div>
      )}
    </PravahShell>
  );
}
