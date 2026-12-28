from alembic import context

from overclock.db import Base, engine

bind = engine()
if bind is None:
    raise SystemExit("No database is set up. Run `uv run overclock-setup` in api/ first.")

with bind.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
