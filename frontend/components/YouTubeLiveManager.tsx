"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";

type Status = {
  connected: boolean;
  channel_title?: string;
  video_id?: string | null;
  watch_url?: string | null;
  broadcast_status?: "idle" | "starting" | "live" | "stopping" | "stopped" | "error";
  broadcast_error?: string | null;
};
type Props = { eventId: number };

const statusLabel: Record<string, string> = {
  idle: "Not started",
  starting: "Starting broadcast…",
  live: "Streaming to YouTube",
  stopping: "Stopping broadcast…",
  stopped: "Broadcast stopped",
  error: "Broadcast error",
};

export default function YouTubeLiveManager({ eventId }: Props) {
  const [status, setStatus] = useState<Status>({ connected: false });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState("unlisted");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      const { data } = await api.get(`/youtube/events/${eventId}/status`);
      if (mounted) setStatus(data);
    };
    refresh().catch(() => { if (mounted) setError("Could not load YouTube connection status."); });
    const timer = window.setInterval(() => refresh().catch(() => {}), 4000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [eventId]);

  const connect = async () => {
    setBusy(true); setError("");
    try {
      const { data } = await api.get(`/youtube/events/${eventId}/connect`);
      window.location.assign(data.authorization_url);
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Could not start YouTube connection.");
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data } = await api.post(`/youtube/events/${eventId}/broadcast`, {
        title: title.trim(), description, privacy_status: privacy,
      });
      setStatus(data);
      setNotice("The platform is starting the spectator-dashboard broadcast. You do not need OBS or streaming software.");
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Could not start YouTube broadcast.");
    } finally { setBusy(false); }
  };

  const stop = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data } = await api.post(`/youtube/events/${eventId}/broadcast/stop`);
      setStatus(data);
      setNotice("The platform has received the stop request.");
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Could not stop YouTube broadcast.");
    } finally { setBusy(false); }
  };

  const disconnect = async () => {
    if (!window.confirm("Disconnect this YouTube channel from the event?")) return;
    setBusy(true); setError("");
    try {
      await api.delete(`/youtube/events/${eventId}/connection`);
      setStatus({ connected: false });
      setNotice("YouTube channel disconnected.");
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Could not disconnect YouTube.");
    } finally { setBusy(false); }
  };

  const copyLink = async () => {
    if (!status.watch_url) return;
    await navigator.clipboard.writeText(status.watch_url);
    setNotice("YouTube audience link copied.");
  };

  const active = ["starting", "live", "stopping"].includes(status.broadcast_status || "");

  return (
    <section className="card space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white">YouTube Live</h2>
        <p className="mt-1 text-sm text-gray-400">
          Connect your YouTube channel once. The platform will broadcast the complete spectator dashboard automatically.
          Share the audience link separately through WhatsApp, Telegram, or any channel you choose.
        </p>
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
            <button type="button" disabled={busy || active} onClick={disconnect} className="rounded-lg border border-gray-700 px-3 py-2 text-xs text-gray-300 hover:border-red-500 hover:text-red-300 disabled:opacity-40">Disconnect</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-gray-300 sm:col-span-2">Broadcast title
              <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="e.g. Mumbai Premier League Auction" className="input mt-1 w-full" />
            </label>
            <label className="text-sm text-gray-300 sm:col-span-2">Description
              <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={5000} rows={3} className="input mt-1 w-full" />
            </label>
            <label className="text-sm text-gray-300">Visibility
              <select value={privacy} onChange={e => setPrivacy(e.target.value)} className="input mt-1 w-full">
                <option value="unlisted">Unlisted (recommended for link sharing)</option>
                <option value="public">Public</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || active || !title.trim()} onClick={start} className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-black hover:bg-amber-400 disabled:opacity-50">
              {busy ? "Please wait…" : "Start auction broadcast"}
            </button>
            {active && <button type="button" disabled={busy} onClick={stop} className="rounded-xl border border-red-500/50 px-5 py-3 text-sm font-bold text-red-300 hover:bg-red-500/10 disabled:opacity-50">Stop broadcast</button>}
          </div>
          <div className="rounded-xl border border-gray-700 p-4">
            <p className="text-xs uppercase tracking-wider text-gray-400">Broadcast status</p>
            <p className="mt-1 font-semibold text-white">{statusLabel[status.broadcast_status || "idle"] || "Not started"}</p>
            {status.broadcast_error && <p role="alert" className="mt-2 text-sm text-red-300">{status.broadcast_error}</p>}
            {status.watch_url && <div className="mt-4 border-t border-gray-700 pt-4">
              <p className="text-xs uppercase tracking-wider text-gray-400">Audience viewing link</p>
              <p className="mt-2 break-all text-sm text-white">{status.watch_url}</p>
              <button type="button" onClick={copyLink} className="mt-3 rounded-lg bg-gray-800 px-3 py-2 text-xs font-semibold text-white">Copy YouTube link</button>
              <p className="mt-2 text-xs text-gray-500">Share this link yourself. Viewers will see the live spectator dashboard, including presentation screens and overlays.</p>
            </div>}
          </div>
        </>
      )}
    </section>
  );
}
