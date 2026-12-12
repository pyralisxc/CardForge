import { describe, expect, it } from 'vitest';

import { createConsentAccountSwitchHref } from '@/features/account/components/OAuthConsentAccountChoice';

describe('OAuth consent account choice', () => {
  it('signs in with a different account and returns to the same consent request', () => {
    const consent = '/oauth-consent?client_id=abc&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=s1';
    const href = createConsentAccountSwitchHref(consent);
    expect(href.startsWith('/sign-in?redirect_url=')).toBe(true);
    expect(decodeURIComponent(href.slice('/sign-in?redirect_url='.length))).toBe(consent);
  });

  it('never returns to an outside address', () => {
    expect(createConsentAccountSwitchHref('https://evil.example/oauth-consent')).toBe('/sign-in?redirect_url=%2Foauth-consent');
  });
});
