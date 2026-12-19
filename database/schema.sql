-- Pravah AI — Complete Supabase PostgreSQL Schema & Storage Buckets
-- Run this script once in the Supabase Dashboard -> SQL Editor.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. DRAINS TABLE (Master Ward Infrastructure & Elevation Data)
CREATE TABLE IF NOT EXISTS drains (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE NOT NULL,                           -- e.g., 'KDMC-W1-001'
    name TEXT NOT NULL,                                  -- e.g., 'Station Rd Underpass'
    ward TEXT NOT NULL,                                  -- e.g., 'Ward A - Kalyan West'
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    elevation_m DOUBLE PRECISION NOT NULL DEFAULT 10.0,
    depression_score DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (depression_score >= 0),
    is_underpass BOOLEAN NOT NULL DEFAULT FALSE,
    pipe_diameter_cm INTEGER NOT NULL CHECK (pipe_diameter_cm > 0),
    drain_type TEXT NOT NULL CHECK (drain_type IN ('open', 'closed', 'culvert', 'grate')),
    silt_level_pct INTEGER NOT NULL DEFAULT 25 CHECK (silt_level_pct BETWEEN 0 AND 100),
    criticality_score INTEGER NOT NULL DEFAULT 50 CHECK (criticality_score BETWEEN 0 AND 100),
    last_cleaned_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() - INTERVAL '45 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_drains_ward ON drains(ward);

-- 2. HISTORICAL WATERLOGGING LOGS (Past Monsoon Incidents)
CREATE TABLE IF NOT EXISTS historical_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drain_id UUID NOT NULL REFERENCES drains(id) ON DELETE CASCADE,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    logged_at TIMESTAMPTZ NOT NULL,
    rainfall_mm DOUBLE PRECISION NOT NULL CHECK (rainfall_mm >= 0),
    water_depth_cm INTEGER NOT NULL CHECK (water_depth_cm >= 0),
    cause TEXT NOT NULL,
    cleared_in_hours DOUBLE PRECISION NOT NULL DEFAULT 4.0
);
CREATE INDEX IF NOT EXISTS idx_hist_drain_id ON historical_logs(drain_id);
CREATE INDEX IF NOT EXISTS idx_hist_logged_at ON historical_logs(logged_at DESC);

-- 3. CITIZEN REPORTS (Live Mobile Uploads + Vision AI Verdicts)
CREATE TABLE IF NOT EXISTS citizen_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_code TEXT UNIQUE NOT NULL,                    -- e.g., 'PRV-2026-4812'
    drain_id UUID REFERENCES drains(id) ON DELETE SET NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    distance_to_drain_m DOUBLE PRECISION,
    image_url TEXT NOT NULL,
    is_valid BOOLEAN NOT NULL DEFAULT FALSE,
    severity INTEGER NOT NULL DEFAULT 0 CHECK (severity BETWEEN 0 AND 5),
    estimated_depth TEXT NOT NULL DEFAULT 'none' CHECK (estimated_depth IN ('none', 'ankle', 'knee', 'waist')),
    detected_cause TEXT NOT NULL DEFAULT 'none',
    confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (confidence_score BETWEEN 0.0 AND 1.0),
    ai_summary TEXT NOT NULL DEFAULT '',
    is_unmapped_zone BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('rejected', 'verified', 'assigned', 'in_progress', 'cleared')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reports_drain_id ON citizen_reports(drain_id);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON citizen_reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_ticket_code ON citizen_reports(ticket_code);

-- 4. MAINTENANCE TASKS (Officer Dispatch & Field Worker Lifecycle)
CREATE TABLE IF NOT EXISTS maintenance_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drain_id UUID NOT NULL REFERENCES drains(id) ON DELETE CASCADE,
    report_id UUID REFERENCES citizen_reports(id) ON DELETE SET NULL,
    assigned_crew TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'assigned', 'in_progress', 'resolved')),
    mpi_at_dispatch DOUBLE PRECISION,
    worker_notes TEXT NOT NULL DEFAULT '',
    after_image_url TEXT,
    started_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_drain_id ON maintenance_tasks(drain_id);
CREATE INDEX IF NOT EXISTS idx_tasks_report_id ON maintenance_tasks(report_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON maintenance_tasks(status);

-- 5. WEATHER CACHE (Key-Value Fail-Safe for Open-Meteo Telemetry)
CREATE TABLE IF NOT EXISTS weather_cache (
    id TEXT PRIMARY KEY,                                 -- e.g., 'kdmc_current'
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rainfall_mm_hr DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (rainfall_mm_hr >= 0),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. PIPELINE SILT LOGS (Audit Trail of Worker Cleanup Silt % & Date)
CREATE TABLE IF NOT EXISTS pipeline_silt_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drain_id UUID NOT NULL REFERENCES drains(id) ON DELETE CASCADE,
    task_id UUID REFERENCES maintenance_tasks(id) ON DELETE SET NULL,
    drain_code TEXT NOT NULL,
    drain_name TEXT NOT NULL,
    ward TEXT NOT NULL DEFAULT '',
    silt_before_pct INTEGER NOT NULL CHECK (silt_before_pct BETWEEN 0 AND 100),
    silt_after_pct INTEGER NOT NULL CHECK (silt_after_pct BETWEEN 0 AND 100),
    assigned_crew TEXT NOT NULL DEFAULT '',
    after_image_url TEXT,
    ai_summary TEXT NOT NULL DEFAULT '',
    worker_ip TEXT,
    gps_distance_m DOUBLE PRECISION,
    log_line TEXT NOT NULL DEFAULT '',
    logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_silt_logs_drain_logged ON pipeline_silt_logs(drain_id, logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_silt_logs_logged_at ON pipeline_silt_logs(logged_at DESC);

-- 7. PUBLIC-READ STORAGE BUCKETS (Uploads routed exclusively via Backend Service Role)
INSERT INTO storage.buckets (id, name, public)
VALUES
    ('report-images', 'report-images', TRUE),
    ('cleanup-proofs', 'cleanup-proofs', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

-- Allow public read access for images rendered in Officer/Citizen/Worker UIs
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read report-images'
    ) THEN
        CREATE POLICY "Public read report-images"
            ON storage.objects FOR SELECT
            USING (bucket_id = 'report-images');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read cleanup-proofs'
    ) THEN
        CREATE POLICY "Public read cleanup-proofs"
            ON storage.objects FOR SELECT
            USING (bucket_id = 'cleanup-proofs');
    END IF;
END $$;

-- 8. EXPLICIT SERVICE ROLE GRANTS (Backend-only writes via SUPABASE_SERVICE_ROLE_KEY)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
