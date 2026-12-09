import { describe, expect, it } from 'vitest';
import { trimEdgeChar } from '@/shared/text';

describe('trimEdgeChar', () => {
  it('trims repeated edge characters only', () => {
    expect(trimEdgeChar('__a_b__', '_')).toBe('a_b');
    expect(trimEdgeChar('___', '_')).toBe('');
    expect(trimEdgeChar('abc', '-')).toBe('abc');
  });
  it('stays fast on long inputs', () => {
    const start = Date.now();
    trimEdgeChar(`${'_'.repeat(200000)}x${'_'.repeat(200000)}`, '_');
    expect(Date.now() - start).toBeLessThan(500);
  });
});
