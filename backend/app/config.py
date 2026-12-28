from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str
    SECRET_KEY: SecretStr
    ENVIRONMENT: str = "development"
    JWT_ISSUER: str = "avianshield"
    JWT_AUDIENCE: str = "avianshield-api"
    ACCESS_TOKEN_MINUTES: int = Field(default=15, ge=1, le=60)
    REFRESH_TOKEN_DAYS: int = Field(default=7, ge=1, le=30)
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: Literal["strict", "lax", "none"] = "lax"
    CORS_ORIGINS: list[str] = ["http://127.0.0.1:5173", "http://localhost:5173"]

    @model_validator(mode="after")
    def validate_auth_settings(self):
        key = self.SECRET_KEY.get_secret_value()
        if len(key.encode()) < 32 or len(set(key)) < 12:
            raise ValueError("SECRET_KEY must be a randomly generated secret of at least 32 bytes")
        if "*" in self.CORS_ORIGINS:
            raise ValueError("CORS_ORIGINS must contain explicit trusted origins")
        if self.ENVIRONMENT.lower() == "production":
            if not self.COOKIE_SECURE or any(not origin.startswith("https://") for origin in self.CORS_ORIGINS):
                raise ValueError("Production requires secure cookies and HTTPS origins")
        if self.COOKIE_SAMESITE == "none" and not self.COOKIE_SECURE:
            raise ValueError("COOKIE_SAMESITE=none requires COOKIE_SECURE=true")
        return self

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)


settings = Settings()
