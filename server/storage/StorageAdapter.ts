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
  createInitialActivity,
  createInitialCategories,
  createInitialSampleVideos,
  createInitialScripts,
  createInitialSuggestions,
} from '../data/seedData.ts';

export interface DatabaseState {
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  settings: EngineSettings;
  scripts: VideoScriptProject[];
}

/**
 * Modular storage contract so the demo JSON persistence layer can be swapped
 * cleanly for SQLite (better-sqlite3) when running locally on Windows.
 */
export interface StorageAdapter {
  readonly driverName: string;
  init(): Promise<void>;
  readState(): Promise<DatabaseState>;
  writeState(nextState: DatabaseState): Promise<void>;
  listVideos(): Promise<VideoAsset[]>;
  getVideo(id: string): Promise<VideoAsset | undefined>;
  upsertVideo(video: VideoAsset): Promise<VideoAsset>;
  upsertVideoWithActivity(video: VideoAsset, entry: ActivityLogEntry): Promise<VideoAsset>;
  saveCategories(categories: CategoryNode[]): Promise<CategoryNode[]>;
  saveSuggestions(suggestions: AICategorySuggestion[]): Promise<AICategorySuggestion[]>;
  appendActivity(entry: ActivityLogEntry): Promise<void>;
  saveSettings(settings: EngineSettings): Promise<EngineSettings>;
  resetSampleCatalog(): Promise<DatabaseState>;
}

export class JsonFileStorageAdapter implements StorageAdapter {
  readonly driverName = 'JsonFileStorageAdapter (In-Memory Cached · SQLite-ready)';
  private readonly dbFilePath: string;
  private cachedState: DatabaseState | null = null;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushPendingResolvers: Array<() => void> = [];

  constructor(dataDir = path.resolve(process.cwd(), 'data')) {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.dbFilePath = path.join(dataDir, 'smart_source_db.json');
  }

  async init(): Promise<void> {
    if (this.cachedState) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        if (!fs.existsSync(this.dbFilePath)) {
          const initial: DatabaseState = {
            videos: createInitialSampleVideos(),
            categories: createInitialCategories(),
            suggestions: createInitialSuggestions(),
            activity: createInitialActivity(),
            settings: createDefaultSettings(),
            scripts: createInitialScripts(),
          };
          this.cachedState = initial;
          await this.flushToDiskNow(initial);
        } else {
          const raw = await fs.promises.readFile(this.dbFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as DatabaseState;
          // Bảo đảm các trường cài đặt mới và scripts có giá trị mặc định
          parsed.settings = {
            ...createDefaultSettings(),
            ...parsed.settings,
          };
          parsed.scripts = parsed.scripts ?? createInitialScripts();
          this.cachedState = parsed;
        }
      })();
    }
    await this.initPromise;
  }

  private async flushToDiskNow(snapshot: DatabaseState): Promise<void> {
    const payload = JSON.stringify(snapshot);
    this.writeQueue = this.writeQueue.then(async () => {
      const tempPath = `${this.dbFilePath}.tmp`;
      await fs.promises.writeFile(tempPath, payload, 'utf-8');
      await fs.promises.rename(tempPath, this.dbFilePath);
    });
    return this.writeQueue;
  }

  /**
   * Gộp các lượt ghi dồn dập khi xử lý lô song song (batch concurrency) để tránh nghẽn I/O ổ đĩa.
   */
  private scheduleDiskFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const snapshot = this.cachedState;
      const resolvers = this.flushPendingResolvers.splice(0);
      if (!snapshot) {
        resolvers.forEach((r) => r());
        return;
      }
      void this.flushToDiskNow(snapshot).finally(() => {
        resolvers.forEach((r) => r());
      });
    }, 120);
  }

  async readState(): Promise<DatabaseState> {
    await this.init();
    return this.cachedState!;
  }

  async writeState(nextState: DatabaseState): Promise<void> {
    await this.init();
    this.cachedState = nextState;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flushToDiskNow(nextState);
  }

  async listVideos(): Promise<VideoAsset[]> {
    const state = await this.readState();
    return state.videos;
  }

  async getVideo(id: string): Promise<VideoAsset | undefined> {
    const state = await this.readState();
    return state.videos.find((v) => v.id === id);
  }

  async upsertVideo(video: VideoAsset): Promise<VideoAsset> {
    const state = await this.readState();
    const idx = state.videos.findIndex((v) => v.id === video.id);
    if (idx >= 0) {
      state.videos[idx] = video;
    } else {
      state.videos.unshift(video);
    }
    this.scheduleDiskFlush();
    return video;
  }

  async upsertVideoWithActivity(
    video: VideoAsset,
    entry: ActivityLogEntry,
  ): Promise<VideoAsset> {
    const state = await this.readState();
    const idx = state.videos.findIndex((v) => v.id === video.id);
    if (idx >= 0) {
      state.videos[idx] = video;
    } else {
      state.videos.unshift(video);
    }
    state.activity = [entry, ...state.activity].slice(0, 60);
    this.scheduleDiskFlush();
    return video;
  }

  async saveCategories(categories: CategoryNode[]): Promise<CategoryNode[]> {
    const state = await this.readState();
    state.categories = categories;
    await this.flushToDiskNow(state);
    return categories;
  }

  async saveSuggestions(
    suggestions: AICategorySuggestion[],
  ): Promise<AICategorySuggestion[]> {
    const state = await this.readState();
    state.suggestions = suggestions;
    await this.flushToDiskNow(state);
    return suggestions;
  }

  async appendActivity(entry: ActivityLogEntry): Promise<void> {
    const state = await this.readState();
    state.activity = [entry, ...state.activity].slice(0, 60);
    this.scheduleDiskFlush();
  }

  async saveSettings(settings: EngineSettings): Promise<EngineSettings> {
    const state = await this.readState();
    state.settings = settings;
    await this.flushToDiskNow(state);
    return settings;
  }

  async resetSampleCatalog(): Promise<DatabaseState> {
    const state = await this.readState();
    const uploadedVideos = state.videos.filter((v) => v.origin === 'uploaded');
    const nextState: DatabaseState = {
      videos: [...uploadedVideos, ...createInitialSampleVideos()],
      categories: createInitialCategories(),
      suggestions: createInitialSuggestions(),
      activity: createInitialActivity(),
      settings: state.settings,
      scripts: state.scripts ?? createInitialScripts(),
    };
    await this.writeState(nextState);
    return nextState;
  }
}
