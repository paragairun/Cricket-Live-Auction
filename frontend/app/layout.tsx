import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Auction",
  description: "Live auction platform for team building events",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
