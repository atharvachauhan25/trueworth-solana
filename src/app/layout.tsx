import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { SolanaProvider } from "@/components/SolanaProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TrueWorth — Plain-English Solana Token & Cash-Out Checker",
  description:
    "See the difference between a Solana token's paper value and its real cash-out value, with beginner-friendly safety checks.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`}>
      <body className="antialiased bg-[#f8fafc] text-slate-900 min-h-screen">
        <SolanaProvider>{children}</SolanaProvider>
      </body>
    </html>
  );
}
