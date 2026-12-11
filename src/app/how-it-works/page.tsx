import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { ContributorPublicAuthSlot } from '@/features/contributor-access/server';
import { CardForgeAppProviders } from '@/features/app-shell/server';
import { getCachedBusinessIdentity } from '@/features/business-identity/server';
import {
  ConfiguredPublicSiteShell,
  createBreadcrumbStructuredData,
  StructuredData,
} from '@/features/public-site/server';
import { createPageMetadata } from '@/shared/siteMetadata';
import { isClerkServerConfigPresent } from '@/infrastructure/auth/clerk';

export const metadata = createPageMetadata({
  title: 'How CardForge works',
  description: 'Make a card Set in four steps, see where your work is kept, and learn how plans, plugins and help fit in. No account needed to start.',
  path: '/how-it-works',
});

const STEPS = [
  ['Open the Desk', 'The Desk is your workspace. Create a Set or open one you already have. You can start without signing in.'],
  ['Design a Template', 'Choose a Template or build your own front and back layout. A Template is reused for every card in the Set.'],
  ['Generate and review', 'Add your card content, generate the Set, look through the whole run, and fix the cards that need attention.'],
  ['Export', 'Export your cards as PDF, PNG or JPEG. Tabletop Simulator sheets are a PNG layout. You can also save the Set as a .cardforge file to back it up or share it.'],
] as const;

const LOCATIONS = [
  ['This browser', 'The default. Work saves automatically in this browser. Clearing site data or switching browsers removes it, so keep a copy elsewhere.'],
  ['A folder on your computer', 'Link a folder so each Set is kept as a file you control (supported browsers).'],
  ['Google Drive', 'Connect one Google account to keep Sets in Drive and open them on other devices.'],
  ['A .cardforge file', 'Download a Set as a single file to back it up, move it, or send it to someone.'],
] as const;

const FAQ = [
  ['Do I need an account?', 'No. The Desk, Template design, generation and export work signed out. An account adds your plan and billing, and lets you use CardForge from ChatGPT or Claude.'],
  ['What happens to work I made before signing in?', 'It is brought into your account in this browser when you sign in. Work already in the account is never replaced.'],
  ['What if I forget my password?', 'If you sign in with a password, choose "Forgot password?" on the sign-in screen and we email you a code to set a new one. If you sign in with Google or Facebook, recover access through that provider.'],
  ['Can I cancel a plan?', 'Yes. Open Profile on your Desk and choose Manage or change plan to update payment, switch plans or cancel.'],
  ['Does deleting my account delete my cards?', 'No. Your browser work and downloaded files stay under your control. Contact us for an account or data deletion request.'],
] as const;

export default async function HowItWorksPage() {
  const authConfigured = isClerkServerConfigPresent();
  const businessIdentity = await getCachedBusinessIdentity();
  const section = 'border-b border-[var(--public-border)] px-5 py-10 md:px-8 md:py-12';
  const card = 'border border-[var(--public-border)] bg-[var(--public-surface)] p-5';
  const heading = 'font-[var(--public-font-display)] text-3xl font-semibold text-[var(--public-ivory)] md:text-4xl';
  const body = 'mt-2 text-base leading-7 text-[var(--public-muted-text)]';

  return (
    <CardForgeAppProviders>
      <ConfiguredPublicSiteShell accountSlot={authConfigured ? <ContributorPublicAuthSlot /> : undefined} businessIdentity={businessIdentity} currentPath="/how-it-works">
        <StructuredData value={createBreadcrumbStructuredData(businessIdentity, [
          { name: 'Home', path: '/' },
          { name: 'How CardForge works', path: '/how-it-works' },
        ])} />

        <section className={`${section} bg-[var(--public-obsidian)]`}>
          <div className="mx-auto max-w-5xl">
            <p className="text-base font-semibold text-[var(--public-brass)]">How it works</p>
            <h1 className="mt-2 max-w-4xl font-[var(--public-font-display)] text-4xl font-semibold leading-tight text-[var(--public-ivory)] md:text-5xl">Make a finished card Set in four steps</h1>
            <p className="mt-4 max-w-3xl text-lg leading-8 text-[var(--public-muted-text)]">CardForge is a card production studio. Design once, generate the whole Set, and export it. You can try all of it without an account.</p>
            <Link href="/account" prefetch={false} className="mt-6 inline-flex min-h-11 items-center gap-2 font-bold text-[var(--public-brass)]">Open your Desk <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-charcoal)]`}>
          <div className="mx-auto max-w-5xl">
            <h2 className={heading}>The four steps</h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-2">
              {STEPS.map(([title, copy], index) => (
                <li key={title} className={card}>
                  <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[var(--public-brass)]">Step {index + 1}</p>
                  <h3 className="mt-2 font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">{title}</h3>
                  <p className={body}>{copy}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-surface)]`}>
          <div className="mx-auto max-w-5xl">
            <h2 className={heading}>Where your work is kept</h2>
            <p className={`${body} max-w-3xl text-lg`}>CardForge does not keep a backup of your cards for you. Choose where each Set lives.</p>
            <ul className="mt-8 grid gap-4 md:grid-cols-2">
              {LOCATIONS.map(([title, copy]) => (
                <li key={title} className="border border-[var(--public-border)] bg-[var(--public-charcoal)] p-5">
                  <h3 className="font-[var(--public-font-display)] text-xl font-semibold text-[var(--public-ivory)]">{title}</h3>
                  <p className={body}>{copy}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-obsidian)]`}>
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            <div className={card}>
              <h2 className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">Plans</h2>
              <p className={body}>Compare the free and paid plans before you decide.</p>
              <Link href="/plans" prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">See plans</Link>
            </div>
            <div className={card}>
              <h2 className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">Use it with an assistant</h2>
              <p className={body}>Download the CardForge plugin to create and revise Sets from ChatGPT or Claude.</p>
              <Link href="/downloads" prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">Plugin downloads</Link>
            </div>
            <div className={card}>
              <h2 className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">Help and contributing</h2>
              <p className={body}>Ask a question, follow what is changing, or contribute Templates.</p>
              <div className="mt-3 flex flex-wrap gap-x-5">
                <Link href="/contact" prefetch={false} className="inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">Contact</Link>
                <Link href="/updates" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-[var(--public-ivory)]">Updates</Link>
                <Link href="/contributors" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-[var(--public-ivory)]">Contribute</Link>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-[var(--public-charcoal)] px-5 py-10 md:px-8 md:py-12">
          <div className="mx-auto max-w-5xl">
            <h2 className={heading}>Common questions</h2>
            <dl className="mt-8 grid gap-4 md:grid-cols-2">
              {FAQ.map(([question, answer]) => (
                <div key={question} className={card}>
                  <dt className="font-semibold text-[var(--public-ivory)]">{question}</dt>
                  <dd className={body}>{answer}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </ConfiguredPublicSiteShell>
    </CardForgeAppProviders>
  );
}
