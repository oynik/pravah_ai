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
  PipelineSiltLogsResponse,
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

export interface UploadProgressState {
  percent: number;
  phase: "uploading" | "analyzing" | "complete";
  statusText: string;
}

function parseErrorPayload(
  rawBody: unknown,
  status: number
): { message: string; code?: string; verdict?: CleanupVerdict } {
  let message = `Request failed (HTTP ${status})`;
  let code: string | undefined;
  let verdict: CleanupVerdict | undefined;

  const bodyObj =
    rawBody && typeof rawBody === "object"
      ? (rawBody as { detail?: unknown; message?: unknown })
      : null;
  const d = bodyObj?.detail ?? bodyObj?.message ?? rawBody;

  if (typeof d === "string") {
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

  return { message, code, verdict };
}

function uploadFormWithProgress<T>(
  path: string,
  method: "POST" | "PATCH",
  formData: FormData,
  labels: { uploadText: string; geoText: string; visionText: string },
  onProgress?: (state: UploadProgressState) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE}${path}`);

    let analysisTimer: ReturnType<typeof setInterval> | null = null;
    const stopTimer = () => {
      if (analysisTimer) {
        clearInterval(analysisTimer);
        analysisTimer = null;
      }
    };

    onProgress?.({
      percent: 5,
      phase: "uploading",
      statusText: labels.uploadText,
    });

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const ratio = ev.total > 0 ? ev.loaded / ev.total : 0;
      const pct = Math.min(45, Math.max(8, Math.round(ratio * 45)));
      onProgress?.({
        percent: pct,
        phase: "uploading",
        statusText: `${labels.uploadText} (${Math.round(ratio * 100)}%)`,
      });
    };

    xhr.upload.onload = () => {
      let currentPct = 46;
      onProgress?.({
        percent: currentPct,
        phase: "analyzing",
        statusText: labels.geoText,
      });

      analysisTimer = setInterval(() => {
        currentPct = currentPct + Math.max(1, Math.round((94 - currentPct) * 0.14));
        if (currentPct >= 94) currentPct = 94;
        onProgress?.({
          percent: currentPct,
          phase: "analyzing",
          statusText: currentPct < 58 ? labels.geoText : labels.visionText,
        });
      }, 220);
    };

    xhr.onload = () => {
      stopTimer();
      let parsedJson: unknown = null;
      try {
        parsedJson = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsedJson = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.({
          percent: 100,
          phase: "complete",
          statusText: "AI verification complete",
        });
        resolve(parsedJson as T);
        return;
      }

      if (xhr.status >= 500 && !parsedJson) {
        reject(
          new ApiError(
            "Server is waking up or temporarily busy. Please try again in a few seconds.",
            xhr.status
          )
        );
        return;
      }

      const { message, code, verdict } = parseErrorPayload(parsedJson, xhr.status);
      reject(new ApiError(message, xhr.status, code, verdict));
    };

    xhr.onerror = () => {
      stopTimer();
      reject(new ApiError("Network error while uploading image. Please retry.", 0));
    };

    xhr.onabort = () => {
      stopTimer();
      reject(new ApiError("Upload cancelled.", 0));
    };

    xhr.send(formData);
  });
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
      const parsed = parseErrorPayload(errBody, res.status);
      message = parsed.message;
      code = parsed.code;
      verdict = parsed.verdict;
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
  lng: number,
  onProgress?: (state: UploadProgressState) => void
): Promise<ReportSubmitResponse> {
  const form = new FormData();
  form.append("image", image);
  form.append("lat", String(lat));
  form.append("lng", String(lng));
  return uploadFormWithProgress<ReportSubmitResponse>(
    "/api/reports/submit",
    "POST",
    form,
    {
      uploadText: "Uploading flood photo securely...",
      geoText: "Matching nearest KDMC drain (≤300m)...",
      visionText: "Running Gemini Vision AI flood & depth detection...",
    },
    onProgress
  );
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

export function fetchPipelineSiltLogs(
  drainId?: string,
  limit = 50
): Promise<PipelineSiltLogsResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (drainId) params.set("drain_id", drainId);
  return requestJson<PipelineSiltLogsResponse>(
    `/api/maintenance/silt-logs?${params.toString()}`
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
  taskId?: string | null,
  onProgress?: (state: UploadProgressState) => void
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
  return uploadFormWithProgress<MaintenanceResolveResponse>(
    path,
    "PATCH",
    form,
    {
      uploadText: "Uploading cleanup proof photo...",
      geoText: "Verifying worker IP & 1,500m GPS site geofence...",
      visionText: "Gemini Vision auditing drain grate clearance...",
    },
    onProgress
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
