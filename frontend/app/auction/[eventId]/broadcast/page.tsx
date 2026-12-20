"use client";

import { useEffect, useState } from "react";
import AuctionDashboard from "@/components/AuctionDashboard";

/**
 * Dedicated server-capture surface. The short-lived token is delivered in the
 * URL fragment so it is never sent to the web server or reverse-proxy logs.
 */
export default function BroadcastOutputPage() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const captureToken = fragment.get("capture_token");
    if (captureToken) {
      localStorage.setItem("token", captureToken);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setReady(true);
  }, []);

  if (!ready) return <main className="min-h-screen bg-slate-950" aria-label="Preparing broadcast" />;
  return <AuctionDashboard readOnly />;
}
