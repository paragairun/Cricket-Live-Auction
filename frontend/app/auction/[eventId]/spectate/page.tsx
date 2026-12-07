"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import api from "@/lib/api";
import { useAuctionStore, remainingSeconds } from "@/store/auction";
import { AuctionSocket } from "@/lib/ws";
import brandLogo from "@/asset/Logo Png (3).png";
import { formatInTimeZone } from "@/lib/timezone";
import TeamIntroductionCeremony from "@/components/TeamIntroductionCeremony";
import AuctionPlayerShowcase from "@/components/AuctionPlayerShowcase";
import { getMinimumAuctionBasePrice, getRemainingAuctionReserveSlots } from "@/lib/auctionPurse";

interface CompletedSummary {
  highest_bid_player: { player_name: string; sold_price: number; team_name: string } | null;
  strongest_team: {
    team_name: string;
    overall_rating: number;
    batting_avg: number;
    bowling_avg: number;
    fielding_avg: number;
    player_count: number;
  } | null;
  teams: {
    team_id: number;
    team_name: string;
    spent: number;
    remaining: number;
    player_count: number;
    players: { player_id: number; name: string; sold_price: number; rating_score: number }[];
  }[];
  unsold_players: { player_id: number; name: string; base_price: number; last_bid: number }[];
  stats: { total_players: number; sold_count: number; unsold_count: number };
}

export default function SpectatePage() {
  const router = useRouter();
  const { eventId } = useParams<{ eventId: string }>();
  const eid = parseInt(eventId);
  const store = useAuctionStore();
  const [playerNames, setPlayerNames] = useState<Record<number, string>>({});
  const [playerPhotos, setPlayerPhotos] = useState<Record<number, string | null>>({});
  const [playerRatings, setPlayerRatings] = useState<Record<number, { age?: number | string | null; batting_rating?: number | string | null; bowling_rating?: number | string | null; fielding_rating?: number | string | null; category?: string | null }>>({});
  const [lastBidInfo, setLastBidInfo] = useState<{ team_id: number; amount: number } | null>(null);
  // Local countdown, ticked from the server's absolute deadline.
  const [spectateSecondsLeft, setSpectateSecondsLeft] = useState<number | null>(null);
  const [bidHistory, setBidHistory] = useState<
    { id: number; auction_player_id: number; team_id: number | null; amount: number; time: string }[]
  >([]);
  const [showHistory, setShowHistory] = useState(false);
  const [teamRosters, setTeamRosters] = useState<
    Record<number, { player_id: number; sold_price: number }[]>
  >({});
  const [historyFilter, setHistoryFilter] = useState<"all" | "pending" | "sold" | "unsold">("all");
  const [historySort, setHistorySort] = useState<"price-desc" | "price-asc" | "name">("price-desc");
  const [teamFilter, setTeamFilter] = useState<string>("all");

  const [eventMeta, setEventMeta] = useState<{ name: string; description: string | null; scheduled_at: string | null; timezone: string; logo: string | null; background_image: string | null } | null>(null);
  const [lastShownAuctionPlayerId, setLastShownAuctionPlayerId] = useState<number | null>(null);
  const [completedSummary, setCompletedSummary] = useState<CompletedSummary | null>(null);
  const [viewerCount, setViewerCount] = useState<number>(0);
  const [teamStripPage, setTeamStripPage] = useState(0);
  const [teamStripProgress, setTeamStripProgress] = useState(0);
  const teamStripProgressRef = useRef(0);
  const teamStripBidHoldUntilRef = useRef(0);
  const [saleCelebration, setSaleCelebration] = useState<{
    playerName: string;
    teamName: string;
    teamLogo?: string | null;
    soldPrice: number;
    playerId: number;
  } | null>(null);
  const saleCelebrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncState = useCallback(async () => {
    const [stateRes, eventRes, teamRes, viewerStatsRes] = await Promise.all([
      api.get(`/auction/events/${eid}/state`),
      api.get(`/auction/events/${eid}`).catch(() => ({ data: null })),
      api.get(`/auction/events/${eid}/teams`).catch(() => ({ data: [] })),
      api.get(`/auction/events/${eid}/viewer-stats`).catch(() => ({ data: null })),
    ]);
    const data = stateRes.data;
    // Keep the spectator's Zustand snapshot aligned with the auction API
    // schema, including no_timer and the absolute countdown deadline.
    store.setFullState({
      ...data,
      event_id: eid,
      active_auction_player_id:
        data.active_auction_player_id ?? data.active_player_id ?? null,
      no_timer: Boolean(data.no_timer),
      presentation_stage: data.presentation_stage || "welcome",
    });
    if (data.active_player_id) {
      setLastShownAuctionPlayerId(data.active_player_id);
    }
    if (eventRes.data) {
      setEventMeta({
        name: eventRes.data.name,
        description: eventRes.data.description ?? null,
        scheduled_at: eventRes.data.scheduled_at ?? null,
        timezone: eventRes.data.timezone || "Asia/Kolkata",
        logo: eventRes.data.logo ?? null,
        background_image: eventRes.data.background_image ?? null,
      });
    }
    if (teamRes.data) {
      const map: Record<number, { player_id: number; sold_price: number }[]> = {};
      teamRes.data.forEach(
        (t: { id: number; players: { player_id: number; sold_price: number }[] }) => {
          map[t.id] = t.players;
        }
      );
      setTeamRosters(map);
    }
    // Set initial viewer count from API (especially important for completed events)
    if (viewerStatsRes.data) {
      const count = data.status === "completed" 
        ? viewerStatsRes.data.total_unique_viewers 
        : viewerStatsRes.data.live_viewers;
      setViewerCount(count || 0);
    }
  }, [eid]);

  useEffect(() => {
    syncState();

    // Fetch player names regardless of event status
    api.get(`/auction/events/${eid}/players-info`).then(({ data }) => {
      const names: Record<number, string> = {};
      const photos: Record<number, string | null> = {};
      const ratings: Record<number, { age?: number | string | null; batting_rating?: number | string | null; bowling_rating?: number | string | null; fielding_rating?: number | string | null; category?: string | null }> = {};
      data.forEach(
        (row: { player_id: number; name: string; profile_photo: string | null; age?: number | string | null; batting_rating?: number | string | null; bowling_rating?: number | string | null; fielding_rating?: number | string | null; category?: string | null; category_name?: string | null }) => {
          names[row.player_id] = row.name;
          photos[row.player_id] = row.profile_photo;
          ratings[row.player_id] = {
            age: row.age,
            batting_rating: row.batting_rating,
            bowling_rating: row.bowling_rating,
            fielding_rating: row.fielding_rating,
            category: row.category_name || row.category || null,
          };
        }
      );
      setPlayerNames(names);
      setPlayerPhotos(photos);
      setPlayerRatings(ratings);
    }).catch(() => {});
  }, [eid]);

  // Only connect WebSocket for non-completed events
  useEffect(() => {
    // Don't connect WebSocket for completed events
    if (store.status === "completed") return;

    const token = localStorage.getItem("token") || "";
    const ws = new AuctionSocket(eid, token, {
      onStateChange: (state) => useAuctionStore.getState().setConnection(state),
      onMessage: (msg: any) => {
        useAuctionStore.getState().noteSeq(msg.seq);

        switch (msg.type) {
          case "auction_state":
          case "auction_reset":
            useAuctionStore.getState().setFullState(msg);
            break;

          case "new_bid": {
            const auction_player_id = msg.auction_player_id as number;
            const amount = msg.amount as number;
            const team_id = (msg.team_id as number) ?? null;
            useAuctionStore.getState().applyBid(
              auction_player_id,
              amount,
              team_id,
              msg.version,
              msg.deadline_epoch,
              msg.server_time
            );
            const time = new Date().toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            setLastBidInfo({ team_id, amount });
            setBidHistory((prev) => {
              const top = prev[0];
              // Guard against duplicate delivery of the same bid.
              if (
                top &&
                top.auction_player_id === auction_player_id &&
                top.team_id === team_id &&
                top.amount === amount
              ) {
                return prev;
              }
              return [
                { id: Date.now(), auction_player_id, team_id, amount, time },
                ...prev,
              ].slice(0, 20);
            });
            break;
          }

          // An auctioneer correction is not a team bidding, so it does not go
          // into the bid feed. 1.x broadcast both of these as "new_bid".
          case "bid_reverted":
          case "bid_corrected":
            useAuctionStore.getState().applyBid(
              msg.auction_player_id,
              msg.current_bid,
              msg.current_bid_team_id ?? null,
              msg.version
            );
            setLastBidInfo(
              msg.current_bid_team_id
                ? { team_id: msg.current_bid_team_id, amount: msg.current_bid }
                : null
            );
            break;

          case "player_sold": {
            const current = useAuctionStore.getState();
            const soldPlayer = current.players.find((player) => player.id === msg.auction_player_id);
            const winningTeam = current.teams.find((team) => team.id === msg.sold_to_team_id);
            if (saleCelebrationTimerRef.current) clearTimeout(saleCelebrationTimerRef.current);
            setSaleCelebration({
              playerName: msg.player_name || soldPlayer?.name || playerNames[soldPlayer?.player_id ?? -1] || "Player",
              teamName: msg.sold_to_team_name || winningTeam?.name || "Winning Team",
              teamLogo: winningTeam?.logo || null,
              soldPrice: Number(msg.sold_price || 0),
              playerId: soldPlayer?.player_id ?? msg.player_id ?? 0,
            });
            saleCelebrationTimerRef.current = setTimeout(() => {
              setSaleCelebration(null);
              saleCelebrationTimerRef.current = null;
            }, 3000);
            useAuctionStore.getState().markPlayerSold(
              msg.auction_player_id,
              msg.sold_to_team_id ?? null,
              msg.sold_price
            );
            syncState();
            break;
          }

          case "player_unsold":
          case "player_pulled":
            useAuctionStore.getState().markPlayerUnsold(msg.auction_player_id);
            setLastBidInfo(null);
            break;

          // Right to Match (new in 2.1.0). Bidding closed but the player is
          // neither sold nor unsold yet — say so, rather than leaving the
          // screen looking frozen.
          case "rtm_offered":
          case "rtm_exercised":
          case "rtm_raised":
            useAuctionStore.getState().setRtm({
              auction_player_id: msg.auction_player_id,
              player_id: msg.player_id,
              player_name: msg.player_name,
              stage: msg.stage,
              rights_team_id: msg.rights_team_id ?? null,
              rights_team_name: msg.rights_team_name ?? null,
              top_team_id: msg.top_team_id ?? null,
              top_team_name: msg.top_team_name ?? null,
              top_amount: msg.top_amount ?? null,
              version: msg.version,
            });
            break;

          case "player_up":
            useAuctionStore.getState().setActivePlayer(
              msg.auction_player_id,
              msg.base_price,
              msg.version,
              msg.deadline_epoch ?? null,
              msg.server_time
            );
            setLastShownAuctionPlayerId(msg.auction_player_id as number);
            setLastBidInfo(null);
            break;

          case "auction_started":
          case "auction_resumed":
            useAuctionStore.getState().setFullState({ status: "active" });
            syncState();
            break;
          case "auction_paused":
            useAuctionStore.getState().setFullState({ status: "paused" });
            break;
          case "auction_completed":
            useAuctionStore.getState().setFullState({ status: "completed" });
            break;
          case "presentation_stage_changed":
            useAuctionStore.getState().setPresentationStage(msg.stage);
            break;
          case "viewer_count":
            setViewerCount(msg.count as number);
            break;
          default:
            break;
        }
      },
    });
    ws.connect();

    return () => ws.close();
    // See the auctioneer page: `store` must not be a dependency here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eid]);

  // Derived from the server's absolute deadline (see store/auction.ts), so the
  // clock does not drift and a reconnecting viewer is immediately correct.
  // 1.x relied on a timer_tick broadcast once a second.
  useEffect(() => {
    if (store.noTimer || store.deadlineEpoch == null) {
      setSpectateSecondsLeft(null);
      return;
    }
    const tick = () => {
      const left = remainingSeconds(store.deadlineEpoch, store.clockOffset);
      setSpectateSecondsLeft(left == null ? null : Math.ceil(left));
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [store.deadlineEpoch, store.clockOffset, store.noTimer]);

  const auctionCaptainIds = new Set(
    store.teams
      .map((team) => Number(team.captain_id))
      .filter((id) => Number.isFinite(id) && id > 0)
  );
  const minAuctionBasePrice = getMinimumAuctionBasePrice(
    store.players,
    auctionCaptainIds,
    (player) => {
      const category = store.categories.find((item) => item.id === player.category_id);
      return category?.base_price && category.base_price > 0 ? category.base_price : player.base_price;
    }
  );

  // Match the auctioneer's six-team pages and seven-second rotation.
  const teamStripPageCount = Math.max(1, Math.ceil(store.teams.length / 6));
  const stripTeams = store.teams.length <= 6
    ? store.teams
    : store.teams.slice(teamStripPage * 6, teamStripPage * 6 + 6);

  useEffect(() => {
    if (store.teams.length <= 6 || store.status !== "active") {
      setTeamStripPage(0);
      teamStripProgressRef.current = 0;
      setTeamStripProgress(0);
      return;
    }
    const tickMs = 250;
    const rotationMs = 7000;
    const id = window.setInterval(() => {
      if (Date.now() < teamStripBidHoldUntilRef.current) {
        teamStripProgressRef.current = 0;
        setTeamStripProgress(0);
        return;
      }
      const next = teamStripProgressRef.current + (tickMs / rotationMs) * 100;
      if (next >= 100) {
        teamStripProgressRef.current = 0;
        setTeamStripProgress(0);
        setTeamStripPage((page) => (page + 1) % teamStripPageCount);
      } else {
        teamStripProgressRef.current = next;
        setTeamStripProgress(next);
      }
    }, tickMs);
    return () => window.clearInterval(id);
  }, [store.teams.length, store.status, teamStripPageCount]);

  useEffect(() => () => {
    if (saleCelebrationTimerRef.current) clearTimeout(saleCelebrationTimerRef.current);
  }, []);

  const activeAP = store.players.find((p) => p.id === store.activePlayerId);
  const displayAP =
    activeAP ||
    (lastShownAuctionPlayerId
      ? store.players.find((p) => p.id === lastShownAuctionPlayerId)
      : undefined);

  useEffect(() => {
    const leadingId = displayAP?.current_bid_team_id;
    if (!leadingId || store.teams.length <= 6) return;
    const index = store.teams.findIndex((team) => team.id === leadingId);
    if (index < 0) return;
    setTeamStripPage(Math.floor(index / 6));
    teamStripProgressRef.current = 0;
    setTeamStripProgress(0);
    teamStripBidHoldUntilRef.current = Date.now() + 15000;
  }, [displayAP?.current_bid_team_id, displayAP?.current_bid, store.teams]);
  const timer = spectateSecondsLeft ?? 0;
  const timerColor = timer > 30 ? "text-green-400" : timer > 10 ? "text-amber-400" : "text-red-400 animate-pulse";
  const captainIds = auctionCaptainIds;
  const soldPlayers = store.players.filter((p) => p.status === "sold" && !captainIds.has(Number(p.player_id)));
  const pendingPlayers = store.players.filter(
    (p) => p.status === "pending" && !captainIds.has(Number(p.player_id))
  );
  const unsoldPlayers = store.players.filter((p) => p.status === "unsold" && !captainIds.has(Number(p.player_id)));
  const pendingCount = pendingPlayers.length;

  // Teams are identified by their own id now, not by their captain's user id.
  const getTeamName = (teamId: number | null) => {
    if (teamId == null) return "—";
    const team = store.teams.find((t) => t.id === teamId);
    return team ? team.name : `Team #${teamId}`;
  };

  const getTeamNameForPlayer = (playerId: number): string | null => {
    for (const [teamIdStr, roster] of Object.entries(teamRosters)) {
      if (roster.some((tp) => tp.player_id === playerId)) {
        const tId = parseInt(teamIdStr, 10);
        return store.teams.find((t) => t.id === tId)?.name || null;
      }
    }
    return null;
  };

  const allPlayersFiltered = store.players
    .filter((p) => {
      const isCaptainPending = p.status === "pending" && captainIds.has(p.player_id);
      if (isCaptainPending) return false;
      const statusOk = historyFilter === "all" ? true : p.status === historyFilter;
      if (!statusOk) return false;

      if (teamFilter === "all") return true;
      const teamName = getTeamNameForPlayer(p.player_id);
      if (teamFilter === "unassigned") return teamName === null;
      return teamName === teamFilter;
    })
    .sort((a, b) => {
      if (historySort === "name") {
        const nameA = playerNames[a.player_id] || "";
        const nameB = playerNames[b.player_id] || "";
        return nameA.localeCompare(nameB);
      }
      const priceA = a.status === "sold" ? a.current_bid : 0;
      const priceB = b.status === "sold" ? b.current_bid : 0;
      return historySort === "price-desc" ? priceB - priceA : priceA - priceB;
    });
  const currentPlayerBidHistory = displayAP
    ? bidHistory.filter((b) => b.auction_player_id === displayAP.id)
    : [];

  useEffect(() => {
    setShowHistory(false);
  }, [displayAP?.id]);

  useEffect(() => {
    if (store.status !== "completed") {
      setCompletedSummary(null);
      return;
    }
    api.get(`/auction/events/${eid}/summary`)
      .then(({ data }) => setCompletedSummary(data as CompletedSummary))
      .catch(() => setCompletedSummary(null));
  }, [eid, store.status]);

  const rtmBanner = store.rtm ? (
    <div className="px-4 py-3 bg-blue-950/70 border-b border-blue-500/40 text-center">
      <p className="text-sm text-blue-100">
        <span className="font-bold">Right to Match</span> —{" "}
        {store.rtm.player_name ?? "this player"} drew{" "}
        <span className="font-semibold text-white">
          ₹{(store.rtm.top_amount ?? 0).toLocaleString("en-IN")}
        </span>{" "}
        from {store.rtm.top_team_name ?? "the top bidder"}.{" "}
        {store.rtm.stage === "offered" &&
          `${store.rtm.rights_team_name ?? "The rights holder"} is deciding whether to match.`}
        {store.rtm.stage === "raise_offered" &&
          `RTM exercised — ${store.rtm.top_team_name ?? "the top bidder"} may raise once.`}
        {store.rtm.stage === "match_offered" &&
          `${store.rtm.rights_team_name ?? "The rights holder"} must match the raise.`}
      </p>
    </div>
  ) : null;

  return (
    <div className="h-screen bg-gray-950 flex flex-col cursor-none select-none pointer-events-none" onContextMenu={(event) => event.preventDefault()}>
      {store.presentationStage === "welcome" ? (
        <div className="relative flex-1 flex flex-col items-center justify-center overflow-hidden bg-[#07090e] px-8 text-center">
          {eventMeta?.background_image && <div className="absolute inset-0 bg-cover bg-center opacity-25" style={{ backgroundImage: `url("${eventMeta.background_image}")` }} />}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_38%,rgba(180,112,26,0.28),transparent_55%),linear-gradient(135deg,#080b12_0%,#10151f_55%,#08090d_100%)]" />
          <div className="relative z-10 max-w-6xl">
            {eventMeta?.logo ? <img src={eventMeta.logo} alt="" className="mx-auto mb-8 h-36 w-36 object-contain" /> : <div className="mb-8 text-8xl">🏆</div>}
            <p className="mb-4 text-sm font-bold uppercase tracking-[0.45em] text-amber-300">Welcome to the auction</p>
            <h1 className="text-5xl sm:text-7xl lg:text-8xl font-black uppercase tracking-tight text-white">{eventMeta?.name || "Auction"}</h1>
            {eventMeta?.description && <p className="mx-auto mt-6 max-w-4xl text-xl sm:text-2xl text-amber-100/90">{eventMeta.description}</p>}
            {eventMeta?.scheduled_at && <p className="mt-8 text-lg font-semibold text-white/70">{formatInTimeZone(eventMeta.scheduled_at, eventMeta.timezone, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })}</p>}
          </div>
          <div className="absolute bottom-6 text-[10px] uppercase tracking-[0.35em] text-white/35">Live Auction Presentation</div>
        </div>
      ) : store.presentationStage === "intro" ? (
        <TeamIntroductionCeremony
          teams={store.teams}
          playerDetails={Object.fromEntries(store.players.map((player) => [player.player_id, {
            player_id: player.player_id,
            name: playerNames[player.player_id] || player.name || `Player #${player.player_id}`,
            profile_photo: playerPhotos[player.player_id] || player.profile_photo || null,
          }]))}
          audio={null}
          onComplete={() => {}}
        />
      ) : store.presentationStage === "squads" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#07090e] p-4 sm:p-6">
          <header className="mb-4 flex shrink-0 items-end justify-between border-b border-white/10 pb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.35em] text-amber-300">Final Team Line-ups</p>
              <h1 className="mt-1 text-3xl font-black text-white sm:text-4xl">Squad Overview</h1>
              <p className="mt-1 text-sm text-white/45">{eventMeta?.name || "Auction"}</p>
            </div>
            <div className="text-right text-sm text-white/60">{store.teams.length} Teams</div>
          </header>
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
            {store.teams.map((team) => {
              const roster = teamRosters[team.id] || store.players
                .filter((player) => player.status === "sold" && player.current_bid_team_id === team.id)
                .map((player) => ({ player_id: player.player_id, sold_price: player.current_bid }));
              const captainId = team.captain_id == null ? null : Number(team.captain_id);
              const captainPurchase = captainId == null ? undefined : roster.find((player) => player.player_id === captainId);
              const squadPlayers = roster.filter((player) => player.player_id !== captainId);
              const renderCard = (playerId: number, soldPrice?: number, captain = false) => {
                const name = playerNames[playerId] || (captain && team.captain_name) || `Player #${playerId}`;
                const photo = playerPhotos[playerId] || store.players.find((player) => player.player_id === playerId)?.profile_photo || null;
                return (
                  <div key={playerId} className={`relative aspect-[6/7] min-w-0 overflow-hidden rounded-lg border text-center shadow-lg ${captain ? "border-amber-400/70 ring-1 ring-amber-400/20" : "border-white/15"}`}>
                    {photo ? (
                      <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-600 to-slate-900"><span className="text-5xl font-black text-slate-300">{name.charAt(0).toUpperCase()}</span></div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/90" />
                    {captain && <span className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-amber-300/70 bg-black/65 text-sm font-black text-amber-300">★</span>}
                    <div className="absolute inset-x-0 bottom-0 z-10 px-2 pb-2 pt-8">
                      <p className="truncate text-xs font-extrabold text-white sm:text-sm">{name}</p>
                      {soldPrice !== undefined && <div className="mt-1"><span className="block text-[8px] font-bold uppercase tracking-wider text-white/70">Winning Bid</span><strong className="text-sm font-black tabular-nums text-amber-300 sm:text-base">₹{soldPrice.toLocaleString("en-IN")}</strong></div>}
                    </div>
                  </div>
                );
              };
              return (
                <article key={team.id} className="relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[0.045] p-3">
                  {team.logo && <img src={team.logo} alt="" aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-0 max-h-[65%] w-[65%] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.12]" />}
                  <div className="relative z-10 mb-2 flex shrink-0 items-center gap-2">
                    {team.logo && <img src={team.logo} alt="" className="h-9 w-9 shrink-0 object-contain" />}
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-black text-white">{team.name}</h2>
                      <p className="text-[10px] text-amber-200/75">Captain: {team.captain_name || "Not assigned"}</p>
                    </div>
                  </div>
                  <div className="relative z-10 grid min-h-0 flex-1 grid-cols-2 content-start justify-items-center gap-2 sm:grid-cols-3">
                    {captainId != null && renderCard(captainId, captainPurchase?.sold_price, true)}
                    {squadPlayers.map((player) => renderCard(player.player_id, player.sold_price))}
                    {captainId == null && squadPlayers.length === 0 && <p className="col-span-full py-8 text-center text-xs text-white/40">No captain or players assigned yet.</p>}
                  </div>
                  <div className="relative z-10 mt-2 shrink-0 border-t border-white/10 pt-2 text-right text-[10px] font-semibold tabular-nums text-white/65">
                    {team.player_count}/{team.max_players} players · Purse ₹{Math.max(0, team.budget - team.spent).toLocaleString("en-IN")}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {rtmBanner}
          <header className="relative z-10 flex shrink-0 items-center justify-between gap-4 border-b border-white/15 bg-black px-5 py-3 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {eventMeta?.logo ? <img src={eventMeta.logo} alt="" className="h-10 w-12 object-contain" /> : <span className="text-3xl">🏆</span>}
              <div className="min-w-0">
                <h1 className="truncate text-lg font-black uppercase tracking-tight text-white sm:text-xl">{eventMeta?.name || "Auction"}</h1>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-400">{store.status === "active" ? "LIVE AUCTION" : store.status === "paused" ? "AUCTION PAUSED" : store.status === "completed" ? "AUCTION COMPLETED" : "AUCTION READY"}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-5 text-center">
              <div><p className="text-lg font-black tabular-nums text-amber-300">{soldPlayers.length}/{store.players.length}</p><p className="text-[9px] font-bold uppercase tracking-wider text-white/45">Players</p></div>
              <div><p className="text-lg font-black tabular-nums text-sky-300">{unsoldPlayers.length}</p><p className="text-[9px] font-bold uppercase tracking-wider text-white/45">No Bid</p></div>
              <div><p className="text-lg font-black tabular-nums text-blue-300">{viewerCount}</p><p className="text-[9px] font-bold uppercase tracking-wider text-white/45">Watching</p></div>
            </div>
          </header>

          <main className="relative min-h-0 flex-1 overflow-hidden bg-cover bg-center" style={eventMeta?.background_image ? { backgroundImage: `url("${eventMeta.background_image}")` } : { background: "linear-gradient(105deg, #c81008 0%, #d42108 42%, #e85d04 75%, #f48c06 100%)" }}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[44%] hidden w-1 -skew-x-[10deg] bg-[#9e0b05]/80 lg:block" />
            <div className="relative z-10 mx-auto grid h-full w-full max-w-[1920px] grid-cols-1 gap-3 overflow-y-auto px-4 py-3 lg:grid-cols-12 lg:overflow-hidden lg:px-6">
              <section className="flex min-h-0 flex-col justify-center lg:col-span-6">
                {displayAP ? (
                  <AuctionPlayerShowcase
                    name={saleCelebration?.playerName || playerNames[displayAP.player_id] || displayAP.name || `PLAYER #${displayAP.player_id}`}
                    photo={playerPhotos[saleCelebration?.playerId ?? displayAP.player_id] || displayAP.profile_photo}
                    category={playerRatings[saleCelebration?.playerId ?? displayAP.player_id]?.category || "EMERALD"}
                    playerId={displayAP.player_id}
                    age={playerRatings[saleCelebration?.playerId ?? displayAP.player_id]?.age ?? "—"}
                    battingRating={playerRatings[saleCelebration?.playerId ?? displayAP.player_id]?.batting_rating ?? "—"}
                    bowlingRating={playerRatings[saleCelebration?.playerId ?? displayAP.player_id]?.bowling_rating ?? "—"}
                    fieldingRating={playerRatings[saleCelebration?.playerId ?? displayAP.player_id]?.fielding_rating ?? "—"}
                    sold={Boolean(saleCelebration) || displayAP.status === "sold"}
                  />
                ) : (
                  <div className="mx-auto w-full max-w-[460px] border border-white/20 bg-black/45 p-8 text-center">
                    <div className="mb-4 text-7xl">🏟️</div>
                    <h2 className="text-2xl font-black uppercase text-amber-300">{store.status === "completed" ? "Auction completed" : "Waiting for next player"}</h2>
                  </div>
                )}
              </section>

              <section className="mx-auto flex min-h-0 w-full max-w-[560px] flex-col justify-center gap-3 lg:col-span-6">
                <div className={`flex items-center justify-between border-b border-white/25 pb-2 ${store.noTimer ? "justify-end" : ""}`}>
                  {!store.noTimer && (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.25em] text-white/65">Bidding clock</p>
                      <p className={`font-mono text-5xl font-black tabular-nums sm:text-7xl ${timerColor}`}>{String(timer).padStart(2, "0")}</p>
                    </div>
                  )}
                  <div className="text-right">
                    <p className="text-[10px] font-black uppercase tracking-[0.25em] text-white/65">Current bid</p>
                    <p className="text-4xl font-black tabular-nums text-amber-300 sm:text-6xl">₹{displayAP ? (displayAP.current_bid > 0 ? displayAP.current_bid : displayAP.base_price).toLocaleString("en-IN") : "—"}</p>
                  </div>
                </div>

                {saleCelebration ? (
                  <div className="sold-panel-rise relative isolate overflow-hidden border border-amber-300/50 bg-gradient-to-r from-amber-700 via-yellow-600 to-amber-700 px-5 py-4 text-center shadow-[0_0_24px_rgba(255,193,7,0.35)]">
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                      <span className="sold-firework-burst absolute left-[3%] top-[8%] text-3xl">🎆</span>
                      <span className="sold-firework-burst absolute right-[4%] top-[7%] text-4xl" style={{ animationDelay: ".45s" }}>🎇</span>
                      <span className="sold-firework-burst absolute left-[18%] bottom-[8%] text-2xl" style={{ animationDelay: ".9s" }}>🎆</span>
                      <span className="sold-firework-burst absolute right-[17%] bottom-[8%] text-3xl" style={{ animationDelay: ".2s" }}>🎇</span>
                      <span className="sold-confetti-fall absolute left-[13%] top-0 text-lg" style={{ animationDelay: ".1s" }}>🎊</span>
                      <span className="sold-confetti-fall absolute left-[39%] top-0 text-lg" style={{ animationDelay: ".75s" }}>✨</span>
                      <span className="sold-confetti-fall absolute right-[34%] top-0 text-lg" style={{ animationDelay: "1.15s" }}>🎉</span>
                      <span className="sold-confetti-fall absolute right-[9%] top-0 text-lg" style={{ animationDelay: ".5s" }}>✨</span>
                    </div>
                    <p className="sold-banner-pop relative z-10 text-4xl font-black italic uppercase tracking-wider text-white">SOLD!</p>
                    <div className="mt-2 flex items-center justify-center gap-3">
                      {saleCelebration?.teamLogo && <img src={saleCelebration.teamLogo} alt="" className="h-9 w-9 object-contain" />}
                      <p className="text-sm font-black text-white">{saleCelebration?.teamName || (displayAP ? getTeamName(displayAP.current_bid_team_id) : "Winning Team")} · ₹{(saleCelebration?.soldPrice ?? displayAP?.current_bid ?? 0).toLocaleString("en-IN")}</p>
                    </div>
                    <style>{`@keyframes sold-banner-pop { 0% { opacity: 0; transform: translateY(12px) scale(.8); } 70% { opacity: 1; transform: translateY(-2px) scale(1.04); } 100% { opacity: 1; transform: none; } } @keyframes sold-firework-burst { 0% { opacity: 0; transform: scale(.25) rotate(-18deg); } 35% { opacity: 1; transform: scale(1.15) rotate(8deg); } 100% { opacity: 0; transform: scale(1.65) rotate(24deg); } } @keyframes sold-confetti-fall { 0% { opacity: 0; transform: translateY(-24px) rotate(0); } 18% { opacity: 1; } 100% { opacity: 0; transform: translateY(170px) rotate(560deg); } } .sold-banner-pop { animation: sold-banner-pop .7s ease-out both; } .sold-panel-rise { animation: sold-banner-pop .55s ease-out both; } .sold-firework-burst { animation: sold-firework-burst 1.8s ease-out infinite; } .sold-confetti-fall { animation: sold-confetti-fall 2.6s linear infinite; } @media (prefers-reduced-motion: reduce) { .sold-banner-pop, .sold-panel-rise, .sold-firework-burst, .sold-confetti-fall { animation: none !important; } }`}</style>
                  </div>
                ) : displayAP?.status === "sold" ? (
                  <div className="border border-emerald-300/40 bg-emerald-950/75 px-5 py-4 text-center">
                    <p className="text-3xl font-black uppercase tracking-wider text-emerald-300">SOLD</p>
                    <p className="mt-1 text-sm font-semibold text-white">{playerNames[displayAP.player_id] || displayAP.name || "Player"} · {getTeamName(displayAP.current_bid_team_id)} · ₹{displayAP.current_bid.toLocaleString("en-IN")}</p>
                  </div>
                ) : displayAP?.status === "unsold" ? (
                  <div className="border border-red-300/40 bg-red-950/75 px-5 py-4 text-center">
                    <p className="text-3xl font-black uppercase tracking-wider text-red-300">UNSOLD</p>
                    <p className="mt-1 text-sm text-white">{playerNames[displayAP.player_id] || displayAP.name || "Player"} remains unsold</p>
                  </div>
                ) : (
                  <div className="border border-white/25 bg-black/75 px-5 py-4 text-center shadow-2xl">
                    <p className="text-[10px] font-black uppercase tracking-[0.25em] text-white/50">Leading team</p>
                    <p className="mt-1 text-2xl font-black uppercase text-white sm:text-3xl">{displayAP?.current_bid_team_id ? getTeamName(displayAP.current_bid_team_id) : "No bids yet"}</p>
                  </div>
                )}


              </section>
            </div>
          </main>
          <section className="shrink-0 border-t border-white/15 bg-[#08090d] px-4 py-2 sm:px-6">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {stripTeams.map((team) => {
                const leading = displayAP?.current_bid_team_id === team.id;
                const remaining = Math.max(0, team.budget - team.spent);
                const reserveSlots = getRemainingAuctionReserveSlots(
                  store.rules?.team_min_players ?? 0,
                  team.player_count,
                  team.captain_id != null
                );
                const slotsLeft = Math.max(0, team.max_players - team.player_count);
                const maxBid = slotsLeft > 0
                  ? Math.max(0, remaining - reserveSlots * minAuctionBasePrice)
                  : 0;
                return (
                  <div key={team.id} className={`min-w-0 border px-3 py-2 ${leading ? "border-amber-300 bg-black/75 ring-1 ring-amber-300/60" : "border-white/20 bg-black/45"}`}>
                    <div className="flex items-center gap-2">
                      {team.logo && <img src={team.logo} alt="" className="h-7 w-7 shrink-0 object-contain" />}
                      <p className="truncate text-xs font-black uppercase text-white">{team.name}</p>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-white/70">
                      <span>{team.player_count}/{team.max_players} players</span>
                      <span className="text-amber-200">₹{remaining.toLocaleString("en-IN")}</span>
                    </div>
                    <p className="mt-1 text-[9px] font-bold uppercase text-white/45">Max bid ₹{Math.min(maxBid, remaining).toLocaleString("en-IN")}</p>
                  </div>
                );
              })}
            </div>
            {store.teams.length > 6 && (
              <div className="mt-1 h-1 overflow-hidden rounded bg-black/40">
                <div className="h-full bg-amber-300" style={{ width: `${teamStripProgress}%` }} />
              </div>
            )}
          </section>
          <section className="grid shrink-0 grid-cols-2 gap-2 border-t border-white/15 bg-[#08090d] px-4 py-2 sm:px-6">
            <div className="min-h-0 rounded-lg border border-amber-400/25 bg-black/45 p-2">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">Players</h2>
                <span className="text-[10px] font-bold tabular-nums text-white/60">{soldPlayers.length}/{Math.max(0, store.players.length - captainIds.size)}</span>
              </div>
              <div className="max-h-20 space-y-1 overflow-y-auto text-[10px] text-white/75">
                {soldPlayers.length ? soldPlayers.map((player) => (
                  <div key={player.id} className="flex justify-between gap-2"><span className="truncate">{playerNames[player.player_id] || player.name || `Player #${player.player_id}`}</span><span className="shrink-0 text-amber-200">₹{player.current_bid.toLocaleString("en-IN")}</span></div>
                )) : <p className="text-white/35">No players sold yet</p>}
              </div>
            </div>
            <div className="min-h-0 rounded-lg border border-sky-400/25 bg-black/45 p-2">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-sky-300">No Bid</h2>
                <span className="text-[10px] font-bold tabular-nums text-white/60">{unsoldPlayers.length}</span>
              </div>
              <div className="max-h-20 space-y-1 overflow-y-auto text-[10px] text-white/75">
                {unsoldPlayers.length ? unsoldPlayers.map((player) => (
                  <div key={player.id} className="truncate">{playerNames[player.player_id] || player.name || `Player #${player.player_id}`}</div>
                )) : <p className="text-white/35">No no-bid players</p>}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
