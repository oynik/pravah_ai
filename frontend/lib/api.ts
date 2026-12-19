import type {
  AnalyticsSummaryResponse,
  CleanupVerdict,
  CollectivesResponse,
  DrainDetailResponse,
  DrainsRiskResponse,
  HealthResponse,
  HotspotsResponse,
  MaintenanceAssignCollectiveResponse,
  MaintenancePrioritiesResponse,
  MaintenanceResolveResponse,
  MaintenanceTaskResponse,
  MaintenanceTasksListResponse,
  ReportSubmitResponse,
  ReportsListResponse,
  ReportTicketResponse,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "https://pravah-ai-yoe6.onrender.com"
).replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  code?: string;
  verdict?: CleanupVerdict;

  constructor(
    message: string,
    status: number,
    code?: string,
    verdict?: CleanupVerdict
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.verdict = verdict;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status})`;
    let code: string | undefined;
    let verdict: CleanupVerdict | undefined;
    try {
      const errBody = await res.json();
      const d = errBody?.detail ?? errBody?.message ?? errBody;
      if (typeof d === "string") {
        // Handle stringified JSON detail cleanly if any proxy wrapped it
        if (d.trim().startsWith("{")) {
          try {
            const parsed = JSON.parse(d) as {
              message?: string;
              code?: string;
              verdict?: CleanupVerdict;
            };
            message = parsed.message || message;
            code = parsed.code;
            verdict = parsed.verdict;
          } catch {
            message = d;
          }
        } else {
          message = d;
        }
      } else if (Array.isArray(d) && d.length > 0) {
        const first = d[0] as { msg?: string };
        message = first?.msg || "Please check your submitted fields and try again.";
      } else if (d && typeof d === "object") {
        const obj = d as {
          message?: unknown;
          code?: unknown;
          verdict?: CleanupVerdict;
        };
        message =
          typeof obj.message === "string"
            ? obj.message
            : "Verification failed. Please check the uploaded image and try again.";
        code = typeof obj.code === "string" ? obj.code : undefined;
        verdict = obj.verdict;
      }
    } catch {
      if (res.status >= 500) {
        message = "Server is waking up or temporarily busy. Please try again in a few seconds.";
      }
    }
    throw new ApiError(message, res.status, code, verdict);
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

export function assignCrewToReport(
  reportId: string,
  assignedCrew: string
): Promise<MaintenanceTaskResponse> {
  return requestJson<MaintenanceTaskResponse>("/api/maintenance/assign-report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ report_id: reportId, assigned_crew: assignedCrew }),
  });
}

export function fetchCollectives(): Promise<CollectivesResponse> {
  return requestJson<CollectivesResponse>("/api/maintenance/collectives");
}

export function fetchMaintenanceTasks(
  statusFilter: "all" | "active" | "resolved" = "all",
  crew?: string
): Promise<MaintenanceTasksListResponse> {
  const params = new URLSearchParams({ status_filter: statusFilter });
  if (crew && crew !== "ALL") params.set("crew", crew);
  return requestJson<MaintenanceTasksListResponse>(
    `/api/maintenance/tasks?${params.toString()}`
  );
}

export function assignCollective(
  reportIds: string[],
  assignedCrew: string
): Promise<MaintenanceAssignCollectiveResponse> {
  return requestJson<MaintenanceAssignCollectiveResponse>(
    "/api/maintenance/assign-collective",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report_ids: reportIds, assigned_crew: assignedCrew }),
    }
  );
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
  workerNotes: string,
  workerLat?: number | null,
  workerLng?: number | null,
  taskId?: string | null
): Promise<MaintenanceResolveResponse> {
  const form = new FormData();
  form.append("after_image", afterImage);
  form.append("worker_notes", workerNotes);
  if (workerLat !== undefined && workerLat !== null) {
    form.append("worker_lat", String(workerLat));
  }
  if (workerLng !== undefined && workerLng !== null) {
    form.append("worker_lng", String(workerLng));
  }
  const path = taskId
    ? `/api/maintenance/tasks/${encodeURIComponent(taskId)}/resolve`
    : `/api/maintenance/${encodeURIComponent(drainId)}/resolve`;
  return requestJson<MaintenanceResolveResponse>(path, {
    method: "PATCH",
    body: form,
  });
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
