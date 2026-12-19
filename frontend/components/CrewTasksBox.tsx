"use client";

import { useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { KDMC_CREWS } from "@/lib/crews";
import { formatISTDateTime } from "@/lib/format";
import type { MaintenanceTaskDetailItem } from "@/lib/types";

export type CrewTaskStatusFilter = "ALL" | "ACTIVE" | "RESOLVED";

interface CrewTasksBoxProps {
  tasks: MaintenanceTaskDetailItem[];
  search: string;
  controlledStatusFilter?: CrewTaskStatusFilter;
  hideInternalFilters?: boolean;
  onSelectDrain: (drainId: string) => void;
  onFocusLocation: (lat: number, lng: number) => void;
}

export default function CrewTasksBox({
  tasks,
  search,
  controlledStatusFilter,
  hideInternalFilters = false,
  onSelectDrain,
  onFocusLocation,
}: CrewTasksBoxProps) {
  const [statusFilter, setStatusFilter] = useState<CrewTaskStatusFilter>("ALL");
  const activeStatusFilter = controlledStatusFilter ?? statusFilter;
  const [crewFilter, setCrewFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);

  const crewOptions = useMemo(() => {
    const set = new Set<string>(KDMC_CREWS);
    for (const t of tasks) {
      if (t.assigned_crew) set.add(t.assigned_crew);
    }
    return Array.from(set);
  }, [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (activeStatusFilter === "ACTIVE" && t.status === "resolved") return false;
      if (activeStatusFilter === "RESOLVED" && t.status !== "resolved") return false;
      if (crewFilter !== "ALL" && t.assigned_crew !== crewFilter) return false;
      if (!q) return true;
      return (
        t.assigned_crew.toLowerCase().includes(q) ||
        t.drain_code.toLowerCase().includes(q) ||
        t.drain_name.toLowerCase().includes(q) ||
        (t.ticket_code?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [tasks, activeStatusFilter, crewFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  return (
    <section className="rounded-2xl border border-teal-200/80 bg-[#F2FBF9] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-teal-950">
            Crew Assigned Tasks & Field Audit ({filtered.length})
          </h3>
          <p className="mt-0.5 text-[11px] text-teal-800/80">
            Every work order dispatched to KDMC crews (active field tasks & verified completions)
          </p>
        </div>

        {!hideInternalFilters && (
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["ALL", "All"],
                ["ACTIVE", "Active"],
                ["RESOLVED", "Completed"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStatusFilter(key);
                  setPage(1);
                }}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition ${
                  activeStatusFilter === key
                    ? "bg-[#0B2545] text-white"
                    : "border border-teal-200 bg-white text-teal-950 hover:bg-teal-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Crew Dropdown Filter */}
      <div className="mt-2">
        <select
          value={crewFilter}
          onChange={(e) => {
            setCrewFilter(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B2545]"
        >
          <option value="ALL">Filter by Crew: All KDMC Units ({tasks.length} tasks)</option>
          {crewOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 space-y-2.5">
        {pageItems.map((t) => {
          const lat = t.report_lat ?? t.drain_lat;
          const lng = t.report_lng ?? t.drain_lng;
          return (
            <div
              key={t.id}
              onClick={() => {
                onFocusLocation(lat, lng);
                onSelectDrain(t.drain_id);
              }}
              className="cursor-pointer rounded-xl border border-teal-200 bg-white p-3 shadow-xs transition hover:border-[#0284C7]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-md bg-[#0B2545] px-2 py-0.5 text-[10px] font-bold text-white">
                  {t.assigned_crew}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    t.status === "resolved"
                      ? "bg-emerald-100 text-emerald-800"
                      : t.status === "in_progress"
                        ? "bg-sky-100 text-[#0369A1]"
                        : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {t.status.replace("_", " ")}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="font-bold text-[#0B2545]">
                  {t.drain_name} ({t.drain_code})
                </span>
                {t.ticket_code && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0369A1]">
                    {t.ticket_code}
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-500">
                <span>Dispatched: {formatISTDateTime(t.created_at)}</span>
                {t.resolved_at && (
                  <span className="font-semibold text-emerald-700">
                    Cleared: {formatISTDateTime(t.resolved_at)}
                  </span>
                )}
              </div>

              {(t.before_image_url || t.after_image_url) && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {t.before_image_url && (
                    <div>
                      <div className="mb-0.5 text-[9px] font-bold uppercase text-slate-400">
                        Before Photo
                      </div>
                      <SafePhoto
                        src={t.before_image_url}
                        alt="Before"
                        className="h-16 w-full rounded border border-slate-200 object-cover"
                      />
                    </div>
                  )}
                  {t.after_image_url && (
                    <div>
                      <div className="mb-0.5 text-[9px] font-bold uppercase text-emerald-700">
                        After Proof
                      </div>
                      <SafePhoto
                        src={t.after_image_url}
                        alt="After"
                        className="h-16 w-full rounded border border-emerald-200 object-cover"
                      />
                    </div>
                  )}
                </div>
              )}

              {t.worker_notes && (
                <p className="mt-1.5 text-[11px] text-slate-600">
                  <strong>Notes:</strong> {t.worker_notes}
                </p>
              )}
            </div>
          );
        })}

        {pageItems.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            No crew tasks found for this filter.
          </p>
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={filtered.length}
        onPageChange={setPage}
        label="crew tasks"
      />
    </section>
  );
}
