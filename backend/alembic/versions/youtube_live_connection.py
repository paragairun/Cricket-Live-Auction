"""Store encrypted YouTube channel credentials per event.

Revision ID: youtube_live_connection
Revises: admin_default_event_operators, spectator_presentation_drawer
"""
import sqlalchemy as sa
from alembic import op

revision = "youtube_live_connection"
down_revision = ("admin_default_event_operators", "spectator_presentation_drawer")
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "youtube_live_connections",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("auction_events.id", ondelete="CASCADE"), nullable=False),
        sa.Column("connected_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("channel_id", sa.String(length=128), nullable=False),
        sa.Column("channel_title", sa.String(length=255), nullable=False),
        sa.Column("encrypted_refresh_token", sa.Text(), nullable=False),
        sa.Column("broadcast_id", sa.String(length=128), nullable=True),
        sa.Column("video_id", sa.String(length=128), nullable=True),
        sa.Column("watch_url", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("event_id", name="uq_youtube_live_event"),
    )
    op.create_index("ix_youtube_live_connections_event_id", "youtube_live_connections", ["event_id"])


def downgrade() -> None:
    op.drop_index("ix_youtube_live_connections_event_id", table_name="youtube_live_connections")
    op.drop_table("youtube_live_connections")
