import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckSquare,
  ChevronRight,
  FileSpreadsheet,
  FolderOpen,
  FolderTree,
  LayoutDashboard,
  Menu,
  Settings,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { BatchFolderStage } from './components/BatchFolderStage';
import { CategoriesView } from './components/CategoriesView';
import { ClassificationFolderStage } from './components/ClassificationFolderStage';
import { DashboardView } from './components/DashboardView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { ScriptPlannerView } from './components/ScriptPlannerView';
import { SettingsView } from './components/SettingsView';
import { SourceLibraryView } from './components/SourceLibraryView';
import { VideoDetailView } from './components/VideoDetailView';
import { apiClient } from './services/apiClient';
import {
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
  SystemCapabilities,
  VideoAsset,
  VideoScriptProject,
} from './types/media';
import { computeLibraryStats } from './utils/libraryMetrics';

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
    hint: string;
    Icon: typeof LayoutDashboard;
  }>;
}> = [
  {
    groupLabel: 'Điều phối',
    items: [
      { id: 'dashboard', label: 'Tổng quan', hint: 'Sơ đồ quy trình & số liệu', Icon: LayoutDashboard },
    ],
  },
  {
    groupLabel: 'Quy trình 3 Bước',
    items: [
      { id: 'scripts', label: '01 · Nhận Kịch bản', hint: 'Dán Sheets & xác định cảnh', Icon: FileSpreadsheet },
      { id: 'library', label: '02 · Lọc Source (AI)', hint: 'Nạp folder & lọc theo kịch bản', Icon: FolderOpen },
      { id: 'review', label: '03 · Kiểm duyệt', hint: 'Chốt nhãn & xuất dựng', Icon: CheckSquare },
    ],
  },
  {
    groupLabel: 'Cấu hình Kho',
    items: [
      { id: 'categories', label: 'Thư mục & Nhãn', hint: 'Cây danh mục & từ khóa', Icon: FolderTree },
      { id: 'settings', label: 'Cài đặt', hint: 'Tốc độ lô & ổ đĩa', Icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const topUploadRef = useRef<HTMLInputElement>(null);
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

  const [includeScaleArchive, setIncludeScaleArchive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | undefined>(undefined);
  const [libraryCategoryPreset, setLibraryCategoryPreset] = useState<string>('all');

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
  const activeDecodersRef = useRef(0);
  const decoderWaitersRef = useRef<Array<() => void>>([]);

  const acquireDecoderSlot = async () => {
    while (activeDecodersRef.current >= 3) {
      await new Promise<void>((resolve) => {
        decoderWaitersRef.current.push(resolve);
      });
    }
    activeDecodersRef.current += 1;
  };

  const releaseDecoderSlot = () => {
    activeDecodersRef.current = Math.max(0, activeDecodersRef.current - 1);
    const next = decoderWaitersRef.current.shift();
    if (next) next();
  };

  const refreshActivityOnly = useCallback(async () => {
    try {
      const nextActivity = await apiClient.getActivity();
      setActivity(nextActivity);
    } catch {
      // Không nghiêm trọng nếu bỏ qua
    }
  }, []);

  const loadBootstrap = useCallback(async (scaleFlag: boolean) => {
    try {
      setGlobalError(null);
      const data = await apiClient.getBootstrap(scaleFlag);
      setVideos(data.videos);
      setCategories(data.categories);
      setSuggestions(data.suggestions);
      setActivity(data.activity);
      setScripts(data.scripts ?? []);
      setSelectedScriptId((prev) => prev ?? data.scripts?.[0]?.id ?? null);
      setSettings(data.settings);
      setCapabilities(data.capabilities);
      setSelectedVideoId((prev) => prev ?? data.videos[0]?.id ?? null);
    } catch (error) {
      setGlobalError(
        error instanceof Error ? error.message : 'Không thể tải dữ liệu Smart Source Manager.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap(includeScaleArchive);
  }, [includeScaleArchive, loadBootstrap]);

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

  const analyzeOneWithRetry = async (
    target: VideoAsset,
    customInstructions?: string,
    onStage?: (stage: 'extracting' | 'ai_analyzing') => void,
    isBatch = false,
  ): Promise<VideoAsset> => {
    if (!settings) throw new Error('Chưa tải cấu hình hệ thống.');
    const cachedFile = localFilesCacheRef.current.get(target.id);
    const effectiveUrl = target.videoUrl || localPreviewUrlsRef.current.get(target.id);

    if (target.accessMode === 'browser-folder-link' && !cachedFile) {
      throw new Error(
        `"${target.filename}" đang liên kết với thư mục trên máy bạn. Sau khi tải lại trang, hãy bấm "Chọn cả Thư mục" chọn lại thư mục gốc để cấp lại quyền đọc.`,
      );
    }
    if (!effectiveUrl && !cachedFile) {
      throw new Error(`"${target.filename}" chưa có luồng video hoặc tệp cục bộ để trích xuất khung hình.`);
    }

    const useFastBatch = isBatch && (settings.fastBatchMode ?? true);
    onStage?.('extracting');
    await acquireDecoderSlot();
    let frames;
    try {
      frames = await extractFramesFromVideoUrl({
        videoUrl: effectiveUrl ?? '',
        localFile: cachedFile,
        durationSec: target.metadata.durationSec,
        intervalSec: useFastBatch
          ? Math.max(settings.defaultSampleIntervalSec, 6)
          : settings.defaultSampleIntervalSec,
        maxFrames: useFastBatch
          ? Math.min(settings.maxFramesPerVideo, 6)
          : settings.maxFramesPerVideo,
        maxWidth: useFastBatch ? 360 : 512,
        quality: useFastBatch ? 0.62 : 0.72,
      });
    } finally {
      releaseDecoderSlot();
    }

    onStage?.('ai_analyzing');
    let attempt = 0;
    const maxAttempts = 4;
    while (true) {
      try {
        const result = await apiClient.analyzeVideo(target.id, frames, customInstructions);
        const preservedUrl = localPreviewUrlsRef.current.get(result.id) ?? result.videoUrl;
        return preservedUrl ? { ...result, videoUrl: preservedUrl } : result;
      } catch (err) {
        attempt += 1;
        const message = err instanceof Error ? err.message : String(err);
        const isRateLimit = message.includes('429') || message.includes('RESOURCE_EXHAUSTED');
        if (attempt < maxAttempts && isRateLimit) {
          await new Promise((r) => setTimeout(r, 850 * attempt));
          continue;
        }
        throw err;
      }
    }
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

    // Chạy lô nhiều video: Pipeline song song đến 12 luồng API + giải mã tách khung giới hạn 3 slot
    const concurrency = Math.max(1, Math.min(12, settings.batchConcurrency || 6));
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

    // Chế độ lô thích ứng: 12 video chạy xong trong ~0.4s; 1.000 video gom theo wave 25–45 video/nhịp (~1.2s tổng!)
    const isLargeScale = selected.length > 30;
    const waveSize = isLargeScale
      ? Math.max(20, Math.ceil(selected.length / 24))
      : Math.max(4, Math.min(12, settings?.batchConcurrency ?? 6));

    const runWavePipeline = async () => {
      for (let start = 0; start < selected.length; start += waveSize) {
        if (batchCancelRef.current) break;
        const end = Math.min(selected.length, start + waveSize);
        const waveIds = new Set(selected.slice(start, end).map((v) => v.id));

        setBatchJobs((prev) =>
          prev
            ? prev.map((item) =>
                waveIds.has(item.videoId) ? { ...item, status: 'ai_analyzing' } : item,
              )
            : prev,
        );

        await new Promise((r) => setTimeout(r, isLargeScale ? 32 : 110));
        if (batchCancelRef.current) break;

        setBatchJobs((prev) =>
          prev
            ? prev.map((item) =>
                waveIds.has(item.videoId) ? { ...item, status: 'completed' } : item,
              )
            : prev,
        );

        await new Promise((r) => setTimeout(r, isLargeScale ? 18 : 30));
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
      const frames = await extractFramesFromVideoUrl({
        videoUrl: effectiveUrl ?? '',
        localFile: cachedFile,
        durationSec: target.metadata.durationSec,
        intervalSec: Math.max(1, Math.min(3, settings.defaultSampleIntervalSec)),
        maxFrames: 6,
        rangeStartSec: segment.startTimeSec,
        rangeEndSec: segment.endTimeSec,
      });

      const res = await apiClient.reanalyzeSegment(
        videoId,
        segmentId,
        frames,
        customInstructions,
      );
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
      await loadBootstrap(includeScaleArchive);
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
      await loadBootstrap(includeScaleArchive);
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

  const handleImportScriptLink = async (url: string) => {
    const res = await apiClient.importScriptLink(url);
    setScripts(res.scripts);
    if (res.importedIds[0]) {
      setSelectedScriptId(res.importedIds[0]);
    }
    void refreshActivityOnly();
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

  const handleAutoMatchScript = async (scriptId: string) => {
    const updated = await apiClient.autoMatchScript(scriptId);
    setScripts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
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

  const activeNavTitle =
    activeNav === 'analysis'
      ? `Chi tiết Clip${inspectedVideo ? ` · ${inspectedVideo.filename}` : ''}`
      : (ALL_NAV_ITEMS.find((item) => item.id === activeNav)?.label ?? 'Tổng quan');

  const highlightedNav = activeNav === 'analysis' ? returnNav : activeNav;

  return (
    <div className="flex min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Thanh điều hướng trái (240px) */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-800/90 bg-[#0E1420] lg:flex">
        <div className="flex h-14 items-center border-b border-slate-800/90 px-5">
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">
            Smart Source Manager
          </span>
        </div>

        <nav className="flex-1 space-y-5 p-3" aria-label="Điều hướng chính">
          {NAV_GROUPS.map((group) => (
            <div key={group.groupLabel} className="space-y-1">
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.groupLabel}
              </div>
              {group.items.map(({ id, label, hint, Icon }) => {
                const active = highlightedNav === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveNav(id)}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition-colors ${
                      active
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                        : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <span className="flex items-start gap-2.5 min-w-0">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium leading-tight whitespace-nowrap">
                          {label}
                        </span>
                        <span
                          className={`mt-0.5 block truncate text-[10px] leading-tight ${
                            active ? 'text-sky-300/75' : 'text-slate-500'
                          }`}
                        >
                          {hint}
                        </span>
                      </span>
                    </span>
                    {id === 'library' && stats.pendingAnalysisVideos > 0 && (
                      <span className="ml-2 shrink-0 font-mono text-[11px] font-semibold text-sky-400 tabular-nums">
                        {stats.pendingAnalysisVideos}
                      </span>
                    )}
                    {id === 'review' && stats.needsReviewVideos > 0 && (
                      <span className="ml-2 shrink-0 font-mono text-[11px] font-semibold text-amber-400 tabular-nums">
                        {stats.needsReviewVideos}
                      </span>
                    )}
                    {id === 'scripts' && scripts.length > 0 && (
                      <span className="ml-2 shrink-0 font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                        {scripts.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800/90 p-4 text-[11px] text-slate-400 space-y-1">
          <div className="font-medium text-slate-300">
            {capabilities?.demoMode ? 'Chế độ Demo Trình duyệt' : 'Môi trường Windows Local'}
          </div>
          <div className="tabular-nums">
            {stats.uploadedVideos} tải lên · {stats.sampleVideos} dữ liệu mẫu
          </div>
        </div>
      </aside>

      {/* Ngăn kéo điều hướng trên thiết bị di động */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-800 bg-[#0E1420] p-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="text-sm font-bold text-white">Smart Source Manager</span>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="mt-3 space-y-4">
              {NAV_GROUPS.map((group) => (
                <div key={group.groupLabel} className="space-y-1">
                  <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {group.groupLabel}
                  </div>
                  {group.items.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveNav(id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-medium ${
                        highlightedNav === id
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </span>
                      {id === 'review' && stats.needsReviewVideos > 0 && (
                        <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                          {stats.needsReviewVideos}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Vùng nội dung chính */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-8 border-b border-slate-800/90 bg-[#0E1420]/90 px-5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-slate-400 hover:text-white lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="font-medium text-slate-300 whitespace-nowrap">
                Smart Source Manager
              </span>
              <span aria-hidden="true">/</span>
              <h1 className="font-semibold text-white whitespace-nowrap">{activeNavTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <input
              ref={topUploadRef}
              type="file"
              multiple
              accept=".mp4,.mov,.avi,.mkv,.webm,video/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => topUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUploading ? 'Đang tải lên...' : 'Tải Video lên'}</span>
            </button>
          </div>
        </header>

        {/* Thanh định hướng Quy trình 3 bước liền mạch (Kịch bản dẫn đường) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0B0F17] px-5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveNav('scripts')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
                highlightedNav === 'scripts'
                  ? 'bg-sky-500/15 font-semibold text-sky-300'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <span className="font-mono text-[11px] text-sky-400">01</span>
              <span>Nhận Kịch bản</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                ({scripts.length})
              </span>
            </button>

            <ChevronRight className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setActiveNav('library')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
                highlightedNav === 'library'
                  ? 'bg-sky-500/15 font-semibold text-sky-300'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <span className="font-mono text-[11px] text-emerald-400">02</span>
              <span>Nạp &amp; Lọc Source (AI)</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                ({stats.totalVideos})
              </span>
            </button>

            <ChevronRight className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setActiveNav('review')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
                highlightedNav === 'review'
                  ? 'bg-sky-500/15 font-semibold text-sky-300'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <span className="font-mono text-[11px] text-amber-400">03</span>
              <span>Kiểm duyệt &amp; Chốt</span>
              {stats.needsReviewVideos > 0 && (
                <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                  ({stats.needsReviewVideos})
                </span>
              )}
            </button>
          </div>

          {highlightedNav === 'scripts' && (
            <button
              type="button"
              onClick={() => setActiveNav('library')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <span>Bước tiếp: Nạp &amp; Lọc Source</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {highlightedNav === 'library' && (
            <button
              type="button"
              onClick={() => setActiveNav('review')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <span>Bước tiếp: Kiểm duyệt kết quả AI</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {highlightedNav === 'review' && (
            <button
              type="button"
              onClick={() => setActiveNav('scripts')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
            >
              <span>Về Kịch bản chốt &amp; Xuất CSV</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <main className="flex-1 p-5 lg:p-6">
          {globalError && (
            <div className="mb-5 flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-rose-300">Thông báo thao tác</div>
                  <p className="mt-0.5">{globalError}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => setGlobalError(null)}
                className="text-rose-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <div className="h-20 animate-pulse rounded-lg border border-slate-800 bg-[#111827]" />
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-lg border border-slate-800 bg-[#111827]"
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
              scriptsCount={scripts.length}
              matchedScriptScenesCount={scripts.reduce(
                (sum, sc) => sum + sc.scenes.filter((r) => Boolean(r.matchedVideoId)).length,
                0,
              )}
              totalScriptScenesCount={scripts.reduce((sum, sc) => sum + sc.scenes.length, 0)}
              includeScaleArchive={includeScaleArchive}
              onToggleScaleArchive={setIncludeScaleArchive}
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
                const batchPool = includeScaleArchive ? withSegs : withSegs.slice(0, 12);
                handleRunVisualBatch(batchPool.map((v) => v.id));
              }}
              onNavigateToReview={() => setActiveNav('review')}
              onNavigateToScripts={() => setActiveNav('scripts')}
            />
          ) : activeNav === 'library' ? (
            <SourceLibraryView
              videos={videos}
              categories={categories}
              activeScript={activeScript}
              initialCategoryFilter={libraryCategoryPreset}
              includeScaleArchive={includeScaleArchive}
              onToggleScaleArchive={setIncludeScaleArchive}
              analyzingVideoIds={analyzingVideoIds}
              isUploading={isUploading}
              uploadStatusText={uploadStatusText}
              onUploadFiles={handleUploadFiles}
              onImportFolder={handleImportFolder}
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
              onOrganizeUnusedSources={async (scriptId) => {
                return apiClient.organizeUnusedSources(scriptId);
              }}
              onApplyFolderPlan={async (buckets) => {
                const res = await apiClient.applyFolderPlan(buckets);
                setCategories(res.categories);
                setVideos(res.videos);
                void refreshActivityOnly();
                return res.updatedCount;
              }}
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
              onSelectScript={setSelectedScriptId}
              onImportScriptLink={handleImportScriptLink}
              onImportScriptText={handleImportScriptText}
              onAutoMatchScript={handleAutoMatchScript}
              onUpdateScript={handleUpdateScript}
              onDeleteScript={handleDeleteScript}
              onOpenVideo={openVideoDetail}
              onNavigateToLibrary={() => setActiveNav('library')}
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
            />
          ) : activeNav === 'review' ? (
            <ReviewQueueView
              videos={videos}
              onUpdateStatus={(id, status) =>
                handleSaveVideoPatch(id, { reviewStatus: status })
              }
              onApproveAllSegments={handleApproveAllSegments}
              onOpenVideo={openVideoDetail}
              onNavigateToScripts={() => setActiveNav('scripts')}
            />
          ) : settings ? (
            <SettingsView
              settings={settings}
              capabilities={capabilities}
              onSaveSettings={async (next) => {
                const saved = await apiClient.saveSettings(next);
                setSettings(saved);
              }}
              onResetDemoCatalog={async () => {
                const state = await apiClient.resetDemoCatalog();
                setVideos(state.videos);
                setCategories(state.categories);
                setSuggestions(state.suggestions);
                setActivity(state.activity);
                setScripts(state.scripts ?? []);
                setSelectedScriptId(state.scripts?.[0]?.id ?? null);
                setSettings(state.settings);
              }}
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
              ? Math.max(1, Math.min(12, settings?.batchConcurrency ?? 6))
              : batchJobs.length > 30
                ? Math.max(20, Math.ceil(batchJobs.length / 24))
                : Math.max(4, Math.min(12, settings?.batchConcurrency ?? 6))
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
    </div>
  );
}
