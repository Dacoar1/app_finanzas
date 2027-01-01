import React, { useEffect, useState } from "react";

interface AssetIconProps {
  name: string;
  assetClass: string;
  isin?: string | null;
  quoteSymbol?: string | null;
  iconUrl?: string | null;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "h-9 w-9 text-[11px]",
  md: "h-10 w-10 text-[11px]",
  lg: "h-11 w-11 text-[12px]",
};

function monogram(name: string, assetClass: string): string {
  if (assetClass === "crypto") {
    const m = name.match(/\(([A-Z0-9]{2,5})\)/);
    if (m) return m[1];
  }
  const words = name.replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

type BuiltinKind = "btc" | "eth" | "sol" | "cro" | "gold" | "world" | "emerging" | "anthropic" | null;

function detectBuiltinKind(
  name: string,
  assetClass: string,
  isin?: string | null,
  quoteSymbol?: string | null,
  iconUrl?: string | null
): BuiltinKind {
  if (iconUrl?.startsWith("preset:")) {
    const key = iconUrl.slice(7).toLowerCase() as BuiltinKind;
    if (["btc", "eth", "sol", "cro", "gold", "world", "emerging", "anthropic"].includes(key || "")) {
      return key;
    }
  }

  const n = name.toLowerCase();
  const sym = (quoteSymbol || "").toUpperCase();
  const code = (isin || "").toUpperCase();

  // Crypto assets
  if (assetClass === "crypto" || sym === "BTC" || sym === "BTC-EUR" || n.includes("bitcoin")) {
    if (sym.startsWith("BTC") || n.includes("bitcoin")) return "btc";
    if (sym.startsWith("ETH") || n.includes("ethereum")) return "eth";
    if (sym.startsWith("SOL") || n.includes("solana")) return "sol";
    if (sym.startsWith("CRO") || n.includes("cronos")) return "cro";
  }

  // Physical Gold ETC / commodities
  if (
    code === "IE00B4ND3602" ||
    code === "DE000A0S9GB0" ||
    sym === "PPFB.DE" ||
    sym === "4GLD.DE" ||
    n.includes("gold") ||
    n.includes("oro")
  ) {
    return "gold";
  }

  // Anthropic (private/recent IPO fallback)
  if (code === "US03703U1079" || n.includes("anthropic")) {
    return "anthropic";
  }

  // Global / Developed World vs Emerging Markets index funds
  if (assetClass === "fund" || assetClass === "etf") {
    if (code === "IE000QAZP7L2" || code === "IE0031786696" || n.includes("emerg")) {
      return "emerging";
    }
    if (
      code === "IE000ZYRH0Q7" ||
      code === "IE00BYX5NX33" ||
      n.includes("developed world") ||
      n.includes("msci world")
    ) {
      return "world";
    }
  }

  return null;
}

const BuiltinSvg: React.FC<{ kind: Exclude<BuiltinKind, null> }> = ({ kind }) => {
  switch (kind) {
    case "btc":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#F7931A" />
          <path
            d="M44.7 28.4c.6-4.1-2.5-6.3-6.8-7.8l1.4-5.6-3.4-.8-1.4 5.4c-.9-.2-1.8-.4-2.7-.6l1.4-5.5-3.4-.8-1.4 5.6c-.7-.2-1.5-.3-2.2-.5l-4.7-1.2-.9 3.6s2.5.6 2.5.6c1.4.3 1.6 1.3 1.6 2l-1.6 6.4c.1 0 .2.1.3.1l-.3-.1-2.2 9c-.2.4-.6 1.1-1.6.8 0 0-2.5-.6-2.5-.6l-1.7 3.9 4.4 1.1c.8.2 1.6.4 2.4.6l-1.4 5.7 3.4.8 1.4-5.6c.9.3 1.8.5 2.7.7l-1.4 5.5 3.4.8 1.4-5.6c5.8 1.1 10.2.7 12-4.6 1.5-4.3-.1-6.7-3.1-8.3 2.2-.5 3.9-2 4.3-5zm-7.8 10.9c-1.1 4.3-8.2 2-10.6 1.4l1.9-7.6c2.3.6 9.8 1.7 8.7 6.2zm1.1-11c-1 3.9-7 1.9-8.9 1.4l1.7-6.9c1.9.5 8.2 1.4 7.2 5.5z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case "eth":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#627EEA" />
          <polygon points="32,12 31.7,13 31.7,39.2 32,39.5 44,32.4" fill="#FFFFFF" fillOpacity="0.92" />
          <polygon points="32,12 20,32.4 32,39.5 32,26.8" fill="#FFFFFF" />
          <polygon points="32,42 31.8,42.2 31.8,51.6 32,52.2 44,34.9" fill="#FFFFFF" fillOpacity="0.92" />
          <polygon points="32,52.2 32,42 20,34.9" fill="#FFFFFF" />
        </svg>
      );

    case "sol":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="solGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00FFA3" />
              <stop offset="100%" stopColor="#DC1FFF" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="32" fill="#121216" />
          <path d="M20 40.5a1.5 1.5 0 0 1 1.1-.5h24.5a.8.8 0 0 1 .5 1.3l-4.2 4.2a1.5 1.5 0 0 1-1.1.5H16.3a.8.8 0 0 1-.5-1.3l4.2-4.2z" fill="url(#solGrad)" />
          <path d="M20 18.5a1.5 1.5 0 0 1 1.1-.5h24.5a.8.8 0 0 1 .5 1.3l-4.2 4.2a1.5 1.5 0 0 1-1.1.5H16.3a.8.8 0 0 1-.5-1.3l4.2-4.2z" fill="url(#solGrad)" />
          <path d="M41.9 29.5a1.5 1.5 0 0 0-1.1-.5H16.3a.8.8 0 0 0-.5 1.3l4.2 4.2a1.5 1.5 0 0 0 1.1.5h24.5a.8.8 0 0 0 .5-1.3l-4.2-4.2z" fill="url(#solGrad)" />
        </svg>
      );

    case "cro":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#002D74" />
          <polygon points="32,14 48,23 48,41 32,50 16,41 16,23" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />
          <polygon points="32,22 40,26.8 40,37.2 32,42 24,37.2 24,26.8" fill="#FFFFFF" />
        </svg>
      );

    case "gold":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="goldBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F5D36C" />
              <stop offset="55%" stopColor="#D4A024" />
              <stop offset="100%" stopColor="#9A6B0C" />
            </linearGradient>
            <linearGradient id="goldBar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFF7D6" />
              <stop offset="100%" stopColor="#F2C94C" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="32" fill="url(#goldBg)" />
          {/* Two stacked beveled gold bullion bars */}
          <path d="M15 43 L20 33 H44 L49 43 Z" fill="url(#goldBar)" />
          <path d="M21 31 L25 22 H39 L43 31 Z" fill="#FFFDF2" fillOpacity="0.95" />
          <path d="M22 36 H42" stroke="#B7810E" strokeWidth="1.4" strokeOpacity="0.45" strokeLinecap="round" />
        </svg>
      );

    case "world":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="worldBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1E3A8A" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="32" fill="url(#worldBg)" />
          <g fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="32" cy="32" r="15.5" />
            <ellipse cx="32" cy="32" rx="7.2" ry="15.5" />
            <line x1="16.5" y1="32" x2="47.5" y2="32" />
            <path d="M19.5 24.5 Q32 28 44.5 24.5" />
            <path d="M19.5 39.5 Q32 36 44.5 39.5" />
          </g>
        </svg>
      );

    case "emerging":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="emBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="32" fill="url(#emBg)" />
          <g fill="#FFFFFF">
            <rect x="17" y="36" width="6.5" height="11" rx="2" fillOpacity="0.72" />
            <rect x="28.75" y="28" width="6.5" height="19" rx="2" fillOpacity="0.88" />
            <rect x="40.5" y="18" width="6.5" height="29" rx="2" />
          </g>
        </svg>
      );

    case "anthropic":
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#D97757" />
          <path d="M36.5 18h5.2l9.3 28h-5.2l-9.3-28zm-13.2 0h5.4l9.3 28h-5.3l-1.9-6.2h-9.7l-1.9 6.2h-5.2l9.3-28zm.3 17.2h6.8l-3.4-11-3.4 11z" fill="#FFFFFF" />
        </svg>
      );
  }
};

export const AssetIcon: React.FC<AssetIconProps> = ({
  name,
  assetClass,
  isin,
  quoteSymbol,
  iconUrl,
  size = "md",
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const customHttpUrl =
    iconUrl && (iconUrl.startsWith("http://") || iconUrl.startsWith("https://") || iconUrl.startsWith("/"))
      ? iconUrl
      : null;

  const builtinKind = customHttpUrl
    ? null
    : detectBuiltinKind(name, assetClass, isin, quoteSymbol, iconUrl);

  // Automatic real company/issuer SVG logo by ISIN via Parqet CDN (works for NVIDIA, Coca-Cola, Bayer, Apple, etc.)
  const autoRemoteUrl =
    !customHttpUrl && !builtinKind && isin && isin.trim().length >= 10
      ? `https://assets.parqet.com/logos/isin/${encodeURIComponent(isin.trim().toUpperCase())}`
      : null;

  const resolvedImgUrl = customHttpUrl || autoRemoteUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedImgUrl]);

  const sizeCls = SIZE_CLASSES[size];

  if (resolvedImgUrl && !imgFailed) {
    return (
      <div
        className={`${sizeCls} rounded-full overflow-hidden bg-[var(--bg-chip)] ring-1 ring-black/8 dark:ring-white/12 shrink-0 flex items-center justify-center`}
      >
        <img
          src={resolvedImgUrl}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (builtinKind) {
    return (
      <div
        className={`${sizeCls} rounded-full overflow-hidden ring-1 ring-black/8 dark:ring-white/12 shrink-0 flex items-center justify-center`}
      >
        <BuiltinSvg kind={builtinKind} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeCls} rounded-full bg-[var(--bg-chip)] flex items-center justify-center font-bold tracking-tight text-[var(--label-primary)] shrink-0`}
    >
      {monogram(name, assetClass)}
    </div>
  );
};
