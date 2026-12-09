import {
  readStructuredBrowserValue,
  writeStructuredBrowserValue,
  writeStructuredBrowserValues,
} from './structuredBrowserStorage';
import type { ResolvedProjectPackageAssetReference } from '../model/projectPackage';
import { projectAssetArrayScope, projectAssetChildScope, type ProjectAssetScope } from '../model/projectAssetTraversal';
import { parseBrowserWorkspaceRecord } from './workspaceRevision';

export const BROWSER_PROJECT_ASSET_REFERENCE_PREFIX = 'cardforge-browser-asset://';

const DATA_URI_PATTERN = /^data:([^;,]+)(;[^,]*)?,([\s\S]+)$/u;
const CONTENT_ASSET_ID_PATTERN = /^[a-f0-9]{64}$/u;
const MAX_CONTENT_ASSET_BYTES = 32 * 1024 * 1024;
const MAX_TRAVERSAL_DEPTH = 80;

const isSupportedContentType = (value: string): boolean => (
  value.startsWith('image/')
  || value.startsWith('font/')
  || value === 'application/font-woff'
  || value === 'application/x-font-ttf'
  || value === 'application/x-font-opentype'
);

const base64ToBytes = (value: string): Uint8Array => {
  const binary = globalThis.atob(value.replace(/\s+/gu, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const parsePersistableDataUri = (value: string): { mimeType: string; bytes: Uint8Array } | null => {
  const match = DATA_URI_PATTERN.exec(value);
  if (!match) return null;
  const mimeType = match[1]?.toLowerCase() ?? '';
  const parameters = match[2] ?? '';
  if (!isSupportedContentType(mimeType) || !parameters.toLowerCase().split(';').includes('base64')) return null;
  try {
    const bytes = base64ToBytes(match[3] ?? '');
    if (bytes.length <= 0) throw new Error('Project artwork contains an empty Base64 payload.');
    if (bytes.length > MAX_CONTENT_ASSET_BYTES) {
      throw new Error('One browser project asset is larger than the 32 MB persistence limit.');
    }
    return { mimeType, bytes };
  } catch (error) {
    throw error instanceof Error ? error : new Error('Project artwork contains invalid Base64 data.');
  }
};

const hashBytes = async (bytes: Uint8Array): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const getReference = (assetId: string): string => `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${assetId}`;

export const getBrowserProjectAssetReference = (assetId: string): string => {
  if (!CONTENT_ASSET_ID_PATTERN.test(assetId)) throw new Error('Browser project asset identity is invalid.');
  return getReference(assetId);
};

export const storeBrowserProjectAssetBytes = async ({
  scope,
  assetId,
  mimeType,
  bytes,
}: {
  scope: string;
  assetId: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<string> => {
  if (!scope || !CONTENT_ASSET_ID_PATTERN.test(assetId) || !isSupportedContentType(mimeType)) {
    throw new Error('Browser project asset metadata is invalid.');
  }
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_CONTENT_ASSET_BYTES) {
    throw new Error('Browser project artwork exceeds its safe per-asset persistence limit.');
  }
  await writeStructuredBrowserValue(
    getStorageKey(scope, assetId),
    new Blob([toArrayBuffer(bytes)], { type: mimeType }),
  );
  return getReference(assetId);
};

const getReferenceId = (value: string): string | null => {
  if (!value.startsWith(BROWSER_PROJECT_ASSET_REFERENCE_PREFIX)) return null;
  const assetId = value.slice(BROWSER_PROJECT_ASSET_REFERENCE_PREFIX.length);
  return CONTENT_ASSET_ID_PATTERN.test(assetId) ? assetId : null;
};

export const readBrowserProjectAssetReference = async (
  reference: string,
  scope: string,
): Promise<{ mimeType: string; bytes: Uint8Array } | null> => {
  const assetId = getReferenceId(reference);
  if (!assetId) return null;
  const blob = await readStructuredBrowserValue<Blob>(getStorageKey(scope, assetId));
  if (!(blob instanceof Blob)) {
    throw new Error(`Browser artwork ${assetId.slice(0, 12)}… is unavailable. Restore the project recovery copy or import a backup.`);
  }
  return {
    mimeType: blob.type || 'application/octet-stream',
    bytes: new Uint8Array(await blob.arrayBuffer()),
  };
};

export const readBrowserProjectAssetSource = async (
  reference: string,
  scope: string,
): Promise<ResolvedProjectPackageAssetReference | null> => {
  const assetId = getReferenceId(reference);
  if (!assetId) return null;
  const storageKey = getStorageKey(scope, assetId);
  const readBlob = async () => {
    const stored = await readStructuredBrowserValue<Blob>(storageKey);
    if (!(stored instanceof Blob)) {
      throw new Error(`Browser artwork ${assetId.slice(0, 12)}… is unavailable. Restore the project recovery copy or import a backup.`);
    }
    return stored;
  };
  const blob = await readBlob();
  return {
    mimeType: blob.type || 'application/octet-stream',
    source: {
      kind: 'lazy',
      size: blob.size,
      load: async () => new Uint8Array(await (await readBlob()).arrayBuffer()),
    },
  };
};

/** Every browser artwork key of one workspace scope starts with this prefix. */
export const getBrowserProjectAssetKeyPrefix = (scope: string): string => `project-content-asset:${encodeURIComponent(scope)}:`;

const getStorageKey = (scope: string, assetId: string): string => `${getBrowserProjectAssetKeyPrefix(scope)}${assetId}`;

export const getBrowserProjectAssetIds = (value: string): string[] => {
  const pattern = /cardforge-browser-asset:\/\/([a-f0-9]{64})/gu;
  const ids = new Set<string>();
  const collect = (entry: unknown, scope: ProjectAssetScope = 'root') => {
    if (scope === 'opaque') return;
    if (typeof entry === 'string') {
      for (const match of entry.matchAll(pattern)) if (match[1]) ids.add(match[1]);
    } else if (Array.isArray(entry)) entry.forEach((child) => collect(child, projectAssetArrayScope(scope)));
    else if (entry && typeof entry === 'object') {
      Object.entries(entry).forEach(([key, child]) => collect(child, projectAssetChildScope(scope, key)));
    }
  };
  let parsed: unknown;
  try { parsed = JSON.parse(parseBrowserWorkspaceRecord(value).value); }
  catch { parsed = value; }
  collect(parsed);
  return [...ids];
};

export const copyBrowserProjectAssets = async ({
  value,
  sourceScope,
  destinationScope,
}: {
  value: string;
  sourceScope: string;
  destinationScope: string;
}): Promise<number> => {
  const assetIds = getBrowserProjectAssetIds(value);
  for (const assetId of assetIds) {
    const blob = await readStructuredBrowserValue<Blob>(getStorageKey(sourceScope, assetId));
    if (!(blob instanceof Blob)) {
      throw new Error(`Guest workspace artwork ${assetId.slice(0, 12)}… is unavailable, so CardForge left both workspaces unchanged.`);
    }
    await writeStructuredBrowserValue(getStorageKey(destinationScope, assetId), blob);
  }
  return assetIds.length;
};

const visitValue = async (
  value: unknown,
  transformString: (value: string) => Promise<string>,
  depth = 0,
  scope: ProjectAssetScope = 'root',
): Promise<unknown> => {
  if (depth > MAX_TRAVERSAL_DEPTH) throw new Error('Project artwork is nested too deeply to persist safely.');
  if (scope === 'opaque') return value;
  if (typeof value === 'string') return transformString(value);
  if (Array.isArray(value)) return Promise.all(value.map((entry) => visitValue(entry, transformString, depth + 1, projectAssetArrayScope(scope))));
  if (value && typeof value === 'object') {
    const entries = await Promise.all(Object.entries(value as Record<string, unknown>).map(async ([key, entry]) => (
      [key, await visitValue(entry, transformString, depth + 1, projectAssetChildScope(scope, key))] as const
    )));
    return Object.fromEntries(entries);
  }
  return value;
};

export const externalizeBrowserProjectAssetJson = async (
  value: string,
  scope: string,
): Promise<{ storedValue: string; changed: boolean }> => {
  if (!value.includes(';base64,')) return { storedValue: value, changed: false };
  const parsed = JSON.parse(value) as unknown;
  const pending = new Map<string, Promise<string>>();
  const artwork = new Map<string, Blob>();
  let changed = false;
  const stored = await visitValue(parsed, async (entry) => {
    const existing = pending.get(entry);
    if (existing) return existing;
    const decoded = parsePersistableDataUri(entry);
    if (!decoded) return entry;
    const reference = (async () => {
        const assetId = await hashBytes(decoded.bytes);
        artwork.set(getStorageKey(scope, assetId), new Blob([toArrayBuffer(decoded.bytes)], { type: decoded.mimeType }));
        return getReference(assetId);
    })();
    pending.set(entry, reference);
    changed = true;
    return reference;
  });
  await writeStructuredBrowserValues(artwork);
  return { storedValue: changed ? JSON.stringify(stored) : value, changed };
};
