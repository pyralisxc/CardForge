import {
  decodeCardForgeProjectPackage,
  ProjectPackageError,
} from '../lib/projectPackageCodec';
import {
  materializeBrowserProjectSnapshot,
} from './browserProjectPackage';
import {
  referenceCardForgeProjectSnapshotAssets,
} from '../lib/projectPackageAssetReferences';
import {
  getBrowserProjectAssetReference,
} from '../persistence/contentAddressedBrowserAssets';
import {
  CARDFORGE_PROJECT_FILE_EXTENSION,
} from '../model/projectPackage';
import {
  getScopedProjectStorageNamespace,
} from '../persistence/projectPersistenceScope';
import {
  readStructuredBrowserValue,
  writeStructuredBrowserChanges,
  writeStructuredBrowserValue,
} from '../persistence/structuredBrowserStorage';
import {
  useProjectStore,
} from '../store/workspaceStore';
import {
  selectAllTemplates,
} from '../store/selectors';
import {
  mapProjectDocumentIdentity,
  type ProjectDocumentIdentityMap,
} from '../model/projectDocumentIdentity';
import {
  applyProjectDocumentToWorkspace,
} from './projectWorkspaceDocument';
import {
  type FileSystemPermissionMode,
  type LocalFolderReconnectChoice,
  type LocalProjectFolderBinding,
  LOCAL_FOLDER_LIST_KEY,
  LOCAL_PROJECT_FILE_NAME,
  LocalFolderOpenedUnlinkedError,
  LocalFolderPermissionRequired,
  LocalFolderReconnectRequired,
  assertFolderScope,
  chooseDirectory,
  fileExists,
  folderFileName,
  getBindingStorageKey,
  getLocalProjectWorkBinding,
  getPermission,
  getWorkBindingStorageKey,
  indexWorkBinding,
  notifyLocalProjectFolderChange,
  persistBinding,
  readAttachedBinding,
  readWorkBindingIndex,
  requireFolderCoordination,
  requireWritePermission,
} from './localProjectFolderBindings';
import {
  listKnownLocalProjectFolders,
  listLocalProjectWorkBindings,
  reconnectFolderUnderLock,
  saveCardSetToAttachedFolder,
  serializeFolderSave,
  writeSnapshotToDirectory,
} from './localProjectFolderSave';

export const openProjectDirectory = async (
  directory: FileSystemDirectoryHandle,
  namespace: string,
  expectedState: ReturnType<typeof useProjectStore.getState>,
  remembered?: LocalProjectFolderBinding & { workId: string },
  preserveActiveSet = false,
  assertCurrent?: () => void,
  selectedFileName?: string,
  expectedSelectedRevision?: string,
  updatePrimary = true,
): Promise<LocalProjectFolderBinding> => {
  assertFolderScope(namespace);
  let fileHandle: FileSystemFileHandle;
  try {
    fileHandle = await directory.getFileHandle(selectedFileName ?? folderFileName(remembered));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      throw new ProjectPackageError(`“${directory.name}” does not contain ${selectedFileName ?? folderFileName(remembered)}. Choose the saved file again; existing work was left unchanged.`);
    }
    throw error;
  }
  const file = await fileHandle.getFile();
  assertFolderScope(namespace);
  if (remembered) {
    // Decode and verify the archive once, then inspect its exact source revision
    // before materializing any assets into this account's browser workspace.
    const snapshot = await decodeCardForgeProjectPackage(file);
    assertFolderScope(namespace);
    const inspected = referenceCardForgeProjectSnapshotAssets(snapshot, (asset) => getBrowserProjectAssetReference(asset.id));
    if (inspected.cardSets.length !== 1) {
      throw new ProjectPackageError('This remembered folder no longer contains one current CardForge Set. Browser and folder work were left unchanged.');
    }
    if (!remembered.sourceRevision || snapshot.manifest.projectRevision !== remembered.sourceRevision) {
      throw new ProjectPackageError('The folder has changed or its saved revision is unavailable. Browser and folder work were left unchanged. Back up both copies before comparing them; do not save over the folder.');
    }
    if (remembered.portableWorkId && remembered.portableWorkId !== inspected.cardSets[0]!.id) {
      throw new ProjectPackageError('This folder file contains a different Set. Browser and folder work were left unchanged.');
    }
    if (useProjectStore.getState().cardSets.some((set) => set.id === remembered.workId)) return remembered;
    if (typeof navigator === 'undefined' || !navigator.locks?.request) {
      throw new ProjectPackageError('This browser cannot safely coordinate opening this linked folder Set across tabs. Your folder and device work remain unchanged.');
    }
    const importedDocument = await materializeBrowserProjectSnapshot(snapshot);
    assertFolderScope(namespace);
    // Reuse the shared mapping across tabs; replacing it would make a tab
    // that already opened this Set unable to restore its portable identities.
    const identities: ProjectDocumentIdentityMap = structuredClone(remembered.identities ?? {});
    identities.set = { ...identities.set, [importedDocument.cardSets[0]!.id]: remembered.workId };
    const document = mapProjectDocumentIdentity(importedDocument, identities, 'open');
    const existingTemplateIds = new Set(selectAllTemplates(expectedState).map((template) => template.id));
    if (document.userTemplates.some((template) => template.id && existingTemplateIds.has(template.id))) {
      throw new ProjectPackageError('This folder Set shares a Template identity with other device work. Open the Set file as an independent copy instead; the folder and device work remain unchanged.');
    }
    // Persist the inverse mapping before publishing remapped work into the
    // workspace, so a later save cannot silently replace portable identities.
    const mappedBinding = { ...remembered, identities };
    await writeStructuredBrowserValue(getWorkBindingStorageKey(remembered.workId, namespace), mappedBinding);
    assertFolderScope(namespace);
    await applyProjectDocumentToWorkspace(document, 'merge', { expectedState, preserveOutputPreferences: true, ...(preserveActiveSet ? { preserveActiveSet: true } : {}), ...(assertCurrent ? { assertCurrent } : {}) });
    assertFolderScope(namespace);
    return mappedBinding;
  }
  const snapshot = await decodeCardForgeProjectPackage(file);
  assertFolderScope(namespace);
  if (expectedSelectedRevision && snapshot.manifest.projectRevision !== expectedSelectedRevision) {
    throw new ProjectPackageError('The selected folder file changed. Review it before opening a copy; existing work was left unchanged.');
  }
  // Capture the account before materialization can write asset bytes. The
  // materializer retains that scope even if the active account changes later.
  const document = await materializeBrowserProjectSnapshot(snapshot);
  assertFolderScope(namespace);
  const imported = await applyProjectDocumentToWorkspace(document, 'copy', { expectedState });
  assertFolderScope(namespace);
  const binding: LocalProjectFolderBinding = {
    handle: directory,
    folderName: directory.name,
    sourceRevision: snapshot.manifest.projectRevision,
    lastSavedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
    workId: document.cardSets.length === 1 ? imported.activeSetId : null,
    packageScope: document.cardSets.length === 1 ? 'set' : 'workspace',
    ...(document.cardSets.length === 1 ? { workName: document.cardSets[0]!.name } : {}),
    ...(document.cardSets.length === 1 ? { portableWorkId: document.cardSets[0]!.id } : {}),
    ...(selectedFileName && selectedFileName !== LOCAL_PROJECT_FILE_NAME ? { fileName: selectedFileName } : {}),
  };
  try {
    if (binding.workId && document.cardSets.length === 1) {
      await writeStructuredBrowserValue(getWorkBindingStorageKey(binding.workId, namespace), binding);
      await indexWorkBinding(binding.workId, namespace);
    }
    if (updatePrimary) await persistBinding(binding, namespace);
  } catch (error) {
    assertFolderScope(namespace);
    if (imported.activeSetId) throw new LocalFolderOpenedUnlinkedError(imported.activeSetId, namespace);
    throw error;
  }
  return binding;
};

export const openRememberedLocalProject = async (workId: string, options: { preserveActiveSet?: boolean; assertCurrent?: () => void } = {}): Promise<{ setId: string; sourceRevision: string }> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
  const expectedState = useProjectStore.getState();
  const binding = await getLocalProjectWorkBinding(workId, namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('This folder link is unavailable. Add or reconnect the folder in Library → Locations.');
  if (binding.disconnected) throw new LocalFolderPermissionRequired('Reconnect this folder to open the saved Set. Browser and folder work remain unchanged.');
  const permission = await getPermission(binding.handle, false, 'read');
  assertFolderScope(namespace);
  if (permission !== 'granted') {
    throw new ProjectPackageError('This folder needs read permission again. Reconnect it in Library → Locations; CardForge will not request access in the background.');
  }
  const opened = await openProjectDirectory(binding.handle, namespace, expectedState, { ...binding, workId }, options.preserveActiveSet, options.assertCurrent);
  return { setId: workId, sourceRevision: opened.sourceRevision! };
  });
};

export const openNamedProjectInDirectory = async (
  directory: FileSystemDirectoryHandle,
  fileName: string,
  namespace: string,
  expectedState: ReturnType<typeof useProjectStore.getState>,
  decision?: { choice: LocalFolderReconnectChoice; action: 'reconnect' | 'copy' },
  updatePrimary = true,
): Promise<LocalProjectFolderBinding> => {
  const matches: Array<LocalProjectFolderBinding & { workId: string }> = [];
  const missing: Array<LocalProjectFolderBinding & { workId: string }> = [];
  for (const workId of await readWorkBindingIndex(namespace)) {
    const binding = await getLocalProjectWorkBinding(workId, namespace);
    if (binding && await directory.isSameEntry(binding.handle)) {
      if (folderFileName(binding) === fileName) matches.push({ ...binding, workId });
      else if (binding.portableWorkId && !await fileExists(directory, folderFileName(binding))) missing.push({ ...binding, workId });
    }
    assertFolderScope(namespace);
  }
  if (matches.length > 1) throw new ProjectPackageError('More than one browser Set is linked to this file. Open the intended Set from Desk or Library; no work was changed.');
  let reconnect: (LocalProjectFolderBinding & { workId: string }) | undefined;
  let decisionMatched = false;
  if (!matches.length && missing.length) {
    const snapshot = await decodeCardForgeProjectPackage(await (await directory.getFileHandle(fileName)).getFile());
    assertFolderScope(namespace);
    const document = referenceCardForgeProjectSnapshotAssets(snapshot, (asset) => getBrowserProjectAssetReference(asset.id));
    const portableWorkId = document.cardSets.length === 1 ? document.cardSets[0]!.id : undefined;
    const candidates = missing.filter((binding) => binding.portableWorkId === portableWorkId);
    if (candidates.length > 1) throw new ProjectPackageError('More than one missing folder link matches this Set. Existing work was left unchanged; review the folder copies before opening.');
    const candidate = candidates[0];
    if (candidate && portableWorkId) {
      const choice: LocalFolderReconnectChoice = {
        namespace, fileName, sourceRevision: snapshot.manifest.projectRevision, portableWorkId,
        workId: candidate.workId, workName: candidate.workName ?? document.cardSets[0]!.name,
        previousFileName: folderFileName(candidate), previousRevision: candidate.sourceRevision,
      };
      if (!decision) throw new LocalFolderReconnectRequired(choice);
      if (JSON.stringify(decision.choice) !== JSON.stringify(choice)) throw new ProjectPackageError('The folder file or its saved link changed. Review the updated file before choosing again; existing work was left unchanged.');
      decisionMatched = true;
      if (decision.action === 'reconnect') reconnect = candidate;
    }
  }
  if (decision && !decisionMatched) throw new ProjectPackageError('The saved folder link changed. Review the file before choosing again; existing work was left unchanged.');
  if (reconnect && await fileExists(directory, decision!.choice.previousFileName)) throw new ProjectPackageError('The previous folder file is available again. Review both files before reconnecting; existing work was left unchanged.');
  const opened = await openProjectDirectory(directory, namespace, expectedState, matches[0] ?? reconnect, false, undefined, fileName, decision?.choice.sourceRevision, updatePrimary);
  const finalBinding = reconnect ? { ...opened, fileName } : opened;
  try {
    if (reconnect) {
      assertFolderScope(namespace);
      await writeStructuredBrowserValue(getWorkBindingStorageKey(reconnect.workId, namespace), finalBinding);
    }
    if (updatePrimary && (matches[0] || reconnect)) await persistBinding(finalBinding, namespace);
  } catch (error) {
    assertFolderScope(namespace);
    if (finalBinding.workId && useProjectStore.getState().cardSets.some((set) => set.id === finalBinding.workId)) {
      throw new LocalFolderOpenedUnlinkedError(finalBinding.workId, namespace);
    }
    throw error;
  }
  assertFolderScope(namespace);
  return finalBinding;
};

/** Open only the file selected from the currently presented folder. */
export const openSelectedProjectFromFolder = async (presented: LocalProjectFolderBinding, fileName: string, decision?: { choice: LocalFolderReconnectChoice; action: 'reconnect' | 'copy' }): Promise<LocalProjectFolderBinding> => {
  if (!fileName.toLowerCase().endsWith(CARDFORGE_PROJECT_FILE_EXTENSION) || /[\\/]/.test(fileName)) throw new ProjectPackageError('Choose a CardForge file from this folder.');
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  return await serializeFolderSave(namespace, async () => {
    const known = await listKnownLocalProjectFolders();
    assertFolderScope(namespace);
    const selected = (await Promise.all(known.map(async (folder) => await folder.binding.handle.isSameEntry(presented.handle) ? folder : null))).find(Boolean);
    if (!selected || !selected.connected) throw new ProjectPackageError('The selected folder is disconnected. Reconnect it before opening a file.');
    if (await getPermission(selected.binding.handle, false, 'read') !== 'granted') throw new ProjectPackageError('Reconnect this folder to open its files.');
    assertFolderScope(namespace);
    return await openNamedProjectInDirectory(selected.binding.handle, fileName, namespace, expectedState, decision, false);
  });
};

export const openProjectFromFolder = async (): Promise<LocalProjectFolderBinding> => {
  const expectedState = useProjectStore.getState();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const directory = await chooseDirectory('read');
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  // A picker open is a user gesture; reading must not require write access.
  if (await getPermission(directory, false, 'read') !== 'granted') {
    throw new ProjectPackageError('The selected folder did not grant read access. Choose it again to open the saved Set.');
  }
  if (typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function') await reconnectFolderUnderLock(directory, namespace, true);
  else {
    const paused = await listLocalProjectWorkBindings();
    if ((await Promise.all(paused.map(async (binding) => Boolean(binding.disconnected && await binding.handle.isSameEntry(directory))))).some(Boolean)) requireFolderCoordination();
  }
  assertFolderScope(namespace);
  const directoryEntries = directory as FileSystemDirectoryHandle & { values?: () => AsyncIterable<FileSystemHandle> };
  const files: string[] = [];
  if (directoryEntries.values) {
    for await (const entry of directoryEntries.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith(CARDFORGE_PROJECT_FILE_EXTENSION)) files.push(entry.name);
    }
  } else if (await fileExists(directory, LOCAL_PROJECT_FILE_NAME)) {
    files.push(LOCAL_PROJECT_FILE_NAME);
  }
  assertFolderScope(namespace);
  if (files.length !== 1) {
    const folder: LocalProjectFolderBinding = { handle: directory, folderName: directory.name, sourceRevision: null, lastSavedAt: null, folderOnly: true };
    return folder;
  }
  try {
    return await openNamedProjectInDirectory(directory, files[0]!, namespace, expectedState, undefined, false);
  } catch (error) {
    if (!(error instanceof LocalFolderReconnectRequired)) throw error;
    // A folder picker has no selected-file choice UI. Attach the directory so
    // the existing file list can present the reconnect-or-copy decision.
    const folder: LocalProjectFolderBinding = { handle: directory, folderName: directory.name, sourceRevision: null, lastSavedAt: null, folderOnly: true };
    return folder;
  }

  });
};

export const saveProjectToAttachedFolder = async (): Promise<LocalProjectFolderBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const binding = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('No local project folder is attached. Choose a folder first.');
  if (!binding.workId && binding.packageScope !== 'workspace') {
    throw new ProjectPackageError('Reopen this folder before saving so CardForge can verify whether it contains one Set or a workspace backup. Existing files were left unchanged.');
  }
  if (binding.workId) return await saveCardSetToAttachedFolder(binding.workId, binding);
  return await serializeFolderSave(namespace, async () => {
    const current = await readAttachedBinding(namespace);
    assertFolderScope(namespace);
    if (!current || current.workId || current.packageScope !== 'workspace' || current.sourceRevision !== binding.sourceRevision || !await current.handle.isSameEntry(binding.handle)) {
      throw new ProjectPackageError('The attached folder changed. The workspace backup was left unchanged.');
    }
    return await writeSnapshotToDirectory(current.handle, current, undefined, namespace);
  });
};

export const reconnectAttachedProjectFolder = async (presentedHandle?: FileSystemDirectoryHandle): Promise<LocalProjectFolderBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  // The panel already has this handle. Request permission before awaiting IDB,
  // so the browser still sees the explicit click's transient user activation.
  if (presentedHandle) await requireWritePermission(presentedHandle);
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  const binding = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('No local project folder is attached.');
  if (presentedHandle) {
    if (!await presentedHandle.isSameEntry(binding.handle)) {
      throw new ProjectPackageError('The selected folder changed while reconnecting. No folder binding was changed.');
    }
  } else {
    await requireWritePermission(binding.handle);
  }
  assertFolderScope(namespace);
  await persistBinding(binding, namespace);
  return binding;
  });
};

/** Request access to the folder the creator actually selected, without changing primary. */
export const reconnectKnownLocalProjectFolder = async (presented: LocalProjectFolderBinding, mode: FileSystemPermissionMode = 'readwrite'): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (mode === 'readwrite') await requireWritePermission(presented.handle);
  else if (await getPermission(presented.handle, true, 'read') !== 'granted') throw new LocalFolderPermissionRequired('CardForge needs read permission to reopen this folder. Existing files and browser work remain unchanged.');
  await serializeFolderSave(namespace, async () => {
    assertFolderScope(namespace);
    await reconnectFolderUnderLock(presented.handle, namespace, false);
  });
};

export const disconnectLocalProjectFolder = async (presented?: LocalProjectFolderBinding): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
  const attached = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  const selected = presented ?? attached;
  if (!selected) return;
  const known = await listKnownLocalProjectFolders();
  if (!(await Promise.all(known.map(async (entry) => entry.connected && await entry.binding.handle.isSameEntry(selected.handle)))).some(Boolean)) throw new ProjectPackageError('The selected folder is no longer connected. Refresh before disconnecting.');
  const isPrimary = Boolean(attached && await attached.handle.isSameEntry(selected.handle));
  const bindings = await listLocalProjectWorkBindings();
  const matching = await Promise.all(bindings.map(async (binding) => ({
    workId: binding.workId,
    binding,
    matches: await selected.handle.isSameEntry(binding.handle),
  })));
  const registered = await readStructuredBrowserValue<LocalProjectFolderBinding[]>(`${namespace}:${LOCAL_FOLDER_LIST_KEY}`);
  if (registered !== null && !Array.isArray(registered)) throw new ProjectPackageError('Saved folder locations could not be read. Existing files and links were left unchanged.');
  const remainingFolders = await Promise.all((registered ?? []).map(async (folder) => await selected.handle.isSameEntry(folder.handle) ? { ...folder, disconnected: true } : folder));
  if (!(await Promise.all(remainingFolders.map(async (folder) => await selected.handle.isSameEntry(folder.handle)))).some(Boolean)) remainingFolders.push({ ...selected, disconnected: true });
  assertFolderScope(namespace);
  await writeStructuredBrowserChanges([
    ...matching.filter((entry) => entry.matches).map((entry) => {
      const { permission: _permission, writePermission: _writePermission, ...binding } = entry.binding;
      return { key: getWorkBindingStorageKey(entry.workId, namespace), value: { ...binding, disconnected: true } };
    }),
    { key: `${namespace}:${LOCAL_FOLDER_LIST_KEY}`, value: remainingFolders },
    ...(isPrimary ? [{ key: getBindingStorageKey(namespace), remove: true as const }] : []),
  ], () => assertFolderScope(namespace));
  assertFolderScope(namespace);
  notifyLocalProjectFolderChange();
  });
};

export const getLocalProjectFileName = () => LOCAL_PROJECT_FILE_NAME;

