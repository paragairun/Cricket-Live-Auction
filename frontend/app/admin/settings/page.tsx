"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";

const TIMEZONES = [
  ["Asia/Kolkata", "India (IST, UTC+05:30)"],
  ["Asia/Dubai", "Dubai (GST, UTC+04:00)"],
  ["Asia/Singapore", "Singapore (SGT, UTC+08:00)"],
  ["Asia/Kathmandu", "Nepal (NPT, UTC+05:45)"],
  ["Asia/Dhaka", "Bangladesh (BST, UTC+06:00)"],
  ["Asia/Karachi", "Pakistan (PKT, UTC+05:00)"],
  ["Asia/Bangkok", "Thailand (ICT, UTC+07:00)"],
  ["Asia/Tokyo", "Japan (JST, UTC+09:00)"],
  ["Asia/Shanghai", "China (CST, UTC+08:00)"],
  ["Asia/Hong_Kong", "Hong Kong (HKT, UTC+08:00)"],
  ["Asia/Jerusalem", "Israel"],
  ["Europe/London", "United Kingdom (GMT/BST)"],
  ["Europe/Paris", "Central Europe (CET/CEST)"],
  ["Europe/Berlin", "Germany (CET/CEST)"],
  ["Europe/Athens", "Eastern Europe (EET/EEST)"],
  ["Africa/Johannesburg", "South Africa (SAST, UTC+02:00)"],
  ["Africa/Nairobi", "East Africa (EAT, UTC+03:00)"],
  ["America/New_York", "US Eastern (ET)"],
  ["America/Chicago", "US Central (CT)"],
  ["America/Denver", "US Mountain (MT)"],
  ["America/Los_Angeles", "US Pacific (PT)"],
  ["America/Toronto", "Toronto (ET)"],
  ["America/Vancouver", "Vancouver (PT)"],
  ["America/Sao_Paulo", "Brazil (BRT)"],
  ["Australia/Perth", "Western Australia (AWST, UTC+08:00)"],
  ["Australia/Sydney", "Eastern Australia (AEST/AEDT)"],
  ["Pacific/Auckland", "New Zealand (NZST/NZDT)"],
] as const;

export default function AdminSettingsPage() {
  const router = useRouter();
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [savedTimezone, setSavedTimezone] = useState("Asia/Kolkata");
  const [availableTimezones, setAvailableTimezones] = useState<string[]>(TIMEZONES.map(([value]) => value));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    api.get("/admin/settings")
      .then(({ data }) => {
        const value = data.default_timezone || "Asia/Kolkata";
        setTimezone(value);
        setSavedTimezone(value);
        if (Array.isArray(data.available_timezones) && data.available_timezones.length) {
          setAvailableTimezones(data.available_timezones);
        }
      })
      .catch(() => router.push("/auth/login"))
      .finally(() => setLoading(false));
  }, [router]);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await api.patch("/admin/settings/timezone", { timezone });
      setTimezone(data.default_timezone);
      setSavedTimezone(data.default_timezone);
      setMessage({ type: "ok", text: "Default time zone updated for all events." });
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setMessage({ type: "err", text: detail || "Could not save the default time zone." });
    } finally {
      setSaving(false);
    }
  };

  const options = Array.from(new Set([timezone, ...availableTimezones])).sort();

  return (
    <div className="min-h-screen bg-gray-950 p-8">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-8">
          <a href="/admin/events" className="text-gray-500 hover:text-white text-sm">← Events</a>
          <h1 className="text-2xl font-bold">Admin Settings</h1>
        </div>

        <section className="card">
          <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-2">Default Time Zone</h2>
          <p className="text-sm text-gray-500 mb-5">
            This time zone is used for event creation, editing and schedule display on every device.
          </p>

          <label className="label" htmlFor="default-timezone">Select time zone</label>
          <select
            id="default-timezone"
            className="input mb-3"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            disabled={loading || saving}
          >
            {options.map((value) => {
              const known = TIMEZONES.find(([zone]) => zone === value);
              return <option key={value} value={value}>{known ? `${known[1]} — ${value}` : value}</option>;
            })}
          </select>

          <p className="text-xs text-gray-500 mb-5">
            Current selection: <span className="text-amber-400">{timezone}</span>
          </p>

          {message && (
            <div className={`rounded-lg p-3 mb-4 text-sm ${message.type === "ok" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
              {message.text}
            </div>
          )}

          <button className="btn-primary disabled:opacity-100" onClick={save} disabled={loading || saving || timezone === savedTimezone}>
            {saving ? "Saving..." : "Save Default Time Zone"}
          </button>
        </section>
      </div>
    </div>
  );
}
