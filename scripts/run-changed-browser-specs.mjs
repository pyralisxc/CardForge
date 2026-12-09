import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const playwrightPatternsForSpecs = (specs, root = process.cwd()) => {
  if (!Array.isArray(specs) || specs.some((file) => typeof file !== 'string')) throw new Error('Expected a JSON array of browser specification paths.');
  return specs.map((file) => {
    if (!file.startsWith('tests/product/workflows/') || !file.endsWith('.spec.ts') || file.split('/').includes('..') || !existsSync(path.join(root, file))) {
      throw new Error(`Invalid browser specification: ${file}`);
    }
    return `${file.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`;
  });
};

// Changed specs run only their @golden tests (the guard that matters); the rest
// of a touched file belongs to the scheduled and release-candidate lanes.
export const playwrightArgsForSpecs = (specs, { root = process.cwd(), shard = '' } = {}) => {
  if (shard && !/^[1-9]\d*\/[1-9]\d*$/u.test(shard)) throw new Error(`Invalid shard: ${shard}`);
  return ['test', ...playwrightPatternsForSpecs(specs, root), '--grep', '@golden', '--workers=1', '--pass-with-no-tests', ...(shard ? [`--shard=${shard}`] : [])];
};

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const specs = JSON.parse(process.env.CHANGED_BROWSER_SPECS ?? '[]');
    if (specs.length) {
      const args = playwrightArgsForSpecs(specs, { shard: process.env.CARDFORGE_BROWSER_SHARD ?? '' });
      const result = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', ...args], { stdio: 'inherit' });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
