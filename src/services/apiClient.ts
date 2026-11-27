import type {
  AICategorySuggestion,
  ActivityLogEntry,
  BootstrapResponse,
  CategoryNode,
  EngineSettings,
  ReviewStatus,
  SampledFramePayload,
  SceneSegment,
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import type { BrowserVideoProbe } from './videoFrameExtractor';

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const apiClient = {
  async getBootstrap(includeScale = false): Promise<BootstrapResponse> {
    const res = await fetch(`/api/bootstrap?includeScale=${includeScale ? 'true' : 'false'}`);
    return handleJson<BootstrapResponse>(res);
  },

  async getActivity(): Promise<ActivityLogEntry[]> {
    const res = await fetch('/api/activity');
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

    const res = await fetch('/api/videos/upload', {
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
    const res = await fetch('/api/videos/link-folder', {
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
    const res = await fetch('/api/local/scan-directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directoryPath }),
    });
    return handleJson<{ videos: VideoAsset[]; totalFound: number }>(res);
  },

  async analyzeVideo(
    videoId: string,
    frames: SampledFramePayload[],
    customInstructions?: string,
  ): Promise<VideoAsset> {
    const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frames, customInstructions }),
    });
    const data = await handleJson<{ video: VideoAsset }>(res);
    return data.video;
  },

  async reanalyzeSegment(
    videoId: string,
    segmentId: string,
    frames: SampledFramePayload[],
    customInstructions?: string,
  ): Promise<{ video: VideoAsset; segment: SceneSegment }> {
    const res = await fetch(
      `/api/videos/${encodeURIComponent(videoId)}/segments/${encodeURIComponent(segmentId)}/analyze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames, customInstructions }),
      },
    );
    return handleJson<{ video: VideoAsset; segment: SceneSegment }>(res);
  },

  async updateVideo(videoId: string, patch: Partial<VideoAsset>): Promise<VideoAsset> {
    const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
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
    const res = await fetch('/api/videos/batch-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoIds, reviewStatus }),
    });
    return handleJson<{ videos: VideoAsset[]; updatedCount: number }>(res);
  },

  async saveCategories(categories: CategoryNode[]): Promise<CategoryNode[]> {
    const res = await fetch('/api/categories', {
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
    const res = await fetch('/api/categories/merge', {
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
    const res = await fetch('/api/tags/manage', {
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
    const res = await fetch('/api/suggestions/discover', { method: 'POST' });
    return handleJson<{ suggestions: AICategorySuggestion[]; addedCount: number }>(res);
  },

  async respondToSuggestion(
    id: string,
    status: 'accepted' | 'dismissed',
  ): Promise<{ suggestions: AICategorySuggestion[]; categories: CategoryNode[] }> {
    const res = await fetch(`/api/suggestions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    return handleJson<{ suggestions: AICategorySuggestion[]; categories: CategoryNode[] }>(res);
  },

  async saveSettings(settings: EngineSettings): Promise<EngineSettings> {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const data = await handleJson<{ settings: EngineSettings }>(res);
    return data.settings;
  },

  async resetDemoCatalog(): Promise<BootstrapResponse> {
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    return handleJson<BootstrapResponse>(res);
  },

  async importScriptLink(url: string): Promise<{
    scripts: VideoScriptProject[];
    importedIds: string[];
    importedCount: number;
  }> {
    const res = await fetch('/api/scripts/import-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    return handleJson<{
      scripts: VideoScriptProject[];
      importedIds: string[];
      importedCount: number;
    }>(res);
  },

  async importScriptText(params: {
    rawText: string;
    title?: string;
    sourceType?: 'pasted-table' | 'csv-upload';
  }): Promise<{
    scripts: VideoScriptProject[];
    importedIds: string[];
    importedCount: number;
  }> {
    const res = await fetch('/api/scripts/import-text', {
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

  async autoMatchScript(scriptId: string): Promise<VideoScriptProject> {
    const res = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}/auto-match`, {
      method: 'POST',
    });
    const data = await handleJson<{ script: VideoScriptProject }>(res);
    return data.script;
  },

  async updateScript(
    scriptId: string,
    patch: Partial<VideoScriptProject>,
  ): Promise<VideoScriptProject> {
    const res = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await handleJson<{ script: VideoScriptProject }>(res);
    return data.script;
  },

  async deleteScript(scriptId: string): Promise<VideoScriptProject[]> {
    const res = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
      method: 'DELETE',
    });
    const data = await handleJson<{ scripts: VideoScriptProject[] }>(res);
    return data.scripts;
  },

  async organizeUnusedSources(scriptId: string): Promise<UnusedOrganizationPlan> {
    const res = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}/organize-unused`, {
      method: 'POST',
    });
    const data = await handleJson<{ plan: UnusedOrganizationPlan }>(res);
    return data.plan;
  },

  async applyFolderPlan(buckets: UnusedFolderBucket[]): Promise<{
    categories: CategoryNode[];
    videos: VideoAsset[];
    updatedCount: number;
  }> {
    const res = await fetch('/api/videos/apply-folder-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buckets }),
    });
    return handleJson<{
      categories: CategoryNode[];
      videos: VideoAsset[];
      updatedCount: number;
    }>(res);
  },
};
