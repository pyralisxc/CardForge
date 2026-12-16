-- CARDFORGE_OWNER_STATE_WRITE: removes the retired "approved contributors" offer from the Designer Pass card text only, keeping every other Owner edit.
-- Contributors get Designer Pass from their role, granted by the Owner, so the
-- public Designer Pass card no longer offers "contributor tools". Removes only
-- those phrases and keeps any other wording the Owner has edited.
update public.cardforge_mcp_allowance_settings
set
  description = replace(description, ' and approved contributors', ''),
  feature_summary = regexp_replace(feature_summary, E'\\n?Contributor tools when approved', '', 'g'),
  updated_at = now()
where plan_key = 'designer'
  and (description like '% and approved contributors%' or feature_summary like '%Contributor tools when approved%');
