import type { CardSet } from './types';

/** Set positions are stored in millimetres from spatial version 2 on. */
export const SET_SPATIAL_VERSION = 2 as const;
/** One-time deterministic bridge from legacy comfortable-card layout units. */
export const LEGACY_SET_UNITS_PER_MM = 176 / 63;

export const migrateLegacySetPositionsToMm = (
  positions: Readonly<Record<string, { x: number; y: number }>>,
): Record<string, { x: number; y: number }> => Object.fromEntries(Object.entries(positions).map(([id, position]) => [id, {
  x: Math.round(position.x / LEGACY_SET_UNITS_PER_MM * 1000) / 1000,
  y: Math.round(position.y / LEGACY_SET_UNITS_PER_MM * 1000) / 1000,
}]));

/**
 * Upgrades an older Set's card positions to the current spatial version. The
 * workspace runs this once when it loads, so nothing rewrites positions while
 * the Desk draws. Sets that are current, or have no positions, are returned
 * as the same object.
 */
export const upgradeLegacySetLayout = (set: CardSet): CardSet => {
  const organization = set.organization;
  if (!organization || organization.spatialVersion === SET_SPATIAL_VERSION) return set;
  if (Object.keys(organization.positions).length === 0) return set;
  return {
    ...set,
    organization: {
      ...organization,
      spatialVersion: SET_SPATIAL_VERSION,
      positions: migrateLegacySetPositionsToMm(organization.positions),
    },
  };
};
