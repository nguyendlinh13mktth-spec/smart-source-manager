import type {
  AICategorySuggestion,
  ActivityLogEntry,
  CategoryNode,
  EngineSettings,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';

const WORKSPACE_ID_STORAGE_KEY = 'ssm_local_workspace_id';
const HISTORY_DB_NAME = 'ssm_local_workspace_history';
const HISTORY_DB_VERSION = 1;
const WORKSPACE_STORE_NAME = 'workspaces';
const VALID_WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

let inMemoryFallbackWorkspaceId: string | null = null;

export interface LocalWorkspaceSnapshot {
  workspaceId: string;
  savedAt: string;
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  settings: EngineSettings;
  scripts: VideoScriptProject[];
}

function generateWorkspaceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  const partA = Math.random().toString(36).slice(2, 10);
  const partB = Date.now().toString(36);
  return `ws_${partB}_${partA}`.slice(0, 32);
}

export function getOrCreateLocalWorkspaceId(): string {
  if (inMemoryFallbackWorkspaceId && VALID_WORKSPACE_ID_RE.test(inMemoryFallbackWorkspaceId)) {
    return inMemoryFallbackWorkspaceId;
  }

  try {
    const existing = window.localStorage.getItem(WORKSPACE_ID_STORAGE_KEY);
    if (existing && VALID_WORKSPACE_ID_RE.test(existing)) {
      inMemoryFallbackWorkspaceId = existing;
      return existing;
    }
    const created = generateWorkspaceId();
    window.localStorage.setItem(WORKSPACE_ID_STORAGE_KEY, created);
    inMemoryFallbackWorkspaceId = created;
    return created;
  } catch {
    if (!inMemoryFallbackWorkspaceId) {
      inMemoryFallbackWorkspaceId = generateWorkspaceId();
    }
    return inMemoryFallbackWorkspaceId;
  }
}

function openHistoryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng trên trình duyệt này.'));
      return;
    }
    const request = indexedDB.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORKSPACE_STORE_NAME)) {
        db.createObjectStore(WORKSPACE_STORE_NAME, { keyPath: 'workspaceId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Không thể mở bộ nhớ lịch sử cục bộ.'));
  });
}

function sanitizeVideosForSnapshot(videos: VideoAsset[]): VideoAsset[] {
  return videos.map((v) => {
    const hasDeadBlob = typeof v.videoUrl === 'string' && v.videoUrl.startsWith('blob:');
    return {
      ...v,
      videoUrl: hasDeadBlob ? undefined : v.videoUrl,
    };
  });
}

export async function saveLocalWorkspaceSnapshot(
  snapshot: Omit<LocalWorkspaceSnapshot, 'savedAt'>,
): Promise<void> {
  if (!VALID_WORKSPACE_ID_RE.test(snapshot.workspaceId)) return;
  try {
    const db = await openHistoryDatabase();
    const record: LocalWorkspaceSnapshot = {
      ...snapshot,
      videos: sanitizeVideosForSnapshot(snapshot.videos),
      activity: snapshot.activity.slice(0, 60),
      savedAt: new Date().toISOString(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE_NAME, 'readwrite');
      tx.objectStore(WORKSPACE_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Bỏ qua im lặng nếu trình duyệt chặn IndexedDB (ví dụ chế độ ẩn danh chặt)
  }
}

export async function loadLocalWorkspaceSnapshot(
  workspaceId: string,
): Promise<LocalWorkspaceSnapshot | null> {
  if (!VALID_WORKSPACE_ID_RE.test(workspaceId)) return null;
  try {
    const db = await openHistoryDatabase();
    const result = await new Promise<LocalWorkspaceSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE_NAME, 'readonly');
      const req = tx.objectStore(WORKSPACE_STORE_NAME).get(workspaceId);
      req.onsuccess = () => resolve((req.result as LocalWorkspaceSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function clearLocalWorkspaceSnapshot(workspaceId: string): Promise<void> {
  if (!VALID_WORKSPACE_ID_RE.test(workspaceId)) return;
  try {
    const db = await openHistoryDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE_NAME, 'readwrite');
      tx.objectStore(WORKSPACE_STORE_NAME).delete(workspaceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Không nghiêm trọng nếu bỏ qua
  }
}
