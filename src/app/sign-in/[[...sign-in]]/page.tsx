import { SignIn } from '@clerk/nextjs';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';

import {
  createAuthRouteHref,
  getSafeLocalReturnPath,
  isClerkServerConfigPresent,
} from '@/infrastructure/auth/clerk';
import {
  createSiteContentMap,
  getCachedAllSiteContentBlocks,
} from '@/features/public-site/server';
import { DRIVE_OPEN_SIGN_IN_LINE, isDriveOpenReturnPath } from '@/features/project/server';
import { createPageMetadata } from '@/shared/siteMetadata';
import { cardforgeClerkAuthPageAppearance } from '@/features/account/client/appearance';

export const metadata = createPageMetadata({
  title: 'Sign in to CardForge',
  description: 'Sign in to your CardForge account.',
  path: '/sign-in',
  index: false,
});

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  if (!isClerkServerConfigPresent()) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
        <div className="w-full max-w-md border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] p-8 text-center shadow-2xl">
          <h1 className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">Account sign-in is unavailable</h1>
          <p className="mt-3 text-base leading-7 text-[var(--cf-text-muted)]">
            CardForge account sign-in has not been configured for this environment.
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

  const params = await searchParams;
  const fallbackRedirectUrl = getSafeLocalReturnPath(params.redirect_url);
  // Arriving from Drive's "Open with": say why, and hide guest, which can't open a Drive file.
  const openingDriveFile = isDriveOpenReturnPath(fallbackRedirectUrl);
  // Sign-in must stay usable when Owner copy cannot be read, so fall back to the compiled defaults.
  const content = createSiteContentMap(await getCachedAllSiteContentBlocks().catch((error: unknown) => {
    unstable_rethrow(error);
    console.error('Unable to load sign-in page copy; using compiled defaults.', error);
    return [];
  }));

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
      <div className="grid max-w-md justify-items-center gap-6 text-center">
        <Link href="/" className="inline-flex items-center gap-3 font-[var(--font-cardforge-spectral)] text-2xl font-semibold text-[var(--cf-text)]">
          <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden border border-[var(--cf-border)] bg-[var(--cf-surface-raised)]">
            <img src="/brand/cardforge-studio/brand-mark.svg" alt="" className="h-full w-full object-contain p-1.5" />
          </span>
          CardForge
        </Link>
        <div>
          <h1 data-site-content-slug="auth.sign-in.heading" className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">{content['auth.sign-in.heading']}</h1>
          <p data-site-content-slug="auth.sign-in.body" className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">{content['auth.sign-in.body']}</p>
          {openingDriveFile ? <p className="mt-2 text-sm font-semibold leading-6 text-[var(--cf-text)]">{DRIVE_OPEN_SIGN_IN_LINE}</p> : null}
        </div>
        <SignIn
          appearance={cardforgeClerkAuthPageAppearance}
          fallbackRedirectUrl={fallbackRedirectUrl}
          signUpFallbackRedirectUrl={fallbackRedirectUrl}
          signUpUrl={createAuthRouteHref('/sign-up', fallbackRedirectUrl)}
        />
        {openingDriveFile ? null : <Link data-site-content-slug="auth.sign-in.guest-action" href="/account" prefetch={false} className="inline-flex min-h-11 items-center border border-[var(--cf-border-strong)] px-5 font-bold text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)]">{content['auth.sign-in.guest-action']}</Link>}
      </div>
    </main>
  );
}
