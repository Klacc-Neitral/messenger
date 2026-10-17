import asyncio
import json
import os
import re
import socket
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool
from websockets.sync.client import connect

from app.config import Settings
from app.main import create_app


BACKEND = Path(__file__).resolve().parents[1]


def migration_config(connection):
    config = Config(str(BACKEND / "alembic.ini"))
    config.attributes["connection"] = connection
    return config


@pytest.fixture(scope="session")
def settings():
    url = make_url(os.getenv(
        "TEST_DATABASE_URL", "postgresql+asyncpg://messenger:messenger@localhost:5433/messenger_test"
    ))
    if url.drivername != "postgresql+asyncpg" or not re.fullmatch(r"[a-z_][a-z0-9_]*_test", url.database or ""):
        pytest.fail("TEST_DATABASE_URL должен указывать на отдельную PostgreSQL БД с суффиксом _test")
    schema = "test_" + uuid4().hex
    result = Settings(database_url=url.render_as_string(hide_password=False), database_schema=schema)

    async def prepare():
        admin = create_async_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", poolclass=NullPool)
        try:
            async with admin.connect() as connection:
                await connection.execute(text("SELECT pg_advisory_lock(hashtext(:name))"), {"name": url.database})
                try:
                    exists = await connection.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database})
                    if not exists:
                        await connection.execute(text(f'CREATE DATABASE "{url.database}"'))
                finally:
                    await connection.execute(text("SELECT pg_advisory_unlock(hashtext(:name))"), {"name": url.database})
        finally:
            await admin.dispose()
        engine = create_async_engine(url, poolclass=NullPool, connect_args={"server_settings": {"search_path": schema}})
        try:
            async with engine.begin() as connection:
                await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                await connection.run_sync(lambda sync: command.upgrade(migration_config(sync), "head"))
        finally:
            await engine.dispose()

    async def cleanup():
        engine = create_async_engine(url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        finally:
            await engine.dispose()

    asyncio.run(prepare())
    try:
        yield result
    finally:
        asyncio.run(cleanup())


@pytest.fixture(scope="session")
def server(settings):
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    config = uvicorn.Config(
        create_app(settings), log_level="error", lifespan="on", access_log=False,
        ws="websockets-sansio", ws_max_size=16384,
    )
    instance = uvicorn.Server(config)
    thread = threading.Thread(target=instance.run, kwargs={"sockets": [listener]}, daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 15
        while not instance.started and thread.is_alive() and time.monotonic() < deadline:
            time.sleep(0.01)
        assert instance.started, "Тестовый backend не запустился"
        yield f"http://127.0.0.1:{port}/api/v1"
    finally:
        instance.should_exit = True
        thread.join(timeout=10)
        listener.close()
        assert not thread.is_alive(), "Тестовый backend не завершился"


@pytest.fixture
def client(server):
    with httpx.Client(base_url=server, timeout=10) as result:
        yield result


@pytest.fixture
def register(client):
    def create(label="user"):
        username = f"{label}_{uuid4().hex[:8]}"
        response = client.post("/auth/register", json={"username": username, "password": "strong-password-123"})
        assert response.status_code == 201, response.text
        result = response.json()
        result["headers"] = {"Authorization": "Bearer " + result["access_token"]}
        return result
    return create


def wait_event(connection, name, predicate=lambda payload: True, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        event = json.loads(connection.recv(timeout=max(0.01, deadline - time.monotonic())))
        if event["event"] == name and predicate(event["payload"]):
            return event["payload"]
    raise AssertionError(f"Не получено событие {name}")


@pytest.fixture
def websocket(server):
    @contextmanager
    def open_connection(auth):
        with connect(server.replace("http://", "ws://") + "/ws", origin="http://localhost:5173", close_timeout=1) as connection:
            connection.send(json.dumps({"event": "auth", "payload": {"access_token": auth["access_token"]}}))
            ready = wait_event(connection, "ready")
            assert ready["user_id"] == auth["user"]["id"]
            yield connection
    return open_connection
