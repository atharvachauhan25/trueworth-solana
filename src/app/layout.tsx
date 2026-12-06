import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TrueWorth — Real Solana Cash-Out Value & Safety Checks",
  description:
    "See the difference between a Solana token's paper value and its real cash-out value, with plain-English safety checks.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
