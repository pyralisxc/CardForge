"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Save, Search, ShieldOff, Trash2, UserRoundCog, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatPlanLabel, PLAN_LABELS } from '@/domain/entitlements';
import { useToast } from '@/components/ui/use-toast';
import type {
  OwnerPeoplePage,
  OwnerPerson,
} from '@/features/owner/model/ownerOperationsClient';
import { readApiError, readApiErrorMessage } from '@/infrastructure/http/clientResponses';
import { formatOwnerDateTime, OwnerMetricTile } from './OwnerPanelPrimitives';

type PeopleFilter = 'all' | 'contributors' | 'active' | 'needs_attention';

type PersonDraft = {
  commercialPlan: OwnerPerson['ownerGrantPlan'];
  /** YYYY-MM-DD, or '' for a grant with no end date. */
  grantEndsAt: string;
  contributorAuthority: boolean;
  owner: boolean;
  accountNote: string;
  profileStatus: NonNullable<OwnerPerson['profileStatus']>;
  canDraftCampaigns: boolean;
  canEditRoadmap: boolean;
  canSubmitAssets: boolean;
  canReviewAssets: boolean;
  canSubmitLibrary: boolean;
  monthlySubmissionLimitOverride: string;
  monthlyPublishedRequirementOverride: string;
  contributorNote: string;
};

type ContributorState = 'off' | 'invited' | 'active' | 'suspended';

/** One control for what used to be two: the account Contributor flag and the profile status. */
const contributorState = (draft: PersonDraft): ContributorState => (
  !draft.contributorAuthority || draft.profileStatus === 'inactive' ? 'off' : draft.profileStatus
);

const applyContributorState = (draft: PersonDraft, state: ContributorState): PersonDraft => (
  state === 'off'
    ? { ...draft, contributorAuthority: false, profileStatus: 'inactive' }
    : { ...draft, contributorAuthority: true, profileStatus: state }
);

const CORE_GRANTS = [
  { key: 'canSubmitAssets', label: 'Submit library assets' },
  { key: 'canReviewAssets', label: 'Review library assets' },
  { key: 'canSubmitLibrary', label: 'Submit shared library revisions' },
] as const;

const inputClassName = 'min-h-11 w-full border border-[var(--cf-border)] bg-[var(--cf-canvas)] px-3 text-[var(--cf-accent-text)] outline-none focus:border-[var(--cf-accent)]';

const createDraft = (person: OwnerPerson): PersonDraft => ({
  commercialPlan: person.ownerGrantPlan,
  grantEndsAt: person.ownerGrantEndsAt?.slice(0, 10) ?? '',
  contributorAuthority: person.contributorAuthority,
  owner: person.isOwner,
  accountNote: person.accountNote,
  profileStatus: person.profileStatus ?? 'active',
  canDraftCampaigns: person.canDraftCampaigns,
  canEditRoadmap: person.canEditRoadmap,
  canSubmitAssets: person.canSubmitAssets,
  canReviewAssets: person.canReviewAssets,
  canSubmitLibrary: person.canSubmitLibrary,
  monthlySubmissionLimitOverride: person.monthlySubmissionLimitOverride === null ? '' : String(person.monthlySubmissionLimitOverride),
  monthlyPublishedRequirementOverride: person.monthlyPublishedRequirementOverride === null ? '' : String(person.monthlyPublishedRequirementOverride),
  contributorNote: person.contributorNote,
});

const PLAN_SOURCE_LABELS: Record<OwnerPerson['planSource'], string> = {
  stripe: 'Stripe',
  grant: 'Owner grant',
  role: 'Role',
  none: 'No paid source',
};

const planLabel = (person: OwnerPerson) => formatPlanLabel(person.plan, person.planEndsAt);

/** True when the saved role will include Designer Pass and did not before. */
const roleWillIncludeDesigner = (person: OwnerPerson, draft: PersonDraft) => {
  const before = person.isOwner || (person.contributorAuthority && person.profileStatus === 'active');
  const after = draft.owner || (draft.contributorAuthority && draft.profileStatus === 'active');
  return after && !before;
};

const identityLabel = (person: OwnerPerson) => {
  if (person.identityState === 'history_only') return 'History only';
  if (person.identityState === 'account_only') return 'Account only';
  return 'Connected';
};

export function OwnerPeoplePanel({ currentOwnerId }: { currentOwnerId: string | null }) {
  const { toast } = useToast();
  const [people, setPeople] = useState<OwnerPeoplePage | null>(null);
  const [queryDraft, setQueryDraft] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<OwnerPerson | null>(null);
  const [draft, setDraft] = useState<PersonDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const deletedAccountIds = useRef(new Set<string>());

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ query, filter, page: String(page), pageSize: '12' });
      const response = await fetch(`/api/owner/people?${params}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to load people and contributor access.'));
      const body = await response.json() as { people: OwnerPeoplePage };
      // A confirmed deleted sign-in must not reappear from a stale directory response.
      // A fresh retained-history row is a different lifecycle and keeps its native controls.
      const items = body.people.items.filter(person => person.identityState === 'history_only' || !deletedAccountIds.current.has(person.id));
      setPeople({ ...body.people, items, total: Math.max(0, body.people.total - (body.people.items.length - items.length)) });
      if (body.people.page !== page) setPage(body.people.page);
      setSelected((current) => current ? items.find((person) => person.id === current.id) ?? null : null);
      const staleDeletedAccount = items.length !== body.people.items.length;
      if (staleDeletedAccount) setError('The directory response still contains a confirmed deleted sign-in. Read current people and retained history; do not repeat deletion.');
      return !staleDeletedAccount;
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Unable to load people and contributor access.');
      return false;
    } finally {
      setLoading(false);
    }
  }, [filter, page, query]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setDraft(selected ? createDraft(selected) : null);
    setDeleteConfirmation('');
  }, [selected]);

  const totalPages = useMemo(() => people ? Math.max(1, Math.ceil(people.total / people.pageSize)) : 1, [people]);

  const mutate = async (method: 'PATCH' | 'DELETE', body: Record<string, unknown>, successTitle: string) => {
    setBusy(true);
    let rejected = false;
    try {
      const response = await fetch('/api/owner/people', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        rejected = response.status < 500;
        const apiError = await readApiError(response, 'Person update is unconfirmed.');
        // A billing block says what to do in Stripe first; keep that guidance with the message.
        const billingBlocked = apiError.code === 'owner_person_billing_active' || apiError.code === 'owner_person_billing_unverified';
        if (billingBlocked) rejected = true;
        throw new Error(billingBlocked && apiError.nextAction ? `${apiError.message} ${apiError.nextAction}` : apiError.message);
      }
      const result = await response.json() as { userId?: string; committed?: boolean | null; warnings?: string[] };
      if (method === 'DELETE') {
        if (result.committed !== true || result.userId !== body.userId || typeof body.userId !== 'string') throw new Error('Exact account deletion could not be confirmed.');
        deletedAccountIds.current.add(body.userId);
        setPeople(current => current ? { ...current, items: current.items.filter(person => person.id !== body.userId), total: Math.max(0, current.total - (current.items.some(person => person.id === body.userId) ? 1 : 0)) } : current);
      }
      setSelected(null); setDraft(null); setDeleteConfirmation('');
      const warnings = [...(result.warnings ?? [])];
      const committedNotice = method === 'DELETE' ? toast({
        title: successTitle,
        description: ['Clerk deletion is committed. Directory refresh is pending.', ...warnings].join(' '),
        variant: warnings.length ? 'destructive' : 'default',
        duration: Infinity,
      }) : null;
      if (!await load()) warnings.push('Directory refresh is incomplete. Read current people and retained history; do not repeat the completed change.');
      const notice = {
        title: successTitle,
        description: warnings.length ? warnings.join(' ') : method === 'DELETE' ? 'Clerk deletion is committed. Directory refreshed.' : 'Account, contributor authority, and owner history are synchronized.',
        variant: warnings.length ? 'destructive' as const : 'default' as const,
        duration: 5000,
      };
      if (committedNotice) committedNotice.update({ ...notice, id: committedNotice.id });
      else toast(notice);
    } catch (nextError) {
      if (method === 'DELETE' && !rejected) setDeleteConfirmation('');
      toast({ title: method === 'DELETE' && !rejected ? 'Account deletion not confirmed' : 'Person not updated',
        description: `${nextError instanceof Error ? nextError.message : 'Unable to update this person.'}${method === 'DELETE' && !rejected ? ' Read this exact identity and retained history before any further deletion; do not replay automatically.' : ''}`, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!selected || !draft) return;
    if (roleWillIncludeDesigner(selected, draft) && selected.stripePlan !== 'free' && !selected.stripeEndsAtPeriodEnd
      && !window.confirm(`This role includes Designer Pass. Their paid ${PLAN_LABELS[selected.stripePlan]} will stop renewing at the end of the month they have paid for, with no refund. Save?`)) return;
    void mutate('PATCH', {
      action: 'update',
      userId: selected.id,
      account: {
        commercialPlan: draft.commercialPlan,
        grantEndsAt: draft.commercialPlan === 'free' ? null : draft.grantEndsAt || null,
        contributor: draft.contributorAuthority,
        owner: draft.owner,
        note: draft.accountNote,
      },
      contributor: {
        status: draft.profileStatus,
        canDraftCampaigns: draft.canDraftCampaigns,
        canEditRoadmap: draft.canEditRoadmap,
        canSubmitAssets: draft.canSubmitAssets,
        canReviewAssets: draft.canReviewAssets,
        canSubmitLibrary: draft.canSubmitLibrary,
        expectedCanEditRoadmap: selected.canEditRoadmap,
        expectedProfileStatus: selected.profileStatus ?? 'active',
        monthlySubmissionLimitOverride: draft.monthlySubmissionLimitOverride,
        monthlyPublishedRequirementOverride: draft.monthlyPublishedRequirementOverride,
        ownerNote: draft.contributorNote,
      },
    }, 'Person controls saved');
  };

  return (
    <section className="space-y-4">
      <header className="border border-[var(--cf-border)] bg-[var(--cf-surface)] p-5">
        <div className="flex items-center gap-3 text-[var(--cf-accent-strong)]"><Users className="h-5 w-5" aria-hidden="true" /><div><p className="text-xs uppercase tracking-[0.16em]">One people directory</p><h2 className="font-serif text-2xl text-[var(--cf-text-strong)]">Accounts &amp; contributors</h2></div></div>
        <p className="mt-3 max-w-4xl text-sm leading-6 text-[var(--cf-text-muted)]">Clerk owns sign-in and account entitlement. CardForge owns contribution status, scopes, quotas, and history. A connected row shows both; a history-only row preserves attribution after its Clerk account was deleted.</p>
        {people ? <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><OwnerMetricTile label="Clerk accounts" value={String(people.summary.accounts)} /><OwnerMetricTile label="Active contributors" value={String(people.summary.activeContributors)} /><OwnerMetricTile label="History only" value={String(people.summary.historyOnly)} /><OwnerMetricTile label="Needs attention" value={String(people.summary.needsAttention)} /></div> : null}
      </header>

      <div className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4">
        <form className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto]" onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(queryDraft.trim()); }}>
          <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Search name, email, or identity<input className={inputClassName} value={queryDraft} onChange={(event) => setQueryDraft(event.target.value)} /></label>
          <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Directory view<select className={inputClassName} value={filter} onChange={(event) => { setFilter(event.target.value as PeopleFilter); setPage(1); }}><option value="all">Everyone</option><option value="contributors">Contributor-linked</option><option value="active">Active profiles</option><option value="needs_attention">Needs attention</option></select></label>
          <Button type="submit" className="self-end bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:bg-[var(--cf-accent)]"><Search className="mr-2 h-4 w-4" />Search</Button>
        </form>
      </div>

      {error ? <p role="alert" className="border border-[var(--cf-danger-border)] bg-[var(--cf-danger-surface-muted)] p-4 text-sm text-[var(--cf-danger)]">{error}</p> : null}
      {loading && !people ? <p className="border border-[var(--cf-border)] bg-[var(--cf-surface)] p-5 text-sm text-[var(--cf-text-muted)]">Loading people directory...</p> : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(22rem,0.85fr)]">
        <div className="space-y-2">
          {people?.items.map((person) => {
            const attention = person.roleBillingPending || person.identityState === 'history_only' || (person.profileStatus === 'active' && !person.contributorAuthority && !person.isOwner) || (person.contributorAuthority && person.profileStatus === null);
            return <button key={person.id} type="button" onClick={() => setSelected(person)} className={`w-full border p-4 text-left transition-colors ${selected?.id === person.id ? 'border-[var(--cf-accent)] bg-[var(--cf-surface-hover)]' : 'border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] hover:border-[var(--cf-warning-border)]'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-[var(--cf-accent-text)]">{person.name}</p><p className="mt-1 text-xs text-[var(--cf-text-subtle)]">{person.email ?? person.id}</p></div><div className="flex flex-wrap gap-2"><span className={`border px-2 py-1 text-[10px] uppercase tracking-[0.12em] ${attention ? 'border-[var(--cf-warning-border)] text-[var(--cf-warning)]' : 'border-[#497352] text-[#a8e7b8]'}`}>{identityLabel(person)}</span><span className="border border-[var(--cf-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-text-muted)]" title={`Plan from ${PLAN_SOURCE_LABELS[person.planSource]}`}>{planLabel(person)}{person.planSource !== 'none' ? ` · ${PLAN_SOURCE_LABELS[person.planSource]}` : ''}</span>{person.roleBillingPending ? <span className="border border-[var(--cf-warning-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-warning)]">Cancel pending</span> : null}{person.contributorAuthority ? <span className="border border-[var(--cf-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-text-muted)]">Contributor</span> : null}{person.isOwner ? <span className="border border-[var(--cf-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-text-muted)]">Owner</span> : null}{person.profileStatus ? <span className="border border-[var(--cf-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-text-muted)]">{person.profileStatus}</span> : null}</div></div>
              <p className="mt-3 text-xs text-[var(--cf-text-muted)]">{person.submissions.total} submissions · {person.submissions.published} published · {person.submissions.inReview} in review · Last sign-in {formatOwnerDateTime(person.lastSignInAt)}</p>
            </button>;
          })}
          {people && people.items.length === 0 ? <p className="border border-dashed border-[var(--cf-border)] p-5 text-sm text-[var(--cf-text-muted)]">No people match this view.</p> : null}
          {people ? <div className="flex items-center justify-between gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-xs text-[var(--cf-text-muted)]"><span>Page {people.page} of {totalPages} · {people.total} results</span><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={people.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><ChevronLeft className="h-4 w-4" />Previous</Button><Button type="button" size="sm" variant="outline" disabled={people.page >= totalPages} onClick={() => setPage((value) => value + 1)}>Next<ChevronRight className="h-4 w-4" /></Button></div></div> : null}
        </div>

        <aside className="border border-[var(--cf-border)] bg-[var(--cf-surface)] p-5 xl:sticky xl:top-4 xl:self-start">
          {!selected || !draft ? <div className="text-sm leading-6 text-[var(--cf-text-muted)]"><UserRoundCog className="mb-3 h-6 w-6 text-[var(--cf-accent-strong)]" /><h3 className="font-serif text-xl text-[var(--cf-text-strong)]">Choose a person</h3><p className="mt-2">Open one row to update account entitlement, contributor participation, contribution lanes, notes, or removal.</p></div> : <>
            <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">{selected.name}</h3>
            <p className="mt-1 text-xs text-[var(--cf-text-subtle)]">{selected.email ?? selected.id}</p>
            {selected.identityState === 'history_only' ? <div className="mt-4 border border-[var(--cf-warning-border)] bg-[var(--cf-warning-surface)] p-3 text-sm leading-6 text-[var(--cf-warning)]"><AlertTriangle className="mr-2 inline h-4 w-4" />This Clerk account no longer exists. Contribution history remains intentionally attributed to this profile.</div> : null}

            {selected.identityState !== 'history_only' ? <div className="mt-4 grid gap-3">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-xs text-[var(--cf-text-muted)]">
                <dt>Plan</dt><dd className="text-[var(--cf-accent-text)]">{planLabel(selected)}{selected.planSource !== 'none' ? ` (from ${PLAN_SOURCE_LABELS[selected.planSource]})` : ''}</dd>
                <dt>Stripe</dt><dd>{selected.stripePlan === 'free' ? 'No paid plan' : `${PLAN_LABELS[selected.stripePlan]}${selected.stripeEndsAtPeriodEnd ? ', ends after the paid month' : ', renews'}`}</dd>
                <dt>Role</dt><dd>{selected.isOwner ? 'Owner' : selected.contributorAuthority ? `Contributor (${selected.profileStatus ?? 'no profile'})` : 'None'}</dd>
                <dt>Owner grant</dt><dd>{selected.ownerGrantPlan === 'free' ? 'None' : formatPlanLabel(selected.ownerGrantPlan, selected.ownerGrantEndsAt)}</dd>
              </dl>
              {selected.roleBillingPending ? <div className="border border-[var(--cf-warning-border)] bg-[var(--cf-warning-surface)] p-3 text-sm leading-6 text-[var(--cf-warning)]"><AlertTriangle className="mr-2 inline h-4 w-4" />Cancel pending. Their role includes Designer Pass, but their paid {PLAN_LABELS[selected.stripePlan]} still renews. Ending it stops renewal after the month they have paid for, with no refund.<Button type="button" size="sm" variant="outline" className="mt-2 block" disabled={busy} onClick={() => void mutate('PATCH', { action: 'end_role_billing', userId: selected.id }, 'Paid plan set to end')}>End paid plan</Button></div> : null}
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Owner grant<select className={inputClassName} value={draft.commercialPlan} onChange={(event) => setDraft((current) => current ? { ...current, commercialPlan: event.target.value as PersonDraft['commercialPlan'] } : current)}><option value="free">No grant</option><option value="creator">Creator Pass</option><option value="designer">Designer Pass</option></select></label>
                <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Grant ends<input type="date" className={inputClassName} disabled={draft.commercialPlan === 'free'} value={draft.commercialPlan === 'free' ? '' : draft.grantEndsAt} onChange={(event) => setDraft((current) => current ? { ...current, grantEndsAt: event.target.value } : current)} /></label>
              </div>
              <p className="text-xs text-[var(--cf-text-muted)]">Leave the end date blank for a grant with no end. A grant never charges or cancels Stripe billing; the account gets whichever plan is best.</p>
              <label className="flex min-h-11 items-center justify-between gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-sm text-[var(--cf-accent-text)]"><span>Owner authority<span className="mt-1 block text-[11px] text-[var(--cf-text-subtle)]">{selected.ownerSource === 'environment' ? 'Owned by the Vercel owner-email allowlist.' : 'Owned by Clerk private metadata.'}</span></span><input type="checkbox" checked={draft.owner} disabled={selected.id === currentOwnerId || selected.ownerSource === 'environment'} onChange={(event) => setDraft((current) => current ? { ...current, owner: event.target.checked } : current)} /></label>
              {selected.isOwner ? <p className="text-xs text-[var(--cf-text-muted)]">Owner authority independently includes Contributor capabilities, even if the Contributor grant or profile is inactive.</p> : null}
              <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Account note<textarea className="min-h-20 border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-[var(--cf-accent-text)]" value={draft.accountNote} onChange={(event) => setDraft((current) => current ? { ...current, accountNote: event.target.value } : current)} /></label>
            </div> : null}

            {selected.identityState !== 'history_only' ? <div className="mt-4 grid gap-3 border-t border-[var(--cf-border-subtle)] pt-4">
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cf-text-subtle)]">Contributor<select className={inputClassName} value={contributorState(draft)} onChange={(event) => setDraft((current) => current ? applyContributorState(current, event.target.value as ContributorState) : current)}><option value="off">Not a contributor</option><option value="invited">Invited</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
              {draft.owner ? <p className="text-xs text-[var(--cf-text-muted)]">Owners always have every contributor capability.</p> : null}
              {contributorState(draft) !== 'off' ? <>
              <p className="text-xs text-[var(--cf-text-muted)]">{contributorState(draft) === 'active' ? 'Can do:' : 'Takes effect once Active. Will be able to:'}</p>
              {CORE_GRANTS.map(({ key, label }) => <label key={key} className="flex min-h-11 items-center justify-between gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-sm text-[var(--cf-accent-text)]">{label}<input type="checkbox" checked={draft[key]} onChange={(event) => setDraft((current) => current ? { ...current, [key]: event.target.checked } : current)} /></label>)}
              <label className="flex min-h-11 items-center justify-between gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-sm text-[var(--cf-accent-text)]">Draft campaign packages<input type="checkbox" checked={draft.canDraftCampaigns} onChange={(event) => setDraft((current) => current ? { ...current, canDraftCampaigns: event.target.checked } : current)} /></label>
              <label className="flex min-h-11 items-center justify-between gap-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-3 text-sm text-[var(--cf-accent-text)]">Edit Roadmap item details, including costs<input type="checkbox" checked={draft.canEditRoadmap} onChange={(event) => setDraft((current) => current ? { ...current, canEditRoadmap: event.target.checked } : current)} /></label>
              <details className="text-xs text-[var(--cf-text-muted)]"><summary className="cursor-pointer">Limits and note</summary><div className="mt-3 grid gap-3">
              <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Monthly submission override<input className={inputClassName} inputMode="numeric" placeholder="Use program default" value={draft.monthlySubmissionLimitOverride} onChange={(event) => setDraft((current) => current ? { ...current, monthlySubmissionLimitOverride: event.target.value } : current)} /></label><label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Published requirement override<input className={inputClassName} inputMode="numeric" placeholder="Use program default" value={draft.monthlyPublishedRequirementOverride} onChange={(event) => setDraft((current) => current ? { ...current, monthlyPublishedRequirementOverride: event.target.value } : current)} /></label></div>
              <label className="grid gap-1 text-xs text-[var(--cf-text-muted)]">Contributor note<textarea className="min-h-20 border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-[var(--cf-accent-text)]" value={draft.contributorNote} onChange={(event) => setDraft((current) => current ? { ...current, contributorNote: event.target.value } : current)} /></label>
              </div></details>
              </> : null}
            </div> : null}

            <div className="mt-5 flex flex-wrap gap-2">
              {selected.identityState !== 'history_only' ? <Button type="button" disabled={busy} onClick={save} className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:bg-[var(--cf-accent)]"><Save className="mr-2 h-4 w-4" />Save controls</Button> : null}
              {selected.identityState === 'history_only' && selected.id !== currentOwnerId ? <Button type="button" disabled={busy} variant="outline" onClick={() => void mutate('PATCH', { action: selected.identityState === 'history_only' ? 'deactivate_history' : 'revoke', userId: selected.id }, selected.identityState === 'history_only' ? 'Retained profile deactivated' : selected.isOwner ? 'Contributor grant removed' : 'Contributor access revoked')}><ShieldOff className="mr-2 h-4 w-4" />{selected.identityState === 'history_only' ? 'Deactivate retained profile' : selected.isOwner ? 'Remove Contributor grant' : 'Revoke contributor access'}</Button> : null}
            </div>

            {selected.identityState !== 'history_only' && selected.id !== currentOwnerId && !selected.isOwner ? <div className="mt-5 border border-[var(--cf-danger-border)] bg-[var(--cf-danger-surface-muted)] p-3">
              <p className="text-sm font-semibold text-[var(--cf-danger)]">Delete Clerk account</p><p className="mt-1 text-xs leading-5 text-[#e7b3a8]">This permanently removes sign-in. CardForge retains contribution and vote attribution, then marks the contributor profile inactive. Deletion is blocked while the account has an open Stripe subscription or its billing cannot be verified; cancel it in Stripe first.</p>
              <label className="mt-3 grid gap-1 text-xs text-[#e7b3a8]">Type {selected.email ?? selected.id}<input className={inputClassName} value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} /></label>
              <Button type="button" className="mt-3 bg-[#8f3024] text-white hover:bg-[#a93b2d]" disabled={busy || deleteConfirmation.trim().toLowerCase() !== (selected.email ?? selected.id).toLowerCase()} onClick={() => void mutate('DELETE', { userId: selected.id, confirmation: deleteConfirmation }, 'Clerk account deleted')}><Trash2 className="mr-2 h-4 w-4" />Delete account</Button>
            </div> : null}
          </>}
        </aside>
      </div>
    </section>
  );
}

