"use client";

import type { DrainRiskKPIs } from "@/lib/types";

interface WeatherSimBarProps {
  kpis: DrainRiskKPIs | null;
  simRainfall: number | null;
  onSimChange: (val: number | null) => void;
  isUpdating: boolean;
}

const PRESETS = [
  { label: "Live Weather", value: null },
  { label: "Light (20 mm)", value: 20 },
  { label: "Heavy (65 mm)", value: 65 },
  { label: "Cloudburst (95 mm)", value: 95 },
  { label: "Extreme (120 mm)", value: 120 },
];

export default function WeatherSimBar({
  kpis,
  simRainfall,
  onSimChange,
  isUpdating,
}: WeatherSimBarProps) {
  const effectiveRain =
    simRainfall !== null ? simRainfall : (kpis?.live_rainfall_mm_hr ?? 0);
  const rainEscalated = effectiveRain >= 20;

  return (
    <section className="border-b border-sky-200 bg-white px-4 py-3 sm:px-6">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Live Telemetry + 0-120 mm/hr Monsoon Simulator */}
        <div
          className={`flex flex-1 flex-col gap-2 rounded-xl border p-3 transition-colors ${
            rainEscalated
              ? "border-amber-300 bg-amber-50/70"
              : "border-sky-200 bg-[#F4F8FC]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-xs font-semibold text-[#0369A1]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0284C7]" />
                Live Open-Meteo: {kpis ? `${kpis.live_rainfall_mm_hr} mm/hr` : "--"}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {kpis?.weather_source ?? "Loading weather telemetry..."}
              </span>
              {rainEscalated && (
                <span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  Monsoon Alert: Priority Zones Highlighted
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#0B2545]">
                Monsoon Simulator:
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                  rainEscalated
                    ? "bg-amber-600 text-white"
                    : simRainfall !== null
                      ? "bg-[#E0F2FE] text-[#0369A1]"
                      : "bg-slate-200 text-[#0B2545]"
                }`}
              >
                {effectiveRain.toFixed(0)} mm/hr
              </span>
              {isUpdating && (
                <span className="text-[11px] font-semibold text-[#0284C7]">
                  Recalculating...
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="range"
              min={0}
              max={120}
              step={5}
              value={effectiveRain}
              onChange={(e) => onSimChange(Number(e.target.value))}
              aria-label="Monsoon Simulator Rainfall mm per hour"
              className="h-2 w-full cursor-pointer accent-[#0284C7] sm:flex-1"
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
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                      isSelected
                        ? "border-[#0B2545] bg-[#0B2545] text-white"
                        : "border-sky-200 bg-white text-[#0B2545] hover:border-[#0284C7] hover:bg-sky-50"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: 4 Operational KPIs */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:w-[580px]">
          <div
            className={`rounded-xl border px-3 py-2.5 transition ${
              rainEscalated && (kpis?.critical_count ?? 0) > 0
                ? "border-red-400 bg-red-50 ring-2 ring-red-200"
                : "border-red-200 bg-red-50/70"
            }`}
          >
            <div className="truncate text-[10px] font-bold uppercase tracking-wide text-red-700">
              Critical (≥80)
            </div>
            <div className="mt-0.5 text-2xl font-bold leading-tight text-[#DC2626]">
              {kpis ? kpis.critical_count : "--"}
            </div>
            <div className="truncate text-[10px] text-red-600/80">Immediate jetting</div>
          </div>

          <div
            className={`rounded-xl border px-3 py-2.5 transition ${
              rainEscalated && (kpis?.high_count ?? 0) > 0
                ? "border-amber-400 bg-amber-50 ring-2 ring-amber-200"
                : "border-amber-200 bg-amber-50/70"
            }`}
          >
            <div className="truncate text-[10px] font-bold uppercase tracking-wide text-amber-800">
              High Risk (55–79)
            </div>
            <div className="mt-0.5 text-2xl font-bold leading-tight text-[#D97706]">
              {kpis ? kpis.high_count : "--"}
            </div>
            <div className="truncate text-[10px] text-amber-700/80">Pre-monsoon desilt</div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-[#F4F8FC] px-3 py-2.5">
            <div className="truncate text-[10px] font-bold uppercase tracking-wide text-[#0369A1]">
              Avg Ward MPI
            </div>
            <div className="mt-0.5 text-2xl font-bold leading-tight text-[#0B2545]">
              {kpis ? kpis.avg_mpi.toFixed(1) : "--"}
            </div>
            <div className="truncate text-[10px] text-slate-500">
              RF CPU: {kpis ? `${kpis.inference_ms} ms` : "--"}
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-[#F4F8FC] px-3 py-2.5">
            <div className="truncate text-[10px] font-bold uppercase tracking-wide text-[#0369A1]">
              Hotspots
            </div>
            <div className="mt-0.5 text-2xl font-bold leading-tight text-[#0B2545]">
              {kpis ? kpis.active_hotspots : "--"}
            </div>
            <div className="truncate text-[10px] text-slate-500">
              {kpis ? `${kpis.total_drains} KDMC drains` : "250m Haversine"}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
