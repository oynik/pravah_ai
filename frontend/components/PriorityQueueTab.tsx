"use client";

import { useMemo, useState } from "react";
import { assignCrew } from "@/lib/api";
import type { DrainRiskItem, PriorityTier } from "@/lib/types";

interface PriorityQueueTabProps {
  drains: DrainRiskItem[];
  onSelectDrain: (drainId: string) => void;
  onAssigned: () => void;
}

const CREWS = [
  "Jetting Unit Alpha",
  "Desilting Crew Bravo",
  "Rapid Response Charlie",
  "Kalyan East Squad",
];

export default function PriorityQueueTab({
  drains,
  onSelectDrain,
  onAssigned,
}: PriorityQueueTabProps) {
  const [tierFilter, setTierFilter] = useState<"ALL" | PriorityTier>("ALL");
  const [search, setSearch] = useState("");
  const [crewByDrain, setCrewByDrain] = useState<Record<string, string>>({});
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

  const handleAssign = async (drain: DrainRiskItem) => {
    const crew = crewByDrain[drain.id] || drain.assigned_crew || CREWS[0];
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

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Search + Tier Filters */}
      <div className="space-y-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search drain code, name, or ward..."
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

      {/* Ranked Drain Cards */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
        {filtered.map((drain, idx) => {
          const borderColor =
            drain.priority_tier === "CRITICAL"
              ? "border-l-[#DC2626]"
              : drain.priority_tier === "HIGH"
                ? "border-l-[#D97706]"
                : "border-l-[#059669]";

          const selectedCrew =
            crewByDrain[drain.id] || drain.assigned_crew || CREWS[0];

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
                  {CREWS.map((c) => (
                    <option key={c} value={c}>
                      {c}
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
