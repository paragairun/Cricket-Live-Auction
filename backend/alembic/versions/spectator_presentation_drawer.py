"""Persist the operator-opened Players and No Bid presentation drawer.

Revision ID: spectator_presentation_drawer
Revises: spectator_squad_selection
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "spectator_presentation_drawer"
down_revision: Union[str, Sequence[str], None] = "spectator_squad_selection"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "auction_events",
        sa.Column("presentation_drawer", sa.String(length=20), nullable=False, server_default="none"),
    )


def downgrade() -> None:
    op.drop_column("auction_events", "presentation_drawer")
