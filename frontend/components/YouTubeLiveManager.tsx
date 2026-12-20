"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";

type Status = { connected: boolean; channel_title?: string; video_id?: string | null; watch_url?: string | null };
type Props = { eventId: number };

export default function YouTubeLiveManager({ eventId }: Props) {
  const [status, setStatus] = useState<Status>({ connected: false });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState("unlisted");
  const [stream, setStream] = useState<{ ingestion_address?: string; stream_name?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = async () => {
    const { data } = await api.get(`/youtube/events/${eventId}/status`);
    setStatus(data);
  };
  useEffect(() => { refresh().catch(() => setError("Could not load YouTube connection status.")); }, [eventId]);

  const connect = async () => {
    setBusy(true); setError("");
    try {
      const { data } = await api.get(`/youtube/events/${eventId}/connect`);
      window.location.assign(data.authorization_url);
    } catch (e: any) { setError(e?.response?.data?.detail || "Could not start YouTube connection."); setBusy(false); }
  };
  const create = async () => {
    setBusy(true); setError(""); setNotice(""); setStream(null);
    try {
      const { data } = await api.post(`/youtube/events/${eventId}/broadcast`, { title, description, privacy_status: privacy });
      setStatus(data); setStream(data.stream); setNotice("YouTube broadcast created. Copy the stream key now; it is not stored by this app.");
    } catch (e: any) { setError(e?.response?.data?.detail || "Could not create YouTube broadcast."); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!window.confirm("Disconnect this YouTube channel from the event?")) return;
    setBusy(true); setError("");
    try { await api.delete(`/youtube/events/${eventId}/connection`); setStatus({ connected: false }); setStream(null); setNotice("YouTube channel disconnected."); }
    catch (e: any) { setError(e?.response?.data?.detail || "Could not disconnect YouTube."); }
    finally { setBusy(false); }
  };
  const copy = async (value: string, label: string) => {
    await navigator.clipboard.writeText(value);
    setNotice(`${label} copied.`);
  };

  return (
    <section className="card space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white">YouTube Live</h2>
        <p className="mt-1 text-sm text-gray-400">Connect the event to your YouTube channel, create a broadcast, and share its viewing link independently via WhatsApp, Telegram, or any channel you choose.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">{notice}</p>}
      {!status.connected ? (
        <button type="button" disabled={busy} onClick={connect} className="rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white hover:bg-red-500 disabled:opacity-50">
          {busy ? "Connecting…" : "Connect YouTube account"}
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-500/20 bg-green-500/5 p-4">
            <div><p className="text-xs uppercase tracking-wider text-green-300">Connected channel</p><p className="mt-1 font-semibold text-white">{status.channel_title}</p></div>
            <button type="button" disabled={busy} onClick={disconnect} className="rounded-lg border border-gray-700 px-3 py-2 text-xs text-gray-300 hover:border-red-500 hover:text-red-300">Disconnect</button>
          </div>
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4">
            <p className="font-semibold text-sky-200">Full spectator dashboard broadcast</p>
            <p className="mt-1 text-sm text-gray-300">Open the dedicated capture view to send the complete spectator dashboard to YouTube, including Squad Overview, the intro and team presentation, Sold Players, No Bid, and the live auction screen.</p>
            <a
              href={`/auction/${eventId}/broadcast`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex rounded-lg bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400"
            >
              Open broadcast view
            </a>
            <p className="mt-2 text-xs text-gray-400">Sign in to the auction app in this browser first. In OBS, use Window Capture to capture this browser window (not Browser Source). Keep the window open and signed in while streaming. The capture view mirrors the spectator presentation and intentionally hides the YouTube player to prevent feedback.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-gray-300 sm:col-span-2">Broadcast title<input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="e.g. Mumbai Premier League Auction" className="input mt-1 w-full" /></label>
            <label className="text-sm text-gray-300 sm:col-span-2">Description<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={5000} rows={3} className="input mt-1 w-full" /></label>
            <label className="text-sm text-gray-300">Visibility<select value={privacy} onChange={e => setPrivacy(e.target.value)} className="input mt-1 w-full"><option value="unlisted">Unlisted (recommended for link sharing)</option><option value="public">Public</option></select></label>
          </div>
          <button type="button" disabled={busy || !title.trim()} onClick={create} className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-black hover:bg-amber-400 disabled:opacity-50">{busy ? "Creating…" : "Create YouTube Live broadcast"}</button>
          {status.watch_url && <div className="rounded-xl border border-gray-700 p-4"><p className="text-xs uppercase tracking-wider text-gray-400">Audience viewing link</p><p className="mt-2 break-all text-sm text-white">{status.watch_url}</p><button type="button" onClick={() => copy(status.watch_url!, "Viewing link")} className="mt-3 rounded-lg bg-gray-800 px-3 py-2 text-xs font-semibold text-white">Copy YouTube link</button><p className="mt-2 text-xs text-gray-500">Share this link yourself through WhatsApp, Telegram, or any other channel.</p></div>}
          {stream && <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3"><p className="font-semibold text-amber-200">Streaming software setup</p><p className="text-xs text-gray-400">Enter the server and stream key in YouTube-compatible streaming software. The stream key is shown only once here and is not saved in the auction database.</p><div><p className="text-xs text-gray-400">Stream server</p><p className="break-all text-sm text-white">{stream.ingestion_address}</p><button type="button" onClick={() => copy(stream.ingestion_address || "", "Stream server")} className="mt-1 text-xs text-amber-300 underline">Copy server</button></div><div><p className="text-xs text-gray-400">Stream key</p><p className="break-all text-sm text-white">{stream.stream_name}</p><button type="button" onClick={() => copy(stream.stream_name || "", "Stream key")} className="mt-1 text-xs text-amber-300 underline">Copy stream key</button></div></div>}
        </>
      )}
    </section>
  );
}
