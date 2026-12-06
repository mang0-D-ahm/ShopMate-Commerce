from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    APP_NAME: str = "ShopMate Commerce API"
    APP_VERSION: str = "2.0.0"
    APP_ENV: str = "development"
    DATABASE_URL: str = (
        "postgresql+psycopg://postgres:postgres@localhost:5432/shopmate_commerce"
    )
    DATABASE_URL_UNPOOLED: str = ""
    CORS_ORIGINS: str = "http://localhost:3000"

    # Separate signing secrets strictly prevent cross-realm JWT reuse
    JWT_CUSTOMER_SECRET: str = "dev-customer-secret-do-not-use-in-production-32b"
    JWT_STAFF_SECRET: str = "dev-staff-secret-do-not-use-in-production-32b"
    MFA_ENCRYPTION_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"

    ACCESS_TOKEN_TTL_MINUTES: int = 15
    CUSTOMER_REFRESH_TTL_DAYS: int = 30
    STAFF_REFRESH_TTL_HOURS: int = 12
    CUSTOMER_SESSION_TTL_DAYS: int = 30
    STAFF_SESSION_TTL_HOURS: int = 8
    MFA_CHALLENGE_TTL_MINUTES: int = 5
    ALLOW_DEV_MFA_BYPASS: bool = True
    RATE_LIMIT_ENABLED: bool = True
    CSRF_ENABLED: bool = True

    GEMINI_API_KEY: str = ""

    CHATTERMATE_BASE_URL: str = ""
    CHATTERMATE_CHAT_PATH: str = "/api/v1/chat/completions"
    CHATTERMATE_AUTH_HEADER: str = "Authorization"
    CHATTERMATE_AUTH_PREFIX: str = "Bearer "
    CHATTERMATE_API_KEY: str = "mock"
    CHATTERMATE_MODEL: str = "default"
    CHATTERMATE_TIMEOUT_S: float = 30.0
    AI_DAILY_TOKEN_BUDGET: int = 250000
    AI_GUEST_DAILY_MSGS: int = 20

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.CORS_ORIGINS.split(",")
            if origin.strip()
        ]

    @property
    def dev_mfa_bypass_enabled(self) -> bool:
        return self.APP_ENV.lower() == "development" and self.ALLOW_DEV_MFA_BYPASS


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
