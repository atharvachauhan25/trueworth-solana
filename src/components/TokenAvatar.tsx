"use client";

import { useState } from "react";
import { safeHttpsUrl } from "@/lib/format";

interface TokenAvatarProps {
  imageUrl: string | null | undefined;
  symbol: string | null | undefined;
  name?: string | null;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<NonNullable<TokenAvatarProps["size"]>, string> = {
  sm: "h-6 w-6 text-[10px]",
  md: "h-9 w-9 text-xs",
  lg: "h-12 w-12 text-sm",
};

export function TokenAvatar({
  imageUrl,
  symbol,
  name,
  size = "md",
}: TokenAvatarProps) {
  const [failed, setFailed] = useState(false);
  const validUrl = safeHttpsUrl(imageUrl);
  const fallbackText = (symbol || name || "?")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase();

  if (!validUrl || failed) {
    return (
      <span
        aria-hidden="true"
        className={`${SIZE_CLASSES[size]} inline-flex shrink-0 items-center justify-center rounded-full bg-slate-100 border border-slate-200 font-semibold text-slate-700`}
      >
        {fallbackText || "?"}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={validUrl}
      alt={symbol ? `${symbol} icon` : "Token icon"}
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover bg-slate-100 border border-slate-200`}
    />
  );
}
