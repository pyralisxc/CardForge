import { describe, expect, it } from 'vitest';

import {
  getExportEntitlementCopy,
  getExportGateMessage,
  getProjectCapabilities,
  readLocalCleanExports,
} from '@/domain/entitlements';

// What a plan allows on finished files. Portable project files stay free on
// every plan; only Free carries the watermark.
describe('projectAccess', () => {
  it('keeps portable work on Free and removes the watermark on every paid plan', () => {
    expect(getProjectCapabilities('free')).toEqual({ canPreview: true, canGenerate: true, canExportClean: false, canUseProjectFiles: true });
    for (const plan of ['creator', 'designer'] as const) {
      expect(getProjectCapabilities(plan)).toEqual({ canPreview: true, canGenerate: true, canExportClean: true, canUseProjectFiles: true });
    }
  });

  it('turns on local clean exports only for an explicit true', () => {
    expect(readLocalCleanExports({ NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: 'true' })).toBe(true);
    expect(readLocalCleanExports({ NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: '1' })).toBe(true);
    expect(readLocalCleanExports({ NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: 'contributor' })).toBe(false);
    expect(readLocalCleanExports({})).toBe(false);
  });

  it('returns export gate copy only when clean export is unavailable', () => {
    expect(getExportGateMessage('free')).toBe('Free PDF, PNG and JPEG exports, including Tabletop Simulator sheets, include the CardForge watermark. Creator Pass removes it from finished files.');
    expect(getExportGateMessage('creator')).toBeNull();
    expect(getExportGateMessage('designer')).toBeNull();
  });

  it('names the plan in the export panel, with the role as a tag', () => {
    const free = getExportEntitlementCopy('free');
    expect(free).toMatchObject({ canExportClean: false, projectFileGateMessage: null, roleTag: null });
    expect(free.modeLabel).toBe(free.planLabel);
    expect(free.panelMessage).toContain('unlimited local Templates and card sets');
    expect(free.panelMessage).toContain('download watermarked finished files');
    expect(free.panelMessage).not.toContain('cloud set');

    expect(getExportEntitlementCopy('creator')).toMatchObject({ modeLabel: 'Creator Pass', canExportClean: true, gateMessage: null });
    expect(getExportEntitlementCopy('designer', 'contributor').modeLabel).toBe('Designer Pass · Contributor');
    expect(getExportEntitlementCopy('designer', 'owner').modeLabel).toBe('Designer Pass · Owner');
    expect(getExportEntitlementCopy('creator', null, '2027-03-03T12:00:00.000Z').modeLabel).toBe('Creator Pass, through March 3, 2027');
  });
});
