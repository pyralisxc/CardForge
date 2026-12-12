-- Enforced agent (MCP) limits: weighted hourly budgets and server-side render capacity.

-- Weighted variant of cardforge_consume_rate_limit. A request that would exceed
-- the limit is refused without being added, so one heavy call cannot burn the
-- rest of the window.
create or replace function public.cardforge_consume_rate_limit_units(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer,
  p_units integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_allowed boolean;
begin
  if length(p_key_hash) <> 64 or p_limit < 1 or p_window_seconds < 1 or p_units < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.cardforge_rate_limit_buckets (key_hash, window_started_at, request_count, updated_at)
  values (p_key_hash, now(), 0, now())
  on conflict (key_hash) do nothing;

  update public.cardforge_rate_limit_buckets
  set
    window_started_at = case
      when window_started_at <= now() - make_interval(secs => p_window_seconds) then now()
      else window_started_at
    end,
    request_count = case
      when window_started_at <= now() - make_interval(secs => p_window_seconds) then 0
      else request_count
    end,
    updated_at = now()
  where key_hash = p_key_hash;

  update public.cardforge_rate_limit_buckets
  set request_count = request_count + p_units, updated_at = now()
  where key_hash = p_key_hash and request_count + p_units <= p_limit
  returning true into v_allowed;

  return coalesce(v_allowed, false);
end;
$$;

revoke execute on function public.cardforge_consume_rate_limit_units(text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cardforge_consume_rate_limit_units(text, integer, integer, integer)
  to service_role;

-- Short leases for server-side Chromium renders. A lease expires on its own if
-- the function that held it dies before releasing it.
create table if not exists public.cardforge_render_leases (
  lease_id uuid primary key,
  owner_key_hash text not null check (length(owner_key_hash) = 64),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists cardforge_render_leases_owner_idx
  on public.cardforge_render_leases (owner_key_hash, expires_at);

alter table public.cardforge_render_leases enable row level security;
revoke all on table public.cardforge_render_leases from public, anon, authenticated;
grant all on table public.cardforge_render_leases to service_role;

-- Returns 'acquired', 'owner_busy' or 'global_busy'.
create or replace function public.cardforge_acquire_render_lease(
  p_lease_id uuid,
  p_owner_key_hash text,
  p_owner_limit integer,
  p_global_limit integer,
  p_ttl_seconds integer
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner_count integer;
  v_global_count integer;
begin
  if length(p_owner_key_hash) <> 64 or p_owner_limit < 1 or p_global_limit < 1
    or p_ttl_seconds < 1 or p_ttl_seconds > 600 then
    raise exception 'Invalid render lease parameters';
  end if;

  -- Serialize acquisition so the counts below cannot race.
  perform pg_advisory_xact_lock(hashtext('cardforge_render_leases'));

  delete from public.cardforge_render_leases where expires_at <= now();

  select count(*) into v_owner_count
  from public.cardforge_render_leases where owner_key_hash = p_owner_key_hash;
  if v_owner_count >= p_owner_limit then
    return 'owner_busy';
  end if;

  select count(*) into v_global_count from public.cardforge_render_leases;
  if v_global_count >= p_global_limit then
    return 'global_busy';
  end if;

  insert into public.cardforge_render_leases (lease_id, owner_key_hash, expires_at)
  values (p_lease_id, p_owner_key_hash, now() + make_interval(secs => p_ttl_seconds));
  return 'acquired';
end;
$$;

create or replace function public.cardforge_release_render_lease(p_lease_id uuid)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  with removed as (
    delete from public.cardforge_render_leases where lease_id = p_lease_id returning 1
  )
  select exists (select 1 from removed);
$$;

revoke execute on function public.cardforge_acquire_render_lease(uuid, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cardforge_acquire_render_lease(uuid, text, integer, integer, integer)
  to service_role;
revoke execute on function public.cardforge_release_render_lease(uuid)
  from public, anon, authenticated;
grant execute on function public.cardforge_release_render_lease(uuid)
  to service_role;
