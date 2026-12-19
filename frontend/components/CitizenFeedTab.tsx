"use client";

import { useEffect, useState } from "react";
import PaginationBar, { DEFAULT_PAGE_SIZE } from "@/components/PaginationBar";
import SafePhoto from "@/components/SafePhoto";
import { fetchReports } from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import type { ReportItem } from "@/lib/types";

interface CitizenFeedTabProps {
  onSelectDrain: (drainId: string) => void;
  onFocusLocation?: (lat: number, lng: number) => void;
  onInspectReport?: (report: ReportItem) => void;
  refreshSignal: number;
}

export default function CitizenFeedTab({
  onSelectDrain,
  onFocusLocation,
  onInspectReport,
  refreshSignal,
}: CitizenFeedTabProps) {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [blockedSpamCount, setBlockedSpamCount] = useState(0);
  const [includeRejected, setIncludeRejected] = useState(false);
  const [page, setPage] = useState(1);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);

  const currentKey = `${includeRejected}:${refreshSignal}`;
  const loading = fetchedKey !== currentKey;

  useEffect(() => {
    let active = true;
    fetchReports(includeRejected)
      .then((res) => {
        if (!active) return;
        setReports(res.reports);
        setBlockedSpamCount(res.blocked_spam_count);
      })
      .catch(() => {
        if (active) setReports([]);
      })
      .finally(() => {
        if (active) setFetchedKey(currentKey);
      });
    return () => {
      active = false;
    };
  }, [includeRejected, refreshSignal, currentKey]);

  const totalPages = Math.max(1, Math.ceil(reports.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleReports = reports.slice(
    (safePage - 1) * DEFAULT_PAGE_SIZE,
    safePage * DEFAULT_PAGE_SIZE
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Vision AI Spam Gatekeeper Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white p-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0369A1]">
            Gemini Vision Gatekeeper
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
              Blocked Spam: {blockedSpamCount}
            </span>
            <span className="text-[11px] text-slate-600">
              Verified: {reports.filter((r) => r.is_valid).length}
            </span>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#0B2545]">
          <input
            type="checkbox"
            checked={includeRejected}
            onChange={(e) => {
              setIncludeRejected(e.target.checked);
              setPage(1);
            }}
            className="rounded border-sky-300 accent-[#0B2545]"
          />
          Show Blocked
        </label>
      </div>

      {/* Feed List */}
      <div className="space-y-2.5">
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-400">
            Loading citizen reports...
          </p>
        ) : visibleReports.length === 0 ? (
          <div className="rounded-xl border border-dashed border-sky-200 bg-white p-6 text-center text-xs text-slate-500">
            No {includeRejected ? "" : "verified "}citizen reports found.
          </div>
        ) : (
          visibleReports.map((rep) => (
            <div
              key={rep.id}
              onClick={() => {
                onFocusLocation?.(rep.lat, rep.lng);
                if (onInspectReport) {
                  onInspectReport(rep);
                } else if (rep.drain_id) {
                  onSelectDrain(rep.drain_id);
                }
              }}
              className="cursor-pointer rounded-xl border border-sky-200 bg-white p-3 shadow-xs transition hover:border-[#0284C7]"
            >
              <div className="flex gap-3">
                <SafePhoto
                  src={rep.image_url}
                  alt={rep.ticket_code}
                  className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover bg-slate-100"
                  fallbackText="No img"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-mono text-xs font-bold text-[#0B2545]">
                      {rep.ticket_code}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        !rep.is_valid
                          ? "bg-rose-100 text-rose-700"
                          : rep.status === "cleared"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-sky-100 text-[#0369A1]"
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>

                  <p className="mt-1 line-clamp-2 text-xs text-slate-700">
                    {rep.ai_summary}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-semibold">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {rep.is_valid ? (
                        <>
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                            Depth: {rep.estimated_depth} ({rep.severity}/5)
                          </span>
                          <span className="rounded bg-[#F4F8FC] px-1.5 py-0.5 text-[#0B2545]">
                            {rep.drain_code || "Unmapped Zone Alert"}
                          </span>
                        </>
                      ) : (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                          Spam Filtered ({rep.detected_cause})
                        </span>
                      )}
                    </div>
                    <span className="font-normal text-slate-400">
                      {formatISTDateTime(rep.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={reports.length}
        onPageChange={setPage}
        label="audit entries"
      />
    </div>
  );
}
