"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import api from "@/lib/api";
import UserSearchInvite from "@/components/UserSearchInvite";
import { fromDateTimeLocalInTimeZone, toDateTimeLocalInTimeZone } from "@/lib/timezone";

interface AuctionEvent {
  id: number;
  name: string;
  status: string;
  organizer_id: number | null;
  allowed_domains: string[];
  scheduled_at: string | null;
  timezone: string;
}


const STATUS_COLOR: Record<string, string> = {
  draft: "bg-gray-700 text-gray-300",
  ready: "bg-blue-500/20 text-blue-400",
  active: "bg-green-500/20 text-green-400",
  paused: "bg-amber-500/20 text-amber-400",
  completed: "bg-gray-800 text-gray-500",
};

export default function AdminEventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const eid = parseInt(eventId);
  const [event, setEvent] = useState<AuctionEvent | null>(null);
  const [domains, setDomains] = useState("");
  const [name, setName] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [saving, setSaving] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    api.get(`/admin/events/${eid}`).then(({ data }) => {
      setEvent(data);
      setName(data.name || "");
      setDomains(data.allowed_domains.join(", "));
      setTimezone(data.timezone || "Asia/Kolkata");
      setScheduledAt(toDateTimeLocalInTimeZone(data.scheduled_at, data.timezone || "Asia/Kolkata"));
    });
  }, [eid]);

  const flash = (type: "ok" | "err", text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 3000);
  };

  const saveName = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      flash("err", "Event name cannot be empty.");
      return;
    }
    setNameSaving(true);
    try {
      const { data } = await api.patch(`/admin/events/${eid}`, { name: trimmedName });
      setEvent(data);
      setName(data.name);
      flash("ok", "Event name saved.");
    } catch (err: unknown) {
      flash("err", err instanceof Error ? err.message : "Failed to save event name.");
    } finally {
      setNameSaving(false);
    }
  };

  const saveDomains = async () => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/admin/events/${eid}`, {
        allowed_domains: domains.split(",").map((d) => d.trim()).filter(Boolean),
      });
      setEvent(data);
      flash("ok", "Domains saved.");
    } catch {
      flash("err", "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const saveSchedule = async () => {
    setScheduleSaving(true);
    try {
      const { data } = await api.patch(`/admin/events/${eid}`, {
        scheduled_at: scheduledAt ? fromDateTimeLocalInTimeZone(scheduledAt, timezone) : null,
      });
      setEvent(data);
      flash("ok", "Schedule saved.");
    } catch (err: unknown) {
      flash("err", err instanceof Error ? err.message : "Failed to save schedule.");
    } finally {
      setScheduleSaving(false);
    }
  };

  const isCompleted = event?.status === "completed";

  return (
    <div className="min-h-screen p-8 bg-gray-950">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-8">
          <a href="/admin/events" className="text-gray-500 hover:text-white text-sm">← Events</a>
          <h1 className="text-2xl font-bold">{event?.name || "..."}</h1>
          {event && (
            <span className={`text-xs px-2.5 py-1 rounded-full font-medium capitalize ${STATUS_COLOR[event.status] ?? ""}`}>
              {event.status}
            </span>
          )}
        </div>

        {/* Flash message */}
        {msg && (
          <div className={`rounded-lg p-3 mb-4 text-sm ${msg.type === "ok" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
            {msg.text}
          </div>
        )}

        <div className="space-y-5">
          {/* Event name */}
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
              Event Name
            </h2>
            <input
              className="input mb-3"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              placeholder="Enter event name"
              disabled={isCompleted || nameSaving}
            />
            {!isCompleted && (
              <button className="btn-primary" onClick={saveName} disabled={nameSaving || !name.trim()}>
                {nameSaving ? "Saving..." : "Save Event Name"}
              </button>
            )}
            {isCompleted && <p className="text-[11px] text-gray-500 mt-2">Completed events cannot be renamed.</p>}
          </div>

          {/* Organizer */}
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">
              Organizer
            </h2>
            <div className={isCompleted ? "opacity-50 pointer-events-none" : ""}>
              <UserSearchInvite
                eventId={eid}
                role="organizer"
                label="Assign or invite organizer"
                currentUserId={event?.organizer_id}
                onAssigned={(user) => {
                  if (user) setEvent((e) => e ? { ...e, organizer_id: user.id } : e);
                }}
              />
            </div>
            {isCompleted && <p className="text-[11px] text-gray-500 mt-2">Cannot change organizer for completed events.</p>}
          </div>

          {/* Schedule */}
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-1">
              Auction Schedule
            </h2>
            <p className="text-xs text-gray-600 mb-4">
              Set the date and time when the live auction will take place. All devices use the admin default time zone: {timezone}.
            </p>
            <input
              type="datetime-local"
              className={`input mb-3 ${isCompleted ? "bg-gray-900 text-gray-500 cursor-not-allowed" : ""}`}
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              disabled={isCompleted}
            />
            {scheduledAt && (
              <p className="text-xs text-amber-400/80 mb-3">
                📅 {scheduledAt.replace("T", " ")} ({timezone})
              </p>
            )}
            {!isCompleted && (
              <button className="btn-primary" onClick={saveSchedule} disabled={scheduleSaving}>
                {scheduleSaving ? "Saving..." : "Save Schedule"}
              </button>
            )}
          </div>

          {/* Allowed domains */}
          <div className="card">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-1">
              Allowed Email Domains
            </h2>
            <p className="text-xs text-gray-500 mb-4">
              Only users with these email domains will appear in the player pool.
              Leave blank to allow all users.
            </p>
            <input
              className={`input mb-3 ${isCompleted ? "bg-gray-900 text-gray-500 cursor-not-allowed" : ""}`}
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
              placeholder="company.com, saasflash.ai"
              disabled={isCompleted}
            />
            {!isCompleted && (
              <button className="btn-primary" onClick={saveDomains} disabled={saving}>
                {saving ? "Saving..." : "Save Domains"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
