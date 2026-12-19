export type PriorityTier = "CRITICAL" | "HIGH" | "ROUTINE";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  model_loaded: boolean;
  supabase_reachable: boolean;
}

export interface DrainRiskItem {
  id: string;
  code: string;
  name: string;
  ward: string;
  lat: number;
  lng: number;
  elevation_m: number;
  depression_score: number;
  is_underpass: boolean;
  pipe_diameter_cm: number;
  drain_type: string;
  silt_level_pct: number;
  criticality_score: number;
  last_cleaned_at: string;
  days_since_cleaned: number;
  past_flood_count: number;
  in_hotspot: boolean;
  risk_score: number;
  frequency_score: number;
  citizen_score: number;
  importance_score: number;
  mpi_score: number;
  priority_tier: PriorityTier;
  recommended_action: string;
  map_color: string;
  top_factor: string;
  active_task_id: string | null;
  assigned_crew: string | null;
  task_status: string | null;
  active_report_count?: number;
  latest_report_ticket?: string | null;
  latest_report_image_url?: string | null;
  latest_report_at?: string | null;
  last_silt_logged_at?: string | null;
  last_silt_before_pct?: number | null;
  last_silt_after_pct?: number | null;
  last_silt_log_line?: string | null;
}

export interface DrainRiskKPIs {
  total_drains: number;
  critical_count: number;
  high_count: number;
  routine_count: number;
  avg_mpi: number;
  active_hotspots: number;
  live_rainfall_mm_hr: number;
  effective_rainfall_mm_hr: number;
  weather_source: string;
  inference_ms: number;
}

export interface DrainsRiskResponse {
  kpis: DrainRiskKPIs;
  drains: DrainRiskItem[];
}

export interface HistoricalLogItem {
  id: string;
  drain_id: string;
  lat: number;
  lng: number;
  logged_at: string;
  rainfall_mm: number;
  water_depth_cm: number;
  cause: string;
  cleared_in_hours: number;
}

export interface PipelineSiltLogItem {
  id: string;
  drain_id: string;
  task_id?: string | null;
  drain_code: string;
  drain_name: string;
  ward: string;
  silt_before_pct: number;
  silt_after_pct: number;
  assigned_crew: string;
  after_image_url?: string | null;
  ai_summary: string;
  worker_ip?: string | null;
  gps_distance_m?: number | null;
  log_line: string;
  logged_at: string;
}

export interface PipelineSiltLogsResponse {
  logs: PipelineSiltLogItem[];
  total_count: number;
}

export interface DrainDetailResponse {
  drain: DrainRiskItem;
  historical_logs: HistoricalLogItem[];
  recent_reports: ReportItem[];
  maintenance_tasks: Record<string, unknown>[];
  silt_logs?: PipelineSiltLogItem[];
}

export interface HotspotCluster {
  cluster_id: number;
  center_lat: number;
  center_lng: number;
  radius_m: number;
  incident_count: number;
  dominant_cause: string;
  affected_drain_ids: string[];
  affected_drain_codes: string[];
  affected_drain_names: string[];
}

export interface HotspotsResponse {
  clusters: HotspotCluster[];
  noise_count: number;
  total_points: number;
}

export interface VisionVerdict {
  is_valid: boolean;
  severity: number;
  estimated_depth: "none" | "ankle" | "knee" | "waist";
  detected_cause: string;
  confidence_score: number;
  ai_summary: string;
}

export interface ReportSubmitResponse {
  id: string;
  ticket_code: string;
  image_url: string;
  drain_id: string | null;
  drain_code: string | null;
  drain_name: string | null;
  distance_to_drain_m: number | null;
  is_unmapped_zone: boolean;
  alert_label: string | null;
  status: string;
  verdict: VisionVerdict;
  created_at: string;
}

export interface ReportItem {
  id: string;
  ticket_code: string;
  drain_id: string | null;
  drain_code: string | null;
  drain_name: string | null;
  lat: number;
  lng: number;
  distance_to_drain_m: number | null;
  image_url: string;
  is_valid: boolean;
  severity: number;
  estimated_depth: string;
  detected_cause: string;
  confidence_score: number;
  ai_summary: string;
  is_unmapped_zone: boolean;
  status: string;
  created_at: string;
}

export interface ReportsListResponse {
  reports: ReportItem[];
  total_count: number;
  blocked_spam_count: number;
}

export interface ReportTicketResponse {
  report: ReportItem;
  assigned_crew: string | null;
  task_status: string | null;
  worker_notes: string | null;
  after_image_url: string | null;
  started_at: string | null;
  resolved_at: string | null;
}

export interface MaintenancePriorityItem {
  drain: DrainRiskItem;
  required_equipment: string;
  before_image_url: string | null;
  task_id: string | null;
  assigned_crew: string | null;
  task_status: string | null;
  started_at: string | null;
  report_id?: string | null;
  ticket_code?: string | null;
  report_lat?: number | null;
  report_lng?: number | null;
  report_created_at?: string | null;
  estimated_depth?: string | null;
  report_ai_summary?: string | null;
}

export interface CollectiveClusterItem {
  collective_id: string;
  area_label: string;
  center_lat: number;
  center_lng: number;
  report_count: number;
  max_severity: number;
  nearest_drain_id: string | null;
  nearest_drain_code: string | null;
  nearest_drain_name: string | null;
  nearest_drain_distance_m: number | null;
  recommended_ward: string;
  recommended_action: string;
  recommended_crew: string;
  recommended_tier: PriorityTier;
  reports: ReportItem[];
}

export interface CollectivesResponse {
  collectives: CollectiveClusterItem[];
  total_pending_reports: number;
}

export interface MaintenanceAssignCollectiveResponse {
  drain_id: string;
  drain_code: string;
  assigned_crew: string;
  created_task_ids: string[];
  task_count: number;
  message: string;
}

export interface MaintenancePrioritiesResponse {
  effective_rainfall_mm_hr: number;
  priorities: MaintenancePriorityItem[];
}

export interface MaintenanceTaskResponse {
  task: {
    id: string;
    drain_id: string;
    report_id?: string | null;
    assigned_crew: string;
    status: string;
    mpi_at_dispatch?: number | null;
    worker_notes?: string;
    after_image_url?: string | null;
    started_at?: string | null;
    resolved_at?: string | null;
  };
  message: string;
}

export interface MaintenanceTaskDetailItem {
  id: string;
  drain_id: string;
  drain_code: string;
  drain_name: string;
  ward: string;
  drain_lat: number;
  drain_lng: number;
  assigned_crew: string;
  status: string;
  mpi_at_dispatch?: number | null;
  worker_notes: string;
  after_image_url?: string | null;
  started_at?: string | null;
  resolved_at?: string | null;
  created_at: string;
  report_id?: string | null;
  ticket_code?: string | null;
  before_image_url?: string | null;
  report_lat?: number | null;
  report_lng?: number | null;
  report_created_at?: string | null;
  estimated_depth?: string | null;
  report_severity?: number | null;
  report_ai_summary?: string | null;
}

export interface MaintenanceTasksListResponse {
  tasks: MaintenanceTaskDetailItem[];
  total_count: number;
  active_count: number;
  resolved_count: number;
}

export interface CleanupVerdict {
  is_valid_drain_scene: boolean;
  is_cleaned: boolean;
  residual_blockage_pct: number;
  confidence_score: number;
  ai_summary: string;
}

export interface LocationVerificationInfo {
  worker_ip?: string;
  ip_city?: string;
  ip_region?: string;
  ip_country_code?: string;
  ip_distance_km?: number | null;
  gps_distance_m?: number | null;
  verified: boolean;
  reason: string;
}

export interface MaintenanceResolveResponse {
  drain_id: string;
  task: MaintenanceTaskResponse["task"];
  updated_drain: DrainRiskItem;
  cleanup_verdict: CleanupVerdict;
  location_verification?: LocationVerificationInfo | null;
  remaining_open_tasks: number;
  silt_log?: PipelineSiltLogItem | null;
  message: string;
}

export interface WardAverageItem {
  ward: string;
  drain_count: number;
  avg_mpi: number;
  avg_risk: number;
  critical_count: number;
}

export interface CauseBreakdownItem {
  cause: string;
  count: number;
}

export interface RainfallCurvePoint {
  rainfall_mm_hr: number;
  avg_risk: number;
  max_risk: number;
  critical_drains: number;
}

export interface AnalyticsSummaryResponse {
  effective_rainfall_mm_hr: number;
  top_5_drains: DrainRiskItem[];
  ward_averages: WardAverageItem[];
  cause_breakdown: CauseBreakdownItem[];
  rainfall_risk_curve: RainfallCurvePoint[];
}
