"use client";

import { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT } from '@/features/project/client/persistence-workspace';
import { loadPipelineEngagement, notifyPipelineEngagementChanged, PIPELINE_ENGAGEMENT_CHANGED, submitPipelineHeart } from '../client/engagementRequests';
import type { PipelineEngagement } from '../lib/pipelineEngagement';
import styles from './PipelineHeartButton.module.css';

export interface PipelineHeartButtonProps {
  /** Name of the work, used in the accessible label. */
  name: string;
  hearted: boolean;
  /** Undefined while the count is loading or unavailable. */
  count?: number;
  /** The count could not be read; shown as a dash rather than a fake zero. */
  unavailable?: boolean;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  className?: string;
  /** Compact suits dense editor pickers; the default suits Library tiles and starters. */
  size?: 'default' | 'compact';
  onClick: () => void;
}

/** The one heart look for Pipeline work: a small pill that sits on the work's picture. */
export function PipelineHeartButton({ name, hearted, count, unavailable, disabled, busy, title, className, size = 'default', onClick }: PipelineHeartButtonProps) {
  const classes = [styles.heart, size === 'compact' ? styles.compact : null, className].filter(Boolean).join(' ');
  return <button
    type="button"
    className={classes}
    aria-pressed={hearted}
    aria-busy={busy || undefined}
    aria-label={`${hearted ? 'Remove heart from' : 'Heart'} ${name}`}
    data-active={hearted}
    disabled={disabled}
    title={title}
    onClick={(event) => { event.stopPropagation(); onClick(); }}
    onDoubleClick={(event) => event.stopPropagation()}
  >
    <Heart aria-hidden="true" />
    <span aria-hidden="true">{count !== undefined ? count : unavailable ? '–' : '…'}</span>
  </button>;
}

type HeartRead = { id: string; value?: Pick<PipelineEngagement, 'lineageId' | 'heart' | 'heartIssue'>; error?: string };

/**
 * Heart toggle for one exact Pipeline submission. It reads the native engagement
 * projection and writes through the same lineage heart request as the source
 * reactions panel; an uncertain write is never replayed and blocks the heart
 * until an exact readback confirms the current state.
 */
export function PipelineHeartToggle({ submissionId, name, className, size }: { submissionId: string; name: string; className?: string; size?: 'default' | 'compact' }) {
  const { toast } = useToast();
  const currentId = useRef(submissionId);
  const readEpoch = useRef(0);
  const uncertainLineage = useRef<string | null>(null);
  if (currentId.current !== submissionId) { currentId.current = submissionId; uncertainLineage.current = null; }
  const [read, setRead] = useState<HeartRead | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const epoch = ++readEpoch.current;
    setRead(previous => previous?.id === submissionId ? { ...previous, error: undefined } : null);
    const expected = uncertainLineage.current ? { lineageId: uncertainLineage.current, requireHeart: true } : undefined;
    void loadPipelineEngagement(submissionId, expected).then(value => {
      if (cancelled || epoch !== readEpoch.current) return;
      uncertainLineage.current = null;
      setRead({ id: submissionId, value: { lineageId: value.lineageId, heart: value.heart, heartIssue: value.heartIssue } });
      setUnconfirmed(previous => previous === value.lineageId ? null : previous);
    }).catch(error => {
      if (cancelled || epoch !== readEpoch.current) return;
      setRead(previous => ({ id: submissionId, ...(previous?.id === submissionId && previous.value ? { value: previous.value } : {}), error: error instanceof Error ? error.message : 'Hearts are unavailable right now.' }));
    });
    return () => { cancelled = true; };
  }, [submissionId, refresh]);

  useEffect(() => {
    const reload = () => { ++readEpoch.current; setRefresh(value => value + 1); };
    const resetScope = () => { uncertainLineage.current = null; setRead(null); setUnconfirmed(null); reload(); };
    window.addEventListener(PIPELINE_ENGAGEMENT_CHANGED, reload);
    window.addEventListener('focus', reload);
    window.addEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, resetScope);
    return () => {
      window.removeEventListener(PIPELINE_ENGAGEMENT_CHANGED, reload);
      window.removeEventListener('focus', reload);
      window.removeEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, resetScope);
    };
  }, []);

  const value = read?.id === submissionId ? read.value : undefined;
  const issue = read?.id === submissionId ? read.error : undefined;
  const lineageId = value?.lineageId ?? null;
  const heart = value?.heart ?? null;
  const isUnconfirmed = Boolean(lineageId && unconfirmed === lineageId);

  const toggle = async () => {
    if (busy) return;
    if (!value) { if (issue) setRefresh(current => current + 1); return; }
    if (value.heartIssue || !heart || !lineageId) {
      toast({ title: 'Heart not available', description: value.heartIssue ?? 'Hearts are unavailable for this work.' });
      return;
    }
    if (isUnconfirmed) { setRefresh(current => current + 1); return; }
    const desired = !heart.hearted;
    ++readEpoch.current; // A read started before this write cannot settle its outcome.
    setBusy(true);
    try {
      const result = await submitPipelineHeart(lineageId, desired);
      if (currentId.current !== submissionId) return;
      if (result.outcome === 'rejected') { toast({ title: 'Heart was not saved', description: result.message, variant: 'destructive' }); setRefresh(current => current + 1); return; }
      if (result.outcome === 'uncertain') {
        uncertainLineage.current = lineageId;
        setUnconfirmed(lineageId);
        toast({ title: 'Heart not confirmed yet', description: 'Checking the current heart before you try again. Nothing was sent twice.' });
        setRefresh(current => current + 1);
        return;
      }
      // The validated native receipt is the current heart authority.
      const { count, hearted } = result.metric;
      setRead(previous => previous?.id === submissionId && previous.value?.lineageId === lineageId
        ? { ...previous, value: { ...previous.value, heart: { count, hearted } } } : previous);
      notifyPipelineEngagementChanged();
    } finally { setBusy(false); }
  };

  // A lineage without hearts shows no heart rather than a misleading zero.
  if (value && !heart) return null;
  const title = !value ? (issue ? `${issue} Select to try again.` : 'Loading hearts')
    : value.heartIssue ?? (isUnconfirmed ? 'Checking the current heart. Select to check again.' : heart?.hearted ? 'Remove your heart' : 'Heart this');
  return <PipelineHeartButton
    name={name}
    size={size}
    hearted={heart?.hearted ?? false}
    count={heart?.count}
    unavailable={!value && Boolean(issue)}
    busy={busy || (!value && !issue)}
    disabled={busy}
    title={title}
    className={className}
    onClick={() => { void toggle(); }}
  />;
}
