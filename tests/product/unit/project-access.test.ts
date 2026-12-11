import { describe, expect, it } from 'vitest';

import {
  getExportEntitlementCopy,
  getExportGateMessage,
  getProjectCapabilities,
  resolveAccessMode,
} from '@/domain/entitlements';

describe('projectAccess', () => {
  it('maps free access to watermarked output while retaining portable creator work', () => {
    expect(getProjectCapabilities('free')).toEqual({
      canPreview: true,
      canGenerate: true,
      canExportClean: false,
      canUseProjectFiles: true,
    });
  });

  it('maps paid access to clean export and portable project files', () => {
    expect(getProjectCapabilities('paid')).toEqual({
      canPreview: true,
      canGenerate: true,
      canExportClean: true,
      canUseProjectFiles: true,
    });
  });

  it('maps Contributor access to project and export capabilities without owning contributor permissions', () => {
    expect(getProjectCapabilities('contributor')).toEqual({
      canPreview: true,
      canGenerate: true,
      canExportClean: true,
      canUseProjectFiles: true,
    });
  });

  it('resolves explicit public access mode overrides', () => {
    expect(resolveAccessMode({
      NODE_ENV: 'production',
      NEXT_PUBLIC_CARDFORGE_ACCESS_MODE: 'paid',
    })).toBe('paid');
  });

  it('resolves explicit server access mode overrides', () => {
    expect(resolveAccessMode({
      NODE_ENV: 'production',
      CARDFORGE_ACCESS_MODE: 'contributor',
    })).toBe('contributor');
  });

  it('prefers server access mode when both explicit overrides are present', () => {
    expect(resolveAccessMode({
      NODE_ENV: 'production',
      NEXT_PUBLIC_CARDFORGE_ACCESS_MODE: 'free',
      CARDFORGE_ACCESS_MODE: 'contributor',
    })).toBe('contributor');
  });

  it('defaults local development to Contributor and production to Free', () => {
    expect(resolveAccessMode({ NODE_ENV: 'development' })).toBe('contributor');
    expect(resolveAccessMode({ NODE_ENV: 'production' })).toBe('free');
  });

  it('ignores unsupported explicit modes and falls back to environment defaults', () => {
    expect(resolveAccessMode({
      NODE_ENV: 'production',
      NEXT_PUBLIC_CARDFORGE_ACCESS_MODE: 'enterprise',
    })).toBe('free');
  });

  it('returns export gate copy only when clean export is unavailable', () => {
    expect(getExportGateMessage('free')).toBe('Free PDF, PNG and JPEG exports, including Tabletop Simulator sheets, include the CardForge watermark. Creator Pass removes it from finished files.');
    expect(getExportGateMessage('paid')).toBeNull();
    expect(getExportGateMessage('contributor')).toBeNull();
  });

  it('describes free access without internal entitlement terminology', () => {
    const copy = getExportEntitlementCopy('free');
    expect(copy).toMatchObject({
      modeLabel: 'Free plan',
      canExportClean: false,
      projectFileGateMessage: null,
    });
    expect(copy.panelMessage).toContain('unlimited local Templates and card sets');
    expect(copy.panelMessage).toContain('download watermarked finished files');
    expect(copy.panelMessage).not.toContain('cloud set');
  });

  it('describes paid access with portable files while keeping local projects unlimited', () => {
    expect(getExportEntitlementCopy('paid', 'creator')).toEqual({
      modeLabel: 'Creator Pass active',
      canExportClean: true,
      gateMessage: null,
      projectFileGateMessage: null,
      panelMessage: 'Watermark-free PNG, PDF, and ZIP downloads and portable project files are available. Local projects remain unlimited on this device.',
    });
    expect(getExportEntitlementCopy('paid', 'designer').modeLabel).toBe('Designer Pass active');
  });

  it('describes Contributor access with portable files while keeping local projects unlimited', () => {
    expect(getExportEntitlementCopy('contributor')).toEqual({
      modeLabel: 'Contributor access',
      canExportClean: true,
      gateMessage: null,
      projectFileGateMessage: null,
      panelMessage: 'Watermark-free downloads and portable project files are available. Local projects remain unlimited on this device.',
    });
  });
});
