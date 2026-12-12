import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const f = vi.hoisted(() => ({ oauth: vi.fn(), account: vi.fn(), manifest: null as unknown }));
vi.mock('@clerk/nextjs/server', () => ({ auth: f.oauth }));
vi.mock('@/features/account/server', async (original) => ({ ...await original<object>(), getAccountToolAccessForUserId: f.account }));
vi.mock('@/features/mcp-usage/server', async (original) => ({ ...await original<object>(), observeMcpToolExecution: ({ execute }: { execute: () => unknown }) => execute() }));
vi.mock('@/features/public-site/server/websiteEditionStore', async (original) => ({
  ...await original<object>(),
  readWebsiteRevision: async () => f.manifest,
  readWebsiteRevisionIdentity: async () => ({ editionId: '20000000-0000-4000-8000-000000000002', ordinal: 3 }),
}));

import { DEFAULT_PUBLIC_SITE_CONFIGURATION } from '@/features/public-site/model/siteConfiguration';
import {
  completeSiteContentBlocks,
  createSiteContentMap,
  DEFAULT_SITE_CONTENT_BLOCKS,
  listUnsetSiteContentBlocks,
  type SiteContentBlockSlug,
} from '@/features/public-site/model/siteContent';
import { getOwnerSitePageContext } from '@/features/public-site/model/sitePages';
import {
  validateWebsitePresentationManifest,
  WEBSITE_PRESENTATION_SCHEMA_VERSION,
} from '@/features/public-site/model/websitePresentation';
import { DEFAULT_PLAN_LIMITS_NOTE, PlanChoiceGrid } from '@/features/mcp-usage/client/plans';
import { cardForgeOwnerMcpHandler } from '@/features/owner/server/mcpOwnerServer';

const NEW_SLUGS = [
  'how-it-works.hero.headline', 'how-it-works.step4.body', 'how-it-works.faq3.answer', 'how-it-works.help.contribute-action',
  'plans.hero.primary-action', 'plans.hero.secondary-action', 'plans.beta.limits-note',
  'auth.sign-in.heading', 'auth.sign-in.guest-action', 'auth.sign-up.guest-action', 'auth.sign-up.plans.body',
] as const satisfies readonly SiteContentBlockSlug[];

const defaultBody = (slug: SiteContentBlockSlug) => DEFAULT_SITE_CONTENT_BLOCKS.find((block) => block.slug === slug)!.body;

/** A revision saved before these slugs existed: every older slug, none of the new ones. */
const olderRevisionContent = () => DEFAULT_SITE_CONTENT_BLOCKS
  .filter((block) => !/^(how-it-works|auth)\./u.test(block.slug) && !(NEW_SLUGS as readonly string[]).includes(block.slug))
  .map(({ slug, body }) => ({ slug, body }));

const manifest = (content: { slug: string; body: string }[]) => ({
  schemaVersion: WEBSITE_PRESENTATION_SCHEMA_VERSION,
  configuration: DEFAULT_PUBLIC_SITE_CONFIGURATION,
  content,
  media: [],
});

describe('newly Owner-editable public copy', () => {
  it.each(NEW_SLUGS)('round-trips %s through Website Edition manifest validation', (slug) => {
    const body = `Owner wording for ${slug}`;
    const saved = validateWebsitePresentationManifest(manifest([...olderRevisionContent(), { slug, body }]));
    expect(saved.content).toContainEqual({ slug, body });
    expect(createSiteContentMap(completeSiteContentBlocks(saved.content))[slug]).toBe(body);
  });

  it('refuses a new slug body over its maxLength', () => {
    expect(() => validateWebsitePresentationManifest(manifest([
      { slug: 'plans.hero.primary-action', body: 'x'.repeat(81) },
    ]))).toThrow(/invalid or duplicate/);
  });

  it('renders and lists the compiled default for a slug the saved revision does not set', () => {
    const saved = validateWebsitePresentationManifest(manifest(olderRevisionContent()));
    const projected = completeSiteContentBlocks(saved.content);
    expect(projected.map((block) => block.slug)).toEqual(DEFAULT_SITE_CONTENT_BLOCKS.map((block) => block.slug));
    for (const slug of NEW_SLUGS) {
      expect(createSiteContentMap(projected)[slug]).toBe(defaultBody(slug));
    }
    const unset = listUnsetSiteContentBlocks(saved.content).map((block) => block.slug);
    expect(unset).toEqual(expect.arrayContaining([...NEW_SLUGS]));
    expect(unset).not.toContain('plans.hero.headline');
  });

  it('keeps the account-area default identical to the public registry default', () => {
    expect(defaultBody('plans.beta.limits-note')).toBe(DEFAULT_PLAN_LIMITS_NOTE);
  });

  it('renders the plan-limits note from site copy with its slug, or the default without one', () => {
    const edited = renderToStaticMarkup(createElement(PlanChoiceGrid, {
      plans: [], limitsNote: { text: 'Edited note', siteContentSlug: 'plans.beta.limits-note' },
    }));
    expect(edited).toContain('data-site-content-slug="plans.beta.limits-note"');
    expect(edited).toContain('Edited note');
    const fallback = renderToStaticMarkup(createElement(PlanChoiceGrid, { plans: [] }));
    expect(fallback).not.toContain('data-site-content-slug');
    expect(fallback).toContain('guides, not hard limits');
  });

  it('offers How it works copy to the browser Owner editor on its route', () => {
    expect(getOwnerSitePageContext('/how-it-works').contentGroups).toEqual(['how-it-works', 'shell']);
  });
});

const http = async (id: number, method: string, params: object) => {
  const response = await cardForgeOwnerMcpHandler(new Request('https://cardforge.test/mcp/owner', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  }));
  const text = await response.text();
  return JSON.parse(text.startsWith('event:') ? text.split('data: ')[1].split('\n')[0] : text);
};

describe('owner_website_revision', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    f.oauth.mockResolvedValue({ userId: 'oauth-owner' });
    f.account.mockResolvedValue({ user: { id: 'owner' }, isOwner: true, email: 'owner@example.invalid' });
  });

  it('returns the exact saved manifest and lists unset registry copy for agents to add', async () => {
    f.manifest = validateWebsitePresentationManifest(manifest(olderRevisionContent()));
    await http(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const result = (await http(2, 'tools/call', {
      name: 'owner_website_revision',
      arguments: { revisionId: '10000000-0000-4000-8000-000000000001' },
    })).result;
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent.manifest).toEqual(f.manifest);
    expect(result.structuredContent.unsetContent).toContainEqual({
      slug: 'plans.hero.primary-action', group: 'plans', section: 'Hero', label: 'Primary action',
      body: 'Open Desk free', kind: 'short', maxLength: 80,
    });
    expect(result.structuredContent.unsetContent.map((block: { slug: string }) => block.slug))
      .not.toContain('plans.hero.headline');
  });
});
