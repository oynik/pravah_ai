"use client";

import { useMemo, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { formatISTDateTime } from "@/lib/format";
import type { ReportItem } from "@/lib/types";

export type UnresolvedSubFilter = "ALL" | "AWAITING_DISPATCH" | "IN_PROGRESS";

interface UnresolvedBoxProps {
  reports: ReportItem[];
  search: string;
  controlledSubFilter?: UnresolvedSubFilter;
  hideInternalFilters?: boolean;
  onInspectReport: (report: ReportItem) => void;
  onFocusLocation: (lat: number, lng: number) => void;
}

export default function UnresolvedBox({
  reports,
  search,
  controlledSubFilter,
  hideInternalFilters = false,
  onInspectReport,
  onFocusLocation,
}: UnresolvedBoxProps) {
  const [subFilter, setSubFilter] = useState<UnresolvedSubFilter>("ALL");
  const activeSubFilter = controlledSubFilter ?? subFilter;
  const [page, setPage] = useState(1);

  const unresolved = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports
      .filter((r) => {
        if (!r.is_valid || r.status === "cleared") return false;
        if (activeSubFilter === "AWAITING_DISPATCH" && r.status !== "verified") return false;
        if (
          activeSubFilter === "IN_PROGRESS" &&
          r.status !== "assigned" &&
          r.status !== "in_progress"
        ) {
          return false;
        }
        if (!q) return true;
        return (
          r.ticket_code.toLowerCase().includes(q) ||
          (r.drain_code?.toLowerCase().includes(q) ?? false) ||
          (r.drain_name?.toLowerCase().includes(q) ?? false) ||
          r.ai_summary.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
  }, [reports, activeSubFilter, search]);

  const totalPages = Math.max(1, Math.ceil(unresolved.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = unresolved.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  return (
    <section className="rounded-2xl border border-rose-200/80 bg-[#FFF6F7] p-4 shadow-[0_1px_6px_rgba(11,37,69,0.02)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-rose-950">
              Unresolved Citizen Requests ({unresolved.length})
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-rose-800/80">
            Active alerts not yet cleared by Vision Cleanup Gatekeeper
          </p>
        </div>

        {!hideInternalFilters && (
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["ALL", "All Open"],
                ["AWAITING_DISPATCH", "Needs Crew"],
                ["IN_PROGRESS", "With Crew"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSubFilter(key);
                  setPage(1);
                }}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition ${
                  activeSubFilter === key
                    ? "bg-[#0B2545] text-white"
                    : "border border-rose-200 bg-white text-rose-950 hover:bg-rose-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 space-y-2">
        {pageItems.map((rep) => (
          <div
            key={rep.id}
            onClick={() => {
              onFocusLocation(rep.lat, rep.lng);
              onInspectReport(rep);
            }}
            className="flex cursor-pointer gap-2.5 rounded-xl border border-rose-200 bg-white p-2.5 shadow-xs transition hover:border-[#0284C7]"
          >
            <SafePhoto
              src={rep.image_url}
              alt={rep.ticket_code}
              className="h-14 w-14 shrink-0 rounded-lg border border-rose-100 object-cover bg-slate-100"
              fallbackText="Photo"
            />
            <div className="min-w-0 flex-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-mono font-bold text-[#0B2545]">
                  {rep.ticket_code}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    rep.status === "verified"
                      ? "bg-rose-600 text-white"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {rep.status === "verified" ? "Awaiting Crew" : rep.status.replace("_", " ")}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">
                {formatISTDateTime(rep.created_at)} •{" "}
                {rep.drain_name ? `${rep.drain_name} (${rep.drain_code})` : "Unmapped Location"}
              </div>
              <p className="mt-1 line-clamp-1 text-[11px] text-slate-700">
                {rep.ai_summary}
              </p>
            </div>
          </div>
        ))}

        {pageItems.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            Zero unresolved citizen requests in this filter.
          </p>
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={unresolved.length}
        onPageChange={setPage}
        label="unresolved alerts"
      />
    </section>
  );
}
