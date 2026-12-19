"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import AiUploadProgressBar from "@/components/AiUploadProgressBar";
import { submitCitizenReport, type UploadProgressState } from "@/lib/api";
import type { DrainRiskItem, ReportSubmitResponse } from "@/lib/types";

const PinPickerMap = dynamic(() => import("@/components/PinPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
      Loading location picker map...
    </div>
  ),
});

interface ReportFormProps {
  drains: DrainRiskItem[];
  onSubmitted: (res: ReportSubmitResponse) => void;
  onTrackTicket: (ticketCode: string) => void;
}

const LOCATION_PRESETS = [
  { label: "Kalyan Stn Underpass", lat: 19.2354, lng: 73.1298 },
  { label: "Manpada Underpass", lat: 19.2145, lng: 73.0992 },
  { label: "Unmapped (>300m)", lat: 19.275, lng: 73.185 },
];

export default function ReportForm({
  drains,
  onSubmitted,
  onTrackTicket,
}: ReportFormProps) {
  const [lat, setLat] = useState(19.2354);
  const [lng, setLng] = useState(73.1298);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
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
    if (!navigator.geolocation) {
      setGpsStatus("Geolocation is not supported on this browser.");
      return;
    }
    setGpsStatus("Fetching GPS...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsStatus(`GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus("GPS permission denied — tap map or pick a spot below.");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setErrorMsg("Please capture or upload a photo first.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setUploadProgress({
      percent: 5,
      phase: "uploading",
      statusText: "Preparing photo for AI verification...",
    });
    try {
      const res = await submitCitizenReport(file, lat, lng, (state) => {
        setUploadProgress(state);
      });
      setResult(res);
      onSubmitted(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to submit report"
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
        className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)] sm:p-5"
      >
        <div>
          <h2 className="text-base font-bold text-[#0B2545]">
            1. Upload Waterlogging Photo
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Gemini Vision AI automatically filters spam/non-flood photos and grades depth severity.
          </p>
          <label className="mt-3 flex min-h-[52px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-sky-300 bg-[#F4F8FC] p-4 text-center transition hover:border-[#0284C7]">
            <span className="text-xs font-semibold text-[#0B2545]">
              {file ? file.name : "Tap to Take Photo or Choose Image"}
            </span>
            <span className="mt-0.5 text-[11px] text-slate-500">
              JPG, PNG, or WebP (max 10 MB)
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
            <div className="relative mt-3 overflow-hidden rounded-xl border border-sky-200 bg-[#F4F8FC]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Selected flood preview"
                className="max-h-52 w-full object-contain"
              />
              {submitting && (
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-[#0B2545]/25 p-2.5">
                  <div className="rounded-lg bg-[#0B2545]/90 px-3 py-1.5 text-[11px] font-semibold text-sky-100">
                    Gemini Vision AI inspecting road flooding &amp; blockage severity...
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F172A]">
              2. Pin Location
            </h2>
            <button
              type="button"
              onClick={handleUseGps}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
            >
              Use My GPS
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {LOCATION_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setLat(p.lat);
                  setLng(p.lng);
                  setGpsStatus(`Selected ${p.label}`);
                }}
                className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="mt-2.5">
            <PinPickerMap
              lat={lat}
              lng={lng}
              onChange={(newLat, newLng) => {
                setLat(newLat);
                setLng(newLng);
              }}
              drains={drains}
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-mono">
              GPS: {lat.toFixed(6)}, {lng.toFixed(6)}
            </span>
            {gpsStatus && <span>{gpsStatus}</span>}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {submitting && uploadProgress && (
          <AiUploadProgressBar progress={uploadProgress} mode="citizen" />
        )}

        <button
          type="submit"
          disabled={submitting || !file}
          className="min-h-[48px] w-full rounded-xl bg-[#0B2545] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#0284C7] disabled:opacity-50"
        >
          {submitting
            ? "Uploading & Verifying with Gemini Vision AI..."
            : "Submit Report for AI Verification"}
        </button>
      </form>

      {/* Instant Vision AI Verdict Card */}
      {result && (
        <div
          className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${
            result.verdict.is_valid
              ? "border-emerald-200 bg-emerald-50/70"
              : "border-rose-200 bg-rose-50/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
                result.verdict.is_valid
                  ? "bg-emerald-600 text-white"
                  : "bg-[#DC2626] text-white"
              }`}
            >
              {result.verdict.is_valid
                ? "Vision AI: Verified Flood Report"
                : "Vision AI: Rejected (Spam Filtered)"}
            </span>
            <span className="font-mono text-xs font-bold text-[#0F172A]">
              {result.ticket_code}
            </span>
          </div>

          <p className="mt-2.5 text-sm font-medium text-[#0F172A]">
            {result.verdict.ai_summary}
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-white p-2">
              <div className="text-slate-500">Severity</div>
              <div className="font-mono font-bold text-[#0F172A]">
                {result.verdict.severity} / 5
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-slate-500">Est. Depth</div>
              <div className="font-bold capitalize text-[#0F172A]">
                {result.verdict.estimated_depth}
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-slate-500">Confidence</div>
              <div className="font-mono font-bold text-[#0F172A]">
                {Math.round(result.verdict.confidence_score * 100)}%
              </div>
            </div>
            <div className="rounded-lg bg-white p-2">
              <div className="text-slate-500">Nearest Drain</div>
              <div className="font-mono font-bold text-[#0F172A]">
                {result.drain_code
                  ? `${result.drain_code} (${result.distance_to_drain_m}m)`
                  : result.verdict.is_valid
                    ? "Unmapped (>300m)"
                    : "Blocked"}
              </div>
            </div>
          </div>

          {result.is_unmapped_zone && result.verdict.is_valid && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              Unmapped Zone Alert: Location is {result.distance_to_drain_m}m from the nearest KDMC drain (&gt;300m). Logged for survey!
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onTrackTicket(result.ticket_code)}
              className="min-h-[40px] rounded-full bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0284C7]"
            >
              Track Ticket {result.ticket_code} →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
