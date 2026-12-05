// ComputeGrid — data layer (v2.0).
//
// The store is the seam where a real backend plugs in. The app never touches
// localStorage directly: it talks to a store created by createStore(adapter).
// Two adapters exist:
//   - localStorage (default, free, browser-only) — used when no backend is
//     configured, and as the fallback when the backend is unreachable.
//   - Supabase (adapters/supabase.js) — used when /api/config returns a
//     Supabase URL + anon key. See docs/DATA-LAYER.md and
//     docs/SUPABASE-ACTIVATION.md.
// The store is async-ready: a Supabase adapter returns Promises from
// load()/save(), a local adapter returns plain values. load() returns the
// state directly for sync adapters (the regression suite relies on this)
// and a Promise for async ones; app.js awaits it either way.
import { seedState, migrateState, STORAGE_KEY } from './lib.js';

export const DATA_LAYER_VERSION = 2;

// Pure helper (tested): which adapter does this runtime config select?
// Anything less than a full Supabase URL + anon key means localStorage —
// no backend, no network calls, zero behaviour change.
export function resolveAdapterConfig(config) {
  const sb = config && typeof config === 'object' ? config.supabase : null;
  if (sb && typeof sb.url === 'string' && sb.url && typeof sb.anonKey === 'string' && sb.anonKey) {
    return 'supabase';
  }
  return 'localStorage';
}

// Fetch the public runtime config from the server (/api/config). Any
// failure — no serverless functions on this host, network down, bad JSON —
// means "no backend": the app runs on localStorage and never errors.
export async function fetchRuntimeConfig(fetchImpl = fetch) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl('/api/config', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const cfg = await res.json();
    return cfg && typeof cfg === 'object' ? cfg : null;
  } catch {
    return null;
  }
}

// In-memory adapter — used by the regression suite and as the shape a
// Supabase adapter must match (load/save/clear over a backing store).
export function createMemoryAdapter() {
  let data = null;
  return {
    name: 'memory',
    load() { return data ? JSON.parse(JSON.stringify(data)) : null; },
    save(state) { data = JSON.parse(JSON.stringify(state)); },
    clear() { data = null; },
  };
}

// Browser adapter — localStorage, key acm_state_v1. v1 states are migrated
// in place by the store (see lib.js migrateState), never wiped.
export function createLocalStorageAdapter(key = STORAGE_KEY) {
  return {
    name: 'localStorage',
    load() {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null; // corrupted state -> reseed via migrateState
      }
    },
    save(state) {
      try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* full/blocked -> keep in-memory copy */ }
    },
    clear() {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    },
  };
}

// Supabase adapter — created only when /api/config returns a URL + anon
// key (see createAppStore below). Any attempt to use it without config
// throws a plain-words error instead of silently falling back to demo data.
export const SUPABASE_ADAPTER = null;

export function createStore(adapter) {
  let state = null;
  let current = adapter;
  const store = {
    get adapterName() { return current.name || 'unknown'; },
    // True when the store fell back to localStorage because the configured
    // backend could not be reached. The app toasts once in that case.
    fallback: false,
    // Load from the adapter, migrating v1 -> v2 in place. First run seeds.
    // Sync adapters return the state; async adapters return a Promise.
    load() {
      const finish = (raw) => {
        state = migrateState(raw);
        if (!raw) {
          const r = current.save(state);
          if (r && typeof r.then === 'function') r.catch(() => {});
        }
        return state;
      };
      let raw;
      try {
        raw = current.load();
      } catch (e) {
        return store._fallback(e);
      }
      if (raw && typeof raw.then === 'function') {
        return raw.then(finish, (e) => store._fallback(e));
      }
      return finish(raw);
    },
    // Backend unreachable (or misconfigured): swap to localStorage for
    // this session so the app keeps working on-device, and say so.
    // Returns the state loaded from localStorage (or the seed).
    _fallback(err) {
      console.warn('ComputeGrid: backend unreachable, running on this device only.', err && err.message ? err.message : err);
      current = createLocalStorageAdapter();
      store.fallback = true;
      let raw = null;
      try { raw = current.load(); } catch { raw = null; }
      state = migrateState(raw);
      if (!raw) current.save(state);
      return state;
    },
    get state() { return state; },
    // Fire-and-forget for async adapters: the in-memory state is
    // authoritative, a failed save is logged, never thrown into the UI.
    save() {
      const r = current.save(state);
      if (r && typeof r.then === 'function') {
        r.catch((e) => console.warn('ComputeGrid: backend save failed, keeping in-memory state.', e && e.message ? e.message : e));
      }
    },
    // Restore the exact seed data (providers, escrow ledger, listings).
    // Async adapters return a Promise; sync adapters return the state.
    reset() {
      state = seedState();
      const r = current.save(state);
      if (r && typeof r.then === 'function') return r.then(() => state);
      return state;
    },
  };
  return store;
}

// Default store for the app: browser localStorage.
export function createBrowserStore() {
  return createStore(createLocalStorageAdapter());
}

// App boot: fetch /api/config and pick the adapter. With no config (or
// no Supabase keys in it) this is exactly createBrowserStore(). The
// returned store carries `.config` so the app can read the server flags.
export async function createAppStore(fetchImpl) {
  const config = await fetchRuntimeConfig(fetchImpl);
  let adapter;
  if (resolveAdapterConfig(config) === 'supabase') {
    const { createSupabaseAdapter } = await import('./adapters/supabase.js');
    adapter = createSupabaseAdapter(config.supabase.url, config.supabase.anonKey);
  } else {
    adapter = createLocalStorageAdapter();
  }
  const store = createStore(adapter);
  store.config = config;
  return store;
}
