"use client";

import { useMemo, useState } from "react";
import SafePhoto from "@/components/SafePhoto";
import { assignCollective, assignCrew } from "@/lib/api";
import { KDMC_CREWS, recommendCrewForWard } from "@/lib/crews";
import { formatISTDateTime } from "@/lib/format";
import type {
  CollectiveClusterItem,
  DrainRiskItem,
  PriorityTier,
} from "@/lib/types";

interface PriorityQueueTabProps {
  drains: DrainRiskItem[];
  collectives?: CollectiveClusterItem[];
  onSelectDrain: (drainId: string) => void;
  onFocusLocation?: (lat: number, lng: number) => void;
  onAssigned: () => void;
}

export default function PriorityQueueTab({
  drains,
  collectives = [],
  onSelectDrain,
  onFocusLocation,
  onAssigned,
}: PriorityQueueTabProps) {
  const [tierFilter, setTierFilter] = useState<"ALL" | PriorityTier>("ALL");
  const [search, setSearch] = useState("");
  const [crewByDrain, setCrewByDrain] = useState<Record<string, string>>({});
  const [crewByCollective, setCrewByCollective] = useState<Record<string, string>>({});
  const [expandedCollective, setExpandedCollective] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drains.filter((d) => {
      if (tierFilter !== "ALL" && d.priority_tier !== tierFilter) return false;
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        d.ward.toLowerCase().includes(q)
      );
    });
  }, [drains, tierFilter, search]);

  const filteredCollectives = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return collectives;
    return collectives.filter(
      (c) =>
        c.area_label.toLowerCase().includes(q) ||
        c.recommended_ward.toLowerCase().includes(q) ||
        c.reports.some((r) => r.ticket_code.toLowerCase().includes(q))
    );
  }, [collectives, search]);

  const handleAssign = async (drain: DrainRiskItem) => {
    const rec = recommendCrewForWard(drain.ward, drain.priority_tier);
    const crew = crewByDrain[drain.id] || (drain.assigned_crew && KDMC_CREWS.includes(drain.assigned_crew) ? drain.assigned_crew : rec);
    setBusyId(drain.id);
    setToast(null);
    try {
      const res = await assignCrew(drain.id, crew);
      setToast(res.message);
      onAssigned();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to assign crew");
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignCollective = async (col: CollectiveClusterItem) => {
    const crew = crewByCollective[col.collective_id] || col.recommended_crew;
    setBusyId(col.collective_id);
    setToast(null);
    try {
      const res = await assignCollective(
        col.reports.map((r) => r.id),
        crew
      );
      setToast(res.message);
      onAssigned();
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Failed to dispatch collective"
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Search + Tier Filters */}
      <div className="space-y-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search drain, ward, or ticket ID..."
          className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
        />
        <div className="flex flex-wrap gap-1.5">
          {(["ALL", "CRITICAL", "HIGH", "ROUTINE"] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                tierFilter === tier
                  ? "bg-[#0F172A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
          {toast}
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto pr-1">
        {/* Collective Citizen Cluster Review Cards */}
        {tierFilter === "ALL" && filteredCollectives.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-violet-200 bg-violet-50/60 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-violet-900">
                Pending Area Collectives ({filteredCollectives.length})
              </span>
              <span className="text-[10px] font-medium text-violet-700">
                1 click → N worker tasks
              </span>
            </div>

            {filteredCollectives.map((col) => {
              const selectedCrew =
                crewByCollective[col.collective_id] || col.recommended_crew;
              const isExpanded = expandedCollective[col.collective_id] ?? true;

              return (
                <div
                  key={col.collective_id}
                  className="rounded-xl border border-violet-200 bg-white p-3 shadow-xs"
                >
                  <div
                    onClick={() => onFocusLocation?.(col.center_lat, col.center_lng)}
                    className="cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-violet-700 px-2 py-0.5 text-[10px] font-bold text-white">
                            {col.report_count} Report{col.report_count > 1 ? "s" : ""} Grouped
                          </span>
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            Max Sev {col.max_severity}/5
                          </span>
                        </div>
                        <h4 className="mt-1 text-xs font-bold text-[#0F172A]">
                          {col.area_label}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedCollective((prev) => ({
                            ...prev,
                            [col.collective_id]: !isExpanded,
                          }));
                        }}
                        className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        {isExpanded ? "Hide" : "Review"}
                      </button>
                    </div>

                    {/* AI Ward & Action Recommendation */}
                    <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-sky-900">
                          AI Nearest Ward: {col.recommended_ward}
                        </span>
                        {col.nearest_drain_distance_m !== null && (
                          <span className="font-mono text-[10px] text-sky-700">
                            {Math.round(col.nearest_drain_distance_m)}m to {col.nearest_drain_code}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-slate-700">
                        <span className="font-semibold">Recommended Action:</span>{" "}
                        {col.recommended_action}
                      </div>
                    </div>
                  </div>

                  {/* Individual Reports Inside Collective */}
                  {isExpanded && (
                    <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                      {col.reports.map((rep) => (
                        <div
                          key={rep.id}
                          onClick={() => onFocusLocation?.(rep.lat, rep.lng)}
                          className="flex cursor-pointer gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-1.5 hover:border-violet-300"
                        >
                          <SafePhoto
                            src={rep.image_url}
                            alt={rep.ticket_code}
                            className="h-11 w-11 shrink-0 rounded object-cover bg-slate-100"
                            fallbackText="Img"
                          />
                          <div className="min-w-0 flex-1 text-[10px]">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-bold text-[#0F172A]">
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
                  )}

                  {/* Proper Dispatch Crew Dropdown + Collective Dispatch Button */}
                  <div className="mt-2.5 flex flex-col gap-1.5 border-t border-slate-100 pt-2 sm:flex-row sm:items-center">
                    <select
                      value={selectedCrew}
                      onChange={(e) =>
                        setCrewByCollective((prev) => ({
                          ...prev,
                          [col.collective_id]: e.target.value,
                        }))
                      }
                      className="flex-1 rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-medium text-[#0F172A]"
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
                      onClick={() => handleAssignCollective(col)}
                      className="rounded-md bg-violet-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-violet-800 disabled:opacity-50"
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
        )}

        {/* Ranked Drain Cards */}
        {filtered.map((drain, idx) => {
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
              className={`cursor-pointer rounded-xl border border-slate-200 border-l-4 ${borderColor} bg-white p-3 shadow-xs transition hover:border-slate-300 hover:shadow-sm`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-slate-400">
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-600">
                      {drain.code}
                    </span>
                    {drain.in_hotspot && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                        Hotspot
                      </span>
                    )}
                  </div>
                  <h4 className="mt-0.5 text-sm font-bold text-[#0F172A]">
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

              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  R:{drain.risk_score}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  F:{drain.frequency_score}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  C:{drain.citizen_score}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  I:{drain.importance_score}
                </span>
              </div>

              <p className="mt-1.5 truncate text-[11px] text-slate-500">
                {drain.top_factor}
              </p>

              {/* Linked Citizen Photo + Ticket + IST Timestamp */}
              {drain.latest_report_image_url && drain.latest_report_ticket && (
                <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
                  <SafePhoto
                    src={drain.latest_report_image_url}
                    alt={drain.latest_report_ticket}
                    className="h-11 w-11 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                    fallbackText="Photo"
                  />
                  <div className="min-w-0 flex-1 text-[11px]">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-bold text-[#0F172A]">
                        {drain.latest_report_ticket}
                      </span>
                      {drain.active_report_count && drain.active_report_count > 1 ? (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          +{drain.active_report_count - 1} more
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-slate-600">
                      Citizen photo • {formatISTDateTime(drain.latest_report_at)}
                    </div>
                  </div>
                </div>
              )}

              {/* Inline Crew Dispatch */}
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
                  className="flex-1 rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#0F172A]"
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
                  className="rounded-md bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {busyId === drain.id
                    ? "..."
                    : drain.assigned_crew
                      ? "Reassign"
                      : "Assign Crew"}
                </button>
              </div>
              {drain.assigned_crew && (
                <div className="mt-1 text-[10px] font-semibold text-sky-700">
                  Active: {drain.assigned_crew} ({drain.task_status})
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="py-8 text-center text-xs text-slate-400">
            No drains match the current filter.
          </p>
        )}
      </div>
    </div>
  );
}
