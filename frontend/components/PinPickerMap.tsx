"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import type { DrainRiskItem } from "@/lib/types";

interface PinPickerMapProps {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  drains?: DrainRiskItem[];
}

export default function PinPickerMap({
  lat,
  lng,
  onChange,
  drains = [],
}: PinPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pinRef = useRef<L.CircleMarker | null>(null);
  const refLayerRef = useRef<L.LayerGroup | null>(null);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    refLayerRef.current = L.layerGroup().addTo(map);

    // Draggable-feeling interactive pin via standard marker or map click + custom SVG divIcon
    const pinIcon = L.divIcon({
      className: "",
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0F172A;border:3px solid #38BDF8;box-shadow:0 2px 8px rgba(0,0,0,0.35);"></div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11],
    });

    const marker = L.marker([lat, lng], {
      icon: pinIcon,
      draggable: true,
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      onChangeRef.current(
        Number(pos.lat.toFixed(6)),
        Number(pos.lng.toFixed(6))
      );
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      onChangeRef.current(
        Number(e.latlng.lat.toFixed(6)),
        Number(e.latlng.lng.toFixed(6))
      );
    });

    pinRef.current = marker as unknown as L.CircleMarker;
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      pinRef.current = null;
      refLayerRef.current = null;
    };
    // Initial mount only; subsequent lat/lng updates handled by effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const marker = pinRef.current as unknown as L.Marker | null;
    const map = mapRef.current;
    if (marker && map) {
      const cur = marker.getLatLng();
      if (Math.abs(cur.lat - lat) > 1e-6 || Math.abs(cur.lng - lng) > 1e-6) {
        marker.setLatLng([lat, lng]);
        map.panTo([lat, lng], { animate: true });
      }
    }
  }, [lat, lng]);

  useEffect(() => {
    const layer = refLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const d of drains) {
      L.circleMarker([d.lat, d.lng], {
        radius: 4,
        color: "#FFFFFF",
        weight: 1,
        fillColor: "#64748B",
        fillOpacity: 0.7,
        interactive: false,
      }).addTo(layer);
    }
  }, [drains]);

  return (
    <div className="relative h-64 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[400] rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow">
        Tap map or drag pin to exact waterlogging spot
      </div>
    </div>
  );
}
