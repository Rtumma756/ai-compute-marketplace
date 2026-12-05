// ComputeGrid — Supabase adapter (browser ESM, PostgREST over fetch).
//
// Implements the adapter interface in docs/DATA-LAYER.md (load / save /
// clear) against supabase/schema.sql. No SDK: plain fetch keeps the adapter
// a static file the deploy script can ship as-is.
//
// PILOT BOUNDARY (read this before changing anything here): the schema's
// Row Level Security lets the anon key SELECT the catalogue (listings,
// providers, provider_uptime, reviews) but denies it ALL access to
// bookings and payments — there is no anon INSERT policy and SELECT
// requires auth.uid(). So with the anon key only:
//   - the CATALOGUE (listings + providers + uptime + reviews) is shared
//     through Supabase: every device sees the same listings and the same
//     availability counts;
//   - BOOKINGS, the escrow LEDGER and the reservation sequence stay in a
//     localStorage mirror on the device (same key family as today) until
//     Supabase Auth lands (docs/SUPABASE-ACTIVATION.md Step 5). The store
//     interface is unchanged, so moving those tables server-side is a
//     one-line change once auth exists — never weaken the RLS policies
//     to get around this.
// Money is integer cents everywhere. Verification is derived
// (isProviderVerified), never written as a boolean.
import { seedListings, seedProviders } from '../lib.js';

export const SUPABASE_MIRROR_KEY = 'acm_state_v1_mirror';

// --- row mapping (state <-> Supabase rows) ---------------------------------
// Throws on non-integer money: a float cent value is corruption, not a
// rounding choice, and must fail loud instead of silently storing it.
function assertCents(n, what) {
  if (!Number.isInteger(n) || n < 0) throw new Error(`Supabase adapter: ${what} must be a non-negative integer (cents), got ${n}`);
}

export function listingToRow(l, providerIdByName) {
  assertCents(l.priceCents, `listing ${l.id} priceCents`);
  const providerId = providerIdByName[l.provider];
  if (!providerId) throw new Error(`Supabase adapter: no provider id for listing ${l.id} (${l.provider})`);
  return {
    id: l.id,
    provider_id: providerId,
    datacentre: l.datacentre,
    region: l.region,
    gpu: l.gpu,
    vram_gb: l.vramGb,
    total: l.total,
    available: l.available,
    maintenance: l.maintenance || 0,
    price_cents: l.priceCents,
    uptime_pct: l.uptimePct,
    interconnect: l.interconnect,
    storage_tb: l.storageTb,
    network_gbps: l.networkGbps,
    rating: l.rating,
    window_start: l.windowStart,
    window_end: l.windowEnd,
    paused: Boolean(l.paused),
  };
}

export function rowToListing(row, providerNameById) {
  return {
    id: row.id,
    provider: providerNameById[row.provider_id] || 'Unknown',
    datacentre: row.datacentre,
    region: row.region,
    gpu: row.gpu,
    vramGb: row.vram_gb,
    total: row.total,
    available: row.available,
    maintenance: row.maintenance || 0,
    priceCents: row.price_cents,
    uptimePct: Number(row.uptime_pct),
    interconnect: row.interconnect,
    storageTb: row.storage_tb,
    networkGbps: row.network_gbps,
    rating: Number(row.rating),
    windowStart: row.window_start,
    windowEnd: row.window_end,
    paused: Boolean(row.paused),
  };
}

export function providerToRow(p) {
  // No `verified` field is ever written — verification is derived from
  // benchmark + health + uptime + reviews (lib.js isProviderVerified).
  return {
    name: p.name,
    benchmark_score: p.benchmarkScore,
    benchmark_runs: p.benchmarkRuns,
    benchmark_note: p.benchmarkNote,
    health_status: p.healthStatus,
    health_checked_at: p.healthCheckedAt,
    health_note: p.healthNote,
    rating: p.rating,
    review_count: p.reviewCount,
  };
}

// uptimeHistory is 30 numbers, index 0 = 30 days ago, index 29 = today.
export function uptimeRowsFor(providerId, history, todayIso) {
  const today = new Date(`${todayIso}T00:00:00Z`);
  return history.map((v, i) => {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - (history.length - 1 - i));
    return { provider_id: providerId, day: d.toISOString().slice(0, 10), uptime_pct: v };
  });
}

export function uptimeHistoryFromRows(rows) {
  const sorted = [...rows].sort((a, b) => (a.day < b.day ? -1 : 1));
  const values = sorted.map((r) => Number(r.uptime_pct));
  // Fewer than 30 days stored (e.g. a fresh project): pad at the front
  // with the earliest known value so the history is always 30 long.
  while (values.length < 30) values.unshift(values[0] ?? 100);
  return values.slice(-30);
}

export function reviewsFor(providerId, reviews) {
  return (reviews || []).map((r) => ({
    provider_id: providerId,
    author: r.author,
    rating: r.rating,
    text: r.text,
    created_at: `${r.date}T00:00:00Z`,
  }));
}

export function rowToProvider(row, uptimeRows, reviewRows) {
  return {
    name: row.name,
    benchmarkScore: row.benchmark_score,
    benchmarkRuns: row.benchmark_runs,
    benchmarkNote: row.benchmark_note,
    healthStatus: row.health_status,
    healthCheckedAt: row.health_checked_at,
    healthNote: row.health_note,
    uptimeHistory: uptimeHistoryFromRows(uptimeRows),
    rating: Number(row.rating),
    reviewCount: row.review_count,
    reviews: (reviewRows || []).map((r) => ({
      author: r.author,
      rating: r.rating,
      date: String(r.created_at).slice(0, 10),
      text: r.text,
    })),
  };
}

// --- local mirror (bookings / ledger / seq stay on-device until Auth) -----
function localStorageMirror(key = SUPABASE_MIRROR_KEY) {
  let mem = null;
  const hasStorage = typeof localStorage !== 'undefined';
  return {
    load() {
      try {
        if (hasStorage) {
          const raw = localStorage.getItem(key);
          return raw ? JSON.parse(raw) : null;
        }
        return mem;
      } catch { return null; }
    },
    save(data) {
      try {
        if (hasStorage) localStorage.setItem(key, JSON.stringify(data));
        else mem = JSON.parse(JSON.stringify(data));
      } catch { /* full/blocked -> keep going; state stays in memory */ }
    },
    clear() {
      try {
        if (hasStorage) localStorage.removeItem(key);
        else mem = null;
      } catch { /* ignore */ }
    },
  };
}

export function createMemoryMirror() {
  let data = null;
  return {
    load() { return data ? JSON.parse(JSON.stringify(data)) : null; },
    save(d) { data = JSON.parse(JSON.stringify(d)); },
    clear() { data = null; },
  };
}

// --- the adapter ------------------------------------------------------------
export function createSupabaseAdapter(url, anonKey, opts = {}) {
  const base = String(url).replace(/\/$/, '');
  const fetchImpl = opts.fetchImpl || fetch;
  const mirror = opts.mirror || localStorageMirror();
  const todayIso = () => new Date().toISOString().slice(0, 10);

  const headers = (prefer) => ({
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    ...(prefer ? { Prefer: prefer } : {}),
  });

  async function rest(method, path, body, prefer) {
    const res = await fetchImpl(`${base}/rest/v1${path}`, {
      method,
      headers: headers(prefer),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase ${method} ${path} failed (${res.status}) ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return null;
    return res.json();
  }
  const get = (table, query = 'select=*') => rest('GET', `/${table}?${query}`);
  const insert = (table, rows) => rest('POST', `/${table}`, rows, 'return=representation');
  // Upsert returns the rows (representation) so the caller gets the
  // server-assigned ids without a second round-trip.
  const upsert = (table, rows, onConflict) =>
    rest('POST', `/${table}?on_conflict=${onConflict}`, rows, 'resolution=merge-duplicates,return=representation');

  // First sync: the database is empty, so the seed catalogue from lib.js
  // is written (same ids L1–L10, same prices) and used as the state.
  async function seedCatalogue() {
    const providers = seedProviders();
    const inserted = await insert('providers', providers.map(providerToRow));
    const idByName = {};
    for (const row of inserted) idByName[row.name] = row.id;
    const listings = seedListings();
    await insert('listings', listings.map((l) => listingToRow(l, idByName)));
    const today = todayIso();
    for (const p of providers) {
      const pid = idByName[p.name];
      await insert('provider_uptime', uptimeRowsFor(pid, p.uptimeHistory, today));
      if (p.reviews?.length) await insert('reviews', reviewsFor(pid, p.reviews));
    }
    return { listings, providers };
  }

  return {
    name: 'supabase',
    async load() {
      const [listingsRows, providersRows, uptimeRows, reviewRows] = await Promise.all([
        get('listings', 'select=*&order=id'),
        get('providers', 'select=*&order=name'),
        get('provider_uptime', 'select=*'),
        get('reviews', 'select=*&order=created_at'),
      ]);
      let listings;
      let providers;
      if (!providersRows.length) {
        // Empty database: first sync writes the seed catalogue.
        ({ listings, providers } = await seedCatalogue());
      } else {
        const nameById = {};
        for (const row of providersRows) nameById[row.id] = row.name;
        if (!listingsRows.length) {
          // Providers exist but no listings (e.g. a partial first sync):
          // seed the listings from lib.js against the existing providers.
          const idByName = {};
          for (const row of providersRows) idByName[row.name] = row.id;
          listings = seedListings();
          await insert('listings', listings.map((l) => listingToRow(l, idByName)));
        } else {
          listings = listingsRows.map((r) => rowToListing(r, nameById));
        }
        providers = providersRows.map((row) => rowToProvider(
          row,
          uptimeRows.filter((u) => u.provider_id === row.id),
          reviewRows.filter((r) => r.provider_id === row.id),
        ));
      }
      // Bookings / ledger / seq: local mirror until Supabase Auth exists.
      const m = mirror.load() || {};
      return {
        listings,
        reservations: Array.isArray(m.reservations) ? m.reservations : [],
        seq: Number.isInteger(m.seq) && m.seq > 0 ? m.seq : 1,
        providers,
        escrowLedger: Array.isArray(m.escrowLedger) ? m.escrowLedger : [],
        paymentsConnected: false, // server flag only — never from storage
        lastLiveTick: m.lastLiveTick || null,
      };
    },
    async save(state) {
      // Catalogue upserts (listings change with bookings/pauses/reprices;
      // providers rarely change). Uptime + reviews are seed-only: the app
      // never mutates them, so they are not rewritten on every save.
      // The upsert returns the provider rows, so listings can map
      // provider name -> uuid without a second round-trip; if a server
      // ever returns no rows, re-read as a fallback.
      const providerRows = await upsert('providers', state.providers.map(providerToRow), 'name');
      const idByName = {};
      for (const row of providerRows || []) idByName[row.name] = row.id;
      if (!providerRows || !providerRows.length) {
        const fresh = await get('providers', 'select=id,name');
        for (const row of fresh) idByName[row.name] = row.id;
      }
      await upsert('listings', state.listings.map((l) => listingToRow(l, idByName)), 'id');
      mirror.save({
        reservations: state.reservations,
        escrowLedger: state.escrowLedger,
        seq: state.seq,
        lastLiveTick: state.lastLiveTick,
      });
    },
    async clear() {
      // Listings first (they reference providers), then providers —
      // uptime + reviews cascade on provider delete (see schema.sql).
      const listingRows = await get('listings', 'select=id');
      for (const row of listingRows) {
        await rest('DELETE', `/listings?id=eq.${encodeURIComponent(row.id)}`);
      }
      const providerRows = await get('providers', 'select=id');
      for (const row of providerRows) {
        await rest('DELETE', `/providers?id=eq.${encodeURIComponent(row.id)}`);
      }
      mirror.clear();
    },
  };
}
