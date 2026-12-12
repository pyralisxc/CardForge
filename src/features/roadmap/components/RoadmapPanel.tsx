"use client";

import { notifyGuideStep } from '@/features/guide/client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  DollarSign,
  LogIn,
  Send,
  Target,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { RoadmapContributorControls } from '@/features/roadmap/components/RoadmapContributorControls';
import {
  createRoadmapContributorFormState,
  type RoadmapContributorFormState,
} from '@/features/roadmap/components/RoadmapContributorControlsModel';
import {
  FeatureCard,
  FinancialMetric,
  HorizontalTimeline,
  formatMonthlyCurrency,
  sortLabels,
  voteTotal,
} from '@/features/roadmap/components/RoadmapPresentation';
import { readApiErrorMessage } from '@/infrastructure/http/clientResponses';
import {
  ROADMAP_OPERATING_COST_COVERAGE_MULTIPLIER,
  buildRoadmapTimelineCheckpoints,
  findNextRoadmapIncomeCheckpoint,
  isChronicleTimelineItem,
  sortRoadmapFeatures,
  summarizeRoadmapExpenses,
  type RoadmapPayload,
  type RoadmapAdminItem,
  type RoadmapSortMode,
  type RoadmapStatus,
  type RoadmapVoteValue,
} from '@/features/roadmap/model/roadmap';

interface RoadmapPanelProps {
  isContributor: boolean;
  isOwner: boolean;
  canEditRoadmap: boolean;
  isSignedIn: boolean;
  /** Present only once the visitor is known to be signed out and sign-in is available. */
  signInHref?: string | null;
}

export function RoadmapPanel({ isContributor, isOwner, canEditRoadmap, isSignedIn, signInHref = null }: RoadmapPanelProps) {
  const { toast } = useToast();
  const [payload, setPayload] = useState<RoadmapPayload | null>(null);
  const [suggestion, setSuggestion] = useState('');
  const [sortMode, setSortMode] = useState<RoadmapSortMode>('most_votes');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [devForm, setDevForm] = useState<RoadmapContributorFormState>(() => (
    createRoadmapContributorFormState(isOwner)
  ));
  const showSignInPrompt = !isSignedIn && Boolean(signInHref);

  const chronicleItems = useMemo(() => payload?.items.filter(isChronicleTimelineItem) ?? [], [payload]);
  const featureBoardItems = useMemo(() => payload?.items.filter((item) => (
    item.itemType === 'feature' && item.status !== 'shipped'
  )) ?? [], [payload]);
  const featureItems = useMemo(() => sortRoadmapFeatures(featureBoardItems, sortMode), [featureBoardItems, sortMode]);
  const sortedOfficialItems = useMemo(() => [...chronicleItems].sort((left, right) => {
    if (left.visibleMonth !== right.visibleMonth) return left.visibleMonth.localeCompare(right.visibleMonth);
    return left.createdAt.localeCompare(right.createdAt);
  }), [chronicleItems]);
  const timelineCheckpoints = useMemo(
    () => buildRoadmapTimelineCheckpoints(sortedOfficialItems),
    [sortedOfficialItems]
  );
  const creatorPassIncome = payload?.creatorPassIncome ?? null;
  const revenueAvailable = creatorPassIncome?.available === true;
  const roadmapAvailable = payload?.configured === true;
  const planningComparisonAvailable = revenueAvailable && roadmapAvailable;
  const roadmapIncomeCents = creatorPassIncome?.roadmapIncomeCents ?? 0;
  const nextFundingCheckpoint = useMemo(
    () => findNextRoadmapIncomeCheckpoint(timelineCheckpoints, roadmapIncomeCents),
    [roadmapIncomeCents, timelineCheckpoints]
  );
  const latestFundingCheckpoint = timelineCheckpoints.length > 0
    ? timelineCheckpoints[timelineCheckpoints.length - 1]
    : null;
  const nextRequiredIncomeCents = nextFundingCheckpoint?.requiredRoadmapIncomeCents ?? 0;
  const nextFundingGapCents = planningComparisonAvailable
    ? Math.max(0, nextRequiredIncomeCents - roadmapIncomeCents)
    : null;
  const fullRoadmapMonthlyCostCents = latestFundingCheckpoint?.cumulativeMonthlyCostCents ?? 0;
  const fullRoadmapRequiredIncomeCents = latestFundingCheckpoint?.requiredRoadmapIncomeCents ?? 0;
  const { currentCents: currentCostCents, plannedCents: plannedCostCents, unclassifiedCount: unclassifiedCosts } = summarizeRoadmapExpenses(sortedOfficialItems);
  const totalDeductionsCents = creatorPassIncome
    ? creatorPassIncome.estimatedTaxCents + creatorPassIncome.operatingReserveCents
    : 0;
  const maxSuggestionLength = payload?.maxSuggestionLength ?? 200;
  const onDetailsSaved = (value: RoadmapAdminItem) => setPayload(current => current ? {
    ...current, items: current.items.map(item => {
      if (item.id !== value.id) return item;
      if (value.itemType !== 'roi_checkpoint') return { ...item, ...value };
      const auditable = value.monthlyCostCents !== null && value.monthlyCostCents > 0 && Boolean(value.expenseProvider && value.expensePlan && value.expenseSourceUrl && value.expenseVerifiedAt);
      return { ...item, ...value, ...(!auditable ? { monthlyCostCents: null, expenseProvider: null, expensePlan: null, expenseSourceUrl: null, expenseVerifiedAt: null, expenseState: null } : {}) };
    }),
  } : current);
  const activeUserSuggestionCount = payload?.activeUserSuggestionCount ?? 0;
  const maxActiveUserSuggestions = payload?.maxActiveUserSuggestions ?? 50;
  const boardHasSpace = activeUserSuggestionCount < maxActiveUserSuggestions;
  const remainingSuggestionSlots = Math.max(0, maxActiveUserSuggestions - activeUserSuggestionCount);
  const featureVoteCount = featureBoardItems.reduce((total, item) => total + voteTotal(item), 0);

  const loadRoadmap = useCallback(async () => {
    try {
      const response = await fetch('/api/roadmap', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to load roadmap.'));
      }
      setPayload(await response.json() as RoadmapPayload);
    } catch (error) {
      toast({
        title: 'Roadmap unavailable',
        description: error instanceof Error ? error.message : 'Unable to load roadmap.',
        variant: 'destructive',
      });
      setPayload(null);
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadRoadmap();
  }, [loadRoadmap]);

  const saveVote = async (itemId: string, vote: RoadmapVoteValue | null) => {
    if (!isSignedIn) {
      toast({
        title: 'Sign in to vote',
        description: 'Roadmap votes are tied to one account so the board stays clean.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch('/api/roadmap/votes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId, vote }),
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to save vote.'));
      }
      const result = await response.json() as RoadmapPayload;
      setPayload(result);
      if (vote) notifyGuideStep('roadmap-vote');
      if (result.mutationWarning) toast({ title: 'Vote saved', description: result.mutationWarning });
    } catch (error) {
      toast({
        title: 'Vote not saved',
        description: error instanceof Error ? error.message : 'Unable to save vote.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const updateRoadmapStatus = async (itemId: string, status: RoadmapStatus) => {
    if (!isOwner) return;
    setIsSaving(true);
    try {
      const response = await fetch('/api/owner/operations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'roadmapStatus', roadmapItem: { itemId, status, expectedUpdatedAt: payload?.items.find((item) => item.id === itemId)?.updatedAt } }),
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to update roadmap status.'));
      }
      const result = await response.json() as { publication?: { value: { id: string; status: RoadmapStatus; shippedAt: string | null; updatedAt: string }; receipt: { committed: boolean; message: string } } };
      if (!result.publication?.receipt.committed) throw new Error('Roadmap outcome is unknown. Reload before another update.');
      setPayload((current) => current ? { ...current, items: current.items.map((item) => item.id === itemId ? { ...item, ...result.publication!.value } : item) } : current);
      toast({ title: status === 'shipped' ? 'Roadmap item completed' : 'Roadmap status updated', description: 'The public Roadmap now reflects this owner decision.' });
    } catch (error) {
      toast({ title: 'Roadmap status not updated', description: error instanceof Error ? error.message : 'Unable to update roadmap status.', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  const submitSuggestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSignedIn) {
      toast({
        title: 'Sign in to suggest a feature',
        description: 'Feature suggestions use your account so each beta voice stays accountable.',
      });
      return;
    }
    if (!boardHasSpace) {
      toast({
        title: 'Feature board is full',
        description: 'Use the email option for detailed feedback while we clear space.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch('/api/roadmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: suggestion }),
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to create feature suggestion.'));
      }
      const result = await response.json() as RoadmapPayload;
      setPayload(result);
      setSuggestion('');
      notifyGuideStep('roadmap-suggest');
      toast({
        title: 'Feature added',
        description: result.mutationWarning ?? 'Your idea is now ready for votes.',
      });
    } catch (error) {
      toast({
        title: 'Feature not added',
        description: error instanceof Error ? error.message : 'Unable to create feature suggestion.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const submitContributorItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      const response = await fetch('/api/roadmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contributorItem: true,
          title: devForm.title,
          description: devForm.description,
          itemType: devForm.itemType,
          status: devForm.status,
          visibleMonth: devForm.visibleMonth,
          monthlyCostCents: devForm.monthlyCostDollars ? Number(devForm.monthlyCostDollars) * 100 : undefined,
          expenseProvider: devForm.expenseProvider,
          expensePlan: devForm.expensePlan,
          expenseSourceUrl: devForm.expenseSourceUrl,
          expenseVerifiedAt: devForm.expenseVerifiedAt,
        }),
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to add timeline item.'));
      }
      const result = await response.json() as RoadmapPayload;
      setPayload(result);
      setDevForm((current) => ({
        ...current,
        title: '',
        description: '',
        monthlyCostDollars: '',
        expenseProvider: '',
        expensePlan: '',
        expenseSourceUrl: '',
      }));
      toast({
        title: 'Roadmap updated',
        description: result.mutationWarning ?? 'The CardForge-authored roadmap item has been added.',
      });
    } catch (error) {
      toast({
        title: 'Timeline item not added',
        description: error instanceof Error ? error.message : 'Unable to add timeline item.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const deleteItem = async (itemId: string) => {
    setIsSaving(true);
    try {
      const response = await fetch(`/api/roadmap/items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, 'Unable to delete timeline item.'));
      }
      const result = await response.json() as RoadmapPayload;
      setPayload(result);
      toast({
        title: 'Roadmap entry deleted',
        description: result.mutationWarning ?? 'The timeline item has been removed from the public board.',
      });
    } catch (error) {
      toast({
        title: 'Timeline item not deleted',
        description: error instanceof Error ? error.message : 'Unable to delete timeline item.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-4 pb-10 md:px-6">
      <div className="border border-[var(--cf-border-strong)] bg-[var(--cf-surface)] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.24)] md:p-5">
        {!payload?.configured && !isLoading ? (
          <div className="mb-6 border border-[var(--cf-warning-border)] bg-[var(--cf-surface-inset)] p-4 text-sm leading-6 text-[#f0c27a]">
            The public roadmap is temporarily unavailable. Please try again later.
          </div>
        ) : null}

        <div className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4 md:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h3 className="font-[var(--cf-font-display)] text-2xl text-[var(--cf-text-strong)]">Feature requests</h3>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--cf-text-muted)]">
                Signed-in creators can suggest one focused improvement at a time and vote on the requests that matter most. Select your vote again to withdraw it, or select the other option to change it.
              </p>
            </div>
            <div className="grid grid-cols-3 border border-[var(--cf-border-strong)] bg-[var(--cf-canvas)] text-center" aria-busy={isLoading}>
              <div className="border-r border-[var(--cf-border)] px-3 py-2">
                <span className="block text-lg font-semibold text-[var(--cf-accent-text)]">{isLoading ? '–' : featureItems.length}</span>
                <span className="text-[10px] uppercase tracking-[0.16em] text-[var(--cf-text-subtle)]">ideas</span>
              </div>
              <div className="border-r border-[var(--cf-border)] px-3 py-2">
                <span className="block text-lg font-semibold text-[var(--cf-accent-text)]">{isLoading ? '–' : featureVoteCount}</span>
                <span className="text-[10px] uppercase tracking-[0.16em] text-[var(--cf-text-subtle)]">votes</span>
              </div>
              <div className="px-3 py-2">
                <span className="block text-lg font-semibold text-[var(--cf-accent-text)]">{isLoading ? '–' : remainingSuggestionSlots}</span>
                <span className="text-[10px] uppercase tracking-[0.16em] text-[var(--cf-text-subtle)]">slots</span>
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-[0.64fr_1fr]">
            <div className="self-start border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h4 className="font-[var(--cf-font-display)] text-lg text-[var(--cf-text-strong)]">Add one request</h4>
                <p className="mt-2 text-sm leading-5 text-[var(--cf-text-muted)]">
                  Keep it small enough that people can vote yes or no quickly.
                </p>
              </div>
              <span className="text-sm text-[var(--cf-text-muted)]">
                {isLoading ? '–' : `${activeUserSuggestionCount}/${maxActiveUserSuggestions}`}
              </span>
            </div>
            {showSignInPrompt ? (
              <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-sm text-[var(--cf-text-muted)]">
                <span>Sign in to suggest or vote.</span>
                <Link href={signInHref!} prefetch={false} className="inline-flex items-center gap-1 font-semibold text-[var(--cf-accent-text)] underline underline-offset-4 hover:text-[var(--cf-text-strong)]">
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  Sign in
                </Link>
              </p>
            ) : null}
            <form className="mt-4 space-y-3" onSubmit={submitSuggestion}>
              <label className="sr-only" htmlFor="roadmap-suggestion">Suggest a feature</label>
              <textarea
                id="roadmap-suggestion"
                className="min-h-20 w-full resize-none border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-sm text-[var(--cf-accent-text)] outline-none transition placeholder:text-[#8c7651] focus:border-[var(--cf-accent)]"
                maxLength={maxSuggestionLength}
                value={suggestion}
                placeholder={showSignInPrompt ? 'Sign in to add a request' : boardHasSpace ? 'Example: easier foil border controls' : 'Feature board is full. Send detailed feedback by email.'}
                disabled={showSignInPrompt || !boardHasSpace || isSaving}
                onChange={(event) => setSuggestion(event.target.value)}
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--cf-text-subtle)]">
                  {suggestion.length}/{maxSuggestionLength}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:bg-[var(--cf-accent)]"
                  disabled={!boardHasSpace || isSaving || suggestion.trim().length === 0}
                >
                  <Send className="mr-2 h-4 w-4" />
                  Add feature
                </Button>
              </div>
            </form>
          </div>

          <div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h4 className="font-[var(--cf-font-display)] text-lg text-[var(--cf-text-strong)]">Vote the queue</h4>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                {(Object.keys(sortLabels) as RoadmapSortMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`border px-3 py-2 text-xs transition ${
                      sortMode === mode
                        ? 'border-[#e6b85c] bg-[#2b1d0e] text-[var(--cf-accent-text)]'
                        : 'border-[var(--cf-border)] bg-[var(--cf-surface-inset)] text-[var(--cf-text-muted)] hover:border-[#b68a44] hover:text-[var(--cf-text-strong)]'
                    }`}
                    onClick={() => setSortMode(mode)}
                  >
                    {sortLabels[mode]}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 max-h-[28rem] space-y-3 overflow-y-auto pr-1">
              {featureItems.map((item, index) => (
                <FeatureCard
                  key={item.id}
                  item={item}
                  rank={index + 1}
                  isSignedIn={isSignedIn}
                  isSaving={isSaving}
                  isOwner={isOwner}
                  canEditDetails={canEditRoadmap}
                  onVote={saveVote}
                  onStatusChange={updateRoadmapStatus}
                  onDetailsSaved={onDetailsSaved}
                />
              ))}
              {!isLoading && featureItems.length === 0 ? (
                <p className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4 text-sm text-[var(--cf-text-muted)]">
                  No public beta suggestions yet. Add a compact request to start the board.
                </p>
              ) : null}
            </div>
          </div>
        </div>
        </div>

        <div className="mt-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-start gap-3">
              <CalendarDays className="mt-1 h-5 w-5 text-[var(--cf-accent-strong)]" />
              <div>
                <h3 className="font-[var(--cf-font-display)] text-2xl text-[var(--cf-text-strong)]">Service cost checkpoints</h3>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--cf-text-muted)]">
                  Recorded provider prices and a {ROADMAP_OPERATING_COST_COVERAGE_MULTIPLIER}× income planning target. An item’s progress status does not establish whether the expense is current or planned.
                </p>
              </div>
            </div>
            <span className="border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] px-3 py-2 text-xs uppercase tracking-[0.16em] text-[#d9c08c]">
              {isLoading ? 'Loading checkpoints' : `${sortedOfficialItems.length} checkpoints`}
            </span>
          </div>
          {isLoading ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading funding checkpoints">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="h-[7.5rem] animate-pulse border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3" aria-hidden="true">
                  <div className="h-2.5 w-24 bg-[var(--cf-surface-inset)]" />
                  <div className="mt-3 h-6 w-20 bg-[var(--cf-surface-inset)]" />
                  <div className="mt-3 h-2.5 w-full bg-[var(--cf-surface-inset)]" />
                </div>
              ))}
            </div>
          ) : <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FinancialMetric
              label="Est. roadmap income"
              value={revenueAvailable ? formatMonthlyCurrency(roadmapIncomeCents) ?? '$0/mo' : 'Unavailable'}
              detail={creatorPassIncome
                ? `Listed-price run rate after ${creatorPassIncome.estimatedTaxPercent}% estimated tax and a ${creatorPassIncome.operatingReservePercent}% post-tax reserve.`
                : 'Waiting for the current Creator Pass subscription summary.'}
              icon={<DollarSign className="h-3.5 w-3.5" />}
              emphasis
            />
            <FinancialMetric
              label="Gross Creator Pass MRR"
              value={revenueAvailable ? formatMonthlyCurrency(creatorPassIncome?.grossMonthlyRevenueCents ?? 0) ?? '$0/mo' : 'Unavailable'}
              detail={revenueAvailable && creatorPassIncome
                ? `${creatorPassIncome.activeSubscriberCount} active Creator Pass subscription${creatorPassIncome.activeSubscriberCount === 1 ? '' : 's'} at current listed prices; trials and support excluded.`
                : 'Current funding progress is temporarily unavailable.'}
              icon={<Target className="h-3.5 w-3.5" />}
            />
            <FinancialMetric
              label="Planning deductions"
              value={revenueAvailable ? `-${formatMonthlyCurrency(totalDeductionsCents) ?? '$0/mo'}` : 'Unavailable'}
              detail="Estimated income tax plus the requested operating reserve; this is planning, not filed tax accounting."
              icon={<Target className="h-3.5 w-3.5" />}
            />
            <FinancialMetric
              label={!roadmapAvailable ? 'Expense roadmap' : nextFundingCheckpoint ? 'Next planning gap' : 'Planning comparison'}
              value={!roadmapAvailable || !revenueAvailable
                ? 'Unavailable'
                : nextFundingCheckpoint
                  ? formatMonthlyCurrency(nextFundingGapCents) ?? '$0/mo'
                  : 'No planning gap'}
              detail={roadmapAvailable
                ? `Recorded checkpoints total ${formatMonthlyCurrency(fullRoadmapMonthlyCostCents) ?? '$0/mo'}, with a ${formatMonthlyCurrency(fullRoadmapRequiredIncomeCents) ?? '$0/mo'} post-deduction income planning target at the ${ROADMAP_OPERATING_COST_COVERAGE_MULTIPLIER}× rule.`
                : 'Waiting for the verified expense roadmap.'}
              icon={<DollarSign className="h-3.5 w-3.5" />}
            />
          </div>}
          <p className="mb-4 text-xs leading-5 text-[var(--cf-text-subtle)]" hidden={isLoading}>
            {roadmapAvailable ? `Recorded current recurring costs: ${formatMonthlyCurrency(currentCostCents) ?? '$0/mo'}; planned costs: ${formatMonthlyCurrency(plannedCostCents) ?? '$0/mo'}. ${unclassifiedCosts} cost checkpoint${unclassifiedCosts === 1 ? ' is' : 's are'} not counted in either total because no cost status is set yet.` : 'Recorded cost classifications are temporarily unavailable.'}
          </p>
          <p className="mb-4 text-xs leading-5 text-[var(--cf-text-subtle)]">
            Revenue figures are planning estimates from active Creator Pass subscriptions at their listed recurring prices. The target compares that estimate with {ROADMAP_OPERATING_COST_COVERAGE_MULTIPLIER}× recorded checkpoint costs; it does not establish actual expenses or that income paid for them. Figures do not deduct Stripe fees, discounts, credits, or refunds.
          </p>
          <div className="relative border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-4 md:p-5">
            <HorizontalTimeline
              items={timelineCheckpoints}
              isLoading={isLoading}
              isContributor={isContributor}
              isOwner={isOwner}
              canEditDetails={canEditRoadmap}
              isSignedIn={isSignedIn}
              isSaving={isSaving}
              onDelete={deleteItem}
              onVote={saveVote}
              onStatusChange={updateRoadmapStatus}
              onDetailsSaved={onDetailsSaved}
            />
          </div>
        </div>

        <RoadmapContributorControls
          form={devForm}
          isContributor={isContributor}
          isOwner={isOwner}
          isSaving={isSaving}
          onChange={setDevForm}
          onSubmit={submitContributorItem}
        />
      </div>
    </section>
  );
}
