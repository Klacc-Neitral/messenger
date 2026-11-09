from hashlib import sha256
from typing import Annotated
from urllib.parse import quote, unquote
from uuid import UUID

from fastapi import APIRouter, Header, Query, Request, Response
from sqlalchemy import select

from app.api.channels import channel_user_ids
from app.dependencies import ApiError, CurrentUser, Session, require_channel
from app.models import Message, MessageFile
from app.schemas import MessageId, MessageOut, MessagePage, SendMessage


router = APIRouter(prefix="/channels/{channel_id}/messages", tags=["Сообщения"])
Cursor = Annotated[str | None, Query(pattern=r"^[1-9][0-9]{0,18}$")]
MAX_FILE_BYTES = 10 * 1024 * 1024
FILE_MEDIA_TYPE = "application/octet-stream"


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


async def save_message(channel_id, user_id, session, request, response, client_message_id, text, attachment=None):
    channel = await require_channel(session, channel_id, user_id, lock=True)
    existing = await session.scalar(select(Message).where(
        Message.channel_id == channel_id, Message.sender_id == user_id,
        Message.client_message_id == client_message_id,
    ))
    if existing is not None:
        old = existing.attachment
        same_file = old is None and attachment is None or (
            old is not None and attachment is not None
            and (old.name, old.size, old.sha256) == (attachment.name, attachment.size, attachment.sha256)
        )
        if existing.text != text or not same_file:
            raise ApiError(409, "MESSAGE_CONFLICT", "Этот client_message_id уже использован для другого сообщения")
        response.status_code = 200
        return MessageOut.model_validate(existing)
    message = Message(
        channel_id=channel_id, sender_id=user_id, client_message_id=client_message_id,
        text=text, attachment=attachment,
    )
    session.add(message)
    await session.flush()
    channel.last_message_id = message.id
    member_ids = await channel_user_ids(session, channel_id)
    await session.commit()
    result = MessageOut.model_validate(message)
    await request.app.state.hub.broadcast(member_ids, "message.created", {"message": result.model_dump(mode="json")})
    await request.app.state.hub.broadcast(member_ids, "channel.updated", {"channel_id": channel_id})
    return result


@router.post("", response_model=MessageOut, status_code=201)
async def send_message(channel_id: UUID, body: SendMessage, request: Request, response: Response, user: CurrentUser, session: Session):
    return await save_message(channel_id, user.id, session, request, response, body.client_message_id, body.text)


def decode_file_name(value: str) -> str:
    try:
        name = unquote(value, errors="strict")
    except UnicodeDecodeError as error:
        raise ApiError(422, "INVALID_FILE_NAME", "Имя файла должно быть в UTF-8") from error
    if (not name or name != name.strip() or name.endswith(".") or len(name.encode("utf-8")) > 240
            or any(char in '<>:"/\\|?*' or ord(char) < 32 or 127 <= ord(char) <= 159 for char in name)):
        raise ApiError(422, "INVALID_FILE_NAME", "Недопустимое имя файла или имя длиннее 240 байт")
    return name


@router.post(
    "/file", response_model=MessageOut, status_code=201,
    openapi_extra={"requestBody": {"required": True, "content": {
        FILE_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}},
    }}},
)
async def send_file(
    channel_id: UUID, client_message_id: UUID, request: Request, response: Response,
    user: CurrentUser, session: Session,
    file_name: Annotated[str, Header(alias="X-File-Name", min_length=1, max_length=720)],
):
    await require_channel(session, channel_id, user.id)
    # Не держим соединение с БД, пока клиент загружает файл.
    await session.rollback()
    name = decode_file_name(file_name)
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != FILE_MEDIA_TYPE:
        raise ApiError(415, "INVALID_FILE_TYPE", "Ожидается application/octet-stream")
    length = request.headers.get("content-length", "")
    if length.isdecimal() and int(length) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", "Максимальный размер файла — 10 МиБ")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_FILE_BYTES:
            raise ApiError(413, "FILE_TOO_LARGE", "Максимальный размер файла — 10 МиБ")
        content.extend(chunk)
    if not content:
        raise ApiError(422, "EMPTY_FILE", "Файл пуст")
    attachment = MessageFile(name=name, size=len(content), sha256=sha256(content).hexdigest(), content=bytes(content))
    # Имя также в text, чтобы прежние клиенты могли отобразить это сообщение.
    return await save_message(channel_id, user.id, session, request, response, client_message_id, name, attachment)


@router.get("/{message_id}/file", response_class=Response, responses={200: {"content": {
    FILE_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}},
}}})
async def download_file(channel_id: UUID, message_id: MessageId, user: CurrentUser, session: Session):
    await require_channel(session, channel_id, user.id)
    if int(message_id) > 9_223_372_036_854_775_807:
        raise ApiError(404, "FILE_NOT_FOUND", "Файл не найден")
    row = (await session.execute(
        select(MessageFile.name, MessageFile.content).join(Message, Message.id == MessageFile.message_id)
        .where(Message.channel_id == channel_id, MessageFile.message_id == int(message_id))
    )).one_or_none()
    if row is None:
        raise ApiError(404, "FILE_NOT_FOUND", "Файл не найден")
    name, content = row
    return Response(content, media_type=FILE_MEDIA_TYPE, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(name, safe='')}",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
