-- A CardForge account can link several Google accounts for Drive storage.
-- One row per (owner, provider, Google account); existing single links keep
-- their row unchanged and become the first linked account.

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select c.conname
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.cardforge_project_storage_connections'::regclass
      and c.contype = 'u'
      and (
        select array_agg(a.attname::text order by a.attname)
        from pg_catalog.pg_attribute a
        where a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      ) = array['owner_user_id', 'provider']
  loop
    execute format('alter table public.cardforge_project_storage_connections drop constraint %I', v_constraint);
  end loop;
end
$$;

alter table public.cardforge_project_storage_connections
  add constraint cardforge_project_storage_connections_owner_account_key
  unique (owner_user_id, provider, external_account_id);

-- Linked accounts are listed oldest first; the first is the primary link.
create index if not exists cardforge_project_storage_connections_owner_created_idx
  on public.cardforge_project_storage_connections (owner_user_id, provider, created_at);

comment on constraint cardforge_project_storage_connections_owner_account_key
  on public.cardforge_project_storage_connections is
  'One saved link per Google account per CardForge account. Several Google accounts may be linked.';
