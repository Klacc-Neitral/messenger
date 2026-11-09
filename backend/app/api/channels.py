from collections import defaultdict
from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from app.dependencies import ApiError, CurrentUser, Session, require_channel
from app.models import Channel, ChannelMember, Message, ReadReceipt, User
from app.schemas import (
    ChannelList, ChannelMemberOut, ChannelOut, CreateChannel, MessageOut,
    ReadReceiptOut, ReadRequest,
)


router = APIRouter(prefix="/channels", tags=["Каналы"])


async def channel_user_ids(session, channel_id):
    return list(await session.scalars(
        select(ChannelMember.user_id).where(ChannelMember.channel_id == channel_id)
    ))


async def render_channels(session, channels, viewer_id, hub):
    if not channels:
        return []
    ids = [channel.id for channel in channels]
    members = defaultdict(list)
    rows = await session.execute(
        select(ChannelMember.channel_id, User).join(User, User.id == ChannelMember.user_id)
        .where(ChannelMember.channel_id.in_(ids)).order_by(User.username, User.id)
    )
    for channel_id, member in rows:
        members[channel_id].append(ChannelMemberOut(
            id=member.id, username=member.username, display_name=member.display_name, online=hub.is_online(member.id)
        ))
    receipts = defaultdict(list)
    for receipt in await session.scalars(select(ReadReceipt).where(ReadReceipt.channel_id.in_(ids))):
        receipts[receipt.channel_id].append(ReadReceiptOut.model_validate(receipt))
    last_ids = [channel.last_message_id for channel in channels if channel.last_message_id is not None]
    last_messages = {
        message.id: MessageOut.model_validate(message)
        for message in await session.scalars(select(Message).where(Message.id.in_(last_ids)))
    }
    unread = dict((await session.execute(
        select(Message.channel_id, func.count(Message.id))
        .join(ReadReceipt, (ReadReceipt.channel_id == Message.channel_id) & (ReadReceipt.user_id == viewer_id))
        .where(
            Message.channel_id.in_(ids), Message.sender_id != viewer_id,
            Message.id > func.coalesce(ReadReceipt.last_read_message_id, 0),
        ).group_by(Message.channel_id)
    )).all())
    return [ChannelOut(
        id=channel.id, kind=channel.kind, title=channel.title, created_by=channel.created_by,
        created_at=channel.created_at, members=members[channel.id],
        last_message=last_messages.get(channel.last_message_id),
        unread_count=unread.get(channel.id, 0), read_receipts=receipts[channel.id],
    ) for channel in channels]


@router.post("", response_model=ChannelOut, status_code=201)
async def create_channel(body: CreateChannel, request: Request, response: Response, user: CurrentUser, session: Session):
    if user.id in body.member_ids:
        raise ApiError(422, "INVALID_MEMBERS", "Создатель добавляется автоматически")
    member_ids = [user.id, *body.member_ids]
    found = set(await session.scalars(select(User.id).where(User.id.in_(member_ids))))
    if found != set(member_ids):
        raise ApiError(404, "USER_NOT_FOUND", "Один из участников не найден")
    created = True
    if body.kind == "direct":
        low, high = sorted(member_ids)
        channel_id = await session.scalar(insert(Channel).values(
            id=uuid4(), kind="direct", created_by=user.id,
            direct_user_low=low, direct_user_high=high,
        ).on_conflict_do_nothing(
            index_elements=["direct_user_low", "direct_user_high"]
        ).returning(Channel.id))
        if channel_id is None:
            created = False
            channel_id = await session.scalar(select(Channel.id).where(
                Channel.direct_user_low == low, Channel.direct_user_high == high
            ))
        channel = await session.get(Channel, channel_id)
    else:
        channel = Channel(kind="group", title=body.title, created_by=user.id)
        session.add(channel)
        await session.flush()
    if created:
        session.add_all([ChannelMember(channel_id=channel.id, user_id=member_id) for member_id in member_ids])
        await session.flush()
        session.add_all([ReadReceipt(channel_id=channel.id, user_id=member_id) for member_id in member_ids])
    await session.commit()
    if created:
        await request.app.state.hub.broadcast(member_ids, "channel.updated", {"channel_id": channel.id})
    else:
        response.status_code = 200
    return (await render_channels(session, [channel], user.id, request.app.state.hub))[0]


@router.get("", response_model=ChannelList)
async def list_channels(request: Request, user: CurrentUser, session: Session):
    channels = list(await session.scalars(
        select(Channel).join(ChannelMember, ChannelMember.channel_id == Channel.id)
        .outerjoin(Message, Message.id == Channel.last_message_id)
        .where(ChannelMember.user_id == user.id)
        .order_by(func.coalesce(Message.created_at, Channel.created_at).desc(), Channel.id.desc())
    ))
    return ChannelList(items=await render_channels(session, channels, user.id, request.app.state.hub))


@router.get("/{channel_id}", response_model=ChannelOut)
async def get_channel(channel_id: UUID, request: Request, user: CurrentUser, session: Session):
    channel = await require_channel(session, channel_id, user.id)
    return (await render_channels(session, [channel], user.id, request.app.state.hub))[0]


@router.put("/{channel_id}/read", response_model=ReadReceiptOut)
async def mark_read(channel_id: UUID, body: ReadRequest, request: Request, user: CurrentUser, session: Session):
    await require_channel(session, channel_id, user.id, lock=True)
    message = await session.get(Message, int(body.message_id))
    if message is None or message.channel_id != channel_id:
        raise ApiError(422, "INVALID_MESSAGE", "Сообщение не принадлежит каналу")
    receipt = await session.get(ReadReceipt, (channel_id, user.id))
    changed = receipt.last_read_message_id is None or message.id > receipt.last_read_message_id
    if changed:
        receipt.last_read_message_id = message.id
        receipt.read_at = datetime.now(timezone.utc)
    member_ids = await channel_user_ids(session, channel_id)
    await session.commit()
    result = ReadReceiptOut.model_validate(receipt)
    if changed:
        await request.app.state.hub.broadcast(member_ids, "read.updated", result.model_dump(mode="json"))
        await request.app.state.hub.broadcast(member_ids, "channel.updated", {"channel_id": channel_id})
    return result
