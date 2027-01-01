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

  // Clean floating official brand marks (no colored ball background)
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
 * Floating minimalist world map (no surrounding circle) highlighting either
 * Developed Markets (MSCI World) or Emerging Markets.
 */
const MinimalWorldMapSvg: React.FC<{ highlight: "developed" | "emerging" }> = ({ highlight }) => {
  const devOp = highlight === "developed" ? 0.95 : 0.2;
  const emOp = highlight === "emerging" ? 0.95 : 0.2;

  return (
    <svg viewBox="4 10 56 44" className="h-[92%] w-[92%]" fill="currentColor" aria-hidden="true">
      {/* === DEVELOPED MARKETS: North America, Europe, Japan, Australia === */}
      <g opacity={devOp}>
        <path d="M6.5 21.5 L11.5 18 L19.5 18 L24 21 L22 25.2 L23.5 27.8 L19.2 30.2 L16.8 33.2 L14.8 31.6 L13.6 28.5 L9.2 26.5 Z" />
        <path d="M23 13.5 L27.8 13 L28.2 16.8 L24.5 17.5 Z" />
        <path d="M29.2 20.2 L33.5 17 L38.2 18.8 L37.8 23.4 L35.6 26.5 L32 27.5 L29.2 25.4 Z" />
        <path d="M54 24.2 L56.2 26.5 L54.6 29.8 L53 28.2 Z" />
        <path d="M46.5 40.5 L53 39.4 L55.8 43.8 L53 47.4 L47.6 46.8 L45.5 43.6 Z" />
      </g>

      {/* === EMERGING MARKETS: Latin America, Africa, China/India/SE Asia === */}
      <g opacity={emOp}>
        <path d="M18.8 34.5 L23.6 34.5 L27.8 38.8 L26.2 44.6 L22.5 50.5 L20.4 49.4 L19.8 43 L17.6 38.2 Z" />
        <path d="M29.4 29.4 L35.8 28.8 L40 32.5 L40.4 37.8 L37.2 43.6 L34.6 48.2 L32 46 L31.4 39.8 L28.2 35.6 Z" />
        <path d="M38.6 20.6 L47.4 19 L53.6 21.8 L52 27.6 L49.8 32.8 L46.6 34.8 L45 31.6 L42.5 35.4 L39.8 31.6 L38 27.6 Z" />
        <path d="M45.5 36.6 L50.8 37.2 L50.4 38.8 L45.5 38.2 Z" />
      </g>
    </svg>
  );
};

/**
 * Single beveled 3D gold ingot bar viewed from slightly above.
 */
const BullionBar: React.FC<{ cx: number; topY: number }> = ({ cx, topY }) => {
  const botY = topY + 16;
  const tl = `${cx - 9.5},${topY}`;
  const tr = `${cx + 9.5},${topY}`;
  const br = `${cx + 13.5},${botY}`;
  const bl = `${cx - 13.5},${botY}`;

  const itl = `${cx - 7},${topY + 2.6}`;
  const itr = `${cx + 7},${topY + 2.6}`;
  const ibr = `${cx + 9.5},${topY + 10.6}`;
  const ibl = `${cx - 9.5},${topY + 10.6}`;

  return (
    <g>
      {/* Top highlight bevel */}
      <polygon points={`${tl} ${tr} ${itr} ${itl}`} fill="#FFF3B8" />
      {/* Flat metallic top face */}
      <polygon points={`${itl} ${itr} ${ibr} ${ibl}`} fill="url(#auFace)" />
      {/* Left sloped bevel */}
      <polygon points={`${tl} ${itl} ${ibl} ${bl}`} fill="url(#auLeft)" />
      {/* Right shaded bevel */}
      <polygon points={`${tr} ${br} ${ibr} ${itr}`} fill="url(#auRight)" />
      {/* Front sloped bevel */}
      <polygon points={`${ibl} ${ibr} ${br} ${bl}`} fill="url(#auFront)" />
      {/* Specular shine across the top ridge */}
      <line
        x1={cx - 5.5}
        y1={topY + 4.4}
        x2={cx + 5.5}
        y2={topY + 4.4}
        stroke="#FFFDF0"
        strokeWidth="1.2"
        strokeOpacity="0.85"
        strokeLinecap="round"
      />
    </g>
  );
};

/**
 * Clean, immediately recognizable 3-bar stacked 3D metallic gold bullion icon (no circle/ball).
 */
const GoldBullionSvg: React.FC = () => (
  <svg viewBox="0 0 64 64" className="h-[92%] w-[92%]" aria-hidden="true">
    <defs>
      <linearGradient id="auFace" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFE584" />
        <stop offset="55%" stopColor="#F2BE38" />
        <stop offset="100%" stopColor="#D49514" />
      </linearGradient>
      <linearGradient id="auLeft" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F5C74C" />
        <stop offset="100%" stopColor="#C48610" />
      </linearGradient>
      <linearGradient id="auRight" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#B87A0B" />
        <stop offset="100%" stopColor="#7A4E04" />
      </linearGradient>
      <linearGradient id="auFront" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#D99A18" />
        <stop offset="100%" stopColor="#945F06" />
      </linearGradient>
    </defs>

    {/* Bottom row: two side-by-side bullion bars */}
    <BullionBar cx={17.5} topY={34} />
    <BullionBar cx={46.5} topY={34} />
    {/* Top bar centered in a classic bullion pyramid */}
    <BullionBar cx={32} topY={15.5} />
  </svg>
);

const BuiltinSvg: React.FC<{ kind: Exclude<BuiltinKind, null> }> = ({ kind }) => {
  switch (kind) {
    case "btc":
      return (
        <svg viewBox="0 0 64 64" className="h-[88%] w-[88%]" fill="#F7931A" aria-hidden="true">
          <path d="M44.7 28.4c.6-4.1-2.5-6.3-6.8-7.8l1.4-5.6-3.4-.8-1.4 5.4c-.9-.2-1.8-.4-2.7-.6l1.4-5.5-3.4-.8-1.4 5.6c-.7-.2-1.5-.3-2.2-.5l-4.7-1.2-.9 3.6s2.5.6 2.5.6c1.4.3 1.6 1.3 1.6 2l-1.6 6.4c.1 0 .2.1.3.1l-.3-.1-2.2 9c-.2.4-.6 1.1-1.6.8 0 0-2.5-.6-2.5-.6l-1.7 3.9 4.4 1.1c.8.2 1.6.4 2.4.6l-1.4 5.7 3.4.8 1.4-5.6c.9.3 1.8.5 2.7.7l-1.4 5.5 3.4.8 1.4-5.6c5.8 1.1 10.2.7 12-4.6 1.5-4.3-.1-6.7-3.1-8.3 2.2-.5 3.9-2 4.3-5zm-7.8 10.9c-1.1 4.3-8.2 2-10.6 1.4l1.9-7.6c2.3.6 9.8 1.7 8.7 6.2zm1.1-11c-1 3.9-7 1.9-8.9 1.4l1.7-6.9c1.9.5 8.2 1.4 7.2 5.5z" />
        </svg>
      );

    case "eth":
      return (
        <svg viewBox="0 0 64 64" className="h-[82%] w-[82%]" aria-hidden="true">
          <polygon points="32,8 31.7,9.2 31.7,39.4 32,39.8 46.5,31.2" fill="#627EEA" />
          <polygon points="32,8 17.5,31.2 32,39.8 32,25" fill="#8C9EFF" />
          <polygon points="32,43 31.8,43.3 31.8,55 32,56 46.5,34.8" fill="#627EEA" />
          <polygon points="32,56 32,43 17.5,34.8" fill="#8C9EFF" />
        </svg>
      );

    case "sol":
      return (
        <svg viewBox="0 0 64 64" className="h-[78%] w-[78%]" aria-hidden="true">
          <defs>
            <linearGradient id="solCleanGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00FFA3" />
              <stop offset="100%" stopColor="#DC1FFF" />
            </linearGradient>
          </defs>
          <path d="M16 42.5a1.5 1.5 0 0 1 1.1-.5h31a.8.8 0 0 1 .5 1.3l-4.8 4.8a1.5 1.5 0 0 1-1.1.5h-31a.8.8 0 0 1-.5-1.3l4.8-4.8z" fill="url(#solCleanGrad)" />
          <path d="M16 16.5a1.5 1.5 0 0 1 1.1-.5h31a.8.8 0 0 1 .5 1.3l-4.8 4.8a1.5 1.5 0 0 1-1.1.5h-31a.8.8 0 0 1-.5-1.3l4.8-4.8z" fill="url(#solCleanGrad)" />
          <path d="M46.9 29.5a1.5 1.5 0 0 0-1.1-.5h-31a.8.8 0 0 0-.5 1.3l4.8 4.8a1.5 1.5 0 0 0 1.1.5h31a.8.8 0 0 0 .5-1.3l-4.8-4.8z" fill="url(#solCleanGrad)" />
        </svg>
      );

    case "cro":
      return (
        <svg viewBox="0 0 64 64" className="h-[78%] w-[78%]" aria-hidden="true">
          <polygon points="32,10 51,21 51,43 32,54 13,43 13,21" fill="none" stroke="#1199FA" strokeWidth="4.2" />
          <polygon points="32,21 41.5,26.5 41.5,37.5 32,43 22.5,37.5 22.5,26.5" fill="#1199FA" />
        </svg>
      );

    case "gold":
      return <GoldBullionSvg />;

    case "nvidia":
      return (
        <svg viewBox="0 0 24 24" className="h-[82%] w-[82%]" fill="#76B900" aria-hidden="true">
          <path d="M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z" />
        </svg>
      );

    case "anthropic":
      return (
        <svg viewBox="0 0 64 64" className="h-[74%] w-[74%]" fill="#D97757" aria-hidden="true">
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

  // Automatic official full-color company logo by ISIN via Parqet CDN (for future stocks like AAPL, KO, BAYN...)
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
        className={`${sizeCls} rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center`}
      >
        <img
          src={resolvedImgUrl}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  if (builtinKind) {
    return (
      <div
        className={`${sizeCls} text-[var(--label-primary)] shrink-0 flex items-center justify-center`}
      >
        <BuiltinSvg kind={builtinKind} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeCls} rounded-[10px] bg-[var(--bg-chip)] flex items-center justify-center font-bold tracking-tight text-[var(--label-primary)] shrink-0`}
    >
      {monogram(name, assetClass)}
    </div>
  );
};
