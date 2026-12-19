"use client";

import { useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { assignCollective } from "@/lib/api";
import { KDMC_CREWS } from "@/lib/crews";
import { formatISTDateTime } from "@/lib/format";
import { broadcastLiveSync } from "@/lib/liveSync";
import type { CollectiveClusterItem } from "@/lib/types";

interface CollectivesBoxProps {
  collectives: CollectiveClusterItem[];
  search: string;
  onInspectCollective: (collective: CollectiveClusterItem) => void;
  onFocusLocation: (lat: number, lng: number) => void;
  onDispatched: (message?: string) => void;
}

export default function CollectivesBox({
  collectives,
  search,
  onInspectCollective,
  onFocusLocation,
  onDispatched,
}: CollectivesBoxProps) {
  const [crewByCollective, setCrewByCollective] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return collectives;
    return collectives.filter(
      (c) =>
        c.area_label.toLowerCase().includes(q) ||
        c.recommended_ward.toLowerCase().includes(q) ||
        c.reports.some((r) => r.ticket_code.toLowerCase().includes(q))
    );
  }, [collectives, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  const handleDispatch = async (col: CollectiveClusterItem) => {
    const crew = crewByCollective[col.collective_id] || col.recommended_crew;
    setBusyId(col.collective_id);
    setToast(null);
    try {
      const res = await assignCollective(
        col.reports.map((r) => r.id),
        crew
      );
      setToast(res.message);
      broadcastLiveSync("crew_assigned", { label: crew });
      onDispatched(res.message);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to dispatch");
    } finally {
      setBusyId(null);
    }
  };

  if (filtered.length === 0) return null;

  return (
    <section className="rounded-2xl border border-sky-200/80 bg-[#F2F7FF] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
            Pending Area Triage & Collectives ({filtered.length})
          </h3>
          <p className="mt-0.5 text-[11px] text-[#0369A1]">
            Reports ≤300m grouped for 1-click Officer review → splits into individual Worker tasks
          </p>
        </div>
      </div>

      {toast && (
        <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          {toast}
        </div>
      )}

      <div className="mt-3 space-y-2.5">
        {pageItems.map((col) => {
          const isGrouped = col.report_count >= 2;
          const selectedCrew = crewByCollective[col.collective_id] || col.recommended_crew;

          return (
            <div
              key={col.collective_id}
              className="rounded-xl border border-sky-200 bg-white p-3 shadow-xs transition hover:border-[#0284C7]"
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  onClick={() => {
                    onFocusLocation(col.center_lat, col.center_lng);
                    onInspectCollective(col);
                  }}
                  className="cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white ${
                        isGrouped ? "bg-[#0284C7]" : "bg-[#0B2545]"
                      }`}
                    >
                      {isGrouped
                        ? `Area Collective • ${col.report_count} Grouped`
                        : "Single Citizen Report"}
                    </span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                      Max Sev {col.max_severity}/5 • {col.recommended_tier}
                    </span>
                  </div>
                  <h4 className="mt-1 text-sm font-bold text-[#0B2545]">
                    {col.area_label}
                  </h4>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onFocusLocation(col.center_lat, col.center_lng);
                    onInspectCollective(col);
                  }}
                  className="shrink-0 rounded-lg border border-sky-200 bg-[#F0F7FF] px-2.5 py-1 text-[11px] font-bold text-[#0284C7] hover:bg-sky-100"
                >
                  View Details →
                </button>
              </div>

              {/* AI Recommendation Strip */}
              <div className="mt-2 rounded-lg border border-sky-100 bg-[#F4F8FC] p-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-bold text-[#0B2545]">
                    AI Nearest Ward: {col.recommended_ward}
                  </span>
                  {col.nearest_drain_distance_m !== null && (
                    <span className="font-mono text-[10px] text-[#0369A1]">
                      {Math.round(col.nearest_drain_distance_m)}m to {col.nearest_drain_code}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-slate-700">
                  <strong>Action:</strong> {col.recommended_action}
                </div>
              </div>

              {/* Preview thumbnails */}
              <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                {col.reports.map((rep) => (
                  <div
                    key={rep.id}
                    onClick={() => {
                      onFocusLocation(rep.lat, rep.lng);
                      onInspectCollective(col);
                    }}
                    className="flex cursor-pointer gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-1.5 hover:border-[#0284C7]"
                  >
                    <SafePhoto
                      src={rep.image_url}
                      alt={rep.ticket_code}
                      className="h-11 w-11 shrink-0 rounded object-cover bg-slate-100"
                      fallbackText="Img"
                    />
                    <div className="min-w-0 flex-1 text-[10px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-bold text-[#0B2545]">
                          {rep.ticket_code}
                        </span>
                        <span className="text-slate-500">
                          {formatISTDateTime(rep.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-slate-700">
                        Sev {rep.severity}/5 ({rep.estimated_depth}) • {rep.ai_summary}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Crew Selector + Dispatch */}
              <div className="mt-2.5 flex flex-col gap-1.5 border-t border-slate-100 pt-2 sm:flex-row sm:items-center">
                <select
                  value={selectedCrew}
                  onChange={(e) =>
                    setCrewByCollective((prev) => ({
                      ...prev,
                      [col.collective_id]: e.target.value,
                    }))
                  }
                  className="min-w-0 flex-1 rounded-md border border-sky-200 bg-[#F4F8FC] px-2 py-1.5 text-[11px] font-medium text-[#0B2545]"
                >
                  {KDMC_CREWS.map((crew) => (
                    <option key={crew} value={crew}>
                      {crew === col.recommended_crew ? `★ ${crew} (AI Rec)` : crew}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyId === col.collective_id}
                  onClick={() => handleDispatch(col)}
                  className="shrink-0 rounded-md bg-[#0284C7] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#0369A1] disabled:opacity-50"
                >
                  {busyId === col.collective_id
                    ? "Dispatching..."
                    : `Dispatch (${col.report_count} Task${col.report_count > 1 ? "s" : ""})`}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={filtered.length}
        onPageChange={setPage}
        label="pending alerts"
      />
    </section>
  );
}
