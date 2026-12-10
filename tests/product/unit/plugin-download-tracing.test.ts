import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The download route reads these files at runtime on Vercel; files missing from
// outputFileTracingIncludes are absent there and the route answers 503.
describe('plugin download file tracing', () => {
  it('includes every brand asset the packager reads', () => {
    const core = readFileSync('scripts/plugin-package-core.mjs', 'utf8');
    const config = readFileSync('next.config.ts', 'utf8');
    for (const [, file] of core.matchAll(/ROOT, '(public\/[^']+)'/gu)) expect(config).toContain(`'${file}'`);
  });
});
