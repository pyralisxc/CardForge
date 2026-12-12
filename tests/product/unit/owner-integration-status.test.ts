import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { getOwnerIntegrationStatus } from '@/features/owner/server';

describe('owner integration status', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps email in mailto mode until delivery env vars are configured', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_URL', '');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('CARDFORGE_EMAIL_FROM', '');
    vi.stubEnv('CARDFORGE_EMAIL_REPLY_TO', '');

    const status = getOwnerIntegrationStatus();

    expect(status.site.publicAppUrl).toBe('http://localhost:9002');
    expect(status.site.usingLocalFallback).toBe(true);
    expect(status.email.contactMode).toBe('mailto');
    expect(status.email.resendConfigured).toBe(false);
    expect(status.email.missing).toEqual([
      'RESEND_API_KEY',
      'CARDFORGE_EMAIL_FROM',
      'CARDFORGE_EMAIL_REPLY_TO',
    ]);
    expect(status.connectedServices.find((service) => service.id === 'resend')).toMatchObject({
      status: 'attention',
      statusLabel: 'Mailto fallback',
    });
  });

  it('reports server delivery readiness when transactional email env vars are present', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://cardforges.com');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('CARDFORGE_EMAIL_FROM', 'CardForge <notifications@example.test>');
    vi.stubEnv('CARDFORGE_EMAIL_REPLY_TO', 'support@example.test');

    const status = getOwnerIntegrationStatus();

    expect(status.site.publicAppUrl).toBe('https://cardforges.com');
    expect(status.site.usingLocalFallback).toBe(false);
    expect(status.site.sitemapUrl).toBe('https://cardforges.com/sitemap.xml');
    expect(status.site.robotsUrl).toBe('https://cardforges.com/robots.txt');
    expect(status.email.contactMode).toBe('ready_for_server_delivery');
    expect(status.email.resendConfigured).toBe(true);
    expect(status.email.fromConfigured).toBe(true);
    expect(status.email.replyToConfigured).toBe(true);
    expect(status.email.missing).toEqual([]);
    expect(status.connectedServices.find((service) => service.id === 'resend')).toMatchObject({
      status: 'ready',
      statusLabel: 'Delivery ready',
    });
  });

  it('does not attribute Google reporting readiness to the wrong Cloud project', () => {
    vi.stubEnv('CARDFORGE_GOOGLE_ANALYTICS_PROPERTY_ID', '123456');
    vi.stubEnv('CARDFORGE_GOOGLE_SERVICE_ACCOUNT_EMAIL', 'reports@another-project.iam.gserviceaccount.com');
    vi.stubEnv('CARDFORGE_GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY', 'test-private-key');
    vi.stubEnv('CARDFORGE_GOOGLE_SEARCH_CONSOLE_SITE_URL', 'sc-domain:cardforges.com');

    const status = getOwnerIntegrationStatus();

    expect(status.connectedServices.find((service) => service.id === 'google-analytics-cloud')).toMatchObject({
      identifier: 'cardforge-analytics',
      status: 'attention',
      statusLabel: 'Service identity mismatch',
    });
  });

  it('reports one unambiguous owner publisher instead of mere allowlist presence', () => {
    vi.stubEnv('CARDFORGE_OWNER_ACCOUNT_EMAILS', 'owner@example.com,legacy@example.com');
    expect(getOwnerIntegrationStatus().canonicalOwnerConfigured).toBe(false);

    vi.stubEnv('CARDFORGE_OWNER_ACCOUNT_EMAILS', 'pyraliscameron@gmail.com');
    expect(getOwnerIntegrationStatus().canonicalOwnerConfigured).toBe(true);
  });

  it('reports configured Preview providers without hard-coded Production identities', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://preview.example.test');
    vi.stubEnv('SUPABASE_URL', 'https://mjdugheniazuiqoefnnb.supabase.co');
    const snapshot = getOwnerIntegrationStatus();
    expect(snapshot.publicationEnvironment).toBe('preview');
    const services = snapshot.connectedServices;
    expect(services.find((service) => service.id === 'vercel')?.statusLabel).toBe('Public URL configured');
    expect(services.find((service) => service.id === 'supabase')).toMatchObject({ identifier: 'mjdugheniazuiqoefnnb', dashboardUrl: 'https://supabase.com/dashboard/project/mjdugheniazuiqoefnnb' });
    expect(services.find((service) => service.id === 'clerk')?.identifier).not.toContain('production');
  });

  it('keeps provider ownership and destructive-impact links visible to the owner', () => {
    const status = getOwnerIntegrationStatus();
    const googleAuthentication = status.connectedServices.find((service) => service.id === 'google-authentication');

    expect(googleAuthentication).toMatchObject({
      identifier: 'cardforge-authentication',
      dashboardUrl: 'https://console.cloud.google.com/auth/overview?project=cardforge-authentication',
      status: 'reference',
    });
    expect(googleAuthentication?.removalImpact).toContain('Google sign-in fails');
    expect(status.connectedServices.map((service) => service.id)).toEqual(expect.arrayContaining([
      'vercel',
      'clerk',
      'supabase',
      'stripe',
      'google-analytics-cloud',
      'google-analytics',
      'search-console',
      'posthog',
      'meta',
      'github',
    ]));
  });
  it('names provider settings that request paths need but base readiness does not cover', () => {
    vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'pk_test');
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test');
    vi.stubEnv('CLERK_WEBHOOK_SIGNING_SECRET', '');
    vi.stubEnv('CARDFORGE_GOOGLE_STORAGE_CLIENT_ID', 'client');
    vi.stubEnv('CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET', '');
    vi.stubEnv('CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY', 'key');
    vi.stubEnv('CARDFORGE_GOOGLE_PICKER_API_KEY', '');
    vi.stubEnv('CARDFORGE_ERROR_ALERT_EMAIL', '');

    const status = getOwnerIntegrationStatus();
    const services = status.connectedServices;

    expect(status.requiredConfiguration.clerkWebhook).toEqual(['CLERK_WEBHOOK_SIGNING_SECRET']);
    expect(services.find((service) => service.id === 'clerk')).toMatchObject({
      status: 'attention',
      statusLabel: 'Account-deletion webhook: Missing CLERK_WEBHOOK_SIGNING_SECRET',
    });
    expect(services.find((service) => service.id === 'google-drive-storage')).toMatchObject({
      status: 'attention',
      statusLabel: 'Missing CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET, CARDFORGE_GOOGLE_PICKER_API_KEY',
    });
    expect(services.find((service) => service.id === 'error-alerts')).toMatchObject({
      status: 'disabled',
      statusLabel: 'Off until CARDFORGE_ERROR_ALERT_EMAIL is set',
    });
  });

  it('flags the scheduled social dispatcher only when native publishing is on', () => {
    vi.stubEnv('CARDFORGE_META_APP_ID', 'app');
    vi.stubEnv('CARDFORGE_META_APP_SECRET', 'secret');
    vi.stubEnv('CARDFORGE_META_LOGIN_CONFIGURATION_ID', 'login');
    vi.stubEnv('CARDFORGE_META_GRAPH_API_VERSION', 'v23.0');
    vi.stubEnv('CARDFORGE_SOCIAL_TOKEN_ENCRYPTION_KEY', 'key');
    vi.stubEnv('CARDFORGE_MARKETING_DISPATCH_SECRET', '');
    vi.stubEnv('CARDFORGE_META_PUBLISHING_ENABLED', 'false');
    expect(getOwnerIntegrationStatus().connectedServices.find((service) => service.id === 'meta')?.status).toBe('disabled');

    vi.stubEnv('CARDFORGE_META_PUBLISHING_ENABLED', 'true');
    expect(getOwnerIntegrationStatus().connectedServices.find((service) => service.id === 'meta')).toMatchObject({
      status: 'attention',
      statusLabel: 'Scheduled dispatch: Missing CARDFORGE_MARKETING_DISPATCH_SECRET',
    });
  });

  it('reports error alerts as on once a recipient and the Resend sender exist', () => {
    vi.stubEnv('CARDFORGE_ERROR_ALERT_EMAIL', 'owner@example.test');
    vi.stubEnv('RESEND_API_KEY', '');
    expect(getOwnerIntegrationStatus().connectedServices.find((service) => service.id === 'error-alerts')?.status).toBe('attention');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('CARDFORGE_EMAIL_FROM', 'CardForge <alerts@example.test>');
    expect(getOwnerIntegrationStatus().connectedServices.find((service) => service.id === 'error-alerts')).toMatchObject({
      status: 'ready',
      statusLabel: 'Alerts on',
    });
  });
});
