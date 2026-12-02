import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  FileSpreadsheet,
  FolderKey,
  FolderOpen,
  FolderTree,
  LayoutDashboard,
  Menu,
  Settings,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { BatchFolderStage } from './components/BatchFolderStage';
import { CategoriesView } from './components/CategoriesView';
import { ClassificationFolderStage } from './components/ClassificationFolderStage';
import { DashboardView } from './components/DashboardView';
import { LanternBackdrop, LanternIcon } from './components/LanternBackdrop';
import { LocalPermissionModal } from './components/LocalPermissionModal';
import { ReviewQueueView } from './components/ReviewQueueView';
import { ScriptPlannerView } from './components/ScriptPlannerView';
import { SettingsView } from './components/SettingsView';
import { SourceLibraryView, type ScriptScopeMode } from './components/SourceLibraryView';
import { VideoDetailView } from './components/VideoDetailView';
import { ApiError, apiClient, type ServerExtractRequest } from './services/apiClient';
import {
  clearLocalWorkspaceSnapshot,
  getOrCreateLocalWorkspaceId,
  loadLocalWorkspaceSnapshot,
  saveLocalWorkspaceSnapshot,
} from './services/localWorkspaceStore';
import {
  reauthorizeSavedDirectory,
  requestDirectoryAccessPrompt,
} from './services/localAccessService';
import {
  extractAudioSampleFromVideo,
  extractFramesFromVideoUrl,
  probeBrowserVideoFile,
} from './services/videoFrameExtractor';
import type {
  AICategorySuggestion,
  ActivityLogEntry,
  BatchJobItem,
  CategoryNode,
  EngineSettings,
  ReviewStatus,
  SampledAudioPayload,
  SampledFramePayload,
  SystemCapabilities,
  VideoAsset,
  VideoScriptProject,
} from './types/media';
import { computeLibraryStats } from './utils/libraryMetrics';
import { applyCustomFonts, type CustomFontsConfig } from './utils/customFonts';

type NavSection =
  | 'dashboard'
  | 'library'
  | 'analysis'
  | 'scripts'
  | 'categories'
  | 'review'
  | 'settings';

const NAV_GROUPS: Array<{
  groupLabel: string;
  items: Array<{
    id: Exclude<NavSection, 'analysis'>;
    label: string;
    Icon: typeof LayoutDashboard;
  }>;
}> = [
  {
    groupLabel: 'Tổng quan',
    items: [
      { id: 'dashboard', label: 'Tổng quan', Icon: LayoutDashboard },
    ],
  },
  {
    groupLabel: 'Quy trình',
    items: [
      { id: 'scripts', label: '01 · Kịch bản', Icon: FileSpreadsheet },
      { id: 'library', label: '02 · Nguồn & Chia', Icon: FolderOpen },
      { id: 'review', label: '03 · Chốt & Xuất', Icon: CheckSquare },
    ],
  },
  {
    groupLabel: 'Kho & Cấu hình',
    items: [
      { id: 'categories', label: 'Thư mục & Nhãn', Icon: FolderTree },
      { id: 'settings', label: 'Cài đặt', Icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [returnNav, setReturnNav] = useState<Exclude<NavSection, 'analysis'>>('library');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [videos, setVideos] = useState<VideoAsset[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [suggestions, setSuggestions] = useState<AICategorySuggestion[]>([]);
  const [activity, setActivity] = useState<ActivityLogEntry[]>([]);
  const [scripts, setScripts] = useState<VideoScriptProject[]>([]);
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [settings, setSettings] = useState<EngineSettings | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [customFonts, setCustomFonts] = useState<CustomFontsConfig>({ display: null, body: null });

  const [loading, setLoading] = useState(true);
  const [localWorkspaceId] = useState<string>(() => getOrCreateLocalWorkspaceId());
  const hasHydratedRef = useRef(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [permissionModalOpen, setPermissionModalOpen] = useState(false);
  const globalFolderFallbackInputRef = useRef<HTMLInputElement>(null);

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | undefined>(undefined);
  const [libraryCategoryPreset, setLibraryCategoryPreset] = useState<string>('all');
  const [libraryScriptScope, setLibraryScriptScope] = useState<ScriptScopeMode>('all');
  const [libraryScopeTarget, setLibraryScopeTarget] = useState<'single' | 'all' | undefined>(
    undefined,
  );
  const [reviewInitialSection, setReviewInitialSection] = useState<
    'finalize_export' | 'manual_review' | 'review_clips' | undefined
  >(undefined);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState<string | null>(null);
  const [analyzingVideoIds, setAnalyzingVideoIds] = useState<string[]>([]);
  const [isReanalyzingSegment, setIsReanalyzingSegment] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [folderStageVideoId, setFolderStageVideoId] = useState<string | null>(null);
  const [batchJobs, setBatchJobs] = useState<BatchJobItem[] | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const batchCancelRef = useRef(false);
  const lastVisualBatchIdsRef = useRef<string[]>([]);
  const localFilesCacheRef = useRef<Map<string, File>>(new Map());
  const localPreviewUrlsRef = useRef<Map<string, string>>(new Map());
  const refreshActivityOnly = useCallback(async () => {
    try {
      const nextActivity = await apiClient.getActivity();
      setActivity(nextActivity);
    } catch {
      // Không nghiêm trọng nếu bỏ qua
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      setGlobalError(null);
      let data = await apiClient.getBootstrap();
      const serverIsEmpty =
        data.videos.length === 0 &&
        (data.scripts?.length ?? 0) === 0 &&
        data.activity.length === 0;

      if (serverIsEmpty) {
        const localSnapshot = await loadLocalWorkspaceSnapshot(localWorkspaceId);
        const hasLocalHistory =
          localSnapshot &&
          (localSnapshot.videos.length > 0 ||
            localSnapshot.scripts.length > 0 ||
            localSnapshot.activity.length > 0 ||
            localSnapshot.categories.length !== data.categories.length);
        if (hasLocalHistory && localSnapshot) {
          data = await apiClient.restoreWorkspace({
            videos: localSnapshot.videos,
            categories: localSnapshot.categories,
            suggestions: localSnapshot.suggestions,
            activity: localSnapshot.activity,
            settings: localSnapshot.settings,
            scripts: localSnapshot.scripts,
          });
        }
      }

      setVideos(data.videos);
      setCategories(data.categories);
      setSuggestions(data.suggestions);
      setActivity(data.activity);
      setScripts(data.scripts ?? []);
      setSelectedScriptId((prev) => prev ?? data.scripts?.[0]?.id ?? null);
      setSettings({
        ...data.settings,
        batchConcurrency: Math.max(
          data.settings?.batchConcurrency && data.settings.batchConcurrency > 16 ? data.settings.batchConcurrency : 0,
          12,
        ),
      });
      setCapabilities(data.capabilities);
      setSelectedVideoId((prev) => prev ?? data.videos[0]?.id ?? null);
      hasHydratedRef.current = true;
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Không thể tải dữ liệu Smart Source Manager.',
      );
    } finally {
      setLoading(false);
    }
  }, [localWorkspaceId]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (loading || !hasHydratedRef.current || !settings) return;
    const timer = window.setTimeout(() => {
      void saveLocalWorkspaceSnapshot({
        workspaceId: localWorkspaceId,
        videos,
        categories,
        suggestions,
        activity,
        settings,
        scripts,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [loading, localWorkspaceId, videos, categories, suggestions, activity, settings, scripts]);

  useEffect(() => {
    if (!loading && activeNav === 'library' && videos.length === 0) {
      try {
        if (!sessionStorage.getItem('ssm_step2_perm_prompted')) {
          sessionStorage.setItem('ssm_step2_perm_prompted', '1');
          setPermissionModalOpen(true);
        }
      } catch {
        setPermissionModalOpen(true);
      }
    }
  }, [loading, activeNav, videos.length]);

  useEffect(() => {
    void apiClient
      .getCustomFonts()
      .then((fonts) => {
        setCustomFonts(fonts);
        applyCustomFonts(fonts);
      })
      .catch(() => {
        // Bỏ qua nếu server chưa có font tùy chỉnh
      });
  }, []);

  const stats = useMemo(
    () => computeLibraryStats(videos, categories),
    [videos, categories],
  );

  const inspectedVideo = useMemo(() => {
    if (videos.length === 0) return null;
    return videos.find((v) => v.id === selectedVideoId) ?? videos[0];
  }, [videos, selectedVideoId]);

  const activeScript = useMemo(() => {
    if (scripts.length === 0) return null;
    return scripts.find((s) => s.id === selectedScriptId) ?? scripts[0];
  }, [scripts, selectedScriptId]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsUploading(true);
    setGlobalError(null);
    const warnings: string[] = [];
    let completed = 0;
    let cursor = 0;
    const uploadedBatch: VideoAsset[] = [];

    try {
      const uploadWorker = async () => {
        while (true) {
          const idx = cursor;
          cursor += 1;
          if (idx >= files.length) break;
          const file = files[idx];
          const probe = await probeBrowserVideoFile(file);
          if (probe.probeWarning) {
            warnings.push(`${file.name}: ${probe.probeWarning}`);
          }
          const created = await apiClient.uploadVideo(file, probe);
          localFilesCacheRef.current.set(created.id, file);
          uploadedBatch.push(created);
          completed += 1;
          setUploadStatusText(
            `Đang xử lý & tải lên song song (${completed}/${files.length}): ${file.name}`,
          );
        }
      };

      const uploadConcurrency = Math.min(4, files.length);
      await Promise.all(Array.from({ length: uploadConcurrency }, () => uploadWorker()));

      if (uploadedBatch.length > 0) {
        setVideos((prev) => [...uploadedBatch.reverse(), ...prev]);
        setSelectedVideoId(uploadedBatch[0].id);
      }
      void refreshActivityOnly();
      setUploadStatusText(
        `Đã tải lên ${files.length} tệp ở trạng thái Chờ phân tích.${
          warnings.length > 0 ? ` Lưu ý: ${warnings.join(' | ')}` : ''
        }`,
      );
      setActiveNav('library');
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Tải lên video thất bại.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleImportFolder = async (
    fileList: FileList | File[],
    mode: 'link' | 'upload',
  ) => {
    const VIDEO_EXT = /\.(mp4|mov|avi|mkv|webm)$/i;
    const files = Array.from(fileList).filter(
      (f) => VIDEO_EXT.test(f.name) || f.type.startsWith('video/'),
    );
    if (files.length === 0) {
      setGlobalError('Không tìm thấy tệp video hợp lệ (MP4, MOV, AVI, MKV, WEBM) trong thư mục đã chọn.');
      return;
    }

    if (mode === 'upload') {
      setIsUploading(true);
      setGlobalError(null);
      const warnings: string[] = [];
      let completed = 0;
      let cursor = 0;
      const uploadedBatch: VideoAsset[] = [];

      try {
        const worker = async () => {
          while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= files.length) break;
            const file = files[idx];
            const relPath =
              (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
            const probe = await probeBrowserVideoFile(file);
            if (probe.probeWarning) warnings.push(`${file.name}: ${probe.probeWarning}`);
            const created = await apiClient.uploadVideo(file, probe, relPath);
            localFilesCacheRef.current.set(created.id, file);
            uploadedBatch.push(created);
            completed += 1;
            setUploadStatusText(
              `Đang tải lên từ thư mục (${completed}/${files.length}): ${relPath}`,
            );
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, files.length) }, () => worker()));
        if (uploadedBatch.length > 0) {
          setVideos((prev) => [...uploadedBatch.reverse(), ...prev]);
          setSelectedVideoId(uploadedBatch[0].id);
        }
        void refreshActivityOnly();
        setUploadStatusText(`Đã tải lên ${files.length} video từ thư mục.${warnings.length ? ` Lưu ý: ${warnings.join(' | ')}` : ''}`);
        setActiveNav('library');
      } catch (error) {
        setGlobalError(error instanceof Error ? error.message : 'Tải lên thư mục thất bại.');
      } finally {
        setIsUploading(false);
      }
      return;
    }

    // Chế độ Liên kết nhanh từ máy (không upload file gốc lên mạng)
    setIsUploading(true);
    setGlobalError(null);
    let probedCount = 0;
    let cursor = 0;

    type ProbedFolderEntry = {
      file: File;
      relPath: string;
      payload: {
        filename: string;
        relativePath: string;
        width: number;
        height: number;
        durationSec: number;
        fps: number | null;
        fpsSource: VideoAsset['metadata']['fpsSource'];
        sizeBytes: number;
        mimeType: string;
        thumbnailDataUrl?: string;
      };
    };

    const probedEntries: ProbedFolderEntry[] = new Array(files.length);

    try {
      const probeWorker = async () => {
        while (true) {
          const idx = cursor;
          cursor += 1;
          if (idx >= files.length) break;
          const file = files[idx];
          const relPath =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
          const probe = await probeBrowserVideoFile(file);
          probedEntries[idx] = {
            file,
            relPath,
            payload: {
              filename: file.name,
              relativePath: relPath,
              width: probe.width,
              height: probe.height,
              durationSec: probe.durationSec,
              fps: probe.fps,
              fpsSource: probe.fpsSource,
              sizeBytes: file.size,
              mimeType: file.type || 'video/mp4',
              thumbnailDataUrl: probe.thumbnailDataUrl,
            },
          };
          probedCount += 1;
          if (probedCount % 3 === 0 || probedCount === files.length) {
            setUploadStatusText(
              `Đang quét nhanh thư mục cục bộ (${probedCount}/${files.length}): ${file.name}`,
            );
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(6, files.length) }, () => probeWorker()));

      const validProbed = probedEntries.filter(Boolean);
      const firstRel = validProbed[0]?.relPath ?? '';
      const folderLabel = firstRel.includes('/') ? firstRel.split('/')[0] : 'Thư mục cục bộ';

      const allRegistered: VideoAsset[] = [];
      let totalAdded = 0;
      let totalRelinked = 0;

      // Gửi theo từng cụm 150 mục để đăng ký tức thì kể cả thư mục 1.000+ video
      for (let i = 0; i < validProbed.length; i += 150) {
        const chunk = validProbed.slice(i, i + 150);
        const res = await apiClient.linkFolderVideos({
          folderLabel,
          items: chunk.map((c) => c.payload),
        });
        totalAdded += res.newlyAddedCount;
        totalRelinked += res.relinkedCount;

        res.videos.forEach((vid, j) => {
          const sourceFile = chunk[j]?.file;
          if (sourceFile) {
            localFilesCacheRef.current.set(vid.id, sourceFile);
            let blobUrl = localPreviewUrlsRef.current.get(vid.id);
            if (!blobUrl) {
              blobUrl = URL.createObjectURL(sourceFile);
              localPreviewUrlsRef.current.set(vid.id, blobUrl);
            }
            allRegistered.push({ ...vid, videoUrl: blobUrl });
          } else {
            allRegistered.push(vid);
          }
        });
      }

      setVideos((prev) => {
        const registeredMap = new Map(allRegistered.map((v) => [v.id, v]));
        const kept = prev.filter((v) => !registeredMap.has(v.id));
        return [...allRegistered.reverse(), ...kept];
      });
      if (allRegistered[0]) {
        setSelectedVideoId(allRegistered[0].id);
      }
      void refreshActivityOnly();
      setUploadStatusText(
        `Đã quét & liên kết ${validProbed.length} video từ thư mục "${folderLabel}" (${totalAdded} mới, ${totalRelinked} cập nhật lại) — không cần tải file gốc lên mạng.`,
      );
      setActiveNav('library');
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Không thể quét thư mục đã chọn.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleScanLocalDirectory = async (directoryPath: string) => {
    setIsUploading(true);
    setGlobalError(null);
    setUploadStatusText(`Đang quét đường dẫn cục bộ: ${directoryPath}...`);
    try {
      const res = await apiClient.scanLocalDirectory(directoryPath);
      setVideos((prev) => {
        const map = new Map(res.videos.map((v) => [v.id, v]));
        const rest = prev.filter((v) => !map.has(v.id));
        return [...res.videos.reverse(), ...rest];
      });
      if (res.videos[0]) {
        setSelectedVideoId(res.videos[0].id);
      }
      void refreshActivityOnly();
      setUploadStatusText(
        `Đã quét thành công ${res.totalFound} video từ "${directoryPath}" (giữ nguyên file gốc trên ổ đĩa).`,
      );
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Không thể quét đường dẫn thư mục.',
      );
      setUploadStatusText(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRequestBrowserFolderAccess = async () => {
    setGlobalError(null);
    const result = await requestDirectoryAccessPrompt();
    if (result.status === 'granted') {
      if (result.files.length > 0) {
        await handleImportFolder(result.files, 'link');
        setPermissionModalOpen(false);
      } else {
        setGlobalError(
          `Thư mục "${result.folderName ?? ''}" đã được cấp quyền nhưng chưa có tệp video hợp lệ (.mp4, .mov, .avi, .mkv, .webm).`,
        );
      }
      return;
    }
    if (result.status === 'fallback_needed') {
      globalFolderFallbackInputRef.current?.click();
      return;
    }
    if (result.status === 'cancelled' && result.reason) {
      setGlobalError(result.reason);
    }
  };

  const handleReauthorizeFolder = async (handleId: string) => {
    setGlobalError(null);
    const result = await reauthorizeSavedDirectory(handleId);
    if (result.status === 'granted') {
      if (result.files.length > 0) {
        await handleImportFolder(result.files, 'link');
        setPermissionModalOpen(false);
      } else {
        setGlobalError(
          `Thư mục "${result.folderName ?? ''}" đã được cấp lại quyền nhưng không thấy tệp video hợp lệ.`,
        );
      }
      return;
    }
    if (result.status === 'fallback_needed') {
      globalFolderFallbackInputRef.current?.click();
      return;
    }
    if (result.status === 'cancelled' && result.reason) {
      setGlobalError(result.reason);
    }
  };

  /** Video có tệp nằm trên ổ đĩa máy chủ -> để ffmpeg phía server tách frame/audio (nhanh, không lag tab). */
  const canUseServerExtraction = (target: VideoAsset): boolean =>
    Boolean(capabilities?.ffmpegAvailable) &&
    (target.accessMode === 'local-disk-path' ||
      ((target.accessMode ?? 'uploaded') === 'uploaded' &&
        Boolean(target.videoUrl?.includes('/stream?file='))));

  const analyzeOneWithRetry = async (
    target: VideoAsset,
    customInstructions?: string,
    onStage?: (stage: 'extracting' | 'ai_analyzing') => void,
    isBatch = false,
  ): Promise<VideoAsset> => {
    if (!settings) throw new Error('Chưa tải cấu hình hệ thống.');
    const cachedFile = localFilesCacheRef.current.get(target.id);
    const effectiveUrl = target.videoUrl || localPreviewUrlsRef.current.get(target.id);

    const useFastBatch = isBatch && (settings.fastBatchMode ?? true);
    const includeAudio = settings.matchingMode !== 'visual_only';
    const frameOptions = {
      intervalSec: useFastBatch
        ? Math.max(settings.defaultSampleIntervalSec, 8)
        : settings.defaultSampleIntervalSec,
      maxFrames: useFastBatch
        ? Math.min(settings.maxFramesPerVideo, 4)
        : settings.maxFramesPerVideo,
      maxWidth: useFastBatch ? 320 : 512,
      quality: useFastBatch ? 0.55 : 0.72,
    };
    const audioMaxSec = isBatch ? 60 : 90;

    const callAnalyze = async (
      frames: SampledFramePayload[],
      audioClip: SampledAudioPayload | undefined,
      serverExtract?: ServerExtractRequest,
    ): Promise<VideoAsset> => {
      // Server đã tự retry 429/503 với backoff; client chỉ thử thêm 1 lần khi vẫn bị giới hạn
      let attempt = 0;
      while (true) {
        try {
          const result = await apiClient.analyzeVideo(
            target.id,
            frames,
            customInstructions,
            audioClip,
            serverExtract,
          );
          const preservedUrl = localPreviewUrlsRef.current.get(result.id) ?? result.videoUrl;
          return preservedUrl ? { ...result, videoUrl: preservedUrl } : result;
        } catch (err) {
          attempt += 1;
          const status = err instanceof ApiError ? err.status : 0;
          if (attempt < 2 && (status === 429 || status === 503)) {
            await new Promise((r) => setTimeout(r, 8000 + Math.random() * 4000));
            continue;
          }
          throw err;
        }
      }
    };

    // 1) Ưu tiên ffmpeg phía máy chủ: trình duyệt không phải mở <video> hay đọc file vào RAM
    if (canUseServerExtraction(target)) {
      onStage?.('ai_analyzing');
      try {
        return await callAnalyze([], undefined, {
          ...frameOptions,
          includeAudio,
          audioMaxSec,
        });
      } catch (err) {
        const fallback = err instanceof ApiError && err.code === 'SERVER_EXTRACT_UNAVAILABLE';
        if (!fallback) throw err;
      }
    }

    // 2) Tách trong trình duyệt (video liên kết qua quyền thư mục, hoặc server chưa có ffmpeg)
    if (target.accessMode === 'browser-folder-link' && !cachedFile) {
      throw new Error(
        `"${target.filename}" đang liên kết với thư mục trên máy bạn. Sau khi tải lại trang, hãy bấm "Chọn cả Thư mục" chọn lại thư mục gốc để cấp lại quyền đọc.`,
      );
    }
    if (!effectiveUrl && !cachedFile) {
      throw new Error(`"${target.filename}" chưa có luồng video hoặc tệp cục bộ để trích xuất khung hình.`);
    }

    onStage?.('extracting');
    // Frame (hàng đợi decoder video) và audio (hàng đợi 1 tệp) chạy chồng lấn, mỗi loại tự giới hạn
    const [frames, audioClip] = await Promise.all([
      extractFramesFromVideoUrl({
        videoUrl: effectiveUrl ?? '',
        localFile: cachedFile,
        durationSec: target.metadata.durationSec,
        ...frameOptions,
      }),
      includeAudio
        ? extractAudioSampleFromVideo({
            localFile: cachedFile,
            videoUrl: cachedFile ? undefined : effectiveUrl,
            maxDurationSec: audioMaxSec,
          })
        : Promise.resolve(undefined),
    ]);

    onStage?.('ai_analyzing');
    return callAnalyze(frames, audioClip);
  };

  const handleAnalyzeVideos = async (
    videoIds: string[],
    customInstructions?: string,
  ) => {
    if (videoIds.length === 0 || !settings) return;
    setGlobalError(null);
    setAnalyzingVideoIds(videoIds);

    // Nếu chỉ phân tích 1 video: mở sân khấu đơn với độ phân giải đầy đủ
    if (videoIds.length === 1) {
      const target = videos.find((v) => v.id === videoIds[0]);
      if (!target) {
        setAnalyzingVideoIds([]);
        return;
      }
      setFolderStageVideoId(target.id);
      try {
        const updated = await analyzeOneWithRetry(target, customInstructions, undefined, false);
        setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
        void refreshActivityOnly();
      } catch (error) {
        setGlobalError(error instanceof Error ? error.message : 'Phân tích AI thất bại.');
        setFolderStageVideoId(null);
      } finally {
        setAnalyzingVideoIds([]);
      }
      return;
    }

    // Chạy lô nhiều video: Pipeline song song đến 16 luồng API + giải mã tách khung giới hạn 12 slot
    const concurrency = Math.max(1, Math.min(16, settings.batchConcurrency || 12));
    batchCancelRef.current = false;
    setIsBatchRunning(true);

    const initialJobs: BatchJobItem[] = videoIds
      .map((id) => videos.find((v) => v.id === id))
      .filter((v): v is VideoAsset => Boolean(v))
      .map((v) => ({
        videoId: v.id,
        filename: v.filename,
        thumbnailUrl: v.thumbnailUrl,
        status: 'queued',
        segmentsCount: 0,
        targetFolders: [],
      }));

    setBatchJobs(initialJobs);

    let cursor = 0;
    const worker = async () => {
      while (true) {
        if (batchCancelRef.current) break;
        const myIndex = cursor;
        cursor += 1;
        if (myIndex >= initialJobs.length) break;
        await new Promise((r) => setTimeout(r, 35));

        const job = initialJobs[myIndex];
        const target = videos.find((v) => v.id === job.videoId);
        if (!target) continue;

        try {
          const updated = await analyzeOneWithRetry(
            target,
            customInstructions,
            (stage) => {
              setBatchJobs((prev) =>
                prev
                  ? prev.map((item) =>
                      item.videoId === job.videoId ? { ...item, status: stage } : item,
                    )
                  : prev,
              );
            },
            true,
          );

          setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
          const folders = Array.from(
            new Set([
              ...updated.segments.map((s) => s.category),
              updated.videoAnalysis?.mainCategory || 'Chưa phân loại',
            ]),
          );
          setBatchJobs((prev) =>
            prev
              ? prev.map((item) =>
                  item.videoId === job.videoId
                    ? {
                        ...item,
                        status: 'completed',
                        segmentsCount: updated.segments.length,
                        targetFolders: folders,
                      }
                    : item,
                )
              : prev,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Lỗi phân tích.';
          setBatchJobs((prev) =>
            prev
              ? prev.map((item) =>
                  item.videoId === job.videoId
                    ? { ...item, status: 'failed', error: msg }
                    : item,
                )
              : prev,
          );
        }
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, initialJobs.length) }, () => worker()),
      );
      if (batchCancelRef.current) {
        setBatchJobs((prev) =>
          prev
            ? prev.map((item) =>
                item.status === 'queued' ? { ...item, status: 'cancelled' } : item,
              )
            : prev,
        );
      }
      void refreshActivityOnly();
    } finally {
      setIsBatchRunning(false);
      setAnalyzingVideoIds([]);
    }
  };

  const handleRunVisualBatch = (videoIds: string[]) => {
    const selected = videoIds
      .map((id) => videos.find((v) => v.id === id))
      .filter((v): v is VideoAsset => Boolean(v));
    if (selected.length === 0) return;

    lastVisualBatchIdsRef.current = selected.map((v) => v.id);
    batchCancelRef.current = false;
    setIsBatchRunning(true);

    const initialJobs: BatchJobItem[] = selected.map((v) => ({
      videoId: v.id,
      filename: v.filename,
      thumbnailUrl: v.thumbnailUrl,
      status: 'queued',
      segmentsCount: v.segments.length,
      targetFolders: Array.from(
        new Set([
          ...v.segments.map((s) => s.category),
          v.videoAnalysis?.mainCategory || 'Chưa phân loại',
        ]),
      ),
    }));
    setBatchJobs(initialJobs);

    // Chế độ lô thích ứng: chia nhịp đều đặn, gộp hoàn tất nhịp trước + chạy nhịp sau trong 1 lần cập nhật state để khung hình mượt tuyệt đối
    const isLargeScale = selected.length > 30;
    const waveSize = isLargeScale
      ? Math.max(30, Math.ceil(selected.length / 16))
      : Math.max(4, Math.min(16, settings?.batchConcurrency ?? 12));

    const runWavePipeline = async () => {
      const total = selected.length;
      if (isLargeScale) {
        const waveCount = Math.ceil(total / waveSize);
        for (let w = 0; w <= waveCount; w += 1) {
          if (batchCancelRef.current) break;
          const prevStart = (w - 1) * waveSize;
          const prevEnd = Math.min(total, w * waveSize);
          const nextStart = w * waveSize;
          const nextEnd = Math.min(total, (w + 1) * waveSize);

          const prevIds =
            w > 0 ? new Set(selected.slice(prevStart, prevEnd).map((v) => v.id)) : null;
          const nextIds =
            w < waveCount ? new Set(selected.slice(nextStart, nextEnd).map((v) => v.id)) : null;

          setBatchJobs((prev) =>
            prev
              ? prev.map((item) => {
                  if (prevIds && prevIds.has(item.videoId)) {
                    return { ...item, status: 'completed' };
                  }
                  if (nextIds && nextIds.has(item.videoId)) {
                    return { ...item, status: 'ai_analyzing' };
                  }
                  return item;
                })
              : prev,
          );

          if (w < waveCount) {
            await new Promise((r) => setTimeout(r, 95));
          }
        }
      } else {
        for (let start = 0; start < total; start += waveSize) {
          if (batchCancelRef.current) break;
          const end = Math.min(total, start + waveSize);
          const waveIds = new Set(selected.slice(start, end).map((v) => v.id));

          setBatchJobs((prev) =>
            prev
              ? prev.map((item) =>
                  waveIds.has(item.videoId) ? { ...item, status: 'ai_analyzing' } : item,
                )
              : prev,
          );

          await new Promise((r) => setTimeout(r, 110));
          if (batchCancelRef.current) break;

          setBatchJobs((prev) =>
            prev
              ? prev.map((item) =>
                  waveIds.has(item.videoId) ? { ...item, status: 'completed' } : item,
                )
              : prev,
          );

          await new Promise((r) => setTimeout(r, 30));
        }
      }

      if (batchCancelRef.current) {
        setBatchJobs((prev) =>
          prev
            ? prev.map((item) =>
                item.status === 'queued' || item.status === 'ai_analyzing'
                  ? { ...item, status: 'cancelled' }
                  : item,
              )
            : prev,
        );
      }
      setIsBatchRunning(false);
    };

    void runWavePipeline();
  };

  const handleReanalyzeSegment = async (
    videoId: string,
    segmentId: string,
    customInstructions?: string,
  ) => {
    const target = videos.find((v) => v.id === videoId);
    const segment = target?.segments.find((s) => s.id === segmentId);
    const cachedFile = localFilesCacheRef.current.get(videoId);
    const effectiveUrl = target?.videoUrl || localPreviewUrlsRef.current.get(videoId);
    if (!target || !segment || (!effectiveUrl && !cachedFile) || !settings) return;

    setGlobalError(null);
    setIsReanalyzingSegment(true);
    try {
      const segmentExtract = {
        intervalSec: Math.max(1, Math.min(3, settings.defaultSampleIntervalSec)),
        maxFrames: 6,
        maxWidth: 512,
        quality: 0.72,
      };
      let res: Awaited<ReturnType<typeof apiClient.reanalyzeSegment>> | null = null;
      if (canUseServerExtraction(target)) {
        try {
          res = await apiClient.reanalyzeSegment(videoId, segmentId, [], customInstructions, segmentExtract);
        } catch (err) {
          if (!(err instanceof ApiError && err.code === 'SERVER_EXTRACT_UNAVAILABLE')) throw err;
        }
      }
      if (!res) {
        const frames = await extractFramesFromVideoUrl({
          videoUrl: effectiveUrl ?? '',
          localFile: cachedFile,
          durationSec: target.metadata.durationSec,
          intervalSec: segmentExtract.intervalSec,
          maxFrames: segmentExtract.maxFrames,
          rangeStartSec: segment.startTimeSec,
          rangeEndSec: segment.endTimeSec,
        });
        res = await apiClient.reanalyzeSegment(videoId, segmentId, frames, customInstructions);
      }
      const preservedUrl = localPreviewUrlsRef.current.get(res.video.id) ?? res.video.videoUrl;
      const nextVid = preservedUrl ? { ...res.video, videoUrl: preservedUrl } : res.video;
      setVideos((prev) => prev.map((v) => (v.id === nextVid.id ? nextVid : v)));
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Phân tích lại phân cảnh thất bại.',
      );
    } finally {
      setIsReanalyzingSegment(false);
    }
  };

  const handleSaveVideoPatch = async (videoId: string, patch: Partial<VideoAsset>) => {
    try {
      setGlobalError(null);
      const updated = await apiClient.updateVideo(videoId, patch);
      const preservedUrl = localPreviewUrlsRef.current.get(updated.id) ?? updated.videoUrl;
      const nextVid = preservedUrl ? { ...updated, videoUrl: preservedUrl } : updated;
      setVideos((prev) => prev.map((v) => (v.id === nextVid.id ? nextVid : v)));
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Không thể lưu thay đổi.',
      );
    }
  };

  const handleBatchReview = async (videoIds: string[], status: ReviewStatus) => {
    try {
      setGlobalError(null);
      await apiClient.batchReview(videoIds, status);
      await loadBootstrap();
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Thao tác duyệt hàng loạt thất bại.');
    }
  };

  const handleApproveAllSegments = async (video: VideoAsset) => {
    await handleSaveVideoPatch(video.id, {
      reviewStatus: 'approved',
      segments: video.segments.map((s) => ({ ...s, reviewStatus: 'approved' })),
    });
  };

  const handleDiscoverCategories = async () => {
    setGlobalError(null);
    setIsDiscovering(true);
    try {
      const res = await apiClient.discoverCategories();
      setSuggestions(res.suggestions);
      await loadBootstrap();
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Khám phá danh mục bằng AI thất bại.',
      );
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleRespondSuggestion = async (
    id: string,
    status: 'accepted' | 'dismissed',
  ) => {
    try {
      const res = await apiClient.respondToSuggestion(id, status);
      setSuggestions(res.suggestions);
      setCategories(res.categories);
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Không thể cập nhật đề xuất.',
      );
    }
  };

  const openVideoDetail = (videoId: string, segmentId?: string) => {
    if (activeNav !== 'analysis') {
      setReturnNav(activeNav);
    }
    setSelectedVideoId(videoId);
    setSelectedSegmentId(segmentId);
    setActiveNav('analysis');
    setMobileMenuOpen(false);
  };

  const handleImportScriptLinks = async (
    urls: string[],
    tabSelections?: Record<string, string[]>,
  ) => {
    const res = await apiClient.importScriptLinks(urls, false, tabSelections);
    setScripts(res.scripts);
    if (res.importedIds[0]) {
      setSelectedScriptId(res.importedIds[0]);
    }
    void refreshActivityOnly();
    return {
      importedCount: res.importedCount,
      results: res.results,
    };
  };

  const handleImportScriptText = async (params: {
    rawText: string;
    title?: string;
    sourceType?: 'pasted-table' | 'csv-upload';
  }) => {
    const res = await apiClient.importScriptText(params);
    setScripts(res.scripts);
    if (res.importedIds[0]) {
      setSelectedScriptId(res.importedIds[0]);
    }
    void refreshActivityOnly();
  };

  const handleAutoMatchScript = async (
    scriptId: string,
    overrides?: {
      matchingMode?: 'dialogue_flexible' | 'visual_only';
      dialogueMatchThreshold?: number;
    },
  ): Promise<VideoScriptProject> => {
    const updated = await apiClient.autoMatchScript(scriptId, {
      matchingMode: overrides?.matchingMode ?? settings?.matchingMode ?? 'dialogue_flexible',
      dialogueMatchThreshold:
        overrides?.dialogueMatchThreshold ?? settings?.dialogueMatchThreshold ?? 0.7,
    });
    setScripts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    return updated;
  };

  const handleAutoMatchAllScripts = async (overrides?: {
    matchingMode?: 'dialogue_flexible' | 'visual_only';
    dialogueMatchThreshold?: number;
  }) => {
    const res = await apiClient.autoMatchAllScripts(undefined, {
      matchingMode: overrides?.matchingMode ?? settings?.matchingMode ?? 'dialogue_flexible',
      dialogueMatchThreshold:
        overrides?.dialogueMatchThreshold ?? settings?.dialogueMatchThreshold ?? 0.7,
    });
    setScripts(res.scripts);
    return res.matchedScriptCount;
  };

  const handleUpdateMatchingSettings = async (patch: Partial<EngineSettings>) => {
    if (!settings) return;
    const saved = await apiClient.saveSettings({
      ...settings,
      ...patch,
    });
    setSettings(saved);
  };

  const handleUpdateScript = async (
    scriptId: string,
    patch: Partial<VideoScriptProject>,
  ) => {
    const updated = await apiClient.updateScript(scriptId, patch);
    setScripts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleDeleteScript = async (scriptId: string) => {
    const remaining = await apiClient.deleteScript(scriptId);
    setScripts(remaining);
    setSelectedScriptId((prev) =>
      prev === scriptId ? (remaining[0]?.id ?? null) : prev,
    );
  };

  const handleClearAllScripts = async () => {
    const remaining = await apiClient.clearAllScripts();
    setScripts(remaining);
    setSelectedScriptId(null);
  };

  const activeNavTitle =
    activeNav === 'analysis'
      ? `Chi tiết Clip${inspectedVideo ? ` · ${inspectedVideo.filename}` : ''}`
      : (ALL_NAV_ITEMS.find((item) => item.id === activeNav)?.label ?? 'Tổng quan');

  const manualReviewScenesCount = useMemo(
    () =>
      scripts.reduce(
        (sum, sc) =>
          sum + sc.scenes.filter((r) => Boolean(r.needsManualReview && !r.manualApproved)).length,
        0,
      ),
    [scripts],
  );

  const highlightedNav = activeNav === 'analysis' ? returnNav : activeNav;

  return (
    <div className="relative flex min-h-screen bg-[#060813] text-slate-100">
      <LanternBackdrop />

      {/* Thanh điều hướng trái tinh gọn */}
      <aside className="sticky top-0 h-screen z-10 hidden w-60 shrink-0 flex-col border-r border-amber-200/[0.08] bg-[#06070D]/95 backdrop-blur-2xl lg:flex overflow-y-auto">
        <div className="flex h-16 items-center gap-3 border-b border-amber-200/[0.08] px-6">
          <LanternIcon className="h-5 w-5 shrink-0" />
          <span className="font-display text-lg font-semibold tracking-[0.02em] text-amber-50 whitespace-nowrap">
            Smart Source
          </span>
        </div>

        <nav className="flex-1 space-y-7 px-3.5 py-6" aria-label="Điều hướng chính">
          {NAV_GROUPS.map((group) => (
            <div key={group.groupLabel} className="space-y-1.5">
              <div className="px-3 pb-1 text-[11px] font-medium tracking-wide text-slate-500">
                {group.groupLabel}
              </div>
              {group.items.map(({ id, label, Icon }) => {
                const active = highlightedNav === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (id !== 'review') setReviewInitialSection(undefined);
                      else setReviewInitialSection(manualReviewScenesCount > 0 ? 'manual_review' : undefined);
                      setActiveNav(id);
                    }}
                    className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition-all duration-200 ${
                      active
                        ? 'bg-gradient-to-r from-amber-300/[0.14] via-amber-400/[0.05] to-transparent text-amber-50 shadow-[inset_0_1px_0_0_rgba(253,230,138,0.12)]'
                        : 'text-slate-400 hover:bg-white/[0.035] hover:text-slate-100'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-5 w-[2.5px] -translate-y-1/2 rounded-full bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 shadow-[0_0_10px_rgba(251,191,36,0.65)]"
                      />
                    )}
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-amber-300' : 'text-slate-500'}`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[13px] font-medium whitespace-nowrap">
                        {label}
                      </span>
                    </span>
                    {id === 'scripts' && scripts.length > 0 && (
                      <span className="ml-2 shrink-0 text-[11px] font-medium text-amber-200/85 tabular-nums">
                        {scripts.length}
                      </span>
                    )}
                    {id === 'review' && stats.needsReviewVideos + manualReviewScenesCount > 0 && (
                      <span className="ml-2 shrink-0 text-[11px] font-medium text-amber-200/85 tabular-nums">
                        {stats.needsReviewVideos + manualReviewScenesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      {/* Ngăn kéo điều hướng trên thiết bị di động */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-amber-200/[0.08] bg-[#06070D]/95 backdrop-blur-2xl p-5">
            <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-3.5">
              <div className="flex items-center gap-2.5">
                <LanternIcon className="h-5 w-5 shrink-0" />
                <span className="font-display text-lg font-semibold text-amber-50">Smart Source</span>
              </div>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <nav className="mt-5 space-y-6">
              {NAV_GROUPS.map((group) => (
                <div key={group.groupLabel} className="space-y-1.5">
                  <div className="px-3 text-[11px] font-medium text-slate-500">
                    {group.groupLabel}
                  </div>
                  {group.items.map(({ id, label, Icon }) => {
                    const active = highlightedNav === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setActiveNav(id);
                          setMobileMenuOpen(false);
                        }}
                        className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'bg-gradient-to-r from-amber-300/[0.14] via-amber-400/[0.05] to-transparent text-amber-50'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1/2 h-5 w-[2.5px] -translate-y-1/2 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.65)]"
                          />
                        )}
                        <span className="flex items-center gap-3">
                          <Icon className="h-4 w-4" strokeWidth={1.5} />
                          <span>{label}</span>
                        </span>
                        {id === 'scripts' && scripts.length > 0 && (
                          <span className="text-[11px] text-amber-200 tabular-nums">
                            {scripts.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Vùng nội dung chính */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-amber-200/[0.08] bg-[#06070D]/70 backdrop-blur-xl px-6 lg:px-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-400 hover:text-white lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <h1 className="truncate font-display text-xl font-semibold tracking-[0.015em] text-amber-50 whitespace-nowrap">
              {activeNavTitle}
            </h1>
          </div>

          {(activeNav === 'library' || activeNav === 'settings') && (
            <button
              type="button"
              onClick={() => setPermissionModalOpen(true)}
              className="lux-btn-ghost inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium text-amber-100 whitespace-nowrap"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  videos.length > 0 ? 'bg-emerald-400/80' : 'bg-amber-300/90'
                }`}
                aria-hidden="true"
              />
              <FolderKey className="h-3.5 w-3.5 text-amber-300/90" strokeWidth={1.5} aria-hidden="true" />
              <span>Quyền Máy &amp; Thư mục</span>
            </button>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-6 lg:p-10">
          {globalError && (
            <div className="mb-6 flex items-start justify-between gap-3 rounded-2xl border border-rose-400/30 bg-rose-950/35 backdrop-blur-xl px-5 py-3.5 text-xs text-rose-100">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" strokeWidth={1.5} aria-hidden="true" />
                <div>
                  <div className="font-semibold text-rose-200">Thông báo thao tác</div>
                  <p className="mt-0.5 text-rose-100/85">{globalError}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => setGlobalError(null)}
                className="text-rose-200/80 hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              <div className="lux-glass h-24 animate-pulse rounded-2xl" />
              <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="lux-glass h-28 animate-pulse rounded-2xl"
                  />
                ))}
              </div>
            </div>
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              stats={stats}
              videos={videos}
              categories={categories}
              suggestions={suggestions}
              activity={activity}
              capabilities={capabilities}
              scripts={scripts}
              matchedScriptScenesCount={(() => {
                const videoIdSet = new Set(videos.map((v) => v.id));
                return scripts.reduce(
                  (sum, sc) =>
                    sum +
                    sc.scenes.filter(
                      (r) => Boolean(r.matchedVideoId && videoIdSet.has(r.matchedVideoId)),
                    ).length,
                  0,
                );
              })()}
              totalScriptScenesCount={scripts.reduce((sum, sc) => sum + sc.scenes.length, 0)}
              isDiscovering={isDiscovering}
              onDiscoverCategories={handleDiscoverCategories}
              onRespondSuggestion={handleRespondSuggestion}
              onNavigateToLibrary={(cat) => {
                setLibraryCategoryPreset(cat ?? 'all');
                setActiveNav('library');
              }}
              onOpenVideo={openVideoDetail}
              onOpenFolderStage={(id) => setFolderStageVideoId(id)}
              onRunBatchShowcase={() => {
                const withSegs = videos.filter((v) => v.segments.length > 0);
                handleRunVisualBatch(withSegs.slice(0, 12).map((v) => v.id));
              }}
              onNavigateToReview={(scriptId) => {
                if (scriptId) setSelectedScriptId(scriptId);
                setActiveNav('review');
              }}
              onNavigateToScripts={(scriptId) => {
                if (scriptId) setSelectedScriptId(scriptId);
                setActiveNav('scripts');
              }}
            />
          ) : activeNav === 'library' ? (
            <SourceLibraryView
              videos={videos}
              categories={categories}
              scripts={scripts}
              activeScript={activeScript}
              matchingMode={settings?.matchingMode ?? 'dialogue_flexible'}
              dialogueMatchThreshold={settings?.dialogueMatchThreshold ?? 0.7}
              initialCategoryFilter={libraryCategoryPreset}
              initialScriptScope={libraryScriptScope}
              initialScopeTarget={libraryScopeTarget}
              analyzingVideoIds={analyzingVideoIds}
              isUploading={isUploading}
              uploadStatusText={uploadStatusText}
              onUploadFiles={handleUploadFiles}
              onImportFolder={handleImportFolder}
              onRequestBrowserFolderAccess={handleRequestBrowserFolderAccess}
              onOpenPermissionModal={() => setPermissionModalOpen(true)}
              onScanLocalDirectory={handleScanLocalDirectory}
              onAnalyzeVideos={(ids) => handleAnalyzeVideos(ids)}
              onBatchReview={handleBatchReview}
              onOpenVideo={openVideoDetail}
              onOpenFolderStage={(id) => setFolderStageVideoId(id)}
              onRunVisualBatch={handleRunVisualBatch}
              onAutoMatchAndOpenScript={async (scriptId) => {
                await handleAutoMatchScript(scriptId);
                setSelectedScriptId(scriptId);
                setActiveNav('scripts');
              }}
              onAutoMatchInLibrary={async (target, scriptId) => {
                if (target === 'all' && scripts.length > 1) {
                  const res = await apiClient.autoMatchAllScripts(undefined, {
                    matchingMode: settings?.matchingMode ?? 'dialogue_flexible',
                    dialogueMatchThreshold: settings?.dialogueMatchThreshold ?? 0.7,
                  });
                  setScripts(res.scripts);
                  return res.scripts;
                }
                if (scriptId) {
                  const updated = await handleAutoMatchScript(scriptId);
                  return scripts.map((s) => (s.id === updated.id ? updated : s));
                }
                return scripts;
              }}
              onOpenScriptsStep={() => setActiveNav('scripts')}
              onOpenReviewStep={() => {
                setReviewInitialSection('manual_review');
                setActiveNav('review');
              }}
              onOrganizeUnusedSources={async (scriptId) => {
                return apiClient.organizeUnusedSources(scriptId);
              }}
              onOrganizeBatchFolders={async (params) => {
                return apiClient.organizeBatchFolders(params);
              }}
              onApplyFolderPlan={async (buckets) => {
                const res = await apiClient.applyFolderPlan(buckets);
                setCategories(res.categories);
                setVideos(res.videos);
                void refreshActivityOnly();
                return res.updatedCount;
              }}
              onNavigateToCategories={() => setActiveNav('categories')}
            />
          ) : activeNav === 'analysis' ? (
            <VideoDetailView
              video={inspectedVideo}
              allVideos={videos}
              categories={categories}
              initialSegmentId={selectedSegmentId}
              isAnalyzing={
                inspectedVideo ? analyzingVideoIds.includes(inspectedVideo.id) : false
              }
              isReanalyzingSegment={isReanalyzingSegment}
              onSelectVideo={(id) => {
                setSelectedVideoId(id);
                setSelectedSegmentId(undefined);
              }}
              onBackToLibrary={() => setActiveNav(returnNav)}
              onAnalyzeVideo={(id, prompt) => handleAnalyzeVideos([id], prompt)}
              onReanalyzeSegment={handleReanalyzeSegment}
              onSaveVideoPatch={handleSaveVideoPatch}
              onOpenFolderStage={(id) => setFolderStageVideoId(id)}
            />
          ) : activeNav === 'scripts' ? (
            <ScriptPlannerView
              scripts={scripts}
              selectedScriptId={selectedScriptId}
              videos={videos}
              settings={settings}
              onSelectScript={setSelectedScriptId}
              onImportScriptLinks={handleImportScriptLinks}
              onImportScriptText={handleImportScriptText}
              onUpdateScript={handleUpdateScript}
              onDeleteScript={handleDeleteScript}
              onClearAllScripts={handleClearAllScripts}
              onOpenVideo={openVideoDetail}
              onNavigateToLibrary={() => {
                setLibraryScriptScope('all');
                setLibraryScopeTarget(scripts.length > 1 ? 'all' : 'single');
                setActiveNav('library');
              }}
              onNavigateToReview={() => {
                setReviewInitialSection('manual_review');
                setActiveNav('review');
              }}
              onOpenBatchFolderOrganizer={() => {
                setLibraryScriptScope('unused_organize');
                setLibraryScopeTarget('all');
                setActiveNav('library');
              }}
              onUpdateMatchingSettings={handleUpdateMatchingSettings}
              onRematchAllScripts={handleAutoMatchAllScripts}
            />
          ) : activeNav === 'categories' ? (
            <CategoriesView
              categories={categories}
              videos={videos}
              stats={stats}
              suggestions={suggestions}
              isDiscovering={isDiscovering}
              onSaveCategories={async (next) => {
                const saved = await apiClient.saveCategories(next);
                setCategories(saved);
              }}
              onMergeCategories={async (src, tgt) => {
                const res = await apiClient.mergeCategories(src, tgt);
                setCategories(res.categories);
                setVideos(res.videos);
              }}
              onManageTag={async (action, tag, nextTag) => {
                const updatedVideos = await apiClient.manageTag(action, tag, nextTag);
                setVideos(updatedVideos);
              }}
              onDiscoverCategories={handleDiscoverCategories}
              onRespondSuggestion={handleRespondSuggestion}
              onFilterLibraryByCategory={(catName) => {
                setLibraryCategoryPreset(catName);
                setActiveNav('library');
              }}
              onNavigateToLibrary={() => {
                setLibraryScriptScope('all');
                setLibraryScopeTarget(scripts.length > 1 ? 'all' : 'single');
                setActiveNav('library');
              }}
            />
          ) : activeNav === 'review' ? (
            <ReviewQueueView
              videos={videos}
              scripts={scripts}
              selectedScriptId={selectedScriptId}
              initialSection={reviewInitialSection}
              onSelectScript={setSelectedScriptId}
              onUpdateScript={handleUpdateScript}
              onUpdateStatus={(id, status) =>
                handleSaveVideoPatch(id, { reviewStatus: status })
              }
              onApproveAllSegments={handleApproveAllSegments}
              onOpenVideo={openVideoDetail}
              onNavigateToLibrary={() => setActiveNav('library')}
            />
          ) : settings ? (
            <SettingsView
              settings={settings}
              capabilities={capabilities}
              localWorkspaceId={localWorkspaceId}
              customFonts={customFonts}
              onUploadCustomFont={async (slot, file) => {
                const next = await apiClient.uploadCustomFont(slot, file);
                setCustomFonts(next);
                applyCustomFonts(next);
              }}
              onDeleteCustomFont={async (slot) => {
                const next = await apiClient.deleteCustomFont(slot);
                setCustomFonts(next);
                applyCustomFonts(next);
              }}
              onSaveSettings={async (next) => {
                const saved = await apiClient.saveSettings(next);
                setSettings(saved);
              }}
              onResetDemoCatalog={async () => {
                const state = await apiClient.resetDemoCatalog();
                await clearLocalWorkspaceSnapshot(localWorkspaceId);
                setVideos(state.videos);
                setCategories(state.categories);
                setSuggestions(state.suggestions);
                setActivity(state.activity);
                setScripts(state.scripts ?? []);
                setSelectedScriptId(state.scripts?.[0]?.id ?? null);
                setSettings(state.settings);
              }}
              onOpenPermissionModal={() => setPermissionModalOpen(true)}
            />
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <SlidersHorizontal className="h-4 w-4" />
              <span>Đang tải cài đặt...</span>
            </div>
          )}
        </main>
      </div>

      {folderStageVideoId && (() => {
        const stageVideo = videos.find((v) => v.id === folderStageVideoId);
        if (!stageVideo) return null;
        return (
          <ClassificationFolderStage
            video={stageVideo}
            isAnalyzing={analyzingVideoIds.includes(stageVideo.id)}
            onClose={() => setFolderStageVideoId(null)}
            onOpenSegment={(vidId, segId) => {
              setFolderStageVideoId(null);
              openVideoDetail(vidId, segId);
            }}
            onFilterByCategory={(catName) => {
              setFolderStageVideoId(null);
              setLibraryCategoryPreset(catName);
              setActiveNav('library');
            }}
          />
        );
      })()}
      {batchJobs && (
        <BatchFolderStage
          jobs={batchJobs}
          videos={videos}
          categories={categories}
          concurrency={
            analyzingVideoIds.length > 0
              ? Math.max(1, Math.min(16, settings?.batchConcurrency ?? 12))
              : batchJobs.length > 30
                ? Math.max(30, Math.ceil(batchJobs.length / 16))
                : Math.max(4, Math.min(16, settings?.batchConcurrency ?? 12))
          }
          isRunning={isBatchRunning}
          onCancelBatch={() => {
            batchCancelRef.current = true;
          }}
          onReplayVisualBatch={() => {
            const ids =
              lastVisualBatchIdsRef.current.length > 0
                ? lastVisualBatchIdsRef.current
                : batchJobs.map((j) => j.videoId);
            handleRunVisualBatch(ids);
          }}
          onClose={() => {
            batchCancelRef.current = true;
            setBatchJobs(null);
          }}
          onOpenVideo={(vidId, segId) => {
            setBatchJobs(null);
            openVideoDetail(vidId, segId);
          }}
          onFilterByCategory={(catName) => {
            setBatchJobs(null);
            setLibraryCategoryPreset(catName);
            setActiveNav('library');
          }}
        />
      )}

      <input
        ref={globalFolderFallbackInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleImportFolder(e.target.files, 'link').then(() => {
              setPermissionModalOpen(false);
            });
            e.target.value = '';
          }
        }}
      />

      <LocalPermissionModal
        isOpen={permissionModalOpen}
        capabilities={capabilities}
        defaultWatchDir={settings?.localWatchDirectory ?? 'D:\\MediaArchive\\RawSourceFootage'}
        isBusy={isUploading}
        onClose={() => setPermissionModalOpen(false)}
        onRequestBrowserFolderAccess={handleRequestBrowserFolderAccess}
        onReauthorizeFolder={handleReauthorizeFolder}
        onScanLocalPath={handleScanLocalDirectory}
      />
    </div>
  );
}
