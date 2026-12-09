-- Owner-managed link between a CardForge plan slot and a Stripe price.
-- One active link per plan and Stripe mode; replaced links stay as history so
-- subscriptions on an older price keep resolving to their plan.

create table if not exists public.cardforge_plan_price_links (
  id uuid primary key default gen_random_uuid(),
  plan_key text not null check (plan_key in ('creator', 'designer')),
  stripe_mode text not null check (stripe_mode in ('test', 'live')),
  stripe_price_id text not null check (stripe_price_id ~ '^price_[A-Za-z0-9]+$'),
  lookup_key text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  linked_by text,
  linked_at timestamptz not null default now(),
  retired_at timestamptz,
  check ((is_active and retired_at is null) or (not is_active and retired_at is not null))
);

create unique index if not exists cardforge_plan_price_links_one_active
  on public.cardforge_plan_price_links (plan_key, stripe_mode) where is_active;
-- A price can only ever belong to one plan within a Stripe mode.
create unique index if not exists cardforge_plan_price_links_price_unique
  on public.cardforge_plan_price_links (stripe_mode, stripe_price_id, plan_key);

alter table public.cardforge_plan_price_links enable row level security;
revoke all on table public.cardforge_plan_price_links from public, anon, authenticated;
grant all on table public.cardforge_plan_price_links to service_role;

comment on table public.cardforge_plan_price_links is
  'Owner-chosen Stripe price for each paid plan, per Stripe mode. Env price IDs remain the fallback.';
