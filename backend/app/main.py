"""Pravah AI FastAPI Entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import get_supabase
from app.ml.risk_predictor import risk_predictor
from app.routers import analytics, drains, hotspots, maintenance, reports
from app.schemas import HealthResponse


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Load Random Forest risk_model.pkl into memory once on FastAPI startup."""
    if risk_predictor.model_path.exists():
        risk_predictor.load()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Pravah AI — Predictive Urban Waterlogging Intelligence Backend (PS20)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(drains.router)
app.include_router(hotspots.router)
app.include_router(reports.router)
app.include_router(maintenance.router)
app.include_router(analytics.router)


@app.get("/health", response_model=HealthResponse, tags=["System"])
def health_check() -> HealthResponse:
    """Verify risk_model.pkl is loaded and Supabase is reachable."""
    if not risk_predictor.is_loaded and risk_predictor.model_path.exists():
        risk_predictor.load()

    supabase_ok = False
    try:
        client = get_supabase()
        client.table("drains").select("id").limit(1).execute()
        supabase_ok = True
    except Exception:
        supabase_ok = False

    return HealthResponse(
        status="ok" if (risk_predictor.is_loaded and supabase_ok) else "degraded",
        service=settings.APP_NAME,
        version=settings.APP_VERSION,
        model_loaded=risk_predictor.is_loaded,
        supabase_reachable=supabase_ok,
    )
