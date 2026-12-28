"use client";

interface AuctionPlayerShowcaseProps {
  name: string;
  photo?: string | null;
  category?: string | null;
  playerId?: number | null;
  age?: number | string | null;
  battingRating?: number | string | null;
  bowlingRating?: number | string | null;
  fieldingRating?: number | string | null;
  sold?: boolean;
}

export default function AuctionPlayerShowcase({
  name,
  photo,
  category,
  playerId,
  age,
  battingRating,
  bowlingRating,
  fieldingRating,
  sold = false,
}: AuctionPlayerShowcaseProps) {
  return (
    <div className="bg-[#f4f4f2] text-[#111111] shadow-2xl overflow-hidden flex flex-col max-h-full w-full max-w-[460px] mx-auto lg:mx-0">
      <div className="relative flex-1 min-h-0 bg-[#dcdcd8] overflow-hidden">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt={name} className="w-full h-full object-cover object-top" />
        )}
      </div>
      <div className="px-3.5 pt-2 pb-1.5 flex items-center gap-3 border-b border-neutral-300">
        <div className="shrink-0 flex flex-col items-center gap-0.5 pb-0.5">
          <span className="bg-[#f59e0b] text-white text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full">{category || "EMERALD"}</span>
          <span className="text-[10px] font-bold text-neutral-600">{sold ? "SOLD" : playerId ? `#${playerId}` : "PLAYER"}</span>
        </div>
        <div className="min-w-0 flex-1 min-h-12 flex items-center">
          <h2 className="w-full font-black uppercase text-[clamp(1.25rem,3vw,2.25rem)] tracking-[0.08em] text-[#111111] leading-[1.05] truncate">{name}</h2>
        </div>
      </div>
      <div className="grid grid-cols-4 px-3.5 py-2 text-center bg-[#f4f4f2]">
        <div><div className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">AGE</div><div className="text-sm font-black text-[#111111] tabular-nums">{age ?? "—"}</div></div>
        <div><div className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">BAT</div><div className="text-sm font-black text-[#111111] tabular-nums">{battingRating ?? "—"}</div></div>
        <div><div className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">BALL</div><div className="text-sm font-black text-[#111111] tabular-nums">{bowlingRating ?? "—"}</div></div>
        <div><div className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">FIELD</div><div className="text-sm font-black text-[#111111] tabular-nums">{fieldingRating ?? "—"}</div></div>
      </div>
    </div>
  );
}
