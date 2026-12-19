"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { formatISTDateTime } from "@/lib/format";
import type { DrainRiskItem, HotspotCluster, ReportItem } from "@/lib/types";

interface PublicFloodMapProps {
  drains: DrainRiskItem[];
  clusters: HotspotCluster[];
  reports?: ReportItem[];
}

const KDMC_CENTER: [number, number] = [19.2335, 73.1165];

export default function PublicFloodMap({
  drains,
  clusters,
  reports = [],
}: PublicFloodMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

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

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    for (const cluster of clusters) {
      L.circle([cluster.center_lat, cluster.center_lng], {
        radius: cluster.radius_m,
        color: "#DC2626",
        weight: 1.5,
        dashArray: "5 5",
        fillColor: "#EF4444",
        fillOpacity: 0.1,
      })
        .bindPopup(
          `<strong>Chronic Waterlogging Zone</strong><br/>${cluster.incident_count} past incidents (${cluster.dominant_cause.replace(/_/g, " ")})`
        )
        .addTo(group);
    }

    for (const d of drains) {
      const statusLabel =
        d.priority_tier === "CRITICAL"
          ? "Avoid Route — High Flood Risk"
          : d.priority_tier === "HIGH"
            ? "Caution — Possible Waterlogging"
            : "Passable — Normal Flow";

      L.circleMarker([d.lat, d.lng], {
        radius: d.priority_tier === "CRITICAL" ? 9 : 7,
        color: "#FFFFFF",
        weight: 2,
        fillColor: d.map_color,
        fillOpacity: 0.92,
      })
        .bindPopup(
          `<div style="font-size:12px;">
            <strong>${d.name}</strong><br/>
            Status: <b>${statusLabel}</b><br/>
            Ward: ${d.ward}
          </div>`
        )
        .addTo(group);
    }

    for (const rep of reports) {
      if (!rep.is_valid || rep.status === "cleared") continue;
      L.circleMarker([rep.lat, rep.lng], {
        radius: 7.5,
        color: "#FFFFFF",
        weight: 2,
        fillColor: "#7C3AED",
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<div style="width:230px; font-size:12px; line-height:1.35;">
            <img src="${rep.image_url}" alt="${rep.ticket_code}" style="width:100%; height:120px; object-fit:cover; border-radius:8px; margin-bottom:6px;" />
            <strong>${rep.ticket_code}</strong><br/>
            <span style="font-size:11px; color:#64748B;">${formatISTDateTime(rep.created_at)}</span><br/>
            Depth: <b>${rep.estimated_depth}</b> (Severity ${rep.severity}/5)<br/>
            ${rep.ai_summary}
          </div>`,
          { maxWidth: 255 }
        )
        .addTo(group);
    }
  }, [drains, clusters, reports]);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0B2545]">
              KDMC Commuter Flood Safety Map
            </h2>
            <p className="text-xs text-slate-500">
              Live road drainage risk &amp; chronic waterlogging advisories
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1 text-[#DC2626]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
              Avoid ({drains.filter((d) => d.priority_tier === "CRITICAL").length})
            </span>
            <span className="inline-flex items-center gap-1 text-[#D97706]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
              Caution ({drains.filter((d) => d.priority_tier === "HIGH").length})
            </span>
            <span className="inline-flex items-center gap-1 text-[#059669]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" />
              Clear ({drains.filter((d) => d.priority_tier === "ROUTINE").length})
            </span>
          </div>
        </div>
      </div>

      <div className="h-[440px] w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
        <div ref={containerRef} className="h-full w-full overflow-hidden rounded-xl" />
      </div>
    </div>
  );
}
