"""Persist the selected team in the shared Squad Overview presentation.

Revision ID: spectator_squad_selection
Revises: projector_presentation_stage, default_event_timezone
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "spectator_squad_selection"
down_revision: Union[str, Sequence[str], None] = (
    "projector_presentation_stage",
    "default_event_timezone",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "auction_events",
        sa.Column("selected_squad_team_id", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("auction_events", "selected_squad_team_id")
