import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const grotesk = localFont({
  src: [
    { path: "../fonts/SpaceGrotesk-Regular.ttf", weight: "400" },
    { path: "../fonts/SpaceGrotesk-Medium.ttf", weight: "500" },
    { path: "../fonts/SpaceGrotesk-Bold.ttf", weight: "700" },
  ],
  variable: "--font-grotesk",
  display: "swap",
});

const mono = localFont({
  src: [{ path: "../fonts/JetBrainsMono-Medium.ttf", weight: "500" }],
  variable: "--font-jbm",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Arabyte Bot", template: "%s · Arabyte Bot" },
  description: "Dashboard for the Arabyte Discord bot.",
  robots: { index: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${grotesk.variable} ${mono.variable}`}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
