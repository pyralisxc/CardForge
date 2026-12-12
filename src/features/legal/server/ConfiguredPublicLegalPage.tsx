import type { ComponentProps } from 'react';

import { CardForgeAppProviders } from '@/features/app-shell/server';
import { ContributorPublicAuthSlot } from '@/features/contributor-access/server';
import { isClerkServerConfigPresent } from '@/infrastructure/auth/clerk';
import { PublicLegalPage } from '../components/PublicLegalPage';

export function ConfiguredPublicLegalPage(props: ComponentProps<typeof PublicLegalPage>) {
  const accountSlot = props.accountSlot ?? (isClerkServerConfigPresent() ? <ContributorPublicAuthSlot /> : undefined);
  return (
    <CardForgeAppProviders>
      <PublicLegalPage {...props} accountSlot={accountSlot} />
    </CardForgeAppProviders>
  );
}
