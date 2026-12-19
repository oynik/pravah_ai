"use client";

import { useEffect, useState } from "react";
import SafePhoto from "@/components/SafePhoto";
import { assignCrew, fetchDrainDetail } from "@/lib/api";
import { KDMC_CREWS, recommendCrewForWard } from "@/lib/crews";
import { formatISTDate, formatISTDateTime } from "@/lib/format";
import { broadcastLiveSync } from "@/lib/liveSync";
import type { DrainDetailResponse, DrainRiskItem } from "@/lib/types";

interface DrainDetailDrawerProps {
  drain: DrainRiskItem | null;
  simRainfall: number | null;
  onClose: () => void;
  onAssigned: () => void;
}

function ScoreBar({
  label,
  weight,
  value,
  colorClass,
}: {
  label: string;
  weight: string;
  value: number;
  colorClass: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700">
          {label} <span className="text-slate-400">({weight})</span>
        </span>
        <span className="font-mono font-bold text-[#0F172A]">{value.toFixed(1)}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-300 ${colorClass}`}
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
    </div>
  );
}

export default function DrainDetailDrawer({
  drain,
  simRainfall,
  onClose,
  onAssigned,
}: DrainDetailDrawerProps) {
  if (!drain) return null;

  return (
    <DrainDetailDrawerContent
      key={`${drain.id}:${simRainfall ?? "live"}`}
      drain={drain}
      simRainfall={simRainfall}
      onClose={onClose}
      onAssigned={onAssigned}
    />
  );
}

function DrainDetailDrawerContent({
  drain,
  simRainfall,
  onClose,
  onAssigned,
}: {
  drain: DrainRiskItem;
  simRainfall: number | null;
  onClose: () => void;
  onAssigned: () => void;
}) {
  const [detail, setDetail] = useState<DrainDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const recommendedCrew = recommendCrewForWard(drain.ward, drain.priority_tier);
  const [selectedCrew, setSelectedCrew] = useState(
    drain.assigned_crew && KDMC_CREWS.includes(drain.assigned_crew)
      ? drain.assigned_crew
      : recommendedCrew
  );
  const [assigning, setAssigning] = useState(false);
  const [assignMsg, setAssignMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchDrainDetail(drain.id, simRainfall)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch(() => {
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [drain.id, simRainfall]);

  const currentDrain = detail?.drain ?? drain;

  const handleAssign = async () => {
    setAssigning(true);
    setAssignMsg(null);
    try {
      const res = await assignCrew(currentDrain.id, selectedCrew);
      setAssignMsg(res.message);
      broadcastLiveSync("crew_assigned", { label: selectedCrew });
      onAssigned();
    } catch (err) {
      setAssignMsg(err instanceof Error ? err.message : "Failed to assign crew");
    } finally {
      setAssigning(false);
    }
  };

  const tierBadge =
    currentDrain.priority_tier === "CRITICAL"
      ? "bg-red-100 text-[#DC2626] border-red-200"
      : currentDrain.priority_tier === "HIGH"
        ? "bg-amber-100 text-[#D97706] border-amber-200"
        : "bg-emerald-100 text-[#059669] border-emerald-200";

  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 top-0 z-40 flex w-full justify-end sm:top-[57px]">
      <div className="pointer-events-auto flex h-full w-full max-w-xl flex-col overflow-y-auto border-l-2 border-[#0284C7] bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-sky-200 bg-[#0B2545] px-5 py-4 text-white">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-sky-200">
                {currentDrain.code}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${tierBadge}`}>
                {currentDrain.priority_tier} • MPI {currentDrain.mpi_score}
              </span>
              {currentDrain.in_hotspot && (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                  DBSCAN Hotspot
                </span>
              )}
            </div>
            <h2 className="mt-1 text-lg font-bold text-white">{currentDrain.name}</h2>
            <p className="text-xs text-sky-200">{currentDrain.ward}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-sky-400/30 bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20"
          >
            Close
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* AI Contributing Factor & Municipal Action */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Primary Risk Driver (Random Forest)
            </div>
            <p className="mt-1 text-sm font-semibold text-[#0F172A]">
              {currentDrain.top_factor}
            </p>
            <div className="mt-2.5 border-t border-slate-200 pt-2.5 text-xs text-slate-600">
              <span className="font-semibold text-[#0F172A]">Recommended Action: </span>
              {currentDrain.recommended_action}
            </div>
          </div>

          {/* Linked Citizen Photo Reports (shown immediately above MPI bars) */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Citizen Photo Reports ({loading ? "..." : detail?.recent_reports.length ?? 0})
            </h3>
            {loading ? (
              <p className="text-xs text-slate-400">Loading citizen reports...</p>
            ) : detail && detail.recent_reports.length > 0 ? (
              <div className="space-y-2">
                {detail.recent_reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5"
                  >
                    <SafePhoto
                      src={rep.image_url}
                      alt={rep.ticket_code}
                      className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover bg-slate-100"
                      fallbackText="No photo"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-mono font-bold text-[#0F172A]">
                          {rep.ticket_code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            !rep.is_valid
                              ? "bg-rose-100 text-rose-700"
                              : rep.status === "cleared"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {rep.status}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {formatISTDateTime(rep.created_at)} • Depth:{" "}
                        <span className="font-semibold capitalize text-slate-700">
                          {rep.estimated_depth} ({rep.severity}/5)
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-700">
                        {rep.ai_summary}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No citizen photo reports linked to this drain yet.
              </p>
            )}
          </div>

          {/* R / F / C / I Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
              Deterministic MPI Breakdown (0.35R + 0.25F + 0.25C + 0.15I)
            </h3>
            <div className="space-y-3">
              <ScoreBar
                label="R — Flood Risk (Random Forest)"
                weight="35%"
                value={currentDrain.risk_score}
                colorClass="bg-rose-600"
              />
              <ScoreBar
                label="F — Chronic Frequency (DBSCAN)"
                weight="25%"
                value={currentDrain.frequency_score}
                colorClass="bg-amber-500"
              />
              <ScoreBar
                label="C — Verified Citizen Severity (24h)"
                weight="25%"
                value={currentDrain.citizen_score}
                colorClass="bg-sky-600"
              />
              <ScoreBar
                label="I — Infrastructure Criticality"
                weight="15%"
                value={currentDrain.importance_score}
                colorClass="bg-slate-700"
              />
            </div>
          </div>

          {/* Copernicus DEM & Physical Specs */}
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Elevation (DEM)</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.elevation_m} m
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Depression Score</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.depression_score}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Pipe / Type</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.pipe_diameter_cm} cm ({currentDrain.drain_type})
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Silt Buildup</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.last_silt_after_pct ?? currentDrain.silt_level_pct}%
                {currentDrain.last_silt_before_pct != null &&
                  currentDrain.last_silt_before_pct !== (currentDrain.last_silt_after_pct ?? currentDrain.silt_level_pct) && (
                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                      (was {currentDrain.last_silt_before_pct}%)
                    </span>
                  )}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Last Clean / Age</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.days_since_cleaned.toFixed(0)}d
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">
                {formatISTDate(currentDrain.last_silt_logged_at || currentDrain.last_cleaned_at)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
              <div className="text-slate-500">Past Flood Logs</div>
              <div className="mt-0.5 font-mono font-bold text-[#0F172A]">
                {currentDrain.past_flood_count}x
              </div>
            </div>
          </div>

          {/* Crew Assignment Action */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Dispatch Municipal Crew
              </h3>
              {currentDrain.assigned_crew && (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  {currentDrain.assigned_crew} ({currentDrain.task_status})
                </span>
              )}
            </div>
            <div className="mt-2.5 flex gap-2">
              <select
                value={selectedCrew}
                onChange={(e) => setSelectedCrew(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2.5 py-2 text-xs font-medium text-[#0B2545]"
              >
                {KDMC_CREWS.map((crew) => (
                  <option key={crew} value={crew}>
                    {crew === recommendedCrew ? `★ ${crew} (Recommended)` : crew}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={assigning}
                onClick={handleAssign}
                className="shrink-0 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-bold text-white hover:bg-[#0369A1] disabled:opacity-60"
              >
                {assigning ? "Assigning..." : "Assign Crew"}
              </button>
            </div>
            {assignMsg && (
              <p className="mt-2 text-xs font-medium text-emerald-700">{assignMsg}</p>
            )}
          </div>

          {/* Pipeline Silt Audit Logs */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Pipeline Silt Cleanup Logs ({loading ? "..." : detail?.silt_logs?.length ?? 0})
            </h3>
            {loading ? (
              <p className="text-xs text-slate-400">Loading silt logs...</p>
            ) : detail?.silt_logs && detail.silt_logs.length > 0 ? (
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {detail.silt_logs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-emerald-200/80 bg-[#F2FBF9] px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono font-bold text-[#0B2545]">
                        {log.drain_code} • Silt {log.silt_before_pct}% → {log.silt_after_pct}%
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {formatISTDateTime(log.logged_at)}
                      </span>
                    </div>
                    <div className="mt-1 break-all font-mono text-[10px] text-slate-600">
                      {log.log_line}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Last baseline clean: {formatISTDateTime(currentDrain.last_cleaned_at)} • Current silt:{" "}
                {currentDrain.silt_level_pct}%
              </p>
            )}
          </div>

          {/* Historical & Citizen Activity */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Recent Incident Logs ({loading ? "..." : detail?.historical_logs.length ?? 0})
            </h3>
            {loading ? (
              <p className="text-xs text-slate-400">Loading historical logs...</p>
            ) : detail && detail.historical_logs.length > 0 ? (
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {detail.historical_logs.slice(0, 8).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold capitalize text-[#0F172A]">
                        {log.cause.replace(/_/g, " ")}
                      </span>
                      <span className="ml-2 text-slate-400">
                        {formatISTDate(log.logged_at)}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-600">
                      {log.rainfall_mm}mm • {log.water_depth_cm}cm
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No historical waterlogging logs for this drain.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
