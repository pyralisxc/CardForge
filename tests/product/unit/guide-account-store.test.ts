import { afterEach, expect, it, vi } from 'vitest';
import { guideAccountIdOf, readAccountGuide, writeAccountGuide } from '@/features/guide/lib/guideAccountStore';

// Signed-in Guide progress lives on the account (Clerk user metadata) so it follows the person to every device.
const withClerk = (user: object | null) => vi.stubGlobal('window', { Clerk: { loaded: true, user } });
afterEach(() => vi.unstubAllGlobals());

it('only account scopes have an account copy', () => {
  expect(guideAccountIdOf('account:user_123')).toBe('user_123');
  expect(guideAccountIdOf('account:a%2Fb')).toBe('a/b');
  expect(guideAccountIdOf('guest')).toBeNull();
  expect(guideAccountIdOf('local')).toBeNull();
});

it('reads the account copy, and never another account\'s', async () => {
  withClerk({ id: 'user_1', unsafeMetadata: { cardforgeGuide: JSON.stringify({ welcome: 'started' }) } });
  await expect(readAccountGuide('account:user_1')).resolves.toEqual({ welcome: 'started' });
  withClerk({ id: 'user_1', unsafeMetadata: {} });
  await expect(readAccountGuide('account:user_1')).resolves.toBeNull();
  withClerk({ id: 'user_2', unsafeMetadata: { cardforgeGuide: '{}' } });
  await expect(readAccountGuide('account:user_1')).resolves.toBe('unavailable');
  await expect(readAccountGuide('guest')).resolves.toBe('unavailable');
});

it('writes the whole record as one string so a Restart is not merged back', async () => {
  const updateMetadata = vi.fn(async () => undefined);
  withClerk({ id: 'user_1', unsafeMetadata: { other: 1 }, updateMetadata });
  await writeAccountGuide('account:user_1', { steps: {} });
  expect(updateMetadata).toHaveBeenCalledWith({ unsafeMetadata: { cardforgeGuide: '{"steps":{}}' } });
  await writeAccountGuide('guest', { steps: {} });
  expect(updateMetadata).toHaveBeenCalledTimes(1);
});
