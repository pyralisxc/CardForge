import type { LibraryAccess } from '@/domain/entitlements';
import { getPublicAiDisclosure } from './sourceReviewEvidence';
import { resolveWithTimeout } from '@/shared/asyncTimeout';
import { getSupabaseServerClient, getSupabaseServerConfigStatus } from '@/infrastructure/database/supabaseServer';
import type { PostgrestError } from '@supabase/supabase-js';
import type { StudioAssetDestination, StudioAssetRoutingMode } from '@/domain/templates';
import { normalizeSpecialtyTags, normalizeUseCaseTags } from './contentTaxonomy';

export type RegistryContentAssetType = 'template' | 'elementPreset' | 'font';
export type RegistryViewerAccess = LibraryAccess;
export type RegistryVisibleAccessTier = 'free' | 'paid' | 'contributor';

export const getVisibleRegistryAccessTiers = (
  viewerAccess: RegistryViewerAccess,
): RegistryVisibleAccessTier[] => viewerAccess === 'contributor'
  ? ['free', 'paid', 'contributor']
  : viewerAccess === 'paid'
    ? ['free', 'paid']
    : ['free'];

export interface RegistryContentAssetRow {
  asset_id: string;
  contributor_submission_id?: string | null;
  lineage_id?: string | null;
  description?: string;
  public_ai_disclosure?: string | null;
  specialty_tags?: string[];
  use_case_tags?: string[];
  semantic_role?: string;
  visual_family?: string | null;
  variant_kind?: string;
  variant_label?: string | null;
  compatibility_tags?: string[];
  name: string;
  url: string;
  preview_url?: string | null;
  status?: 'draft' | 'submitted' | 'voting' | 'publish_candidate' | 'published' | 'archived' | 'rejected';
  access_tier?: 'free' | 'paid' | 'contributor' | 'hidden';
  library_source?: 'official' | 'contributor';
  metadata: unknown;
  content_payload?: unknown;
  studio_destinations?: StudioAssetDestination[];
  studio_sort_order?: number;
  studio_featured?: boolean;
  studio_routing_mode?: StudioAssetRoutingMode;
}

export interface PublishedRegistryAssetRow extends RegistryContentAssetRow {
  asset_type: string;
  status: 'published';
  access_tier: 'free' | 'paid' | 'contributor';
  library_source: 'official' | 'contributor';
  file_size_bytes: number | null;
  updated_at: string | null;
}

const REGISTRY_CONTENT_FETCH_TIMEOUT_MS = 1200;
// The starter chooser is a primary creation path. A short provider cold-start
// must not turn a present catalog into a false "unavailable" state.
const REGISTRY_CONTENT_ROWS_TIMEOUT_MS = 3_000;
const REGISTRY_CONTENT_TIMEOUT_ERROR: PostgrestError = {
  code: 'REGISTRY_CONTENT_TIMEOUT',
  details: 'Timed out while loading published registry content rows.',
  hint: 'The Forge Pipeline catalog is unavailable until the registry responds.',
  message: 'Registry content request timed out.',
  name: 'PostgrestError',
  toJSON: () => ({
    code: 'REGISTRY_CONTENT_TIMEOUT',
    details: 'Timed out while loading published registry content rows.',
      hint: 'The Forge Pipeline catalog is unavailable until the registry responds.',
    message: 'Registry content request timed out.',
    name: 'PostgrestError',
  }),
};

export const getEmbeddedRegistryContent = <T>(
  metadata: unknown,
  keys: string[],
  isContent: (value: unknown) => value is T,
): T | null => {
  if (!metadata || typeof metadata !== 'object') return null;
  const record = metadata as Record<string, unknown>;

  for (const key of keys) {
    const candidate = record[key];
    if (isContent(candidate)) return candidate;
  }

  return null;
};

const fetchRegistryJsonContent = async <T>(
  url: string,
  isContent: (value: unknown) => value is T,
): Promise<T | null> => {
  if (!/^https?:\/\//i.test(url)) return null;

  return resolveWithTimeout(
    (async () => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) return null;
      const parsed = await response.json() as unknown;
      return isContent(parsed) ? parsed : null;
    })(),
    { fallback: null, timeoutMs: REGISTRY_CONTENT_FETCH_TIMEOUT_MS },
  );
};

export const readRegistryContentAsset = async <T>(
  row: RegistryContentAssetRow,
  keys: string[],
  isContent: (value: unknown) => value is T,
): Promise<T | null> => {
  if (isContent(row.content_payload)) return row.content_payload;
  const embedded = getEmbeddedRegistryContent(row.metadata, keys, isContent);
  if (embedded) return embedded;

  return fetchRegistryJsonContent(row.url, isContent);
};

const attachSubmissionPayloads = async <Row extends RegistryContentAssetRow>(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  rows: Row[],
): Promise<Row[]> => {
  const submissionIds = [...new Set(rows.flatMap((row) => (
    row.contributor_submission_id ? [row.contributor_submission_id] : []
  )))];
  const registryAssetIds = [...new Set(rows.map((row) => row.asset_id).filter(Boolean))];
  const [submissionResult, lineageResult] = await resolveWithTimeout(
    Promise.all([
      submissionIds.length
        ? supabase.from('cardforge_contributor_asset_submissions').select('id,lineage_id,source_payload,source_review_evidence,description,specialty_tags,use_case_tags,semantic_role,visual_family,variant_kind,variant_label,compatibility_tags').in('id', submissionIds)
        : Promise.resolve({ data: [], error: null }),
      registryAssetIds.length
        ? supabase.from('cardforge_pipeline_asset_lineages').select('id,registry_asset_id').in('registry_asset_id', registryAssetIds)
        : Promise.resolve({ data: [], error: null }),
    ]),
    {
      fallback: [
        {
          data: null,
          error: REGISTRY_CONTENT_TIMEOUT_ERROR,
          count: null,
          status: 408,
          statusText: 'Request Timeout',
          success: false,
        },
        {
          data: null,
          error: REGISTRY_CONTENT_TIMEOUT_ERROR,
          count: null,
          status: 408,
          statusText: 'Request Timeout',
          success: false,
        },
      ],
      timeoutMs: REGISTRY_CONTENT_ROWS_TIMEOUT_MS,
    },
  );
  if (submissionResult.error || lineageResult.error) throw new Error('Published CardForge content revisions are temporarily unavailable.');
  const payloadsById = new Map((submissionResult.data ?? []).flatMap((entry) => {
    const row = entry as {
      id?: unknown;
      lineage_id?: unknown;
      source_payload?: unknown;
      source_review_evidence?: unknown;
      description?: unknown;
      specialty_tags?: unknown;
      use_case_tags?: unknown;
      semantic_role?: unknown;
      visual_family?: unknown;
      variant_kind?: unknown;
      variant_label?: unknown;
      compatibility_tags?: unknown;
    };
    return typeof row.id === 'string' ? [[row.id, {
      lineageId: typeof row.lineage_id === 'string' ? row.lineage_id : null,
      payload: row.source_payload,
      publicAiDisclosure: getPublicAiDisclosure(row.source_review_evidence),
      description: typeof row.description === 'string' ? row.description.trim() : '',
      specialtyTags: normalizeSpecialtyTags(row.specialty_tags),
      useCaseTags: normalizeUseCaseTags(row.use_case_tags),
      semanticRole: typeof row.semantic_role === 'string' ? row.semantic_role : undefined,
      visualFamily: typeof row.visual_family === 'string' ? row.visual_family : null,
      variantKind: typeof row.variant_kind === 'string' ? row.variant_kind : 'base',
      variantLabel: typeof row.variant_label === 'string' ? row.variant_label : null,
      compatibilityTags: Array.isArray(row.compatibility_tags)
        ? row.compatibility_tags.filter((tag): tag is string => typeof tag === 'string')
        : [],
    }] as const] : [];
  }));
  const lineageByAssetId = new Map((lineageResult.data ?? []).flatMap((entry) => {
    const row = entry as { id?: unknown; registry_asset_id?: unknown };
    return typeof row.id === 'string' && typeof row.registry_asset_id === 'string'
      ? [[row.registry_asset_id, row.id] as const]
      : [];
  }));
  return rows.map((row) => ({
    ...row,
    public_ai_disclosure: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.publicAiDisclosure ?? null : null,
    description: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.description ?? '' : '',
    specialty_tags: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.specialtyTags ?? [] : [],
    use_case_tags: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.useCaseTags ?? [] : [],
    semantic_role: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.semanticRole : undefined,
    visual_family: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.visualFamily ?? null : null,
    variant_kind: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.variantKind ?? 'base' : 'base',
    variant_label: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.variantLabel ?? null : null,
    compatibility_tags: row.contributor_submission_id ? payloadsById.get(row.contributor_submission_id)?.compatibilityTags ?? [] : [],
    lineage_id: row.contributor_submission_id
      ? payloadsById.get(row.contributor_submission_id)?.lineageId ?? lineageByAssetId.get(row.asset_id) ?? null
      : lineageByAssetId.get(row.asset_id) ?? null,
    content_payload: row.contributor_submission_id
      ? payloadsById.get(row.contributor_submission_id)?.payload
      : undefined,
  }));
};

export const getPublishedRegistryContentRows = async (
  assetType: RegistryContentAssetType,
  viewerAccess: RegistryViewerAccess = 'free',
): Promise<RegistryContentAssetRow[]> => (
  await getPublishedRegistryRows(viewerAccess)
).filter((row) => row.asset_type === assetType);

export const getPublishedRegistryRows = async (
  viewerAccess: RegistryViewerAccess = 'free',
): Promise<PublishedRegistryAssetRow[]> => {
  const supabase = getSupabaseServerClient();
  if (!getSupabaseServerConfigStatus().configured || !supabase) return [];

  const visibleTiers = getVisibleRegistryAccessTiers(viewerAccess);
  const { data, error } = await resolveWithTimeout(
    Promise.resolve(
      supabase
        .from('cardforge_discoverable_asset_registry')
        .select('asset_id,contributor_submission_id,name,asset_type,url,preview_url,status,access_tier,library_source,file_size_bytes,metadata,updated_at,studio_destinations,studio_sort_order,studio_featured,studio_routing_mode')
        .eq('status', 'published')
        .in('access_tier', visibleTiers)
        .order('asset_type', { ascending: true })
        .order('name', { ascending: true }),
    ),
    {
      fallback: {
        data: null,
        error: REGISTRY_CONTENT_TIMEOUT_ERROR,
        count: null,
        status: 408,
        statusText: 'Request Timeout',
        success: false,
      },
      timeoutMs: REGISTRY_CONTENT_ROWS_TIMEOUT_MS,
    },
  );
  if (error) {
    if ((error as { code?: string }).code !== 'PGRST205' && (error as { code?: string }).code !== 'REGISTRY_CONTENT_TIMEOUT') {
      console.error('Failed to load published registry catalog:', error);
    }
    throw new Error('Published CardForge catalog is temporarily unavailable.');
  }
  return attachSubmissionPayloads(supabase, (data ?? []) as PublishedRegistryAssetRow[]);
};