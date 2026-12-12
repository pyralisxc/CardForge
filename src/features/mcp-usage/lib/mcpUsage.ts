import type { AccessMode, PaidPlan } from '@/domain/entitlements';

export const MCP_USAGE_PLAN_KEYS = ['free', 'creator', 'designer', 'enterprise'] as const;
export type McpUsagePlanKey = typeof MCP_USAGE_PLAN_KEYS[number];

export interface McpAllowance {
  planKey: McpUsagePlanKey;
  displayName: string;
  description: string;
  featureSummary: string;
  ctaLabel: string;
  priceLabel: string;
  priceNote: string;
  isVisible: boolean;
  monthlyActionLimit: number;
  dailySafetyLimit: number;
  onlineStorageLimitBytes: number;
  draftRetentionHours: number;
  priceAuthority?: 'fixed' | 'stripe' | 'inquiry';
  priceAvailable?: boolean;
}

export interface McpAccountUsageSummary {
  allowance: McpAllowance;
  availablePlans: McpAllowance[];
  currentMonthStart: string;
  dailyActionUnits: number;
  documentBytes: number;
  documentCount: number;
  failedCalls: number;
  mcpAccessAvailable: boolean;
  monthlyActionUnits: number;
  observationOnly: true;
  requestBytes: number;
  responseBytes: number;
  successfulCalls: number;
  toolCalls: number;
}

export interface McpUsageAccessContext {
  accountUserId: string | null;
  accessMode: AccessMode;
  isOwner: boolean;
  isSignedIn: boolean;
  paidPlan: PaidPlan | null;
}

export interface McpOwnerUsageSummary {
  activeUsers: number;
  currentMonthStart: string;
  documentBytes: number;
  documentCount: number;
  durationMs: number;
  failedCalls: number;
  monthlyActionUnits: number;
  requestBytes: number;
  responseBytes: number;
  successfulCalls: number;
  toolCalls: number;
}

export interface McpOwnerUsageDashboard {
  allowances: McpAllowance[];
  observationOnly: true;
  summary: McpOwnerUsageSummary;
}

const gibibytes = (value: number) => value * 1024 * 1024 * 1024;
const mebibytes = (value: number) => value * 1024 * 1024;

export const DEFAULT_MCP_ALLOWANCES: McpAllowance[] = [
  { planKey: 'free', displayName: 'Free', priceLabel: '$0', priceNote: 'No card required', description: 'The full studio for free: keep your Sets on this device, in a folder on your computer, or in your own Google Drive.', featureSummary: 'The full Desk and design tools\nKeep Sets on this device, in a folder or in your Google Drive', ctaLabel: 'Start creating', isVisible: true, monthlyActionLimit: 30, dailySafetyLimit: 5, onlineStorageLimitBytes: mebibytes(250), draftRetentionHours: 12 },
  { planKey: 'creator', displayName: 'Creator Pass', priceLabel: '$8.99', priceNote: 'per month', description: 'For regular creators who want watermark-free exports and more room to work from ChatGPT or Claude.', featureSummary: 'Everything in Free\nWatermark-free exports', ctaLabel: 'Choose Creator', isVisible: true, monthlyActionLimit: 300, dailySafetyLimit: 50, onlineStorageLimitBytes: gibibytes(2), draftRetentionHours: 24 },
  { planKey: 'designer', displayName: 'Designer Pass', priceLabel: '$19.99', priceNote: 'per month', description: 'For high-volume creators and approved contributors who want the most room to work from ChatGPT or Claude.', featureSummary: 'Everything in Creator\nContributor tools when approved', ctaLabel: 'Choose Designer', isVisible: true, monthlyActionLimit: 1_000, dailySafetyLimit: 150, onlineStorageLimitBytes: gibibytes(10), draftRetentionHours: 48 },
  { planKey: 'enterprise', displayName: 'Business Solutions', priceLabel: 'Custom', priceNote: 'Built around your team', description: 'For teams that need a CardForge workflow, integrations, capacity and support set up around them.', featureSummary: 'Capacity set up for your team\nTeam workflow consultation\nIntegration planning\nDirect business support', ctaLabel: 'Talk with CardForge', isVisible: true, monthlyActionLimit: 10_000, dailySafetyLimit: 1_000, onlineStorageLimitBytes: gibibytes(100), draftRetentionHours: 168 },
];

export interface ProductAccessPriceProjection {
  available: boolean;
  priceLabel: string;
  priceNote: string;
}

export const applyProductAccessPricePresentation = (
  allowances: McpAllowance[],
  prices: Partial<Record<'creator' | 'designer', ProductAccessPriceProjection>>,
): McpAllowance[] => allowances.map((allowance) => {
  if (allowance.planKey === 'free') {
    return {
      ...allowance,
      priceAuthority: 'fixed',
      priceAvailable: true,
    };
  }
  if (allowance.planKey === 'enterprise') {
    return {
      ...allowance,
      priceAuthority: 'inquiry',
      priceAvailable: true,
    };
  }
  const providerPrice = prices[allowance.planKey];
  return {
    ...allowance,
    priceLabel: providerPrice?.priceLabel ?? 'Unavailable',
    priceNote: providerPrice?.priceNote ?? 'Stripe price temporarily unavailable',
    priceAuthority: 'stripe',
    priceAvailable: providerPrice?.available === true,
  };
});

export const isMcpUsagePlanKey = (value: unknown): value is McpUsagePlanKey => (
  typeof value === 'string' && (MCP_USAGE_PLAN_KEYS as readonly string[]).includes(value)
);

export const resolveMcpUsagePlanKey = ({
  accessMode,
  isOwner,
  paidPlan,
}: {
  accessMode: AccessMode;
  isOwner: boolean;
  paidPlan?: PaidPlan | null;
}): McpUsagePlanKey => {
  if (isOwner || accessMode === 'contributor') return 'designer';
  if (accessMode === 'paid' && paidPlan === 'designer') return 'designer';
  return accessMode === 'paid' ? 'creator' : 'free';
};

export const getDefaultMcpAllowance = (planKey: McpUsagePlanKey): McpAllowance => (
  DEFAULT_MCP_ALLOWANCES.find((allowance) => allowance.planKey === planKey)
  ?? DEFAULT_MCP_ALLOWANCES[0]
);

export const isMcpAvailableForAccount = ({
  isSignedIn,
}: {
  isSignedIn: boolean;
}): boolean => isSignedIn;

export const METERED_MCP_TOOL_NAMES = new Set([
  'attach_template_artwork',
  'create_editable_template',
  'update_editable_template',
  'upsert_card',
  'upsert_card_set',
  'upsert_cards',
]);

export const isMeteredMcpToolName = (toolName: string): boolean => METERED_MCP_TOOL_NAMES.has(toolName);
/**
 * Enforced agent (MCP) limits. This is the single place to change how much an
 * assistant may do per plan. Monthly/daily allowances above are shown to people
 * and recorded as observations; these hourly limits are enforced on every tool
 * call. Owner has its own tier so Owner operations never share a Creator budget.
 */
export type AgentRateTier = McpUsagePlanKey | 'owner';

export interface AgentRateLimits {
  /** Weighted tool-call units per rolling hour, across every CardForge MCP endpoint. */
  actionUnitsPerHour: number;
  /** Uncached server-side canonical renders per rolling hour. */
  uncachedRendersPerHour: number;
  /** Studio Template draft creations and revisions per rolling hour. */
  draftWritesPerHour: number;
  /** Server-side Chromium renders one account may run at the same time. */
  concurrentRenders: number;
}

export const AGENT_RATE_LIMITS: Record<AgentRateTier, AgentRateLimits> = {
  free: { actionUnitsPerHour: 60, uncachedRendersPerHour: 10, draftWritesPerHour: 20, concurrentRenders: 1 },
  creator: { actionUnitsPerHour: 300, uncachedRendersPerHour: 60, draftWritesPerHour: 60, concurrentRenders: 1 },
  designer: { actionUnitsPerHour: 600, uncachedRendersPerHour: 120, draftWritesPerHour: 120, concurrentRenders: 2 },
  enterprise: { actionUnitsPerHour: 1_200, uncachedRendersPerHour: 240, draftWritesPerHour: 240, concurrentRenders: 2 },
  owner: { actionUnitsPerHour: 1_200, uncachedRendersPerHour: 240, draftWritesPerHour: 240, concurrentRenders: 2 },
};

/** Server-side Chromium renders allowed at once across all accounts. */
export const AGENT_GLOBAL_CONCURRENT_RENDERS = 4;

/** Tools that can start a server-side Chromium render cost more than ordinary reads and writes. */
export const AGENT_RENDER_TOOL_WEIGHT = 5;
export const AGENT_RENDER_TOOL_NAMES = new Set([
  'export_saved_source',
  'preview_card_set',
  'preview_cards',
  'preview_saved_source',
  'preview_template_draft',
]);

export const agentToolWeight = (toolName: string): number => (
  AGENT_RENDER_TOOL_NAMES.has(toolName) ? AGENT_RENDER_TOOL_WEIGHT : 1
);

export const resolveAgentRateTier = ({
  accessMode,
  isOwner,
  paidPlan,
}: {
  accessMode?: AccessMode | null;
  isOwner?: boolean | null;
  paidPlan?: PaidPlan | null;
}): AgentRateTier => {
  if (isOwner === true) return 'owner';
  return resolveMcpUsagePlanKey({ accessMode: accessMode ?? 'free', isOwner: false, paidPlan: paidPlan ?? null });
};

export const getAgentRateLimits = (tier: AgentRateTier): AgentRateLimits => AGENT_RATE_LIMITS[tier] ?? AGENT_RATE_LIMITS.free;
