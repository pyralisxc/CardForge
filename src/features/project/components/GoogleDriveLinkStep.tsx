"use client";

import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

import { GOOGLE_DRIVE_TRUST_LINE } from '../client/googleDriveConnect';

export interface GoogleDriveLinkStepProps {
  /** What linking does here, in one line: which Drive, and why now. Leave out where the surrounding dialog already says it. */
  lead?: ReactNode;
  /** The Continue button's words. */
  continueLabel?: string;
  /** One more choice between Continue and Not now, such as using another CardForge account. */
  otherAction?: ReactNode;
  /** Google's screen, started by CardForge's connect route. */
  continueHref: string;
  /** Leave out where the step is the page's main content and there is nothing to step back to. */
  onNotNow?: () => void;
  /** Stack the choices full width, for a dialog where they are the whole decision. */
  stacked?: boolean;
  /** False while the surrounding page can't use Drive yet. */
  enabled?: boolean;
  className?: string;
}

/**
 * The one "link this Drive" moment. Every gate that needs a Google Drive link
 * (picking Drive for a Set, Locations, adding another account, Drive's
 * "Open with") shows this before Google's screen: why, the CardForge line on
 * what it can touch, then Continue (or one other choice) or Not now.
 */
export function GoogleDriveLinkStep({ lead, continueLabel = 'Continue with Google', otherAction, continueHref, onNotNow, stacked = false, enabled = true, className }: GoogleDriveLinkStepProps) {
  return (
    <div className={className ?? 'grid justify-items-start gap-2 text-sm'} data-testid="google-drive-link-step">
      {lead ? <p className="text-[var(--cf-text)]">{lead}</p> : null}
      <p className="text-xs text-[var(--cf-text-muted)]">{GOOGLE_DRIVE_TRUST_LINE}</p>
      <div className={stacked ? 'grid w-full gap-2 [&>*]:w-full' : 'flex flex-wrap gap-2'}>
        {enabled
          ? <Button asChild size="sm"><a href={continueHref}>{continueLabel}</a></Button>
          : <Button type="button" size="sm" disabled>{continueLabel}</Button>}
        {otherAction}
        {onNotNow ? <Button type="button" size="sm" variant="ghost" onClick={onNotNow}>Not now</Button> : null}
      </div>
    </div>
  );
}
