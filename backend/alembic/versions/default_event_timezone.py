"""Add the platform default time zone and event time zone.

Revision ID: default_event_timezone
Revises: event_profile_fields
"""
from typing import Sequence, Union
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision: str = "default_event_timezone"
down_revision: Union[str, None] = "event_profile_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=100), primary_key=True),
        sa.Column("value", sa.String(length=500), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.bulk_insert(
        sa.table(
            "app_settings",
            sa.column("key", sa.String),
            sa.column("value", sa.String),
            sa.column("updated_at", sa.DateTime(timezone=True)),
        ),
        [{
            "key": "default_timezone",
            "value": "Asia/Kolkata",
            "updated_at": datetime.now(timezone.utc),
        }],
    )
    op.add_column(
        "auction_events",
        sa.Column(
            "timezone", sa.String(length=64),
            nullable=False, server_default="Asia/Kolkata",
        ),
    )


def downgrade() -> None:
    op.drop_column("auction_events", "timezone")
    op.drop_table("app_settings")
