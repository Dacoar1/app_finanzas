export const PLATFORM_LABELS: Record<string, string> = {
  myinvestor: "MyInvestor",
  trade_republic: "Trade Republic",
  cryptocom: "Crypto.com",
  other: "Otras",
};

export const ASSET_CLASS_LABELS: Record<string, string> = {
  fund: "Fondo",
  etf: "ETF / ETC",
  stock: "Acción",
  crypto: "Cripto",
};

export const TX_TYPE_LABELS: Record<string, string> = {
  buy: "Compra",
  sell: "Venta",
  transfer_out: "Traspaso (Salida)",
  transfer_in: "Traspaso (Entrada)",
  reward: "Recompensa (0 €)",
  initial_position: "Posición inicial",
  dividend: "Dividendo",
  split: "Split",
};

export function toNum(val: string | number | null | undefined): number {
  if (val === null || val === undefined || val === "") return 0;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function formatEur(val: string | number | null | undefined, hidden = false): string {
  if (hidden) return "•••• €";
  if (val === null || val === undefined || val === "") return "—";
  const n = toNum(val);
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatPct(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "—";
  const n = toNum(val);
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}

export function formatQty(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "—";
  const n = toNum(val);
  const maxFrac = Math.abs(n) < 1 ? 8 : 4;
  return n.toLocaleString("es-ES", { minimumFractionDigits: 0, maximumFractionDigits: maxFrac });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}
