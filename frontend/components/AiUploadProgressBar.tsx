"use client";

import type { UploadProgressState } from "@/lib/api";

interface AiUploadProgressBarProps {
  progress: UploadProgressState;
  mode?: "citizen" | "worker";
}

const CITIZEN_STEPS = [
  "1. Photo Upload",
  "2. GIS / Drain Match",
  "3. Gemini Vision AI",
  "4. Ticket Ready",
];

const WORKER_STEPS = [
  "1. Proof Upload",
  "2. IP + GPS Geofence",
  "3. Vision Cleanup Audit",
  "4. Task Settled",
];

export default function AiUploadProgressBar({
  progress,
  mode = "citizen",
}: AiUploadProgressBarProps) {
  const steps = mode === "citizen" ? CITIZEN_STEPS : WORKER_STEPS;
  const pct = Math.min(100, Math.max(0, Math.round(progress.percent)));
  const activeStepIdx =
    pct >= 98 ? 3 : pct >= 55 ? 2 : pct >= 35 ? 1 : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-sky-200 bg-gradient-to-br from-[#F0F7FF] via-white to-[#E0F2FE]/70 p-3.5 shadow-2xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#38BDF8] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#0284C7]" />
          </span>
          <span className="text-xs font-bold text-[#0B2545]">
            {progress.statusText}
          </span>
        </div>
        <span className="font-mono text-xs font-extrabold text-[#0284C7]">
          {pct}%
        </span>
      </div>

      {/* Smooth Soothing Flowing Wave Progress Track */}
      <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-sky-100/90 p-0.5">
        <div
          className="animate-pravah-wave h-full rounded-full transition-all duration-300 ease-out"
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>

      {/* Stage Milestones */}
      <div className="mt-2.5 grid grid-cols-4 gap-1 text-center text-[10px]">
        {steps.map((label, idx) => {
          const done = idx < activeStepIdx || pct >= 100;
          const active = idx === activeStepIdx && pct < 100;
          return (
            <div
              key={label}
              className={`rounded-md px-1 py-1 font-semibold transition-colors ${
                done
                  ? "bg-emerald-50 text-emerald-700"
                  : active
                    ? "bg-[#E0F2FE] text-[#0369A1]"
                    : "text-slate-400"
              }`}
            >
              {label}
            </div>
          );
        })}
      </div>
    </div>
  );
}
