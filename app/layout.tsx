import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FIXMYSTAY | Find your stay, your way",
  description: "Discover verified hotels and flexible stays in Nagpur with FIXMYSTAY.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}