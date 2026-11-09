"""Вложения к сообщениям."""
from alembic import op
import sqlalchemy as sa


revision = "0002_message_files"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "message_files",
        sa.Column("message_id", sa.BigInteger(), sa.ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.CheckConstraint(
            "size BETWEEN 1 AND 10485760 AND size = octet_length(content)",
            name="ck_message_files_size",
        ),
    )


def downgrade():
    op.drop_table("message_files")
