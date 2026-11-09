"""Отображаемое имя и описание профиля."""
from alembic import op
import sqlalchemy as sa


revision = "0003_user_profiles"
down_revision = "0002_message_files"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("display_name", sa.String(64), nullable=True))
    op.add_column("users", sa.Column("bio", sa.String(280), nullable=False, server_default=""))


def downgrade():
    op.drop_column("users", "bio")
    op.drop_column("users", "display_name")
