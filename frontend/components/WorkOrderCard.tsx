"use client";

import { useState } from "react";
import SafePhoto from "@/components/SafePhoto";
import { ApiError, resolveMaintenanceDrain, startMaintenanceTask } from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import type {
  CleanupVerdict,
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
} from "@/lib/types";

interface WorkOrderCardProps {
  item: MaintenancePriorityItem;
  rank: number;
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
      ? "border-l-[#DC2626] bg-red-50/20"
      : drain.priority_tier === "HIGH"
        ? "border-l-[#D97706] bg-amber-50/20"
        : "border-l-[#059669] bg-white";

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
    try {
      const res = await resolveMaintenanceDrain(
        drain.id,
        proofFile,
        notes,
        workerCoords.lat,
        workerCoords.lng,
        task_id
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
    }
  };

  return (
    <article
      className={`rounded-2xl border border-slate-200 border-l-4 ${tierStyle} bg-white p-4 shadow-xs`}
    >
      {/* Top Row: Rank, Code, Ticket Badge, MPI */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-slate-400">
              #{rank}
            </span>
            <span className="font-mono text-xs font-semibold text-slate-600">
              {drain.code}
            </span>
            {ticket_code && (
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-violet-900">
                Ticket: {ticket_code}
              </span>
            )}
            {assigned_crew && (
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                {assigned_crew} ({task_status})
              </span>
            )}
          </div>
          <h3 className="mt-1 text-base font-bold text-[#0F172A]">{drain.name}</h3>
          <p className="text-xs text-slate-500">
            {drain.ward}
            {report_created_at && ` • Reported ${formatISTDateTime(report_created_at)}`}
          </p>
        </div>

        <div className="text-right">
          <div
            className="font-mono text-2xl font-extrabold leading-none"
            style={{ color: drain.map_color }}
          >
            {drain.mpi_score}
          </div>
          <div className="mt-0.5 text-[10px] font-bold uppercase text-slate-500">
            MPI • {drain.priority_tier}
          </div>
        </div>
      </div>

      {/* Required Equipment + Silt Info */}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white">
          Gear: {required_equipment}
        </span>
        <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono font-semibold text-slate-700">
          Silt: {drain.silt_level_pct}%
        </span>
        {estimated_depth && (
          <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-semibold capitalize text-amber-800">
            Depth: {estimated_depth}
          </span>
        )}
      </div>

      <p className="mt-2 text-xs text-slate-600">
        {report_ai_summary || drain.top_factor}
      </p>

      {/* Before Photo Preview (specific citizen report photo) */}
      {before_image_url && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase text-slate-500">
            <span>Before Photo {ticket_code ? `(${ticket_code})` : "(Citizen Report)"}</span>
            <span className="font-mono font-normal">
              {targetLat.toFixed(5)}, {targetLng.toFixed(5)}
            </span>
          </div>
          <SafePhoto
            src={before_image_url}
            alt={`Before photo for ${ticket_code || drain.code}`}
            className="h-36 w-full rounded-lg object-cover bg-slate-200"
            fallbackText="Before photo unavailable"
          />
        </div>
      )}

      {/* Thumb-Friendly Actions: Navigate + Start Work */}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#0F172A] hover:bg-slate-50"
        >
          Navigate (Google Maps) ↗
        </a>

        {task_id && task_status === "assigned" ? (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleStart}
            className="min-h-[44px] rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {busyAction === "start" ? "Starting..." : "Start Work"}
          </button>
        ) : (
          <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-600">
            {task_status === "in_progress"
              ? "Crew On-Site (In Progress)"
              : "Ready for Desilting Proof"}
          </div>
        )}
      </div>

      {/* Closed-Loop Cleanup Proof Upload + IP/GPS Check + Mark Cleaned */}
      <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            On-Site Proof &amp; Verification
          </span>
          {distanceM === null ? (
            <button
              type="button"
              onClick={onRequestGps}
              className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900"
            >
              Enable GPS Check
            </button>
          ) : isNearSite ? (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
              GPS Verified: {distanceM}m from site ✓
            </span>
          ) : (
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
              Too far: {distanceM}m (Need ≤1,500m)
            </span>
          )}
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-center text-xs font-semibold text-[#0F172A] hover:border-slate-400">
          <span>
            {proofFile ? `Selected: ${proofFile.name}` : "Upload After-Cleaning Proof Photo"}
          </span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              setProofFile(e.target.files?.[0] ?? null);
              setRejectedVerdict(null);
              setErrorMsg(null);
            }}
            className="hidden"
          />
        </label>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Worker notes (e.g. Jetting done, silt bags cleared)"
          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0F172A]"
        />

        {rejectedVerdict ? (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#DC2626]">
                Vision AI Blocked Reset
              </span>
              <span className="font-mono text-[11px] font-bold">
                Blockage: {rejectedVerdict.residual_blockage_pct}%
              </span>
            </div>
            <p className="mt-1">{rejectedVerdict.ai_summary}</p>
            <p className="mt-1 text-[11px] font-semibold text-rose-700">
              {!rejectedVerdict.is_valid_drain_scene
                ? "Garbage/non-drain image detected. Upload an actual photo of the cleared drain."
                : "Drain still appears blocked. Complete cleaning and upload a clear photo."}
            </p>
          </div>
        ) : (
          errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )
        )}

        <button
          type="button"
          disabled={busyAction !== null || !proofFile}
          onClick={handleResolve}
          className="min-h-[48px] w-full rounded-xl bg-[#059669] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
        >
          {busyAction === "resolve"
            ? "Verifying Location (IP + GPS) & Vision AI..."
            : ticket_code
              ? `Verify & Clear Ticket ${ticket_code}`
              : "Verify & Mark Cleaned (Reset Drain)"}
        </button>
      </div>
    </article>
  );
}
