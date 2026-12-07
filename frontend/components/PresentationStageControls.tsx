"use client";

import { useState } from "react";
import api from "@/lib/api";

export type PresentationStage = "welcome" | "intro" | "auction" | "squads";

const STAGES: { id: PresentationStage; label: string }[] = [
  { id: "welcome", label: "Welcome" },
  { id: "intro", label: "Team Intro" },
  { id: "auction", label: "Live Auction" },
  { id: "squads", label: "Squad Overview" },
];

export default function PresentationStageControls({
  eventId,
  stage,
  onStageChange,
}: {
  eventId: number;
  stage: PresentationStage;
  onStageChange: (stage: PresentationStage) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectStage = async (next: PresentationStage) => {
    if (saving || next === stage) return;
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/auction/events/${eventId}/presentation-stage`, { stage: next });
      onStageChange(next);
    } catch {
      setError("Could not update projector screen");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed z-[400] top-3 right-3 max-w-[calc(100vw-1.5rem)] rounded-xl border border-white/15 bg-slate-950/95 p-2 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-1.5">
        <span className="hidden sm:inline px-2 text-[9px] font-bold uppercase tracking-widest text-amber-300">Projector</span>
        {STAGES.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={saving}
            onClick={() => selectStage(item.id)}
            aria-pressed={stage === item.id}
            className={`rounded-lg px-2.5 py-2 text-[10px] sm:text-xs font-bold transition ${stage === item.id ? "bg-amber-300 text-black" : "bg-white/5 text-white/75 hover:bg-white/10"} disabled:opacity-50`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error && <p className="mt-1 text-right text-[10px] text-red-300">{error}</p>}
    </div>
  );
}
