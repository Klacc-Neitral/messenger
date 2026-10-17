from fastapi import APIRouter
from sqlalchemy import select

from app.dependencies import ApiError, CurrentUser, Session
from app.models import User
from app.schemas import UserPublic


router = APIRouter(prefix="/users", tags=["Пользователи"])


@router.get("/me", response_model=UserPublic)
async def me(user: CurrentUser):
    return user


@router.get("/by-username/{username}", response_model=UserPublic)
async def by_username(username: str, user: CurrentUser, session: Session):
    found = await session.scalar(select(User).where(User.username == username.lower()))
    if found is None:
        raise ApiError(404, "USER_NOT_FOUND", "Пользователь не найден")
    return found
