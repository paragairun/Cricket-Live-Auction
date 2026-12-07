"use client";

import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/auth";

const ROLE_CONFIG: Record<string, { label: string; description: string; icon: string; href: string; tone: string }> = {
  admin: {
    label: "Admin Panel",
    description: "Create and manage auction events, access and platform settings.",
    icon: "🛡️",
    href: "/admin/events",
    tone: "border-violet-400/20 bg-violet-400/[0.06]",
  },
  organizer: {
    label: "Organizer Panel",
    description: "Set up teams, players, rosters, event rules and readiness.",
    icon: "📋",
    href: "/organizer/events",
    tone: "border-sky-400/20 bg-sky-400/[0.06]",
  },
  auctioneer: {
    label: "Auctioneer Panel",
    description: "Control the live auction, bids, timers and player progression.",
    icon: "🔨",
    href: "/dashboard",
    tone: "border-amber-400/20 bg-amber-400/[0.06]",
  },
  viewer: {
    label: "Dashboard",
    description: "Browse events and spectate live auctions.",
    icon: "🏏",
    href: "/dashboard",
    tone: "border-emerald-400/20 bg-emerald-400/[0.06]",
  },
  player: {
    label: "Dashboard",
    description: "Browse events and spectate live auctions.",
    icon: "🏏",
    href: "/dashboard",
    tone: "border-emerald-400/20 bg-emerald-400/[0.06]",
  },
};

interface Props {
  onClose?: () => void;
}

export default function RolePicker({ onClose }: Props) {
  const router = useRouter();
  const { user, setActivePanel } = useAuthStore();
  const roles = Array.from(new Set(user?.roles ?? ["viewer"]));

  const handlePick = (role: string) => {
    setActivePanel(role);
    const config = ROLE_CONFIG[role];
    if (onClose) onClose();
    router.push(config?.href ?? "/dashboard");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#03060b]/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="role-picker-title">
      <div className="w-full max-w-xl overflow-hidden rounded-3xl border border-white/10 bg-[#101827] shadow-[0_30px_100px_rgba(0,0,0,.65)]">
        <div className="border-b border-white/[0.08] bg-gradient-to-r from-amber-400/[0.10] via-transparent to-sky-400/[0.06] px-6 py-7 sm:px-8">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/10 text-xl">✦</div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.24em] text-amber-300">Workspace selection</p>
          <h2 id="role-picker-title" className="mt-2 text-2xl font-black tracking-tight text-white">Welcome back{user?.name ? `, ${user.name}` : ""}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Choose the workspace you want to open. You can switch roles again from your dashboard.</p>
        </div>
        <div className="space-y-3 p-5 sm:p-7">
          {roles.map((role) => {
            const config = ROLE_CONFIG[role];
            if (!config) return null;
            return (
              <button
                key={role}
                onClick={() => handlePick(role)}
                className={`group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-amber-300/40 hover:bg-white/[0.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 ${config.tone}`}
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/20 text-2xl">{config.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-white transition group-hover:text-amber-200">{config.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-400">{config.description}</span>
                </span>
                <span aria-hidden="true" className="text-lg text-slate-500 transition group-hover:translate-x-1 group-hover:text-amber-300">→</span>
              </button>
            );
          })}
        </div>
        {onClose && <div className="border-t border-white/[0.08] px-6 py-4 text-right"><button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-xs font-bold text-slate-400 transition hover:bg-white/[0.06] hover:text-white">Cancel</button></div>}
      </div>
    </div>
  );
}
