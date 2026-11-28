// ─────────────────────────────────────────────────────────────
//  tcgdex.js — talks to the free TCGdex Pokémon card API.
//  Docs: https://tcgdex.dev   (no API key needed)
// ─────────────────────────────────────────────────────────────

const BASE = 'https://api.tcgdex.net/v2/en';
export const PAGE_SIZE = 36;

// Card images come back as a "base" URL; we add a size + format.
// quality: 'high' (600x825) or 'low' (245x337)
export function cardImage(base, quality = 'high') {
  return base ? `${base}/${quality}.webp` : null;
}

// Search by card name or by artist ("illustrator").
// Matching is case-insensitive and "contains", so "maus" finds Maushold.
export async function searchCards(query, mode = 'name', page = 1) {
  const field = mode === 'artist' ? 'illustrator' : 'name';
  const base =
    `${BASE}/cards?${field}=${encodeURIComponent(query)}` +
    `&pagination:page=${page}&pagination:itemsPerPage=${PAGE_SIZE}`;

  // Try newest cards first; if the API ever rejects the sort, fall back.
  let list = await getJson(`${base}&sort:field=releaseDate&sort:order=DESC`).catch(() => null);
  if (!Array.isArray(list)) list = await getJson(base);
  return Array.isArray(list) ? list : [];
}

// Full card details (set, artist, rarity, prices). Cached per page visit.
const cardCache = new Map();
export function getCard(id) {
  if (!cardCache.has(id)) {
    const p = getJson(`${BASE}/cards/${encodeURIComponent(id)}`);
    p.catch(() => cardCache.delete(id)); // don't cache failures
    cardCache.set(id, p);
  }
  return cardCache.get(id);
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Card API error ${res.status}`);
  return res.json();
}

// ── Prices ──────────────────────────────────────────────────
// TCGplayer prices (USD) are grouped by printing ("variant"), e.g.
// pricing.tcgplayer.normal.marketPrice, pricing.tcgplayer["reverse-holofoil"]...

const VARIANT_LABELS = {
  normal: 'Normal',
  holofoil: 'Holofoil',
  holo: 'Holo',
  reverse: 'Reverse Holo',
  'reverse-holofoil': 'Reverse Holo',
  '1st-edition': '1st Edition',
  '1st-edition-holofoil': '1st Ed. Holo',
  unlimited: 'Unlimited',
  'unlimited-holofoil': 'Unlimited Holo',
};

export function variantLabel(key) {
  if (!key) return '';
  return (
    VARIANT_LABELS[key] ||
    key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

// Returns [{ key, label, price }] for every printing that has a price.
export function priceVariants(card) {
  const tp = card?.pricing?.tcgplayer;
  if (!tp || typeof tp !== 'object') return [];
  const out = [];
  for (const [key, v] of Object.entries(tp)) {
    if (!v || typeof v !== 'object') continue; // skips "updated" and "unit"
    const price = [v.marketPrice, v.midPrice, v.lowPrice].find(
      (n) => typeof n === 'number' && isFinite(n)
    );
    if (price !== undefined) out.push({ key, label: variantLabel(key), price });
  }
  return out;
}

// Price for a chosen printing, or the first one available.
export function priceFor(card, variantKey) {
  const vs = priceVariants(card);
  const match = vs.find((v) => v.key === variantKey) || vs[0];
  return match ? match.price : null;
}
