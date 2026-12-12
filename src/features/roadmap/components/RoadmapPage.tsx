"use client";

import { useEffect, useState } from 'react';
import { useUser } from '@clerk/nextjs';
import { History } from 'lucide-react';

import { GuideStepRecorder } from '@/features/guide/client';
import { createProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { RoadmapPanel } from '@/features/roadmap/components/RoadmapPanel';
import { useAccountEntitlement } from '@/features/account/client/entitlement';
import { useSiteContent } from '@/features/public-site/client/context';
import { hasContributionScope, useContributorAccess } from '@/features/contributor-access/client';

export function RoadmapPage({
  initialAuthConfigured = false,
  supportEmail,
}: {
  initialAuthConfigured?: boolean;
  supportEmail?: string | null;
}) {
  const siteContent = useSiteContent();
  const entitlement = useAccountEntitlement({ initialAuthConfigured });
  const [clerkIdentity, setClerkIdentity] = useState({
    isLoaded: false,
    isSignedIn: entitlement.isSignedIn,
    email: entitlement.accountEmail,
  });
  const effectiveSignedIn = entitlement.authConfigured && clerkIdentity.isLoaded
    ? clerkIdentity.isSignedIn || entitlement.isSignedIn
    : entitlement.isSignedIn;
  const accountEmail = clerkIdentity.email ?? entitlement.accountEmail ?? null;
  const isContributor = entitlement.authConfigured
    && effectiveSignedIn
    && entitlement.ownerAccess.isOwner;
  const contribution = useContributorAccess({ eligible: entitlement.authorities.contributor || entitlement.ownerAccess.isOwner,
    isOwner: entitlement.ownerAccess.isOwner, readOnly: true, sessionKey: entitlement.isSignedIn ? entitlement.accountUserId : null });
  const accessError = entitlement.entitlementError
    ?? ((entitlement.authorities.contributor || entitlement.ownerAccess.isOwner) && !entitlement.accountUserId ? 'Account identity is unavailable.' : null)
    ?? contribution.error;

  return (
    <div className="min-h-screen bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <GuideStepRecorder scope={createProjectPersistenceScope({ authConfigured: entitlement.authConfigured, accountUserId: entitlement.accountUserId })} />
      {entitlement.authConfigured ? (
        <ClerkIdentityBridge onChange={setClerkIdentity} />
      ) : null}
      <section className="mx-auto max-w-7xl px-4 py-5 md:px-6">
        <div className="border border-[var(--cf-border-strong)] bg-[var(--cf-surface)] p-4 md:p-5">
          <div className="flex items-center gap-3 text-[var(--cf-accent-strong)]">
            <History className="h-5 w-5" />
            <span data-site-content-slug="roadmap.hero.eyebrow" className="text-xs font-semibold uppercase tracking-[0.18em]">{siteContent['roadmap.hero.eyebrow']}</span>
          </div>
          <h1 data-site-content-slug="roadmap.hero.headline" className="mt-3 font-[var(--public-font-display)] text-3xl font-semibold leading-tight text-[var(--cf-text-strong)] md:text-4xl">
            {siteContent['roadmap.hero.headline']}
          </h1>
          <p data-site-content-slug="roadmap.hero.body" className="mt-2 max-w-3xl text-sm leading-6 text-[var(--cf-text-muted)]">
            {siteContent['roadmap.hero.body']}
          </p>
        </div>
      </section>

      {accessError ? <div role="alert" className="mx-auto max-w-7xl px-4 text-sm">{accessError} <button type="button" className="underline" onClick={() => { if (entitlement.entitlementError || !entitlement.accountUserId) void entitlement.refreshEntitlement(); else contribution.retry(); }}>Retry access</button></div> : null}
      <RoadmapPanel
        isContributor={isContributor}
        isOwner={entitlement.ownerAccess.isOwner}
        canEditRoadmap={entitlement.ownerAccess.isOwner || hasContributionScope(contribution.scopes, 'roadmap.edit')}
        isSignedIn={effectiveSignedIn}
        accountEmail={accountEmail}
        supportEmail={supportEmail}
      />
    </div>
  );
}

function ClerkIdentityBridge({
  onChange,
}: {
  onChange: (identity: {
    isLoaded: boolean;
    isSignedIn: boolean;
    email: string | null;
  }) => void;
}) {
  const { isLoaded, isSignedIn, user } = useUser();

  useEffect(() => {
    onChange({
      isLoaded,
      isSignedIn: Boolean(isSignedIn),
      email: user?.primaryEmailAddress?.emailAddress ?? null,
    });
  }, [isLoaded, isSignedIn, onChange, user?.primaryEmailAddress?.emailAddress]);

  return null;
}
