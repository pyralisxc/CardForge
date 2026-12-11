import { buildSync } from 'esbuild';
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { mapRegistryRowsToCardFontOptions } from '../../../src/domain/rendering';
import { tmpdir } from 'node:os';
const bundle = buildSync({ entryPoints: ['tests/product/fixtures/pipelineSourceReactions.tsx'], bundle: true, platform: 'browser', format: 'iife', write: false, outfile: join(tmpdir(), 'pipeline-source-reactions.js'), define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_RUNTIME': '"browser"', 'process.env': '{}' } });
const first = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const lineageId = '20000000-0000-4000-8000-000000000001';
async function mount(page: Page, options: { blocked?: boolean; failure?: boolean; delayed?: boolean; legacyProjection?: boolean; holdReadback?: boolean; mutationStatus?: 408 | 403; mutationCode?: string; voteOutcome?: 'committed' | 'uncertain'; heartOutcome?: 'committed' | 'uncertain'; readbackFault?: 'partial' | 'malformed' | 'wrong-id' | 'wrong-lineage' | 'unavailable' | 'valid' } = {}) {
  page.on('pageerror', error => console.error('SOURCE_FIXTURE_ERROR', error.message));
  const rawFonts = [
    { asset_id: 'Heading / Regular', name: 'Governed Heading', url: 'https://example.invalid/heading.woff2', metadata: {} },
    { asset_id: 'Collision/Face', name: 'Colliding font A', url: 'https://example.invalid/a.woff2', metadata: {} },
    { asset_id: 'Collision Face', name: 'Colliding font B', url: 'https://example.invalid/b.woff2', metadata: {} },
  ];
  const governedFonts = mapRegistryRowsToCardFontOptions(rawFonts);
  const material = { id: 'governed-material', name: 'Governed Material', kind: 'material', targets: ['shape'], appearance: { material: { baseColor: '#123456' } }, registryStatus: 'published', librarySource: 'official' };
  const mutations: { path: string; body: unknown }[] = [];
  const reads: string[] = [];
  let releaseReadback: (() => void) | undefined;
  const readbackGate = new Promise<void>(resolve => { releaseReadback = resolve; });
  const values = { positive: 2, negative: 1, heart: 4, hearted: false, vote: null as string | null };
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/__source-reactions') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>body{background:#111;color:#eee}button{padding:8px;margin:2px}section{margin:8px;border:1px solid #999}</style></head><body></body></html>' });
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON(); mutations.push({ path: url.pathname, body });
      if (url.pathname.endsWith('/vote')) { values.vote = body.voteValue; values.positive += body.voteValue === 'positive' ? 1 : 0; values.negative += body.voteValue === 'negative' ? 1 : 0; }
      else { values.hearted = body.hearted; values.heart += body.hearted ? 1 : -1; }
      if (options.mutationStatus) return route.fulfill({ status: options.mutationStatus, json: options.mutationCode ? { error: { code: options.mutationCode, message: 'Rejected by Pipeline' } } : { message: 'Intermediary response' } });
      return route.fulfill({ json: url.pathname.endsWith('/vote') ? { receipt: { submissionId: url.pathname.split('/').at(-2), outcome: options.voteOutcome ?? 'committed', warnings: options.voteOutcome ? ['program_refresh_unavailable'] : [] } } : { receipt: { lineageId: body.lineageId, outcome: options.heartOutcome ?? 'committed', metric: options.heartOutcome === 'uncertain' ? null : { lineageId: body.lineageId, count: values.heart, hearted: values.hearted }, warnings: options.heartOutcome === 'uncertain' ? ['heart_outcome_unconfirmed'] : [] } } });
    }
    if (url.pathname === '/api/personal-library') return route.fulfill({ json: { items: [] } });
    if (url.pathname === '/api/catalog') return route.fulfill({ json: { sets: { items: [{ id: 'starter-one', submissionId: first, name: 'Governed starter', description: 'Independent Set copy', revision: 1, packageUrl: 'https://example.invalid/starter.cardforge' }] } } });
    if (url.pathname === '/api/catalog/studio-assets') return route.fulfill({ json: { assets: { textures: [], icons: [], dividers: [], imageAssets: [
      { id: 'published-original', name: 'Original source', url: 'data:image/png;base64,', kind: 'image', publishedSubmissionId: first, librarySource: 'official', tileMode: 'contain', seamless: false, allowedTargets: ['image'] },
      { id: 'other-source', name: 'Second source', url: 'data:image/png;base64,', kind: 'image', publishedSubmissionId: second, librarySource: 'official', tileMode: 'contain', seamless: false, allowedTargets: ['image'] },
    ] } } });
    if (url.pathname === '/api/catalog/studio-bootstrap') return route.fulfill({ json: { templates: { defaults: [{ id: 'bootstrap-original', templateRevision: 1, templateRevisionId: 'published-r1' }] }, styles: { styles: [material] }, fonts: { fonts: governedFonts }, ...(options.legacyProjection ? {} : { pipeline: [{ assetId: 'bootstrap-original', submissionId: first }, { assetId: material.id, submissionId: first }, ...rawFonts.map((row, index) => ({ assetId: row.asset_id, submissionId: index === 0 ? second : first, fontValue: governedFonts[index].value }))] }) } });
    if (url.pathname === '/api/pipeline/engagement') {
      const id = url.searchParams.get('submissionId')!; reads.push(id);
      if (options.holdReadback && mutations.length) await readbackGate;
      if (options.failure || ((options.voteOutcome || options.heartOutcome || options.mutationStatus) && mutations.length && (!options.readbackFault || options.readbackFault==='unavailable'))) return route.fulfill({ status: 503, json: { error: { message: 'Source service unavailable', code: 'pipeline_reaction_unavailable', kind: 'unavailable' } } });
      if(mutations.length && options.readbackFault==='partial')return route.fulfill({json:{submissionId:id}});
      if(mutations.length && options.readbackFault==='malformed')return route.fulfill({json:{submissionId:id,status:'invented'}});
      if (options.delayed && id === first) await new Promise(resolve => setTimeout(resolve, 500));
      return route.fulfill({ json: { submissionId: mutations.length && options.readbackFault==='wrong-id' ? '99999999-9999-4999-8999-999999999999' : id, lineageId: mutations.length && options.readbackFault === 'wrong-lineage' ? '99999999-9999-4999-8999-999999999999' : lineageId, name: id === first ? 'Original revision one' : 'Original revision two', revisionNumber: id === first ? 1 : 2, status: 'published', trashedAt: null, purgeState: null, positiveVotes: values.positive, negativeVotes: values.negative, currentUserVote: values.vote, voteIssue: options.blocked ? 'Contributor review access required' : null, heart: { count: values.heart, hearted: values.hearted }, heartIssue: options.blocked ? 'Sign in to heart Pipeline work.' : null } });
    }
    return route.abort();
  });
  await page.goto('/__source-reactions');
  await page.addScriptTag({ content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text });
  return { mutations, reads, releaseReadback: () => releaseReadback?.() };
}
test('@golden @preview Studio exact source, lineage heart and other mounted representations refresh through native commands', async ({ page }) => {
  const evidence = await mount(page); const studio = page.getByLabel('Studio original');
  await expect(studio.getByText(/Original revision one/)).toBeVisible();
  await studio.getByRole('button', { name: 'Like 2', exact: true }).click();
  await expect(studio.getByRole('button', { name: 'Like 3', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Other representation').getByRole('button', { name: 'Like 3', exact: true })).toBeVisible();
  await studio.getByRole('button', { name: 'Dislike 1', exact: true }).click();
  await expect(studio.getByRole('button', { name: 'Dislike 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await studio.getByRole('button', { name: 'Heart 4', exact: true }).click();
  await expect(page.getByLabel('Other representation').getByRole('button', { name: 'Heart 5', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(evidence.mutations).toEqual([{ path: `/api/pipeline/${first}/vote`, body: { voteValue: 'positive' } }, { path: `/api/pipeline/${first}/vote`, body: { voteValue: 'negative' } }, { path: '/api/pipeline/hearts', body: { lineageId, hearted: true } }]);
});
test('@golden picker source feedback is pinned to selection and keyboard reactions never apply or select another resource', async ({ page }) => {
  const evidence = await mount(page); await page.getByLabel('Template picture chooser').getByRole('button', { name: 'Choose from Library', exact: true }).click();
  const original = page.getByRole('option', { name: /Original source/ }); await original.click();
  const details = page.getByLabel('Selected Library resource details'); await expect(details.getByText(/Original revision one/)).toBeVisible();
  await page.getByRole('option', { name: /Second source/ }).hover();
  await expect(details.getByText(/Original revision one/)).toBeVisible();
  await details.getByRole('button', { name: 'Like 2', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(details.getByRole('button', { name: 'Like 3', exact: true })).toBeVisible();
  await expect(original).toHaveAttribute('aria-selected', 'true'); await expect(page.getByLabel('Applied source')).toHaveText('none');
  expect(evidence.mutations).toEqual([{ path: `/api/pipeline/${first}/vote`, body: { voteValue: 'positive' } }]);
  await page.getByRole('option', { name: /Spoofed personal copy/ }).click();
  await expect(details.getByText(/No exact governed Pipeline source/)).toBeVisible(); await expect(details.getByRole('button', { name: /Like/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Forged saved shared claim/ }).click();
  await expect(details.getByText(/No exact governed Pipeline source/)).toBeVisible(); await expect(details.getByRole('button', { name: /Like/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Use selection', exact: true }).click();
  await expect(page.getByLabel('Applied source')).toHaveText('forged-shared');
});
test('@golden stale reads cannot substitute a prior revision after source switch; account changes reload protected signal', async ({ page }) => {
  const evidence = await mount(page, { delayed: true });
  await page.getByRole('button', { name: 'Switch exact source' }).click();
  const studio = page.getByLabel('Studio original'); await expect(studio.getByText(/Original revision two/)).toBeVisible();
  await page.waitForTimeout(600); await expect(studio.getByText(/Original revision one/)).toHaveCount(0);
  const before = evidence.reads.length; await page.getByRole('button', { name: 'Change account scope' }).click();
  await expect.poll(() => evidence.reads.length).toBeGreaterThan(before);
  await studio.getByRole('button', { name: 'Like 2', exact: true }).click(); expect(evidence.mutations[0].path).toBe(`/api/pipeline/${second}/vote`);
});
test('@golden ineligible and unavailable sources do not send mutations or invent empty metrics', async ({ page }) => {
  const evidence = await mount(page, { blocked: true }); const studio = page.getByLabel('Studio original');
  await expect(studio.getByRole('button', { name: 'Like 2', exact: true })).toBeDisabled(); await expect(studio.getByRole('button', { name: 'Heart 4', exact: true })).toBeDisabled();
  expect(evidence.mutations).toEqual([]);
});
test('@golden unavailable source keeps an honest retry action', async ({ page }) => {
  const evidence = await mount(page, { failure: true }); const studio = page.getByLabel('Studio original');
  await expect(studio.getByRole('button', { name: 'Refresh source reactions' })).toBeVisible(); await expect(studio.getByRole('button', { name: /^Like/ })).toHaveCount(0); expect(evidence.mutations).toEqual([]);
});

test('@golden personal edits retain the pinned source controller; actual revision mismatch becomes unavailable', async ({ page }) => {
  const evidence = await mount(page); const source = page.getByLabel('Bootstrap source');
  await expect(source.getByText(/Original revision one/)).toBeVisible();
  const before = evidence.reads.length;
  await page.getByRole('button', { name: 'Edit personal copy', exact: true }).click();
  await expect(source.getByText(/Original revision one/)).toBeVisible();
  expect(evidence.reads).toHaveLength(before);
  await page.getByRole('button', { name: 'Change document revision', exact: true }).click();
  await expect(source.getByText(/No exact governed Pipeline source/)).toBeVisible();
  expect(evidence.mutations).toEqual([]);
});

test('@golden actual governed font builder/picker retains raw identity and refuses sanitized collisions', async ({ page }) => {
  const evidence = await mount(page);
  await page.getByLabel('Governed font chooser').getByRole('button', { name: 'Choose from Library', exact: true }).click();
  await page.getByRole('option', { name: /Governed Heading/ }).click();
  const details = page.getByLabel('Selected Library resource details'); await expect(details.getByText(/Original revision two/)).toBeVisible();
  await details.getByRole('button', { name: 'Like 2', exact: true }).click();
  await expect(page.getByRole('option', { name: /Governed Heading/ })).toHaveAttribute('aria-selected', 'true');
  expect(evidence.mutations.at(-1)?.path).toBe(`/api/pipeline/${second}/vote`);
  await page.getByRole('button', { name: 'Use selection', exact: true }).click();
  await expect(page.getByLabel('Applied font')).toHaveText(mapRegistryRowsToCardFontOptions([{ asset_id: 'Heading / Regular', name: 'Governed Heading', url: 'https://example.invalid/font.woff2', metadata: {} }])[0].value);
  await page.getByLabel('Governed font chooser').getByRole('button', { name: 'Choose from Library', exact: true }).click();
  await page.getByRole('option', { name: /Colliding font A/ }).click();
  await expect(details.getByText(/No exact governed Pipeline source/)).toBeVisible(); await expect(details.getByRole('button', { name: /^Like/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Private lookalike/ }).click();
  await expect(details.getByRole('button', { name: /^Like/ })).toHaveCount(0);
});
test('@golden native material and starter reactions preserve apply and independent-copy controls', async ({ page }) => {
  const evidence = await mount(page); const material = page.getByLabel('Material chooser');
  await expect(material.getByRole('button', { name: 'Pipeline source reactions', exact: true })).toHaveCount(0);
  const materialHeart = material.getByRole('button', { name: 'Heart Governed Material', exact: true });
  await expect(materialHeart).toHaveAttribute('aria-pressed', 'false'); await expect(materialHeart).toContainText('4'); await expect(page.getByLabel('Applied material')).toHaveText('none');
  await materialHeart.click();
  await expect(material.getByRole('button', { name: 'Remove heart from Governed Material', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(page.getByLabel('Applied material')).toHaveText('none');
  await material.getByRole('button', { name: 'Governed Material', exact: true }).click(); await expect(page.getByLabel('Applied material')).toHaveText('governed-material');
  await page.getByRole('button', { name: 'Open Set starters', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Start a new Set' });
  await expect(dialog.getByRole('button', { name: 'Pipeline source reactions', exact: true })).toHaveCount(0);
  const hearted = dialog.getByRole('button', { name: 'Remove heart from Governed starter', exact: true });
  await expect(hearted).toHaveAttribute('aria-pressed', 'true'); await expect(hearted).toContainText('5'); await expect(page.getByLabel('Copied starter')).toHaveText('none');
  await hearted.click();
  const starterHeart = dialog.getByRole('button', { name: 'Heart Governed starter', exact: true });
  await expect(starterHeart).toHaveAttribute('aria-pressed', 'false'); await expect(starterHeart).toContainText('4'); await expect(page.getByLabel('Copied starter')).toHaveText('none');
  await dialog.getByRole('button', { name: /^Governed starter/ }).click(); await expect(page.getByLabel('Copied starter')).toHaveText('starter-one');
  expect(evidence.mutations).toEqual([{ path: '/api/pipeline/hearts', body: { lineageId, hearted: true } }, { path: '/api/pipeline/hearts', body: { lineageId, hearted: false } }]);
});
test('@golden native bulk picker keeps source feedback on the last deliberate selection while preserving mapping', async ({ page }) => {
  const evidence = await mount(page); await page.getByRole('button', { name: 'Choose Library pictures', exact: true }).click();
  await page.getByRole('option', { name: /Original source/ }).click(); await page.getByRole('option', { name: /Second source/ }).click();
  const details = page.getByLabel('Selected Library resource details'); await expect(details.getByText(/Original revision two/)).toBeVisible();
  await page.getByRole('option', { name: /Original source/ }).hover(); await expect(details.getByText(/Original revision two/)).toBeVisible();
  await details.getByRole('button', { name: 'Dislike 1', exact: true }).click();
  await expect(page.getByRole('option', { name: /Original source/ })).toHaveAttribute('aria-selected', 'true'); await expect(page.getByRole('option', { name: /Second source/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Use selection', exact: true }).click(); await expect(page.getByLabel('Bulk picture plan')).toHaveText('["data:image/png;base64,","data:image/png;base64,"]');
  expect(evidence.mutations).toEqual([{ path: `/api/pipeline/${second}/vote`, body: { voteValue: 'negative' } }]);
});

test('@golden a pre-projection bootstrap reports unavailable without declaring the governed Template ineligible', async ({ page }) => {
  const evidence = await mount(page, { legacyProjection: true }); const source = page.getByLabel('Bootstrap source');
  await expect(source.getByText(/Published source reactions are unavailable/)).toBeVisible();
  await expect(source.getByText(/No exact governed Pipeline source/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit personal copy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Personal Template · not shared', exact: true })).toBeVisible();
  expect(evidence.mutations).toEqual([]);
});

for(const outcome of ['committed','uncertain'] as const)test(`@golden source feedback ${outcome} with unavailable readback never replays vote`,async({page})=>{const evidence=await mount(page,{voteOutcome:outcome});const source=page.getByLabel('Studio original');await expect(source.getByText(/Original revision one/)).toBeVisible();await source.getByRole('button',{name:'Like 2',exact:true}).click();await expect(source.getByRole('alert').filter({hasText:outcome==='committed'?'Vote committed':'Vote outcome is unconfirmed'})).toBeVisible();await expect(source.getByText(/Original revision one/)).toBeVisible();await expect(source.getByRole('button',{name:'Like 2',exact:true})).toBeDisabled();expect(evidence.mutations).toHaveLength(1);});

for(const fault of ['partial','malformed','wrong-id','unavailable','valid'] as const)test(`@golden source feedback exact readback ${fault} preserves uncertain vote`,async({page})=>{const evidence=await mount(page,{voteOutcome:'uncertain',readbackFault:fault});const source=page.getByLabel('Studio original');const like=source.getByRole('button',{name:'Like 2',exact:true});await expect(like).toBeEnabled();await like.click();await expect(source.getByRole('alert').filter({hasText:'Vote outcome is unconfirmed'})).toBeVisible();await expect(source.getByText(/Original revision one/)).toBeVisible();if(fault==='valid')await expect(source.getByRole('button',{name:'Like 3',exact:true})).toBeEnabled();else{await expect(like).toBeDisabled();await source.getByRole('button',{name:'Refresh source reactions'}).click();await expect(like).toBeDisabled();}expect(evidence.mutations).toHaveLength(1);});

for (const fault of ['partial', 'malformed', 'wrong-id', 'wrong-lineage', 'unavailable', 'valid'] as const) test(`@golden source heart uncertain readback ${fault} never replays`, async ({ page }) => {
  const evidence = await mount(page, { heartOutcome: 'uncertain', readbackFault: fault });
  const source = page.getByLabel('Studio original');
  const heart = source.getByRole('button', { name: 'Heart 4', exact: true });
  await expect(heart).toBeEnabled();
  await heart.click();
  await expect(source.getByRole('alert').filter({ hasText: 'Heart outcome is unconfirmed' })).toBeVisible();
  if (fault === 'valid') await expect(source.getByRole('button', { name: 'Heart 5', exact: true })).toBeEnabled();
  else { await expect(heart).toBeDisabled(); await source.getByRole('button', { name: 'Refresh source reactions' }).click(); await expect(heart).toBeDisabled(); }
  expect(evidence.mutations).toHaveLength(1);
});

for (const kind of ['vote', 'heart'] as const) for (const status of [408, 403] as const) test(`@golden ${kind} ambiguous HTTP ${status} requires exact readback`, async ({ page }) => {
  const evidence = await mount(page, { mutationStatus: status, readbackFault: 'unavailable' });
  const source = page.getByLabel('Studio original');
  const action = source.getByRole('button', { name: kind === 'vote' ? 'Like 2' : 'Heart 4', exact: true });
  await action.click();
  await expect(source.getByRole('alert').filter({ hasText: kind === 'vote' ? 'Vote outcome is unconfirmed' : 'Heart outcome is unconfirmed' })).toBeVisible();
  await expect(action).toBeDisabled();
  await source.getByRole('button', { name: 'Refresh source reactions' }).click();
  await expect(action).toBeDisabled();
  expect(evidence.mutations).toHaveLength(1);
});
for (const kind of ['vote', 'heart'] as const) test(`@golden ${kind} explicit Pipeline rejection remains rejected`, async ({ page }) => {
  const evidence = await mount(page, { mutationStatus: 403, mutationCode: kind === 'vote' ? 'pipeline_not_permitted' : 'pipeline_reaction_not_permitted', readbackFault: 'unavailable' });
  const source = page.getByLabel('Studio original');
  const action = source.getByRole('button', { name: kind === 'vote' ? 'Like 2' : 'Heart 4', exact: true });
  await action.click();
  await expect(source.getByRole('alert').filter({ hasText: 'Rejected by Pipeline' })).toBeVisible();
  await expect(action).toBeEnabled();
  expect(evidence.mutations).toHaveLength(1);
});

for (const readback of ['pending', 'unavailable'] as const) test(`@golden committed heart uses its receipt while refresh is ${readback}`, async ({ page }) => {
  const evidence = await mount(page, readback === 'pending' ? { heartOutcome: 'committed', readbackFault: 'valid', holdReadback: true } : { heartOutcome: 'committed', readbackFault: 'unavailable' });
  const source = page.getByLabel('Studio original');
  await source.getByRole('button', { name: 'Heart 4', exact: true }).click();
  const heart = source.getByRole('button', { name: 'Heart 5', exact: true });
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect(heart).toBeEnabled();
  await heart.click();
  await expect.poll(() => evidence.mutations.length).toBe(2);
  expect(evidence.mutations.map(entry => (entry.body as { hearted: boolean }).hearted)).toEqual([true, false]);
  evidence.releaseReadback();
});
for (const readback of ['pending', 'unavailable'] as const) test(`@golden committed vote blocks both controls while refresh is ${readback}`, async ({ page }) => {
  const evidence = await mount(page, readback === 'pending' ? { voteOutcome: 'committed', readbackFault: 'valid', holdReadback: true } : { voteOutcome: 'committed', readbackFault: 'unavailable' });
  const source = page.getByLabel('Studio original');
  await source.getByRole('button', { name: 'Like 2', exact: true }).click();
  await expect(source.getByRole('button', { name: 'Like 2', exact: true })).toBeDisabled();
  await expect(source.getByRole('button', { name: 'Dislike 1', exact: true })).toBeDisabled();
  expect(evidence.mutations).toHaveLength(1);
  if (readback === 'pending') {
    evidence.releaseReadback();
    await expect(source.getByRole('button', { name: 'Like 3', exact: true })).toBeEnabled();
  } else {
    await source.getByRole('button', { name: 'Refresh source reactions' }).click();
    await expect(source.getByRole('button', { name: 'Like 2', exact: true })).toBeDisabled();
  }
});
