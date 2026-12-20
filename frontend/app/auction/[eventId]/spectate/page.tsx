"use client";

import { useParams } from "next/navigation";
import AuctionDashboard from "@/components/AuctionDashboard";
import YouTubeLivePlayer from "@/components/YouTubeLivePlayer";

export default function SpectatePage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <><AuctionDashboard readOnly /><YouTubeLivePlayer eventId={Number(eventId)} /></>;
}
