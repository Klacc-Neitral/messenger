import asyncio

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
