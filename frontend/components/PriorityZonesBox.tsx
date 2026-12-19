"use client";

import { useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { assignCrew } from "@/lib/api";
import { KDMC_CREWS, recommendCrewForWard } from "@/lib/crews";
import { formatISTDateTime } from "@/lib/format";
import { broadcastLiveSync } from "@/lib/liveSync";
import type { DrainRiskItem, PriorityTier } from "@/lib/types";

export type PrioritySubFilter = "ALL" | PriorityTier | "HOTSPOTS";

interface PriorityZonesBoxProps {
  drains: DrainRiskItem[];
  effectiveRainfallMmHr: number;
  search: string;
  controlledFilter?: PrioritySubFilter;
  hideInternalFilters?: boolean;
  onSelectDrain: (drainId: string) => void;
  onAssigned: (message?: string) => void;
}

export default function PriorityZonesBox({
  drains,
  effectiveRainfallMmHr,
  search,
  controlledFilter,
  hideInternalFilters = false,
  onSelectDrain,
  onAssigned,
}: PriorityZonesBoxProps) {
  const [tierFilter, setTierFilter] = useState<PrioritySubFilter>("ALL");
  const activeTierFilter = controlledFilter ?? tierFilter;
  const [page, setPage] = useState(1);
  const [crewByDrain, setCrewByDrain] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const rainSurge = effectiveRainfallMmHr >= 20;
  const escalatedCount = useMemo(
    () => drains.filter((d) => d.priority_tier === "CRITICAL" || d.priority_tier === "HIGH").length,
    [drains]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drains.filter((d) => {
      if (activeTierFilter === "HOTSPOTS") {
        if (!d.in_hotspot) return false;
      } else if (activeTierFilter !== "ALL" && d.priority_tier !== activeTierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        d.ward.toLowerCase().includes(q) ||
        (d.latest_report_ticket?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [drains, activeTierFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  const handleAssign = async (drain: DrainRiskItem) => {
    const rec = recommendCrewForWard(drain.ward, drain.priority_tier);
    const crew =
      crewByDrain[drain.id] ||
      (drain.assigned_crew && KDMC_CREWS.includes(drain.assigned_crew)
        ? drain.assigned_crew
        : rec);
    setBusyId(drain.id);
    setToast(null);
    try {
      const res = await assignCrew(drain.id, crew);
      setToast(res.message);
      broadcastLiveSync("crew_assigned", { label: crew });
      onAssigned(res.message);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to assign crew");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className={`rounded-2xl border p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)] transition-all ${
        rainSurge
          ? "border-amber-400 bg-gradient-to-b from-amber-50/90 via-[#FFFDF4] to-rose-50/40 ring-2 ring-amber-200/80"
          : "border-amber-200/80 bg-[#FFFDF4]"
      }`}
    >
      {/* Box Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-amber-950">
              Priority Zones • Random Forest + MPI
            </h3>
            {rainSurge && (
              <span className="rounded-full bg-[#DC2626] px-2.5 py-0.5 text-[10px] font-bold uppercase text-white shadow-xs">
                Rainfall {Math.round(effectiveRainfallMmHr)} mm/hr • {escalatedCount} Zones Highlighted
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-amber-900/80">
            Ranked municipal priority (0.35×Risk + 0.25×Freq + 0.25×Citizen + 0.15×Importance)
          </p>
        </div>

        {!hideInternalFilters && (
          <div className="flex flex-wrap gap-1">
            {(["ALL", "CRITICAL", "HIGH", "ROUTINE"] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setTierFilter(tier);
                  setPage(1);
                }}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition ${
                  activeTierFilter === tier
                    ? "bg-[#0B2545] text-white"
                    : "border border-amber-200 bg-white text-[#0B2545] hover:bg-amber-100/70"
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        )}
      </div>

      {toast && (
        <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          {toast}
        </div>
      )}

      {/* Drains List (Max 10 per page) */}
      <div className="mt-3 space-y-2.5">
        {pageItems.map((drain, i) => {
          const rankNum = (safePage - 1) * DEFAULT_PAGE_SIZE + i + 1;
          const isEscalated = drain.priority_tier === "CRITICAL" || drain.priority_tier === "HIGH";
          const borderColor =
            drain.priority_tier === "CRITICAL"
              ? "border-l-[#DC2626]"
              : drain.priority_tier === "HIGH"
                ? "border-l-[#D97706]"
                : "border-l-[#059669]";

          const recCrew = recommendCrewForWard(drain.ward, drain.priority_tier);
          const selectedCrew =
            crewByDrain[drain.id] ||
            (drain.assigned_crew && KDMC_CREWS.includes(drain.assigned_crew)
              ? drain.assigned_crew
              : recCrew);

          return (
            <div
              key={drain.id}
              onClick={() => onSelectDrain(drain.id)}
              className={`cursor-pointer rounded-xl border border-l-4 ${borderColor} p-3 shadow-xs transition hover:shadow-sm ${
                rainSurge && isEscalated
                  ? "border-amber-400 bg-white ring-1 ring-red-200"
                  : "border-amber-200/80 bg-white hover:border-[#0284C7]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-slate-400">
                      #{rankNum}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#0B2545]">
                      {drain.code}
                    </span>
                    {drain.in_hotspot && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                        DBSCAN Hotspot
                      </span>
                    )}
                    {rainSurge && isEscalated && (
                      <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Surge Zone
                      </span>
                    )}
                  </div>
                  <h4 className="mt-0.5 text-sm font-bold text-[#0B2545]">
                    {drain.name}
                  </h4>
                  <p className="text-[11px] text-slate-500">{drain.ward}</p>
                </div>

                <div className="text-right">
                  <div
                    className="font-mono text-lg font-extrabold leading-none"
                    style={{ color: drain.map_color }}
                  >
                    {drain.mpi_score}
                  </div>
                  <div className="mt-0.5 text-[10px] font-bold uppercase text-slate-500">
                    MPI • {drain.priority_tier}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#0B2545]">
                <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 font-mono">
                  R:{drain.risk_score}
                </span>
                <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 font-mono">
                  F:{drain.frequency_score}
                </span>
                <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 font-mono">
                  C:{drain.citizen_score}
                </span>
                <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 font-mono">
                  I:{drain.importance_score}
                </span>
                <span className="truncate text-slate-500">• {drain.top_factor}</span>
              </div>

              {drain.latest_report_image_url && drain.latest_report_ticket && (
                <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-sky-200 bg-[#F0F7FF] p-2">
                  <SafePhoto
                    src={drain.latest_report_image_url}
                    alt={drain.latest_report_ticket}
                    className="h-10 w-10 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                    fallbackText="Img"
                  />
                  <div className="min-w-0 flex-1 text-[11px]">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-bold text-[#0B2545]">
                        {drain.latest_report_ticket}
                      </span>
                      {drain.active_report_count && drain.active_report_count > 1 ? (
                        <span className="rounded bg-[#0284C7] px-1.5 py-0.5 text-[10px] font-bold text-white">
                          +{drain.active_report_count - 1} more
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-slate-600">
                      Reported {formatISTDateTime(drain.latest_report_at)}
                    </div>
                  </div>
                </div>
              )}

              <div
                className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2"
                onClick={(e) => e.stopPropagation()}
              >
                <select
                  value={selectedCrew}
                  onChange={(e) =>
                    setCrewByDrain((prev) => ({
                      ...prev,
                      [drain.id]: e.target.value,
                    }))
                  }
                  className="min-w-0 flex-1 rounded-md border border-sky-200 bg-[#F4F8FC] px-2 py-1 text-[11px] font-medium text-[#0B2545]"
                >
                  {KDMC_CREWS.map((c) => (
                    <option key={c} value={c}>
                      {c === recCrew ? `★ ${c}` : c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyId === drain.id}
                  onClick={() => handleAssign(drain)}
                  className="shrink-0 rounded-md bg-[#0B2545] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0284C7] disabled:opacity-50"
                >
                  {busyId === drain.id
                    ? "..."
                    : drain.assigned_crew
                      ? "Reassign"
                      : "Assign Crew"}
                </button>
              </div>
              {drain.assigned_crew && (
                <div className="mt-1 text-[10px] font-semibold text-teal-700">
                  ✓ Active Crew: {drain.assigned_crew} ({drain.task_status})
                </div>
              )}
            </div>
          );
        })}

        {pageItems.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            No priority zones match the current filter.
          </p>
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={filtered.length}
        onPageChange={setPage}
        label="priority drains"
      />
    </section>
  );
}
