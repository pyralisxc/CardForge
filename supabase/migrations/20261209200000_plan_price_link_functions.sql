-- Atomic link/unlink for owner plan prices. A price may belong to only one plan
-- in a Stripe mode, across active and retired links.

create or replace function public.cardforge_link_plan_price(
  p_plan_key text,
  p_stripe_mode text,
  p_price_id text,
  p_lookup_key text,
  p_linked_by text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('cardforge_plan_price_link:' || p_plan_key || ':' || p_stripe_mode));
  if exists (
    select 1 from public.cardforge_plan_price_links
    where stripe_mode = p_stripe_mode and stripe_price_id = p_price_id and plan_key <> p_plan_key
  ) then
    raise exception 'price_claimed_by_other_plan' using errcode = 'P0001';
  end if;
  update public.cardforge_plan_price_links
    set is_active = false, retired_at = now()
    where plan_key = p_plan_key and stripe_mode = p_stripe_mode and is_active
      and stripe_price_id <> p_price_id;
  insert into public.cardforge_plan_price_links
    (plan_key, stripe_mode, stripe_price_id, lookup_key, linked_by)
  values (p_plan_key, p_stripe_mode, p_price_id, p_lookup_key, p_linked_by)
  on conflict (stripe_mode, stripe_price_id, plan_key)
  do update set is_active = true, retired_at = null, lookup_key = excluded.lookup_key,
    linked_by = excluded.linked_by, linked_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.cardforge_unlink_plan_price(
  p_plan_key text,
  p_stripe_mode text
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.cardforge_plan_price_links
    set is_active = false, retired_at = now()
    where plan_key = p_plan_key and stripe_mode = p_stripe_mode and is_active;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.cardforge_link_plan_price(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.cardforge_unlink_plan_price(text, text) from public, anon, authenticated;
grant execute on function public.cardforge_link_plan_price(text, text, text, text, text) to service_role;
grant execute on function public.cardforge_unlink_plan_price(text, text) to service_role;
