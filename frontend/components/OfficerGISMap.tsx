"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { formatISTDateTime } from "@/lib/format";
import type { DrainRiskItem, HotspotCluster, ReportItem } from "@/lib/types";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface OfficerGISMapProps {
  drains: DrainRiskItem[];
  clusters: HotspotCluster[];
  reports?: ReportItem[];
  effectiveRainfallMmHr?: number;
  selectedDrainId: string | null;
  focusLocation?: { lat: number; lng: number } | null;
  onSelectDrain: (drainId: string) => void;
}

const KDMC_CENTER: [number, number] = [19.2335, 73.1165];

export default function OfficerGISMap({
  drains,
  clusters,
  reports = [],
  effectiveRainfallMmHr = 0,
  selectedDrainId,
  focusLocation = null,
  onSelectDrain,
}: OfficerGISMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const heatLayerRef = useRef<L.LayerGroup | null>(null);
  const hotspotLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const citizenLayerRef = useRef<L.LayerGroup | null>(null);

  const [showPins, setShowPins] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);
  const [showCitizenPins, setShowCitizenPins] = useState(true);

  // Keep latest callback ref so Leaflet click handlers never go stale
  const onSelectRef = useRef(onSelectDrain);
  useEffect(() => {
    onSelectRef.current = onSelectDrain;
  }, [onSelectDrain]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: KDMC_CENTER,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    heatLayerRef.current = L.layerGroup().addTo(map);
    hotspotLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    citizenLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      heatLayerRef.current = null;
      hotspotLayerRef.current = null;
      markerLayerRef.current = null;
      citizenLayerRef.current = null;
    };
  }, []);

  // Pan & zoom smoothly when officer clicks an Unmapped/Citizen feed item
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusLocation) return;
    map.setView([focusLocation.lat, focusLocation.lng], 16, { animate: true });
  }, [focusLocation]);

  // Re-render GIS overlays whenever drains, hotspots, reports, selection, or layer toggles update
  useEffect(() => {
    const heatGroup = heatLayerRef.current;
    const hotspotGroup = hotspotLayerRef.current;
    const markerGroup = markerLayerRef.current;
    const citizenGroup = citizenLayerRef.current;
    if (!heatGroup || !hotspotGroup || !markerGroup || !citizenGroup) return;

    heatGroup.clearLayers();
    hotspotGroup.clearLayers();
    markerGroup.clearLayers();
    citizenGroup.clearLayers();

    if (showHeatmap) {
      for (const drain of drains) {
        if (drain.risk_score < 20) continue;
        const heatRadius = 110 + drain.risk_score * 2.2;
        const heatColor =
          drain.risk_score >= 75
            ? "#DC2626"
            : drain.risk_score >= 45
              ? "#F59E0B"
              : "#10B981";
        L.circle([drain.lat, drain.lng], {
          radius: heatRadius,
          stroke: false,
          fillColor: heatColor,
          fillOpacity: Math.min(0.28, 0.08 + (drain.risk_score / 100) * 0.2),
          interactive: false,
        }).addTo(heatGroup);
      }
    }

    if (showHotspots) {
      for (const cluster of clusters) {
        const ring = L.circle([cluster.center_lat, cluster.center_lng], {
          radius: cluster.radius_m,
          color: "#B91C1C",
          weight: 2,
          dashArray: "6 5",
          fillColor: "#EF4444",
          fillOpacity: 0.09,
        });
        ring.bindTooltip(
          `<div style="font-size:12px;">
            <strong>Chronic Hotspot #${cluster.cluster_id + 1}</strong><br/>
            Incidents: <b>${cluster.incident_count}</b> • Radius: ${cluster.radius_m}m<br/>
            Cause: ${cluster.dominant_cause.replace(/_/g, " ")}
          </div>`,
          { sticky: true }
        );
        ring.addTo(hotspotGroup);
      }
    }

    if (showPins) {
      const rainSurge = effectiveRainfallMmHr >= 20;
      for (const drain of drains) {
        const isSelected = drain.id === selectedDrainId;
        const isEscalated = drain.priority_tier === "CRITICAL" || drain.priority_tier === "HIGH";
        const radius =
          drain.priority_tier === "CRITICAL"
            ? 9.5
            : drain.priority_tier === "HIGH"
              ? 8
              : 6;

        // Highlight priority zones visually with an outer surge halo when rainfall increases
        if (isEscalated && (rainSurge || drain.priority_tier === "CRITICAL")) {
          const halo = L.circle([drain.lat, drain.lng], {
            radius: drain.priority_tier === "CRITICAL" ? 190 : 140,
            color: drain.priority_tier === "CRITICAL" ? "#DC2626" : "#D97706",
            weight: rainSurge ? 2.2 : 1.4,
            fillColor: drain.priority_tier === "CRITICAL" ? "#FCA5A5" : "#FCD34D",
            fillOpacity: rainSurge ? 0.22 : 0.12,
            interactive: false,
          });
          halo.addTo(markerGroup);
        }

        const marker = L.circleMarker([drain.lat, drain.lng], {
          radius: isSelected ? radius + 3 : radius,
          color: isSelected ? "#0B2545" : "#FFFFFF",
          weight: isSelected ? 3 : 1.75,
          fillColor: drain.map_color,
          fillOpacity: 0.96,
        });

        marker.bindTooltip(
          `<div style="font-size:12px; line-height:1.35;">
            <strong>${drain.code}</strong> — ${drain.name}<br/>
            MPI: <b>${drain.mpi_score}</b> (${drain.priority_tier}) • Risk: ${drain.risk_score}<br/>
            ${drain.top_factor}
          </div>`,
          { direction: "top", offset: [0, -6] }
        );

        marker.on("click", () => {
          onSelectRef.current(drain.id);
        });
        marker.addTo(markerGroup);
      }
    }

    if (showCitizenPins) {
      const activeReports = reports.filter(
        (r) => r.is_valid && r.status !== "cleared"
      );
      for (const rep of activeReports) {
        const isUnmapped = rep.is_unmapped_zone || !rep.drain_id;
        const pinColor = isUnmapped ? "#7C3AED" : "#0284C7";
        const pin = L.circleMarker([rep.lat, rep.lng], {
          radius: isUnmapped ? 8 : 6.5,
          color: "#FFFFFF",
          weight: 2,
          fillColor: pinColor,
          fillOpacity: 0.95,
        });

        const distLabel =
          rep.distance_to_drain_m !== null
            ? `${Math.round(rep.distance_to_drain_m)}m from nearest drain`
            : "Unmapped Zone";

        const timeLabel = escapeHtml(formatISTDateTime(rep.created_at));
        const safeTicket = escapeHtml(rep.ticket_code);
        const safeSummary = escapeHtml(rep.ai_summary);
        const safeZone = escapeHtml(
          isUnmapped ? "Unmapped Zone Alert" : (rep.drain_code ?? "Citizen Report")
        );

        pin.bindTooltip(
          `<div style="font-size:11px;">
            <strong>${safeTicket}</strong> • ${safeZone}<br/>
            ${timeLabel} • Click pin to view photo
          </div>`,
          { direction: "top", offset: [0, -6] }
        );

        pin.bindPopup(
          `<div style="width:240px; font-size:12px; line-height:1.35;">
            <img src="${escapeHtml(rep.image_url)}" alt="${safeTicket}" style="width:100%; height:130px; object-fit:cover; border-radius:8px; margin-bottom:6px; border:1px solid #E2E8F0;" />
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <strong style="font-family:monospace; color:#0F172A;">${safeTicket}</strong>
              <span style="font-size:10px; font-weight:700; color:#7C3AED;">${safeZone}</span>
            </div>
            <div style="font-size:11px; color:#64748B; margin-top:2px;">${timeLabel}</div>
            <div style="margin-top:4px; font-weight:600;">Severity: ${rep.severity}/5 (${escapeHtml(rep.estimated_depth)}) • ${distLabel}</div>
            <div style="margin-top:3px; color:#334155;">${safeSummary}</div>
          </div>`,
          { maxWidth: 265 }
        );

        if (rep.drain_id) {
          const did = rep.drain_id;
          pin.on("click", () => {
            onSelectRef.current(did);
          });
        }
        pin.addTo(citizenGroup);
      }
    }
  }, [
    drains,
    clusters,
    reports,
    selectedDrainId,
    effectiveRainfallMmHr,
    showPins,
    showHeatmap,
    showHotspots,
    showCitizenPins,
  ]);

  const selectedDrain = drains.find((d) => d.id === selectedDrainId) ?? null;
  const criticalCount = drains.filter((d) => d.priority_tier === "CRITICAL").length;
  const rainSurge = effectiveRainfallMmHr >= 20;

  return (
    <div className="flex h-full min-h-[480px] flex-col rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
      {/* Minimal Map Card Header matching mockup */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-2">
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-4 w-4 shrink-0 text-[#0B2545]"
          >
            <path
              fillRule="evenodd"
              d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z"
              clipRule="evenodd"
            />
          </svg>
          <span className="truncate text-sm font-bold text-[#0B2545]">
            {selectedDrain
              ? `${selectedDrain.name}, ${selectedDrain.ward.split(" - ")[1] ?? selectedDrain.ward}`
              : "KDMC Ward A–E Drainage GIS"}
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${
            rainSurge || criticalCount > 0
              ? "bg-amber-50 text-amber-800"
              : "bg-emerald-50 text-emerald-700"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              rainSurge || criticalCount > 0 ? "bg-amber-500" : "bg-emerald-500"
            }`}
          />
          {rainSurge
            ? `Surge: ${Math.round(effectiveRainfallMmHr)} mm/hr`
            : criticalCount > 0
              ? `${criticalCount} Critical Zone${criticalCount > 1 ? "s" : ""}`
              : "Flow OK"}
        </span>
      </div>

      {/* Interactive Leaflet Map Viewport */}
      <div className="relative min-h-[410px] flex-1 overflow-hidden rounded-xl border border-slate-100">
        <div ref={containerRef} className="h-full w-full min-h-[410px]" />

        {/* Top-Right Compact Layer Controls */}
        <div className="absolute right-2.5 top-2.5 z-[400] flex flex-wrap gap-1 rounded-full border border-slate-200/80 bg-white/95 p-1 shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => setShowPins((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              showPins
                ? "bg-[#0B2545] text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Pins
          </button>
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              showHeatmap
                ? "bg-amber-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Heat
          </button>
          <button
            type="button"
            onClick={() => setShowHotspots((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              showHotspots
                ? "bg-rose-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Rings ({clusters.length})
          </button>
          <button
            type="button"
            onClick={() => setShowCitizenPins((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
              showCitizenPins
                ? "bg-[#0284C7] text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Reports ({reports.filter((r) => r.is_valid && r.status !== "cleared").length})
          </button>
        </div>

        {/* Bottom-Left Subtle Legend */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center gap-2.5 rounded-full border border-slate-200/80 bg-white/95 px-3 py-1.5 text-[10px] font-medium text-slate-600 shadow-sm backdrop-blur">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" />
            High
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#059669]" />
            Routine
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
            Unmapped
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full border border-dashed border-red-700 bg-red-500/20" />
            Hotspot
          </span>
        </div>
      </div>
    </div>
  );
}
