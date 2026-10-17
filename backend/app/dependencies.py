from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Channel, ChannelMember, User
from app.security import decode_token


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        self.status_code = status_code
        self.code = code
        self.message = message


async def get_session(request: Request):
    async with request.app.state.sessions() as session:
        yield session


async def get_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))],
):
    try:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise jwt.InvalidTokenError("Отсутствует access JWT")
        claims = decode_token(credentials.credentials, "access", request.app.state.settings)
    except jwt.InvalidTokenError as error:
        raise ApiError(401, "INVALID_TOKEN", "Требуется действующий access JWT") from error
    async with request.app.state.sessions() as session:
        user = await session.get(User, UUID(claims["sub"]))
    if user is None:
        raise ApiError(401, "INVALID_TOKEN", "Пользователь токена не существует")
    return user


Session = Annotated[AsyncSession, Depends(get_session)]
CurrentUser = Annotated[User, Depends(get_user)]


async def require_channel(session: AsyncSession, channel_id: UUID, user_id: UUID, lock=False):
    if await session.get(ChannelMember, (channel_id, user_id)) is None:
        raise ApiError(404, "CHANNEL_NOT_FOUND", "Канал не найден")
    return await session.get(Channel, channel_id, with_for_update=lock)
