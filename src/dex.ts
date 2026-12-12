export type Pair = {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { symbol: string };
  priceUsd?: string;
  priceChange?: { h1?: number; h24?: number };
  volume?: { h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
};

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; pair: Pair | null }>();

// Accepts a ticker ("GORA") or an ASA ID ("31566704")
export async function findAsa(query: string): Promise<Pair | null> {
  const q = query.trim();
  const k = q.toLowerCase();

  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.pair;

  const res = await fetch(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`
  );
  if (!res.ok) throw new Error(`dexscreener ${res.status}`);

  const data = (await res.json()) as { pairs?: Pair[] };
  const pairs = (data.pairs ?? []).filter((p) => p.chainId === "algorand");

  // Most liquid pair is the most trustworthy price
  pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));

  const pair = pairs[0] ?? null;
  cache.set(k, { at: Date.now(), pair });
  return pair;
}

export function fmtUsd(n?: number): string {
  if (n === undefined || n === null) return "n/a";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export function fmtPrice(s?: string): string {
  const n = Number(s);
  if (!n) return "n/a";
  if (n >= 1) return `$${n.toFixed(4)}`;
  return `$${n.toPrecision(4)}`;
}

export function fmtPct(n?: number): string {
  if (n === undefined || n === null) return "n/a";
  return `${n >= 0 ? "🟢 +" : "🔴 "}${n.toFixed(2)}%`;
}

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
