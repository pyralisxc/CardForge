"use client";

import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

import { GOOGLE_DRIVE_TRUST_LINE } from '../client/googleDriveConnect';

export interface GoogleDriveLinkStepProps {
  /** What linking does here, in one line: which Drive, and why now. */
  lead: ReactNode;
  /** Google's screen, started by CardForge's connect route. */
  continueHref: string;
  /** Leave out where the step is the page's main content and there is nothing to step back to. */
  onNotNow?: () => void;
  /** False while the surrounding page can't use Drive yet. */
  enabled?: boolean;
  className?: string;
}

/**
 * The one "link this Drive" moment. Every gate that needs a Google Drive link
 * (picking Drive for a Set, Locations, adding another account, Drive's
 * "Open with") shows this before Google's screen: why, the CardForge line on
 * what it can touch, then Continue with Google or Not now.
 */
export function GoogleDriveLinkStep({ lead, continueHref, onNotNow, enabled = true, className }: GoogleDriveLinkStepProps) {
  return (
    <div className={className ?? 'grid justify-items-start gap-2 text-sm'} data-testid="google-drive-link-step">
      <p className="text-[var(--cf-text)]">{lead}</p>
      <p className="text-xs text-[var(--cf-text-muted)]">{GOOGLE_DRIVE_TRUST_LINE}</p>
      <div className="flex flex-wrap gap-2">
        {enabled
          ? <Button asChild size="sm"><a href={continueHref}>Continue with Google</a></Button>
          : <Button type="button" size="sm" disabled>Continue with Google</Button>}
        {onNotNow ? <Button type="button" size="sm" variant="ghost" onClick={onNotNow}>Not now</Button> : null}
      </div>
    </div>
  );
}
