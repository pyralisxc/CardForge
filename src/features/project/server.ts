export { createProjectPersistenceScope } from './lib/projectPersistenceIdentity';
export type { ProjectPersistenceScope } from './lib/projectPersistenceIdentity';
export {
  createProjectDocumentFromState,
  instantiateProjectDocumentCopy,
  materializeProjectTemplateOwnership,
  prepareProjectDocumentCardBindings,
  parseProjectDocumentValue,
  CUSTOM_DIVIDER_ASSETS_STORAGE_KEY,
  CUSTOM_FONT_ASSETS_STORAGE_KEY,
  CUSTOM_ICON_ASSETS_STORAGE_KEY,
  CUSTOM_IMAGE_ASSETS_STORAGE_KEY,
  CUSTOM_TEXTURE_ASSETS_STORAGE_KEY,
} from './model/projectDocument';
export type { ProjectDocumentMcpOperationReceipt, ProjectDocumentV1, ProjectDocumentV4, ProjectDocument } from './model/projectDocument';
export { projectAssetArrayScope, projectAssetChildScope, type ProjectAssetScope } from './model/projectAssetTraversal';
export { assertSetTemplateOwnership, assertSetTemplateOwnershipTransition, getTemplateOwnerSetId, SetTemplateOwnershipError } from './model/setTemplateOwnership';
export {
  getProjectFontValue,
  isProjectFontAssetId,
  isProjectFontMimeType,
  MAX_PROJECT_FONT_BYTES,
  MAX_PROJECT_FONTS,
  normalizeProjectFontAsset,
  normalizeProjectFontAssets,
  PROJECT_FONT_MIME_TYPES,
} from './model/projectFont';
export type { ProjectFontAsset, ProjectFontMimeType } from './model/projectFont';
export {
  CARDFORGE_PROJECT_ASSET_REFERENCE_PREFIX,
  CARDFORGE_PROJECT_FILE_EXTENSION,
  CARDFORGE_PROJECT_MANIFEST_FILE,
  CARDFORGE_PROJECT_PACKAGE_VERSION,
  SET_OWNERSHIP_CARDFORGE_PROJECT_PACKAGE_VERSION,
  CONTEXT_CARDFORGE_PROJECT_PACKAGE_VERSION,
  ARTIFACT_CARDFORGE_PROJECT_PACKAGE_VERSION,
  LEGACY_CARDFORGE_PROJECT_PACKAGE_VERSION,
  getProjectPackageAssetExtension,
  getProjectPackageAssetIdFromReference,
  getProjectPackageAssetReference,
  isProjectPackageAssetId,
  isProjectPackageAssetMimeType,
  MAX_PROJECT_PACKAGE_ASSET_BYTES,
  MAX_PROJECT_PACKAGE_ASSETS,
  MAX_PROJECT_PACKAGE_BYTES,
  MAX_PROJECT_PACKAGE_METADATA_BYTES,
  normalizeProjectFileName,
  PROJECT_PACKAGE_ASSET_MIME_TYPES,
} from './model/projectPackage';
export type {
  CardForgeProjectManifest,
  CardForgeProjectManifestV1,
  CardForgeProjectManifestV2,
  CardForgeProjectManifestV3,
  CardForgeProjectManifestV4,
  CardForgeProjectManifestV5,
  CardForgeProjectPackageSnapshot,
  CardForgeProjectPackageSnapshotV2,
  CardForgeProjectPackageSnapshotV3,
  CardForgeProjectPackageSnapshotV4,
  CardForgeProjectPackageSnapshotV5,
  PortableProjectDocumentV2,
  PortableProjectDocumentV3,
  PortableProjectDocumentV4,
  ProjectPackageAssetDescriptor,
  ProjectPackageAssetMimeType,
  ProjectSourceDescriptor,
  ProjectSourceProvider,
} from './model/projectPackage';
export {
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_DRIVE_FULL_SCOPE,
  GOOGLE_DRIVE_INSTALL_SCOPE,
  GOOGLE_DRIVE_FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_IDENTITY_SCOPES,
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_PROVIDER,
  GOOGLE_DRIVE_ROOT_FOLDER_NAME,
  isGoogleDriveFileId,
  isGoogleDriveProviderRevision,
  isGoogleDriveWorkId,
} from './model/googleDriveProject';
export type {
  GoogleDriveAccessLevel,
  GoogleDriveFolderSelection,
  GoogleDrivePickerConfiguration,
  GoogleDriveProjectConnectionSummary,
  GoogleDriveProjectDownload,
  GoogleDriveProjectListResult,
  GoogleDriveProjectSummary,
  GoogleDriveUploadCompletion,
  GoogleDriveUploadPrepareResult,
} from './model/googleDriveProject';
export {
  buildCardForgeProjectSnapshot,
  createCardForgeProjectPackageBlob,
  decodeCardForgeProjectPackage,
  decodeProjectFile,
  encodeCardForgeProjectPackage,
  hydrateCardForgeProjectSnapshot,
  writeCardForgeProjectPackage,
  ProjectPackageError,
} from './lib/projectPackageCodec';
export type { DecodedProjectFile } from './lib/projectPackageCodec';
export {
  buildGoogleDriveProjectAuthorizationUrl,
  connectGoogleDriveProjectStorage,
  getGoogleDriveConnectionLoginHint,
  deleteGoogleDriveProject,
  disconnectGoogleDriveProjectStorage,
  getGoogleDriveDisconnectGeneration,
  inspectGoogleDriveDisconnect,
  removeGoogleDriveConnectionOnly,
  getGoogleDriveProject,
  getGoogleDriveProjectSummary,
  getGoogleDriveProjectThumbnail,
  getGoogleDriveProjectConnection,
  listGoogleDriveProjectConnections,
  getGoogleDriveProjectStorageConfiguration,
  listGoogleDriveProjects,
  listGoogleDriveProjectsPage,
  prepareGoogleDriveProjectUpload,
  ProjectStorageProviderError,
  updateGoogleDriveProjectFromServer,
} from './server/googleDriveProjectStore';
export { getGoogleDriveScopePolicy } from './server/googleDriveAccessPolicy';
export {
  createGoogleDriveProjectFolder,
  getGoogleDrivePickerConfiguration,
  getGoogleDriveSelectedProjectFolder,
  selectGoogleDriveProjectFolder,
} from './server/googleDriveFolderPickerStore';
export {
  createCardSetTransfer,
  createCardTransfer,
  parseCardForgeTransferValue,
} from './model/cardTransfer';
export type { CardForgeTransferV1 } from './model/cardTransfer';
export {
  PROJECT_ASSET_BINDINGS,
  PROJECT_ASSET_REQUIREMENT_KINDS,
  PROJECT_ASSET_REQUIREMENT_SOURCES,
  PROJECT_ASSET_REQUIREMENT_STATUSES,
  PROJECT_PRODUCTION_DECISION_MODES,
  PROJECT_PRODUCTION_PLAN_VERSION,
  PROJECT_PRODUCTION_SIZE_UNITS,
  summarizeProjectProductionAssets,
} from './model/projectProductionPlan';
export type {
  ProjectAssetBinding,
  ProjectAssetRequirement,
  ProjectAssetRequirementKind,
  ProjectAssetRequirementSource,
  ProjectAssetRequirementStatus,
  ProjectProductionAssetSummary,
  ProjectProductionDecisionMode,
  ProjectProductionOutputSize,
  ProjectProductionPlan,
  ProjectProductionSizeUnit,
  ProjectProductionVisualDirection,
} from './model/projectProductionPlan';

export { browseGoogleDrive } from './server/googleDriveBrowseStore';
export { DRIVE_OPEN_PATH, DRIVE_OPEN_SIGN_IN_LINE, isDriveOpenReturnPath, readDriveOpenState } from './model/googleDriveOpen';
