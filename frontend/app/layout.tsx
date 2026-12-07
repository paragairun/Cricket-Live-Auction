import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Auction | Live Team-Building Auctions",
    template: "%s | Auction",
  },
  description:
    "Run professional live player auctions with real-time bidding, team management, event setup and a synchronized spectator experience.",
  applicationName: "Auction",
  themeColor: "#080b12",
  // Explicit transparent icon overrides browsers' cached legacy favicon.
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3C/svg%3E",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
