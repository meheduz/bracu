from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # apps/api/.env, wherever the process is started from
    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parents[2] / ".env", env_prefix="KS_", extra="ignore")

    env: str = "development"  # development | test | production
    database_url: str = "postgresql+psycopg:///krishi_dev"
    # Schema holding the app's tables. "krishi" on Supabase, so the tables stay outside the schema its public Data API
    # exposes; "public" on a database of our own.
    db_schema: str = "public"
    jwt_secret: str = "dev-only-change-me-dev-only-change-me"
    jwt_algorithm: str = "HS256"
    access_ttl_minutes: int = 15
    refresh_ttl_days: int = 7
    cookie_secure: bool = False
    cors_origins: list[str] = ["http://localhost:3000"]
    login_max_attempts: int = 5
    login_window_seconds: int = 300
    media_dir: str = "var/media"  # local file storage for case photos; swapped for S3/MinIO in deployment
    max_upload_mb: int = 8
    # Telephony: "simulator" places calls in the web simulator; "asterisk" hands them to the ARI gateway sidecar;
    # "disabled" refuses to launch campaigns. Production defaults to disabled so nothing pretends to call.
    ivr_provider: str = ""
    ivr_gateway_secret: str = ""  # shared secret the gateway uses on /api/ivr/events

    # IoT: the simulator feeds readings for stations marked is_simulated. Off in production unless set explicitly.
    iot_simulator: bool | None = None

    # Background jobs run inside the API unless this is false (production runs them in the worker service).
    run_jobs_in_api: bool | None = None

    @property
    def jobs_in_api(self) -> bool:
        if self.run_jobs_in_api is not None:
            return self.run_jobs_in_api
        return self.env not in ("test", "production")

    @property
    def simulate_sensors(self) -> bool:
        return self.iot_simulator if self.iot_simulator is not None else not self.is_production

    @property
    def telephony(self) -> str:
        return self.ivr_provider or ("disabled" if self.is_production else "simulator")

    @property
    def is_production(self) -> bool:
        return self.env == "production"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_production and (s.jwt_secret.startswith("dev-only") or len(s.jwt_secret) < 32):
        raise RuntimeError("KS_JWT_SECRET must be set to a strong secret in production")
    return s
