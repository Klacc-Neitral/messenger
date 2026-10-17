from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import select

from app.api.channels import channel_user_ids
from app.dependencies import ApiError, CurrentUser, Session, require_channel
from app.models import Message
from app.schemas import MessageOut, MessagePage, SendMessage


router = APIRouter(prefix="/channels/{channel_id}/messages", tags=["Сообщения"])
Cursor = Annotated[str | None, Query(pattern=r"^[1-9][0-9]{0,18}$")]


@router.get("", response_model=MessagePage)
async def history(channel_id: UUID, user: CurrentUser, session: Session, before: Cursor = None, after: Cursor = None):
    await require_channel(session, channel_id, user.id)
    if before is not None and after is not None:
        raise ApiError(422, "INVALID_CURSOR", "Параметры before и after взаимоисключающие")
    cursor = before if before is not None else after
    if cursor is not None:
        if int(cursor) > 9_223_372_036_854_775_807:
            raise ApiError(422, "INVALID_CURSOR", "Курсор выходит за диапазон BIGINT")
        anchor = await session.get(Message, int(cursor))
        if anchor is None or anchor.channel_id != channel_id:
            raise ApiError(422, "INVALID_CURSOR", "Курсор не принадлежит каналу")
    query = select(Message).where(Message.channel_id == channel_id)
    if after is not None:
        query = query.where(Message.id > int(after)).order_by(Message.id)
    else:
        if before is not None:
            query = query.where(Message.id < int(before))
        query = query.order_by(Message.id.desc())
    rows = list(await session.scalars(query.limit(51)))
    has_more = len(rows) > 50
    rows = rows[:50]
    if after is None:
        rows.reverse()
    next_cursor = str(rows[-1 if after is not None else 0].id) if has_more else None
    return MessagePage(
        items=[MessageOut.model_validate(row) for row in rows],
        next_cursor=next_cursor, has_more=has_more,
    )


@router.post("", response_model=MessageOut, status_code=201)
async def send_message(channel_id: UUID, body: SendMessage, request: Request, response: Response, user: CurrentUser, session: Session):
    channel = await require_channel(session, channel_id, user.id, lock=True)
    existing = await session.scalar(select(Message).where(
        Message.channel_id == channel_id, Message.sender_id == user.id,
        Message.client_message_id == body.client_message_id,
    ))
    if existing is not None:
        if existing.text != body.text:
            raise ApiError(409, "MESSAGE_CONFLICT", "Этот client_message_id уже использован с другим текстом")
        response.status_code = 200
        return MessageOut.model_validate(existing)
    message = Message(channel_id=channel_id, sender_id=user.id, **body.model_dump())
    session.add(message)
    await session.flush()
    channel.last_message_id = message.id
    member_ids = await channel_user_ids(session, channel_id)
    await session.commit()
    result = MessageOut.model_validate(message)
    await request.app.state.hub.broadcast(member_ids, "message.created", {"message": result.model_dump(mode="json")})
    await request.app.state.hub.broadcast(member_ids, "channel.updated", {"channel_id": channel_id})
    return result
