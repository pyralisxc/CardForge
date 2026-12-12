import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { ContributorPublicAuthSlot } from '@/features/contributor-access/server';
import { CardForgeAppProviders } from '@/features/app-shell/server';
import { getCachedBusinessIdentity } from '@/features/business-identity/server';
import {
  ConfiguredPublicSiteShell,
  createBreadcrumbStructuredData,
  createSiteContentMap,
  getCachedSiteContentBlocks,
  StructuredData,
  type SiteContentBlockSlug,
} from '@/features/public-site/server';
import { createPageMetadata } from '@/shared/siteMetadata';
import { isClerkServerConfigPresent } from '@/infrastructure/auth/clerk';
import { OwnerPublicSiteControlsSlot } from '@/app/_components/OwnerPublicSiteControlsSlot';

export async function generateMetadata() {
  const content = createSiteContentMap(await getCachedSiteContentBlocks('how-it-works'));
  return createPageMetadata({
    title: content['how-it-works.meta.title'],
    description: content['how-it-works.meta.description'],
    path: '/how-it-works',
  });
}

type CopyPair = readonly [title: SiteContentBlockSlug, body: SiteContentBlockSlug];

const STEPS: readonly CopyPair[] = [
  ['how-it-works.step1.title', 'how-it-works.step1.body'],
  ['how-it-works.step2.title', 'how-it-works.step2.body'],
  ['how-it-works.step3.title', 'how-it-works.step3.body'],
  ['how-it-works.step4.title', 'how-it-works.step4.body'],
];

const LOCATIONS: readonly CopyPair[] = [
  ['how-it-works.storage.location1.title', 'how-it-works.storage.location1.body'],
  ['how-it-works.storage.location2.title', 'how-it-works.storage.location2.body'],
  ['how-it-works.storage.location3.title', 'how-it-works.storage.location3.body'],
  ['how-it-works.storage.location4.title', 'how-it-works.storage.location4.body'],
];

const FAQ: readonly CopyPair[] = [
  ['how-it-works.faq1.question', 'how-it-works.faq1.answer'],
  ['how-it-works.faq2.question', 'how-it-works.faq2.answer'],
  ['how-it-works.faq3.question', 'how-it-works.faq3.answer'],
  ['how-it-works.faq4.question', 'how-it-works.faq4.answer'],
  ['how-it-works.faq5.question', 'how-it-works.faq5.answer'],
];

export default async function HowItWorksPage() {
  const authConfigured = isClerkServerConfigPresent();
  const [businessIdentity, contentBlocks] = await Promise.all([
    getCachedBusinessIdentity(),
    getCachedSiteContentBlocks('how-it-works'),
  ]);
  const content = createSiteContentMap(contentBlocks);
  const section = 'border-b border-[var(--public-border)] px-5 py-10 md:px-8 md:py-12';
  const card = 'border border-[var(--public-border)] bg-[var(--public-surface)] p-5';
  const heading = 'font-[var(--public-font-display)] text-3xl font-semibold text-[var(--public-ivory)] md:text-4xl';
  const body = 'mt-2 text-base leading-7 text-[var(--public-muted-text)]';

  return (
    <CardForgeAppProviders>
      <ConfiguredPublicSiteShell accountSlot={authConfigured ? <ContributorPublicAuthSlot /> : undefined} businessIdentity={businessIdentity} currentPath="/how-it-works" ownerControls={<OwnerPublicSiteControlsSlot currentPath="/how-it-works" />}>
        <StructuredData value={createBreadcrumbStructuredData(businessIdentity, [
          { name: 'Home', path: '/' },
          { name: content['how-it-works.meta.title'], path: '/how-it-works' },
        ])} />

        <section className={`${section} bg-[var(--public-obsidian)]`}>
          <div className="mx-auto max-w-5xl">
            <p data-site-content-slug="how-it-works.hero.eyebrow" className="text-base font-semibold text-[var(--public-brass)]">{content['how-it-works.hero.eyebrow']}</p>
            <h1 data-site-content-slug="how-it-works.hero.headline" className="mt-2 max-w-4xl font-[var(--public-font-display)] text-4xl font-semibold leading-tight text-[var(--public-ivory)] md:text-5xl">{content['how-it-works.hero.headline']}</h1>
            <p data-site-content-slug="how-it-works.hero.body" className="mt-4 max-w-3xl text-lg leading-8 text-[var(--public-muted-text)]">{content['how-it-works.hero.body']}</p>
            <Link href="/account" prefetch={false} className="mt-6 inline-flex min-h-11 items-center gap-2 font-bold text-[var(--public-brass)]"><span data-site-content-slug="how-it-works.hero.action">{content['how-it-works.hero.action']}</span> <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-charcoal)]`}>
          <div className="mx-auto max-w-5xl">
            <h2 data-site-content-slug="how-it-works.steps.heading" className={heading}>{content['how-it-works.steps.heading']}</h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-2">
              {STEPS.map(([title, copy], index) => (
                <li key={title} className={card}>
                  <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[var(--public-brass)]">Step {index + 1}</p>
                  <h3 data-site-content-slug={title} className="mt-2 font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">{content[title]}</h3>
                  <p data-site-content-slug={copy} className={body}>{content[copy]}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-surface)]`}>
          <div className="mx-auto max-w-5xl">
            <h2 data-site-content-slug="how-it-works.storage.heading" className={heading}>{content['how-it-works.storage.heading']}</h2>
            <p data-site-content-slug="how-it-works.storage.body" className={`${body} max-w-3xl text-lg`}>{content['how-it-works.storage.body']}</p>
            <ul className="mt-8 grid gap-4 md:grid-cols-2">
              {LOCATIONS.map(([title, copy]) => (
                <li key={title} className="border border-[var(--public-border)] bg-[var(--public-charcoal)] p-5">
                  <h3 data-site-content-slug={title} className="font-[var(--public-font-display)] text-xl font-semibold text-[var(--public-ivory)]">{content[title]}</h3>
                  <p data-site-content-slug={copy} className={body}>{content[copy]}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={`${section} bg-[var(--public-obsidian)]`}>
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            <div className={card}>
              <h2 data-site-content-slug="how-it-works.plans.title" className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">{content['how-it-works.plans.title']}</h2>
              <p data-site-content-slug="how-it-works.plans.body" className={body}>{content['how-it-works.plans.body']}</p>
              <Link data-site-content-slug="how-it-works.plans.action" href="/plans" prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">{content['how-it-works.plans.action']}</Link>
            </div>
            <div className={card}>
              <h2 data-site-content-slug="how-it-works.assistant.title" className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">{content['how-it-works.assistant.title']}</h2>
              <p data-site-content-slug="how-it-works.assistant.body" className={body}>{content['how-it-works.assistant.body']}</p>
              <Link data-site-content-slug="how-it-works.assistant.action" href="/downloads" prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">{content['how-it-works.assistant.action']}</Link>
            </div>
            <div className={card}>
              <h2 data-site-content-slug="how-it-works.help.title" className="font-[var(--public-font-display)] text-2xl font-semibold text-[var(--public-ivory)]">{content['how-it-works.help.title']}</h2>
              <p data-site-content-slug="how-it-works.help.body" className={body}>{content['how-it-works.help.body']}</p>
              <div className="mt-3 flex flex-wrap gap-x-5">
                <Link data-site-content-slug="how-it-works.help.contact-action" href="/contact" prefetch={false} className="inline-flex min-h-11 items-center font-bold text-[var(--public-brass)]">{content['how-it-works.help.contact-action']}</Link>
                <Link data-site-content-slug="how-it-works.help.updates-action" href="/updates" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-[var(--public-ivory)]">{content['how-it-works.help.updates-action']}</Link>
                <Link data-site-content-slug="how-it-works.help.contribute-action" href="/contributors" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-[var(--public-ivory)]">{content['how-it-works.help.contribute-action']}</Link>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-[var(--public-charcoal)] px-5 py-10 md:px-8 md:py-12">
          <div className="mx-auto max-w-5xl">
            <h2 data-site-content-slug="how-it-works.faq.heading" className={heading}>{content['how-it-works.faq.heading']}</h2>
            <dl className="mt-8 grid gap-4 md:grid-cols-2">
              {FAQ.map(([question, answer]) => (
                <div key={question} className={card}>
                  <dt data-site-content-slug={question} className="font-semibold text-[var(--public-ivory)]">{content[question]}</dt>
                  <dd data-site-content-slug={answer} className={body}>{content[answer]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </ConfiguredPublicSiteShell>
    </CardForgeAppProviders>
  );
}
