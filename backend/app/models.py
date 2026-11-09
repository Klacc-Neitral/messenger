from __future__ import annotations

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint,
    Identity, Index, Integer, LargeBinary, String, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("username ~ '^[a-z0-9_]{3,32}$'", name="ck_users_username"),
        UniqueConstraint("username", name="uq_users_username"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    username: Mapped[str] = mapped_column(String(32))
    password_hash: Mapped[str] = mapped_column(Text)
    display_name: Mapped[str | None] = mapped_column(String(64))
    bio: Mapped[str] = mapped_column(String(280), server_default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class Channel(Base):
    __tablename__ = "channels"
    __table_args__ = (
        CheckConstraint(
            "(kind = 'direct' AND title IS NULL AND direct_user_low IS NOT NULL "
            "AND direct_user_high IS NOT NULL AND direct_user_low < direct_user_high) OR "
            "(kind = 'group' AND title IS NOT NULL AND char_length(btrim(title)) > 0 "
            "AND direct_user_low IS NULL AND direct_user_high IS NULL)",
            name="ck_channels_kind",
        ),
        UniqueConstraint("direct_user_low", "direct_user_high", name="uq_channels_direct_pair"),
        ForeignKeyConstraint(
            ["id", "last_message_id"], ["messages.channel_id", "messages.id"],
            name="fk_channels_last_message", use_alter=True,
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    kind: Mapped[str] = mapped_column(String(6))
    title: Mapped[str | None] = mapped_column(String(100))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    direct_user_low: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    direct_user_high: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    last_message_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class ChannelMember(Base):
    __tablename__ = "channel_members"
    __table_args__ = (Index("ix_channel_members_user_channel", "user_id", "channel_id"),)

    channel_id: Mapped[UUID] = mapped_column(ForeignKey("channels.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("channel_id", "id", name="uq_messages_channel_id"),
        UniqueConstraint(
            "channel_id", "sender_id", "client_message_id", name="uq_messages_client_id"
        ),
        ForeignKeyConstraint(
            ["channel_id", "sender_id"], ["channel_members.channel_id", "channel_members.user_id"],
            name="fk_messages_sender_member",
        ),
        CheckConstraint("text ~ '[^[:space:]]'", name="ck_messages_text"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    channel_id: Mapped[UUID] = mapped_column(ForeignKey("channels.id"))
    sender_id: Mapped[UUID] = mapped_column()
    client_message_id: Mapped[UUID] = mapped_column()
    text: Mapped[str] = mapped_column(String(4096))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )
    attachment: Mapped[MessageFile | None] = relationship(lazy="joined")


class MessageFile(Base):
    __tablename__ = "message_files"
    __table_args__ = (
        CheckConstraint(
            "size BETWEEN 1 AND 10485760 AND size = octet_length(content)",
            name="ck_message_files_size",
        ),
    )

    message_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String(255))
    size: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    # История и последние сообщения загружают только метаданные вложения.
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True, deferred_raiseload=True)


class ReadReceipt(Base):
    __tablename__ = "read_receipts"
    __table_args__ = (
        ForeignKeyConstraint(
            ["channel_id", "user_id"], ["channel_members.channel_id", "channel_members.user_id"],
            name="fk_read_receipts_member",
        ),
        ForeignKeyConstraint(
            ["channel_id", "last_read_message_id"], ["messages.channel_id", "messages.id"],
            name="fk_read_receipts_message",
        ),
        CheckConstraint(
            "(last_read_message_id IS NULL) = (read_at IS NULL)", name="ck_read_receipts_time"
        ),
    )

    channel_id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(primary_key=True)
    last_read_message_id: Mapped[int | None] = mapped_column(BigInteger)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
