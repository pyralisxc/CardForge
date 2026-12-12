import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn(), clerkClient: vi.fn() }));

import {
  decideOwnerOAuthClient,
  isAllowedOwnerOAuthClient,
  resetOwnerOAuthClientDecisions,
} from '@/features/owner/server/mcpOwnerClientPolicy';

describe('Owner MCP OAuth client allowlist', () => {
  beforeEach(() => resetOwnerOAuthClientDecisions());

  it('allows Claude, ChatGPT and loopback redirect targets only', () => {
    expect(isAllowedOwnerOAuthClient(['https://claude.ai/api/mcp/auth_callback'])).toBe(true);
    expect(isAllowedOwnerOAuthClient(['https://claude.com/api/mcp/auth_callback'])).toBe(true);
    expect(isAllowedOwnerOAuthClient(['https://chatgpt.com/connector_platform_oauth_redirect'])).toBe(true);
    expect(isAllowedOwnerOAuthClient(['http://localhost:53682/callback', 'http://127.0.0.1:8080/cb'])).toBe(true);
    expect(isAllowedOwnerOAuthClient(['https://claude.ai.example.com/callback'])).toBe(false);
    expect(isAllowedOwnerOAuthClient(['https://claude.ai/cb', 'https://attacker.example/cb'])).toBe(false);
    expect(isAllowedOwnerOAuthClient([])).toBe(false);
    expect(isAllowedOwnerOAuthClient(['not a url'])).toBe(false);
  });

  it('denies an unknown client and reports an unavailable lookup without allowing it', async () => {
    await expect(decideOwnerOAuthClient('known', async () => ['https://claude.ai/api/mcp/auth_callback'])).resolves.toBe('allowed');
    await expect(decideOwnerOAuthClient('missing', async () => null)).resolves.toBe('denied');
    await expect(decideOwnerOAuthClient('other', async () => ['https://evil.example/cb'])).resolves.toBe('denied');
    await expect(decideOwnerOAuthClient('flaky', async () => { throw new Error('Clerk down'); })).resolves.toBe('unavailable');
  });

  it('trusts a metadata-document client by the origin of its client id without a lookup', async () => {
    const lookup = vi.fn(async () => null);
    await expect(decideOwnerOAuthClient('https://claude.ai/oauth/mcp-oauth-client-metadata', lookup)).resolves.toBe('allowed');
    await expect(decideOwnerOAuthClient('https://claude.ai.evil.example/metadata', lookup)).resolves.toBe('denied');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('caches a decision briefly so each call does not hit Clerk', async () => {
    const lookup = vi.fn(async () => ['https://chatgpt.com/connector_platform_oauth_redirect']);
    await decideOwnerOAuthClient('client', lookup, 0);
    await decideOwnerOAuthClient('client', lookup, 1_000);
    expect(lookup).toHaveBeenCalledTimes(1);
    await decideOwnerOAuthClient('client', lookup, 11 * 60 * 1000);
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
