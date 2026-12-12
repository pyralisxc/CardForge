import { readSourcePreviewRequest } from '@/features/studio-documents/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try { return createNoStoreJsonResponse(await readSourcePreviewRequest(request)); }
  catch (error) {
    const typed = Boolean(error && typeof error === 'object' && 'status' in error && typeof error.status === 'number');
    const status = typed ? (error as { status: number }).status : 503;
    if (!typed) console.error('Saved source preview failed:', error);
    return createApiErrorResponse(status, 'studio_document_unavailable', typed && error instanceof Error ? error.message : 'Exact source is unavailable.');
  }
}
