"""Default existing events to their owning admin for both operator roles.

Revision ID: admin_default_event_operators
Revises: spectator_squad_selection
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "admin_default_event_operators"
down_revision: Union[str, Sequence[str], None] = "spectator_squad_selection"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Preserve any organizer or auctioneer that was explicitly assigned.
    op.execute(
        sa.text(
            "UPDATE auction_events "
            "SET organizer_id = admin_id "
            "WHERE organizer_id IS NULL"
        )
    )
    op.execute(
        sa.text(
            "UPDATE auction_events "
            "SET auctioneer_id = admin_id "
            "WHERE auctioneer_id IS NULL"
        )
    )


def downgrade() -> None:
    # Existing operator assignments cannot safely be distinguished from
    # assignments made before this migration, so do not clear them.
    pass
