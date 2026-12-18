"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { DrainRiskItem, HotspotCluster } from "@/lib/types";

interface OfficerGISMapProps {
  drains: DrainRiskItem[];
  clusters: HotspotCluster[];
  selectedDrainId: string | null;
  onSelectDrain: (drainId: string) => void;
}

const KDMC_CENTER: [number, number] = [19.2335, 73.1165];

export default function OfficerGISMap({
  drains,
  clusters,
  selectedDrainId,
  onSelectDrain,
}: OfficerGISMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const heatLayerRef = useRef<L.LayerGroup | null>(null);
  const hotspotLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);

  const [showPins, setShowPins] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);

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
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      heatLayerRef.current = null;
      hotspotLayerRef.current = null;
      markerLayerRef.current = null;
    };
  }, []);

  // Re-render GIS overlays whenever drains, hotspots, selection, or layer toggles update
  useEffect(() => {
    const heatGroup = heatLayerRef.current;
    const hotspotGroup = hotspotLayerRef.current;
    const markerGroup = markerLayerRef.current;
    if (!heatGroup || !hotspotGroup || !markerGroup) return;

    heatGroup.clearLayers();
    hotspotGroup.clearLayers();
    markerGroup.clearLayers();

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
      for (const drain of drains) {
        const isSelected = drain.id === selectedDrainId;
        const radius =
          drain.priority_tier === "CRITICAL"
            ? 9
            : drain.priority_tier === "HIGH"
              ? 7.5
              : 6;

        const marker = L.circleMarker([drain.lat, drain.lng], {
          radius: isSelected ? radius + 3 : radius,
          color: isSelected ? "#0F172A" : "#FFFFFF",
          weight: isSelected ? 3 : 1.75,
          fillColor: drain.map_color,
          fillOpacity: 0.95,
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
  }, [drains, clusters, selectedDrainId, showPins, showHeatmap, showHotspots]);

  return (
    <div className="relative h-full min-h-[460px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div ref={containerRef} className="h-full w-full min-h-[460px]" />

      {/* Top-Right Layer Controls */}
      <div className="absolute right-3 top-3 z-[400] flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-md backdrop-blur">
        <button
          type="button"
          onClick={() => setShowPins((v) => !v)}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            showPins
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          Drain Pins
        </button>
        <button
          type="button"
          onClick={() => setShowHeatmap((v) => !v)}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            showHeatmap
              ? "bg-amber-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          Risk Heatmap
        </button>
        <button
          type="button"
          onClick={() => setShowHotspots((v) => !v)}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            showHotspots
              ? "bg-red-700 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          DBSCAN Rings ({clusters.length})
        </button>
      </div>

      {/* Bottom-Left Map Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] font-medium text-slate-700 shadow-md backdrop-blur">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
          Critical (≥80)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
          High (55–79)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" />
          Routine (&lt;55)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-red-700 bg-red-500/20" />
          DBSCAN Chronic Ring
        </span>
      </div>
    </div>
  );
}
