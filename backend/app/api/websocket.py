import asyncio
import logging
import time
from contextlib import suppress
from datetime import datetime, timezone
from uuid import UUID

import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.api.channels import channel_user_ids
from app.models import ChannelMember, User
from app.realtime.hub import Connection
from app.schemas import WsAuth, WsFrame, WsPing, WsTyping
from app.security import decode_token


router = APIRouter()
logger = logging.getLogger(__name__)


def error_payload(code, message, source_event=None):
    return {"code": code, "message": message, "source_event": source_event}


async def receive_frame(socket):
    incoming = await socket.receive()
    if incoming["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(incoming.get("code", 1000))
    text = incoming.get("text")
    if not isinstance(text, str) or len(text.encode()) > 16384:
        raise ValueError("Ожидается текстовый JSON-кадр размером до 16 КиБ")
    return WsFrame.model_validate_json(text)


@router.websocket("/ws")
async def websocket_endpoint(socket: WebSocket):
    settings = socket.app.state.settings
    origin = socket.headers.get("origin")
    if origin is not None and origin not in settings.allowed_origins:
        await socket.close(code=4401)
        return
    await socket.accept()
    hub = socket.app.state.hub
    connection = None
    try:
        try:
            async with asyncio.timeout(5):
                frame = await receive_frame(socket)
                if frame.event != "auth":
                    await socket.send_json({"event": "error", "payload": error_payload(
                        "AUTH_REQUIRED", "Первым событием должно быть auth", frame.event
                    )})
                    await socket.close(code=4401)
                    return
                body = WsAuth.model_validate(frame.payload)
                claims = decode_token(body.access_token, "access", settings)
                async with socket.app.state.sessions() as session:
                    user = await session.get(User, UUID(claims["sub"]))
                if user is None:
                    raise jwt.InvalidTokenError("Пользователь не существует")
        except TimeoutError:
            await socket.close(code=4408)
            return
        except (ValueError, ValidationError, jwt.InvalidTokenError):
            await socket.send_json({"event": "error", "payload": error_payload("AUTH_INVALID", "Недействительный access JWT")})
            await socket.close(code=4401)
            return
        connection = Connection(socket, user.id, claims["exp"])
        was_online = hub.register(connection)
        if not await hub.send(connection, "ready", {
            "user_id": user.id, "access_expires_at": datetime.fromtimestamp(claims["exp"], timezone.utc),
            "heartbeat_interval_seconds": 20,
        }):
            return
        if not was_online:
            await hub.presence(user.id)
        while True:
            frame = None
            try:
                frame = await receive_frame(socket)
                if time.time() >= connection.expires_at:
                    await socket.close(code=4401)
                    return
                if frame.event == "ping":
                    body = WsPing.model_validate(frame.payload)
                    connection.last_seen = time.monotonic()
                    await hub.send(connection, "pong", body.model_dump(mode="json"))
                elif frame.event == "typing.set":
                    body = WsTyping.model_validate(frame.payload)
                    async with socket.app.state.sessions() as session:
                        if await session.get(ChannelMember, (body.channel_id, user.id)) is None:
                            await hub.send(connection, "error", error_payload(
                                "FORBIDDEN", "Нет доступа к каналу", frame.event
                            ))
                            continue
                        member_ids = await channel_user_ids(session, body.channel_id)
                    connection.last_seen = time.monotonic()
                    await hub.set_typing(connection, body.channel_id, body.is_typing, member_ids)
                else:
                    await hub.send(connection, "error", error_payload(
                        "INVALID_EVENT", "Неизвестное клиентское событие", frame.event
                    ))
            except (ValueError, ValidationError):
                await hub.send(connection, "error", error_payload(
                    "INVALID_PAYLOAD", "Некорректный JSON или поля события", frame.event if frame else None
                ))
    except (WebSocketDisconnect, OSError):
        pass
    except Exception:
        logger.exception("Ошибка WebSocket-соединения")
        with suppress(RuntimeError, OSError):
            await socket.close(code=1011)
    finally:
        if connection is not None:
            await hub.disconnect(connection)
