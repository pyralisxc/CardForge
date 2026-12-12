import { Suspense, type ComponentProps, type ReactNode } from 'react';

import { ContributorPublicAuthSlot } from '@/features/contributor-access/server';
import { PublicSiteShell } from '@/features/public-site/components/PublicSiteShell';
import { getCachedPublicSiteConfiguration } from '@/features/public-site/server/publicSiteConfigurationCache';
import { isClerkServerConfigPresent } from '@/infrastructure/auth/clerk';

type ConfiguredPublicSiteShellProps = Omit<ComponentProps<typeof PublicSiteShell>, 'siteConfiguration'> & { ownerControls?: ReactNode };

/** Every configured public page gets the account control by default, so Sign in never drops off a page. */
export async function ConfiguredPublicSiteShell({ ownerControls, accountSlot, ...props }: ConfiguredPublicSiteShellProps) {
  const siteConfiguration = await getCachedPublicSiteConfiguration();
  const resolvedAccountSlot = accountSlot ?? (isClerkServerConfigPresent() ? <ContributorPublicAuthSlot /> : undefined);
  return <PublicSiteShell {...props} accountSlot={resolvedAccountSlot} siteConfiguration={siteConfiguration}>
    {props.children}
    <Suspense fallback={null}>
      {ownerControls}
    </Suspense>
  </PublicSiteShell>;
}
