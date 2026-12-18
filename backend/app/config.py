from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or backend/.env."""

    APP_NAME: str = "Pravah AI API"
    APP_VERSION: str = "0.1.0"

    # External services (optional during Phase 0 bootstrap; required in Phase 1/3)
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    GEMINI_API_KEY: str = ""

    # CORS origins (comma-separated)
    ALLOWED_ORIGINS: str = "http://localhost:3000"

    # Deterministic MPI weight defaults (must sum to 1.0)
    MPI_WEIGHT_RISK: float = 0.35
    MPI_WEIGHT_FREQ: float = 0.25
    MPI_WEIGHT_CITIZEN: float = 0.25
    MPI_WEIGHT_IMPORTANCE: float = 0.15

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [
            origin.strip().rstrip("/")
            for origin in self.ALLOWED_ORIGINS.split(",")
            if origin.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
