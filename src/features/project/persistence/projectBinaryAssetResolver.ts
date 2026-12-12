import { BROWSER_PROJECT_ASSET_REFERENCE_PREFIX } from './contentAddressedBrowserAssets';
import { readStructuredBrowserValue } from './structuredBrowserStorage';

export interface ProjectBinaryAssetHandle {
  mimeType: string;
  url: string;
  release: () => void;
}

export interface ProjectBinaryAssetResolver {
  acquire: (reference: string) => Promise<ProjectBinaryAssetHandle>;
  /** The object URL already open for a reference, without taking a hold on it. */
  peek: (reference: string) => { url: string; mimeType: string } | undefined;
  dispose: () => void;
}

interface ProjectBinaryAssetResolverOptions {
  loadBlob: (assetId: string) => Promise<Blob | null>;
  urlApi?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
  /**
   * How long an object URL outlives its last consumer. A card that moves
   * between two renderers (the Desk tile, the travelling scene frame, the open
   * Set) is unmounted in one place and mounted in another; a short grace lets
   * the new copy paint the same URL at once instead of reloading the image.
   */
  releaseGraceMs?: number;
}

interface ActiveObjectUrl {
  mimeType: string;
  url: string;
  references: number;
  revokeTimer?: ReturnType<typeof setTimeout>;
}

const getBrowserAssetId = (reference: string): string | null => (
  reference.startsWith(BROWSER_PROJECT_ASSET_REFERENCE_PREFIX)
    ? /^[a-f0-9]{64}$/u.test(reference.slice(BROWSER_PROJECT_ASSET_REFERENCE_PREFIX.length))
      ? reference.slice(BROWSER_PROJECT_ASSET_REFERENCE_PREFIX.length)
      : null
    : null
);

export function isProjectBinaryAssetReference(value: string): boolean;
export function isProjectBinaryAssetReference(value: string | null | undefined): value is string;
export function isProjectBinaryAssetReference(value: string | null | undefined): boolean {
  return typeof value === 'string' && getBrowserAssetId(value) !== null;
}

const getScopedAssetStorageKey = (scope: string, assetId: string) => (
  `project-content-asset:${encodeURIComponent(scope)}:${assetId}`
);

export const createScopedProjectBinaryAssetResolver = (
  scope: string,
  readBlob: (key: string) => Promise<Blob | null> = readStructuredBrowserValue<Blob>,
  urlApi?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>,
  releaseGraceMs?: number,
): ProjectBinaryAssetResolver => createProjectBinaryAssetResolver({
  loadBlob: (assetId) => readBlob(getScopedAssetStorageKey(scope, assetId)),
  ...(urlApi ? { urlApi } : {}),
  ...(releaseGraceMs ? { releaseGraceMs } : {}),
});

export const createProjectBinaryAssetResolver = ({
  loadBlob,
  urlApi = URL,
  releaseGraceMs = 0,
}: ProjectBinaryAssetResolverOptions): ProjectBinaryAssetResolver => {
  const active = new Map<string, ActiveObjectUrl>();
  const pending = new Map<string, Promise<ActiveObjectUrl>>();

  const resolveObjectUrl = (assetId: string): Promise<ActiveObjectUrl> => {
    const existing = active.get(assetId);
    if (existing) return Promise.resolve(existing);
    const inFlight = pending.get(assetId);
    if (inFlight) return inFlight;
    const next = (async () => {
      const blob = await loadBlob(assetId);
      if (!(blob instanceof Blob)) {
        throw new Error(`Browser artwork ${assetId.slice(0, 12)}… is unavailable. Restore the recovery copy or import a backup.`);
      }
      const entry = { url: urlApi.createObjectURL(blob), mimeType: blob.type, references: 0 };
      active.set(assetId, entry);
      return entry;
    })().finally(() => pending.delete(assetId));
    pending.set(assetId, next);
    return next;
  };

  return {
    acquire: async (reference) => {
      const assetId = getBrowserAssetId(reference);
      if (!assetId) return { url: reference, mimeType: '', release: () => undefined };
      const entry = await resolveObjectUrl(assetId);
      entry.references += 1;
      if (entry.revokeTimer !== undefined) {
        clearTimeout(entry.revokeTimer);
        entry.revokeTimer = undefined;
      }
      let released = false;
      return {
        url: entry.url,
        mimeType: entry.mimeType,
        release: () => {
          if (released) return;
          released = true;
          entry.references -= 1;
          if (entry.references > 0) return;
          const revoke = () => {
            entry.revokeTimer = undefined;
            if (entry.references > 0 || active.get(assetId) !== entry) return;
            urlApi.revokeObjectURL(entry.url);
            active.delete(assetId);
          };
          if (releaseGraceMs > 0) entry.revokeTimer = setTimeout(revoke, releaseGraceMs);
          else revoke();
        },
      };
    },
    peek: (reference) => {
      const assetId = getBrowserAssetId(reference);
      if (!assetId) return { url: reference, mimeType: '' };
      const entry = active.get(assetId);
      return entry ? { url: entry.url, mimeType: entry.mimeType } : undefined;
    },
    dispose: () => {
      active.forEach((entry) => {
        if (entry.revokeTimer !== undefined) clearTimeout(entry.revokeTimer);
        urlApi.revokeObjectURL(entry.url);
      });
      active.clear();
    },
  };
};
