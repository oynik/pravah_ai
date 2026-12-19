"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AiUploadProgressBar from "@/components/AiUploadProgressBar";
import SafePhoto from "@/components/SafePhoto";
import {
  ApiError,
  resolveMaintenanceDrain,
  startMaintenanceTask,
  type UploadProgressState,
} from "@/lib/api";
import { formatISTDateTime } from "@/lib/format";
import { broadcastLiveSync } from "@/lib/liveSync";
import type {
  CleanupVerdict,
  MaintenancePriorityItem,
  MaintenanceResolveResponse,
} from "@/lib/types";

interface WorkOrderCardProps {
  item: MaintenancePriorityItem;
  rank: number;
  isTodayTask?: boolean;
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
  isTodayTask = false,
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
    report_ai_summary,
  } = item;

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [busyAction, setBusyAction] = useState<"start" | "resolve" | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rejectedVerdict, setRejectedVerdict] = useState<CleanupVerdict | null>(null);

  const cameraFallbackRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectProofFile = (selected: File | null) => {
    setProofFile(selected);
    setPreviewUrl(selected ? URL.createObjectURL(selected) : null);
    setErrorMsg(null);
    setRejectedVerdict(null);
    setCameraError(null);
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      cameraFallbackRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError("Opening device camera picker instead...");
      cameraFallbackRef.current?.click();
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError("Camera still warming up — try clicking again or use Upload Photo.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const captured = new File([blob], `cleanup_${drain.code}_${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        handleSelectProofFile(captured);
        stopCameraStream();
      },
      "image/jpeg",
      0.92
    );
  };

  const targetLat = report_lat ?? drain.lat;
  const targetLng = report_lng ?? drain.lng;
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${targetLat},${targetLng}`;

  const distanceM = workerCoords
    ? Math.round(haversineMeters(workerCoords.lat, workerCoords.lng, targetLat, targetLng))
    : null;
  const isNearSite = distanceM !== null && distanceM <= 1500;

  const lastSiltDate = drain.last_silt_logged_at || drain.last_cleaned_at;
  const currentSiltPct = drain.last_silt_after_pct ?? drain.silt_level_pct;

  const statusPill =
    task_status === "in_progress"
      ? { label: "Working Now", cls: "bg-sky-100 text-[#0369A1]" }
      : task_status === "assigned"
        ? isTodayTask
          ? { label: "Today's Task", cls: "bg-[#0284C7] text-white" }
          : { label: "Pending Task", cls: "bg-amber-100 text-amber-900" }
        : { label: "Unassigned Area", cls: "bg-slate-100 text-slate-700" };

  const handleStart = async () => {
    if (!task_id) return;
    setBusyAction("start");
    setErrorMsg(null);
    try {
      await startMaintenanceTask(task_id);
      broadcastLiveSync("work_started", { ticketCode: ticket_code ?? undefined });
      onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not start task");
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolve = async () => {
    if (!proofFile) {
      setErrorMsg("Please click a camera photo or upload a gallery photo of the clean drain first.");
      return;
    }
    if (!workerCoords) {
      setErrorMsg("Please turn on your Location so we know you are at the spot.");
      onRequestGps();
      return;
    }
    setBusyAction("resolve");
    setErrorMsg(null);
    setRejectedVerdict(null);
    setUploadProgress({
      percent: 5,
      phase: "uploading",
      statusText: "Uploading clean photo...",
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
      handleSelectProofFile(null);
      setNotes("");
      broadcastLiveSync("task_resolved", { ticketCode: ticket_code ?? undefined });
      onUpdated(res);
    } catch (err) {
      if (err instanceof ApiError && err.verdict) {
        setRejectedVerdict(err.verdict);
      }
      setErrorMsg(err instanceof Error ? err.message : "Upload failed. Please try again.");
    } finally {
      setBusyAction(null);
      setUploadProgress(null);
    }
  };

  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
      {/* Header: Clear Status & Spot Name */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#EAF3FF] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0B2545]">
              Task #{rank}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPill.cls}`}>
              {statusPill.label}
            </span>
            {ticket_code && (
              <span className="rounded-full bg-[#0B2545] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                {ticket_code}
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-base font-bold text-[#0B2545]">{drain.name}</h3>
          <p className="text-xs text-slate-500">
            {drain.ward}
            {taskAssignedAt
              ? ` • Given ${formatISTDateTime(taskAssignedAt)}`
              : report_created_at
                ? ` • Reported ${formatISTDateTime(report_created_at)}`
                : ""}
          </p>
          {assigned_crew && (
            <p className="mt-0.5 text-[11px] font-semibold text-[#0284C7]">
              Team: {assigned_crew}
            </p>
          )}
        </div>
      </div>

      {/* Pipeline & Last Silt Audit Strip */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px]">
        <span className="font-mono font-bold text-[#0B2545]">
          Pipe: {drain.code}
        </span>
        <span className="text-slate-600">
          Last Silt Check:{" "}
          <strong className="text-[#0B2545]">{formatISTDateTime(lastSiltDate)}</strong>
        </span>
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
            currentSiltPct >= 50
              ? "bg-amber-100 text-amber-900"
              : "bg-emerald-100 text-emerald-800"
          }`}
        >
          Silt {currentSiltPct}%
        </span>
      </div>

      {/* Plain-Language "What To Do" Section */}
      <div className="mt-2.5 rounded-xl bg-[#F8FBFF] p-3 text-xs">
        <div className="font-bold text-[#0B2545]">What to do:</div>
        <p className="mt-0.5 text-slate-700">
          {report_ai_summary || "Clean the drain grate, clear mud and plastic, and let water flow."}
        </p>
        <div className="mt-1.5 text-[11px] text-slate-600">
          <strong>Equipment:</strong> {required_equipment}
        </div>
      </div>

      {/* Before Photo + Simple Directions & Location Check */}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {before_image_url && (
          <div className="shrink-0">
            <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">
              Problem Photo
            </div>
            <SafePhoto
              src={before_image_url}
              alt={`Before ${drain.name}`}
              className="h-16 w-20 rounded-lg border border-slate-200 object-cover bg-slate-100"
              fallbackText="Photo"
            />
          </div>
        )}

        <div className="flex flex-1 flex-col gap-2">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0B2545] hover:bg-slate-50"
          >
            🗺️ Open Maps (Go Here) ↗
          </a>
          <button
            type="button"
            onClick={onRequestGps}
            className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold ${
              !workerCoords
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : isNearSite
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {!workerCoords
              ? "📍 Tap to Check Your Location"
              : isNearSite
                ? `✓ You are at site (${distanceM}m)`
                : `Too far: ${distanceM}m (Go within 1,500m)`}
          </button>
        </div>
      </div>

      {/* Step 1: Start Work Button */}
      {task_id && task_status === "assigned" && (
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleStart}
          className="mt-3 min-h-[46px] w-full rounded-full bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0284C7] disabled:opacity-50"
        >
          {busyAction === "start" ? "Starting..." : "▶ Start Work Now"}
        </button>
      )}

      {/* Step 2: Camera Capture + Gallery Upload Box */}
      <div className="mt-3 space-y-2.5 rounded-xl border border-sky-200/80 bg-[#F4F8FC] p-3">
        <div className="text-xs font-bold text-[#0B2545]">
          Click Camera or Upload Photo After Cleaning Drain
        </div>

        {/* Dual Mobile-Friendly Buttons: Take Camera Photo vs Upload Gallery Photo */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleOpenCamera}
            disabled={busyAction !== null}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-[#0284C7] bg-white px-2.5 py-2 text-center text-xs font-bold text-[#0284C7] transition hover:bg-sky-50 disabled:opacity-50"
          >
            📷 Take Camera Photo
          </button>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-center text-xs font-bold text-[#0B2545] transition hover:border-[#0284C7]">
            <span>📁 Upload Photo</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => handleSelectProofFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>
        </div>

        {/* Hidden native camera fallback when desktop/device browser blocks WebRTC */}
        <input
          ref={cameraFallbackRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => handleSelectProofFile(e.target.files?.[0] ?? null)}
          className="hidden"
        />

        {cameraError && (
          <p className="text-[11px] font-medium text-amber-800">{cameraError}</p>
        )}

        {/* Live Camera Viewfinder */}
        {cameraOpen && (
          <div className="space-y-2 rounded-xl border border-sky-300 bg-[#0B2545] p-2.5 text-white">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="max-h-56 w-full rounded-lg bg-black object-cover"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCapturePhoto}
                className="min-h-[42px] flex-1 rounded-full bg-emerald-500 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-600"
              >
                📸 Click &amp; Save Photo
              </button>
              <button
                type="button"
                onClick={stopCameraStream}
                className="min-h-[42px] rounded-full bg-white/15 px-4 py-2 text-xs font-bold text-white hover:bg-white/25"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Selected Proof Photo Preview */}
        {previewUrl && proofFile && (
          <div className="overflow-hidden rounded-xl border border-sky-200 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Clean drain proof preview"
              className="max-h-48 w-full bg-slate-50 object-contain"
            />
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-1.5 text-[11px]">
              <span className="truncate font-semibold text-emerald-700">
                ✓ Ready: {proofFile.name}
              </span>
              <button
                type="button"
                onClick={() => handleSelectProofFile(null)}
                className="shrink-0 font-bold text-rose-600 hover:underline"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Short note (optional, e.g. plastic & silt cleared)"
          className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#0B2545]"
        />

        {errorMsg && (
          <div className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <div className="font-bold text-rose-800">{errorMsg}</div>
            {rejectedVerdict && !rejectedVerdict.is_cleaned && (
              <div className="text-[11px] text-rose-700">
                {rejectedVerdict.is_valid_drain_scene
                  ? "Drain still looks blocked. Please clean fully and upload a fresh photo."
                  : "Photo does not show the cleaned outdoor drain clearly."}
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
          className="min-h-[48px] w-full rounded-full bg-[#0284C7] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#0B2545] disabled:opacity-50"
        >
          {busyAction === "resolve"
            ? "Checking Photo & Location..."
            : "✓ Upload & Finish Work"}
        </button>
      </div>
    </article>
  );
}
