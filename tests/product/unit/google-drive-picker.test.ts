import { afterEach, describe, expect, it, vi } from 'vitest';

import { pickGoogleDriveItems } from '@/features/project/client/googleDrivePicker';

describe('Google Drive Picker browser bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const pickerHarness = (response: {
    action?: string;
    docs?: Array<{
      id?: string;
      name?: string;
      mimeType?: string;
      resourceKey?: string;
      driveSuccess?: boolean;
      driveError?: string;
    }>;
  }) => {
    let callback: ((nextResponse: typeof response) => void) | null = null;
    const builder = {} as Record<string, ReturnType<typeof vi.fn>>;
    builder.addView = vi.fn(() => builder);
    builder.enableFeature = vi.fn(() => builder);
    builder.setOAuthToken = vi.fn(() => builder);
    builder.setDeveloperKey = vi.fn(() => builder);
    builder.setAppId = vi.fn(() => builder);
    builder.setTitle = vi.fn(() => builder);
    builder.setOrigin = vi.fn(() => builder);
    builder.setCallback = vi.fn((nextCallback) => {
      callback = nextCallback as typeof callback;
      return builder;
    });
    builder.build = vi.fn(() => ({
      setVisible: vi.fn(() => callback?.(response)),
    }));

    class DocsView {
      setIncludeFolders() { return this; }
      setSelectFolderEnabled() { return this; }
      setMimeTypes() { return this; }
      setMode() { return this; }
      setParent() { return this; }
      setOwnedByMe() { return this; }
      setEnableDrives() { return this; }
    }

    function PickerBuilder() {
      return builder;
    }

    vi.stubGlobal('window', {
      google: {
        picker: {
          DocsView,
          PickerBuilder,
          DocsViewMode: { LIST: 'list' },
          Feature: { MULTISELECT_ENABLED: 'multiselect', SUPPORT_DRIVES: 'support-drives' },
          Action: { PICKED: 'picked', CANCEL: 'cancel', ERROR: 'error' },
        },
      },
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
      String(input).includes('connection=1')
        ? Response.json({ connected: true, accessLevel: 'file' })
        : Response.json({
          accessToken: 'drive-access-token',
          contributorKey: 'restricted-picker-key',
          appId: '1234567890',
          initialFolderId: null,
        })
    )));
    return builder;
  };

  it('passes the restricted API key through Google Picker and preserves resource keys', async () => {
    const builder = pickerHarness({
      action: 'picked',
      docs: [{
        id: 'drive-file-12345',
        name: 'Selected project',
        mimeType: 'application/vnd.cardforge.project+zip',
        resourceKey: 'resource-key-12345',
        driveSuccess: true,
      }],
    });

    await expect(pickGoogleDriveItems({ title: 'Choose Drive project' })).resolves.toEqual([
      {
        id: 'drive-file-12345',
        name: 'Selected project',
        mimeType: 'application/vnd.cardforge.project+zip',
        resourceKey: 'resource-key-12345',
      },
    ]);
    expect(builder.setDeveloperKey).toHaveBeenCalledWith('restricted-picker-key');
    expect(builder.setOAuthToken).toHaveBeenCalledWith('drive-access-token');
    expect(builder.setAppId).toHaveBeenCalledWith('1234567890');
  });

  it('stops before the Drive handoff when Picker reports that the app was not authorized', async () => {
    pickerHarness({
      action: 'picked',
      docs: [{
        id: 'shared-folder-12345',
        name: 'Shared folder',
        mimeType: 'application/vnd.google-apps.folder',
        driveSuccess: false,
        driveError: 'The selected item could not be opened by this app.',
      }],
    });

    await expect(pickGoogleDriveItems({ title: 'Choose Drive project' })).rejects.toThrow(
      'Google Picker selected the item but did not authorize CardForge to open it.',
    );
  });
});