import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./game.css";
import "./orchestrator/agency.css";

export const metadata: Metadata = {
  title: "Agent Panic | Lead the robots",
  description: "You are the human orchestrator. Fix broken prompts, lead panicking robots and ship a storefront in this isometric browser game.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
