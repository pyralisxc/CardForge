import { PLAN_LABELS, formatPlanLabel, type Plan, type RoleTag } from './plan';

export type ProjectCapabilities = {
  canPreview: boolean;
  canGenerate: boolean;
  canExportClean: boolean;
  canUseProjectFiles: boolean;
};

export type ExportEntitlementCopy = {
  /** The plan name, with the role as a tag when the account has one. */
  modeLabel: string;
  planLabel: string;
  roleTag: string | null;
  canExportClean: boolean;
  gateMessage: string | null;
  projectFileGateMessage: string | null;
  panelMessage: string;
};

type LocalEnvironment = Partial<Record<'NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS', string>>;

export const getProjectCapabilities = (plan: Plan): ProjectCapabilities => ({
  canPreview: true,
  canGenerate: true,
  canExportClean: plan !== 'free',
  // A creator's portable work belongs to them. CardForge plans improve the
  // finished output and CardForge-operated services; they never hold project
  // packages, local folders, or the creator's connected provider hostage.
  canUseProjectFiles: true,
});

export const isWatermarkRequired = (canExportClean: boolean): boolean =>
  !canExportClean;

/**
 * Local development without sign-in has no account to read a plan from. One
 * setting turns on clean exports there. It is read only when sign-in is not
 * configured, so it can never change what a real account gets.
 */
export const readLocalCleanExports = (env?: LocalEnvironment): boolean => {
  const value = (env ?? {
    NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: process.env.NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS,
  }).NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS;
  return value === 'true' || value === '1';
};

export const FREE_EXPORT_GATE_MESSAGE =
  'Free PDF, PNG and JPEG exports, including Tabletop Simulator sheets, include the CardForge watermark. Creator Pass removes it from finished files.';

export const getExportGateMessage = (plan: Plan): string | null =>
  getProjectCapabilities(plan).canExportClean ? null : FREE_EXPORT_GATE_MESSAGE;

const ROLE_TAG_LABELS: Record<Exclude<RoleTag, null>, string> = {
  owner: 'Owner',
  contributor: 'Contributor',
};

export const getExportEntitlementCopy = (
  plan: Plan,
  role: RoleTag = null,
  endsAt: string | null = null,
): ExportEntitlementCopy => {
  const canExportClean = getProjectCapabilities(plan).canExportClean;
  const planLabel = formatPlanLabel(plan, endsAt);
  const roleTag = role ? ROLE_TAG_LABELS[role] : null;
  return {
    modeLabel: roleTag ? `${planLabel} · ${roleTag}` : planLabel,
    planLabel,
    roleTag,
    canExportClean,
    gateMessage: getExportGateMessage(plan),
    projectFileGateMessage: null,
    panelMessage: canExportClean
      ? 'Watermark-free PNG, PDF, and ZIP downloads and portable project files are available. Local projects remain unlimited on this device.'
      : `Build unlimited local Templates and card sets, keep portable project files in your own locations, and download watermarked finished files. ${PLAN_LABELS.creator} removes the watermark.`,
  };
};

export * from './plan';
export * from './ownerAccess';
export * from './verifiedEmail';
