"use client";

import { OAuthConsent, useClerk, useUser } from '@clerk/nextjs';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { createAuthRouteHref } from '@/infrastructure/auth/clerk';
import { useSafeCurrentReturnPath } from '@/infrastructure/auth/useSafeCurrentReturnPath';

import { cardforgeClerkAppearance } from '../lib/clerkAppearance';

/** Where "use a different account" sends the person: sign in, then back to this same consent request. */
export const createConsentAccountSwitchHref = (consentReturnPath: string): string => (
  createAuthRouteHref('/sign-in', consentReturnPath, '/oauth-consent')
);

/**
 * CardForge's OAuth consent step for assistant connections (Studio, Contributor
 * and Owner plugins). Clerk owns the authorization decision; CardForge adds a
 * visible account check so a connection never silently uses whichever account
 * this browser already had signed in.
 */
export function OAuthConsentAccountChoice() {
  const { isLoaded, isSignedIn, user } = useUser();
  const clerk = useClerk();
  const returnPath = useSafeCurrentReturnPath('/oauth-consent');
  const switchHref = createConsentAccountSwitchHref(returnPath);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (isLoaded && !isSignedIn) window.location.assign(switchHref);
  }, [isLoaded, isSignedIn, switchHref]);

  if (!isLoaded || !isSignedIn || !user) {
    return <p className="text-sm text-[var(--cf-text-muted)]" role="status">Checking your CardForge account…</p>;
  }

  const email = user.primaryEmailAddress?.emailAddress ?? user.username ?? 'your CardForge account';

  return (
    <div className="grid w-full justify-items-center gap-5">
      <section
        aria-label="Account for this connection"
        className="grid w-full gap-3 border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] p-4 text-left"
      >
        <p className="text-sm leading-6 text-[var(--cf-text)]">
          Signed in as <strong className="text-[var(--cf-text-strong)]">{email}</strong>. Continue below to connect this account, or use a different account.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={switching}
          onClick={() => {
            setSwitching(true);
            void clerk.signOut({ redirectUrl: switchHref });
          }}
        >
          {switching ? 'Signing out…' : 'Use a different account'}
        </Button>
      </section>
      <OAuthConsent appearance={cardforgeClerkAppearance} />
    </div>
  );
}
