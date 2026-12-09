import {
  ProjectPackageError,
} from '../lib/projectPackageCodec';
import {
  CARDFORGE_PROJECT_FILE_EXTENSION,
  type ProjectSourceDescriptor,
} from '../model/projectPackage';
import {
  getScopedProjectStorageNamespace,
} from '../persistence/projectPersistenceScope';
import {
  readStructuredBrowserValue,
  updateStructuredBrowserValue,
  writeStructuredBrowserValue,
} from '../persistence/structuredBrowserStorage';
import {
  type ProjectDocumentIdentityMap,
} from '../model/projectDocumentIdentity';


export const LOCAL_PROJECT_FILE_NAME = `project${CARDFORGE_PROJECT_FILE_EXTENSION}`;
export const LOCAL_FOLDER_BINDING_KEY = 'local-project-folder-binding';
export const LOCAL_WORK_FOLDER_BINDING_KEY = 'local-work-folder-binding';
export const LOCAL_WORK_FOLDER_INDEX_KEY = 'local-work-folder-binding-index';
export const LOCAL_FOLDER_LIST_KEY = 'local-project-folder-list';
/** No duplicate state: views reread the owner after a confirmed binding change. */
export const LOCAL_PROJECT_FOLDER_CHANGE_EVENT = 'cardforge:local-folder-changed';
export const notifyLocalProjectFolderChange = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_PROJECT_FOLDER_CHANGE_EVENT));
};

export type FileSystemPermissionMode = 'read' | 'readwrite';
export type FileSystemPermissionState = 'granted' | 'denied' | 'prompt';

export type PermissionAwareDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (options?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>;
  requestPermission?: (options?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>;
};

export type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: FileSystemPermissionMode;
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
};

export interface LocalProjectFolderBinding {
  handle: FileSystemDirectoryHandle;
  folderName: string;
  sourceRevision: string | null;
  lastSavedAt: string | null;
  workId?: string | null;
  workName?: string;
  packageScope?: 'set' | 'workspace';
  /** True only when CardForge wrote this exact file using the Set-only owner. */
  verifiedSetScope?: boolean;
  /** The original Set identity in the portable package, before browser import. */
  portableWorkId?: string;
  identities?: ProjectDocumentIdentityMap;
  /** Legacy folder links always refer to project.cardforge. */
  fileName?: string;
  /** Selected directory whose individual packages have not yet been opened. */
  folderOnly?: boolean;
  /** Identity of an explicitly remembered folder, independent of its Sets. */
  localFolderId?: string;
  /** A disconnected folder retains its Set identity for an explicit reconnect. */
  disconnected?: boolean;
  /** The original file awaiting removal or readback after this destination was verified. */
  pendingMove?: LocalProjectFolderBinding;
}

export const folderFileName = (binding?: LocalProjectFolderBinding | null): string => binding?.fileName ?? LOCAL_PROJECT_FILE_NAME;
export const requireFolderCoordination = () => {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) throw new ProjectPackageError('This browser cannot safely coordinate changes to connected folders between tabs. Existing files and links remain unchanged.');
};

export class LocalFolderRevisionConflict extends ProjectPackageError {
  constructor(readonly reason: 'unverified' | 'changed') {
    super(reason === 'changed'
      ? 'This folder file changed and its newer scope cannot be confirmed. Save a new copy to keep it safe.'
      : 'CardForge cannot confirm this older folder file is a Set rather than a workspace backup. Save a new copy to keep it safe.');
  }
}

/** A selected file matches a missing link, but could also be an independent copy. */
export interface LocalFolderReconnectChoice {
  namespace: string;
  fileName: string;
  sourceRevision: string;
  portableWorkId: string;
  workId: string;
  workName: string;
  previousFileName: string;
  previousRevision: string | null;
}

export class LocalFolderReconnectRequired extends ProjectPackageError {
  constructor(readonly choice: LocalFolderReconnectChoice) {
    super('This file matches a Set whose previous folder file is missing. Choose whether to reconnect it or open an independent copy.');
  }
}

export class LocalFolderOpenedUnlinkedError extends ProjectPackageError {
  constructor(readonly workId: string, readonly namespace: string) {
    super('The work opened in browser storage, but its folder link could not be confirmed. Review its location before saving again.');
  }
}

export class LocalFolderSavedSourceRetainedError extends ProjectPackageError {
  constructor(readonly saved: LocalProjectFolderBinding, cause: unknown, readonly previous?: LocalProjectFolderBinding | null) {
    super(`The folder copy was saved, but the device Set was kept. ${cause instanceof Error ? cause.message : 'Review the device work before retrying.'}`);
  }
}

export class LocalFolderPermissionRequired extends ProjectPackageError {}

export interface LocalProjectFolderStatus {
  supported: boolean;
  binding: LocalProjectFolderBinding | null;
  permission: FileSystemPermissionState | 'unavailable';
  readPermission: FileSystemPermissionState | 'unavailable';
  source: ProjectSourceDescriptor;
}

export interface LocalProjectWorkBindingStatus extends LocalProjectFolderBinding {
  workId: string;
  permission: FileSystemPermissionState | 'unavailable';
  writePermission?: FileSystemPermissionState | 'unavailable';
}

export interface KnownLocalProjectFolder {
  binding: LocalProjectFolderBinding;
  primary: boolean;
  connected: boolean;
  readPermission: FileSystemPermissionState;
}

export const assertFolderScope = (namespace: string) => {
  if (getScopedProjectStorageNamespace('project-assets') !== namespace) throw new ProjectPackageError('The browser account changed during the folder action. Check the selected folder before retrying; account bindings were not transferred.');
};

export const getBindingStorageKey = (namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_FOLDER_BINDING_KEY}`
);

export const getWorkBindingStorageKey = (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_WORK_FOLDER_BINDING_KEY}:${workId}`
);

export const getWorkBindingIndexStorageKey = (namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_WORK_FOLDER_INDEX_KEY}`
);

export const readWorkBindingIndex = async (namespace = getScopedProjectStorageNamespace('project-assets')): Promise<string[]> => {
  const current = await readStructuredBrowserValue<unknown>(getWorkBindingIndexStorageKey(namespace));
  if (current === null) return [];
  if (!Array.isArray(current) || !current.every((value) => typeof value === 'string')) {
    throw new ProjectPackageError('The saved folder index is unreadable. Existing folder links were left unchanged.');
  }
  return current;
};

export const indexWorkBinding = async (workId: string, namespace: string): Promise<void> => {
  await updateStructuredBrowserValue<unknown>(getWorkBindingIndexStorageKey(namespace), (current) => {
    assertFolderScope(namespace);
    if (current !== null && (!Array.isArray(current) || !current.every((value) => typeof value === 'string'))) throw new ProjectPackageError('The saved folder index is unreadable. Existing folder links were left unchanged.');
    const ids = (current ?? []) as string[];
    return ids.includes(workId) ? ids : [...ids, workId];
  });
};

export const getPermission = async (
  handle: FileSystemDirectoryHandle,
  request: boolean,
  mode: FileSystemPermissionMode = 'readwrite',
): Promise<FileSystemPermissionState> => {
  const permissionHandle = handle as PermissionAwareDirectoryHandle;
  if (!permissionHandle.queryPermission) return 'granted';
  const current = await permissionHandle.queryPermission({ mode });
  if (current === 'granted' || !request || !permissionHandle.requestPermission) return current;
  return await permissionHandle.requestPermission({ mode });
};

export const persistBinding = async (binding: LocalProjectFolderBinding, namespace: string): Promise<void> => {
  assertFolderScope(namespace);
  await writeStructuredBrowserValue(getBindingStorageKey(namespace), binding.workId ? { workId: binding.workId } : binding);
  assertFolderScope(namespace);
  notifyLocalProjectFolderChange();
};

export const readAttachedBinding = async (namespace: string): Promise<LocalProjectFolderBinding | null> => {
  const attached = await readStructuredBrowserValue<LocalProjectFolderBinding | { workId: string }>(getBindingStorageKey(namespace));
  if (!attached?.workId) return attached as LocalProjectFolderBinding | null;
  const binding = await getLocalProjectWorkBinding(attached.workId, namespace);
  if (!binding) throw new ProjectPackageError('The attached Set folder is unavailable. Reopen the folder before saving; existing files were left unchanged.');
  return binding;
};

export const requireWritePermission = async (handle: FileSystemDirectoryHandle): Promise<void> => {
  const permission = await getPermission(handle, true);
  if (permission !== 'granted') {
    throw new LocalFolderPermissionRequired('CardForge needs read/write permission for this project folder. Choose the folder again and allow access.');
  }
};

export const fileExists = async (directory: FileSystemDirectoryHandle, name: string): Promise<boolean> => {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    throw error;
  }
};

export const chooseDirectory = async (mode: FileSystemPermissionMode = 'readwrite'): Promise<FileSystemDirectoryHandle> => {
  if (typeof window === 'undefined') throw new ProjectPackageError('Local project folders are available only in the browser.');
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) throw new ProjectPackageError('This browser does not support direct project-folder access. Use a .cardforge project file instead.');
  return await picker.call(window, { id: 'cardforge-project-folder', mode, startIn: 'documents' });
};

export const getLocalProjectWorkBinding = async (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')): Promise<LocalProjectFolderBinding | null> => {
  const binding = await readStructuredBrowserValue<LocalProjectFolderBinding>(getWorkBindingStorageKey(workId, namespace));
  if (binding && (!binding.handle || typeof binding.handle.getFileHandle !== 'function')) {
    throw new ProjectPackageError('The saved Set folder is unreadable. Reopen the folder before saving.');
  }
  return binding;
};

