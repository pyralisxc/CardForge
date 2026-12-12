import Link from 'next/link';
import { Suspense } from 'react';

import { OAuthConsentAccountChoice } from '@/features/account/client';
import { isClerkServerConfigPresent } from '@/infrastructure/auth/clerk';
import { createPageMetadata } from '@/shared/siteMetadata';

export const metadata = createPageMetadata({
  title: 'Connect an assistant to CardForge',
  description: 'Choose which CardForge account an assistant connection uses.',
  path: '/oauth-consent',
  index: false,
});

export default function OAuthConsentPage() {
  // Without Clerk there is no ClerkProvider (see the root layout), so the
  // consent step cannot mount its account hooks. Say so plainly instead.
  if (!isClerkServerConfigPresent()) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
        <div className="w-full max-w-md border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] p-8 text-center shadow-2xl">
          <h1 className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">Assistant connections are unavailable</h1>
          <p className="mt-3 text-base leading-7 text-[var(--cf-text-muted)]">
            CardForge account sign-in has not been configured for this environment, so assistants cannot connect here.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-11 items-center justify-center border border-[var(--cf-border-strong)] px-5 font-bold text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)]"
          >
            Return home
          </Link>
        </div>
      </main>
    );
  }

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
