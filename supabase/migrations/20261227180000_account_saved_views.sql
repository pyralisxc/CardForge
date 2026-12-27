-- Saved views (a named search and filter) follow a signed-in account, so the
-- same list shows on every computer. One row per account; CardForge server
-- routes are the only way in, and every write is a compare-and-swap on revision.
create table if not exists public.cardforge_saved_views (
  owner_user_id text primary key check (char_length(owner_user_id) between 1 and 200),
  views jsonb not null default '[]'::jsonb check (jsonb_typeof(views) = 'array' and pg_column_size(views) <= 131072),
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cardforge_saved_views enable row level security;

comment on table public.cardforge_saved_views is
  'Account-owned saved views for the CardForge Desk and Library. Browser access is mediated by /api/account/saved-views; guests keep views in their browser.';

revoke all privileges on table public.cardforge_saved_views
  from public, anon, authenticated;

grant select, insert, update, delete on table public.cardforge_saved_views
  to service_role;

drop trigger if exists cardforge_saved_views_touch_updated_at on public.cardforge_saved_views;
create trigger cardforge_saved_views_touch_updated_at
  before update on public.cardforge_saved_views
  for each row
  execute function public.cardforge_touch_updated_at();
