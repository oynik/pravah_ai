"use client";

import { useEffect, useState } from "react";
import SafePhoto from "@/components/SafePhoto";
import { fetchTicketStatus } from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import { subscribeLiveSync } from "@/lib/liveSync";
import type { ReportTicketResponse } from "@/lib/types";

interface TicketTrackerProps {
  initialTicket?: string;
}

const TIMELINE_STEPS = [
  { key: "verified", label: "Verified" },
  { key: "assigned", label: "Crew Assigned" },
  { key: "cleared", label: "Cleared" },
];

function getStepIndex(status: string, taskStatus: string | null): number {
  if (status === "cleared") return 2;
  if (status === "verified") return 0;
  if (
    status === "assigned" ||
    status === "in_progress" ||
    taskStatus === "assigned" ||
    taskStatus === "in_progress"
  ) {
    return 1;
  }
  return 0;
}

export default function TicketTracker({ initialTicket = "" }: TicketTrackerProps) {
  const [ticketInput, setTicketInput] = useState(initialTicket);
  const [activeTicket, setActiveTicket] = useState(initialTicket.trim().toUpperCase());
  const [data, setData] = useState<ReportTicketResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live auto-sync for currently tracked ticket (every 3s + BroadcastChannel + focus)
  useEffect(() => {
    if (!activeTicket) return;
    let active = true;

    const refreshTicket = (announceTransition = true) => {
      fetchTicketStatus(activeTicket)
        .then((res) => {
          if (!active) return;
          setData((prev) => {
            if (announceTransition && prev && prev.report.ticket_code === res.report.ticket_code) {
              const oldStatus = prev.report.status;
              const newStatus = res.report.status;
              if (oldStatus !== newStatus) {
                if (newStatus === "assigned") {
                  setLiveNotice(
                    `Crew assigned: ${res.assigned_crew || "KDMC Field Team"} is dispatched!`
                  );
                } else if (newStatus === "in_progress") {
                  setLiveNotice("Field crew has started work at your location.");
                } else if (newStatus === "cleared") {
                  setLiveNotice("Issue cleared! Worker cleanup photo verified by AI.");
                }
              }
            }
            return res;
          });
          setErrorMsg(null);
        })
        .catch((err) => {
          if (!active) return;
          setData((prev) => {
            if (!prev) {
              setErrorMsg(err instanceof Error ? err.message : "Ticket not found");
            }
            return prev;
          });
        });
    };

    refreshTicket(false);
    const interval = setInterval(() => refreshTicket(true), 3000);
    const unsub = subscribeLiveSync(() => refreshTicket(true));
    const onFocus = () => refreshTicket(true);
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      clearInterval(interval);
      unsub();
      window.removeEventListener("focus", onFocus);
    };
  }, [activeTicket]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ticketInput.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setErrorMsg(null);
    setLiveNotice(null);
    setActiveTicket(clean);
    try {
      const res = await fetchTicketStatus(clean);
      setData(res);
    } catch (err) {
      setData(null);
      setErrorMsg(err instanceof Error ? err.message : "Ticket not found");
    } finally {
      setLoading(false);
    }
  };

  const rep = data?.report;
  const activeStep = rep ? getStepIndex(rep.status, data?.task_status ?? null) : 0;

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleLookup}
        className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] sm:flex-row"
      >
        <input
          type="text"
          value={ticketInput}
          onChange={(e) => setTicketInput(e.target.value)}
          placeholder="Enter Ticket Code (e.g. PRV-2026-4812AB)"
          className="min-h-[44px] flex-1 rounded-full border border-slate-200 bg-[#F8FBFF] px-4 py-2 font-mono text-xs uppercase text-[#0B2545] placeholder:normal-case focus:border-[#0284C7] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="min-h-[44px] rounded-full bg-[#0B2545] px-5 py-2 text-xs font-bold text-white hover:bg-[#0284C7] disabled:opacity-50"
        >
          {loading ? "Checking..." : "Track Status"}
        </button>
      </form>

      {liveNotice && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900 shadow-2xs">
          <span>🔔 {liveNotice}</span>
          <button
            type="button"
            onClick={() => setLiveNotice(null)}
            className="text-[11px] font-semibold text-emerald-700 hover:underline"
          >
            OK
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {errorMsg}
        </div>
      )}

      {rep && (
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-[#0B2545]">
                  {rep.ticket_code}
                </span>
                {rep.is_valid && rep.status !== "cleared" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    Auto-updating live
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {rep.drain_code
                  ? `${rep.drain_code} — ${rep.drain_name}`
                  : rep.is_unmapped_zone
                    ? "Unmapped Zone Report"
                    : "Rejected Spam Report"}
                {" • "}
                <span>{formatISTDateTime(rep.created_at)}</span>
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
                rep.status === "cleared"
                  ? "bg-emerald-100 text-[#059669]"
                  : rep.status === "rejected"
                    ? "bg-rose-100 text-[#DC2626]"
                    : rep.status === "assigned" || rep.status === "in_progress"
                      ? "bg-teal-100 text-teal-800"
                      : "bg-sky-100 text-[#0369A1]"
              }`}
            >
              {rep.status === "verified" ? "Awaiting Crew" : rep.status.replace("_", " ")}
            </span>
          </div>

          {/* 3-Step Timeline (unless rejected) */}
          {rep.is_valid ? (
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-sky-100 bg-[#F4F8FC] p-3">
              {TIMELINE_STEPS.map((step, idx) => {
                const done = idx <= activeStep;
                return (
                  <div key={step.key} className="text-center">
                    <div
                      className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                        done
                          ? idx === 2
                            ? "bg-[#059669] text-white"
                            : "bg-[#0284C7] text-white"
                          : "bg-slate-200 text-slate-500"
                      }`}
                    >
                      {done ? "✓" : idx + 1}
                    </div>
                    <div
                      className={`mt-1 text-[11px] font-semibold ${
                        done ? "text-[#0B2545]" : "text-slate-400"
                      }`}
                    >
                      {step.label}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              Rejected by Gemini Vision Gatekeeper: {rep.ai_summary}
            </div>
          )}

          {data?.assigned_crew ? (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-[#0B2545]">
              <span className="font-bold">Assigned Crew:</span> {data.assigned_crew}
              {data.task_status && ` (${data.task_status.replace("_", " ")})`}
              {data.worker_notes && (
                <p className="mt-1 text-slate-700">
                  <span className="font-semibold">Field Notes:</span> {data.worker_notes}
                </p>
              )}
            </div>
          ) : (
            rep.is_valid && (
              <div className="rounded-xl border border-sky-100 bg-[#F8FBFF] px-3.5 py-2.5 text-xs text-slate-600">
                Report is queued on the Officer Command Center. You will see the crew assignment here live as soon as it is dispatched.
              </div>
            )
          )}

          {/* Before / After Photos */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
              <div className="mb-1.5 text-[11px] font-bold uppercase text-slate-500">
                Before (Citizen Photo)
              </div>
              <SafePhoto
                src={rep.image_url}
                alt="Citizen submission"
                className="h-44 w-full rounded-lg object-cover bg-slate-200"
                fallbackText="Submission photo unavailable"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
              <div className="mb-1.5 text-[11px] font-bold uppercase text-slate-500">
                After (Cleanup Proof)
              </div>
              {data?.after_image_url ? (
                <SafePhoto
                  src={data.after_image_url}
                  alt="Worker cleanup proof"
                  className="h-44 w-full rounded-lg object-cover bg-slate-200"
                  fallbackText="Cleanup proof unavailable"
                />
              ) : (
                <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                  Pending crew cleanup proof
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
