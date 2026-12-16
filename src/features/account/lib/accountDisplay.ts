export interface AccountDisplayInput {
  displayName?: string | null;
  email?: string | null;
}

import { getExportEntitlementCopy, type Plan, type RoleTag } from '@/domain/entitlements';

export interface AccountAccessDisplayInput {
  plan: Plan;
  planEndsAt: string | null;
  role: RoleTag;
}

/** One plan name everywhere, with Owner or Contributor as a tag: "Designer Pass · Owner". */
export function getAccountAccessLabel({ plan, planEndsAt, role }: AccountAccessDisplayInput): string {
  return getExportEntitlementCopy(plan, role, planEndsAt).modeLabel;
}

export function getAccountDisplayName({ displayName, email }: AccountDisplayInput): string | null {
  const cleanDisplayName = displayName?.trim();
  if (cleanDisplayName) {
    return cleanDisplayName.split(/\s+/)[0] ?? cleanDisplayName;
  }

  const cleanEmail = email?.trim();
  if (cleanEmail) {
    return cleanEmail.split('@')[0] || cleanEmail;
  }

  return null;
}

export function toPossessiveName(name: string): string {
  const cleanName = name.trim();
  return cleanName.endsWith('s') ? `${cleanName}'` : `${cleanName}'s`;
}

export function buildForgeTitle({
  displayName,
  email,
  tierLabel,
  isAnonymous,
  isSetupIncomplete,
}: AccountDisplayInput & {
  tierLabel: string;
  isAnonymous: boolean;
  isSetupIncomplete: boolean;
}): string {
  if (isSetupIncomplete) return 'Connect Clerk to enable accounts';
  if (isAnonymous) return 'Your CardForge account';

  const name = getAccountDisplayName({ displayName, email });
  if (!name) return `Your account: ${tierLabel}`;

  return `${toPossessiveName(name)} account: ${tierLabel}`;
}
