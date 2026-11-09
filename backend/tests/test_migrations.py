import asyncio
from uuid import uuid4

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.models import Base
from conftest import migration_config


def test_migrations_roundtrip_and_model_consistency(settings):
    schema = settings.database_schema + "_migration"

    async def check():
        engine = create_async_engine(settings.database_url, poolclass=NullPool,
                                     connect_args={"server_settings": {"search_path": schema}})
        try:
            async with engine.begin() as connection:
                await connection.execute(text(f'CREATE SCHEMA "{schema}"'))

                def roundtrip(sync):
                    config = migration_config(sync)
                    command.upgrade(config, "head")
                    command.downgrade(config, "base")
                    command.upgrade(config, "head")
                    differences = compare_metadata(MigrationContext.configure(sync), Base.metadata)
                    assert differences == [], differences

                await connection.run_sync(roundtrip)
        finally:
            async with engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            await engine.dispose()
    asyncio.run(check())


def test_upgrade_keeps_existing_users_and_messages(settings):
    schema = settings.database_schema + "_upgrade"

    async def check():
        engine = create_async_engine(settings.database_url, poolclass=NullPool,
                                     connect_args={"server_settings": {"search_path": schema}})
        try:
            async with engine.begin() as connection:
                await connection.execute(text(f'CREATE SCHEMA "{schema}"'))

                def upgrade(sync):
                    config = migration_config(sync)
                    command.upgrade(config, "0001_initial")
                    values = {"user": uuid4(), "channel": uuid4(), "client_id": uuid4()}
                    sync.execute(text("INSERT INTO users (id, username, password_hash) VALUES (:user, 'legacy', 'test-hash')"), values)
                    sync.execute(text("INSERT INTO channels (id, kind, title, created_by) VALUES (:channel, 'group', 'До миграции', :user)"), values)
                    sync.execute(text("INSERT INTO channel_members (channel_id, user_id) VALUES (:channel, :user)"), values)
                    message_id = sync.scalar(text("INSERT INTO messages (channel_id, sender_id, client_message_id, text) "
                                                  "VALUES (:channel, :user, :client_id, 'Старое сообщение') RETURNING id"), values)
                    command.upgrade(config, "head")
                    user = sync.execute(text("SELECT username, password_hash, display_name, bio FROM users WHERE id = :user"), values).one()
                    message = sync.execute(text("SELECT messages.text, message_files.name FROM messages "
                                                "LEFT JOIN message_files ON message_files.message_id = messages.id WHERE messages.id = :id"),
                                           {"id": message_id}).one()
                    assert tuple(user) == ("legacy", "test-hash", None, "")
                    assert tuple(message) == ("Старое сообщение", None)

                await connection.run_sync(upgrade)
        finally:
            async with engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            await engine.dispose()

    asyncio.run(check())
