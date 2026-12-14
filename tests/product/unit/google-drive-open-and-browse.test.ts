import { describe, expect, it } from 'vitest';

import { readDriveOpenState } from '@/features/project/model/googleDriveOpen';
import { normalizeBrowseMimeTypes } from '@/features/project/server/googleDriveBrowseStore';

describe('Google Drive "Open with" and full-access browsing boundaries', () => {
  it('reads only an open action for a valid Drive file id, with the Google user when present', () => {
    expect(readDriveOpenState(JSON.stringify({ ids: ['1AbCdEfGhIjKlMn'], action: 'open', userId: '1234567890' })))
      .toEqual({ fileId: '1AbCdEfGhIjKlMn', googleUserId: '1234567890' });
    expect(readDriveOpenState(JSON.stringify({ exportIds: ['1AbCdEfGhIjKlMn'], action: 'open' })))
      .toEqual({ fileId: '1AbCdEfGhIjKlMn', googleUserId: null });
    expect(readDriveOpenState(JSON.stringify({ ids: ['1AbCdEfGhIjKlMn'], action: 'create' }))).toBeNull();
    expect(readDriveOpenState(JSON.stringify({ ids: ["x' or '1'='1"], action: 'open' }))).toBeNull();
    expect(readDriveOpenState(JSON.stringify({ ids: ['1AbCdEfGhIjKlMn'], action: 'open', userId: 'someone@example.com' })))
      .toEqual({ fileId: '1AbCdEfGhIjKlMn', googleUserId: null });
    expect(readDriveOpenState('not json')).toBeNull();
    expect(readDriveOpenState(null)).toBeNull();
  });

  it('lets the Drive browser list only Sets, artwork and fonts, whatever the page asks for', () => {
    expect(normalizeBrowseMimeTypes([
      'application/vnd.cardforge.project+zip',
      'IMAGE/PNG',
      'font/woff2',
      'application/pdf',
      'application/vnd.google-apps.document',
      "image/png' or mimeType != '",
    ], ['image/png', 'font/woff2'])).toEqual(['application/vnd.cardforge.project+zip', 'image/png', 'font/woff2']);
  });
});
