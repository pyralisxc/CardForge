import 'server-only';

import { auth, clerkClient } from '@clerk/nextjs/server';

import { createApiErrorResponse } from '@/infrastructure/http/apiResponses';

/**
 * OAuth clients allowed to hold an Owner MCP token, identified by where the
 * authorization code may be delivered. Dynamically registered clients get a
 * new client id per connection, so the redirect target is the stable identity:
 * Claude (web, desktop, mobile), ChatGPT, and loopback for local Claude Code,
 * which can only deliver a code to the Owner's own machine.
 * Emergency override: CARDFORGE_OWNER_MCP_ALLOW_ANY_CLIENT=true (Owner-account
 * and token checks still apply).
 */
export const OWNER_MCP_ALLOWED_REDIRECT_ORIGINS: readonly string[] = [
  'https://claude.ai',
  'https://claude.com',
  'https://chatgpt.com',
  'https://chat.openai.com',
];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const isAllowedRedirectUri = (value: string): boolean => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (OWNER_MCP_ALLOWED_REDIRECT_ORIGINS.includes(url.origin)) return true;
  return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(url.hostname);
};

/** Every redirect URI must be an allowed target; a mixed list could send the code elsewhere. */
export const isAllowedOwnerOAuthClient = (redirectUris: readonly string[]): boolean => (
  redirectUris.length > 0 && redirectUris.every(isAllowedRedirectUri)
);

/**
 * A Client ID Metadata Document client (how Claude connects when the instance
 * publishes CIMD support) is identified by an https URL that Clerk fetched the
 * client's metadata from, so its origin is the client's verified identity.
 */
const cimdClientOrigin = (clientId: string): string | null => {
  if (!clientId.startsWith('https://')) return null;
  try {
    return new URL(clientId).origin;
  } catch {
    return null;
  }
};

export type OwnerOAuthClientDecision = 'allowed' | 'denied' | 'unavailable';

type RedirectUriLookup = (clientId: string) => Promise<readonly string[] | null>;

const lookupRedirectUris: RedirectUriLookup = async (clientId) => {
  const client = await clerkClient();
  const page = await client.oauthApplications.list({ nameQuery: clientId, limit: 10 });
  const application = page.data.find((candidate) => candidate.clientId === clientId);
  return application ? application.redirectUris : null;
};

const decisions = new Map<string, { decision: 'allowed' | 'denied'; expiresAt: number }>();
const ALLOWED_TTL_MS = 10 * 60 * 1000;
const DENIED_TTL_MS = 60 * 1000;

export const decideOwnerOAuthClient = async (
  clientId: string,
  lookup: RedirectUriLookup = lookupRedirectUris,
  now: number = Date.now(),
): Promise<OwnerOAuthClientDecision> => {
  if (process.env.CARDFORGE_OWNER_MCP_ALLOW_ANY_CLIENT === 'true') return 'allowed';
  const cimdOrigin = cimdClientOrigin(clientId);
  if (cimdOrigin) return OWNER_MCP_ALLOWED_REDIRECT_ORIGINS.includes(cimdOrigin) ? 'allowed' : 'denied';
  const cached = decisions.get(clientId);
  if (cached && cached.expiresAt > now) return cached.decision;
  let redirectUris: readonly string[] | null;
  try {
    redirectUris = await lookup(clientId);
  } catch (error) {
    console.error('Owner MCP OAuth client lookup failed:', error);
    return 'unavailable';
  }
  const decision = redirectUris && isAllowedOwnerOAuthClient(redirectUris) ? 'allowed' : 'denied';
  if (decision === 'denied') {
    console.warn('Owner MCP refused an OAuth client outside the allowlist:', {
      clientId,
      redirectOrigins: (redirectUris ?? []).map((uri) => { try { return new URL(uri).origin; } catch { return 'invalid'; } }),
    });
  }
  decisions.set(clientId, { decision, expiresAt: now + (decision === 'allowed' ? ALLOWED_TTL_MS : DENIED_TTL_MS) });
  return decision;
};

/** Test seam: forget cached client decisions. */
export const resetOwnerOAuthClientDecisions = () => decisions.clear();

/**
 * Refuse an Owner MCP request whose OAuth token was issued to a client that is
 * not Claude, ChatGPT or a local loopback client. Returns null when the request
 * may continue, including when no token is present so the MCP auth layer can
 * answer with its normal sign-in challenge.
 */
export const rejectUnlistedOwnerOAuthClient = async (): Promise<Response | null> => {
  const clerkAuth = await auth({ acceptsToken: 'oauth_token' });
  if (!clerkAuth.isAuthenticated || !clerkAuth.clientId) return null;
  const decision = await decideOwnerOAuthClient(clerkAuth.clientId);
  if (decision === 'allowed') return null;
  return decision === 'denied'
    ? createApiErrorResponse(403, 'owner_oauth_client_not_allowed', 'The CardForge Owner connection only works from Claude or ChatGPT.')
    : createApiErrorResponse(503, 'owner_account_unavailable', 'CardForge could not confirm this Owner connection right now. Try again shortly.');
};
