"""Organizer endpoints: players, teams, slabs, categories, event settings.

Version: 2.0.0 (2026-11-20)

Changed from 1.x:
  - Players are Player rows, not User rows. Creating a player needs a name and
    nothing else — no email, no password, no invitation. 1.x required a unique
    email per player because players were forced through the User table, which
    meant inventing addresses for people in a room who never log in.
  - Team captains are players (Team.captain_id -> players.id) and are no longer
    granted a login or a role.
  - Authorization is per-event via require_event_access. 1.x used
    require_role(ROLE_ORGANIZER) plus an ad-hoc ownership check in some handlers
    and none in others.
  - Full edit and delete across tournaments, teams, players, slabs and
    categories, with guards so nothing is destroyed mid-auction.
"""
import csv
import io
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import (
    EVENT_ADMIN,
    EVENT_AUCTIONEER,
    EVENT_ORGANIZER,
    EventContext,
    get_current_user,
    require_event_access,
    require_role,
)
from app.core.background import dispatch_email
from app.models.auction import (
    AuctionEvent,
    AuctionMode,
    AuctionPlayer,
    AuctionStatus,
    Bid,
    BidSlab,
    Player,
    PlayerAuctionStatus,
    PlayerCategory,
    Team,
    TeamPlayer,
)
from app.models.user import ROLE_ADMIN, ROLE_AUCTIONEER, ROLE_ORGANIZER, User
from app.models.auth_token import AuthToken
from app.schemas.auction import (
    AuctionEventOut,
    AuctionPlayerOut,
    AuctionPlayerUpdate,
    BidSlabCreate,
    BidSlabOut,
    BidSlabUpdate,
    PlayerCategoryCreate,
    PlayerCategoryOut,
    PlayerCategoryUpdate,
    TeamCreate,
    TeamOut,
    TeamUpdate,
)
from app.schemas.player import (
    PlayerCreate,
    PlayerImportResult,
    PlayerOut,
    PlayerUpdate,
    PlayerWithAuctionState,
)
from app.schemas.user import UserOut
from app.services.s3_service import save_upload

try:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    HAS_OPENPYXL = True
except ImportError:  # pragma: no cover
    HAS_OPENPYXL = False

logger = logging.getLogger(__name__)

INVITE_TTL_SECONDS = 60 * 60 * 24 * 7

router = APIRouter(prefix="/organizer", tags=["organizer"])

# Organizer or admin, scoped to the event in the path.
SetupCtx = Depends(require_event_access(EVENT_ORGANIZER, EVENT_ADMIN))
ReportCtx = Depends(require_event_access(EVENT_ORGANIZER, EVENT_AUCTIONEER, EVENT_ADMIN))


async def _resolve_base_price(
    db: AsyncSession,
    event: AuctionEvent,
    category_id: int | None,
    requested: int | None = None,
) -> int:
    """The authoritative base price for a player.

    A category's price governs. When a player is in a category, the per-player
    figure and the event default are both out of the picture entirely — the
    whole point of a category is that everyone in it starts at the same number.

    Only when there is no category (or the category has no price set) does a
    per-player figure apply, falling back to the event default.
    """
    if category_id:
        result = await db.execute(
            select(PlayerCategory).where(
                PlayerCategory.id == category_id,
                PlayerCategory.event_id == event.id,
            )
        )
        category = result.scalar_one_or_none()
        if not category:
            raise HTTPException(
                status_code=400, detail="Category not found in this event"
            )
        if category.base_price and category.base_price > 0:
            return category.base_price

    if requested is not None and requested > 0:
        return requested
    return event.player_base_price


def _guard_not_live(ctx: EventContext, what: str) -> None:
    """Block destructive setup changes while bidding is in progress."""
    if ctx.event.status == AuctionStatus.active:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot {what} while the auction is running. Pause it first.",
        )


class AuctioneerInvitePayload(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, v: str) -> str:
        return v.lower()


class EventSettingsUpdatePayload(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None

    scheduled_at: datetime | None = None
    team_budget: int | None = Field(default=None, ge=1000)
    team_max_players: int | None = Field(default=None, ge=1, le=50)
    team_min_players: int | None = Field(default=None, ge=0, le=50)
    player_base_price: int | None = Field(default=None, ge=100)
    no_timer: bool | None = None
    auto_advance: bool | None = None
    timer_seconds: int | None = Field(default=None, ge=5, le=600)
    soft_close_threshold_seconds: int | None = Field(default=None, ge=0, le=120)
    soft_close_extension_seconds: int | None = Field(default=None, ge=1, le=120)
    # New in 2.1.0
    auction_mode: AuctionMode | None = None
    rtm_enabled: bool | None = None
    rtm_cards_per_team: int | None = Field(default=None, ge=0, le=20)
    exclude_captains_from_auction: bool | None = None
    auto_reauction_unsold: bool | None = None
    event_details: dict | None = None
    @field_validator("name")
    @classmethod
    def validate_event_name(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            if not value:
                raise ValueError("Event name cannot be empty")
        return value


# ── Users (for assigning an auctioneer) ───────────────────────────────────────


@router.get("/users/search", response_model=list[UserOut])
async def search_users(
    q: str = Query(..., min_length=1),
    current_user: User = Depends(require_role(ROLE_ORGANIZER, ROLE_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    term = f"%{q.lower()}%"
    result = await db.execute(
        select(User)
        .where(
            User.deleted_at.is_(None),
            or_(User.email.ilike(term), User.name.ilike(term)),
        )
        .limit(20)
    )
    return [UserOut.model_validate(u) for u in result.scalars().all()]


@router.get("/events", response_model=list[AuctionEventOut])
async def list_my_events(
    current_user: User = Depends(require_role(ROLE_ORGANIZER, ROLE_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    query = select(AuctionEvent).where(AuctionEvent.deleted_at.is_(None))
    if not current_user.has_role(ROLE_ADMIN):
        query = query.where(AuctionEvent.organizer_id == current_user.id)
    result = await db.execute(query.order_by(AuctionEvent.created_at.desc()))
    return [AuctionEventOut.model_validate(e) for e in result.scalars().all()]


@router.post(
    "/events/{event_id}/practice-copy",
    response_model=AuctionEventOut,
    status_code=201,
)
async def create_practice_copy(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Create a fully isolated, clean practice copy of an event.

    Player rows are copied as well as event-scoped rows, so editing a practice
    player's details cannot alter the original event's shared player records.
    Auction results, bids, nominations and audit history are deliberately not
    copied.
    """
    source = ctx.event
    practice = AuctionEvent(
        name=f"{source.name[:188]} - Practice",
        description=(
            f"Practice copy of event #{source.id}. "
            "This event is isolated from the original auction."
        ),
        admin_id=source.admin_id,
        organizer_id=source.organizer_id,
        auctioneer_id=source.auctioneer_id,
        status=AuctionStatus.draft,
        allowed_domains=list(source.allowed_domains or []),
        scheduled_at=None,
        timezone=source.timezone,
        team_budget=source.team_budget,
        team_max_players=source.team_max_players,
        team_min_players=source.team_min_players,
        player_base_price=source.player_base_price,
        no_timer=source.no_timer,
        deadline_at=None,
        advance_at=None,
        paused_remaining_seconds=None,
        auto_advance=source.auto_advance,
        timer_seconds=source.timer_seconds,
        soft_close_threshold_seconds=source.soft_close_threshold_seconds,
        soft_close_extension_seconds=source.soft_close_extension_seconds,
        auction_mode=source.auction_mode,
        rtm_enabled=source.rtm_enabled,
        rtm_cards_per_team=source.rtm_cards_per_team,
        exclude_captains_from_auction=source.exclude_captains_from_auction,
        auto_reauction_unsold=source.auto_reauction_unsold,
        unsold_reauction_started=False,
        total_viewers=None,
        logo=source.logo,
        background_image=source.background_image,
        event_details=dict(source.event_details or {}),
    )
    db.add(practice)
    await db.flush()

    source_players_result = await db.execute(
        select(AuctionPlayer).where(AuctionPlayer.event_id == event_id)
    )
    source_players = source_players_result.scalars().all()
    source_teams_result = await db.execute(
        select(Team).where(Team.event_id == event_id).order_by(Team.id)
    )
    source_teams = source_teams_result.scalars().all()
    player_ids = {ap.player_id for ap in source_players}
    player_ids.update(team.captain_id for team in source_teams if team.captain_id)
    player_map: dict[int, int] = {}
    if player_ids:
        people_result = await db.execute(select(Player).where(Player.id.in_(player_ids)))
        for person in people_result.scalars().all():
            copied_person = Player(
                name=person.name,
                email=person.email,
                phone=person.phone,
                age=person.age,
                profile_photo=person.profile_photo,
                notes=person.notes,
                batting_rating=person.batting_rating,
                bowling_rating=person.bowling_rating,
                fielding_rating=person.fielding_rating,
                created_by_user_id=person.created_by_user_id,
                legacy_user_id=person.legacy_user_id,
                deleted_at=person.deleted_at,
            )
            db.add(copied_person)
            await db.flush()
            player_map[person.id] = copied_person.id

    source_categories_result = await db.execute(
        select(PlayerCategory)
        .where(PlayerCategory.event_id == event_id)
        .order_by(PlayerCategory.sort_order)
    )
    category_map: dict[int, int] = {}
    for category in source_categories_result.scalars().all():
        copied_category = PlayerCategory(
            event_id=practice.id,
            name=category.name,
            base_price=category.base_price,
            sort_order=category.sort_order,
            auction_first=category.auction_first,
        )
        db.add(copied_category)
        await db.flush()
        category_map[category.id] = copied_category.id

    team_map: dict[int, int] = {}
    for team in source_teams:
        copied_team = Team(
            event_id=practice.id,
            name=team.name,
            color=team.color,
            logo=team.logo,
            captain_id=player_map.get(team.captain_id) if team.captain_id else None,
            budget=team.budget,
            spent=0,
            max_players=team.max_players,
            rtm_cards_used=0,
        )
        db.add(copied_team)
        await db.flush()
        team_map[team.id] = copied_team.id

    for ap in source_players:
        db.add(
            AuctionPlayer(
                event_id=practice.id,
                player_id=player_map[ap.player_id],
                base_price=ap.base_price,
                category_id=category_map.get(ap.category_id) if ap.category_id else None,
                current_bid=0,
                current_bid_team_id=None,
                status=PlayerAuctionStatus.pending,
                auction_order=ap.auction_order,
                version=0,
                extension_count=0,
                rtm_team_id=team_map.get(ap.rtm_team_id) if ap.rtm_team_id else None,
                rtm_stage=None,
                rtm_top_team_id=None,
                rtm_top_amount=None,
            )
        )

    slabs_result = await db.execute(
        select(BidSlab).where(BidSlab.event_id == event_id).order_by(BidSlab.sort_order)
    )
    for slab in slabs_result.scalars().all():
        db.add(
            BidSlab(
                event_id=practice.id,
                min_value=slab.min_value,
                max_value=slab.max_value,
                increment=slab.increment,
                sort_order=slab.sort_order,
            )
        )

    await db.commit()
    await db.refresh(practice)
    return AuctionEventOut.model_validate(practice)


# ── Players ───────────────────────────────────────────────────────────────────


def _player_with_state(
    player: Player,
    ap: AuctionPlayer | None,
    sale: TeamPlayer | None = None,
) -> PlayerWithAuctionState:
    return PlayerWithAuctionState(
        id=player.id,
        name=player.name,
        email=player.email,
        phone=player.phone,
        age=player.age,
        profile_photo=player.profile_photo,
        notes=player.notes,
        batting_rating=player.batting_rating,
        bowling_rating=player.bowling_rating,
        fielding_rating=player.fielding_rating,
        created_at=player.created_at,
        auction_player_id=ap.id if ap else None,
        base_price=ap.base_price if ap else None,
        category_id=ap.category_id if ap else None,
        status=ap.status if ap else None,
        sold_price=sale.sold_price if sale else None,
        sold_to_team_id=sale.team_id if sale else None,
    )


@router.post(
    "/events/{event_id}/players",
    response_model=PlayerWithAuctionState,
    status_code=201,
)
async def add_player(
    event_id: int,
    payload: PlayerCreate,
    base_price: int | None = None,
    category_id: int | None = None,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Create a roster player and register them in this event.

    Only `name` is required. No account is created and no email is sent.
    """
    _guard_not_live(ctx, "add players")

    player = Player(
        name=payload.name.strip(),
        email=payload.email,
        phone=payload.phone,
        age=payload.age,
        notes=payload.notes,
        batting_rating=payload.batting_rating,
        bowling_rating=payload.bowling_rating,
        fielding_rating=payload.fielding_rating,
        created_by_user_id=ctx.user.id,
    )
    db.add(player)
    await db.flush()

    resolved_base = await _resolve_base_price(db, ctx.event, category_id, base_price)

    ap = AuctionPlayer(
        event_id=event_id,
        player_id=player.id,
        base_price=resolved_base,
        category_id=category_id,
    )
    db.add(ap)
    await db.commit()
    await db.refresh(player)
    await db.refresh(ap)

    return _player_with_state(player, ap)


@router.get("/events/{event_id}/players", response_model=list[PlayerWithAuctionState])
async def list_event_players(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AuctionPlayer, Player)
        .join(Player, Player.id == AuctionPlayer.player_id)
        .where(AuctionPlayer.event_id == event_id, Player.deleted_at.is_(None))
        .order_by(AuctionPlayer.auction_order, Player.name)
    )
    rows = result.all()

    sales_result = await db.execute(
        select(TeamPlayer).where(TeamPlayer.event_id == event_id)
    )
    sales = {tp.player_id: tp for tp in sales_result.scalars().all()}

    return [_player_with_state(p, ap, sales.get(p.id)) for ap, p in rows]


@router.patch(
    "/events/{event_id}/players/{auction_player_id}",
    response_model=PlayerWithAuctionState,
)
async def edit_player(
    event_id: int,
    auction_player_id: int,
    payload: PlayerUpdate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Edit a player's details. Allowed mid-auction only for players not yet sold."""
    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.id == auction_player_id, AuctionPlayer.event_id == event_id
        )
    )
    ap = result.scalar_one_or_none()
    if not ap:
        raise HTTPException(status_code=404, detail="Player not found in this event")
    if ap.status == PlayerAuctionStatus.sold:
        raise HTTPException(status_code=409, detail="Cannot edit a player already sold")
    if ap.status == PlayerAuctionStatus.active:
        raise HTTPException(status_code=409, detail="Cannot edit a player on the block")

    player_result = await db.execute(select(Player).where(Player.id == ap.player_id))
    player = player_result.scalar_one_or_none()
    if not player:
        raise HTTPException(status_code=404, detail="Player record missing")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(player, field, value)

    await db.commit()
    await db.refresh(player)
    return _player_with_state(player, ap)


@router.patch(
    "/events/{event_id}/players/{auction_player_id}/auction-settings",
    response_model=AuctionPlayerOut,
)
async def edit_player_auction_settings(
    event_id: int,
    auction_player_id: int,
    payload: AuctionPlayerUpdate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Change a player's base price, category or running order for this event."""
    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.id == auction_player_id, AuctionPlayer.event_id == event_id
        )
    )
    ap = result.scalar_one_or_none()
    if not ap:
        raise HTTPException(status_code=404, detail="Player not found in this event")
    if ap.status in (PlayerAuctionStatus.sold, PlayerAuctionStatus.active):
        raise HTTPException(
            status_code=409, detail="Cannot change auction settings for this player now"
        )

    data = payload.model_dump(exclude_unset=True)

    # Right to Match rights: the team entitled to reclaim this player. Must be a
    # team in this event. New in 2.1.0.
    if "rtm_team_id" in data and data["rtm_team_id"] is not None:
        holder = await db.execute(
            select(Team).where(
                Team.id == data["rtm_team_id"], Team.event_id == event_id
            )
        )
        if not holder.scalar_one_or_none():
            raise HTTPException(
                status_code=400, detail="RTM rights must belong to a team in this event"
            )

    for field, value in data.items():
        setattr(ap, field, value)

    # Recompute whenever either input changed. The edit form carries whatever
    # base price was last stored, so without this a player moved into a
    # category would keep the old figure — which is exactly the bug: assigning
    # "Diamond (1000000)" left the player sitting at a base price of 1000.
    if "category_id" in data or "base_price" in data:
        ap.base_price = await _resolve_base_price(
            db,
            ctx.event,
            ap.category_id,
            data.get("base_price") if "base_price" in data else ap.base_price,
        )

    ap.version += 1

    await db.commit()
    await db.refresh(ap)
    return AuctionPlayerOut.model_validate(ap)


@router.delete("/events/{event_id}/players/{auction_player_id}", status_code=204)
async def remove_player(
    event_id: int,
    auction_player_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Remove a player from this event. Refuses if they have already been sold."""
    _guard_not_live(ctx, "remove players")

    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.id == auction_player_id, AuctionPlayer.event_id == event_id
        )
    )
    ap = result.scalar_one_or_none()
    if not ap:
        raise HTTPException(status_code=404, detail="Player not found in this event")
    if ap.status == PlayerAuctionStatus.sold:
        raise HTTPException(
            status_code=409,
            detail="This player has been sold. Reset the auction to undo the sale first.",
        )

    captain_result = await db.execute(
        select(Team).where(Team.event_id == event_id, Team.captain_id == ap.player_id)
    )
    captain_of = captain_result.scalars().first()
    if captain_of:
        raise HTTPException(
            status_code=409,
            detail=f"This player is captain of {captain_of.name}. Change that first.",
        )

    await db.execute(Bid.__table__.delete().where(Bid.auction_player_id == ap.id))
    await db.delete(ap)
    await db.commit()


@router.post("/events/{event_id}/players/{auction_player_id}/photo", response_model=PlayerOut)
async def upload_player_photo(
    event_id: int,
    auction_player_id: int,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.id == auction_player_id, AuctionPlayer.event_id == event_id
        )
    )
    ap = result.scalar_one_or_none()
    if not ap:
        raise HTTPException(status_code=404, detail="Player not found in this event")

    player_result = await db.execute(select(Player).where(Player.id == ap.player_id))
    player = player_result.scalar_one_or_none()
    if not player:
        raise HTTPException(status_code=404, detail="Player record missing")

    url = await save_upload(file, folder="players")
    player.profile_photo = url
    await db.commit()
    await db.refresh(player)
    return PlayerOut.model_validate(player)


@router.post("/events/{event_id}/import-players", response_model=PlayerImportResult)
async def import_players_csv(
    event_id: int,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Bulk-create players from CSV.

    `name` is the only required column. Recognised optional columns: email,
    phone, age, batting_rating, bowling_rating, fielding_rating, category,
    base_price. 1.x required email on every row and created a User per player.
    """
    _guard_not_live(ctx, "import players")

    raw = await file.read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="File must be UTF-8 encoded CSV")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV has no header row")

    headers = {h.strip().lower(): h for h in reader.fieldnames}
    if "name" not in headers:
        raise HTTPException(status_code=400, detail="CSV must have a 'name' column")

    cats_result = await db.execute(
        select(PlayerCategory).where(PlayerCategory.event_id == event_id)
    )
    categories = {c.name.strip().lower(): c for c in cats_result.scalars().all()}

    imported = 0
    skipped = 0
    errors: list[str] = []

    def get(row: dict, key: str):
        col = headers.get(key)
        if not col:
            return None
        value = (row.get(col) or "").strip()
        return value or None

    def as_float(value, default=5.0):
        try:
            return max(0.0, min(10.0, float(value))) if value else default
        except (TypeError, ValueError):
            return default

    for line_no, row in enumerate(reader, start=2):
        name = get(row, "name")
        if not name:
            skipped += 1
            errors.append(f"Row {line_no}: missing name")
            continue

        category = None
        category_name = get(row, "category")
        if category_name:
            category = categories.get(category_name.lower())
            if not category:
                errors.append(
                    f"Row {line_no}: unknown category '{category_name}' — player added without one"
                )

        requested_base = None
        raw_base = get(row, "base_price")
        if raw_base:
            try:
                requested_base = int(float(raw_base))
            except ValueError:
                errors.append(f"Row {line_no}: invalid base_price '{raw_base}' — ignored")
        if raw_base and category and category.base_price > 0:
            errors.append(
                f"Row {line_no}: base_price ignored — category "
                f"'{category.name}' sets it to {category.base_price}"
            )
        base_price = await _resolve_base_price(
            db, ctx.event, category.id if category else None, requested_base
        )

        age = None
        raw_age = get(row, "age")
        if raw_age:
            try:
                age = int(float(raw_age))
            except ValueError:
                errors.append(f"Row {line_no}: invalid age '{raw_age}' — left blank")

        player = Player(
            name=name,
            email=(get(row, "email") or "").lower() or None,
            phone=get(row, "phone"),
            age=age,
            batting_rating=as_float(get(row, "batting_rating")),
            bowling_rating=as_float(get(row, "bowling_rating")),
            fielding_rating=as_float(get(row, "fielding_rating")),
            created_by_user_id=ctx.user.id,
        )
        db.add(player)
        await db.flush()

        db.add(
            AuctionPlayer(
                event_id=event_id,
                player_id=player.id,
                base_price=base_price,
                category_id=category.id if category else None,
            )
        )
        imported += 1

    await db.commit()
    return PlayerImportResult(imported=imported, skipped=skipped, errors=errors[:50])


@router.get("/events/{event_id}/players/export-xlsx")
async def export_players_xlsx(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    if not HAS_OPENPYXL:
        raise HTTPException(status_code=501, detail="openpyxl is not installed")

    result = await db.execute(
        select(AuctionPlayer, Player)
        .join(Player, Player.id == AuctionPlayer.player_id)
        .where(AuctionPlayer.event_id == event_id)
        .order_by(Player.name)
    )
    rows = result.all()

    teams_result = await db.execute(select(Team).where(Team.event_id == event_id))
    teams = {t.id: t.name for t in teams_result.scalars().all()}

    sales_result = await db.execute(select(TeamPlayer).where(TeamPlayer.event_id == event_id))
    sales = {tp.player_id: tp for tp in sales_result.scalars().all()}

    wb = Workbook()
    ws = wb.active
    ws.title = "Players"

    headers = [
        "Name", "Phone", "Email", "Age", "Batting", "Bowling", "Fielding",
        "Base Price", "Status", "Sold Price", "Team",
    ]
    ws.append(headers)
    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="1F2937")
    for col in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")

    for ap, player in rows:
        sale = sales.get(player.id)
        ws.append([
            player.name,
            player.phone or "",
            player.email or "",
            player.age or "",
            player.batting_rating,
            player.bowling_rating,
            player.fielding_rating,
            ap.base_price,
            ap.status.value if hasattr(ap.status, "value") else str(ap.status),
            sale.sold_price if sale else "",
            teams.get(sale.team_id, "") if sale else "",
        ])

    for col in range(1, len(headers) + 1):
        ws.column_dimensions[get_column_letter(col)].width = 16
    ws.freeze_panes = "A2"

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    filename = f"players-event-{event_id}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )




# ── Completed auction squad report (Excel / PDF) ──────────────────────────────

def _squad_report_rows(teams):
    """Build one canonical report model; captains are shown but never double-counted."""
    summary = []
    player_rows = []
    team_rows = []
    for team in teams:
        sales = list(team.players or [])
        sale_player_ids = {tp.player_id for tp in sales}
        captain = team.captain
        captain_is_purchase = bool(captain and captain.id in sale_player_ids)
        squad_count = len(sales) + (1 if captain and not captain_is_purchase else 0)
        roster = []
        if captain and not captain_is_purchase:
            row = {
                "team": team.name, "player_id": captain.id, "player": captain.name, "role": "Captain",
                "age": captain.age, "batting": captain.batting_rating,
                "bowling": captain.bowling_rating, "fielding": captain.fielding_rating,
                "overall": round((captain.batting_rating + captain.bowling_rating + captain.fielding_rating) / 3, 2),
                "category": "Captain", "base_price": None, "purchase_price": None,
                "is_captain": True,
            }
            roster.append(row)
            player_rows.append(row)
        for tp in sorted(sales, key=lambda item: (item.player.name if item.player else "")):
            player = tp.player
            if not player:
                continue
            is_captain = player.id == team.captain_id
            row = {
                "team": team.name, "player_id": player.id, "player": player.name, "role": "Captain" if is_captain else "Player",
                "age": player.age, "batting": player.batting_rating,
                "bowling": player.bowling_rating, "fielding": player.fielding_rating,
                "overall": round((player.batting_rating + player.bowling_rating + player.fielding_rating) / 3, 2),
                "category": "—", "base_price": None, "purchase_price": tp.sold_price,
                "is_captain": is_captain,
            }
            roster.append(row)
            player_rows.append(row)
        team_rows.append({"team": team, "roster": roster, "squad_count": squad_count})
        summary.append({
            "team": team.name, "captain": captain.name if captain else "—",
            "player_count": squad_count, "purchased_count": len(sales),
            "spent": team.spent, "remaining": team.budget - team.spent,
            "budget": team.budget,
        })
    return summary, player_rows, team_rows


@router.get("/events/{event_id}/squad-report")
async def export_completed_squad_report(
    event_id: int,
    format: str = Query("xlsx", pattern="^(xlsx|pdf)$"),
    ctx: EventContext = ReportCtx,
    db: AsyncSession = Depends(get_db),
):
    """Download the final team/squad report after an auction is completed."""
    if ctx.event.status != AuctionStatus.completed:
        raise HTTPException(status_code=409, detail="Squad reports are available after the auction is completed")
    result = await db.execute(
        select(Team).where(Team.event_id == event_id).order_by(Team.name)
    )
    teams = result.scalars().all()
    summary, player_rows, team_rows = _squad_report_rows(teams)
    registrations_result = await db.execute(
        select(AuctionPlayer).where(AuctionPlayer.event_id == event_id)
    )
    registrations = {ap.player_id: ap for ap in registrations_result.scalars().all()}
    categories_result = await db.execute(
        select(PlayerCategory).where(PlayerCategory.event_id == event_id)
    )
    categories = {category.id: category for category in categories_result.scalars().all()}
    for row in player_rows:
        registration = registrations.get(row["player_id"])
        if registration:
            category = categories.get(registration.category_id)
            row["base_price"] = (
                category.base_price
                if category and category.base_price > 0
                else registration.base_price
            )
            row["category"] = category.name if category else "—"

    if format == "xlsx":
        if not HAS_OPENPYXL:
            raise HTTPException(status_code=501, detail="Excel export dependency is not installed")
        wb = Workbook()
        ws = wb.active
        ws.title = "Team Summary"
        headers = ["Team", "Captain", "Squad Size", "Purchased Players", "Total Spent (INR)", "Remaining Purse (INR)", "Budget (INR)"]
        ws.append(headers)
        for row in summary:
            ws.append([row["team"], row["captain"], row["player_count"], row["purchased_count"], row["spent"], row["remaining"], row["budget"]])
        detail = wb.create_sheet("Player Details")
        detail_headers = ["Team", "Player", "Role", "Age", "Batting", "Bowling", "Fielding", "Overall", "Category", "Base Price (INR)", "Final Purchase Price (INR)"]
        detail.append(detail_headers)
        for row in player_rows:
            detail.append([row["team"], row["player"], row["role"], row["age"] or "", row["batting"], row["bowling"], row["fielding"], row["overall"], row["category"], row["base_price"] or "", row["purchase_price"] if row["purchase_price"] is not None else ""])
        for team_data in team_rows:
            safe = "".join(ch for ch in team_data["team"].name if ch not in "[]:*?/\\\\").strip()[:25] or "Team"
            sheet_name = safe
            suffix = 2
            while sheet_name in wb.sheetnames:
                sheet_name = f"{safe[:27]} {suffix}"
                suffix += 1
            sheet = wb.create_sheet(sheet_name)
            team = team_data["team"]
            sheet.append([team.name])
            sheet.append(["Captain", team.captain.name if team.captain else "—"])
            sheet.append(["Squad Size", team_data["squad_count"], "Total Spent (INR)", team.spent, "Remaining Purse (INR)", team.budget - team.spent])
            sheet.append([])
            sheet.append(detail_headers[1:])
            for row in team_data["roster"]:
                sheet.append([row["player"], row["role"], row["age"] or "", row["batting"], row["bowling"], row["fielding"], row["overall"], row["category"], row["base_price"] or "", row["purchase_price"] if row["purchase_price"] is not None else ""])
            sheet.freeze_panes = "A6"
            sheet.auto_filter.ref = f"A5:J{max(5, sheet.max_row)}"
        for sheet in wb.worksheets:
            sheet.freeze_panes = sheet.freeze_panes or "A2"
            if sheet.max_row >= 1 and sheet.title in ("Team Summary", "Player Details"):
                sheet.auto_filter.ref = sheet.dimensions
            header_row = 5 if sheet.title not in ("Team Summary", "Player Details") else 1
            for cell in sheet[header_row]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = PatternFill("solid", fgColor="1F2937")
                cell.alignment = Alignment(horizontal="center")
            for column in sheet.columns:
                letter = get_column_letter(column[0].column)
                width = min(34, max(12, max((len(str(c.value or "")) for c in column), default=10) + 2))
                sheet.column_dimensions[letter].width = width
        buffer = io.BytesIO()
        wb.save(buffer)
        buffer.seek(0)
        return StreamingResponse(
            buffer,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="auction-squad-report-{event_id}.xlsx"'},
        )

    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.units import mm
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
    except ImportError:
        raise HTTPException(status_code=501, detail="PDF export dependency is not installed")

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), rightMargin=12*mm, leftMargin=12*mm, topMargin=12*mm, bottomMargin=12*mm)
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="ReportTitle", parent=styles["Title"], fontSize=20, leading=24, alignment=1, textColor=colors.HexColor("#111827")))
    story = [Paragraph(f"{ctx.event.name} — Final Squad Report", styles["ReportTitle"]), Spacer(1, 6*mm)]
    summary_data = [["Team", "Captain", "Squad", "Purchased", "Spent (INR)", "Remaining (INR)", "Budget (INR)"]]
    summary_data.extend([[r["team"], r["captain"], str(r["player_count"]), str(r["purchased_count"]), f'{r["spent"]:,}', f'{r["remaining"]:,}', f'{r["budget"]:,}'] for r in summary])
    summary_table = Table(summary_data, repeatRows=1, hAlign="LEFT")
    summary_table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#1F2937")),("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONTNAME",(0,0),(-1,0),"Helvetica-Bold"),("GRID",(0,0),(-1,-1),0.35,colors.HexColor("#CBD5E1")),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F3F4F6")]),("FONTSIZE",(0,0),(-1,-1),8),("PADDING",(0,0),(-1,-1),5)]))
    story.extend([summary_table, Spacer(1, 8*mm), Paragraph("Complete Player Details", styles["Heading2"])])
    detail_data = [["Team", "Player", "Role", "Age", "Category", "Bat", "Bowl", "Field", "Overall", "Base (INR)", "Purchase (INR)"]]
    detail_data.extend([[r["team"], r["player"], r["role"], str(r["age"] or "—"), r["category"], str(r["batting"]), str(r["bowling"]), str(r["fielding"]), str(r["overall"]), f'{r["base_price"]:,}' if r["base_price"] is not None else "—", f'{r["purchase_price"]:,}' if r["purchase_price"] is not None else "—"] for r in player_rows])
    detail_table = Table(detail_data, repeatRows=1, colWidths=[28*mm,38*mm,18*mm,10*mm,24*mm,11*mm,11*mm,11*mm,15*mm,23*mm,23*mm])
    detail_table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#1F2937")),("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONTNAME",(0,0),(-1,0),"Helvetica-Bold"),("GRID",(0,0),(-1,-1),0.3,colors.HexColor("#CBD5E1")),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F3F4F6")]),("FONTSIZE",(0,0),(-1,-1),7),("PADDING",(0,0),(-1,-1),4)]))
    story.append(detail_table)
    for team_data in team_rows:
        team = team_data["team"]
        story.extend([PageBreak(), Paragraph(f"{team.name} — Squad", styles["Heading1"]), Paragraph(f'Captain: {team.captain.name if team.captain else "—"} | Squad: {team_data["squad_count"]} | Spent: INR {team.spent:,} | Remaining: INR {team.budget - team.spent:,}', styles["Normal"]), Spacer(1, 4*mm)])
        rows = [["Player", "Role", "Age", "Category", "Batting", "Bowling", "Fielding", "Overall", "Base (INR)", "Final Price (INR)"]]
        rows.extend([[r["player"], r["role"], str(r["age"] or "—"), r["category"], str(r["batting"]), str(r["bowling"]), str(r["fielding"]), str(r["overall"]), f'{r["base_price"]:,}' if r["base_price"] is not None else "—", f'{r["purchase_price"]:,}' if r["purchase_price"] is not None else "—"] for r in team_data["roster"]])
        table = Table(rows, repeatRows=1, colWidths=[38*mm,18*mm,10*mm,22*mm,13*mm,13*mm,13*mm,15*mm,25*mm,25*mm])
        table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#1F2937")),("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONTNAME",(0,0),(-1,0),"Helvetica-Bold"),("GRID",(0,0),(-1,-1),0.3,colors.HexColor("#CBD5E1")),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F3F4F6")]),("FONTSIZE",(0,0),(-1,-1),8),("PADDING",(0,0),(-1,-1),5)]))
        story.append(table)
    doc.build(story)
    buffer.seek(0)
    return StreamingResponse(buffer, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="auction-squad-report-{event_id}.pdf"'})

# ── Teams ─────────────────────────────────────────────────────────────────────


@router.post("/events/{event_id}/teams", response_model=TeamOut, status_code=201)
async def create_team(
    event_id: int,
    payload: TeamCreate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    _guard_not_live(ctx, "create teams")

    if payload.captain_id is not None:
        await _validate_captain(db, event_id, payload.captain_id)

    team = Team(
        event_id=event_id,
        name=payload.name.strip(),
        color=payload.color,
        captain_id=payload.captain_id,
        budget=payload.budget if payload.budget is not None else ctx.event.team_budget,
        max_players=(
            payload.max_players
            if payload.max_players is not None
            else ctx.event.team_max_players
        ),
    )
    db.add(team)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail=f"A team named '{payload.name}' already exists in this event"
        )
    await db.refresh(team)
    return TeamOut.model_validate(team)


async def _validate_captain(db: AsyncSession, event_id: int, player_id: int) -> None:
    """A captain must be a player registered in this event."""
    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.event_id == event_id, AuctionPlayer.player_id == player_id
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="A captain must be a player registered in this event",
        )
    existing = await db.execute(
        select(Team).where(Team.event_id == event_id, Team.captain_id == player_id)
    )
    other = existing.scalars().first()
    if other:
        raise HTTPException(
            status_code=409, detail=f"That player already captains {other.name}"
        )


@router.get("/events/{event_id}/teams", response_model=list[TeamOut])
async def list_teams(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Team).where(Team.event_id == event_id))
    return [TeamOut.model_validate(t) for t in result.scalars().all()]


@router.patch("/events/{event_id}/teams/{team_id}", response_model=TeamOut)
async def update_team(
    event_id: int,
    team_id: int,
    payload: TeamUpdate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Team).where(Team.id == team_id, Team.event_id == event_id)
    )
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    data = payload.model_dump(exclude_unset=True)

    if "captain_id" in data and data["captain_id"] != team.captain_id:
        _guard_not_live(ctx, "change a team captain")
        if data["captain_id"] is not None:
            await _validate_captain(db, event_id, data["captain_id"])

    if "budget" in data and data["budget"] is not None and data["budget"] < team.spent:
        raise HTTPException(
            status_code=400,
            detail=f"Budget cannot be below what the team has already spent ({team.spent})",
        )

    if "max_players" in data and data["max_players"] is not None:
        if data["max_players"] < len(team.players or []):
            raise HTTPException(
                status_code=400,
                detail=f"Team already has {len(team.players)} players",
            )

    for field, value in data.items():
        setattr(team, field, value)

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="A team with that name already exists")
    await db.refresh(team)
    return TeamOut.model_validate(team)


@router.delete("/events/{event_id}/teams/{team_id}", status_code=204)
async def delete_team(
    event_id: int,
    team_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    _guard_not_live(ctx, "delete teams")

    result = await db.execute(
        select(Team).where(Team.id == team_id, Team.event_id == event_id)
    )
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    if team.players:
        raise HTTPException(
            status_code=409,
            detail=(
                f"{team.name} has {len(team.players)} player(s). "
                "Reset the auction before deleting this team."
            ),
        )

    await db.execute(Bid.__table__.delete().where(Bid.team_id == team.id))
    await db.delete(team)
    await db.commit()


# ── Event settings ────────────────────────────────────────────────────────────


@router.patch("/events/{event_id}/settings", response_model=AuctionEventOut)
async def update_settings(
    event_id: int,
    payload: EventSettingsUpdatePayload,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    event = ctx.event
    data = payload.model_dump(exclude_unset=True)

    if event.status == AuctionStatus.active:
        # Timing can be tuned live; money and squad rules cannot.
        locked = {
            "team_budget", "team_max_players", "team_min_players", "player_base_price",
        }
        attempted = locked & data.keys()
        if attempted:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot change {', '.join(sorted(attempted))} while the auction is running",
            )

    if "team_min_players" in data and data["team_min_players"] is not None:
        max_players = data.get("team_max_players", event.team_max_players)
        if data["team_min_players"] > max_players:
            raise HTTPException(
                status_code=400, detail="Minimum squad cannot exceed maximum squad"
            )

    for field, value in data.items():
        setattr(event, field, value)

    # Disabling the clock invalidates any deadline already queued for this lot.
    # Re-enabling it on a live lot starts a fresh full window.
    if data.get("no_timer") is True:
        event.deadline_at = None
        event.paused_remaining_seconds = None
    elif data.get("no_timer") is False and event.status == AuctionStatus.active:
        active_result = await db.execute(
            select(AuctionPlayer).where(
                AuctionPlayer.event_id == event_id,
                AuctionPlayer.status == PlayerAuctionStatus.active,
            )
        )
        if active_result.scalar_one_or_none():
            event.deadline_at = datetime.now(timezone.utc) + timedelta(
                seconds=event.timer_seconds or 30
            )

    # The event default is also the stored opening price for players who
    # do not have a priced category. Keep those registrations in sync when
    # the organizer changes the common base price. A priced category remains
    # authoritative, and sold/on-the-block prices are already settled.
    if "player_base_price" in data and data["player_base_price"] is not None:
        unpriced_category_ids = select(PlayerCategory.id).where(
            PlayerCategory.event_id == event_id,
            PlayerCategory.base_price <= 0,
        )
        players_result = await db.execute(
            select(AuctionPlayer).where(
                AuctionPlayer.event_id == event_id,
                AuctionPlayer.status.in_(
                    [PlayerAuctionStatus.pending, PlayerAuctionStatus.unsold]
                ),
                or_(
                    AuctionPlayer.category_id.is_(None),
                    AuctionPlayer.category_id.in_(unpriced_category_ids),
                ),
            )
        )
        for auction_player in players_result.scalars().all():
            if auction_player.base_price != event.player_base_price:
                auction_player.base_price = event.player_base_price
                auction_player.version += 1

    # Keep team budgets in step with the event budget during setup.
    if "team_budget" in data and data["team_budget"] is not None:
        teams_result = await db.execute(select(Team).where(Team.event_id == event_id))
        for team in teams_result.scalars().all():
            if team.spent == 0:
                team.budget = data["team_budget"]

    await db.commit()
    await db.refresh(event)
    return AuctionEventOut.model_validate(event)


@router.post("/events/{event_id}/logo", response_model=AuctionEventOut)
async def upload_event_logo(
    event_id: int,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    ctx.event.logo = await save_upload(file, folder="event-logos")
    await db.commit()
    await db.refresh(ctx.event)
    return AuctionEventOut.model_validate(ctx.event)


@router.delete("/events/{event_id}/logo", response_model=AuctionEventOut)
async def delete_event_logo(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    ctx.event.logo = None
    await db.commit()
    await db.refresh(ctx.event)
    return AuctionEventOut.model_validate(ctx.event)


@router.patch("/events/{event_id}/ready", response_model=AuctionEventOut)
async def mark_ready(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    event = ctx.event
    if event.status not in (AuctionStatus.draft, AuctionStatus.ready):
        raise HTTPException(status_code=400, detail=f"Event is already {event.status}")

    teams_result = await db.execute(select(Team).where(Team.event_id == event_id))
    teams = teams_result.scalars().all()
    players_result = await db.execute(
        select(AuctionPlayer).where(AuctionPlayer.event_id == event_id)
    )
    players = players_result.scalars().all()

    problems = []
    if len(teams) < 2:
        problems.append("at least two teams")
    if not event.auctioneer_id:
        problems.append("an assigned auctioneer")
    if len(players) < len(teams):
        problems.append("more players than teams")
    if problems:
        raise HTTPException(
            status_code=400, detail="Event needs " + ", ".join(problems)
        )

    event.status = AuctionStatus.ready
    await db.commit()
    await db.refresh(event)
    return AuctionEventOut.model_validate(event)


@router.patch("/events/{event_id}/unpublish", response_model=AuctionEventOut)
async def unpublish_event(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    if ctx.event.status != AuctionStatus.ready:
        raise HTTPException(status_code=400, detail="Only a ready event can be unpublished")
    ctx.event.status = AuctionStatus.draft
    await db.commit()
    await db.refresh(ctx.event)
    return AuctionEventOut.model_validate(ctx.event)


@router.post("/events/{event_id}/invite-auctioneer", response_model=dict)
async def invite_auctioneer(
    event_id: int,
    payload: AuctioneerInvitePayload,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    """Assign an auctioneer. They are a User — auctioneers do log in."""
    result = await db.execute(
        select(User).where(User.email == payload.email, User.deleted_at.is_(None))
    )
    user = result.scalar_one_or_none()

    if user:
        user.add_role(ROLE_AUCTIONEER)
        ctx.event.auctioneer_id = user.id
        await db.commit()
        await dispatch_email(
            "task_send_event_invitation",
            user.email, user.name, ctx.event.name, event_id, "auctioneer",
        )
        return {"detail": "Auctioneer assigned", "user_id": user.id}

    token = secrets.token_urlsafe(32)
    db.add(AuthToken(
        token=token,
        purpose="invite",
        email=payload.email,
        event_id=event_id,
        event_name=ctx.event.name,
        role="auctioneer",
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=INVITE_TTL_SECONDS),
    ))
    await db.commit()
    await dispatch_email("task_send_organizer_invite", payload.email, ctx.event.name, token, "auctioneer")
    return {"detail": "Invitation sent", "pending": True}


# ── Bid slabs ─────────────────────────────────────────────────────────────────


@router.get("/events/{event_id}/bid-slabs", response_model=list[BidSlabOut])
async def list_bid_slabs(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(BidSlab).where(BidSlab.event_id == event_id).order_by(BidSlab.sort_order)
    )
    return [BidSlabOut.model_validate(s) for s in result.scalars().all()]


@router.post("/events/{event_id}/bid-slabs", response_model=BidSlabOut, status_code=201)
async def create_bid_slab(
    event_id: int,
    payload: BidSlabCreate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    if payload.max_value and payload.max_value <= payload.min_value:
        raise HTTPException(status_code=400, detail="max_value must exceed min_value")

    slab = BidSlab(event_id=event_id, **payload.model_dump())
    db.add(slab)
    await db.commit()
    await db.refresh(slab)
    return BidSlabOut.model_validate(slab)


@router.patch("/events/{event_id}/bid-slabs/{slab_id}", response_model=BidSlabOut)
async def update_bid_slab(
    event_id: int,
    slab_id: int,
    payload: BidSlabUpdate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(BidSlab).where(BidSlab.id == slab_id, BidSlab.event_id == event_id)
    )
    slab = result.scalar_one_or_none()
    if not slab:
        raise HTTPException(status_code=404, detail="Bid slab not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(slab, field, value)
    if slab.max_value and slab.max_value <= slab.min_value:
        raise HTTPException(status_code=400, detail="max_value must exceed min_value")

    await db.commit()
    await db.refresh(slab)
    return BidSlabOut.model_validate(slab)


@router.delete("/events/{event_id}/bid-slabs/{slab_id}", status_code=204)
async def delete_bid_slab(
    event_id: int,
    slab_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(BidSlab).where(BidSlab.id == slab_id, BidSlab.event_id == event_id)
    )
    slab = result.scalar_one_or_none()
    if not slab:
        raise HTTPException(status_code=404, detail="Bid slab not found")
    await db.delete(slab)
    await db.commit()


# ── Player categories ─────────────────────────────────────────────────────────


@router.get("/events/{event_id}/categories", response_model=list[PlayerCategoryOut])
async def list_player_categories(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PlayerCategory)
        .where(PlayerCategory.event_id == event_id)
        .order_by(PlayerCategory.sort_order)
    )
    return [PlayerCategoryOut.model_validate(c) for c in result.scalars().all()]


@router.post("/events/{event_id}/categories", response_model=PlayerCategoryOut, status_code=201)
async def create_player_category(
    event_id: int,
    payload: PlayerCategoryCreate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    category = PlayerCategory(event_id=event_id, **payload.model_dump())
    db.add(category)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail=f"A category named '{payload.name}' already exists"
        )
    await db.refresh(category)
    return PlayerCategoryOut.model_validate(category)


@router.patch("/events/{event_id}/categories/{cat_id}", response_model=PlayerCategoryOut)
async def update_player_category(
    event_id: int,
    cat_id: int,
    payload: PlayerCategoryUpdate,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PlayerCategory).where(
            PlayerCategory.id == cat_id, PlayerCategory.event_id == event_id
        )
    )
    category = result.scalar_one_or_none()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")

    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(category, field, value)

    # The category's price governs every player in it, so a change here has to
    # reach them. Without this the roster keeps showing the old figure and the
    # two drift apart. Players already sold or on the block are left alone —
    # their price is settled.
    repriced = 0
    if "base_price" in data and category.base_price and category.base_price > 0:
        members = await db.execute(
            select(AuctionPlayer).where(
                AuctionPlayer.event_id == event_id,
                AuctionPlayer.category_id == cat_id,
                AuctionPlayer.status.in_(
                    [PlayerAuctionStatus.pending, PlayerAuctionStatus.unsold]
                ),
            )
        )
        for ap in members.scalars().all():
            if ap.base_price != category.base_price:
                ap.base_price = category.base_price
                ap.version += 1
                repriced += 1

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="A category with that name already exists")
    await db.refresh(category)

    if repriced:
        logger.info(
            "Category %s reprice: %s player(s) moved to %s",
            category.name, repriced, category.base_price,
        )
    return PlayerCategoryOut.model_validate(category)


@router.delete("/events/{event_id}/categories/{cat_id}", status_code=204)
async def delete_player_category(
    event_id: int,
    cat_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    _guard_not_live(ctx, "delete categories")

    result = await db.execute(
        select(PlayerCategory).where(
            PlayerCategory.id == cat_id, PlayerCategory.event_id == event_id
        )
    )
    category = result.scalar_one_or_none()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")

    # Detach players rather than orphaning a foreign key.
    players_result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.event_id == event_id, AuctionPlayer.category_id == cat_id
        )
    )
    for ap in players_result.scalars().all():
        ap.category_id = None
        # With no category, the event default applies again.
        if ap.status in (PlayerAuctionStatus.pending, PlayerAuctionStatus.unsold):
            ap.base_price = ctx.event.player_base_price
            ap.version += 1

    await db.delete(category)
    await db.commit()

@router.delete(
    "/events/{event_id}/players/{auction_player_id}/photo",
    response_model=PlayerOut,
)
async def delete_player_photo(
    event_id: int,
    auction_player_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AuctionPlayer).where(
            AuctionPlayer.id == auction_player_id, AuctionPlayer.event_id == event_id
        )
    )
    ap = result.scalar_one_or_none()
    if not ap:
        raise HTTPException(status_code=404, detail="Player not found in this event")

    player_result = await db.execute(select(Player).where(Player.id == ap.player_id))
    player = player_result.scalar_one_or_none()
    if not player:
        raise HTTPException(status_code=404, detail="Player record missing")

    player.profile_photo = None
    await db.commit()
    await db.refresh(player)
    return PlayerOut.model_validate(player)


@router.post("/events/{event_id}/teams/{team_id}/logo", response_model=TeamOut)
async def upload_team_logo(
    event_id: int,
    team_id: int,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    _guard_not_live(ctx, "update team logos")

    result = await db.execute(
        select(Team).where(Team.id == team_id, Team.event_id == event_id)
    )
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    team.logo = await save_upload(file, folder="team-logos")
    await db.commit()
    await db.refresh(team)
    return TeamOut.model_validate(team)


@router.delete("/events/{event_id}/teams/{team_id}/logo", response_model=TeamOut)
async def delete_team_logo(
    event_id: int,
    team_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    _guard_not_live(ctx, "update team logos")

    result = await db.execute(
        select(Team).where(Team.id == team_id, Team.event_id == event_id)
    )
    team = result.scalar_one_or_none()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    team.logo = None
    await db.commit()
    await db.refresh(team)
    return TeamOut.model_validate(team)


@router.post("/events/{event_id}/background", response_model=AuctionEventOut)
async def upload_event_background(
    event_id: int,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    ctx.event.background_image = await save_upload(file, folder="event-backgrounds")
    await db.commit()
    await db.refresh(ctx.event)
    return AuctionEventOut.model_validate(ctx.event)


@router.delete("/events/{event_id}/background", response_model=AuctionEventOut)
async def delete_event_background(
    event_id: int,
    ctx: EventContext = SetupCtx,
    db: AsyncSession = Depends(get_db),
):
    ctx.event.background_image = None
    await db.commit()
    await db.refresh(ctx.event)
    return AuctionEventOut.model_validate(ctx.event)

@router.post("/events/{event_id}/profile-assets/{asset_type}")
async def upload_event_profile_asset(
    event_id: int,
    asset_type: str,
    file: UploadFile = File(...),
    ctx: EventContext = SetupCtx,
):
    """Upload a sponsor logo or tournament rules PDF for the event profile."""
    allowed_types = {"sponsor-logo", "rules-document"}
    if asset_type not in allowed_types:
        raise HTTPException(status_code=400, detail="Unsupported profile asset type")
    content_type = (file.content_type or "").lower()
    if asset_type == "sponsor-logo" and not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Sponsor logos must be image files")
    if asset_type == "rules-document" and content_type != "application/pdf":
        raise HTTPException(status_code=400, detail="Tournament rules must be a PDF")
    url = await save_upload(file, folder=f"event-{asset_type}s")
    return {"url": url}
