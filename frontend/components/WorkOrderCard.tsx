"use client";

import { useState } from "react";
import AiUploadProgressBar from "@/components/AiUploadProgressBar";
import SafePhoto from "@/components/SafePhoto";
import {
  ApiError,
  resolveMaintenanceDrain,
  startMaintenanceTask,
  type UploadProgressState,
} from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import type {
  CleanupVerdict,
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
} from "@/lib/types";

interface WorkOrderCardProps {
  item: MaintenancePriorityItem;
  rank: number;
  taskAssignedAt?: string | null;
  workerCoords: { lat: number; lng: number } | null;
  onRequestGps: () => void;
  onUpdated: (resolvedInfo?: MaintenanceResolveResponse) => void;
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function WorkOrderCard({
  item,
  rank,
  taskAssignedAt = null,
  workerCoords,
  onRequestGps,
  onUpdated,
}: WorkOrderCardProps) {
  const {
    drain,
    required_equipment,
    before_image_url,
    task_id,
    assigned_crew,
    task_status,
    ticket_code,
    report_lat,
    report_lng,
    report_created_at,
    estimated_depth,
    report_ai_summary,
  } = item;

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [busyAction, setBusyAction] = useState<"start" | "resolve" | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rejectedVerdict, setRejectedVerdict] = useState<CleanupVerdict | null>(null);

  const targetLat = report_lat ?? drain.lat;
  const targetLng = report_lng ?? drain.lng;
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${targetLat},${targetLng}`;

  const distanceM = workerCoords
    ? Math.round(haversineMeters(workerCoords.lat, workerCoords.lng, targetLat, targetLng))
    : null;
  const isNearSite = distanceM !== null && distanceM <= 1500;

  const tierStyle =
    drain.priority_tier === "CRITICAL"
      ? "border-l-[#DC2626]"
      : drain.priority_tier === "HIGH"
        ? "border-l-[#D97706]"
        : "border-l-[#0284C7]";

  const handleStart = async () => {
    if (!task_id) return;
    setBusyAction("start");
    setErrorMsg(null);
    try {
      await startMaintenanceTask(task_id);
      onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start work");
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolve = async () => {
    if (!proofFile) {
      setErrorMsg("Upload an after-cleaning proof photo first.");
      return;
    }
    if (!workerCoords) {
      setErrorMsg("Location access is required to verify you are near the reported site.");
      onRequestGps();
      return;
    }
    setBusyAction("resolve");
    setErrorMsg(null);
    setRejectedVerdict(null);
    setUploadProgress({
      percent: 5,
      phase: "uploading",
      statusText: "Preparing cleanup proof upload...",
    });
    try {
      const res = await resolveMaintenanceDrain(
        drain.id,
        proofFile,
        notes,
        workerCoords.lat,
        workerCoords.lng,
        task_id,
        (state) => setUploadProgress(state)
      );
      setProofFile(null);
      setNotes("");
      onUpdated(res);
    } catch (err) {
      if (err instanceof ApiError && err.verdict) {
        setRejectedVerdict(err.verdict);
      }
      setErrorMsg(err instanceof Error ? err.message : "Failed to mark cleaned");
    } finally {
      setBusyAction(null);
      setUploadProgress(null);
    }
  };

  return (
    <article
      className={`rounded-2xl border border-sky-200 border-l-4 ${tierStyle} bg-white p-4 shadow-xs`}
    >
      {/* Top Row: Rank, Code, Ticket Badge, MPI */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-[#0284C7]">
              #{rank}
            </span>
            <span className="font-mono text-xs font-semibold text-[#0B2545]">
              {drain.code}
            </span>
            {ticket_code && (
              <span className="rounded-full bg-[#0B2545] px-2.5 py-0.5 font-mono text-[11px] font-bold text-white">
                Ticket: {ticket_code}
              </span>
            )}
            {assigned_crew && (
              <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[11px] font-bold text-[#0369A1]">
                {assigned_crew} ({task_status})
              </span>
            )}
          </div>
          <h3 className="mt-1 text-base font-bold text-[#0B2545]">{drain.name}</h3>
          <p className="text-xs text-slate-500">
            {drain.ward}
            {taskAssignedAt && ` • Assigned ${formatISTDateTime(taskAssignedAt)}`}
            {!taskAssignedAt && report_created_at && ` • Reported ${formatISTDateTime(report_created_at)}`}
          </p>
        </div>

        <div className="text-right">
          <div
            className="font-mono text-2xl font-extrabold leading-none"
            style={{ color: drain.map_color }}
          >
            {drain.mpi_score}
          </div>
          <div className="mt-1 text-[10px] font-bold uppercase text-slate-500">
            {drain.priority_tier}
          </div>
        </div>
      </div>

      {/* Citizen Summary + Equipment */}
      <div className="mt-2.5 space-y-1.5 rounded-xl border border-sky-100 bg-[#F4F8FC] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-slate-500">Equipment: </span>
            <strong className="text-[#0B2545]">{required_equipment}</strong>
          </div>
          <span className="font-mono text-slate-600">
            Silt {drain.silt_level_pct}%
            {estimated_depth ? ` • Depth: ${estimated_depth}` : ""}
          </span>
        </div>
        {report_ai_summary && (
          <p className="text-[11px] text-slate-700">{report_ai_summary}</p>
        )}
      </div>

      {/* Citizen Before Photo + Navigate + GPS Proximity Verification */}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {before_image_url && (
          <SafePhoto
            src={before_image_url}
            alt={`Before cleanup ${ticket_code || drain.code}`}
            className="h-16 w-20 rounded-lg border border-sky-200 object-cover bg-slate-100"
            fallbackText="No photo"
          />
        )}
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B2545] hover:bg-sky-50"
          >
            Navigate ({targetLat.toFixed(4)}, {targetLng.toFixed(4)}) ↗
          </a>
          <button
            type="button"
            onClick={onRequestGps}
            className={`inline-flex min-h-[40px] items-center rounded-xl border px-3 py-2 text-[11px] font-bold ${
              !workerCoords
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : isNearSite
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-rose-300 bg-rose-50 text-rose-800"
            }`}
          >
            {!workerCoords
              ? "GPS Needed (Tap)"
              : isNearSite
                ? `GPS Verified: ${distanceM}m ✓`
                : `Too far: ${distanceM}m (Need ≤1,500m)`}
          </button>
        </div>
      </div>

      {/* Start Work CTA (when assigned & not yet started) */}
      {task_id && task_status === "assigned" && (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleStart}
          className="mt-3 min-h-[44px] w-full rounded-xl bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#133660] disabled:opacity-50"
        >
          {busyAction === "start" ? "Starting..." : "Start Field Work"}
        </button>
      )}

      {/* Closed-Loop After Photo Upload & Resolve Form */}
      <div className="mt-3 space-y-2 rounded-xl border border-sky-200 bg-[#F0F7FF] p-3">
        <div className="text-[11px] font-bold uppercase tracking-wide text-[#0369A1]">
          {ticket_code
            ? `Resolve Ticket ${ticket_code} (On-Site GPS + Vision Check)`
            : "Verify On-Site & Upload After-Cleaning Proof"}
        </div>

        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            setProofFile(e.target.files?.[0] ?? null);
            setErrorMsg(null);
            setRejectedVerdict(null);
          }}
          className="block w-full text-xs text-slate-600 file:mr-3 file:min-h-[38px] file:rounded-lg file:border-0 file:bg-[#0B2545] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
        />

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Worker cleanup notes (e.g. silt cleared, grate unblocked)"
          className="min-h-[40px] w-full rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs text-[#0B2545]"
        />

        {errorMsg && (
          <div className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <div className="font-semibold text-rose-800">{errorMsg}</div>
            {rejectedVerdict && (
              <div className="flex flex-wrap gap-3 text-[11px] text-rose-700">
                <span>
                  Scene check:{" "}
                  <strong>
                    {rejectedVerdict.is_valid_drain_scene ? "Valid drain" : "Fake / Non-drain photo"}
                  </strong>
                </span>
                <span>
                  Residual blockage: <strong>{rejectedVerdict.residual_blockage_pct}%</strong>
                </span>
              </div>
            )}
          </div>
        )}

        {busyAction === "resolve" && uploadProgress && (
          <AiUploadProgressBar progress={uploadProgress} mode="worker" />
        )}

        <button
          type="button"
          disabled={busyAction !== null || !proofFile}
          onClick={handleResolve}
          className="min-h-[44px] w-full rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#0369A1] disabled:opacity-50"
        >
          {busyAction === "resolve"
            ? "Verifying GPS & Gemini Cleanup Proof..."
            : ticket_code
              ? `Verify Site & Resolve ${ticket_code}`
              : "Verify Site & Mark Drain Cleaned"}
        </button>
      </div>
    </article>
  );
}
