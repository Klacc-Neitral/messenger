import os
import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    database_url: str = field(default_factory=lambda: os.getenv(
        "DATABASE_URL", "postgresql+asyncpg://messenger:messenger@localhost:5433/messenger"
    ))
    jwt_secret: str = field(default_factory=lambda: os.getenv(
        "JWT_SECRET", "development-only-secret-change-before-deployment-32"
    ))
    jwt_issuer: str = "messenger"
    jwt_audience: str = "messenger-clients"
    database_schema: str = field(default_factory=lambda: os.getenv("DATABASE_SCHEMA", "public"))
    access_seconds: int = 900
    refresh_seconds: int = 2_592_000
    allowed_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        value.strip() for value in os.getenv(
            "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,app://messenger"
        ).split(",") if value.strip()
    ))

    def __post_init__(self):
        if len(self.jwt_secret.encode()) < 32:
            raise ValueError("JWT_SECRET должен содержать не менее 32 байт")
        if not self.database_url.startswith("postgresql+asyncpg://"):
            raise ValueError("DATABASE_URL должен использовать PostgreSQL и asyncpg")
        if not re.fullmatch(r"[a-z_][a-z0-9_]*", self.database_schema):
            raise ValueError("Некорректное имя схемы PostgreSQL")
