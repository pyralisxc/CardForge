/**
 * Shared outcome contract for a write whose acknowledgement can be lost.
 *
 * A write that the server has proven committed stays committed even when a
 * follow-up step (notification, projection, readback) fails; those failures
 * become warnings, never "not saved". A write whose outcome could not be
 * proven is `uncertain`: the client must read the exact identity, or retry
 * only when the write is keyed so a retry cannot duplicate it.
 */
export type MutationOutcome = 'committed' | 'uncertain';

/** `read`: inspect the exact identity before acting. `retry`: replaying the same keyed request is safe. */
export type MutationNextAction = 'none' | 'read' | 'retry';

export interface MutationReceipt {
  outcome: MutationOutcome;
  committed: true | null;
  warnings: string[];
  retryable: boolean;
  nextAction: MutationNextAction;
}

export const committedReceipt = (
  warnings: string[] = [],
  nextAction: Exclude<MutationNextAction, 'retry'> = 'none',
): MutationReceipt => ({
  outcome: 'committed',
  committed: true,
  warnings: [...warnings],
  retryable: false,
  nextAction,
});

/**
 * @param keyedRetry true only when the write carries a stable identity that the
 * store and every downstream provider deduplicate, so a replay cannot create a
 * second record or side effect.
 */
export const uncertainReceipt = (
  warnings: string[],
  { keyedRetry = false }: { keyedRetry?: boolean } = {},
): MutationReceipt => ({
  outcome: 'uncertain',
  committed: null,
  warnings: [...warnings],
  retryable: keyedRetry,
  nextAction: keyedRetry ? 'retry' : 'read',
});

const OUTCOMES: readonly string[] = ['committed', 'uncertain'];
const NEXT_ACTIONS: readonly string[] = ['none', 'read', 'retry'];

export const parseMutationReceipt = (value: unknown): MutationReceipt | null => {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<Record<keyof MutationReceipt, unknown>>;
  if (typeof candidate.outcome !== 'string' || !OUTCOMES.includes(candidate.outcome)) return null;
  if (typeof candidate.nextAction !== 'string' || !NEXT_ACTIONS.includes(candidate.nextAction)) return null;
  if (typeof candidate.retryable !== 'boolean') return null;
  if (!Array.isArray(candidate.warnings) || !candidate.warnings.every((warning) => typeof warning === 'string')) return null;
  if (candidate.outcome === 'committed' ? candidate.committed !== true : candidate.committed !== null) return null;
  return {
    outcome: candidate.outcome as MutationOutcome,
    committed: candidate.committed as true | null,
    warnings: [...candidate.warnings] as string[],
    retryable: candidate.retryable,
    nextAction: candidate.nextAction as MutationNextAction,
  };
};
