"use client";

import { useMemo, useState } from "react";
import type { LocationSpotSummary } from "@/components/ReportDetailModal";
import { formatISTDateTime } from "@/lib/format";
import type {
  DrainRiskItem,
  MaintenanceTaskDetailItem,
  ReportItem,
} from "@/lib/types";

interface LocationStripProps {
  reports: ReportItem[];
  drains: DrainRiskItem[];
  tasks: MaintenanceTaskDetailItem[];
  selectedSpotKey: string | null;
  onSelectLocation: (spot: LocationSpotSummary) => void;
}

const SPOTS_PER_PAGE = 10;

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function LocationStrip({
  reports,
  drains,
  tasks,
  selectedSpotKey,
  onSelectLocation,
}: LocationStripProps) {
  const [filterMode, setFilterMode] = useState<"ALL" | "PENDING" | "ASSIGNED" | "CLEARED">("ALL");
  const [page, setPage] = useState(1);

  const spots = useMemo<LocationSpotSummary[]>(() => {
    const validReports = reports
      .filter((r) => r.is_valid)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const drainMap = new Map<string, DrainRiskItem>(drains.map((d) => [d.id, d]));
    const spotMap = new Map<string, LocationSpotSummary>();
    const unmappedBuckets: { lat: number; lng: number; key: string }[] = [];

    for (const rep of validReports) {
      let key: string;
      let label: string;
      let ward = "KDMC Jurisdiction";
      let lat = rep.lat;
      let lng = rep.lng;
      const drain = rep.drain_id ? drainMap.get(rep.drain_id) : undefined;

      if (drain) {
        key = `drain:${drain.id}`;
        label = drain.name;
        ward = drain.ward;
        lat = drain.lat;
        lng = drain.lng;
      } else {
        const existingBucket = unmappedBuckets.find(
          (b) => haversineM(rep.lat, rep.lng, b.lat, b.lng) <= 300
        );
        if (existingBucket) {
          key = existingBucket.key;
          label = `Reported Spot (${rep.lat.toFixed(3)}, ${rep.lng.toFixed(3)})`;
        } else {
          key = `geo:${rep.lat.toFixed(4)},${rep.lng.toFixed(4)}`;
          unmappedBuckets.push({ lat: rep.lat, lng: rep.lng, key });
          label = `Citizen Spot (${rep.lat.toFixed(3)}, ${rep.lng.toFixed(3)})`;
        }
      }

      const existing = spotMap.get(key);
      if (existing) {
        existing.reports.push(rep);
        if (rep.status === "verified") existing.pendingCount += 1;
      } else {
        spotMap.set(key, {
          spotKey: key,
          label,
          ward,
          lat,
          lng,
          drainId: drain ? drain.id : rep.drain_id,
          drainCode: drain ? drain.code : rep.drain_code ?? null,
          reports: [rep],
          tasks: [],
          latestAt: rep.created_at,
          assignedCrew: drain?.assigned_crew ?? null,
          pendingCount: rep.status === "verified" ? 1 : 0,
          activeTaskCount: 0,
          resolvedTaskCount: 0,
        });
      }
    }

    // Attach tasks to each location spot by drainId or reportId
    for (const task of tasks) {
      for (const spot of spotMap.values()) {
        const matchesDrain = spot.drainId && task.drain_id === spot.drainId;
        const matchesReport =
          task.report_id && spot.reports.some((r) => r.id === task.report_id);
        if (matchesDrain || matchesReport) {
          spot.tasks.push(task);
          if (task.status === "resolved") {
            spot.resolvedTaskCount += 1;
          } else {
            spot.activeTaskCount += 1;
            spot.assignedCrew = task.assigned_crew;
          }
          break;
        }
      }
    }

    return Array.from(spotMap.values()).sort(
      (a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime()
    );
  }, [reports, drains, tasks]);

  const filteredSpots = useMemo(() => {
    return spots.filter((s) => {
      if (filterMode === "PENDING") return s.pendingCount > 0;
      if (filterMode === "ASSIGNED") return s.activeTaskCount > 0 || Boolean(s.assignedCrew);
      if (filterMode === "CLEARED") {
        return s.pendingCount === 0 && s.activeTaskCount === 0 && s.reports.every((r) => r.status === "cleared");
      }
      return true;
    });
  }, [spots, filterMode]);

  const totalPages = Math.max(1, Math.ceil(filteredSpots.length / SPOTS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleSpots = filteredSpots.slice(
    (safePage - 1) * SPOTS_PER_PAGE,
    safePage * SPOTS_PER_PAGE
  );

  if (spots.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_2px_12px_rgba(11,37,69,0.03)]">
      <div className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#0B2545]">
              Reported Locations
            </span>
            <span className="rounded-full bg-[#EAF3FF] px-2.5 py-0.5 text-[10px] font-bold text-[#0284C7]">
              {spots.length} Active Spot{spots.length === 1 ? "" : "s"}
            </span>
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              Click any location to zoom map &amp; open assigned report
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ["ALL", `All (${spots.length})`],
                ["PENDING", `Pending (${spots.filter((s) => s.pendingCount > 0).length})`],
                [
                  "ASSIGNED",
                  `Assigned (${spots.filter((s) => s.activeTaskCount > 0 || Boolean(s.assignedCrew)).length})`,
                ],
                [
                  "CLEARED",
                  `Cleared (${spots.filter((s) => s.pendingCount === 0 && s.activeTaskCount === 0 && s.reports.every((r) => r.status === "cleared")).length})`,
                ],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilterMode(key);
                  setPage(1);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  filterMode === key
                    ? "bg-[#0B2545] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-[#0B2545]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {visibleSpots.map((spot) => {
            const isSelected = selectedSpotKey === spot.spotKey;
            const allCleared =
              spot.pendingCount === 0 &&
              spot.activeTaskCount === 0 &&
              spot.reports.every((r) => r.status === "cleared");

            return (
              <button
                key={spot.spotKey}
                type="button"
                onClick={() => onSelectLocation(spot)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-left text-xs transition ${
                  isSelected
                    ? "border-[#0284C7] bg-[#0B2545] text-white shadow-sm"
                    : spot.activeTaskCount > 0 || spot.assignedCrew
                      ? "border-teal-300 bg-teal-50/90 text-[#0B2545] hover:border-[#0284C7]"
                      : allCleared
                        ? "border-emerald-200 bg-emerald-50/80 text-[#0B2545] hover:border-emerald-400"
                        : "border-sky-200 bg-white text-[#0B2545] hover:border-[#0284C7]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold">
                    <span className="truncate max-w-[190px]">{spot.label}</span>
                    {spot.drainCode && (
                      <span
                        className={`font-mono text-[10px] ${
                          isSelected ? "text-sky-200" : "text-slate-500"
                        }`}
                      >
                        {spot.drainCode}
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-[10px] ${
                      isSelected ? "text-sky-100" : "text-slate-500"
                    }`}
                  >
                    {spot.reports.length} report{spot.reports.length > 1 ? "s" : ""} •{" "}
                    {formatISTDateTime(spot.latestAt)}
                  </div>
                </div>

                {spot.activeTaskCount > 0 || spot.assignedCrew ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isSelected
                        ? "bg-teal-400 text-[#0B2545]"
                        : "bg-teal-600 text-white"
                    }`}
                  >
                    ✓ Crew Assigned
                  </span>
                ) : allCleared ? (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    Cleared
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    Pending ({spot.pendingCount})
                  </span>
                )}
              </button>
            );
          })}
          {visibleSpots.length === 0 && (
            <span className="py-1 text-xs text-slate-500">
              No locations match this filter.
            </span>
          )}
        </div>

        {totalPages > 1 && (
          <div className="mt-2 flex items-center justify-end gap-2 text-[11px] text-[#0B2545]">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-sky-200 bg-white px-2 py-0.5 font-semibold disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono font-bold text-[#0284C7]">
              Locations {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-sky-200 bg-white px-2 py-0.5 font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
