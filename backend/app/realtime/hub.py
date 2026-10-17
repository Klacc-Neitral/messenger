import asyncio
import logging
import time
from collections import defaultdict
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.models import ChannelMember


logger = logging.getLogger(__name__)


@dataclass(eq=False)
class Connection:
    socket: WebSocket
    user_id: UUID
    expires_at: int
    id: UUID = field(default_factory=uuid4)
    last_seen: float = field(default_factory=time.monotonic)
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    dead: bool = False


@dataclass
class TypingState:
    user_id: UUID
    deadline: float
    updated_at: float
    member_ids: list[UUID]


class Hub:
    def __init__(self, sessions):
        self.sessions = sessions
        self.connections: dict[UUID, Connection] = {}
        self.by_user: dict[UUID, set[UUID]] = defaultdict(set)
        self.typing: dict[tuple[UUID, UUID], TypingState] = {}

    def is_online(self, user_id):
        return bool(self.by_user.get(user_id))

    def register(self, connection):
        was_online = self.is_online(connection.user_id)
        self.connections[connection.id] = connection
        self.by_user[connection.user_id].add(connection.id)
        return was_online

    async def send(self, connection, event, payload):
        if time.time() >= connection.expires_at:
            connection.dead = True
        if connection.dead:
            return False
        try:
            async with connection.send_lock:
                if connection.dead or time.time() >= connection.expires_at:
                    connection.dead = True
                    return False
                async with asyncio.timeout(2):
                    await connection.socket.send_json(jsonable_encoder({"event": event, "payload": payload}))
            return True
        except (TimeoutError, WebSocketDisconnect, RuntimeError, OSError):
            connection.dead = True
            return False

    async def broadcast(self, user_ids, event, payload):
        targets = [
            self.connections[connection_id]
            for user_id in set(user_ids)
            for connection_id in tuple(self.by_user.get(user_id, ()))
            if connection_id in self.connections
        ]
        await asyncio.gather(*(self.send(connection, event, payload) for connection in targets))

    async def presence(self, user_id):
        peer = aliased(ChannelMember)
        async with self.sessions() as session:
            peer_ids = list(await session.scalars(
                select(peer.user_id).join(ChannelMember, ChannelMember.channel_id == peer.channel_id)
                .where(ChannelMember.user_id == user_id).distinct()
            ))
        await self.broadcast(peer_ids, "presence.updated", {"user_id": user_id, "online": self.is_online(user_id)})

    async def emit_typing(self, user_id, channel_id, member_ids):
        now = time.monotonic()
        deadlines = [state.deadline for (_, current_channel), state in self.typing.items()
                     if current_channel == channel_id and state.user_id == user_id and state.deadline > now]
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=max(deadlines) - now) if deadlines else None
        await self.broadcast(member_ids, "typing.updated", {
            "channel_id": channel_id, "user_id": user_id,
            "is_typing": bool(deadlines), "expires_at": expires_at,
        })

    async def set_typing(self, connection, channel_id, is_typing, member_ids):
        key = (connection.id, channel_id)
        now = time.monotonic()
        previous = self.typing.get(key)
        if is_typing:
            if previous is not None and now - previous.updated_at < 2:
                return
            self.typing[key] = TypingState(connection.user_id, now + 5, now, member_ids)
        else:
            self.typing.pop(key, None)
        await self.emit_typing(connection.user_id, channel_id, member_ids)

    async def disconnect(self, connection):
        if self.connections.pop(connection.id, None) is None:
            return
        self.by_user[connection.user_id].discard(connection.id)
        if not self.by_user[connection.user_id]:
            del self.by_user[connection.user_id]
        affected = {}
        for key, state in list(self.typing.items()):
            if key[0] == connection.id:
                affected[key[1]] = state.member_ids
                del self.typing[key]
        for channel_id, member_ids in affected.items():
            await self.emit_typing(connection.user_id, channel_id, member_ids)
        if not self.is_online(connection.user_id):
            await self.presence(connection.user_id)

    async def maintain(self):
        while True:
            await asyncio.sleep(1)
            try:
                now = time.monotonic()
                affected = {}
                for key, state in list(self.typing.items()):
                    if state.deadline <= now:
                        affected[(state.user_id, key[1])] = state.member_ids
                        del self.typing[key]
                for (user_id, channel_id), member_ids in affected.items():
                    await self.emit_typing(user_id, channel_id, member_ids)
                for connection in list(self.connections.values()):
                    expired = time.time() >= connection.expires_at
                    if expired or connection.dead or now - connection.last_seen > 45:
                        await self.disconnect(connection)
                        with suppress(RuntimeError, OSError):
                            await connection.socket.close(code=4401 if expired else 4408)
            except Exception:
                logger.exception("Ошибка обслуживания WebSocket-соединений")

    async def stop(self):
        for connection in list(self.connections.values()):
            with suppress(RuntimeError, OSError):
                await connection.socket.close(code=1001)
        self.connections.clear()
        self.by_user.clear()
        self.typing.clear()
