-- ComputeGrid 2.0 — Supabase (PostgreSQL) schema.
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- This mirrors the browser store exactly (see lib.js seedState/seedListings/
-- seedProviders): connecting the real backend is a config change in
-- store.js (swap the adapter), not a rewrite. See docs/SUPABASE-ACTIVATION.md.
-- No data leaves the browser until this schema is applied AND the adapter
-- is switched — the app today runs 100% on localStorage.

-- ---------------------------------------------------------------------------
-- accounts: buyers and provider operators. One row per login.
-- role: 'buyer' | 'provider' | 'admin'. Provider accounts link to a provider
-- via providers.owner_account_id.
-- ---------------------------------------------------------------------------
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text not null,
  role text not null default 'buyer' check (role in ('buyer', 'provider', 'admin')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- providers: data centres. Verification is derived, never hand-set: a
-- provider counts as verified only when benchmark_score is not null,
-- health_status <> 'pending', at least 7 days of uptime history exist, and
-- at least 5 reviews exist (see lib.js isProviderVerified).
-- ---------------------------------------------------------------------------
create table if not exists providers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  owner_account_id uuid references accounts(id),
  benchmark_score integer check (benchmark_score between 0 and 100),
  benchmark_runs integer not null default 0,
  benchmark_note text,
  health_status text not null default 'pending'
    check (health_status in ('healthy', 'degraded', 'pending')),
  health_checked_at timestamptz,
  health_note text,
  rating numeric(2,1) not null default 0 check (rating between 0 and 5),
  review_count integer not null default 0,
  created_at timestamptz not null default now()
);

-- Daily uptime samples (one row per provider per day, last 30 days kept).
create table if not exists provider_uptime (
  provider_id uuid not null references providers(id) on delete cascade,
  day date not null,
  uptime_pct numeric(5,2) not null check (uptime_pct between 0 and 100),
  primary key (provider_id, day)
);

-- ---------------------------------------------------------------------------
-- listings: spare GPU capacity. available is the live right-now count;
-- maintenance is GPUs down for maintenance (total = available + reserved +
-- maintenance). price_cents is integer cents per GPU-hour (exact money).
-- ---------------------------------------------------------------------------
create table if not exists listings (
  id text primary key, -- kept as 'L1'..'L10' so demo ids stay stable
  provider_id uuid not null references providers(id),
  datacentre text not null,
  region text not null,
  gpu text not null,
  vram_gb integer not null,
  total integer not null check (total > 0),
  available integer not null check (available >= 0),
  maintenance integer not null default 0 check (maintenance >= 0),
  price_cents integer not null check (price_cents > 0),
  uptime_pct numeric(5,2) not null,
  interconnect text not null,
  storage_tb integer not null,
  network_gbps integer not null,
  rating numeric(2,1) not null default 0,
  window_start date not null,
  window_end date not null,
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  check (available + maintenance <= total)
);

-- ---------------------------------------------------------------------------
-- bookings: reservations. status: pending -> confirmed -> active ->
-- completed, or cancelled. payment_status: none | held | released |
-- refunded (escrow, see payments). start_date + hours define the blocked
-- calendar span (ceil(hours / 24) days).
-- ---------------------------------------------------------------------------
create table if not exists bookings (
  id text primary key, -- 'R0001' style ids, kept stable for the demo
  account_id uuid references accounts(id),
  listing_id text not null references listings(id),
  provider text not null,
  datacentre text not null,
  region text not null,
  gpu text not null,
  gpus integer not null check (gpus > 0),
  hours integer not null check (hours > 0 and hours <= 720),
  start_date date not null,
  price_cents integer not null,
  total_cents integer not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'active', 'completed', 'cancelled')),
  payment_status text not null default 'none'
    check (payment_status in ('none', 'held', 'released', 'refunded')),
  created_at timestamptz not null default now(),
  started_at timestamptz
);

-- ---------------------------------------------------------------------------
-- reviews: buyer reviews of providers (drives the rating + review_count).
-- ---------------------------------------------------------------------------
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  account_id uuid references accounts(id),
  author text not null,
  rating integer not null check (rating between 1 and 5),
  text text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- payments: the escrow ledger. kind: hold (placed at booking) | release
-- (captured to the provider on completion) | refund (returned to the buyer
-- on cancellation). stripe_payment_intent_id is null until Stripe is
-- activated (see docs/STRIPE-ACTIVATION.md).
-- ---------------------------------------------------------------------------
create table if not exists payments (
  id text primary key, -- 'E0001' style ids
  booking_id text not null references bookings(id),
  kind text not null check (kind in ('hold', 'release', 'refund')),
  amount_cents integer not null,
  status text not null check (status in ('held', 'released', 'refunded')),
  stripe_payment_intent_id text,
  note text,
  created_at timestamptz not null default now()
);

-- Indexes for the hot queries: browse by GPU/region/price, calendar overlap
-- by listing + start_date, a buyer's bookings, a provider's ledger.
create index if not exists idx_listings_gpu_price on listings (gpu, price_cents);
create index if not exists idx_listings_region on listings (region);
create index if not exists idx_bookings_listing_start on bookings (listing_id, start_date);
create index if not exists idx_bookings_account on bookings (account_id);
create index if not exists idx_payments_booking on payments (booking_id);
create index if not exists idx_reviews_provider on reviews (provider_id);

-- ---------------------------------------------------------------------------
-- Row Level Security. Public read for listings/providers/reviews (the
-- marketplace catalogue); bookings and payments readable only by their
-- owner or the listing's provider (enforced in app code + policies below
-- once auth is wired — tighten before any production launch).
-- ---------------------------------------------------------------------------
alter table accounts enable row level security;
alter table providers enable row level security;
alter table provider_uptime enable row level security;
alter table listings enable row level security;
alter table bookings enable row level security;
alter table reviews enable row level security;
alter table payments enable row level security;

create policy "catalogue is public" on listings for select using (true);
create policy "providers are public" on providers for select using (true);
create policy "uptime is public" on provider_uptime for select using (true);
create policy "reviews are public" on reviews for select using (true);
-- Bookings/payments: restrict to the owning account once Supabase Auth is
-- wired (auth.uid() = account_id). Until then these policies deny anon
-- access — the app still runs on localStorage and never calls them.
create policy "own bookings only" on bookings for select using (auth.uid()::text = account_id::text);
create policy "own payments only" on payments for select using (
  exists (select 1 from bookings b where b.id = payments.booking_id and b.account_id::text = auth.uid()::text)
);

-- ---------------------------------------------------------------------------
-- Seed (mirrors lib.js exactly — same ids, prices, availability).
-- Run after creating the tables. Safe to re-run: on conflict do nothing.
-- ---------------------------------------------------------------------------
insert into providers (name, benchmark_score, benchmark_runs, benchmark_note, health_status, health_checked_at, health_note, rating, review_count) values
  ('Equinix', 98, 12, 'MLPerf Inference v4.1 · ResNet-50 + Llama-2-70B', 'healthy', '2026-12-04 08:00:00+00', 'All 4 health checks passed (GPU, NVLink, storage, network)', 4.9, 48),
  ('Cologix', 96, 9, 'MLPerf Inference v4.1 · ResNet-50 + Llama-2-70B', 'healthy', '2026-12-04 08:00:00+00', 'All 4 health checks passed (GPU, NVLink, storage, network)', 4.8, 36),
  ('eStruxture', null, 0, null, 'pending', null, 'Health check scheduled — not run yet', 4.7, 22),
  ('Flexential', 94, 7, 'MLPerf Inference v4.1 · ResNet-50', 'degraded', '2026-12-04 08:00:00+00', '1 incident in the last 30 days (Nov 19, network flap, 42 min)', 4.8, 31),
  ('NorthStack Compute', 91, 5, 'MLPerf Inference v4.1 · ResNet-50', 'healthy', '2026-12-04 08:00:00+00', 'All 4 health checks passed (GPU, PCIe, storage, network)', 4.6, 17)
on conflict (name) do nothing;
