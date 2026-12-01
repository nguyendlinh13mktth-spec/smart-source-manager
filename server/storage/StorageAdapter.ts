import fs from 'fs';
import path from 'path';
import type {
  AICategorySuggestion,
  ActivityLogEntry,
  CategoryNode,
  EngineSettings,
  VideoAsset,
  VideoScriptProject,
} from '../../src/types/media.ts';
import {
  createDefaultSettings,
  createInitialCategories,
} from '../data/seedData.ts';

export interface DatabaseState {
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  settings: EngineSettings;
  scripts: VideoScriptProject[];
}

const VALID_WORKSPACE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function sanitizeWorkspaceId(raw?: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const trimmed = raw.trim();
  if (!trimmed || !VALID_WORKSPACE_ID_RE.test(trimmed)) {
    return 'default';
  }
  return trimmed;
}

/**
 * Modular storage contract so the JSON persistence layer can be swapped
 * cleanly for SQLite (better-sqlite3) when running locally on Windows.
 */
export interface StorageAdapter {
  readonly driverName: string;
  init(workspaceId?: string): Promise<void>;
  readState(workspaceId?: string): Promise<DatabaseState>;
  writeState(nextState: DatabaseState, workspaceId?: string): Promise<void>;
  listVideos(workspaceId?: string): Promise<VideoAsset[]>;
  getVideo(id: string, workspaceId?: string): Promise<VideoAsset | undefined>;
  upsertVideo(video: VideoAsset, workspaceId?: string): Promise<VideoAsset>;
  upsertVideoWithActivity(
    video: VideoAsset,
    entry: ActivityLogEntry,
    workspaceId?: string,
  ): Promise<VideoAsset>;
  saveCategories(categories: CategoryNode[], workspaceId?: string): Promise<CategoryNode[]>;
  saveSuggestions(
    suggestions: AICategorySuggestion[],
    workspaceId?: string,
  ): Promise<AICategorySuggestion[]>;
  appendActivity(entry: ActivityLogEntry, workspaceId?: string): Promise<void>;
  saveSettings(settings: EngineSettings, workspaceId?: string): Promise<EngineSettings>;
  resetSampleCatalog(workspaceId?: string): Promise<DatabaseState>;
}

interface WorkspaceCacheEntry {
  dbFilePath: string;
  cachedState: DatabaseState | null;
  initPromise: Promise<void> | null;
  writeQueue: Promise<void>;
  flushTimer: ReturnType<typeof setTimeout> | null;
  flushPendingResolvers: Array<() => void>;
}

export class JsonFileStorageAdapter implements StorageAdapter {
  readonly driverName = 'JsonFileStorageAdapter (Per-Workspace Isolated · SQLite-ready)';
  private readonly workspacesDir: string;
  private readonly workspaces = new Map<string, WorkspaceCacheEntry>();

  constructor(dataDir = path.resolve(process.cwd(), 'data')) {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.workspacesDir = path.resolve(dataDir, 'workspaces');
    if (!fs.existsSync(this.workspacesDir)) {
      fs.mkdirSync(this.workspacesDir, { recursive: true });
    }
  }

  private resolveWorkspaceFilePath(workspaceId: string): string {
    const safeId = sanitizeWorkspaceId(workspaceId);
    const resolved = path.resolve(this.workspacesDir, `${safeId}.json`);
    if (!resolved.startsWith(this.workspacesDir + path.sep)) {
      throw new Error('Đường dẫn workspace không hợp lệ.');
    }
    return resolved;
  }

  private getEntry(workspaceId?: string): WorkspaceCacheEntry {
    const safeId = sanitizeWorkspaceId(workspaceId);
    let entry = this.workspaces.get(safeId);
    if (!entry) {
      entry = {
        dbFilePath: this.resolveWorkspaceFilePath(safeId),
        cachedState: null,
        initPromise: null,
        writeQueue: Promise.resolve(),
        flushTimer: null,
        flushPendingResolvers: [],
      };
      this.workspaces.set(safeId, entry);
    }
    return entry;
  }

  async init(workspaceId = 'default'): Promise<void> {
    const entry = this.getEntry(workspaceId);
    if (entry.cachedState) return;
    if (!entry.initPromise) {
      entry.initPromise = (async () => {
        if (!fs.existsSync(entry.dbFilePath)) {
          const initial: DatabaseState = {
            videos: [],
            categories: createInitialCategories(),
            suggestions: [],
            activity: [],
            settings: createDefaultSettings(),
            scripts: [],
          };
          entry.cachedState = initial;
          await this.flushToDiskNow(entry, initial);
        } else {
          const raw = await fs.promises.readFile(entry.dbFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as DatabaseState;
          const defaultSet = createDefaultSettings();
          const loadedSet = parsed.settings ?? {};
          parsed.settings = {
            ...defaultSet,
            ...loadedSet,
            batchConcurrency: Math.max(
              loadedSet.batchConcurrency && loadedSet.batchConcurrency > 12 ? loadedSet.batchConcurrency : 0,
              defaultSet.batchConcurrency,
            ),
          };
          parsed.videos = Array.isArray(parsed.videos) ? parsed.videos : [];
          parsed.scripts = Array.isArray(parsed.scripts) ? parsed.scripts : [];
          parsed.suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
          parsed.activity = Array.isArray(parsed.activity) ? parsed.activity : [];
          parsed.categories = Array.isArray(parsed.categories)
            ? parsed.categories
            : createInitialCategories();
          entry.cachedState = parsed;
        }
      })();
    }
    await entry.initPromise;
  }

  private async flushToDiskNow(
    entry: WorkspaceCacheEntry,
    snapshot: DatabaseState,
  ): Promise<void> {
    const payload = JSON.stringify(snapshot);
    entry.writeQueue = entry.writeQueue.then(async () => {
      const tempPath = `${entry.dbFilePath}.tmp`;
      await fs.promises.writeFile(tempPath, payload, 'utf-8');
      await fs.promises.rename(tempPath, entry.dbFilePath);
    });
    return entry.writeQueue;
  }

  /**
   * Gộp các lượt ghi dồn dập khi xử lý lô song song (batch concurrency) để tránh nghẽn I/O ổ đĩa.
   */
  private scheduleDiskFlush(entry: WorkspaceCacheEntry): void {
    if (entry.flushTimer) return;
    entry.flushTimer = setTimeout(() => {
      entry.flushTimer = null;
      const snapshot = entry.cachedState;
      const resolvers = entry.flushPendingResolvers.splice(0);
      if (!snapshot) {
        resolvers.forEach((r) => r());
        return;
      }
      void this.flushToDiskNow(entry, snapshot).finally(() => {
        resolvers.forEach((r) => r());
      });
    }, 120);
  }

  async readState(workspaceId = 'default'): Promise<DatabaseState> {
    await this.init(workspaceId);
    return this.getEntry(workspaceId).cachedState!;
  }

  async writeState(nextState: DatabaseState, workspaceId = 'default'): Promise<void> {
    await this.init(workspaceId);
    const entry = this.getEntry(workspaceId);
    entry.cachedState = nextState;
    if (entry.flushTimer) {
      clearTimeout(entry.flushTimer);
      entry.flushTimer = null;
    }
    await this.flushToDiskNow(entry, nextState);
  }

  async listVideos(workspaceId = 'default'): Promise<VideoAsset[]> {
    const state = await this.readState(workspaceId);
    return state.videos;
  }

  async getVideo(id: string, workspaceId = 'default'): Promise<VideoAsset | undefined> {
    const state = await this.readState(workspaceId);
    return state.videos.find((v) => v.id === id);
  }

  async upsertVideo(video: VideoAsset, workspaceId = 'default'): Promise<VideoAsset> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    const idx = state.videos.findIndex((v) => v.id === video.id);
    if (idx >= 0) {
      state.videos[idx] = video;
    } else {
      state.videos.unshift(video);
    }
    this.scheduleDiskFlush(entry);
    return video;
  }

  async upsertVideoWithActivity(
    video: VideoAsset,
    activityEntry: ActivityLogEntry,
    workspaceId = 'default',
  ): Promise<VideoAsset> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    const idx = state.videos.findIndex((v) => v.id === video.id);
    if (idx >= 0) {
      state.videos[idx] = video;
    } else {
      state.videos.unshift(video);
    }
    state.activity = [activityEntry, ...state.activity].slice(0, 60);
    this.scheduleDiskFlush(entry);
    return video;
  }

  async saveCategories(
    categories: CategoryNode[],
    workspaceId = 'default',
  ): Promise<CategoryNode[]> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    state.categories = categories;
    await this.flushToDiskNow(entry, state);
    return categories;
  }

  async saveSuggestions(
    suggestions: AICategorySuggestion[],
    workspaceId = 'default',
  ): Promise<AICategorySuggestion[]> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    state.suggestions = suggestions;
    await this.flushToDiskNow(entry, state);
    return suggestions;
  }

  async appendActivity(activityEntry: ActivityLogEntry, workspaceId = 'default'): Promise<void> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    state.activity = [activityEntry, ...state.activity].slice(0, 60);
    this.scheduleDiskFlush(entry);
  }

  async saveSettings(
    settings: EngineSettings,
    workspaceId = 'default',
  ): Promise<EngineSettings> {
    const state = await this.readState(workspaceId);
    const entry = this.getEntry(workspaceId);
    state.settings = settings;
    await this.flushToDiskNow(entry, state);
    return settings;
  }

  async resetSampleCatalog(workspaceId = 'default'): Promise<DatabaseState> {
    const state = await this.readState(workspaceId);
    const nextState: DatabaseState = {
      videos: [],
      categories: createInitialCategories(),
      suggestions: [],
      activity: [],
      settings: state.settings,
      scripts: [],
    };
    await this.writeState(nextState, workspaceId);
    return nextState;
  }
}
