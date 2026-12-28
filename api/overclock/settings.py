"""Settings come from the environment, or from api/.env on a developer's machine."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL, make_url

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="OVERCLOCK_", env_file=ENV_FILE, extra="ignore")

    database_url: SecretStr | None = None  # a hosted database; wins over the parts below
    db_host: str = "localhost"
    db_password: SecretStr | None = Field(default=None, validation_alias="POSTGRES_PASSWORD")

    # Sign-in stays off until both of these are set.
    secret_key: SecretStr | None = Field(default=None, min_length=32)
    password_hash: SecretStr | None = None

    allowed_origins: list[str] = ["http://localhost:5173"]
    cookie_secure: bool = True

    def database(self) -> URL | None:
        if self.database_url:
            url = make_url(self.database_url.get_secret_value())
            return url.set(drivername="postgresql+psycopg")
        if self.db_password:
            return URL.create(
                "postgresql+psycopg",
                username="overclock",
                password=self.db_password.get_secret_value(),
                host=self.db_host,
                database="overclock",
            )
        return None


@lru_cache
def get_settings() -> Settings:
    return Settings()
