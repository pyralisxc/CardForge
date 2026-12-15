import {
  PERSONAL_LIBRARY_FONT_MIME_TYPES,
  PERSONAL_LIBRARY_IMAGE_MIME_TYPES,
} from '@/features/personal-library/server';
import { browseGoogleDrive } from '@/features/project/server';
import {
  getGoogleDriveProjectAccount,
  readGoogleDriveAccountId,
  toGoogleDriveProjectErrorResponse,
} from '../_helpers';

export const dynamic = 'force-dynamic';

/** Besides folders and Sets, the browser may list only the artwork and fonts CardForge accepts. */
const BROWSABLE_FILE_MIME_TYPES = [...PERSONAL_LIBRARY_IMAGE_MIME_TYPES, ...PERSONAL_LIBRARY_FONT_MIME_TYPES];

/** One page of CardForge's own Drive browser, for links with full Drive access. */
export async function GET(request: Request) {
  try {
    const { ownerUserId } = await getGoogleDriveProjectAccount();
    const params = new URL(request.url).searchParams;
    return Response.json(await browseGoogleDrive({
      ownerUserId,
      accountId: readGoogleDriveAccountId(params.get('account')),
      parent: params.get('parent')?.trim() || 'root',
      cursor: params.get('cursor'),
      mimeTypes: params.getAll('mime').slice(0, 24),
      allowedFileMimeTypes: BROWSABLE_FILE_MIME_TYPES,
      search: params.get('search'),
    }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return toGoogleDriveProjectErrorResponse(error, 'Unable to browse Google Drive.');
  }
}
