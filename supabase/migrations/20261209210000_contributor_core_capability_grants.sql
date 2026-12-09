-- Owner-controlled core contributor capabilities. Defaults are true so every
-- existing active Contributor keeps exactly the access they have today.
alter table public.cardforge_contributor_profiles
  add column if not exists can_submit_assets boolean not null default true,
  add column if not exists can_review_assets boolean not null default true,
  add column if not exists can_submit_library boolean not null default true;

comment on column public.cardforge_contributor_profiles.can_submit_assets is
  'Owner-controlled assets.submit scope, effective only for an active Contributor profile.';
comment on column public.cardforge_contributor_profiles.can_review_assets is
  'Owner-controlled assets.review scope, effective only for an active Contributor profile.';
comment on column public.cardforge_contributor_profiles.can_submit_library is
  'Owner-controlled library.submit scope, effective only for an active Contributor profile.';
