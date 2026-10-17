import asyncio
import json
from dataclasses import replace
from datetime import datetime, timezone
from uuid import UUID, uuid4

import jwt
import pytest
from websockets.exceptions import ConnectionClosed, InvalidStatus
from websockets.sync.client import connect

from app.database import create_database
from app.models import User
from app.security import create_token, decode_token
from conftest import wait_event


def test_registration_login_refresh_and_password_hash(client, register, settings):
    auth = register("alice")
    username = auth["user"]["username"]
    assert auth["expires_in"] == 900
    assert auth["refresh_expires_in"] == 2_592_000
    assert client.get("/users/me", headers=auth["headers"]).json() == auth["user"]
    login = client.post("/auth/login", json={"username": username.upper(), "password": "strong-password-123"})
    assert login.status_code == 200
    assert login.json()["user"] == auth["user"]
    refreshed = client.post("/auth/refresh", json={"refresh_token": auth["refresh_token"]})
    assert refreshed.status_code == 200
    assert "refresh_token" not in refreshed.json()
    claims = jwt.decode(refreshed.json()["access_token"], settings.jwt_secret, algorithms=["HS256"],
                        audience=settings.jwt_audience, issuer=settings.jwt_issuer)
    assert claims["exp"] - claims["iat"] == 900
    assert claims["type"] == "access"

    async def check_hash():
        engine, sessions = create_database(settings)
        try:
            async with sessions() as session:
                user = await session.get(User, UUID(auth["user"]["id"]))
                assert user.password_hash.startswith("$argon2id$")
                assert "strong-password-123" not in user.password_hash
        finally:
            await engine.dispose()
    asyncio.run(check_hash())


def test_auth_rejects_duplicate_wrong_expired_and_wrong_token_type(client, register, settings):
    auth = register()
    credentials = {"username": auth["user"]["username"].upper(), "password": "strong-password-123"}
    assert client.post("/auth/register", json=credentials).status_code == 409
    credentials["password"] = "wrong-password"
    assert client.post("/auth/login", json=credentials).status_code == 401
    credentials["username"] = "nonexistent_username"
    assert client.post("/auth/login", json=credentials).status_code == 401
    assert client.get("/users/me").status_code == 401
    assert client.get("/users/me", headers={"Authorization": "Bearer " + auth["refresh_token"]}).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": auth["access_token"]}).status_code == 401
    expired = create_token(UUID(auth["user"]["id"]), "access", replace(settings, access_seconds=-1))
    assert client.get("/users/me", headers={"Authorization": "Bearer " + expired}).status_code == 401
    parts = auth["access_token"].split(".")
    parts[2] = ("B" if parts[2][0] == "A" else "A") + parts[2][1:]
    assert client.get("/users/me", headers={"Authorization": "Bearer " + ".".join(parts)}).status_code == 401
    invalid = client.post("/auth/register", json={"username": "x", "password": "short"})
    assert invalid.status_code == 422
    assert invalid.json()["error"]["fields"]


def test_websocket_requires_access_first_and_rejects_origin(server, register):
    auth = register()
    url = server.replace("http://", "ws://") + "/ws"
    for event, code in [
        ({"event": "ping", "payload": {}}, "AUTH_REQUIRED"),
        ({"event": "auth", "payload": {"access_token": auth["refresh_token"]}}, "AUTH_INVALID"),
    ]:
        with connect(url, close_timeout=1) as connection:
            connection.send(json.dumps(event))
            assert wait_event(connection, "error")["code"] == code
            with pytest.raises(ConnectionClosed) as error:
                connection.recv(timeout=2)
            assert error.value.rcvd.code == 4401
    with pytest.raises(InvalidStatus) as error:
        with connect(url, origin="https://untrusted.example", open_timeout=3):
            pass
    assert error.value.response.status_code == 403


def test_websocket_closes_after_access_expiration(server, register, settings):
    auth = register()
    token = create_token(UUID(auth["user"]["id"]), "access", replace(settings, access_seconds=2))
    with connect(server.replace("http://", "ws://") + "/ws", close_timeout=1) as connection:
        connection.send(json.dumps({"event": "auth", "payload": {"access_token": token}}))
        wait_event(connection, "ready")
        with pytest.raises(ConnectionClosed) as error:
            while True:
                connection.recv(timeout=5)
        assert error.value.rcvd.code == 4401


def test_jwt_clock_skew_does_not_extend_expiration(settings, monkeypatch):
    fixed = datetime(2026, 10, 17, 12, 0, tzinfo=timezone.utc)

    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed if tz is not None else fixed.replace(tzinfo=None)

    monkeypatch.setattr("app.security.datetime", FixedDatetime)
    monkeypatch.setattr("jwt.api_jwt.datetime", FixedDatetime)
    now = int(fixed.timestamp())
    claims = {
        "sub": str(uuid4()), "type": "access", "iat": now + 1, "exp": now + 901,
        "iss": settings.jwt_issuer, "aud": settings.jwt_audience,
    }

    def encoded():
        return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")

    assert decode_token(encoded(), "access", settings)["iat"] == now + 1
    claims["iat"] = now + 6
    with pytest.raises(jwt.ImmatureSignatureError):
        decode_token(encoded(), "access", settings)
    claims["iat"] = now - 100
    claims["exp"] = now - 1
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_token(encoded(), "access", settings)
    claims["exp"] = now + 900
    claims["iat"] = "invalid"
    with pytest.raises(jwt.InvalidIssuedAtError):
        decode_token(encoded(), "access", settings)
