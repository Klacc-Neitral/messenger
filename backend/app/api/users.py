from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy import select

from app.dependencies import ApiError, CurrentUser, Session
from app.models import ChannelMember, User
from app.schemas import UpdateProfile, UserProfile, UserPublic


router = APIRouter(prefix="/users", tags=["Пользователи"])


def user_channels(user_id: UUID):
    return select(ChannelMember.channel_id).where(ChannelMember.user_id == user_id)


@router.get("/me", response_model=UserProfile)
async def me(user: CurrentUser):
    return user


@router.put("/me", response_model=UserProfile)
async def update_profile(body: UpdateProfile, request: Request, user: CurrentUser, session: Session):
    account = await session.get(User, user.id)
    if (account.display_name, account.bio) == (body.display_name, body.bio):
        return account
    account.display_name = body.display_name
    account.bio = body.bio
    peers = list(await session.scalars(select(ChannelMember.user_id).where(
        ChannelMember.channel_id.in_(user_channels(user.id)),
    ).distinct()))
    await session.commit()
    await request.app.state.hub.broadcast([user.id, *peers], "profile.updated", {"user_id": user.id})
    return account


@router.get("/by-username/{username}", response_model=UserPublic)
async def by_username(username: str, user: CurrentUser, session: Session):
    found = await session.scalar(select(User).where(User.username == username.lower()))
    if found is None:
        raise ApiError(404, "USER_NOT_FOUND", "Пользователь не найден")
    return found


@router.get("/{user_id}", response_model=UserProfile)
async def profile(user_id: UUID, user: CurrentUser, session: Session):
    if user_id == user.id:
        return user
    shared_channel = select(ChannelMember.channel_id).where(
        ChannelMember.user_id == user_id,
        ChannelMember.channel_id.in_(user_channels(user.id)),
    ).exists()
    found = await session.scalar(select(User).where(User.id == user_id, shared_channel))
    if found is None:
        raise ApiError(404, "USER_NOT_FOUND", "Профиль недоступен")
    return found
