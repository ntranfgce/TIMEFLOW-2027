import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNativeApp } from './runtime';

export interface ExportFilePayload {
  content: string | Uint8Array | ArrayBuffer;
  filename: string;
  mimeType: string;
  title?: string;
}

export interface FileExportResult {
  ok: true;
  mode: 'browser-download' | 'native-share';
  filename: string;
  uri?: string;
}

export interface NativeFileDeps {
  isNative: () => boolean;
  writeCacheFile: (filename: string, base64Data: string) => Promise<{ uri: string }>;
  shareFile: (params: {
    title: string;
    url: string;
    dialogTitle: string;
  }) => Promise<void>;
  browserDownload: (
    content: BlobPart,
    filename: string,
    mimeType: string,
  ) => void;
}

/**
 * Encodes string, Uint8Array, or ArrayBuffer payloads into pure base64
 * without calling Node-only APIs in the browser.
 */
export function encodePayloadToBase64(
  content: string | Uint8Array | ArrayBuffer,
): string {
  const bytes =
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? content
        : new Uint8Array(content);

  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function sanitizeExportFilename(raw: string): string {
  const trimmed = raw.trim().replace(/[\\/:*?"<>|]+/g, '_');
  return trimmed || 'TIMEFLOW_2027_Export.bin';
}

function defaultBrowserDownload(
  content: BlobPart,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const defaultDeps: NativeFileDeps = {
  isNative: isNativeApp,
  async writeCacheFile(filename: string, base64Data: string) {
    return Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });
  },
  async shareFile({ title, url, dialogTitle }) {
    await Share.share({
      title,
      url,
      dialogTitle,
    });
  },
  browserDownload: defaultBrowserDownload,
};

/**
 * Saves and exports Excel (.xlsx), PDF (.pdf), and JSON backup files across
 * Desktop Web (Blob download anchor) and Android Capacitor (Filesystem cache
 * + native Share / Save sheet, requiring zero broad storage permissions).
 */
export async function exportFileCrossPlatform(
  payload: ExportFilePayload,
  overrides: Partial<NativeFileDeps> = {},
): Promise<FileExportResult> {
  const deps: NativeFileDeps = { ...defaultDeps, ...overrides };
  const safeFilename = sanitizeExportFilename(payload.filename);

  if (!deps.isNative()) {
    const blobPart: BlobPart =
      typeof payload.content === 'string'
        ? payload.content
        : payload.content instanceof Uint8Array
          ? new Uint8Array(payload.content)
          : payload.content;
    deps.browserDownload(blobPart, safeFilename, payload.mimeType);
    return {
      ok: true,
      mode: 'browser-download',
      filename: safeFilename,
    };
  }

  const base64Data = encodePayloadToBase64(payload.content);
  const written = await deps.writeCacheFile(safeFilename, base64Data);
  const shareTitle = payload.title ?? safeFilename;
  await deps.shareFile({
    title: shareTitle,
    url: written.uri,
    dialogTitle: shareTitle,
  });

  return {
    ok: true,
    mode: 'native-share',
    filename: safeFilename,
    uri: written.uri,
  };
}
