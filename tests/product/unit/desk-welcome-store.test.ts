import { describe, expect, it } from 'vitest';

import { deskWelcomeAccountIdOf, parseDeskWelcomeAnswers } from '@/features/desk/lib/deskWelcomeStore';

describe('Desk Welcome answers', () => {
  it('reads a stored answer and drops unknown interests', () => {
    const parsed = parseDeskWelcomeAnswers(JSON.stringify({
      version: 1, interests: ['playing-cards', 'not-a-choice'], note: 'A deck for my class', start: 'standard-deck', answeredAt: '2026-12-12T00:00:00.000Z',
    }));
    expect(parsed).toEqual({ version: 1, interests: ['playing-cards'], note: 'A deck for my class', start: 'standard-deck', answeredAt: '2026-12-12T00:00:00.000Z' });
  });

  it('treats missing, malformed or unknown records as unanswered', () => {
    expect(parseDeskWelcomeAnswers(undefined)).toBeNull();
    expect(parseDeskWelcomeAnswers('{not json')).toBeNull();
    expect(parseDeskWelcomeAnswers(JSON.stringify({ version: 2, start: 'blank' }))).toBeNull();
    expect(parseDeskWelcomeAnswers(JSON.stringify({ version: 1, start: 'everything' }))).toBeNull();
  });

  it('caps the free-text note', () => {
    const parsed = parseDeskWelcomeAnswers(JSON.stringify({ version: 1, note: 'x'.repeat(500), start: 'blank' }));
    expect(parsed?.note).toHaveLength(280);
  });

  it('asks only signed-in accounts', () => {
    expect(deskWelcomeAccountIdOf('account:user_123')).toBe('user_123');
    expect(deskWelcomeAccountIdOf('guest')).toBeNull();
    expect(deskWelcomeAccountIdOf('local')).toBeNull();
  });
});
