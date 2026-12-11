"use client";

import { useEffect, useRef, useState } from 'react';
import { Heart, ThumbsDown, ThumbsUp } from 'lucide-react';
import { loadPipelineEngagement, submitPipelineVote, submitPipelineHeart, notifyPipelineEngagementChanged, PIPELINE_ENGAGEMENT_CHANGED } from '../client/engagementRequests';
import { loadCardForgeStudioAssets, loadCardForgeStudioBootstrap } from '../client/catalog';
import { PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT } from '@/features/project/client/persistence-workspace';
import type { TCGCardTemplate, AppearanceStylePreset, CardAssetOption } from '@/domain/templates';
import type { PipelineEngagement } from '../lib/pipelineEngagement';
import { PipelineHeartToggle } from './PipelineHeartButton';

export function PipelineSourceFeedback({ submissionId }: { submissionId: string }) {
  const currentId = useRef(submissionId);
  const readEpoch = useRef(0);
  const uncertainLineage = useRef<string | null>(null);
  const uncertainHeart = useRef(false);
  if (currentId.current !== submissionId) { currentId.current = submissionId; uncertainLineage.current = null; uncertainHeart.current = false; }
  const [read, setRead] = useState<{ id: string; value?: PipelineEngagement; error?: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mutationIssue, setMutationIssue] = useState<string | null>(null);
  const [unconfirmedVote, setUnconfirmedVote] = useState<string | null>(null);
  const [unconfirmedHeart, setUnconfirmedHeart] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const epoch = ++readEpoch.current;
    setRead(previous => previous?.id === submissionId ? { ...previous, error: undefined } : null);
    void loadPipelineEngagement(submissionId, uncertainLineage.current ? { lineageId: uncertainLineage.current, requireHeart: uncertainHeart.current } : undefined).then(value => {
      if (!cancelled && epoch === readEpoch.current) { uncertainLineage.current = null; uncertainHeart.current = false; setRead({ id: submissionId, value }); setUnconfirmedVote(null); setUnconfirmedHeart(previous => previous === value.lineageId ? null : previous); }
    })
      .catch(error => { if (!cancelled && epoch === readEpoch.current) setRead(previous => ({ id: submissionId,
        ...(previous?.id === submissionId && (!(error && typeof error === 'object' && 'status' in error) || Number(error.status) >= 500) ? { value: previous.value } : {}),
        error: error instanceof Error ? error.message : 'Pipeline source reactions are unavailable.' })); });
    return () => { cancelled = true; };
  }, [submissionId, refresh]);
  useEffect(() => {
    const reload = () => { ++readEpoch.current; setRefresh(value => value + 1); };
    const resetScope = () => { uncertainLineage.current = null; uncertainHeart.current = false; setRead(null); setMutationIssue(null); setUnconfirmedVote(null); setUnconfirmedHeart(null); reload(); };
    window.addEventListener(PIPELINE_ENGAGEMENT_CHANGED, reload);
    window.addEventListener('focus', reload);
    window.addEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, resetScope);
    return () => { window.removeEventListener(PIPELINE_ENGAGEMENT_CHANGED, reload); window.removeEventListener('focus', reload); window.removeEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, resetScope); };
  }, []);
  const value = read?.id === submissionId ? read.value : undefined;
  const issue = read?.id === submissionId ? read.error : undefined;
  const mutate = async (voteValue?: 'positive' | 'negative') => {
    if (!value || busy || (voteValue && unconfirmedVote === submissionId) || (!voteValue && (unconfirmedHeart === value.lineageId || !value.lineageId || !value.heart))) return;
    const lineageId = value.lineageId;
    const desiredHeart = value.heart ? !value.heart.hearted : false;
    ++readEpoch.current; // A read started before this mutation cannot settle its outcome.
    setBusy(true); setMutationIssue(null);
    let rejected = false;
    let committed = false;
    try {
      const result = voteValue ? await submitPipelineVote(submissionId, voteValue) : await submitPipelineHeart(lineageId!, desiredHeart);
      if (result.outcome === 'rejected') { rejected = true; throw new Error(result.message); }
      if (result.outcome === 'uncertain') throw new Error('The reaction outcome is unconfirmed.');
      const receipt = result.receipt;
      committed = true;
      if (currentId.current !== submissionId) return;
      if (voteValue) {
        // A vote receipt confirms the write but has no current vote/count projection.
        // Keep vote actions blocked until an exact post-write read succeeds.
        setUnconfirmedVote(submissionId);
        if (lineageId) uncertainLineage.current = lineageId;
      } else if ('metric' in result) {
        // The validated native receipt is the current heart authority even when
        // an optional engagement refresh is delayed or unavailable.
        const { count, hearted } = result.metric;
        setRead(previous => previous?.id === submissionId && previous.value?.lineageId === lineageId
          ? { ...previous, value: { ...previous.value, heart: { count, hearted } } } : previous);
      }
      notifyPipelineEngagementChanged();
      if (receipt.warnings.length) setMutationIssue(`${voteValue ? 'Vote' : 'Heart'} committed; refresh is incomplete. Read current source reactions before further action.`);
    } catch (error) {
      if (currentId.current !== submissionId) return;
      if (!rejected && !committed && lineageId) { uncertainLineage.current = lineageId; if (!voteValue) uncertainHeart.current = true; }
      if (voteValue && !rejected && !committed) setUnconfirmedVote(submissionId);
      if (!voteValue && !rejected && !committed && lineageId) setUnconfirmedHeart(lineageId);
      setMutationIssue(committed ? `${voteValue ? 'Vote' : 'Heart'} committed; local refresh is incomplete.` : rejected && error instanceof Error ? error.message : `${voteValue ? 'Vote' : 'Heart'} outcome is unconfirmed. Read exact reactions before a new explicit action; no request was replayed.`);
      // Native rejection/uncertainty may reflect changed lifecycle or account access.
      setRefresh(current => current + 1);
    } finally { setBusy(false); }
  };
  return <section className="space-y-1 rounded border border-[var(--cf-border-subtle)] p-2 text-xs" aria-label="Pipeline source feedback">
    {value ? <>
      <p>Original Pipeline source: <strong>{value.name}</strong> · revision {value.revisionNumber ?? 'unassigned'}</p>
      {!value.voteIssue ? <p>Your like or dislike follows you to whichever revision of this item you vote on.</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || unconfirmedVote === submissionId || Boolean(value.voteIssue)} title={value.voteIssue ?? 'Like this exact original revision'} aria-pressed={value.currentUserVote === 'positive'} onClick={() => void mutate('positive')} className="inline-flex min-h-9 items-center gap-1 rounded border px-2 aria-pressed:bg-[var(--cf-accent-soft)] aria-pressed:text-[var(--cf-accent-text)] disabled:cursor-not-allowed disabled:opacity-50"><ThumbsUp className="h-3 w-3" aria-hidden="true" />Like {value.positiveVotes}</button>
        <button type="button" disabled={busy || unconfirmedVote === submissionId || Boolean(value.voteIssue)} title={value.voteIssue ?? 'Dislike this exact original revision'} aria-pressed={value.currentUserVote === 'negative'} onClick={() => void mutate('negative')} className="inline-flex min-h-9 items-center gap-1 rounded border px-2 aria-pressed:bg-[var(--cf-accent-soft)] aria-pressed:text-[var(--cf-accent-text)] disabled:cursor-not-allowed disabled:opacity-50"><ThumbsDown className="h-3 w-3" aria-hidden="true" />Dislike {value.negativeVotes}</button>
        <button type="button" disabled={busy || unconfirmedHeart === value.lineageId || Boolean(value.heartIssue)} title={value.heartIssue ?? 'Heart this source lineage'} aria-pressed={value.heart?.hearted ?? false} onClick={() => void mutate()} className="inline-flex min-h-9 items-center gap-1 rounded border px-2 aria-pressed:bg-[var(--cf-accent-soft)] aria-pressed:text-[var(--cf-accent-text)] disabled:cursor-not-allowed disabled:opacity-50"><Heart className="h-3 w-3" aria-hidden="true" />Heart {value.heart?.count ?? 'unavailable'}</button>
      </div>
      {value.voteIssue ? <p>{value.voteIssue}</p> : null}{value.heartIssue ? <p>{value.heartIssue}</p> : null}
    </> : <p role="status">{issue ?? 'Loading exact Pipeline source…'}</p>}
    {mutationIssue ? <p role="alert">{mutationIssue}</p> : null}
    {value && issue ? <p role="alert">{issue}</p> : null}
    {issue || mutationIssue ? <button type="button" className="underline" disabled={busy} onClick={() => setRefresh(current => current + 1)}>Refresh source reactions</button> : null}
  </section>;
}

type PublishedSourceInput = { registryAssetId?: string; fontValue?: string; template?: TCGCardTemplate; style?: AppearanceStylePreset };
type PublishedSourceResolution = { key: string; submissionId: string | null; error?: string };

/** Resolve only the pointer captured with the Studio bootstrap, never today's latest revision. */
function usePublishedSubmission({ registryAssetId, fontValue, template, style }: PublishedSourceInput): PublishedSourceResolution | null {
  const revisionId = template?.templateRevisionId;
  const revisionNumber = template?.templateRevision;
  const isTemplate = Boolean(template);
  const styleFingerprint = style ? JSON.stringify(style) : null;
  const sourceKey = JSON.stringify([registryAssetId, fontValue, isTemplate, revisionId, revisionNumber, styleFingerprint]);
  const [source, setSource] = useState<PublishedSourceResolution | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadCardForgeStudioBootstrap().then(bootstrap => {
      if (!Array.isArray(bootstrap.pipeline)) {
        if (!cancelled) setSource({ key: sourceKey, submissionId: null, error: 'Published source reactions are unavailable. The catalog source information is incomplete.' });
        return;
      }
      const exactTemplate = !isTemplate || bootstrap.templates.defaults.some(candidate => candidate.id === registryAssetId && candidate.templateRevisionId === revisionId && candidate.templateRevision === revisionNumber);
      const exactStyle = !styleFingerprint || bootstrap.styles.styles.some(candidate => candidate.id === registryAssetId && JSON.stringify(candidate) === styleFingerprint);
      // Runtime Font values are lossy; only the explicit observation may bind a raw asset.
      const matches = bootstrap.pipeline.filter(item => fontValue ? item.fontValue === fontValue : item.assetId === registryAssetId);
      if (!cancelled) setSource({ key: sourceKey, submissionId: exactTemplate && exactStyle && matches.length === 1 ? matches[0].submissionId : null });
    }).catch(() => { if (!cancelled) setSource({ key: sourceKey, submissionId: null, error: 'Published source reactions are unavailable.' }); });
    return () => { cancelled = true; };
  }, [registryAssetId, fontValue, sourceKey, isTemplate, revisionId, revisionNumber, styleFingerprint]);
  return source?.key === sourceKey ? source : null;
}

export function PublishedSourceFeedback(props: PublishedSourceInput) {
  const source = usePublishedSubmission(props);
  if (!source) return <p className="text-xs">Loading Pipeline source…</p>;
  return source.submissionId ? <PipelineSourceFeedback key={source.submissionId} submissionId={source.submissionId} /> : <p className="text-xs">{source.error ?? 'No exact governed Pipeline source is available for this resource.'}</p>;
}

/** Only a resource object from the existing discovery observation may carry its source pin.
 * Authored/saved lookalikes keep ordinary picture behavior without gaining source authority. */
export function DiscoveredAssetSourceFeedback({ asset }: { asset: CardAssetOption }) {
  const [observation, setObservation] = useState<{ asset: CardAssetOption; submissionId: string | null; error?: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadCardForgeStudioAssets().then(payload => {
      const discovered = Object.values(payload.assets).some(assets => assets.some(candidate => candidate === asset));
      if (!cancelled) setObservation({ asset, submissionId: discovered ? asset.publishedSubmissionId ?? null : null });
    }).catch(() => { if (!cancelled) setObservation({ asset, submissionId: null, error: 'Pipeline source observation is unavailable.' }); });
    return () => { cancelled = true; };
  }, [asset]);
  if (observation?.asset !== asset) return <p className="text-xs">Loading Pipeline source…</p>;
  return observation.submissionId ? <PipelineSourceFeedback key={observation.submissionId} submissionId={observation.submissionId} /> : <p className="text-xs">{observation.error ?? 'No exact governed Pipeline source is available for this resource.'}</p>;
}

function ResolvedSourceHeart({ registryAssetId, template, style, name, className, size }: { registryAssetId: string; template?: TCGCardTemplate; style?: AppearanceStylePreset; name: string; className?: string; size?: 'default' | 'compact' }) {
  const source = usePublishedSubmission({ registryAssetId, template, style });
  return source?.submissionId ? <PipelineHeartToggle key={source.submissionId} submissionId={source.submissionId} name={name} className={className} size={size} /> : null;
}

/** The lineage Heart for a picker item, shown only when the item resolves to one exact governed Pipeline source. */
export function PipelineSourceHeart({ registryAssetId, submissionId, template, style, name, className, size = 'compact' }: { registryAssetId?: string; submissionId?: string | null; template?: TCGCardTemplate; style?: AppearanceStylePreset; name: string; className?: string; size?: 'default' | 'compact' }) {
  if (submissionId) return <PipelineHeartToggle key={submissionId} submissionId={submissionId} name={name} className={className} size={size} />;
  if (!registryAssetId) return null;
  return <ResolvedSourceHeart registryAssetId={registryAssetId} template={template} style={style} name={name} className={className} size={size} />;
}
