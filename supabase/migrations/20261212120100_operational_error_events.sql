-- Server error alerts for the Owner.
--
-- One row per failure signature (source, code, status, route and a normalized
-- message). The server records each occurrence through one service-role
-- function that also decides, atomically, whether the Owner should be emailed:
-- at most once per signature per dedupe window and at most p_hourly_cap
-- signatures per hour overall. Occurrences that are held back stay counted in
-- pending_count and are summarized in the next alert that is sent.
--
-- Rows hold only redacted, bounded text: no request bodies, headers, user
-- identifiers or secrets. Nothing writes here until CARDFORGE_ERROR_ALERT_EMAIL
-- is set in the deployment environment.

create table if not exists public.cardforge_operational_events (
  signature text primary key check (signature ~ '^[0-9a-f]{64}$'),
  source text not null check (source in ('api', 'render', 'webhook', 'mcp', 'cron')),
  code text not null check (char_length(code) between 1 and 120),
  route text not null default '' check (char_length(route) <= 200),
  status integer check (status is null or status between 100 and 599),
  sample_message text not null default '' check (char_length(sample_message) <= 300),
  occurrence_count bigint not null default 0 check (occurrence_count >= 0),
  pending_count integer not null default 0 check (pending_count >= 0),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_alerted_at timestamptz
);

create index if not exists cardforge_operational_events_last_alerted_idx
  on public.cardforge_operational_events (last_alerted_at)
  where last_alerted_at is not null;
create index if not exists cardforge_operational_events_pending_idx
  on public.cardforge_operational_events (last_seen_at desc)
  where pending_count > 0;
create index if not exists cardforge_operational_events_last_seen_idx
  on public.cardforge_operational_events (last_seen_at);

alter table public.cardforge_operational_events enable row level security;
revoke all on table public.cardforge_operational_events from public, anon, authenticated;
grant all on table public.cardforge_operational_events to service_role;

create or replace function public.cardforge_record_operational_event(
  p_signature text,
  p_source text,
  p_code text,
  p_route text,
  p_status integer,
  p_message text,
  p_dedupe_seconds integer,
  p_hourly_cap integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.cardforge_operational_events%rowtype;
  v_alerted_last_hour integer;
  v_pending jsonb := '[]'::jsonb;
begin
  if p_signature !~ '^[0-9a-f]{64}$' or p_dedupe_seconds < 60 or p_hourly_cap < 1 then
    raise exception 'Invalid operational event parameters';
  end if;

  -- Serialize alert decisions so concurrent failures cannot both claim a slot.
  perform pg_advisory_xact_lock(hashtext('cardforge_operational_alerts'));

  insert into public.cardforge_operational_events (
    signature, source, code, route, status, sample_message,
    occurrence_count, pending_count, first_seen_at, last_seen_at
  ) values (
    p_signature, p_source, left(p_code, 120), left(coalesce(p_route, ''), 200), p_status,
    left(coalesce(p_message, ''), 300), 1, 1, now(), now()
  )
  on conflict (signature) do update
  set
    occurrence_count = public.cardforge_operational_events.occurrence_count + 1,
    pending_count = public.cardforge_operational_events.pending_count + 1,
    sample_message = excluded.sample_message,
    last_seen_at = now()
  returning * into v_row;

  select count(*) into v_alerted_last_hour
  from public.cardforge_operational_events
  where last_alerted_at > now() - interval '1 hour';

  if (v_row.last_alerted_at is not null
      and v_row.last_alerted_at > now() - make_interval(secs => p_dedupe_seconds))
    or v_alerted_last_hour >= p_hourly_cap then
    return jsonb_build_object(
      'alert', false,
      'occurrences_since_last_alert', v_row.pending_count,
      'pending', '[]'::jsonb
    );
  end if;

  -- This alert also carries every other held-back failure, so nothing that was
  -- suppressed by the cap goes unreported once any alert is sent.
  with claimed as (
    select signature, source, code, route, status, sample_message, pending_count, last_seen_at
    from public.cardforge_operational_events
    where pending_count > 0 and signature <> p_signature
    order by last_seen_at desc
    limit 10
    for update
  ), released as (
    update public.cardforge_operational_events event
    set pending_count = 0
    from claimed
    where event.signature = claimed.signature
    returning event.signature
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'source', claimed.source,
    'code', claimed.code,
    'route', claimed.route,
    'status', claimed.status,
    'message', claimed.sample_message,
    'pending_count', claimed.pending_count
  ) order by claimed.last_seen_at desc), '[]'::jsonb)
  into v_pending
  from claimed
  join released using (signature);

  update public.cardforge_operational_events
  set last_alerted_at = now(), pending_count = 0
  where signature = p_signature;

  -- Bounded retention: signatures quiet for 30 days are forgotten.
  delete from public.cardforge_operational_events
  where last_seen_at < now() - interval '30 days';

  return jsonb_build_object(
    'alert', true,
    'occurrences_since_last_alert', v_row.pending_count,
    'pending', v_pending
  );
end;
$$;

revoke execute on function public.cardforge_record_operational_event(text, text, text, text, integer, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cardforge_record_operational_event(text, text, text, text, integer, text, integer, integer)
  to service_role;
