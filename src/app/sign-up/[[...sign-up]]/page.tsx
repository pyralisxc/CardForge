import { SignUp } from '@clerk/nextjs';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';

import { PlanChoiceGrid } from '@/features/mcp-usage/client/plans';
import {
  applyProductAccessPricePresentation,
  getMcpAllowances,
} from '@/features/mcp-usage/server';
import { getCurrentProductAccessPricePresentation } from '@/features/billing/server/productAccessPricePresentation';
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
import { cardforgeClerkAppearance } from '@/features/account/client/appearance';

export const metadata = createPageMetadata({
  title: 'Create a CardForge account',
  description: 'Create your CardForge account.',
  path: '/sign-up',
  index: false,
});

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  if (!isClerkServerConfigPresent()) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
        <div className="w-full max-w-md border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] p-8 text-center shadow-2xl">
          <h1 className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">Account creation is unavailable</h1>
          <p className="mt-3 text-base leading-7 text-[var(--cf-text-muted)]">
            CardForge account sign-up has not been configured for this environment.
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
  const [basePlans, productAccessPrices, contentBlocks] = await Promise.all([
    getMcpAllowances(),
    getCurrentProductAccessPricePresentation(),
    // Sign-up must stay usable when Owner copy cannot be read, so fall back to the compiled defaults.
    getCachedAllSiteContentBlocks().catch((error: unknown) => {
      unstable_rethrow(error);
      console.error('Unable to load sign-up page copy; using compiled defaults.', error);
      return [];
    }),
  ]);
  const content = createSiteContentMap(contentBlocks);
  const plans = applyProductAccessPricePresentation(basePlans, productAccessPrices);
  const selectedPlanKey = (() => {
    const intent = new URL(fallbackRedirectUrl, 'https://cardforge.local').searchParams.get('intent');
    return intent === 'creator' || intent === 'designer' ? intent : null;
  })();
  const selectedPlan = plans.find((plan) => plan.planKey === selectedPlanKey);

  return (
    <main className="min-h-screen bg-[var(--cf-canvas)] px-5 py-10 text-[var(--cf-text)]">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link href="/" className="font-[var(--font-cardforge-spectral)] text-2xl font-semibold text-[var(--cf-text)]">CardForge</Link>
          {openingDriveFile ? null : <Link href="/account" prefetch={false} className="inline-flex min-h-11 items-center border border-[var(--cf-border-strong)] px-5 font-bold text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)]" data-site-content-slug="auth.sign-up.guest-action">{content['auth.sign-up.guest-action']}</Link>}
        </div>
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]">
          <div className="max-w-2xl pt-2">
            <p data-site-content-slug="auth.sign-up.eyebrow" className="text-sm font-semibold uppercase tracking-[0.16em] text-[var(--cf-accent)]">{content['auth.sign-up.eyebrow']}</p>
            <h1 data-site-content-slug="auth.sign-up.heading" className="mt-2 font-[var(--font-cardforge-spectral)] text-4xl font-semibold text-[var(--cf-text-strong)] md:text-5xl">{content['auth.sign-up.heading']}</h1>
            <p data-site-content-slug="auth.sign-up.body" className="mt-4 max-w-xl text-base leading-7 text-[var(--cf-text-muted)]">{content['auth.sign-up.body']}</p>
            {openingDriveFile ? <p className="mt-4 max-w-xl text-base font-semibold leading-7 text-[var(--cf-text)]">{DRIVE_OPEN_SIGN_IN_LINE}</p> : null}
          </div>
          <div id="create-account" className="grid justify-items-center">
            {selectedPlan ? (
              <div className="mb-4 w-full max-w-md border border-[var(--cf-border-strong)] bg-[var(--cf-surface-raised)] p-4 text-left">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cf-accent)]">Selected plan</p>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-[var(--font-cardforge-spectral)] text-2xl font-semibold text-[var(--cf-text-strong)]">{selectedPlan.displayName}</p>
                  <p className="font-semibold text-[var(--cf-accent-text)]">{selectedPlan.priceLabel} <span className="text-xs font-normal text-[var(--cf-text-subtle)]">{selectedPlan.priceNote}</span></p>
                </div>
                <p data-site-content-slug="auth.sign-up.selected-plan-note" className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">{content['auth.sign-up.selected-plan-note']}</p>
              </div>
            ) : null}
            <SignUp
              appearance={cardforgeClerkAppearance}
              fallbackRedirectUrl={fallbackRedirectUrl}
              signInFallbackRedirectUrl={fallbackRedirectUrl}
              signInUrl={createAuthRouteHref('/sign-in', fallbackRedirectUrl)}
            />
          </div>
        </div>
        {/* Plan links start a fresh sign-up and would drop the Drive file, so they wait until it's open. */}
        {openingDriveFile ? null : <section aria-labelledby="signup-plans-heading" className="mt-12 border-t border-[var(--cf-border)] pt-10">
          <p data-site-content-slug="auth.sign-up.plans.eyebrow" className="text-sm font-semibold uppercase tracking-[0.16em] text-[var(--cf-accent)]">{content['auth.sign-up.plans.eyebrow']}</p>
          <h2 data-site-content-slug="auth.sign-up.plans.heading" id="signup-plans-heading" className="mt-2 font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)] md:text-4xl">{content['auth.sign-up.plans.heading']}</h2>
          <p data-site-content-slug="auth.sign-up.plans.body" className="mt-3 mb-6 max-w-3xl text-base leading-7 text-[var(--cf-text-muted)]">{content['auth.sign-up.plans.body']}</p>
          <PlanChoiceGrid
            plans={plans}
            creatorHref="/sign-up?redirect_url=%2Faccount%3Fintent%3Dcreator%23account-and-billing#create-account"
            designerHref="/sign-up?redirect_url=%2Faccount%3Fintent%3Ddesigner%23account-and-billing#create-account"
            featuredPlanKey={selectedPlanKey ?? undefined}
            limitsNote={{ text: content['plans.beta.limits-note'], siteContentSlug: 'plans.beta.limits-note' }}
          />
        </section>}
      </div>
    </main>
  );
}