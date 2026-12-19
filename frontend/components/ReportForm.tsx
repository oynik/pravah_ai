"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import AiUploadProgressBar from "@/components/AiUploadProgressBar";
import { submitCitizenReport, type UploadProgressState } from "@/lib/api";
import { broadcastLiveSync } from "@/lib/liveSync";
import type { DrainRiskItem, ReportSubmitResponse } from "@/lib/types";

const PinPickerMap = dynamic(() => import("@/components/PinPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-52 items-center justify-center rounded-xl border border-slate-200 bg-[#F8FBFF] text-xs text-slate-400">
      Loading map...
    </div>
  ),
});

interface ReportFormProps {
  drains: DrainRiskItem[];
  onSubmitted: (res: ReportSubmitResponse) => void;
  onTrackTicket: (ticketCode: string) => void;
}

export default function ReportForm({
  drains,
  onSubmitted,
  onTrackTicket,
}: ReportFormProps) {
  const [lat, setLat] = useState(19.2354);
  const [lng, setLng] = useState(73.1298);
  const [locationLocked, setLocationLocked] = useState(false);
  const [gpsStatus, setGpsStatus] = useState("Tap below to detect your location");
  const [showMapAdjust, setShowMapAdjust] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ReportSubmitResponse | null>(null);

  const handleFileChange = (selected: File | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selected);
    setPreviewUrl(selected ? URL.createObjectURL(selected) : null);
    setResult(null);
    setErrorMsg(null);
  };

  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("Location not available — adjust pin on map instead.");
      setShowMapAdjust(true);
      return;
    }
    setGpsStatus("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setLocationLocked(true);
        setGpsStatus(`Location found (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus("Location permission blocked — tap 'Adjust on map' below.");
        setShowMapAdjust(true);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setErrorMsg("Please take or upload a photo first.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setUploadProgress({
      percent: 5,
      phase: "uploading",
      statusText: "Uploading photo...",
    });
    try {
      const res = await submitCitizenReport(file, lat, lng, (state) => {
        setUploadProgress(state);
      });
      setResult(res);
      broadcastLiveSync("report_submitted", { ticketCode: res.ticket_code });
      onSubmitted(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not send report. Please retry."
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]"
      >
        {/* Step 1: One-Button Location */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-[#0284C7]">
              Step 1 • Your Location
            </span>
            <button
              type="button"
              onClick={() => setShowMapAdjust((v) => !v)}
              className="text-xs font-semibold text-[#0284C7] hover:underline"
            >
              {showMapAdjust ? "Hide Map" : "Adjust on Map"}
            </button>
          </div>

          <button
            type="button"
            onClick={handleUseGps}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-[#EAF3FF] px-4 py-2.5 text-sm font-bold text-[#0B2545] transition hover:bg-sky-100"
          >
            <span>{locationLocked ? "✓ Update My Location" : "📍 Get My Location"}</span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FBFF] px-3.5 py-2 text-xs">
            <span className={locationLocked ? "font-semibold text-emerald-700" : "text-slate-500"}>
              {gpsStatus}
            </span>
            <span className="font-mono text-[11px] font-semibold text-[#0B2545]">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </span>
          </div>

          {showMapAdjust && (
            <div className="pt-1">
              <PinPickerMap
                lat={lat}
                lng={lng}
                onChange={(newLat, newLng) => {
                  setLat(newLat);
                  setLng(newLng);
                  setLocationLocked(true);
                  setGpsStatus("Custom map pin selected");
                }}
                drains={drains}
              />
            </div>
          )}
        </div>

        <hr className="border-slate-100" />

        {/* Step 2: Upload Photo */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wide text-[#0284C7]">
            Step 2 • Flood Photo
          </div>

          <label className="flex min-h-[110px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sky-300 bg-[#F4F8FC] p-4 text-center transition hover:border-[#0284C7]">
            <span className="text-sm font-bold text-[#0B2545]">
              {file ? file.name : "📷 Tap to Take Photo or Upload"}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              AI checks flooding automatically (JPG / PNG)
            </span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          {previewUrl && (
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-[#F8FBFF]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Selected photo"
                className="max-h-56 w-full object-contain"
              />
              {submitting && (
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-[#0B2545]/25 p-2.5">
                  <div className="rounded-lg bg-[#0B2545]/90 px-3 py-1.5 text-[11px] font-semibold text-sky-100">
                    AI checking flooding &amp; depth...
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {submitting && uploadProgress && (
          <AiUploadProgressBar progress={uploadProgress} mode="citizen" />
        )}

        <button
          type="submit"
          disabled={submitting || !file}
          className="min-h-[50px] w-full rounded-full bg-[#0B2545] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#0284C7] disabled:opacity-50"
        >
          {submitting ? "Checking Photo..." : "Submit Flood Report"}
        </button>
      </form>

      {/* Simple Result Card */}
      {result && (
        <div
          className={`rounded-2xl border p-4 shadow-2xs ${
            result.verdict.is_valid
              ? "border-emerald-200 bg-emerald-50/80"
              : "border-rose-200 bg-rose-50/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                result.verdict.is_valid
                  ? "bg-emerald-600 text-white"
                  : "bg-[#DC2626] text-white"
              }`}
            >
              {result.verdict.is_valid ? "✓ Report Accepted" : "✕ Photo Rejected"}
            </span>
            <span className="font-mono text-xs font-bold text-[#0B2545]">
              {result.ticket_code}
            </span>
          </div>

          <p className="mt-2.5 text-sm font-medium text-[#0B2545]">
            {result.verdict.ai_summary}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Water level:{" "}
              <strong className="capitalize text-[#0B2545]">
                {result.verdict.estimated_depth}
              </strong>
            </span>
            <span>
              Nearest Drain:{" "}
              <strong className="text-[#0B2545]">
                {result.drain_name || "Unmapped Spot"}
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => onTrackTicket(result.ticket_code)}
            className="mt-3 min-h-[44px] w-full rounded-full bg-[#0B2545] px-4 py-2 text-xs font-bold text-white hover:bg-[#0284C7]"
          >
            Track Status ({result.ticket_code}) →
          </button>
        </div>
      )}
    </div>
  );
}
