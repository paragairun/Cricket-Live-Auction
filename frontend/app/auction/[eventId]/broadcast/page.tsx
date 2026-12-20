"use client";

import AuctionDashboard from "@/components/AuctionDashboard";

/**
 * Clean capture surface for OBS or other streaming encoders.
 *
 * This deliberately renders the same read-only dashboard as the spectator
 * page, including its synchronized presentation stage and presentation drawer.
 * It does not render the YouTube player, which would create a recursive
 * capture of the stream inside its own outgoing video.
 */
export default function BroadcastOutputPage() {
  return <AuctionDashboard readOnly />;
}
