"use client";

import { useState } from "react";
import type { DrainRiskKPIs } from "@/lib/types";

interface WeatherSimBarProps {
  kpis: DrainRiskKPIs | null;
  simRainfall: number | null;
  pendingCount?: number;
  onSimChange: (val: number | null) => void;
  isUpdating: boolean;
}

const PRESETS = [
  { label: "Live", value: null },
  { label: "20 mm", value: 20 },
  { label: "65 mm", value: 65 },
  { label: "95 mm", value: 95 },
  { label: "120 mm", value: 120 },
];

export default function WeatherSimBar({
  kpis,
  simRainfall,
  pendingCount = 0,
  onSimChange,
  isUpdating,
}: WeatherSimBarProps) {
  const [showSimControls, setShowSimControls] = useState(false);

  const effectiveRain =
    simRainfall !== null ? simRainfall : (kpis?.live_rainfall_mm_hr ?? 0);
  const rainEscalated = effectiveRain >= 20;
  const criticalCount = kpis?.critical_count ?? 0;
  const highCount = kpis?.high_count ?? 0;

  let headline = "KDMC Drainage Network Operating Normally";
  let subline = `Monitoring ${kpis?.total_drains ?? "--"} drains cleanly • Avg MPI ${kpis ? kpis.avg_mpi.toFixed(1) : "--"}`;

  if (rainEscalated) {
    headline = `Monsoon Alert (${effectiveRain.toFixed(0)} mm/hr): ${criticalCount + highCount} Priority Zones Highlighted`;
    subline =
      criticalCount > 0
        ? `${criticalCount} critical underpasses require immediate jetting dispatch`
        : "Priority drain rings elevated on map — inspect amber Priority Zones";
  } else if (criticalCount > 0) {
    headline = `${criticalCount} Critical Drain Zone${criticalCount > 1 ? "s" : ""} Flagged`;
    subline = "Immediate jetting crew recommended from Priority Zones";
  } else if (pendingCount > 0) {
    headline = `${pendingCount} Citizen Flood Report${pendingCount > 1 ? "s" : ""} Ready for Review`;
    subline = "Click a location pin or review collectives on Municipal Command";
  }

  return (
    <section
      className={`rounded-2xl border px-5 py-4 shadow-[0_4px_18px_rgba(2,132,199,0.08)] transition-colors ${
        rainEscalated
          ? "monsoon-shine-surge border-amber-300"
          : "monsoon-shine-card border-sky-200/80"
      }`}
    >
      <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Calm Hero Status Update */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                rainEscalated ? "text-amber-700" : "text-[#0284C7]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  rainEscalated ? "bg-amber-500 animate-pulse" : "bg-[#0284C7]"
                }`}
              />
              {simRainfall !== null ? "Monsoon Simulator" : "Live Open-Meteo"} •{" "}
              {effectiveRain.toFixed(0)} mm/hr
            </span>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={() => setShowSimControls((v) => !v)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                showSimControls || simRainfall !== null
                  ? "border-[#0284C7] bg-[#EAF3FF] text-[#0B2545]"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {showSimControls ? "Hide Simulator" : "Monsoon Simulator"}
            </button>
            {isUpdating && (
              <span className="text-[11px] font-medium text-[#0284C7]">
                Updating model...
              </span>
            )}
          </div>

          <h2 className="mt-1.5 text-lg font-bold tracking-tight text-[#0B2545] sm:text-xl">
            {headline}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">{subline}</p>
        </div>

        {/* Right: Minimal Clean 3-Stat Divider Strip matching reference */}
        <div className="grid grid-cols-3 gap-4 border-t border-slate-100 pt-3 xl:w-[430px] xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
          <div className="text-center">
            <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-[#F0F7FF] text-[#0284C7]">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                <path strokeLinecap="round" d="M3 8c2-2 4-2 6 0s4 2 6 0 2-1 2-1M3 13c2-2 4-2 6 0s4 2 6 0 2-1 2-1" />
              </svg>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-[#0B2545]">
              {kpis ? kpis.total_drains : "--"}
            </div>
            <div className="text-[11px] text-slate-500">Monitored Drains</div>
          </div>

          <div className="text-center">
            <div
              className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full ${
                criticalCount > 0
                  ? "bg-rose-50 text-rose-600"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 3L2.5 16.5h15L10 3zm0 5.5v3.5m0 2.5h.01" />
              </svg>
            </div>
            <div
              className={`mt-1 font-mono text-lg font-bold ${
                criticalCount > 0 ? "text-rose-600" : "text-[#0B2545]"
              }`}
            >
              {kpis ? kpis.critical_count : "--"}
            </div>
            <div className="text-[11px] text-slate-500">Critical Alerts</div>
          </div>

          <div className="text-center">
            <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-[#F0F7FF] text-[#0B2545]">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                <circle cx="10" cy="10" r="7" />
                <path strokeLinecap="round" d="M10 6v4l2.5 1.5" />
              </svg>
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-[#0B2545]">
              {kpis ? `${kpis.avg_mpi.toFixed(1)}` : "--"}
            </div>
            <div className="text-[11px] text-slate-500">Avg Ward MPI</div>
          </div>
        </div>
      </div>

      {/* Expandable Sleek Monsoon Simulator Controls */}
      {(showSimControls || simRainfall !== null) && (
        <div className="relative z-10 mt-3.5 overflow-hidden rounded-xl border border-sky-200/90 bg-white/80 backdrop-blur-xs">
          <div className="animate-pravah-wave h-1 w-full" />
          <div className="flex flex-col gap-2.5 px-3.5 py-2.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0B2545]">
            <span>Rainfall Override:</span>
            <span className="rounded-md bg-white px-2 py-0.5 font-mono font-bold text-[#0284C7] shadow-2xs">
              {effectiveRain.toFixed(0)} mm/hr
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={120}
            step={5}
            value={effectiveRain}
            onChange={(e) => onSimChange(Number(e.target.value))}
            aria-label="Monsoon Simulator Rainfall mm per hour"
            className="h-1.5 flex-1 cursor-pointer accent-[#0284C7]"
          />
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => {
              const isSelected =
                (preset.value === null && simRainfall === null) ||
                (preset.value !== null && simRainfall === preset.value);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onSimChange(preset.value)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    isSelected
                      ? "bg-[#0B2545] text-white"
                      : "bg-white text-slate-600 hover:bg-sky-50 hover:text-[#0B2545]"
                  }`}
                >
                  {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
