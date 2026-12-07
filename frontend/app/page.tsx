"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import brandLogo from "@/asset/Logo Png (3).png";

const capabilities = [
  {
    number: "01",
    title: "Event workspace",
    description: "Configure tournaments, venues, schedules, rules, teams and player pools from one organizer workspace.",
    icon: "🏟️",
  },
  {
    number: "02",
    title: "Live auction control",
    description: "Run the auction with live bidding, bid increments, timers, nominations and roster-aware purse controls.",
    icon: "🔨",
  },
  {
    number: "03",
    title: "Synchronized spectator view",
    description: "Project the same live auction, player cards, sold list and squad overview on a separate screen.",
    icon: "📺",
  },
  {
    number: "04",
    title: "Team & squad management",
    description: "Track team budgets, captain selections, player purchases and final squad composition as the auction unfolds.",
    icon: "🏆",
  },
];

const roles = [
  { title: "Administrators", detail: "Events, access and platform settings", icon: "🛡️" },
  { title: "Organizers", detail: "Teams, players, rules and event readiness", icon: "📋" },
  { title: "Auctioneers", detail: "Live auction operations and bidding", icon: "🎙️" },
  { title: "Spectators", detail: "Live event viewing and squad tracking", icon: "👀" },
];

export default function LandingPage() {
  const router = useRouter();

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) router.replace("/dashboard");
  }, [router]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#080b12] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-48 left-1/2 h-[34rem] w-[54rem] -translate-x-1/2 rounded-full bg-amber-500/[0.09] blur-[120px]" />
        <div className="absolute right-[-12rem] top-[34rem] h-[28rem] w-[28rem] rounded-full bg-sky-500/[0.07] blur-[110px]" />
        <div className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: "linear-gradient(rgba(148,163,184,.13) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,.13) 1px, transparent 1px)", backgroundSize: "56px 56px", maskImage: "linear-gradient(to bottom, black, transparent 75%)" }} />
      </div>

      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" aria-label="Auction home" className="flex items-center gap-3">
          <Image src={brandLogo} alt="Auction" className="h-11 w-auto" priority />
          <span className="hidden border-l border-white/15 pl-3 text-xs font-bold uppercase tracking-[0.24em] text-slate-400 sm:block">Live auction platform</span>
        </Link>
        <nav className="flex items-center gap-2 sm:gap-3" aria-label="Main navigation">
          <Link href="/auth/login" className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/5 hover:text-white">Sign in</Link>
          <Link href="/auth/signup" className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-amber-500/10 transition hover:-translate-y-0.5 hover:bg-amber-300">Create account <span aria-hidden="true">→</span></Link>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid min-h-[650px] w-full max-w-7xl items-center gap-14 px-5 pb-20 pt-16 sm:px-8 lg:grid-cols-[1.08fr_.92fr] lg:gap-10 lg:pb-28 lg:pt-20">
        <div className="max-w-3xl">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-300/[0.07] px-3.5 py-2 text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.8)]" />
            Built for live team auctions
          </div>
          <h1 className="max-w-3xl text-5xl font-black leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-7xl">
            Build your team.
            <span className="mt-2 block bg-gradient-to-r from-amber-300 via-orange-400 to-amber-500 bg-clip-text text-transparent">Own the auction.</span>
          </h1>
          <p className="mt-7 max-w-2xl text-base leading-8 text-slate-400 sm:text-lg">
            Everything needed to organize and run an IPL-style player auction — from event setup and player registration to live bidding, team purses and a synchronized spectator experience.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href="/auth/signup" className="inline-flex items-center justify-center gap-3 rounded-xl bg-amber-400 px-7 py-4 text-sm font-black text-slate-950 shadow-xl shadow-amber-500/15 transition hover:-translate-y-1 hover:bg-amber-300">
              Get started <span aria-hidden="true">↗</span>
            </Link>
            <Link href="/auth/login" className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/[0.035] px-7 py-4 text-sm font-bold text-white transition hover:border-white/30 hover:bg-white/[0.07]">
              Sign in to your workspace
            </Link>
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-semibold text-slate-500">
            <span className="flex items-center gap-2"><span className="text-emerald-400">✓</span> Real-time updates</span>
            <span className="flex items-center gap-2"><span className="text-emerald-400">✓</span> Role-based workspaces</span>
            <span className="flex items-center gap-2"><span className="text-emerald-400">✓</span> Projector-ready spectator view</span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-xl">
          <div className="absolute -inset-5 rounded-[2rem] bg-gradient-to-br from-amber-400/15 via-transparent to-sky-400/10 blur-2xl" />
          <div className="relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#111827]/90 p-4 shadow-[0_35px_100px_rgba(0,0,0,.55)] backdrop-blur-xl sm:p-5">
            <div className="flex items-center justify-between border-b border-white/10 px-2 pb-4">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.24em] text-amber-300">Live auction room</p>
                <p className="mt-1 text-sm font-black tracking-wide">THE CHAMPIONS CUP</p>
              </div>
              <span className="flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live</span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-4">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3"><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Players sold</p><p className="mt-1 text-2xl font-black tabular-nums">18<span className="text-sm text-slate-500"> / 40</span></p></div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3"><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Teams</p><p className="mt-1 text-2xl font-black tabular-nums">06</p></div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3"><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Watching</p><p className="mt-1 text-2xl font-black tabular-nums">124</p></div>
            </div>
            <div className="rounded-2xl border border-amber-300/20 bg-gradient-to-br from-amber-400/[0.12] to-orange-500/[0.035] p-5">
              <div className="flex items-start justify-between gap-4">
                <div><p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-amber-200/70">Current player</p><p className="mt-2 text-2xl font-black">PLAYER #027</p><p className="mt-1 text-xs text-slate-400">All-rounder · Emerald category</p></div>
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-200/20 bg-slate-950/60 text-3xl">🏏</div>
              </div>
              <div className="mt-6 flex items-end justify-between gap-3">
                <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Current bid</p><p className="mt-1 text-4xl font-black tracking-tight text-amber-300">₹ 8.5L</p></div>
                <div className="rounded-xl bg-slate-950/60 px-4 py-2 text-right"><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Bid timer</p><p className="font-mono text-2xl font-black text-white">00:12</p></div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3"><div className="flex items-center justify-between"><span className="text-xs font-bold">Falcons</span><span className="text-[10px] text-emerald-300">Leading bid</span></div><p className="mt-2 text-lg font-black">₹ 8.5L</p><div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full w-[62%] rounded-full bg-amber-400" /></div></div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3"><div className="flex items-center justify-between"><span className="text-xs font-bold">Titans</span><span className="text-[10px] text-slate-500">Purse left</span></div><p className="mt-2 text-lg font-black">₹ 21.5L</p><div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full w-[34%] rounded-full bg-sky-400" /></div></div>
            </div>
            <div className="mt-4 flex items-center justify-between px-1 text-[10px] font-semibold text-slate-500"><span>● WebSocket connected</span><span>Live room preview</span></div>
          </div>
        </div>
      </section>

      <section className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-amber-300">One platform. Every stage.</p>
            <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">From the first team entry to the final hammer.</h2>
            <p className="mt-4 leading-7 text-slate-400">A connected workflow for every person involved in making the event happen.</p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {capabilities.map((item) => (
              <article key={item.number} className="group rounded-2xl border border-white/[0.08] bg-[#111827]/65 p-5 transition duration-200 hover:-translate-y-1 hover:border-amber-300/30 hover:bg-[#151e2e]">
                <div className="flex items-center justify-between"><span className="text-2xl">{item.icon}</span><span className="text-[10px] font-black tracking-[0.2em] text-slate-600">{item.number}</span></div>
                <h3 className="mt-6 text-base font-extrabold">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{item.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-20">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl"><p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-amber-300">Designed around your role</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">The right tools for every role.</h2><p className="mt-4 leading-7 text-slate-400">Each role gets a focused workspace, with permissions and controls appropriate to the job.</p></div>
          <Link href="/auth/signup" className="inline-flex shrink-0 items-center gap-2 text-sm font-extrabold text-amber-300 transition hover:text-amber-200">Create your workspace <span aria-hidden="true">→</span></Link>
        </div>
        <div className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {roles.map((role) => <div key={role.title} className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-2xl">{role.icon}</span><div><h3 className="text-sm font-extrabold">{role.title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{role.detail}</p></div></div>)}
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/[0.07] px-5 py-7 text-center text-xs text-slate-600">
        Powered by Padmajak Innovations
      </footer>
    </main>
  );
}
