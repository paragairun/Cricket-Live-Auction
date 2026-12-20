"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";

export default function YouTubeLivePlayer({ eventId }: { eventId: number }) {
  const [videoId, setVideoId] = useState<string | null>(null);
  const [watchUrl, setWatchUrl] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  useEffect(() => {
    let active = true;
    api.get(`/youtube/events/${eventId}/public`).then(({ data }) => {
      if (!active || !data.live || typeof data.video_id !== "string" || !/^[A-Za-z0-9_-]{6,20}$/.test(data.video_id)) return;
      setVideoId(data.video_id);
      setWatchUrl(typeof data.watch_url === "string" ? data.watch_url : null);
    }).catch(() => {});
    return () => { active = false; };
  }, [eventId]);
  if (!videoId) return null;
  return (
    <aside className="fixed bottom-4 right-4 z-[100] w-[min(92vw,380px)] overflow-hidden rounded-xl border border-white/20 bg-black shadow-2xl pointer-events-auto">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <span className="text-xs font-bold uppercase tracking-wider text-red-300">YouTube Live</span>
        <div className="flex items-center gap-3"><button type="button" onClick={() => setExpanded(v => !v)} className="text-xs text-white/70">{expanded ? "Minimise" : "Watch live"}</button>{watchUrl && <a href={watchUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-white/70 underline">Open on YouTube</a>}</div>
      </div>
      {expanded && <div className="aspect-video w-full bg-black"><iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&playsinline=1`} title="YouTube live auction stream" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>}
    </aside>
  );
}
