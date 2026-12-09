import { readFile, mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildAffectedVerification,
  collectChangedPaths,
  classifyChangedPath,
  specializedJobsForPath,
  browserSmokeForPaths,
  browserShardCount,
} from '../../scripts/report-affected-verification.mjs';
import { playwrightArgsForSpecs, playwrightPatternsForSpecs } from '../../scripts/run-changed-browser-specs.mjs';
import { compactFailureTail, formatCiSummary } from '../../scripts/run-ci-check.mjs';
import { collectVerificationSources, isTestDeclaration } from '../../scripts/report-test-inventory.mjs';

describe('agent verification routing', () => {
  it('inventories TSX and every native/browser supporting source at an exact revision without claiming execution or equivalence', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'cardforge-evidence-inventory-'));
    try {
      const files = {
        'tests/product/unit/owner-panel.test.tsx': 'test("retains an uncertain attempt", () => {});\n',
        'tests/product/unit/plain.test.ts': 'it("observes a receipt", () => {});\n',
        'tests/product/workflows/interaction.spec.tsx': 'test("pointer path", () => {});\n',
        'tests/product/hosted-smoke/public.spec.ts': 'test("public route", () => {});\n',
        'tests/infrastructure/guard.test.ts': 'it("guard", () => {});\n',
        'tests/product/fixtures/panel.tsx': 'export const fixture = <div />;\n',
        'supabase/tests/lock.sql': "do $$ begin raise exception 'synthetic'; end $$;\n",
        '.github/workflows/ci.yml': 'name: fixture\non: pull_request\n',
        'scripts/contention.py': 'assert first_claim != second_claim\n',
        'vitest.config.ts': "export default { test: { include: ['tests/product/unit/**/*.test.ts'] } };\n",
      };
      for (const [file, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), content);
      }
      await mkdir(path.join(root, 'tests/fixtures'), { recursive: true });
      await writeFile(path.join(root, 'tests/fixtures/original.woff'), new Uint8Array([0, 255, 1]));
      execFileSync('git', ['init', '-q'], { cwd: root });
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'source fixture'], { cwd: root });
      const inventory = collectVerificationSources({ root });
      expect(inventory.counts).toEqual({ declarationFiles: 5, unit: 2, browser: 1, hosted: 1, infrastructure: 1, nativeSql: 1, fixturesAndHelpers: 2, workflows: 1, scriptSources: 1, executionOwners: 1 });
      expect(inventory.sources.map(source => source.path)).toEqual(inventory.sources.map(source => source.path).sort());
      expect(inventory.sources.find(source => source.path.endsWith('original.woff'))).toMatchObject({ representation: 'binary-fixture', location: null, evidence: 'source-definition-only' });
      expect(inventory.sources.find(source => source.path.endsWith('owner-panel.test.tsx'))).toMatchObject({ sourceId: 'repo:tests/product/unit/owner-panel.test.tsx', location: { startLine: 1, endLine: 2 }, evidence: 'source-definition-only' });
      expect(inventory.interpretation.execution).toContain('Not observed');
      expect(inventory.interpretation.redundancy).toContain('Not evaluated');
      expect(collectVerificationSources({ root, ref: inventory.repositoryRevision })).toEqual(inventory);
      // A working-tree edit must not be attributed to the immutable source revision.
      await writeFile(path.join(root, 'tests/product/unit/plain.test.ts'), 'changed but not committed');
      expect(collectVerificationSources({ root })).toEqual(inventory);
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'changed source'], { cwd: root });
      const changed = collectVerificationSources({ root });
      expect(changed.repositoryRevision).not.toBe(inventory.repositoryRevision);
      expect(changed.inventorySha256).not.toBe(inventory.inventorySha256);
      expect(changed.sources.find(source => source.path.endsWith('plain.test.ts'))?.sha256).not.toBe(inventory.sources.find(source => source.path.endsWith('plain.test.ts'))?.sha256);
      expect(() => collectVerificationSources({ root, ref: 'unavailable-revision' })).toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('recognizes TS and TSX declarations without treating fixture names as tests', () => {
    for (const file of ['a.test.ts', 'a.test.tsx', 'a.spec.ts', 'a.spec.tsx']) expect(isTestDeclaration(file)).toBe(true);
    for (const file of ['fixture.tsx', 'a.test.tsx.bak', 'a.test.js']) expect(isTestDeclaration(file)).toBe(false);
  });

  it('fails when the verification base is unavailable instead of reporting an empty diff', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'cardforge-verify-base-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-qm', 'fixture'], { cwd: root });
      expect(() => collectChangedPaths(root, 'missing-verification-base')).toThrow(/Unable to compare verification base/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('retains both renamed paths and filenames with spaces when collecting changes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'cardforge-renamed-test-'));
    try {
      const oldPath = 'tests/product/workflows/old name.spec.ts';
      const newPath = 'tests/product/workflows/nested/new name.spec.ts';
      await mkdir(path.dirname(path.join(root, oldPath)), { recursive: true });
      await writeFile(path.join(root, oldPath), 'test content');
      execFileSync('git', ['init', '-q'], { cwd: root });
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'fixture'], { cwd: root });
      await mkdir(path.dirname(path.join(root, newPath)), { recursive: true });
      execFileSync('git', ['mv', oldPath, newPath], { cwd: root });
      expect(collectChangedPaths(root, 'HEAD')).toEqual([newPath, oldPath].sort());
      const result = await buildAffectedVerification({ root, changedPaths: [oldPath, newPath] });
      expect(result.changedBrowserSpecs).toEqual([newPath]);
      const [pattern] = playwrightPatternsForSpecs([newPath], root);
      expect(new RegExp(pattern).test(newPath)).toBe(true);
      expect(new RegExp(pattern).test(`${newPath}.other`)).toBe(false);
      expect(() => playwrightPatternsForSpecs(['tests/product/workflows/../../outside.spec.ts'], root)).toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('routes a feature change to its exact owner, focused tests, and relevant documentation', async () => {
    const result = await buildAffectedVerification({
      root: process.cwd(),
      changedPaths: ['src/features/template-editor/lib/canvasCommands.ts'],
    });

    expect(result.owners).toEqual(['template-editor']);
    expect(result.tests).toContain('tests/product/unit/canvas-commands.test.ts');
    expect(result.tests).not.toContain('tests/product/unit/billing.test.ts');
    expect(result.docs).toContain('docs/architecture.md#card-and-template-model');
    expect(result.architectureBoundaryAffected).toBe(true);
    expect(result.providerVerification).toEqual([]);
  });

  it('routes the Owner panel TSX test for both its owner and direct changes', async () => {
    const testPath = 'tests/product/unit/owner-studio-dependency-panel.test.tsx';
    for (const changedPath of [testPath, 'src/features/owner/components/OwnerStudioDependencyPanel.tsx']) {
      const result = await buildAffectedVerification({ root: process.cwd(), changedPaths: [changedPath] });
      expect(result.tests).toContain(testPath);
    }
  });

  it('preserves provider and risk guidance for a billing change', () => {
    expect(classifyChangedPath('src/features/billing/server/processStripeWebhook.ts')).toMatchObject({
      owner: 'billing',
      risk: 'high',
      providerVerification: 'Stripe',
    });
    expect(classifyChangedPath('src/features/project/client/provider-google-drive.ts')).toMatchObject({
      owner: 'project',
      risk: 'high',
      providerVerification: 'Google Drive',
    });
    expect(classifyChangedPath('src/app/api/billing/webhook/route.ts')).toMatchObject({
      owner: 'billing',
      risk: 'high',
      providerVerification: 'Stripe',
    });
    expect(classifyChangedPath('src/app/api/project-sources/google-drive/[fileId]/route.ts')).toMatchObject({
      owner: 'project',
      risk: 'high',
      providerVerification: 'Google Drive',
    });
  });

  it('inherits feature tests through thin high-risk routes', async () => {
    const result = await buildAffectedVerification({
      root: process.cwd(),
      changedPaths: ['src/app/api/billing/webhook/route.ts'],
    });
    expect(result.owners).toEqual(['billing']);
    expect(result.risk).toBe('high');
    expect(result.providerVerification).toContain('Stripe');
    expect(result.tests.some((testPath) => testPath.includes('billing'))).toBe(true);
  });

  it('routes runtime, shared and browser-owned changes to the browser job', () => {
    expect(specializedJobsForPath('src/features/desk/components/Desk.tsx')).toEqual(['browser-golden']);
    expect(specializedJobsForPath('src/app/account/page.tsx')).toEqual(['browser-golden']);
    expect(specializedJobsForPath('src/features/billing/server/processStripeWebhook.ts')).toEqual([]);
    expect(specializedJobsForPath('src/app/api/studio-documents/[documentId]/route.ts')).toEqual([]);
    expect(specializedJobsForPath('src/app/mcp/route.ts')).toEqual([]);
    expect(specializedJobsForPath('src/domain/rendering/model.ts')).toEqual(['browser-golden']);
    expect(specializedJobsForPath('src/infrastructure/security/guard.ts')).toEqual(['browser-golden']);
    expect(specializedJobsForPath('docs/testing.md')).toEqual([]);
  });

  it('selects affected browser smoke and falls back to the complete smoke for shared or unknown impact', () => {
    const desk = browserSmokeForPaths(['src/features/desk/components/Desk.tsx']);
    const library = browserSmokeForPaths(['src/features/storage-management/components/UnifiedAccountLibrary.tsx']);
    expect(desk).toContain('tests/product/workflows/desk-tool-context.spec.ts');
    expect(desk).not.toContain('tests/product/workflows/library-context-review.spec.ts');
    expect(library).toContain('tests/product/workflows/library-context-review.spec.ts');
    expect(library).toContain('tests/product/workflows/desk-tool-context.spec.ts');
    expect(browserSmokeForPaths(['src/features/desk/client.ts', 'src/features/storage-management/client.ts'])).toEqual([...new Set([...desk, ...library])].sort());
    expect(browserSmokeForPaths(['src/shared/unknown.ts'])).toContain('tests/product/workflows/desk-tool-context.spec.ts');
    expect(browserSmokeForPaths(['src/shared/unknown.ts'])).toContain('tests/product/workflows/library-context-review.spec.ts');
    expect(browserSmokeForPaths(['src/features/unmapped/client.ts'])).toEqual(browserSmokeForPaths(['package-lock.json']));
    expect(browserSmokeForPaths(['src/features/pipeline/client/catalog.ts'])).toContain('tests/product/workflows/studio-controls.spec.ts');
    expect(browserSmokeForPaths(['src/features/card-rendering/client.ts'])).toContain('tests/product/workflows/desk-tool-context.spec.ts');
        expect(browserSmokeForPaths(['docs/testing.md'])).toEqual([]);
    expect(browserSmokeForPaths(['docs/testing.md'], { all: true })).toEqual(browserSmokeForPaths(['package-lock.json']));
  });

  it('routes directly changed browser specifications without shell metacharacters or deleted paths', async () => {
    const result = await buildAffectedVerification({ root: process.cwd(), changedPaths: [
      'tests/product/workflows/output-handoff.spec.ts',
      'tests/product/workflows/deleted.spec.ts',
      'tests/product/workflows/unsafe name.spec.ts',
    ] });
    expect(result.changedBrowserSpecs).toEqual(['tests/product/workflows/output-handoff.spec.ts']);
    expect(result.browserSmoke).toEqual([]);
    expect(result.browserShards).toBe(1);
  });

  it('keeps server-only changes out of the browser lane and sizes shards', async () => {
    const serverOnly = await buildAffectedVerification({ root: process.cwd(), changedPaths: ['src/features/billing/server/processStripeWebhook.ts', 'src/app/api/account/route.ts'] });
    expect(serverOnly.specializedJobs).toEqual([]);
    expect(serverOnly.browserSmoke).toEqual([]);
    expect(browserSmokeForPaths(['src/features/public-site/components/PublicSiteShell.tsx'])).toEqual(['tests/product/workflows/website-updates.spec.ts']);
    expect(browserShardCount(1)).toBe(1);
    expect(browserShardCount(33)).toBe(3);
    expect(browserShardCount(500)).toBe(4);
    expect(playwrightArgsForSpecs(['tests/product/workflows/output-handoff.spec.ts'], { shard: '2/3' })).toEqual([
      'test', 'tests/product/workflows/output-handoff\\.spec\\.ts$', '--grep', '@golden', '--workers=1', '--pass-with-no-tests', '--shard=2/3',
    ]);
    expect(() => playwrightArgsForSpecs(['tests/product/workflows/output-handoff.spec.ts'], { shard: '2;rm' })).toThrow('Invalid shard');
  });

  it('writes compact pass/failure summaries instead of requiring the full log for triage', () => {
    const noisyLog = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`).join('\n');
    expect(compactFailureTail(noisyLog).split('\n')).toHaveLength(40);
    expect(formatCiSummary({
      title: 'Repository gate',
      command: 'npm run verify:full',
      durationSeconds: 2.34,
      exitCode: 1,
      output: noisyLog,
    })).toContain('Failure tail');
  });

  it('owns the non-browser gate once and routes the small browser lane independently', async () => {
    const packageJson = JSON.parse(await readFile(path.join(process.cwd(), 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
      workspaces: string[];
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const ci = await readFile(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
    const deploymentSmoke = await readFile(path.join(process.cwd(), '.github/workflows/deployment-smoke.yml'), 'utf8');
    const productionHealth = await readFile(path.join(process.cwd(), '.github/workflows/production-health.yml'), 'utf8');
    const scripts = packageJson.scripts;

    for (const workflow of [ci, deploymentSmoke, productionHealth]) {
      const runtimes = [...workflow.matchAll(/node-version: (\d+)/g)].map((match) => match[1]);
      expect(runtimes.length).toBeGreaterThan(0);
      expect(new Set(runtimes)).toEqual(new Set(['24']));
      expect(workflow).not.toMatch(/actions\/(?:checkout|setup-node)@v4/);
    }
    expect(deploymentSmoke.split('  production-smoke:')[1]).toContain('package-manager-cache: false');

    expect(scripts['test:infrastructure']).toBe('vitest run --config vitest.infrastructure.config.ts');
    expect(scripts['verify:focused']).toBe('node scripts/report-affected-verification.mjs --run');
    expect(scripts['architecture:report']).toBe('node scripts/check-architecture.mjs --report');
    expect(scripts['verify:full']).toBe([
      'npm run lint',
      'npm run typecheck',
      'npm run test:product',
      'npm run test:infrastructure',
      'npm run test:inventory:check',
      'npm run architecture:check',
      'npm run migrations:check',
      'npm run build',
    ].join(' && '));
    expect(scripts['test:inventory:check']).toBe('node scripts/report-test-inventory.mjs --check');

    expect(scripts['smoke:preview']).toBe('playwright test --grep @preview --workers=1');

    expect(scripts['smoke:hosted']).toBe('playwright test --config playwright.hosted.config.ts --workers=1');
    expect(scripts['verify:full']).not.toContain('playwright');
    expect(ci).toContain('browser-golden:');
    const browserCheckout = ci.split('  browser-golden:')[1]?.split('      - name: Route specialized verification')[0];
    expect(browserCheckout).toContain('fetch-depth: 0');
    expect(ci).toContain('--github-output');
    expect(ci).toContain('npx playwright install --with-deps chromium');
    expect(ci).toContain('npm run smoke:preview');
    expect(ci).toContain('CARDFORGE_BROWSER_ALL');
    expect(ci).toContain('browser_smoke_files');
    expect(ci).toContain('CARDFORGE_E2E_SERVER: production');
    expect(ci).toContain('fromJSON(needs.browser-route.outputs.browser_shards)');
    expect(ci.split('Audit production dependencies (advisory)')[1]?.split('- name:')[0]).toContain('continue-on-error: true');
    expect(deploymentSmoke).toContain('types: [vercel.deployment.success]');
    expect(deploymentSmoke).toContain("github.event.client_payload.git.ref == 'vercel-preview'");
    expect(deploymentSmoke).toContain("github.event.client_payload.git.ref == 'main'");
    expect(deploymentSmoke).toContain('npm run smoke:hosted');
    expect(deploymentSmoke).toContain('--category=deployment');
    expect(productionHealth).toContain('cron: "7 */6 * * *"');
    expect(packageJson.workspaces).toContain('scripts/hosted-verification');
    const hostedPackage = JSON.parse(await readFile(path.join(process.cwd(), 'scripts/hosted-verification/package.json'), 'utf8'));
    expect(hostedPackage.private).toBe(true);
    expect(hostedPackage.dependencies).toEqual({
      '@playwright/test': packageJson.devDependencies['@playwright/test'],
      jszip: packageJson.dependencies.jszip,
      parse5: packageJson.devDependencies.parse5,
    });
    for (const workflow of [deploymentSmoke, productionHealth]) {
      expect(workflow).toContain('npm ci --workspace @cardforge/hosted-verification --include-workspace-root=false --ignore-scripts');
    }
  });
});
