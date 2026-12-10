import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./game.css";

export const metadata: Metadata = {
  title: "Agent Panic | The Pickup Mix-up",
  description: "A robot made a mess of a bakery storefront. Walk the office, find the right evidence, and approve the repair.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
