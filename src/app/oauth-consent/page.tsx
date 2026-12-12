import { Suspense } from 'react';

import { OAuthConsentAccountChoice } from '@/features/account/client';
import { createPageMetadata } from '@/shared/siteMetadata';

export const metadata = createPageMetadata({
  title: 'Connect an assistant to CardForge',
  description: 'Choose which CardForge account an assistant connection uses.',
  path: '/oauth-consent',
  index: false,
});

export default function OAuthConsentPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
      <div className="grid w-full max-w-md justify-items-center gap-6 text-center">
        <h1 className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">Connect to CardForge</h1>
        <Suspense fallback={<p className="text-sm text-[var(--cf-text-muted)]" role="status">Checking your CardForge account…</p>}>
          <OAuthConsentAccountChoice />
        </Suspense>
      </div>
    </main>
  );
}
