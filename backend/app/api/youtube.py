"""YouTube Live account connection and broadcast management."""
import logging
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import hash_password
from app.core.deps import EVENT_ADMIN, EVENT_ORGANIZER, EventContext, event_roles_for, require_event_access
from app.models.auction import AuctionEvent
from app.models.youtube import YouTubeLiveConnection
from app.models.user import ROLE_VIEWER, User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/youtube", tags=["youtube-live"])
ManageCtx = Depends(require_event_access(EVENT_ORGANIZER, EVENT_ADMIN))
GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
YOUTUBE_API = "https://www.googleapis.com/youtube/v3"


def _configured() -> bool:
    return bool(settings.YOUTUBE_CLIENT_ID and settings.YOUTUBE_CLIENT_SECRET and settings.YOUTUBE_REDIRECT_URI and settings.YOUTUBE_TOKEN_ENCRYPTION_KEY)


def _fernet() -> Fernet:
    key = settings.YOUTUBE_TOKEN_ENCRYPTION_KEY
    if not key:
        raise HTTPException(status_code=503, detail="YouTube integration is not configured by the platform administrator.")
    try:
        return Fernet(key.encode("ascii"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail="YOUTUBE_TOKEN_ENCRYPTION_KEY must be a valid Fernet key.") from exc


def _public_connection(connection: YouTubeLiveConnection | None) -> dict:
    if not connection:
        return {"connected": False, "video_id": None, "watch_url": None}
    return {
        "connected": True,
        "channel_title": connection.channel_title,
        "video_id": connection.video_id,
        "watch_url": connection.watch_url,
        "broadcast_status": connection.worker_status or "idle",
        "broadcast_error": connection.worker_error,
    }


async def _access_token(connection: YouTubeLiveConnection) -> str:
    try:
        refresh_token = _fernet().decrypt(connection.encrypted_refresh_token.encode()).decode()
    except (InvalidToken, ValueError) as exc:
        logger.exception("Unable to decrypt YouTube refresh token for event %s", connection.event_id)
        raise HTTPException(status_code=503, detail="Stored YouTube credentials cannot be decrypted. Reconnect the channel.") from exc
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(GOOGLE_TOKEN, data={
            "client_id": settings.YOUTUBE_CLIENT_ID,
            "client_secret": settings.YOUTUBE_CLIENT_SECRET,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        })
    if response.status_code != 200:
        logger.warning("YouTube token refresh failed for event %s: %s", connection.event_id, response.text[:500])
        raise HTTPException(status_code=502, detail="YouTube authorization expired or was revoked. Reconnect the channel.")
    return response.json()["access_token"]


async def _youtube_request(method: str, path: str, access_token: str, *, params=None, json_body=None):
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.request(
            method, f"{YOUTUBE_API}/{path}", params=params, json=json_body,
            headers={"Authorization": f"Bearer {access_token}"},
        )
    if response.status_code >= 400:
        try:
            message = response.json().get("error", {}).get("message", "YouTube API request failed")
        except Exception:
            message = "YouTube API request failed"
        logger.warning("YouTube API %s %s failed (%s): %s", method, path, response.status_code, message)
        raise HTTPException(status_code=502, detail=f"YouTube: {message}")
    return response.json()


@router.get("/events/{event_id}/status")
async def connection_status(event_id: int, ctx: EventContext = ManageCtx, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
    connection = result.scalar_one_or_none()
    return _public_connection(connection)


@router.get("/events/{event_id}/public")
async def public_live_status(event_id: int, db: AsyncSession = Depends(get_db)):
    event = await db.get(AuctionEvent, event_id)
    if not event or event.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Event not found")
    result = await db.execute(select(YouTubeLiveConnection.video_id, YouTubeLiveConnection.watch_url, YouTubeLiveConnection.worker_status).where(YouTubeLiveConnection.event_id == event_id))
    row = result.one_or_none()
    if not row or not row.video_id:
        return {"live": False, "video_id": None, "watch_url": None}
    return {"live": row.worker_status == "live", "video_id": row.video_id, "watch_url": row.watch_url}


@router.get("/events/{event_id}/connect")
async def connect_youtube(event_id: int, ctx: EventContext = ManageCtx):
    if not _configured():
        raise HTTPException(status_code=503, detail="YouTube integration is not configured. The platform administrator must add the Google OAuth settings.")
    _fernet()  # Fail before redirecting if the configured encryption key is malformed.
    state = jwt.encode({
        "purpose": "youtube_oauth",
        "event_id": event_id,
        "user_id": ctx.user.id,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
    }, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    query = urlencode({
        "client_id": settings.YOUTUBE_CLIENT_ID,
        "redirect_uri": settings.YOUTUBE_REDIRECT_URI,
        "response_type": "code",
        "scope": "https://www.googleapis.com/auth/youtube",
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    })
    return {"authorization_url": f"{GOOGLE_AUTH}?{query}"}


@router.get("/callback")
async def youtube_callback(code: str = Query(...), state: str = Query(...), error: str | None = Query(None), db: AsyncSession = Depends(get_db)):
    if error:
        raise HTTPException(status_code=400, detail=f"YouTube authorization was not completed: {error}")
    try:
        claims = jwt.decode(state, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        if claims.get("purpose") != "youtube_oauth":
            raise JWTError("Invalid OAuth purpose")
        event_id, user_id = int(claims["event_id"]), int(claims["user_id"])
    except (JWTError, KeyError, TypeError, ValueError):
        raise HTTPException(status_code=400, detail="YouTube authorization state is invalid or expired.")
    event = await db.get(AuctionEvent, event_id)
    user = await db.get(User, user_id)
    if not event or event.deleted_at is not None or not user or not user.is_active or user.deleted_at is not None or not any(r in event_roles_for(event, user) for r in (EVENT_ADMIN, EVENT_ORGANIZER)):
        raise HTTPException(status_code=403, detail="You no longer have permission to connect YouTube for this event.")
    async with httpx.AsyncClient(timeout=20) as client:
        token_response = await client.post(GOOGLE_TOKEN, data={
            "code": code,
            "client_id": settings.YOUTUBE_CLIENT_ID,
            "client_secret": settings.YOUTUBE_CLIENT_SECRET,
            "redirect_uri": settings.YOUTUBE_REDIRECT_URI,
            "grant_type": "authorization_code",
        })
        if token_response.status_code != 200:
            raise HTTPException(status_code=502, detail="Google could not complete YouTube authorization.")
        tokens = token_response.json()
        access_token = tokens["access_token"]
        channel_response = await client.get(f"{YOUTUBE_API}/channels", params={"part": "snippet", "mine": "true"}, headers={"Authorization": f"Bearer {access_token}"})
    items = channel_response.json().get("items", []) if channel_response.status_code == 200 else []
    if not items:
        raise HTTPException(status_code=400, detail="No YouTube channel was found for the connected Google account.")
    channel = items[0]
    existing_result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
    connection = existing_result.scalar_one_or_none()
    refresh_token = tokens.get("refresh_token")
    if not refresh_token and connection:
        try:
            refresh_token = _fernet().decrypt(connection.encrypted_refresh_token.encode()).decode()
        except InvalidToken:
            refresh_token = None
    if not refresh_token:
        raise HTTPException(status_code=502, detail="Google did not return a refresh token. Disconnect the app from your Google Account and connect again.")
    encrypted = _fernet().encrypt(refresh_token.encode()).decode()
    if connection:
        connection.connected_by_user_id = user_id
        connection.channel_id = channel["id"]
        connection.channel_title = channel["snippet"]["title"]
        connection.encrypted_refresh_token = encrypted
    else:
        connection = YouTubeLiveConnection(
            event_id=event_id, connected_by_user_id=user_id,
            channel_id=channel["id"], channel_title=channel["snippet"]["title"],
            encrypted_refresh_token=encrypted,
        )
        db.add(connection)
    await db.commit()
    return RedirectResponse(f"{settings.SITE_URL.rstrip('/')}/organizer/events/{event_id}?youtube=connected", status_code=303)


class BroadcastCreate(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=5000)
    privacy_status: str = Field(default="unlisted", pattern="^(public|unlisted)$")


async def _ensure_capture_user(db: AsyncSession, connection: YouTubeLiveConnection, event_id: int) -> None:
    """Create a least-privilege account used only by this event's capture browser."""
    if connection.capture_user_id:
        existing = await db.get(User, connection.capture_user_id)
        if existing and existing.is_active and existing.deleted_at is None:
            return
    email = f"youtube-capture-{event_id}@internal.invalid"
    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()
    if user is None:
        user = User(
            name="YouTube Broadcast Capture",
            email=email,
            hashed_password=hash_password(secrets.token_urlsafe(48)),
            roles=[ROLE_VIEWER],
            is_active=True,
            onboarded=True,
        )
        db.add(user)
        await db.flush()
    else:
        user.is_active = True
        user.deleted_at = None
        user.roles = [ROLE_VIEWER]
    connection.capture_user_id = user.id


@router.post("/events/{event_id}/broadcast")
async def create_broadcast(event_id: int, payload: BroadcastCreate, ctx: EventContext = ManageCtx, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id).with_for_update())
    connection = result.scalar_one_or_none()
    if not connection:
        raise HTTPException(status_code=409, detail="Connect a YouTube channel before creating a live broadcast.")
    if connection.worker_status == "stopping":
        raise HTTPException(status_code=409, detail="The previous broadcast is still stopping. Wait until its status changes to stopped before starting another.")
    if connection.broadcast_id and connection.worker_desired_state == "running":
        return _public_connection(connection)

    token = await _access_token(connection)
    broadcast = await _youtube_request("POST", "liveBroadcasts", token, params={"part": "snippet,status,contentDetails"}, json_body={
        "snippet": {"title": payload.title, "description": payload.description, "scheduledStartTime": (datetime.now(timezone.utc) + timedelta(minutes=2)).isoformat()},
        "status": {"privacyStatus": payload.privacy_status, "selfDeclaredMadeForKids": False},
        "contentDetails": {"enableAutoStart": True, "enableAutoStop": True, "enableDvr": True, "recordFromStart": True},
    })
    stream = await _youtube_request("POST", "liveStreams", token, params={"part": "snippet,cdn,contentDetails,status"}, json_body={
        "snippet": {"title": f"{payload.title} - stream"},
        "cdn": {"frameRate": "variable", "ingestionType": "rtmp", "resolution": "variable"},
        "contentDetails": {"isReusable": False},
    })
    await _youtube_request("POST", "liveBroadcasts/bind", token, params={"id": broadcast["id"], "streamId": stream["id"], "part": "id,contentDetails,status"})
    ingestion = stream.get("cdn", {}).get("ingestionInfo", {})
    ingestion_address = ingestion.get("rtmpsIngestionAddress") or ingestion.get("ingestionAddress")
    stream_key = ingestion.get("streamName")
    if not ingestion_address or not stream_key:
        raise HTTPException(status_code=502, detail="YouTube did not return valid stream-ingestion details.")

    await _ensure_capture_user(db, connection, event_id)
    connection.broadcast_id = broadcast["id"]
    connection.video_id = broadcast["id"]
    connection.watch_url = f"https://www.youtube.com/watch?v={broadcast['id']}"
    connection.encrypted_ingestion_address = _fernet().encrypt(ingestion_address.encode()).decode()
    connection.encrypted_stream_key = _fernet().encrypt(stream_key.encode()).decode()
    connection.worker_desired_state = "running"
    connection.worker_status = "starting"
    connection.worker_error = None
    await db.commit()
    return _public_connection(connection)


@router.post("/events/{event_id}/broadcast/stop")
async def stop_broadcast(event_id: int, ctx: EventContext = ManageCtx, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
    connection = result.scalar_one_or_none()
    if not connection:
        return {"broadcast_status": "stopped"}
    connection.worker_desired_state = "stopped"
    connection.worker_status = "stopping" if connection.worker_status in ("starting", "live") else "stopped"
    await db.commit()
    return _public_connection(connection)


@router.delete("/events/{event_id}/connection")
async def disconnect_youtube(event_id: int, ctx: EventContext = ManageCtx, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
    connection = result.scalar_one_or_none()
    if connection:
        connection.worker_desired_state = "stopped"
        await db.commit()
        if connection.capture_user_id:
            capture_user = await db.get(User, connection.capture_user_id)
            if capture_user:
                capture_user.soft_delete()
                await db.commit()
        await db.delete(connection)
        await db.commit()
    return {"connected": False}
