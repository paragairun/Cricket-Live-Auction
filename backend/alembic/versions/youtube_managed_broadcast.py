"""Persist managed YouTube broadcast worker state and encrypted ingest details.

Revision ID: youtube_managed_broadcast
Revises: youtube_live_connection
"""
import sqlalchemy as sa
from alembic import op

revision = "youtube_managed_broadcast"
down_revision = "youtube_live_connection"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("youtube_live_connections", sa.Column("encrypted_ingestion_address", sa.Text(), nullable=True))
    op.add_column("youtube_live_connections", sa.Column("encrypted_stream_key", sa.Text(), nullable=True))
    op.add_column("youtube_live_connections", sa.Column("capture_user_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_youtube_capture_user", "youtube_live_connections", "users",
        ["capture_user_id"], ["id"], ondelete="SET NULL",
    )
    op.add_column("youtube_live_connections", sa.Column("worker_desired_state", sa.String(length=20), nullable=False, server_default="stopped"))
    op.add_column("youtube_live_connections", sa.Column("worker_status", sa.String(length=20), nullable=False, server_default="idle"))
    op.add_column("youtube_live_connections", sa.Column("worker_error", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("youtube_live_connections", "worker_error")
    op.drop_column("youtube_live_connections", "worker_status")
    op.drop_column("youtube_live_connections", "worker_desired_state")
    op.drop_constraint("fk_youtube_capture_user", "youtube_live_connections", type_="foreignkey")
    op.drop_column("youtube_live_connections", "capture_user_id")
    op.drop_column("youtube_live_connections", "encrypted_stream_key")
    op.drop_column("youtube_live_connections", "encrypted_ingestion_address")
