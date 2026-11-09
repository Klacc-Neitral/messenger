from datetime import datetime
from typing import Annotated, Literal
from unicodedata import category
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class Credentials(Schema):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value):
        return value.lower()


class UserPublic(Schema):
    id: UUID
    username: str
    display_name: str | None = None


class UserProfile(UserPublic):
    bio: str


class UpdateProfile(Schema):
    display_name: str | None = Field(max_length=64)
    bio: str = Field(max_length=280)

    @field_validator("display_name", "bio", mode="before")
    @classmethod
    def normalize_profile_text(cls, value, info: ValidationInfo):
        if not isinstance(value, str):
            return value
        is_bio = info.field_name == "bio"
        if is_bio:
            value = value.replace("\r\n", "\n").replace("\r", "\n")
        value = value.strip()
        if any(category(char) in {"Cc", "Cs"} and not (is_bio and char == "\n") for char in value):
            raise ValueError("Уберите управляющие символы из профиля")
        return value if is_bio else value or None


class ChannelMemberOut(UserPublic):
    online: bool


class RefreshRequest(Schema):
    refresh_token: str = Field(min_length=1, max_length=8192)


class RefreshResponse(Schema):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int = 900


class AuthResponse(RefreshResponse):
    user: UserProfile
    refresh_token: str
    refresh_expires_in: int = 2_592_000


class CreateChannel(Schema):
    kind: Literal["direct", "group"]
    member_ids: list[UUID] = Field(min_length=1)
    title: str | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def validate_channel(self):
        if len(set(self.member_ids)) != len(self.member_ids):
            raise ValueError("Участники не должны повторяться")
        if self.kind == "direct" and (len(self.member_ids) != 1 or self.title is not None):
            raise ValueError("Личному каналу нужен один собеседник и не нужно название")
        if self.kind == "group":
            self.title = self.title.strip() if self.title else None
            if not self.title:
                raise ValueError("Укажите название группы")
        return self


class SendMessage(Schema):
    client_message_id: UUID
    text: str = Field(min_length=1, max_length=4096)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value):
        if not value.strip():
            raise ValueError("Сообщение не может состоять из пробелов")
        return value


MessageId = Annotated[str, Field(pattern=r"^[1-9][0-9]*$", max_length=19)]


class ReadRequest(Schema):
    message_id: MessageId

    @field_validator("message_id")
    @classmethod
    def validate_id(cls, value):
        if int(value) > 9_223_372_036_854_775_807:
            raise ValueError("Идентификатор сообщения выходит за диапазон BIGINT")
        return value


class AttachmentOut(Schema):
    name: str
    size: int


class MessageOut(Schema):
    id: str
    channel_id: UUID
    sender_id: UUID
    client_message_id: UUID
    text: str
    created_at: datetime
    attachment: AttachmentOut | None = None

    @field_validator("id", mode="before")
    @classmethod
    def stringify_id(cls, value):
        return str(value)


class ReadReceiptOut(Schema):
    channel_id: UUID
    user_id: UUID
    last_read_message_id: str | None
    read_at: datetime | None

    @field_validator("last_read_message_id", mode="before")
    @classmethod
    def stringify_id(cls, value):
        return None if value is None else str(value)


class ChannelOut(Schema):
    id: UUID
    kind: Literal["direct", "group"]
    title: str | None
    created_by: UUID
    created_at: datetime
    members: list[ChannelMemberOut]
    last_message: MessageOut | None
    unread_count: int
    read_receipts: list[ReadReceiptOut]


class ChannelList(Schema):
    items: list[ChannelOut]


class MessagePage(Schema):
    items: list[MessageOut]
    next_cursor: str | None
    has_more: bool


class WsFrame(Schema):
    event: str
    payload: dict


class WsAuth(Schema):
    access_token: str = Field(min_length=1, max_length=8192)


class WsPing(Schema):
    nonce: UUID


class WsTyping(Schema):
    channel_id: UUID
    is_typing: bool = Field(strict=True)
