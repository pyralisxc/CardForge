import type { OwnerAccess } from '@/domain/entitlements';
import { getCurrentCardforgeUserAccess } from '@/features/account/server';

export const getCurrentOwnerAccess = async (): Promise<OwnerAccess & { userId: string | null; email: string | null }> => {
  const access = await getCurrentCardforgeUserAccess();
  return access.ownerAccess;
};
