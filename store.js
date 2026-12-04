// ComputeGrid — data layer (v2.0).
//
// The store is the seam where a real backend plugs in. The app never touches
// localStorage directly: it talks to a store created by createStore(adapter).
// Today the only adapter is localStorage (free, browser-only). To connect
// Supabase, implement the same adapter interface against the tables in
// supabase/schema.sql and flip ADAPTER below — see docs/DATA-LAYER.md and
// docs/SUPABASE-ACTIVATION.md. No code in app.js or lib.js changes.
//
// Adapter interface (all methods synchronous for the local adapter; a
// Supabase adapter returns Promises — the store methods are async-ready):
//   load() -> raw state object | null
//   save(state) -> void
//   clear() -> void
import { seedState, migrateState, STORAGE_KEY } from './lib.js';

export const DATA_LAYER_VERSION = 2;
export const ADAPTER_NAME = 'localStorage'; // 'supabase' once activated

// In-memory adapter — used by the regression suite and as the shape a
// Supabase adapter must match (load/save/clear over a backing store).
export function createMemoryAdapter() {
  let data = null;
  return {
    load() { return data ? JSON.parse(JSON.stringify(data)) : null; },
    save(state) { data = JSON.parse(JSON.stringify(state)); },
    clear() { data = null; },
  };
}

// Browser adapter — localStorage, key acm_state_v1. v1 states are migrated
// in place by the store (see lib.js migrateState), never wiped.
export function createLocalStorageAdapter(key = STORAGE_KEY) {
  return {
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

// Supabase adapter — NOT configured. Create it only after activation:
//   import { createSupabaseAdapter } from './adapters/supabase.js';
//   const store = createStore(createSupabaseAdapter(SUPABASE_URL, SUPABASE_ANON_KEY));
// Until then, SUPABASE_ADAPTER stays null and any attempt to use it throws
// a plain-words error instead of silently falling back to demo data.
export const SUPABASE_ADAPTER = null;

export function createStore(adapter) {
  let state = null;
  return {
    // Load from the adapter, migrating v1 -> v2 in place. First run seeds.
    load() {
      const raw = adapter.load();
      state = migrateState(raw);
      if (!raw) adapter.save(state);
      return state;
    },
    get state() { return state; },
    save() { adapter.save(state); },
    // Restore the exact seed data (providers, escrow ledger, listings).
    reset() {
      state = seedState();
      adapter.save(state);
      return state;
    },
  };
}

// Default store for the app: browser localStorage.
export function createBrowserStore() {
  return createStore(createLocalStorageAdapter());
}
