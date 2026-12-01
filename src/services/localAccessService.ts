const IDB_NAME = 'smart_source_local_fs';
const IDB_VERSION = 1;
const STORE_NAME = 'directory_handles';
const VIDEO_EXT_RE = /\.(mp4|mov|avi|mkv|webm)$/i;

export type DirectoryPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface SavedLocalFolder {
  id: string;
  folderName: string;
  addedAt: string;
  permission: DirectoryPermissionState;
}

export interface DirectoryPickerResult {
  status: 'granted' | 'cancelled' | 'fallback_needed';
  method: 'fs-access-api' | 'webkitdirectory';
  folderName?: string;
  files: File[];
  reason?: string;
}

interface StoredHandleRecord {
  id: string;
  folderName: string;
  addedAt: string;
  handle: FileSystemDirectoryHandle;
}

type DirectoryHandleWithPermission = FileSystemDirectoryHandle & {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  entries?: () => AsyncIterable<[string, FileSystemHandle]>;
};

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng trong trình duyệt này.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Không mở được IndexedDB.'));
  });
}

async function saveHandleRecord(handle: FileSystemDirectoryHandle): Promise<string> {
  const db = await openHandlesDb();
  const id = `dir_${handle.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}`;
  const existing = await listStoredRecords(db);
  const sameName = existing.find((r) => r.folderName === handle.name);
  const record: StoredHandleRecord = {
    id: sameName?.id ?? id,
    folderName: handle.name,
    addedAt: new Date().toISOString(),
    handle,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Không lưu được quyền thư mục.'));
  });
  db.close();
  return record.id;
}

function listStoredRecords(db: IDBDatabase): Promise<StoredHandleRecord[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StoredHandleRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Không đọc được danh sách thư mục.'));
  });
}

export async function listSavedDirectoryHandles(): Promise<SavedLocalFolder[]> {
  try {
    const db = await openHandlesDb();
    const records = await listStoredRecords(db);
    db.close();
    const results: SavedLocalFolder[] = [];
    for (const rec of records) {
      const handle = rec.handle as DirectoryHandleWithPermission;
      let perm: DirectoryPermissionState = 'prompt';
      if (handle && typeof handle.queryPermission === 'function') {
        try {
          perm = await handle.queryPermission({ mode: 'read' });
        } catch {
          perm = 'prompt';
        }
      }
      results.push({
        id: rec.id,
        folderName: rec.folderName,
        addedAt: rec.addedAt,
        permission: perm,
      });
    }
    return results;
  } catch {
    return [];
  }
}

export async function removeSavedDirectoryHandle(id: string): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

async function collectVideoFilesFromHandle(
  dirHandle: FileSystemDirectoryHandle,
  prefix: string,
  out: File[],
  maxFiles = 2000,
): Promise<void> {
  const iterable = dirHandle as DirectoryHandleWithPermission;
  if (typeof iterable.entries !== 'function') return;

  const fileHandlesToFetch: Array<{ handle: FileSystemFileHandle; relPath: string }> = [];
  const subDirs: Array<{ handle: FileSystemDirectoryHandle; subPrefix: string }> = [];

  for await (const [entryName, handle] of iterable.entries()) {
    if (handle.kind === 'directory') {
      subDirs.push({
        handle: handle as FileSystemDirectoryHandle,
        subPrefix: `${prefix}/${entryName}`,
      });
    } else if (handle.kind === 'file') {
      if (!VIDEO_EXT_RE.test(entryName)) continue;
      fileHandlesToFetch.push({
        handle: handle as FileSystemFileHandle,
        relPath: `${prefix}/${entryName}`,
      });
    }
  }

  if (subDirs.length > 0 && out.length + fileHandlesToFetch.length < maxFiles) {
    await Promise.all(
      subDirs.map(async (sub) => {
        if (out.length + fileHandlesToFetch.length >= maxFiles) return;
        await collectVideoFilesFromHandle(sub.handle, sub.subPrefix, out, maxFiles);
      }),
    );
  }

  const batchSize = 24;
  for (let i = 0; i < fileHandlesToFetch.length && out.length < maxFiles; i += batchSize) {
    const chunk = fileHandlesToFetch.slice(i, i + batchSize);
    const fetchedFiles = await Promise.all(
      chunk.map(async ({ handle, relPath }) => {
        try {
          const file = await handle.getFile();
          try {
            Object.defineProperty(file, 'webkitRelativePath', {
              value: relPath,
              configurable: true,
            });
          } catch {
            // ignore readonly property
          }
          return file;
        } catch {
          return null;
        }
      }),
    );
    for (const f of fetchedFiles) {
      if (f && out.length < maxFiles) {
        out.push(f);
      }
    }
  }
}

/**
 * Yêu cầu trình duyệt mở hộp thoại cấp quyền đọc thư mục cục bộ (File System Access API).
 * Nếu đang chạy trong iframe cross-origin bị chặn showDirectoryPicker (SecurityError),
 * trả về status: 'fallback_needed' để kích hoạt hộp thoại webkitdirectory của trình duyệt.
 */
export async function requestDirectoryAccessPrompt(): Promise<DirectoryPickerResult> {
  if (!isFileSystemAccessSupported()) {
    return {
      status: 'fallback_needed',
      method: 'webkitdirectory',
      files: [],
      reason: 'Trình duyệt hiện tại không hỗ trợ File System Access API; chuyển sang hộp thoại chọn thư mục chuẩn.',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
        }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    const dirHandle = await picker({
      id: 'smart-source-media-root',
      mode: 'read',
    });

    const permHandle = dirHandle as DirectoryHandleWithPermission;
    if (typeof permHandle.requestPermission === 'function') {
      const state = await permHandle.requestPermission({ mode: 'read' });
      if (state !== 'granted') {
        return {
          status: 'cancelled',
          method: 'fs-access-api',
          files: [],
          reason: 'Bạn chưa cấp quyền đọc cho thư mục vừa chọn.',
        };
      }
    }

    await saveHandleRecord(dirHandle);
    const files: File[] = [];
    await collectVideoFilesFromHandle(dirHandle, dirHandle.name, files);

    return {
      status: 'granted',
      method: 'fs-access-api',
      folderName: dirHandle.name,
      files,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'cancelled', method: 'fs-access-api', files: [] };
    }
    const isSecurityBlocked =
      err instanceof DOMException &&
      (err.name === 'SecurityError' || err.name === 'NotAllowedError');

    return {
      status: 'fallback_needed',
      method: 'webkitdirectory',
      files: [],
      reason: isSecurityBlocked
        ? 'Trình duyệt đang giới hạn showDirectoryPicker trong khung preview nhúng; chuyển sang hộp thoại cấp quyền thư mục chuẩn của trình duyệt.'
        : err instanceof Error
          ? err.message
          : 'Chuyển sang hộp thoại chọn thư mục chuẩn.',
    };
  }
}

export async function reauthorizeSavedDirectory(
  id: string,
): Promise<DirectoryPickerResult> {
  try {
    const db = await openHandlesDb();
    const records = await listStoredRecords(db);
    db.close();
    const rec = records.find((r) => r.id === id);
    if (!rec) {
      return {
        status: 'fallback_needed',
        method: 'webkitdirectory',
        files: [],
        reason: 'Không tìm thấy bản lưu thư mục trước đó.',
      };
    }

    const handle = rec.handle as DirectoryHandleWithPermission;
    let perm: PermissionState = 'prompt';
    if (typeof handle.queryPermission === 'function') {
      perm = await handle.queryPermission({ mode: 'read' });
    }
    if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
      perm = await handle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') {
      return {
        status: 'cancelled',
        method: 'fs-access-api',
        files: [],
        reason: 'Chưa được cấp lại quyền truy cập thư mục.',
      };
    }

    const files: File[] = [];
    await collectVideoFilesFromHandle(rec.handle, rec.folderName, files);
    return {
      status: 'granted',
      method: 'fs-access-api',
      folderName: rec.folderName,
      files,
    };
  } catch (err) {
    return {
      status: 'fallback_needed',
      method: 'webkitdirectory',
      files: [],
      reason: err instanceof Error ? err.message : 'Không thể xác nhận lại quyền thư mục.',
    };
  }
}
