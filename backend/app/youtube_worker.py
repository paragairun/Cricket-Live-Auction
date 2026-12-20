"""Managed YouTube Live capture worker.

Chromium renders the same read-only spectator dashboard used by web viewers.
JPEG frames are piped to FFmpeg for H.264 encoding and YouTube ingestion.
Durable desired state lets a worker restart resume an active event.
"""
import asyncio
import logging
import os
import time
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from playwright.async_api import async_playwright
from sqlalchemy import select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_capture_token
from app.models.youtube import YouTubeLiveConnection

logger = logging.getLogger("youtube_worker")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [youtube-worker] %(message)s")

FPS = 15
WIDTH = 1280
HEIGHT = 720
POLL_SECONDS = 3


def _decrypt(value: str) -> str:
    if not settings.YOUTUBE_TOKEN_ENCRYPTION_KEY:
        raise RuntimeError("YouTube encryption key is not configured")
    try:
        return Fernet(settings.YOUTUBE_TOKEN_ENCRYPTION_KEY.encode("ascii")).decrypt(value.encode()).decode()
    except (InvalidToken, ValueError) as exc:
        raise RuntimeError("Stored YouTube stream credentials could not be decrypted") from exc


async def _snapshot(event_id: int) -> dict | None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
        row = result.scalar_one_or_none()
        if not row:
            return None
        return {
            "desired": row.worker_desired_state,
            "capture_user_id": row.capture_user_id,
            "ingestion_address": _decrypt(row.encrypted_ingestion_address) if row.encrypted_ingestion_address else None,
            "stream_key": _decrypt(row.encrypted_stream_key) if row.encrypted_stream_key else None,
        }


async def _set_status(event_id: int, status: str, error: str | None = None, *, desired: str | None = None) -> None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(YouTubeLiveConnection).where(YouTubeLiveConnection.event_id == event_id))
        row = result.scalar_one_or_none()
        if not row:
            return
        row.worker_status = status
        row.worker_error = error
        if desired is not None:
            row.worker_desired_state = desired
        await db.commit()


async def _stream_event(event_id: int) -> None:
    process = None
    browser = None
    stopped = False
    token = None
    stream_key = None
    ingest_url = None
    try:
        state = await _snapshot(event_id)
        if not state or state["desired"] != "running":
            await _set_status(event_id, "stopped")
            return
        if not state["capture_user_id"] or not state["ingestion_address"] or not state["stream_key"]:
            raise RuntimeError("Broadcast is missing its capture identity or YouTube ingest details")

        capture_base = (settings.YOUTUBE_CAPTURE_BASE_URL or settings.SITE_URL).rstrip("/")
        if settings.ENVIRONMENT == "prod" and not capture_base.startswith("https://"):
            raise RuntimeError("YOUTUBE_CAPTURE_BASE_URL must use HTTPS in production")
        token = create_capture_token(str(state["capture_user_id"]), event_id, timedelta(hours=24))
        capture_url = f"{capture_base}/auction/{event_id}/broadcast#capture_token={token}"
        ingest_url = f"{state['ingestion_address'].rstrip('/')}/{state['stream_key']}"
        await _set_status(event_id, "starting")

        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(
                headless=True,
                executable_path=os.getenv("CHROMIUM_EXECUTABLE_PATH", "/usr/bin/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
            )
            context = await browser.new_context(
                viewport={"width": WIDTH, "height": HEIGHT},
                device_scale_factor=1,
            )
            page = await context.new_page()
            await page.goto(capture_url, wait_until="domcontentloaded", timeout=120_000)
            await page.wait_for_timeout(8_000)
            latest = await _snapshot(event_id)
            if not latest or latest["desired"] != "running":
                stopped = True
                return

            command = [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", str(FPS), "-i", "pipe:0",
                "-an", "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
                "-pix_fmt", "yuv420p", "-b:v", "2500k", "-maxrate", "2500k",
                "-bufsize", "5000k", "-g", str(FPS * 2), "-f", "flv", ingest_url,
            ]
            process = await asyncio.create_subprocess_exec(
                *command, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
            )

            frame = 0
            while True:
                if frame % FPS == 0:
                    latest = await _snapshot(event_id)
                    if not latest or latest["desired"] != "running":
                        stopped = True
                        break
                    if process.returncode is not None:
                        raise RuntimeError("FFmpeg stopped before the broadcast completed")
                started = time.monotonic()
                jpeg = await page.screenshot(type="jpeg", quality=78, animations="disabled")
                if process.stdin is None or process.returncode is not None:
                    raise RuntimeError("The video encoder is no longer accepting frames")
                process.stdin.write(jpeg)
                await asyncio.wait_for(process.stdin.drain(), timeout=5)
                frame += 1
                if frame == FPS * 5 and process.returncode is None:
                    await _set_status(event_id, "live")
                delay = (1 / FPS) - (time.monotonic() - started)
                if delay > 0:
                    await asyncio.sleep(delay)

    except asyncio.CancelledError:
        stopped = True
        raise
    except Exception as exc:
        safe_message = str(exc)
        for secret in (token, stream_key, ingest_url):
            if secret:
                safe_message = safe_message.replace(secret, "[redacted]")
        safe_message = safe_message[:500] or type(exc).__name__
        logger.error("Broadcast capture failed for event %s: %s", event_id, safe_message)
        await _set_status(event_id, "error", safe_message, desired="stopped")
    finally:
        if process and process.returncode is None:
            try:
                if process.stdin:
                    process.stdin.close()
                process.terminate()
                await asyncio.wait_for(process.wait(), timeout=5)
            except Exception:
                try:
                    process.kill()
                    await process.wait()
                except Exception:
                    pass
        if browser:
            try:
                await browser.close()
            except Exception:
                pass
        if stopped:
            await _set_status(event_id, "stopped")


async def main() -> None:
    tasks: dict[int, asyncio.Task] = {}
    logger.info("YouTube capture worker started")
    try:
        while True:
            async with AsyncSessionLocal() as db:
                result = await db.execute(
                    select(YouTubeLiveConnection.event_id).where(
                        YouTubeLiveConnection.worker_desired_state == "running"
                    )
                )
                requested = set(result.scalars().all())
            async with AsyncSessionLocal() as db:
                stale = await db.execute(
                    select(YouTubeLiveConnection).where(
                        YouTubeLiveConnection.worker_desired_state == "stopped",
                        YouTubeLiveConnection.worker_status == "stopping",
                    )
                )
                for row in stale.scalars().all():
                    task = tasks.get(row.event_id)
                    if task is None or task.done():
                        row.worker_status = "stopped"
                await db.commit()
            for event_id in requested:
                task = tasks.get(event_id)
                if task is None or task.done():
                    tasks[event_id] = asyncio.create_task(_stream_event(event_id))
            for event_id, task in list(tasks.items()):
                if task.done():
                    tasks.pop(event_id, None)
            await asyncio.sleep(POLL_SECONDS)
    finally:
        for task in tasks.values():
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks.values(), return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
