import { isClerkAuthConfigured } from '@/features/account/server';
import { getBillingConfigStatus } from '@/features/billing/server';
import { getSupabaseServerConfigStatus } from '@/infrastructure/database/supabaseServer';
import { getConfiguredPublicAppUrl, getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import { getAnalyticsConfigurationStatus } from '@/features/analytics/server';
import type { OwnerConnectedService } from '@/features/owner/lib/ownerOperations';
import { getMetaConfiguration } from '@/features/marketing-distribution/server';
import { resolveOwnerPublicationEnvironment } from '@/features/public-site/server';
import { getCanonicalOwnerAccountEmail } from '@/domain/entitlements';
import { getGoogleDriveProjectStorageConfiguration } from '@/features/project/server';

const missingEnvironment = (names: string[]): string[] => names.filter((name) => !process.env[name]?.trim());

/** Server settings each provider path reads at request time but the base readiness flags do not cover. */
const getRequiredRuntimeConfiguration = () => {
  const meta = getMetaConfiguration();
  const drive = getGoogleDriveProjectStorageConfiguration();
  return {
    clerkWebhook: missingEnvironment(['CLERK_WEBHOOK_SIGNING_SECRET']),
    googleDrive: [...drive.missing, ...missingEnvironment(['CARDFORGE_GOOGLE_PICKER_API_KEY'])],
    marketingDispatch: meta.publishingEnabled ? missingEnvironment(['CARDFORGE_MARKETING_DISPATCH_SECRET']) : [],
    errorAlerts: missingEnvironment(['CARDFORGE_ERROR_ALERT_EMAIL']),
  };
};

const describeMissing = (missing: string[]): string => `Missing ${missing.join(', ')}`;

const buildConnectedServices = ({
  analytics,
  analyticsProjectIdentityVerified,
  authConfigured,
  billing,
  configuredPublicAppUrl,
  emailDeliveryReady,
  emailProviderConfigured,
  required,
  supabaseConfigured,
}: {
  analytics: ReturnType<typeof getAnalyticsConfigurationStatus>;
  analyticsProjectIdentityVerified: boolean;
  authConfigured: boolean;
  billing: ReturnType<typeof getBillingConfigStatus>;
  configuredPublicAppUrl: string | null;
  emailDeliveryReady: boolean;
  emailProviderConfigured: boolean;
  required: ReturnType<typeof getRequiredRuntimeConfiguration>;
  supabaseConfigured: boolean;
}): OwnerConnectedService[] => {
  let supabaseProjectRef: string | null = null;
  try {
    const host = new URL(process.env.SUPABASE_URL ?? '').hostname;
    if (/^[a-z0-9]+\.supabase\.co$/.test(host)) supabaseProjectRef = host.split('.')[0];
  } catch { /* Unconfigured/custom URLs cannot identify a provider project. */ }
  const meta = getMetaConfiguration();
  const productAccessReady = billing.productAccessConfigured && billing.webhookConfigured;
  const billingReady = productAccessReady && billing.supportConfigured;
  const googleReportingIdentityReady = analytics.reportingConfigured && analyticsProjectIdentityVerified;
  const googleAnalyticsReady = analytics.measurementIdConfigured && googleReportingIdentityReady;
  const postHogReady = analytics.interactionCollectionConfigured && analytics.interactionReportingConfigured;

  return [
    {
      id: 'vercel',
      name: 'Vercel',
      category: 'Hosting & domain',
      identifier: 'pyralis-projects/card-forge',
      status: configuredPublicAppUrl ? 'ready' : 'attention',
      statusLabel: configuredPublicAppUrl ? 'Public URL configured' : 'Needs public URL',
      purpose: 'Hosts Preview and Production deployments with their own runtime configuration.',
      ownership: 'Vercel owns deployments and runtime settings; GitHub main owns the deployed code.',
      removalImpact: 'The public site, APIs, and production environment stop serving.',
      dashboardUrl: 'https://vercel.com/pyralis-projects/card-forge',
    },
    {
      id: 'clerk',
      name: 'Clerk',
      category: 'Authentication',
      identifier: 'CardForge configured authentication instance',
      status: authConfigured && required.clerkWebhook.length === 0 ? 'ready' : 'attention',
      statusLabel: !authConfigured
        ? 'Needs configuration'
        : (required.clerkWebhook.length > 0 ? `Account-deletion webhook: ${describeMissing(required.clerkWebhook)}` : 'Authentication ready'),
      purpose: 'Owns user identity, sessions, linked Google accounts, and trusted private access metadata.',
      ownership: 'Clerk owns identity records; CardForge interprets private role and entitlement metadata.',
      removalImpact: 'Sign-in and protected account, contributor, and owner access stop working.',
      dashboardUrl: 'https://dashboard.clerk.com/',
    },
    {
      id: 'google-authentication',
      name: 'Google Cloud — Authentication',
      category: 'Authentication',
      identifier: 'cardforge-authentication',
      status: 'reference',
      statusLabel: 'Provider-managed',
      purpose: 'Owns the production Google OAuth client connected to Clerk.',
      ownership: 'Google owns OAuth consent and credentials; Clerk owns the resulting CardForge session.',
      removalImpact: 'Google sign-in fails with a deleted-client authorization error.',
      dashboardUrl: 'https://console.cloud.google.com/auth/overview?project=cardforge-authentication',
    },
    {
      id: 'supabase',
      name: 'Supabase',
      category: 'Database & media',
      identifier: supabaseProjectRef ?? 'Configured Supabase project',
      status: supabaseConfigured ? 'ready' : 'attention',
      statusLabel: supabaseConfigured ? 'Database ready' : 'Needs configuration',
      purpose: 'Owns shared CardForge records, approved media, asset pipeline state, and durable operational history.',
      ownership: 'Supabase owns shared data and storage; browser-local creator projects remain outside it.',
      removalImpact: 'Shared libraries, owner settings, pipeline history, billing records, and public media fail.',
      dashboardUrl: supabaseProjectRef ? `https://supabase.com/dashboard/project/${supabaseProjectRef}` : 'https://supabase.com/dashboard/projects',
    },
    {
      id: 'stripe',
      name: 'Stripe',
      category: 'Payments',
      identifier: 'CardForge configured Stripe account',
      status: billingReady ? 'ready' : 'attention',
      statusLabel: billingReady ? 'Billing ready' : (productAccessReady ? 'Product access ready; support incomplete' : 'Needs configuration'),
      purpose: 'Owns Creator and Designer checkout, support payments, subscriptions, webhooks, and customer billing history.',
      ownership: 'Stripe is authoritative for money; CardForge projects access from verified provider events.',
      removalImpact: 'New checkout, billing portal access, and subscription reconciliation stop working.',
      dashboardUrl: 'https://dashboard.stripe.com/',
    },
    {
      id: 'resend',
      name: 'Resend',
      category: 'Email',
      identifier: 'cardforges.com',
      status: emailDeliveryReady ? 'ready' : 'attention',
      statusLabel: emailDeliveryReady ? 'Delivery ready' : (emailProviderConfigured ? 'Delivery settings incomplete' : 'Mailto fallback'),
      purpose: 'Sends transactional support and account email from the CardForge domain.',
      ownership: 'Resend owns delivery; CardForge owns message intent, recipients, and support history.',
      removalImpact: 'Server-delivered email falls back or fails; saved contact requests remain in CardForge.',
      dashboardUrl: 'https://resend.com/domains',
    },
    {
      id: 'google-drive-storage',
      name: 'Google Drive — Connected storage',
      category: 'Creator storage',
      identifier: 'CardForge Connected Storage OAuth client',
      status: required.googleDrive.length === 0 ? 'ready' : 'attention',
      statusLabel: required.googleDrive.length === 0 ? 'Connection ready' : describeMissing(required.googleDrive),
      purpose: 'Lets creators connect their own Google Drive to open, save and pick folders for CardForge Sets.',
      ownership: 'Google owns the files, sharing and OAuth consent; CardForge keeps only an encrypted refresh token per connection.',
      removalImpact: 'Creators cannot connect, open or save Drive Sets; browser and local-folder work is unaffected.',
      dashboardUrl: 'https://console.cloud.google.com/apis/credentials',
    },
    {
      id: 'error-alerts',
      name: 'Server error alerts',
      category: 'Operations',
      identifier: 'Resend email to the Owner',
      status: required.errorAlerts.length > 0 ? 'disabled' : (emailProviderConfigured && Boolean(process.env.CARDFORGE_EMAIL_FROM?.trim()) ? 'ready' : 'attention'),
      statusLabel: required.errorAlerts.length > 0
        ? 'Off until CARDFORGE_ERROR_ALERT_EMAIL is set'
        : (emailProviderConfigured && Boolean(process.env.CARDFORGE_EMAIL_FROM?.trim()) ? 'Alerts on' : 'Needs RESEND_API_KEY and CARDFORGE_EMAIL_FROM'),
      purpose: 'Emails the Owner about server failures (5xx responses, webhook and scheduled-job failures, render crashes, unexpected MCP tool errors).',
      ownership: 'CardForge records de-duplicated failure signatures in Supabase; Vercel runtime logs keep the full detail.',
      removalImpact: 'Failures are still logged in Vercel but nobody is told.',
      dashboardUrl: 'https://vercel.com/pyralis-projects/card-forge/logs',
    },
    {
      id: 'google-analytics-cloud',
      name: 'Google Cloud — Analytics',
      category: 'Measurement',
      identifier: 'cardforge-analytics',
      status: googleReportingIdentityReady && analytics.searchConsoleConfigured ? 'ready' : 'attention',
      statusLabel: googleReportingIdentityReady && analytics.searchConsoleConfigured
        ? 'Reporting access ready'
        : (analytics.reportingConfigured && !analyticsProjectIdentityVerified ? 'Service identity mismatch' : 'Needs reporting access'),
      purpose: 'Owns the least-privilege service account used for GA4 and Search Console owner reports.',
      ownership: 'Google Cloud owns the service identity; Analytics and Search Console own their records.',
      removalImpact: 'Owner reports lose Google data access; browser collection and Google indexing continue independently.',
      dashboardUrl: 'https://console.cloud.google.com/home/dashboard?project=cardforge-analytics',
    },
    {
      id: 'google-analytics',
      name: 'Google Analytics',
      category: 'Measurement',
      identifier: 'Property 549585753',
      status: googleAnalyticsReady ? (analytics.collectionEnabled ? 'ready' : 'disabled') : 'attention',
      statusLabel: googleAnalyticsReady ? (analytics.collectionEnabled ? 'Consented collection ready' : 'Reporting only') : 'Needs configuration',
      purpose: 'Owns consented acquisition, campaign, and product-adoption measurement.',
      ownership: 'Google owns measurement records; CardForge sends only approved events after consent.',
      removalImpact: 'Acquisition and adoption reporting disappears; the site continues operating.',
      dashboardUrl: 'https://analytics.google.com/analytics/web/#/a404377235p549585753',
    },
    {
      id: 'search-console',
      name: 'Google Search Console',
      category: 'Search discovery',
      identifier: 'sc-domain:cardforges.com',
      status: analytics.searchConsoleConfigured && analyticsProjectIdentityVerified ? 'ready' : 'attention',
      statusLabel: analytics.searchConsoleConfigured && analyticsProjectIdentityVerified
        ? 'Reporting ready'
        : (analytics.searchConsoleConfigured ? 'Service identity mismatch' : 'Needs reporting access'),
      purpose: 'Owns Google indexing, sitemap status, search queries, impressions, clicks, and position data.',
      ownership: 'Search Console owns discovery records independently of optional browser analytics.',
      removalImpact: 'CardForge loses search diagnostics and owner reports; Google may still index public pages.',
      dashboardUrl: 'https://search.google.com/search-console?resource_id=sc-domain%3Acardforges.com',
    },
    {
      id: 'posthog',
      name: 'PostHog',
      category: 'Product interactions',
      identifier: 'Project 555175',
      status: postHogReady ? (analytics.collectionEnabled ? 'ready' : 'disabled') : 'attention',
      statusLabel: postHogReady ? (analytics.collectionEnabled ? 'Consented events ready' : 'Collection disabled') : 'Needs configuration',
      purpose: 'Owns anonymous allow-listed interaction events used by the Owner Analytics screen.',
      ownership: 'PostHog owns event records; CardForge disables replay, autocapture, profiles, and private-page collection.',
      removalImpact: 'Interaction reporting disappears; core product behavior and GA4 remain available.',
      dashboardUrl: 'https://us.posthog.com/project/555175',
    },
    {
      id: 'meta',
      name: 'Meta',
      category: 'Social publishing',
      identifier: meta.appId || 'Not configured',
      status: meta.configured ? (meta.publishingEnabled ? (required.marketingDispatch.length === 0 ? 'ready' : 'attention') : 'disabled') : 'attention',
      statusLabel: meta.configured
        ? (meta.publishingEnabled
          ? (required.marketingDispatch.length === 0 ? 'Native publishing enabled' : `Scheduled dispatch: ${describeMissing(required.marketingDispatch)}`)
          : 'Configured, publishing disabled')
        : 'Needs app configuration',
      purpose: 'Owns Facebook Page and Instagram professional-account authorization and final publication APIs.',
      ownership: 'CardForge owns strategy, approval, scheduling, retries, and history; Meta owns the connected accounts and posts.',
      removalImpact: 'New Facebook and Instagram publication stops; CardForge campaigns, media, schedules, and history remain intact.',
      dashboardUrl: 'https://developers.facebook.com/apps/',
    },
    {
      id: 'github',
      name: 'GitHub',
      category: 'Source & releases',
      identifier: 'pyralisxc/CardForge',
      status: 'reference',
      statusLabel: 'Source of truth',
      purpose: 'Owns code history, pull requests, reviews, checks, and release traceability.',
      ownership: 'GitHub owns development history; CardForge and Supabase own runtime content and media history.',
      removalImpact: 'Development history, collaboration, and automated verification are lost; the deployed site does not immediately stop.',
      dashboardUrl: 'https://github.com/pyralisxc/CardForge',
    },
  ];
};

export const getOwnerIntegrationStatus = () => {
  const publicAppUrl = getPublicAppUrl();
  const configuredPublicAppUrl = getConfiguredPublicAppUrl();
  const analytics = getAnalyticsConfigurationStatus();
  const authConfigured = isClerkAuthConfigured();
  const billing = getBillingConfigStatus();
  const supabase = getSupabaseServerConfigStatus();
  const emailProviderConfigured = Boolean(process.env.RESEND_API_KEY);
  const emailDeliveryReady = emailProviderConfigured
    && Boolean(process.env.CARDFORGE_EMAIL_FROM)
    && Boolean(process.env.CARDFORGE_EMAIL_REPLY_TO);
  const analyticsProjectIdentityVerified = (process.env.CARDFORGE_GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim().toLowerCase() ?? '')
    .endsWith('@cardforge-analytics.iam.gserviceaccount.com');
  const required = getRequiredRuntimeConfiguration();
  return {
    publicationEnvironment: resolveOwnerPublicationEnvironment(process.env.VERCEL_ENV),
    site: { publicAppUrl, configuredPublicAppUrl, usingLocalFallback: !configuredPublicAppUrl, sitemapUrl: `${publicAppUrl}/sitemap.xml`, robotsUrl: `${publicAppUrl}/robots.txt` },
    authConfigured,
    billing,
    supabase,
    canonicalOwnerConfigured: Boolean(getCanonicalOwnerAccountEmail()),
    analytics,
    email: {
      contactMode: process.env.RESEND_API_KEY ? 'ready_for_server_delivery' as const : 'mailto' as const,
      resendConfigured: emailProviderConfigured,
      fromConfigured: Boolean(process.env.CARDFORGE_EMAIL_FROM),
      replyToConfigured: Boolean(process.env.CARDFORGE_EMAIL_REPLY_TO),
      missing: [!process.env.RESEND_API_KEY ? 'RESEND_API_KEY' : null, !process.env.CARDFORGE_EMAIL_FROM ? 'CARDFORGE_EMAIL_FROM' : null, !process.env.CARDFORGE_EMAIL_REPLY_TO ? 'CARDFORGE_EMAIL_REPLY_TO' : null].filter((value): value is string => Boolean(value)),
    },
    requiredConfiguration: required,
    connectedServices: buildConnectedServices({
      analytics,
      analyticsProjectIdentityVerified,
      authConfigured,
      billing,
      configuredPublicAppUrl,
      emailDeliveryReady,
      emailProviderConfigured,
      required,
      supabaseConfigured: supabase.configured,
    }),
  };
};
