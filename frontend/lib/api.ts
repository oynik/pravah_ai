import type {
  AnalyticsSummaryResponse,
  DrainDetailResponse,
  DrainsRiskResponse,
  HealthResponse,
  HotspotsResponse,
  MaintenancePrioritiesResponse,
  MaintenanceResolveResponse,
  MaintenanceTaskResponse,
  ReportSubmitResponse,
  ReportsListResponse,
  ReportTicketResponse,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "https://pravah-ai-yoe6.onrender.com"
).replace(/\/+$/, "");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        detail = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      // keep status text
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function fetchDrainsRisk(simRainfall?: number | null): Promise<DrainsRiskResponse> {
  const qs =
    simRainfall !== undefined && simRainfall !== null
      ? `?sim_rainfall=${encodeURIComponent(simRainfall)}`
      : "";
  return requestJson<DrainsRiskResponse>(`/api/drains/risk${qs}`);
}

export function fetchDrainDetail(
  drainId: string,
  simRainfall?: number | null
): Promise<DrainDetailResponse> {
  const qs =
    simRainfall !== undefined && simRainfall !== null
      ? `?sim_rainfall=${encodeURIComponent(simRainfall)}`
      : "";
  return requestJson<DrainDetailResponse>(`/api/drains/${encodeURIComponent(drainId)}${qs}`);
}

export function fetchHotspots(): Promise<HotspotsResponse> {
  return requestJson<HotspotsResponse>("/api/hotspots");
}

export function fetchReports(includeRejected = false): Promise<ReportsListResponse> {
  return requestJson<ReportsListResponse>(
    `/api/reports?include_rejected=${includeRejected ? "true" : "false"}`
  );
}

export function fetchTicketStatus(ticketCode: string): Promise<ReportTicketResponse> {
  return requestJson<ReportTicketResponse>(
    `/api/reports/${encodeURIComponent(ticketCode.trim().toUpperCase())}`
  );
}

export function submitCitizenReport(
  image: File,
  lat: number,
  lng: number
): Promise<ReportSubmitResponse> {
  const form = new FormData();
  form.append("image", image);
  form.append("lat", String(lat));
  form.append("lng", String(lng));
  return requestJson<ReportSubmitResponse>("/api/reports/submit", {
    method: "POST",
    body: form,
  });
}

export function fetchMaintenancePriorities(
  simRainfall?: number | null
): Promise<MaintenancePrioritiesResponse> {
  const qs =
    simRainfall !== undefined && simRainfall !== null
      ? `?sim_rainfall=${encodeURIComponent(simRainfall)}`
      : "";
  return requestJson<MaintenancePrioritiesResponse>(`/api/maintenance/priorities${qs}`);
}

export function assignCrew(
  drainId: string,
  assignedCrew: string
): Promise<MaintenanceTaskResponse> {
  return requestJson<MaintenanceTaskResponse>("/api/maintenance/assign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ drain_id: drainId, assigned_crew: assignedCrew }),
  });
}

export function startMaintenanceTask(taskId: string): Promise<MaintenanceTaskResponse> {
  return requestJson<MaintenanceTaskResponse>(
    `/api/maintenance/${encodeURIComponent(taskId)}/start`,
    { method: "PATCH" }
  );
}

export function resolveMaintenanceDrain(
  drainId: string,
  afterImage: File,
  workerNotes: string
): Promise<MaintenanceResolveResponse> {
  const form = new FormData();
  form.append("after_image", afterImage);
  form.append("worker_notes", workerNotes);
  return requestJson<MaintenanceResolveResponse>(
    `/api/maintenance/${encodeURIComponent(drainId)}/resolve`,
    {
      method: "PATCH",
      body: form,
    }
  );
}

export function fetchAnalyticsSummary(
  simRainfall?: number | null
): Promise<AnalyticsSummaryResponse> {
  const qs =
    simRainfall !== undefined && simRainfall !== null
      ? `?sim_rainfall=${encodeURIComponent(simRainfall)}`
      : "";
  return requestJson<AnalyticsSummaryResponse>(`/api/analytics/summary${qs}`);
}
