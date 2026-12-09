"use client";

import type { ComponentProps, ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';

import { PublicAuthControls } from '@/features/account/client/auth';
import { EnvironmentShell, EnvironmentStatus } from '@/features/app-shell/client/environment';
import { WorkspaceUpdateNotices } from '@/features/project/client/ui';

type ShellProps = ComponentProps<typeof EnvironmentShell>;

export interface AccountZoneFrameProps extends Omit<ShellProps, 'brand' | 'viewportPolicy' | 'primaryScroll' | 'accountControl' | 'accountControlLabel' | 'statusContent'> {
  /** The one reserved Guide slot: every zone shows it first in the bottom rail. */
  guide: { label: string; onClick: () => void };
  /** Zone chips only. They reach the rail through here and nowhere else. */
  statusContent?: ReactNode;
  pipelineReview?: ComponentProps<typeof WorkspaceUpdateNotices>['pipelineReview'];
}

/**
 * Desk, Library and Profile are one website: same brand, contained surface, account control and
 * bottom rail. A zone supplies its own content, context band and chips; everything else lives here.
 * The Guide feature never imports the shell, so zones pass their Guide label and handler in.
 */
export function AccountZoneFrame({ guide, statusContent, pipelineReview, children, ...shell }: AccountZoneFrameProps) {
  return (
    <EnvironmentShell
      {...shell}
      brand={{ src: '/brand/cardforge-studio/brand-mark.svg', alt: 'CardForge' }}
      viewportPolicy="desk"
      primaryScroll="contained"
      accountControlLabel="Account and notifications"
      accountControl={<><WorkspaceUpdateNotices pipelineReview={pipelineReview} /><PublicAuthControls /></>}
      statusContent={<>
        <EnvironmentStatus label={guide.label} compactLabel="Guide" icon={CircleHelp} onClick={guide.onClick} title="Open the CardForge Guide" />
        {statusContent}
      </>}
    >
      {children}
    </EnvironmentShell>
  );
}
