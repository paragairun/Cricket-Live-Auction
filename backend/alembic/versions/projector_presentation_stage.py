"""Persist the operator-controlled projector presentation stage.

Revision ID: projector_presentation_stage
Revises: default_event_timezone
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "projector_presentation_stage"
down_revision: Union[str, None] = "default_event_timezone"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "auction_events",
        sa.Column("presentation_stage", sa.String(length=20), nullable=False, server_default="welcome"),
    )


def downgrade() -> None:
    op.drop_column("auction_events", "presentation_stage")
