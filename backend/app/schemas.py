"""Pydantic request and response contracts for Pravah AI FastAPI endpoints."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    model_loaded: bool
    supabase_reachable: bool


class DrainRiskItem(BaseModel):
    id: str
    code: str
    name: str
    ward: str
    lat: float
    lng: float
    elevation_m: float
    depression_score: float
    is_underpass: bool
    pipe_diameter_cm: int
    drain_type: str
    silt_level_pct: int
    criticality_score: int
    last_cleaned_at: str
    days_since_cleaned: float
    past_flood_count: int
    in_hotspot: bool
    risk_score: float
    frequency_score: float
    citizen_score: float
    importance_score: float
    mpi_score: float
    priority_tier: Literal["CRITICAL", "HIGH", "ROUTINE"]
    recommended_action: str
    map_color: str
    top_factor: str
    active_task_id: str | None = None
    assigned_crew: str | None = None
    task_status: str | None = None
    active_report_count: int = 0
    latest_report_ticket: str | None = None
    latest_report_image_url: str | None = None
    latest_report_at: str | None = None
    last_silt_logged_at: str | None = None
    last_silt_before_pct: int | None = None
    last_silt_after_pct: int | None = None
    last_silt_log_line: str | None = None


class DrainRiskKPIs(BaseModel):
    total_drains: int
    critical_count: int
    high_count: int
    routine_count: int
    avg_mpi: float
    active_hotspots: int
    live_rainfall_mm_hr: float
    effective_rainfall_mm_hr: float
    weather_source: str
    inference_ms: float


class DrainsRiskResponse(BaseModel):
    kpis: DrainRiskKPIs
    drains: list[DrainRiskItem]


class PipelineSiltLogItem(BaseModel):
    id: str
    drain_id: str
    task_id: str | None = None
    drain_code: str
    drain_name: str
    ward: str = ""
    silt_before_pct: int
    silt_after_pct: int
    assigned_crew: str = ""
    after_image_url: str | None = None
    ai_summary: str = ""
    worker_ip: str | None = None
    gps_distance_m: float | None = None
    log_line: str = ""
    logged_at: str


class PipelineSiltLogsResponse(BaseModel):
    logs: list[PipelineSiltLogItem]
    total_count: int


class DrainDetailResponse(BaseModel):
    drain: DrainRiskItem
    historical_logs: list[dict[str, Any]]
    recent_reports: list[dict[str, Any]]
    maintenance_tasks: list[dict[str, Any]]
    silt_logs: list[PipelineSiltLogItem] = Field(default_factory=list)


class HotspotCluster(BaseModel):
    cluster_id: int
    center_lat: float
    center_lng: float
    radius_m: float
    incident_count: int
    dominant_cause: str
    affected_drain_ids: list[str]
    affected_drain_codes: list[str]
    affected_drain_names: list[str]


class HotspotsResponse(BaseModel):
    clusters: list[HotspotCluster]
    noise_count: int
    total_points: int


class VisionVerdict(BaseModel):
    is_valid: bool
    severity: int = Field(ge=0, le=5)
    estimated_depth: Literal["none", "ankle", "knee", "waist"]
    detected_cause: str
    confidence_score: float = Field(ge=0.0, le=1.0)
    ai_summary: str


class CleanupVerdict(BaseModel):
    is_valid_drain_scene: bool
    is_cleaned: bool
    residual_blockage_pct: int = Field(ge=0, le=100)
    confidence_score: float = Field(ge=0.0, le=1.0)
    ai_summary: str


class ReportSubmitResponse(BaseModel):
    id: str
    ticket_code: str
    image_url: str
    drain_id: str | None
    drain_code: str | None = None
    drain_name: str | None = None
    distance_to_drain_m: float | None
    is_unmapped_zone: bool
    alert_label: str | None = None
    status: str
    verdict: VisionVerdict
    created_at: str


class ReportItem(BaseModel):
    id: str
    ticket_code: str
    drain_id: str | None
    drain_code: str | None = None
    drain_name: str | None = None
    lat: float
    lng: float
    distance_to_drain_m: float | None
    image_url: str
    is_valid: bool
    severity: int
    estimated_depth: str
    detected_cause: str
    confidence_score: float
    ai_summary: str
    is_unmapped_zone: bool
    status: str
    created_at: str


class ReportsListResponse(BaseModel):
    reports: list[ReportItem]
    total_count: int
    blocked_spam_count: int


class ReportTicketResponse(BaseModel):
    report: ReportItem
    assigned_crew: str | None = None
    task_status: str | None = None
    worker_notes: str | None = None
    after_image_url: str | None = None
    started_at: str | None = None
    resolved_at: str | None = None


class MaintenanceAssignRequest(BaseModel):
    drain_id: str
    assigned_crew: str = Field(min_length=2, max_length=120)


class MaintenanceAssignReportRequest(BaseModel):
    report_id: str
    assigned_crew: str = Field(min_length=2, max_length=120)


class MaintenanceAssignCollectiveRequest(BaseModel):
    report_ids: list[str] = Field(min_length=1)
    assigned_crew: str = Field(min_length=2, max_length=120)


class CollectiveClusterItem(BaseModel):
    collective_id: str
    area_label: str
    center_lat: float
    center_lng: float
    report_count: int
    max_severity: int
    nearest_drain_id: str | None = None
    nearest_drain_code: str | None = None
    nearest_drain_name: str | None = None
    nearest_drain_distance_m: float | None = None
    recommended_ward: str
    recommended_action: str
    recommended_crew: str
    recommended_tier: Literal["CRITICAL", "HIGH", "ROUTINE"]
    reports: list[ReportItem]


class CollectivesResponse(BaseModel):
    collectives: list[CollectiveClusterItem]
    total_pending_reports: int


class MaintenanceAssignCollectiveResponse(BaseModel):
    drain_id: str
    drain_code: str
    assigned_crew: str
    created_task_ids: list[str]
    task_count: int
    message: str


class MaintenancePriorityItem(BaseModel):
    drain: DrainRiskItem
    required_equipment: str
    before_image_url: str | None = None
    task_id: str | None = None
    assigned_crew: str | None = None
    task_status: str | None = None
    started_at: str | None = None
    report_id: str | None = None
    ticket_code: str | None = None
    report_lat: float | None = None
    report_lng: float | None = None
    report_created_at: str | None = None
    estimated_depth: str | None = None
    report_ai_summary: str | None = None


class MaintenancePrioritiesResponse(BaseModel):
    effective_rainfall_mm_hr: float
    priorities: list[MaintenancePriorityItem]


class MaintenanceTaskResponse(BaseModel):
    task: dict[str, Any]
    message: str


class MaintenanceTaskDetailItem(BaseModel):
    id: str
    drain_id: str
    drain_code: str
    drain_name: str
    ward: str
    drain_lat: float
    drain_lng: float
    assigned_crew: str
    status: str
    mpi_at_dispatch: float | None = None
    worker_notes: str = ""
    after_image_url: str | None = None
    started_at: str | None = None
    resolved_at: str | None = None
    created_at: str
    report_id: str | None = None
    ticket_code: str | None = None
    before_image_url: str | None = None
    report_lat: float | None = None
    report_lng: float | None = None
    report_created_at: str | None = None
    estimated_depth: str | None = None
    report_severity: int | None = None
    report_ai_summary: str | None = None


class MaintenanceTasksListResponse(BaseModel):
    tasks: list[MaintenanceTaskDetailItem]
    total_count: int
    active_count: int
    resolved_count: int


class MaintenanceResolveResponse(BaseModel):
    drain_id: str
    task: dict[str, Any]
    updated_drain: DrainRiskItem
    cleanup_verdict: CleanupVerdict
    location_verification: dict[str, Any] | None = None
    remaining_open_tasks: int = 0
    silt_log: PipelineSiltLogItem | None = None
    message: str


class WardAverageItem(BaseModel):
    ward: str
    drain_count: int
    avg_mpi: float
    avg_risk: float
    critical_count: int


class CauseBreakdownItem(BaseModel):
    cause: str
    count: int


class RainfallCurvePoint(BaseModel):
    rainfall_mm_hr: int
    avg_risk: float
    max_risk: float
    critical_drains: int


class AnalyticsSummaryResponse(BaseModel):
    effective_rainfall_mm_hr: float
    top_5_drains: list[DrainRiskItem]
    ward_averages: list[WardAverageItem]
    cause_breakdown: list[CauseBreakdownItem]
    rainfall_risk_curve: list[RainfallCurvePoint]
