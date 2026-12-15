import { getGoogleDrivePickerConfiguration } from '@/features/project/server';
import {
  getGoogleDriveProjectAccount,
  readGoogleDriveAccountId,
  toGoogleDriveProjectErrorResponse,
} from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { ownerUserId } = await getGoogleDriveProjectAccount();
    return Response.json(await getGoogleDrivePickerConfiguration(
      ownerUserId,
      readGoogleDriveAccountId(new URL(request.url).searchParams.get('account')),
    ), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return toGoogleDriveProjectErrorResponse(error, 'Unable to prepare the Google Drive folder picker.');
  }
}
