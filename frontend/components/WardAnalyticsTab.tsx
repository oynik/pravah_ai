"use client";

import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchAnalyticsSummary } from "@/lib/api";
import type { AnalyticsSummaryResponse } from "@/lib/types";

interface WardAnalyticsTabProps {
  simRainfall: number | null;
  refreshSignal: number;
}

export default function WardAnalyticsTab({
  simRainfall,
  refreshSignal,
}: WardAnalyticsTabProps) {
  const [data, setData] = useState<AnalyticsSummaryResponse | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);

  const currentKey = `${simRainfall ?? "live"}:${refreshSignal}`;
  const loading = fetchedKey !== currentKey;

  useEffect(() => {
    let active = true;
    fetchAnalyticsSummary(simRainfall)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setFetchedKey(currentKey);
      });
    return () => {
      active = false;
    };
  }, [simRainfall, refreshSignal, currentKey]);

  if (loading && !data) {
    return (
      <p className="py-10 text-center text-xs text-slate-400">
        Computing ward analytics &amp; rainfall curve...
      </p>
    );
  }

  if (!data) {
    return (
      <p className="py-10 text-center text-xs text-rose-600">
        Unable to load ward analytics.
      </p>
    );
  }

  const wardChartData = data.ward_averages.map((w) => ({
    ward: w.ward.split(" - ")[0],
    avg_mpi: w.avg_mpi,
    avg_risk: w.avg_risk,
  }));

  return (
    <div className="flex-1 space-y-4 overflow-y-auto pr-1">
      {/* 1. Ward Average MPI Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          Ward Avg MPI vs Flood Risk
        </h4>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={wardChartData} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="ward" tick={{ fontSize: 11, fill: "#475569" }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#475569" }} />
              <Tooltip
                contentStyle={{
                  fontSize: "12px",
                  borderRadius: "8px",
                  borderColor: "#E2E8F0",
                }}
              />
              <Bar dataKey="avg_mpi" name="Avg MPI" fill="#0F172A" radius={[4, 4, 0, 0]} />
              <Bar dataKey="avg_risk" name="Avg RF Risk" fill="#D97706" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 2. 0-100 mm/hr Rainfall Risk Curve */}
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          0–100 mm/hr Rainfall Risk Curve (Random Forest)
        </h4>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data.rainfall_risk_curve}
              margin={{ top: 5, right: 8, left: -20, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis
                dataKey="rainfall_mm_hr"
                tickFormatter={(v) => `${v}mm`}
                tick={{ fontSize: 11, fill: "#475569" }}
              />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#475569" }} />
              <Tooltip
                contentStyle={{
                  fontSize: "12px",
                  borderRadius: "8px",
                  borderColor: "#E2E8F0",
                }}
              />
              <Area
                type="monotone"
                dataKey="max_risk"
                name="Peak Risk"
                stroke="#DC2626"
                fill="#FEE2E2"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="avg_risk"
                name="KDMC Avg Risk"
                stroke="#0284C7"
                fill="#E0F2FE"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 3. Dominant Causes Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          Historical &amp; Live Cause Breakdown
        </h4>
        <div className="space-y-1.5">
          {data.cause_breakdown.slice(0, 6).map((item) => (
            <div
              key={item.cause}
              className="flex items-center justify-between rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-xs"
            >
              <span className="font-medium capitalize text-[#0F172A]">
                {item.cause.replace(/_/g, " ")}
              </span>
              <span className="font-mono font-bold text-slate-600">{item.count}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
