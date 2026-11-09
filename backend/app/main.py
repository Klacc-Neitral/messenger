import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api import auth, channels, messages, users, websocket
from app.config import Settings
from app.database import create_database
from app.dependencies import ApiError
from app.realtime.hub import Hub


def create_app(settings: Settings | None = None):
    settings = settings or Settings()
    engine, sessions = create_database(settings)
    hub = Hub(sessions)

    @asynccontextmanager
    async def lifespan(app):
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
        maintenance = asyncio.create_task(hub.maintain())
        try:
            yield
        finally:
            maintenance.cancel()
            with suppress(asyncio.CancelledError):
                await maintenance
            await hub.stop()
            await engine.dispose()

    app = FastAPI(title="Мессенджер", lifespan=lifespan)
    app.state.settings = settings
    app.state.sessions = sessions
    app.state.hub = hub
    app.add_middleware(
        CORSMiddleware, allow_origins=list(settings.allowed_origins),
        allow_methods=["GET", "POST", "PUT"], allow_headers=["Authorization", "Content-Type", "X-File-Name"],
    )

    @app.exception_handler(ApiError)
    async def api_error(request: Request, error: ApiError):
        return JSONResponse(
            status_code=error.status_code,
            content={"error": {"code": error.code, "message": error.message, "fields": {}}},
            headers={"WWW-Authenticate": "Bearer"} if error.status_code == 401 else None,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        fields = {}
        for item in error.errors():
            key = ".".join(str(part) for part in item["loc"] if part not in ("body", "query", "path")) or "request"
            fields.setdefault(key, []).append(str(item.get("ctx", {}).get("error", "Некорректное значение")))
        return JSONResponse(status_code=422, content={"error": {
            "code": "VALIDATION_ERROR", "message": "Проверьте поля запроса", "fields": fields,
        }})

    for router in (auth.router, users.router, channels.router, messages.router, websocket.router):
        app.include_router(router, prefix="/api/v1")
    return app


app = create_app()
