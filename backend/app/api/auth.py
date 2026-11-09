import asyncio
from uuid import UUID

import jwt
from fastapi import APIRouter, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.dependencies import ApiError, Session
from app.models import User
from app.schemas import AuthResponse, Credentials, RefreshRequest, RefreshResponse, UserProfile
from app.security import create_token, decode_token, dummy_hash, hash_password, verify_password


router = APIRouter(prefix="/auth", tags=["Авторизация"])


def auth_response(user, settings):
    return AuthResponse(
        user=UserProfile.model_validate(user),
        access_token=create_token(user.id, "access", settings),
        refresh_token=create_token(user.id, "refresh", settings),
        expires_in=settings.access_seconds, refresh_expires_in=settings.refresh_seconds,
    )


@router.post("/register", response_model=AuthResponse, status_code=201)
async def register(body: Credentials, request: Request, session: Session):
    user = User(username=body.username, password_hash=await asyncio.to_thread(hash_password, body.password))
    session.add(user)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise ApiError(409, "USERNAME_TAKEN", "Этот username уже занят") from error
    return auth_response(user, request.app.state.settings)


@router.post("/login", response_model=AuthResponse)
async def login(body: Credentials, request: Request, session: Session):
    user = await session.scalar(select(User).where(User.username == body.username))
    valid = await asyncio.to_thread(
        verify_password, body.password, user.password_hash if user else dummy_hash
    )
    if not valid or user is None:
        raise ApiError(401, "INVALID_CREDENTIALS", "Неверный username или пароль")
    return auth_response(user, request.app.state.settings)


@router.post("/refresh", response_model=RefreshResponse)
async def refresh(body: RefreshRequest, request: Request, session: Session):
    settings = request.app.state.settings
    try:
        claims = decode_token(body.refresh_token, "refresh", settings)
    except jwt.InvalidTokenError as error:
        raise ApiError(401, "INVALID_REFRESH_TOKEN", "Недействительный refresh JWT") from error
    user = await session.get(User, UUID(claims["sub"]))
    if user is None:
        raise ApiError(401, "INVALID_REFRESH_TOKEN", "Пользователь токена не существует")
    return RefreshResponse(access_token=create_token(user.id, "access", settings), expires_in=settings.access_seconds)
