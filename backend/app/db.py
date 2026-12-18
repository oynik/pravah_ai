"""Supabase client singleton (backend Service Role only)."""

from __future__ import annotations

from supabase import Client, create_client

from app.config import settings

_supabase_client: Client | None = None


def get_supabase() -> Client:
    """Return the cached Supabase Service Role client, initializing lazily if needed."""
    global _supabase_client
    if _supabase_client is None:
        if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
            raise RuntimeError(
                "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in backend/.env"
            )
        _supabase_client = create_client(
            settings.SUPABASE_URL,
            settings.SUPABASE_SERVICE_ROLE_KEY,
        )
    return _supabase_client


# Convenience singleton when credentials are already present (avoids import crash in CI)
supabase: Client | None = (
    create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY
    else None
)
