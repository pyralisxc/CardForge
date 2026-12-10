/** Display eligibility only. API guards remain the download authority. */
export async function mayShowOwnerDownloads(read: () => Promise<{user: unknown | null; ownerAccess: {isOwner: boolean}}>): Promise<boolean> {
  try {
    const access = await read();
    return Boolean(access.user && access.ownerAccess.isOwner);
  } catch {
    return false;
  }
}

/** Display eligibility for Contributor downloads: only an HTTP 200 from the server's download gate (Owner or active Contributor) shows it. */
export async function mayShowContributorDownloads(check: () => Promise<number>): Promise<boolean> {
  try {
    return (await check()) === 200;
  } catch {
    return false;
  }
}
