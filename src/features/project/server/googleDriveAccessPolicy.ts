import { NARROW_GOOGLE_DRIVE_SCOPE_POLICY, type GoogleDriveScopePolicy } from '../model/googleDriveProject';

const isOn = (value: string | undefined): boolean => ['1', 'true', 'on', 'yes'].includes(value?.trim().toLowerCase() ?? '');

/**
 * Per-environment Drive scope policy. Unset or unknown values fail closed to
 * narrow `drive.file` access without Open with, so production stays narrow
 * until its own environment explicitly opts in after Google approves it.
 *
 * - `CARDFORGE_GOOGLE_DRIVE_ACCESS=full` requests and accepts the full `drive` scope.
 * - `CARDFORGE_GOOGLE_DRIVE_OPEN_WITH=on` also requests `drive.install` for Drive's "Open with".
 */
export const getGoogleDriveScopePolicy = (): GoogleDriveScopePolicy => {
  const access = process.env.CARDFORGE_GOOGLE_DRIVE_ACCESS?.trim().toLowerCase();
  const openWith = isOn(process.env.CARDFORGE_GOOGLE_DRIVE_OPEN_WITH);
  if (access !== 'full' && !openWith) return NARROW_GOOGLE_DRIVE_SCOPE_POLICY;
  return { allowFull: access === 'full', openWith };
};
