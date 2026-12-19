"use client";

import { useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { formatISTDate, formatISTDateTime, getISTDateKey } from "@/lib/format";
import type { DrainRiskItem, ReportItem } from "@/lib/types";

export type DateWiseStatusFilter = "ALL" | "VERIFIED" | "ASSIGNED" | "CLEARED";

interface DateWiseReportsBoxProps {
  reports: ReportItem[];
  drains?: DrainRiskItem[];
  blockedSpamCount: number;
  search: string;
  controlledStatusFilter?: DateWiseStatusFilter;
  controlledSortOrder?: "newest" | "oldest";
  hideInternalFilters?: boolean;
  onInspectReport: (report: ReportItem) => void;
  onFocusLocation: (lat: number, lng: number) => void;
}

export default function DateWiseReportsBox({
  reports,
  drains = [],
  blockedSpamCount,
  search,
  controlledStatusFilter,
  controlledSortOrder,
  hideInternalFilters = false,
  onInspectReport,
  onFocusLocation,
}: DateWiseReportsBoxProps) {
  const drainById = useMemo(
    () => new Map(drains.map((d) => [d.id, d])),
    [drains]
  );
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [statusFilter, setStatusFilter] = useState<DateWiseStatusFilter>("ALL");
  const activeSortOrder = controlledSortOrder ?? sortOrder;
  const activeStatusFilter = controlledStatusFilter ?? statusFilter;
  const [page, setPage] = useState(1);

  const sortedFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = reports.filter((r) => {
      if (!r.is_valid) return false;
      if (activeStatusFilter === "VERIFIED" && r.status !== "verified") return false;
      if (
        activeStatusFilter === "ASSIGNED" &&
        r.status !== "assigned" &&
        r.status !== "in_progress"
      ) {
        return false;
      }
      if (activeStatusFilter === "CLEARED" && r.status !== "cleared") return false;
      if (!q) return true;
      return (
        r.ticket_code.toLowerCase().includes(q) ||
        (r.drain_code?.toLowerCase().includes(q) ?? false) ||
        (r.drain_name?.toLowerCase().includes(q) ?? false) ||
        r.ai_summary.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return activeSortOrder === "newest" ? tb - ta : ta - tb;
    });
    return list;
  }, [reports, activeSortOrder, activeStatusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = sortedFiltered.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  // Group paginated slice cleanly under IST date headings while preserving chronological order
  const groupedByDate = useMemo(() => {
    const groups: { dateKey: string; dateLabel: string; items: ReportItem[] }[] = [];
    for (const rep of pageItems) {
      const key = getISTDateKey(rep.created_at) || "Unknown";
      const last = groups[groups.length - 1];
      if (last && last.dateKey === key) {
        last.items.push(rep);
      } else {
        groups.push({
          dateKey: key,
          dateLabel: formatISTDate(rep.created_at),
          items: [rep],
        });
      }
    }
    return groups;
  }, [pageItems]);

  return (
    <section className="rounded-2xl border border-sky-200/80 bg-[#F4F9FF] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#0B2545]">
              Date-Wise Citizen Reports
            </h3>
            <span className="rounded-full bg-[#0284C7] px-2 py-0.5 text-[10px] font-bold text-white">
              {sortedFiltered.length} Verified
            </span>
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
              Spam Blocked: {blockedSpamCount}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#0369A1]">
            Chronologically sorted in IST • Click any card for full photo, GPS & dispatch controls
          </p>
        </div>

        {!hideInternalFilters && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSortOrder((s) => (s === "newest" ? "oldest" : "newest"));
                setPage(1);
              }}
              className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-[10px] font-bold text-[#0B2545] hover:bg-sky-100"
            >
              Sort: {activeSortOrder === "newest" ? "Newest First ↓" : "Oldest First ↑"}
            </button>
          </div>
        )}
      </div>

      {/* Status Filter Row */}
      {!hideInternalFilters && (
        <div className="mt-2 flex flex-wrap gap-1">
          {(
            [
              ["ALL", "All"],
              ["VERIFIED", "Pending Dispatch"],
              ["ASSIGNED", "Crew Assigned"],
              ["CLEARED", "Cleared"],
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
                  : "border border-sky-200 bg-white text-[#0B2545] hover:bg-sky-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Date-Grouped Report Cards */}
      <div className="mt-3 space-y-3">
        {groupedByDate.map((grp) => {
          const groupMpis = grp.items
            .map((rep) => (rep.drain_id ? drainById.get(rep.drain_id)?.mpi_score : undefined))
            .filter((score): score is number => typeof score === "number");
          const maxGroupMpi = groupMpis.length > 0 ? Math.max(...groupMpis) : null;

          return (
            <div key={grp.dateKey} className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-[#0B2545] px-2 py-0.5 text-[10px] font-bold text-white">
                  {grp.dateLabel}
                </span>
                {maxGroupMpi !== null && (
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#0B2545] ring-1 ring-sky-200">
                    Max MPI {maxGroupMpi.toFixed(1)}
                  </span>
                )}
                <span className="h-px flex-1 bg-sky-200" />
              </div>

              {grp.items.map((rep) => {
                const linkedDrain = rep.drain_id ? drainById.get(rep.drain_id) : undefined;
                return (
                  <div
                    key={rep.id}
                    onClick={() => {
                      onFocusLocation(rep.lat, rep.lng);
                      onInspectReport(rep);
                    }}
                    className="flex cursor-pointer gap-3 rounded-xl border border-sky-200 bg-white p-2.5 shadow-xs transition hover:border-[#0284C7] hover:shadow-sm"
                  >
                    <SafePhoto
                      src={rep.image_url}
                      alt={rep.ticket_code}
                      className="h-16 w-16 shrink-0 rounded-lg border border-sky-100 object-cover bg-slate-100"
                      fallbackText="Photo"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-mono font-bold text-[#0B2545]">
                          {rep.ticket_code}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              rep.status === "cleared"
                                ? "bg-emerald-100 text-emerald-800"
                                : rep.status === "assigned" || rep.status === "in_progress"
                                  ? "bg-teal-100 text-teal-800"
                                  : "bg-sky-100 text-[#0369A1]"
                            }`}
                          >
                            {rep.status}
                          </span>
                          <span className="text-[10px] font-medium text-slate-500">
                            {formatISTDateTime(rep.created_at)}
                          </span>
                        </div>
                      </div>

                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-700">
                        {rep.ai_summary}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                            Sev {rep.severity}/5 ({rep.estimated_depth})
                          </span>
                          {linkedDrain ? (
                            <span
                              className="rounded px-1.5 py-0.5 font-mono font-bold text-white"
                              style={{ backgroundColor: linkedDrain.map_color }}
                              title={`Live MPI for ${linkedDrain.code}: ${linkedDrain.mpi_score} (${linkedDrain.priority_tier})`}
                            >
                              MPI {linkedDrain.mpi_score} • {linkedDrain.priority_tier}
                            </span>
                          ) : (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-600">
                              MPI Unmapped
                            </span>
                          )}
                          <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 font-medium text-[#0B2545]">
                            {rep.drain_code
                              ? `${rep.drain_name ?? rep.drain_code} (${Math.round(rep.distance_to_drain_m ?? 0)}m)`
                              : "Unmapped Area"}
                          </span>
                        </div>
                        <span className="font-bold text-[#0284C7]">View Details →</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}

        {pageItems.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            No date-wise reports match this filter.
          </p>
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={sortedFiltered.length}
        onPageChange={setPage}
        label="reports"
      />
    </section>
  );
}
