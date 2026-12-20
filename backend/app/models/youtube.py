"""Per-event YouTube OAuth credentials and live broadcast metadata."""
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class YouTubeLiveConnection(Base):
    __tablename__ = "youtube_live_connections"
    __table_args__ = (UniqueConstraint("event_id", name="uq_youtube_live_event"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("auction_events.id", ondelete="CASCADE"), nullable=False, index=True)
    connected_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    channel_id: Mapped[str] = mapped_column(String(128), nullable=False)
    channel_title: Mapped[str] = mapped_column(String(255), nullable=False)
    encrypted_refresh_token: Mapped[str] = mapped_column(Text, nullable=False)
    encrypted_ingestion_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    encrypted_stream_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    capture_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    worker_desired_state: Mapped[str] = mapped_column(String(20), default="stopped", nullable=False)
    worker_status: Mapped[str] = mapped_column(String(20), default="idle", nullable=False)
    worker_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    broadcast_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    video_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    watch_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False)
