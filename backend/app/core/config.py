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
    CORS_ORIGINS: str = "http://localhost:3000"
    JWT_SECRET: str = "replace-with-a-long-random-secret-key"
    GEMINI_API_KEY: str = ""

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


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
