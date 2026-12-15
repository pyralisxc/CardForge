import { describe, expect, it } from 'vitest';

import { mergeGoogleDriveProjectLists, type GoogleDriveProjectSummary } from '@/features/project/model/googleDriveProject';
import { readDefaultWorkLocationPreference, toDefaultWorkLocationPreference } from '@/features/project/model/workLocations';

const summary = (overrides: Partial<GoogleDriveProjectSummary>): GoogleDriveProjectSummary => ({
  provider: 'google-drive',
  fileId: 'drive-file-1',
  name: 'Set.cardforge',
  providerRevision: 'head:1',
  projectRevision: null,
  modifiedAt: '2026-12-01T00:00:00.000Z',
  size: 10,
  webViewLink: null,
  workId: null,
  ...overrides,
});

const viewer = { canEdit: false, canModifyContent: false, canTrash: false, canRename: false } as never;
const editor = { canEdit: true, canModifyContent: true, canTrash: true, canRename: true } as never;

describe('several linked Google accounts', () => {
  // Core contract: one Set per Drive file, saved through the account that can edit it (owner first).
  it('keeps one entry per Drive file, through the account with the best access', () => {
    const merged = mergeGoogleDriveProjectLists([
      [summary({ accountId: 'viewer-account', capabilities: viewer })],
      [summary({ accountId: 'editor-account', capabilities: editor })],
      [summary({ accountId: 'owner-account', capabilities: editor, ownedByMe: true })],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ accountId: 'owner-account' });

    const withoutOwner = mergeGoogleDriveProjectLists([
      [summary({ accountId: 'viewer-account', capabilities: viewer })],
      [summary({ accountId: 'editor-account', capabilities: editor })],
    ]);
    expect(withoutOwner[0]).toMatchObject({ accountId: 'editor-account' });
  });

  it('keeps different Drive files from different accounts, newest first', () => {
    const merged = mergeGoogleDriveProjectLists([
      [summary({ fileId: 'older', accountId: 'a', modifiedAt: '2026-11-01T00:00:00.000Z' })],
      [summary({ fileId: 'newer', accountId: 'b', modifiedAt: '2026-12-10T00:00:00.000Z' })],
    ]);
    expect(merged.map((project) => project.fileId)).toEqual(['newer', 'older']);
  });

  // Data contract: the saved default names its Google account, and older saved values still read.
  it('reads both the older bare default and the account-named Drive default', () => {
    expect(readDefaultWorkLocationPreference('google-drive')).toEqual({ id: 'google-drive', driveAccountId: null, driveAccountEmail: null });
    const stored = toDefaultWorkLocationPreference('google-drive', { accountId: 'google-sub-2', email: 'second@example.test' });
    expect(readDefaultWorkLocationPreference(stored)).toEqual({ id: 'google-drive', driveAccountId: 'google-sub-2', driveAccountEmail: 'second@example.test' });
    expect(toDefaultWorkLocationPreference('device', { accountId: 'google-sub-2' })).toBe('device');
    expect(readDefaultWorkLocationPreference({ location: 'somewhere-else' })).toBeNull();
  });
});
