"""Пользователи, каналы, сообщения и отметки прочтения."""
from alembic import op
import sqlalchemy as sa


revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("username", sa.String(32), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("clock_timestamp()")),
        sa.CheckConstraint("username ~ '^[a-z0-9_]{3,32}$'", name="ck_users_username"),
        sa.UniqueConstraint("username", name="uq_users_username"),
    )
    op.create_table(
        "channels",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(6), nullable=False),
        sa.Column("title", sa.String(100), nullable=True),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("direct_user_low", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("direct_user_high", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("last_message_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("clock_timestamp()")),
        sa.CheckConstraint(
            "(kind = 'direct' AND title IS NULL AND direct_user_low IS NOT NULL "
            "AND direct_user_high IS NOT NULL AND direct_user_low < direct_user_high) OR "
            "(kind = 'group' AND title IS NOT NULL AND char_length(btrim(title)) > 0 "
            "AND direct_user_low IS NULL AND direct_user_high IS NULL)", name="ck_channels_kind",
        ),
        sa.UniqueConstraint("direct_user_low", "direct_user_high", name="uq_channels_direct_pair"),
    )
    op.create_table(
        "channel_members",
        sa.Column("channel_id", sa.Uuid(), sa.ForeignKey("channels.id"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("clock_timestamp()")),
    )
    op.create_index("ix_channel_members_user_channel", "channel_members", ["user_id", "channel_id"])
    op.create_table(
        "messages",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column("channel_id", sa.Uuid(), sa.ForeignKey("channels.id"), nullable=False),
        sa.Column("sender_id", sa.Uuid(), nullable=False),
        sa.Column("client_message_id", sa.Uuid(), nullable=False),
        sa.Column("text", sa.String(4096), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("clock_timestamp()")),
        sa.UniqueConstraint("channel_id", "id", name="uq_messages_channel_id"),
        sa.UniqueConstraint("channel_id", "sender_id", "client_message_id", name="uq_messages_client_id"),
        sa.ForeignKeyConstraint(
            ["channel_id", "sender_id"], ["channel_members.channel_id", "channel_members.user_id"],
            name="fk_messages_sender_member",
        ),
        sa.CheckConstraint("text ~ '[^[:space:]]'", name="ck_messages_text"),
    )
    op.create_foreign_key("fk_channels_last_message", "channels", "messages", ["id", "last_message_id"], ["channel_id", "id"])
    op.create_table(
        "read_receipts",
        sa.Column("channel_id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), primary_key=True),
        sa.Column("last_read_message_id", sa.BigInteger(), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["channel_id", "user_id"], ["channel_members.channel_id", "channel_members.user_id"],
            name="fk_read_receipts_member",
        ),
        sa.ForeignKeyConstraint(
            ["channel_id", "last_read_message_id"], ["messages.channel_id", "messages.id"],
            name="fk_read_receipts_message",
        ),
        sa.CheckConstraint("(last_read_message_id IS NULL) = (read_at IS NULL)", name="ck_read_receipts_time"),
    )


def downgrade():
    op.drop_table("read_receipts")
    op.drop_constraint("fk_channels_last_message", "channels", type_="foreignkey")
    op.drop_table("messages")
    op.drop_index("ix_channel_members_user_channel", table_name="channel_members")
    op.drop_table("channel_members")
    op.drop_table("channels")
    op.drop_table("users")
