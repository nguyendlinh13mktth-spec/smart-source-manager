import type {
  AICategorySuggestion,
  ActivityLogEntry,
  BatchLinkImportItemResult,
  BootstrapResponse,
  CategoryNode,
  EngineSettings,
  ReviewStatus,
  SampledAudioPayload,
  SampledFramePayload,
  SceneSegment,
  SheetTabInspectionResult,
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import type { BrowserVideoProbe } from './videoFrameExtractor';
import {
  getOrCreateLocalWorkspaceId,
  type LocalWorkspaceSnapshot,
} from './localWorkspaceStore';

function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('x-workspace-id', getOrCreateLocalWorkspaceId());
  return fetch(input, {
    ...init,
    headers,
  });
}

/** Lỗi API kèm mã HTTP & mã lỗi để client quyết định retry / fallback. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const body = data as { error?: string; code?: string };
    throw new ApiError(body.error || `Request failed (${res.status})`, res.status, body.code);
  }
  return data as T;
}

export interface ServerExtractRequest {
  intervalSec: number;
  maxFrames: number;
  maxWidth: number;
  quality: number;
  includeAudio?: boolean;
  audioMaxSec?: number;
}

export interface LocalAccessCheckResult {
  accessible: boolean;
  writable?: boolean;
  isWindowsHost: boolean;
  serverPlatform: string;
  resolvedPath?: string;
  message?: string;
  error?: string;
}

export const apiClient = {
  async getBootstrap(): Promise<BootstrapResponse> {
    const res = await apiFetch('/api/bootstrap');
    return handleJson<BootstrapResponse>(res);
  },

  async restoreWorkspace(
    snapshot: Omit<LocalWorkspaceSnapshot, 'workspaceId' | 'savedAt'>,
  ): Promise<BootstrapResponse> {
    const res = await apiFetch('/api/workspace/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
    return handleJson<BootstrapResponse>(res);
  },

  async getActivity(): Promise<ActivityLogEntry[]> {
    const res = await apiFetch('/api/activity');
    const data = await handleJson<{ activity: ActivityLogEntry[] }>(res);
    return data.activity;
  },

  async uploadVideo(
    file: File,
    probe: BrowserVideoProbe,
    relativePath?: string,
  ): Promise<VideoAsset> {
    const formData = new FormData();
    formData.append('video', file);
    if (relativePath) formData.append('relativePath', relativePath);
    formData.append('width', String(probe.width));
    formData.append('height', String(probe.height));
    formData.append('durationSec', String(probe.durationSec));
    if (probe.fps !== null) formData.append('fps', String(probe.fps));
    formData.append('fpsSource', probe.fpsSource);
    if (probe.thumbnailDataUrl) {
      formData.append('thumbnailDataUrl', probe.thumbnailDataUrl);
    }

    const res = await apiFetch('/api/videos/upload', {
      method: 'POST',
      body: formData,
    });
    const data = await handleJson<{ video: VideoAsset }>(res);
    return data.video;
  },

  async linkFolderVideos(params: {
    folderLabel?: string;
    items: Array<{
      filename: string;
      relativePath?: string;
      width: number;
      height: number;
      durationSec: number;
      fps: number | null;
      fpsSource: VideoAsset['metadata']['fpsSource'];
      sizeBytes: number;
      mimeType: string;
      thumbnailDataUrl?: string;
    }>;
  }): Promise<{ videos: VideoAsset[]; newlyAddedCount: number; relinkedCount: number }> {
    const res = await apiFetch('/api/videos/link-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return handleJson<{
      videos: VideoAsset[];
      newlyAddedCount: number;
      relinkedCount: number;
    }>(res);
  },

  async scanLocalDirectory(directoryPath: string): Promise<{
    videos: VideoAsset[];
    totalFound: number;
  }> {
    const res = await apiFetch('/api/local/scan-directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directoryPath }),
    });
    return handleJson<{ videos: VideoAsset[]; totalFound: number }>(res);
  },

  async checkLocalAccess(directoryPath: string): Promise<LocalAccessCheckResult> {
    const res = await apiFetch('/api/local/check-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directoryPath }),
    });
    return handleJson<LocalAccessCheckResult>(res);
  },

  async analyzeVideo(
    videoId: string,
    frames: SampledFramePayload[],
    customInstructions?: string,
    audioClip?: SampledAudioPayload,
    serverExtract?: ServerExtractRequest,
  ): Promise<VideoAsset> {
    const res = await apiFetch(`/api/videos/${encodeURIComponent(videoId)}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frames, customInstructions, audioClip, serverExtract }),
    });
    const data = await handleJson<{ video: VideoAsset }>(res);
    return data.video;
  },

  async reanalyzeSegment(
    videoId: string,
    segmentId: string,
    frames: SampledFramePayload[],
    customInstructions?: string,
    serverExtract?: ServerExtractRequest,
  ): Promise<{ video: VideoAsset; segment: SceneSegment }> {
    const res = await apiFetch(
      `/api/videos/${encodeURIComponent(videoId)}/segments/${encodeURIComponent(segmentId)}/analyze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames, customInstructions, serverExtract }),
      },
    );
    return handleJson<{ video: VideoAsset; segment: SceneSegment }>(res);
  },

  async updateVideo(videoId: string, patch: Partial<VideoAsset>): Promise<VideoAsset> {
    const res = await apiFetch(`/api/videos/${encodeURIComponent(videoId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await handleJson<{ video: VideoAsset }>(res);
    return data.video;
  },

  async batchReview(
    videoIds: string[],
    reviewStatus: ReviewStatus,
  ): Promise<{ videos: VideoAsset[]; updatedCount: number }> {
    const res = await apiFetch('/api/videos/batch-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoIds, reviewStatus }),
    });
    return handleJson<{ videos: VideoAsset[]; updatedCount: number }>(res);
  },

  async saveCategories(categories: CategoryNode[]): Promise<CategoryNode[]> {
    const res = await apiFetch('/api/categories', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categories }),
    });
    const data = await handleJson<{ categories: CategoryNode[] }>(res);
    return data.categories;
  },

  async mergeCategories(
    sourceCategoryId: string,
    targetCategoryId: string,
  ): Promise<{ categories: CategoryNode[]; videos: VideoAsset[] }> {
    const res = await apiFetch('/api/categories/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceCategoryId, targetCategoryId }),
    });
    return handleJson<{ categories: CategoryNode[]; videos: VideoAsset[] }>(res);
  },

  async manageTag(
    action: 'rename' | 'delete',
    tag: string,
    nextTag?: string,
  ): Promise<VideoAsset[]> {
    const res = await apiFetch('/api/tags/manage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, tag, nextTag }),
    });
    const data = await handleJson<{ videos: VideoAsset[] }>(res);
    return data.videos;
  },

  async discoverCategories(): Promise<{
    suggestions: AICategorySuggestion[];
    addedCount: number;
  }> {
    const res = await apiFetch('/api/suggestions/discover', { method: 'POST' });
    return handleJson<{ suggestions: AICategorySuggestion[]; addedCount: number }>(res);
  },

  async respondToSuggestion(
    id: string,
    status: 'accepted' | 'dismissed',
  ): Promise<{ suggestions: AICategorySuggestion[]; categories: CategoryNode[] }> {
    const res = await apiFetch(`/api/suggestions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    return handleJson<{ suggestions: AICategorySuggestion[]; categories: CategoryNode[] }>(res);
  },

  async saveSettings(settings: EngineSettings): Promise<EngineSettings> {
    const res = await apiFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const data = await handleJson<{ settings: EngineSettings }>(res);
    return data.settings;
  },

  async resetDemoCatalog(): Promise<BootstrapResponse> {
    const res = await apiFetch('/api/demo/reset', { method: 'POST' });
    return handleJson<BootstrapResponse>(res);
  },

  async importScriptLink(
    url: string,
    includeScale = false,
  ): Promise<{
    scripts: VideoScriptProject[];
    importedIds: string[];
    importedCount: number;
  }> {
    const res = await apiFetch('/api/scripts/import-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, includeScale }),
    });
    return handleJson<{
      scripts: VideoScriptProject[];
      importedIds: string[];
      importedCount: number;
    }>(res);
  },

  async inspectSheetTabs(url: string): Promise<SheetTabInspectionResult> {
    const res = await apiFetch('/api/scripts/inspect-sheet-tabs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    return handleJson<SheetTabInspectionResult>(res);
  },

  async importScriptLinks(
    urls: string[],
    includeScale = false,
    tabSelections?: Record<string, string[]>,
  ): Promise<{
    scripts: VideoScriptProject[];
    importedIds: string[];
    importedCount: number;
    results: BatchLinkImportItemResult[];
  }> {
    const res = await apiFetch('/api/scripts/import-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls, includeScale, tabSelections }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        (data as { error?: string }).error || `Request failed (${res.status})`,
      ) as Error & { results?: BatchLinkImportItemResult[] };
      err.results = (data as { results?: BatchLinkImportItemResult[] }).results;
      throw err;
    }
    return data as {
      scripts: VideoScriptProject[];
      importedIds: string[];
      importedCount: number;
      results: BatchLinkImportItemResult[];
    };
  },

  async importScriptText(params: {
    rawText: string;
    title?: string;
    sourceType?: 'pasted-table' | 'csv-upload';
    includeScale?: boolean;
  }): Promise<{
    scripts: VideoScriptProject[];
    importedIds: string[];
    importedCount: number;
  }> {
    const res = await apiFetch('/api/scripts/import-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return handleJson<{
      scripts: VideoScriptProject[];
      importedIds: string[];
      importedCount: number;
    }>(res);
  },

  async autoMatchScript(
    scriptId: string,
    options?: {
      includeScale?: boolean;
      matchingMode?: 'dialogue_flexible' | 'visual_only';
      dialogueMatchThreshold?: number;
    },
  ): Promise<VideoScriptProject> {
    const res = await apiFetch(`/api/scripts/${encodeURIComponent(scriptId)}/auto-match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options ?? {}),
    });
    const data = await handleJson<{ script: VideoScriptProject }>(res);
    return data.script;
  },

  async autoMatchAllScripts(
    scriptIds?: string[],
    options?: {
      includeScale?: boolean;
      matchingMode?: 'dialogue_flexible' | 'visual_only';
      dialogueMatchThreshold?: number;
    },
  ): Promise<{
    scripts: VideoScriptProject[];
    matchedScriptCount: number;
  }> {
    const res = await apiFetch('/api/scripts/auto-match-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptIds, ...(options ?? {}) }),
    });
    return handleJson<{ scripts: VideoScriptProject[]; matchedScriptCount: number }>(res);
  },

  async updateScript(
    scriptId: string,
    patch: Partial<VideoScriptProject>,
  ): Promise<VideoScriptProject> {
    const res = await apiFetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await handleJson<{ script: VideoScriptProject }>(res);
    return data.script;
  },

  async deleteScript(scriptId: string): Promise<VideoScriptProject[]> {
    const res = await apiFetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
      method: 'DELETE',
    });
    const data = await handleJson<{ scripts: VideoScriptProject[] }>(res);
    return data.scripts;
  },

  async clearAllScripts(): Promise<VideoScriptProject[]> {
    const res = await apiFetch('/api/scripts', {
      method: 'DELETE',
    });
    const data = await handleJson<{ scripts: VideoScriptProject[] }>(res);
    return data.scripts;
  },

  async organizeUnusedSources(
    scriptId: string,
    includeScale = false,
  ): Promise<UnusedOrganizationPlan> {
    const res = await apiFetch(`/api/scripts/${encodeURIComponent(scriptId)}/organize-unused`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ includeScale }),
    });
    const data = await handleJson<{ plan: UnusedOrganizationPlan }>(res);
    return data.plan;
  },

  async organizeBatchFolders(params: {
    scriptIds?: string[];
    includeMatchedScripts?: boolean;
    includeScale?: boolean;
  }): Promise<UnusedOrganizationPlan> {
    const res = await apiFetch('/api/scripts/organize-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await handleJson<{ plan: UnusedOrganizationPlan }>(res);
    return data.plan;
  },

  async applyFolderPlan(
    buckets: UnusedFolderBucket[],
    includeScale = false,
  ): Promise<{
    categories: CategoryNode[];
    videos: VideoAsset[];
    updatedCount: number;
  }> {
    const res = await apiFetch('/api/videos/apply-folder-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buckets, includeScale }),
    });
    return handleJson<{
      categories: CategoryNode[];
      videos: VideoAsset[];
      updatedCount: number;
    }>(res);
  },

  async getCustomFonts(): Promise<import('../utils/customFonts').CustomFontsConfig> {
    const res = await apiFetch('/api/fonts');
    return handleJson<import('../utils/customFonts').CustomFontsConfig>(res);
  },

  async uploadCustomFont(
    slot: 'display' | 'body',
    file: File,
  ): Promise<import('../utils/customFonts').CustomFontsConfig> {
    const formData = new FormData();
    formData.append('font', file);
    const res = await apiFetch(`/api/fonts/${slot}`, {
      method: 'POST',
      body: formData,
    });
    const data = await handleJson<{
      fonts: import('../utils/customFonts').CustomFontsConfig;
    }>(res);
    return data.fonts;
  },

  async deleteCustomFont(
    slot: 'display' | 'body',
  ): Promise<import('../utils/customFonts').CustomFontsConfig> {
    const res = await apiFetch(`/api/fonts/${slot}`, {
      method: 'DELETE',
    });
    const data = await handleJson<{
      fonts: import('../utils/customFonts').CustomFontsConfig;
    }>(res);
    return data.fonts;
  },
};
