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

type BuiltinKind =
  | "btc"
  | "eth"
  | "sol"
  | "cro"
  | "gold"
  | "world"
  | "emerging"
  | "nvidia"
  | "anthropic"
  | null;

function detectBuiltinKind(
  name: string,
  assetClass: string,
  isin?: string | null,
  quoteSymbol?: string | null,
  iconUrl?: string | null
): BuiltinKind {
  if (iconUrl?.startsWith("preset:")) {
    const key = iconUrl.slice(7).toLowerCase() as BuiltinKind;
    if (
      ["btc", "eth", "sol", "cro", "gold", "world", "emerging", "nvidia", "anthropic"].includes(
        key || ""
      )
    ) {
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

  // Official monochrome brand marks for key stocks
  if (code === "US67066G1040" || sym === "NVDA" || sym === "NVD.DE" || n.includes("nvidia")) {
    return "nvidia";
  }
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

/**
 * Minimalist stylized world map highlighting either Developed Markets (MSCI World)
 * or Emerging Markets in clean monochrome `currentColor`.
 */
const MinimalWorldMapSvg: React.FC<{ highlight: "developed" | "emerging" }> = ({ highlight }) => {
  const devOp = highlight === "developed" ? 0.95 : 0.2;
  const emOp = highlight === "emerging" ? 0.95 : 0.2;

  return (
    <svg viewBox="0 0 64 64" className="h-[78%] w-[78%]" fill="currentColor" aria-hidden="true">
      {/* === DEVELOPED MARKETS: North America, Western Europe, Japan, Australia === */}
      <g opacity={devOp}>
        {/* North America */}
        <path d="M8 21.5 L12.5 18.5 L19.5 18.5 L24 21 L22 25 L23.5 27.5 L19.5 30 L17 33 L15 31.5 L14 28.5 L10 26.5 Z" />
        {/* Greenland */}
        <path d="M23 14.5 L27.5 14 L28 17.5 L24.5 18 Z" />
        {/* Europe */}
        <path d="M29.5 20.5 L33.5 17.5 L38 19 L37.5 23.5 L35.5 26.5 L32 27.5 L29.5 25.5 Z" />
        {/* Japan */}
        <path d="M53.5 24.5 L55.5 26.5 L54 29.5 L52.5 28 Z" />
        {/* Australia */}
        <path d="M46.5 40.5 L52.5 39.5 L55 43.5 L52.5 47 L47.5 46.5 L45.5 43.5 Z" />
      </g>

      {/* === EMERGING MARKETS: Latin America, Africa, China/India/SE Asia === */}
      <g opacity={emOp}>
        {/* South America */}
        <path d="M19 34.5 L23.5 34.5 L27.5 38.5 L26 44 L22.5 49.5 L20.5 48.5 L20 42.5 L18 38 Z" />
        {/* Africa */}
        <path d="M29.5 29.5 L35.5 29 L39.5 32.5 L40 37.5 L37 43 L34.5 47.5 L32 45.5 L31.5 39.5 L28.5 35.5 Z" />
        {/* Emerging Asia (China, India, Middle East, SE Asia) */}
        <path d="M38.5 21 L47 19.5 L53 22 L51.5 27.5 L49.5 32.5 L46.5 34.5 L45 31.5 L42.5 35 L40 31.5 L38 27.5 Z" />
        {/* Indonesia / SE Islands */}
        <path d="M45.5 36.5 L50.5 37 L50 38.5 L45.5 38 Z" />
      </g>
    </svg>
  );
};

const BuiltinSvg: React.FC<{ kind: Exclude<BuiltinKind, null> }> = ({ kind }) => {
  switch (kind) {
    case "btc":
      return (
        <svg viewBox="0 0 64 64" className="h-[68%] w-[68%]" fill="currentColor" aria-hidden="true">
          <path d="M44.7 28.4c.6-4.1-2.5-6.3-6.8-7.8l1.4-5.6-3.4-.8-1.4 5.4c-.9-.2-1.8-.4-2.7-.6l1.4-5.5-3.4-.8-1.4 5.6c-.7-.2-1.5-.3-2.2-.5l-4.7-1.2-.9 3.6s2.5.6 2.5.6c1.4.3 1.6 1.3 1.6 2l-1.6 6.4c.1 0 .2.1.3.1l-.3-.1-2.2 9c-.2.4-.6 1.1-1.6.8 0 0-2.5-.6-2.5-.6l-1.7 3.9 4.4 1.1c.8.2 1.6.4 2.4.6l-1.4 5.7 3.4.8 1.4-5.6c.9.3 1.8.5 2.7.7l-1.4 5.5 3.4.8 1.4-5.6c5.8 1.1 10.2.7 12-4.6 1.5-4.3-.1-6.7-3.1-8.3 2.2-.5 3.9-2 4.3-5zm-7.8 10.9c-1.1 4.3-8.2 2-10.6 1.4l1.9-7.6c2.3.6 9.8 1.7 8.7 6.2zm1.1-11c-1 3.9-7 1.9-8.9 1.4l1.7-6.9c1.9.5 8.2 1.4 7.2 5.5z" />
        </svg>
      );

    case "eth":
      return (
        <svg viewBox="0 0 64 64" className="h-[64%] w-[64%]" fill="currentColor" aria-hidden="true">
          <polygon points="32,10 31.7,11 31.7,39.2 32,39.5 45,31.8" fillOpacity="0.65" />
          <polygon points="32,10 19,31.8 32,39.5 32,26" />
          <polygon points="32,42.5 31.8,42.7 31.8,53.2 32,54 45,35" fillOpacity="0.65" />
          <polygon points="32,54 32,42.5 19,35" />
        </svg>
      );

    case "sol":
      return (
        <svg viewBox="0 0 64 64" className="h-[58%] w-[58%]" fill="currentColor" aria-hidden="true">
          <path d="M18 41.5a1.5 1.5 0 0 1 1.1-.5h28a.8.8 0 0 1 .5 1.3l-4.5 4.5a1.5 1.5 0 0 1-1.1.5h-28a.8.8 0 0 1-.5-1.3l4.5-4.5z" />
          <path d="M18 17.5a1.5 1.5 0 0 1 1.1-.5h28a.8.8 0 0 1 .5 1.3l-4.5 4.5a1.5 1.5 0 0 1-1.1.5h-28a.8.8 0 0 1-.5-1.3l4.5-4.5z" />
          <path d="M44.9 29.5a1.5 1.5 0 0 0-1.1-.5h-28a.8.8 0 0 0-.5 1.3l4.5 4.5a1.5 1.5 0 0 0 1.1.5h28a.8.8 0 0 0 .5-1.3l-4.5-4.5z" fillOpacity="0.7" />
        </svg>
      );

    case "cro":
      return (
        <svg viewBox="0 0 64 64" className="h-[60%] w-[60%]" aria-hidden="true">
          <polygon points="32,12 49,22 49,42 32,52 15,42 15,22" fill="none" stroke="currentColor" strokeWidth="4" />
          <polygon points="32,22 40.5,27 40.5,37 32,42 23.5,37 23.5,27" fill="currentColor" />
        </svg>
      );

    case "gold":
      return (
        <svg
          viewBox="0 0 64 64"
          className="h-[64%] w-[64%]"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinejoin="round"
          strokeLinecap="round"
          aria-hidden="true"
        >
          {/* Minimalist architectural stacked gold bars */}
          <path d="M12 44 L17.5 33 H46.5 L52 44 Z" fill="currentColor" fillOpacity="0.16" />
          <path d="M19.5 33 L24 22 H40 L44.5 33" />
          <line x1="25" y1="38.5" x2="39" y2="38.5" strokeWidth="2.4" strokeOpacity="0.65" />
        </svg>
      );

    case "nvidia":
      return (
        <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="currentColor" aria-hidden="true">
          <path d="M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z" />
        </svg>
      );

    case "anthropic":
      return (
        <svg viewBox="0 0 64 64" className="h-[58%] w-[58%]" fill="currentColor" aria-hidden="true">
          <path d="M36.5 16h5.6l10 32h-5.6l-10-32zm-14.2 0h5.8l10 32h-5.7l-2.1-7H19.9l-2.1 7h-5.6l10.1-32zm.3 19.4h7.4l-3.7-12.4-3.7 12.4z" />
        </svg>
      );

    case "world":
      return <MinimalWorldMapSvg highlight="developed" />;

    case "emerging":
      return <MinimalWorldMapSvg highlight="emerging" />;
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

  // Automatic real company SVG logo by ISIN via Parqet CDN (rendered in subtle monochrome for cohesion)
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
        className={`${sizeCls} rounded-full overflow-hidden bg-[var(--bg-chip)] ring-1 ring-[var(--sep)] shrink-0 flex items-center justify-center`}
      >
        <img
          src={resolvedImgUrl}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`h-full w-full object-cover ${customHttpUrl ? "" : "grayscale contrast-125"}`}
        />
      </div>
    );
  }

  if (builtinKind) {
    return (
      <div
        className={`${sizeCls} rounded-full overflow-hidden bg-[var(--bg-chip)] text-[var(--label-primary)] ring-1 ring-[var(--sep)] shrink-0 flex items-center justify-center`}
      >
        <BuiltinSvg kind={builtinKind} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeCls} rounded-full bg-[var(--bg-chip)] ring-1 ring-[var(--sep)] flex items-center justify-center font-bold tracking-tight text-[var(--label-primary)] shrink-0`}
    >
      {monogram(name, assetClass)}
    </div>
  );
};
