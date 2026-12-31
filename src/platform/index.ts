export {
  exportFileCrossPlatform,
  encodePayloadToBase64,
  sanitizeExportFilename,
  type ExportFilePayload,
  type FileExportResult,
  type NativeFileDeps,
} from './fileExport';
export {
  hideNativeSplashScreen,
  registerAndroidBackButtonHandler,
  resolveAndroidBackAction,
  syncNativeStatusBar,
  type BackButtonAction,
  type BackButtonDecisionInput,
} from './nativeLifecycle';
export { getAppPlatform, isAndroidNative, isNativeApp, type AppPlatform } from './runtime';
export {
  getLocalStorageArchitectureInfo,
  type LocalStorageArchitectureInfo,
  type StorageEngineKind,
} from './storageAdapter';
