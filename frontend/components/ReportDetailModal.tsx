"use client";

import { useMemo, useState } from "react";
import SafePhoto from "@/components/SafePhoto";
import { assignCollective, assignCrewToReport } from "@/lib/api";
import { KDMC_CREWS, recommendCrewForWard } from "@/lib/crews";
import { formatISTDateTime } from "@/lib/format";
import { broadcastLiveSync } from "@/lib/liveSync";
import type {
  CollectiveClusterItem,
  DrainRiskItem,
  MaintenanceTaskDetailItem,
  ReportItem,
} from "@/lib/types";

export interface LocationSpotSummary {
  spotKey: string;
  label: string;
  ward: string;
  lat: number;
  lng: number;
  drainId: string | null;
  drainCode: string | null;
  reports: ReportItem[];
  tasks: MaintenanceTaskDetailItem[];
  latestAt: string;
  assignedCrew: string | null;
  pendingCount: number;
  activeTaskCount: number;
  resolvedTaskCount: number;
}

export type InspectedEntity =
  | { kind: "collective"; collective: CollectiveClusterItem }
  | { kind: "report"; report: ReportItem }
  | { kind: "location"; spot: LocationSpotSummary };

interface ReportDetailModalProps {
  entity: InspectedEntity | null;
  drains?: DrainRiskItem[];
  onClose: () => void;
  onFocusLocation: (lat: number, lng: number) => void;
  onSelectDrain: (drainId: string) => void;
  onDispatched: (message: string) => void;
}

export default function ReportDetailModal({
  entity,
  drains = [],
  onClose,
  onFocusLocation,
  onSelectDrain,
  onDispatched,
}: ReportDetailModalProps) {
  if (!entity) return null;

  const modalKey =
    entity.kind === "collective"
      ? entity.collective.collective_id
      : entity.kind === "location"
        ? entity.spot.spotKey
        : entity.report.id;

  return (
    <ReportDetailModalInner
      key={modalKey}
      entity={entity}
      drains={drains}
      onClose={onClose}
      onFocusLocation={onFocusLocation}
      onSelectDrain={onSelectDrain}
      onDispatched={onDispatched}
    />
  );
}

function ReportDetailModalInner({
  entity,
  drains = [],
  onClose,
  onFocusLocation,
  onSelectDrain,
  onDispatched,
}: {
  entity: InspectedEntity;
  drains?: DrainRiskItem[];
  onClose: () => void;
  onFocusLocation: (lat: number, lng: number) => void;
  onSelectDrain: (drainId: string) => void;
  onDispatched: (message: string) => void;
}) {
  const drainById = useMemo(
    () => new Map(drains.map((d) => [d.id, d])),
    [drains]
  );
  const defaultCrew =
    entity.kind === "collective"
      ? entity.collective.recommended_crew
      : entity.kind === "location"
        ? entity.spot.assignedCrew ||
          recommendCrewForWard(entity.spot.ward, "HIGH")
        : recommendCrewForWard("Ward A - Kalyan West", entity.report.severity >= 4 ? "CRITICAL" : "HIGH");

  const [selectedCrew, setSelectedCrew] = useState(
    KDMC_CREWS.includes(defaultCrew) ? defaultCrew : KDMC_CREWS[0]
  );
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reportsList: ReportItem[] =
    entity.kind === "collective"
      ? entity.collective.reports
      : entity.kind === "location"
        ? entity.spot.reports
        : [entity.report];

  const tasksList: MaintenanceTaskDetailItem[] =
    entity.kind === "location" ? entity.spot.tasks : [];

  const pendingReports = reportsList.filter((r) => r.status === "verified");

  const focusLat =
    entity.kind === "collective"
      ? entity.collective.center_lat
      : entity.kind === "location"
        ? entity.spot.lat
        : entity.report.lat;

  const focusLng =
    entity.kind === "collective"
      ? entity.collective.center_lng
      : entity.kind === "location"
        ? entity.spot.lng
        : entity.report.lng;

  const drainIdToOpen =
    entity.kind === "collective"
      ? entity.collective.nearest_drain_id
      : entity.kind === "location"
        ? entity.spot.drainId
        : entity.report.drain_id;
  const matchedDrain = drainIdToOpen ? drainById.get(drainIdToOpen) : undefined;

  const title =
    entity.kind === "collective"
      ? entity.collective.area_label
      : entity.kind === "location"
        ? entity.spot.label
        : entity.report.drain_name
          ? `${entity.report.drain_name} (${entity.report.drain_code})`
          : `Citizen Alert ${entity.report.ticket_code}`;

  const subtitle =
    entity.kind === "collective"
      ? entity.collective.report_count >= 2
        ? `Grouped Area Collective (${entity.collective.report_count} Citizen Reports ≤300m)`
        : "Single Citizen Report • Direct Dispatch"
      : entity.kind === "location"
        ? `${entity.spot.ward} • ${entity.spot.reports.length} Citizen Report(s) • ${entity.spot.tasks.length} Task(s)`
        : `Ticket ${entity.report.ticket_code} • ${formatISTDateTime(entity.report.created_at)}`;

  const handleDispatch = async () => {
    if (pendingReports.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      if (entity.kind === "report" && pendingReports.length === 1) {
        const res = await assignCrewToReport(pendingReports[0].id, selectedCrew);
        setActionMsg(res.message);
        broadcastLiveSync("crew_assigned", {
          ticketCode: pendingReports[0].ticket_code,
          label: selectedCrew,
        });
        onDispatched(res.message);
      } else {
        const res = await assignCollective(
          pendingReports.map((r) => r.id),
          selectedCrew
        );
        setActionMsg(res.message);
        broadcastLiveSync("crew_assigned", { label: selectedCrew });
        onDispatched(res.message);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Dispatch failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 top-0 z-40 flex w-full justify-end sm:top-[57px]">
      <div className="pointer-events-auto flex h-full w-full max-w-xl flex-col overflow-y-auto border-l-2 border-[#0284C7] bg-[#F4F8FC] shadow-2xl">
        {/* Top Navy Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-sky-200 bg-[#0B2545] px-5 py-4 text-white">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#0284C7] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                {entity.kind === "collective"
                  ? entity.collective.report_count >= 2
                    ? `${entity.collective.report_count} Grouped ≤300m`
                    : "Single Report"
                  : entity.kind === "location"
                    ? "Location Inspector"
                    : "Citizen Report"}
              </span>
              {entity.kind === "collective" && (
                <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  Max Sev {entity.collective.max_severity}/5 • {entity.collective.recommended_tier}
                </span>
              )}
              {matchedDrain && (
                <span
                  className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold text-white"
                  style={{ backgroundColor: matchedDrain.map_color }}
                >
                  MPI {matchedDrain.mpi_score} • {matchedDrain.priority_tier}
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-base font-bold leading-snug text-white">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-sky-200">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-sky-400/30 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
          >
            Close
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Quick GIS & Drain Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-4 py-3 text-xs">
            <span className="font-mono text-[#0B2545]">
              GPS: {focusLat.toFixed(5)}, {focusLng.toFixed(5)}
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onFocusLocation(focusLat, focusLng)}
                className="rounded-lg border border-sky-200 bg-[#F0F7FF] px-2.5 py-1 font-semibold text-[#0284C7] hover:bg-sky-100"
              >
                Focus on Map
              </button>
              <a
                href={`https://www.google.com/maps?q=${focusLat},${focusLng}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-[#0B2545] hover:bg-slate-50"
              >
                Google Maps ↗
              </a>
              {drainIdToOpen && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectDrain(drainIdToOpen);
                  }}
                  className="rounded-lg bg-[#0B2545] px-2.5 py-1 font-semibold text-white hover:bg-[#133660]"
                >
                  Open Drain Risk Drawer
                </button>
              )}
            </div>
          </div>

          {/* AI Recommendation Summary (when Collective) */}
          {entity.kind === "collective" && (
            <div className="rounded-xl border border-sky-200 bg-[#F0F7FF] p-3.5 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#0369A1]">
                Deterministic Ward & Dispatch Recommendation
              </div>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 text-[#0B2545] sm:grid-cols-2">
                <div>
                  <span className="text-slate-500">Nearest Ward:</span>{" "}
                  <strong>{entity.collective.recommended_ward}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Drain Distance:</span>{" "}
                  <strong>
                    {entity.collective.nearest_drain_distance_m !== null
                      ? `${Math.round(entity.collective.nearest_drain_distance_m)}m to ${entity.collective.nearest_drain_code}`
                      : "New Unmapped Node"}
                  </strong>
                </div>
              </div>
              <div className="mt-1.5 text-[#0B2545]">
                <span className="text-slate-500">Recommended Action:</span>{" "}
                <strong>{entity.collective.recommended_action}</strong>
              </div>
            </div>
          )}

          {/* Crew Assignment Box (when pending verified reports exist) */}
          {pendingReports.length > 0 && (
            <div className="rounded-xl border border-sky-300 bg-white p-4 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wide text-[#0B2545]">
                Dispatch {pendingReports.length} Pending Report{pendingReports.length > 1 ? "s" : ""} as Individual Worker Tasks
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Assigning creates {pendingReports.length} separate task card{pendingReports.length > 1 ? "s" : ""} on the Worker Workboard so each ticket must be cleared individually.
              </p>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <select
                  value={selectedCrew}
                  onChange={(e) => setSelectedCrew(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-[#F4F8FC] px-3 py-2 text-xs font-semibold text-[#0B2545]"
                >
                  {KDMC_CREWS.map((crew) => (
                    <option key={crew} value={crew}>
                      {crew === defaultCrew ? `★ ${crew} (Recommended)` : crew}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDispatch}
                  className="shrink-0 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-bold text-white hover:bg-[#0369A1] disabled:opacity-50"
                >
                  {busy
                    ? "Dispatching..."
                    : `Dispatch (${pendingReports.length} Task${pendingReports.length > 1 ? "s" : ""})`}
                </button>
              </div>
              {actionMsg && (
                <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                  {actionMsg}
                </p>
              )}
              {errorMsg && (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800">
                  {errorMsg}
                </p>
              )}
            </div>
          )}

          {/* Crew Tasks History at this Location (if Location view) */}
          {tasksList.length > 0 && (
            <div className="rounded-xl border border-teal-200 bg-[#F0FDFA] p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-teal-900">
                Crew Assigned Tasks at This Location ({tasksList.length})
              </h3>
              <div className="mt-2.5 space-y-2.5">
                {tasksList.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border border-teal-200/80 bg-white p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0B2545]">
                        {t.assigned_crew}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          t.status === "resolved"
                            ? "bg-emerald-100 text-emerald-800"
                            : t.status === "in_progress"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {t.status.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600">
                      {t.ticket_code && (
                        <span className="font-mono font-semibold text-[#0B2545]">
                          Ticket: {t.ticket_code}
                        </span>
                      )}
                      <span>Dispatched: {formatISTDateTime(t.created_at)}</span>
                      {t.resolved_at && (
                        <span>Cleared: {formatISTDateTime(t.resolved_at)}</span>
                      )}
                    </div>
                    {t.worker_notes && (
                      <p className="mt-1 text-[11px] text-slate-700">
                        <strong>Worker Notes:</strong> {t.worker_notes}
                      </p>
                    )}
                    {t.after_image_url && (
                      <div className="mt-2">
                        <div className="mb-1 text-[10px] font-bold uppercase text-emerald-700">
                          Verified After-Cleanup Photo
                        </div>
                        <SafePhoto
                          src={t.after_image_url}
                          alt={`After proof ${t.ticket_code || t.drain_code}`}
                          className="h-32 w-full rounded-lg border border-emerald-200 object-cover"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Full Citizen Reports Breakdown */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0B2545]">
              Citizen Photo Reports & Vision AI Analysis ({reportsList.length})
            </h3>
            {reportsList.map((rep) => {
              const repDrain = rep.drain_id ? drainById.get(rep.drain_id) : undefined;
              return (
              <div
                key={rep.id}
                className="overflow-hidden rounded-xl border border-sky-200 bg-white shadow-xs"
              >
                <a
                  href={rep.image_url}
                  target="_blank"
                  rel="noreferrer"
                  title="Open full-resolution citizen photo"
                >
                  <SafePhoto
                    src={rep.image_url}
                    alt={rep.ticket_code}
                    className="h-52 w-full border-b border-sky-100 object-cover bg-slate-100"
                    fallbackText="Citizen photo unavailable"
                  />
                </a>
                <div className="p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-[#0B2545]">
                      {rep.ticket_code}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {repDrain && (
                        <span
                          className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-white"
                          style={{ backgroundColor: repDrain.map_color }}
                        >
                          MPI {repDrain.mpi_score} • {repDrain.priority_tier}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          rep.status === "cleared"
                            ? "bg-emerald-100 text-emerald-800"
                            : rep.status === "assigned" || rep.status === "in_progress"
                              ? "bg-teal-100 text-teal-800"
                              : !rep.is_valid
                                ? "bg-rose-100 text-rose-800"
                                : "bg-sky-100 text-[#0369A1]"
                        }`}
                      >
                        {rep.status}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {formatISTDateTime(rep.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-sky-100 bg-[#F4F8FC] p-2.5 text-[11px] sm:grid-cols-4">
                    <div>
                      <div className="text-slate-500">Severity</div>
                      <div className="font-mono font-bold text-[#0B2545]">
                        {rep.severity} / 5
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Water Depth</div>
                      <div className="font-bold capitalize text-[#0B2545]">
                        {rep.estimated_depth}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Detected Cause</div>
                      <div className="font-bold capitalize text-[#0B2545]">
                        {rep.detected_cause.replace(/_/g, " ")}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">AI Confidence</div>
                      <div className="font-mono font-bold text-[#0284C7]">
                        {Math.round(rep.confidence_score * 100)}%
                      </div>
                    </div>
                  </div>

                  <p className="mt-2.5 leading-relaxed text-slate-700">
                    {rep.ai_summary}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span>
                      {rep.drain_code
                        ? `Matched: ${rep.drain_code} (${Math.round(rep.distance_to_drain_m ?? 0)}m)`
                        : "Unmapped Area (>300m from cataloged drain)"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onFocusLocation(rep.lat, rep.lng)}
                      className="font-semibold text-[#0284C7] hover:underline"
                    >
                      Locate Pin →
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
