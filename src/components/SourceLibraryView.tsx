import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  Film,
  FolderOpen,
  FolderOutput,
  FolderTree,
  FolderUp,
  HardDrive,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Square,
  Upload,
} from 'lucide-react';
import type {
  CategoryNode,
  ReviewStatus,
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { formatFileSize, formatTimecode } from '../types/media';
import { buildFolderDistributionPlan } from '../utils/folderSplitPreview';
import {
  REVIEW_STATUS_LABELS,
  searchSegmentsAcrossLibrary,
} from '../utils/libraryMetrics';
import { MediaThumbnail } from './MediaThumbnail';
import { StatusText } from './StatusText';

interface SourceLibraryViewProps {
  videos: VideoAsset[];
  categories: CategoryNode[];
  scripts?: VideoScriptProject[];
  activeScript?: VideoScriptProject | null;
  initialSearchQuery?: string;
  initialCategoryFilter?: string;
  initialScriptScope?: ScriptScopeMode;
  initialScopeTarget?: 'single' | 'all';
  includeScaleArchive: boolean;
  onToggleScaleArchive: (next: boolean) => void;
  analyzingVideoIds: string[];
  isUploading: boolean;
  uploadStatusText: string | null;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onImportFolder: (files: FileList | File[], mode: 'link' | 'upload') => Promise<void>;
  onScanLocalDirectory: (directoryPath: string) => Promise<void>;
  onAnalyzeVideos: (videoIds: string[]) => Promise<void>;
  onBatchReview: (videoIds: string[], status: ReviewStatus) => Promise<void>;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onOpenFolderStage: (videoId: string) => void;
  onRunVisualBatch: (videoIds: string[]) => void;
  onAutoMatchAndOpenScript?: (scriptId: string) => Promise<void>;
  onAutoMatchInLibrary?: (target: 'single' | 'all', scriptId?: string) => Promise<void>;
  onOpenScriptsStep?: () => void;
  onOpenReviewStep?: () => void;
  onOrganizeUnusedSources?: (scriptId: string) => Promise<UnusedOrganizationPlan>;
  onOrganizeBatchFolders?: (params: {
    scriptIds?: string[];
    includeMatchedScripts?: boolean;
  }) => Promise<UnusedOrganizationPlan>;
  onApplyFolderPlan?: (buckets: UnusedFolderBucket[]) => Promise<number>;
}

export type SearchMode = 'videos' | 'segments';
export type SortField = 'uploadedAt' | 'duration' | 'filename' | 'status';
export type ViewLayout = 'grid' | 'table';
export type ScriptScopeMode = 'all' | 'matched_script' | 'unused_organize';

const EXAMPLE_SEGMENT_QUERIES = [
  'người mẫu xoay người giới thiệu trang phục',
  'cận cảnh chi tiết chất liệu vải',
  'người dẫn giới thiệu sản phẩm',
  'trưng bày sản phẩm',
];

const PAGE_SIZE = 24;

export function SourceLibraryView({
  videos,
  categories,
  scripts = [],
  activeScript = null,
  initialSearchQuery = '',
  initialCategoryFilter = 'all',
  initialScriptScope = 'all',
  initialScopeTarget,
  includeScaleArchive,
  onToggleScaleArchive,
  analyzingVideoIds,
  isUploading,
  uploadStatusText,
  onUploadFiles,
  onImportFolder,
  onScanLocalDirectory,
  onAnalyzeVideos,
  onBatchReview,
  onOpenVideo,
  onOpenFolderStage,
  onRunVisualBatch,
  onAutoMatchAndOpenScript,
  onAutoMatchInLibrary,
  onOpenScriptsStep,
  onOpenReviewStep,
  onOrganizeUnusedSources,
  onOrganizeBatchFolders,
  onApplyFolderPlan,
}: SourceLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [folderMode, setFolderMode] = useState<'link' | 'upload'>('link');
  const [localPathInput, setLocalPathInput] = useState('');
  const [showPathScanner, setShowPathScanner] = useState(false);
  const [scriptScope, setScriptScope] = useState<ScriptScopeMode>(initialScriptScope);
  const [scopeTarget, setScopeTarget] = useState<'single' | 'all'>(
    initialScopeTarget ?? (scripts.length > 1 ? 'all' : 'single'),
  );
  const [includeMatchedInPlan, setIncludeMatchedInPlan] = useState<boolean>(scripts.length > 1);
  const [isApplyingToScript, setIsApplyingToScript] = useState(false);
  const [stepActionNotice, setStepActionNotice] = useState<string | null>(null);
  const [showMetaDetails, setShowMetaDetails] = useState(false);
  const [aiUnusedPlan, setAiUnusedPlan] = useState<UnusedOrganizationPlan | null>(null);
  const [isOrganizingUnused, setIsOrganizingUnused] = useState(false);
  const [isApplyingFolders, setIsApplyingFolders] = useState(false);
  const [folderPlanNotice, setFolderPlanNotice] = useState<string | null>(null);
  const [expandedBucketIds, setExpandedBucketIds] = useState<Set<string>>(new Set());
  const aiPlanCacheRef = useRef<Map<string, UnusedOrganizationPlan>>(new Map());
  const [searchMode, setSearchMode] = useState<SearchMode>('videos');
  const [query, setQuery] = useState(initialSearchQuery);
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter);
  const [statusFilter, setStatusFilter] = useState<ReviewStatus | 'all'>('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'uploaded' | 'sample'>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [shotTypeFilter, setShotTypeFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortField>('uploadedAt');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [layout, setLayout] = useState<ViewLayout>('grid');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [isDragging, setIsDragging] = useState(false);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const v of videos.slice(0, 120)) {
      v.videoAnalysis?.tags.forEach((t) => tagSet.add(t));
      v.segments.forEach((s) => s.tags.forEach((t) => tagSet.add(t)));
    }
    return Array.from(tagSet).sort();
  }, [videos]);

  const availableShotTypes = useMemo(() => {
    const shotSet = new Set<string>();
    for (const v of videos.slice(0, 120)) {
      v.segments.forEach((s) => {
        if (s.shotType && s.shotType !== 'Unknown') shotSet.add(s.shotType);
      });
    }
    return Array.from(shotSet).sort();
  }, [videos]);

  useEffect(() => {
    setScriptScope(initialScriptScope);
  }, [initialScriptScope]);

  useEffect(() => {
    if (initialScopeTarget) {
      setScopeTarget(initialScopeTarget);
      if (initialScopeTarget === 'all') {
        setIncludeMatchedInPlan(true);
      }
    }
  }, [initialScopeTarget]);

  const effectiveTargetScripts = useMemo(() => {
    if (scopeTarget === 'all' && scripts.length > 0) return scripts;
    if (activeScript) return [activeScript];
    return scripts.slice(0, 1);
  }, [scopeTarget, scripts, activeScript]);

  const scriptSummary = useMemo(() => {
    if (effectiveTargetScripts.length === 0) return null;
    const allScenes = effectiveTargetScripts.flatMap((s) => s.scenes);
    const locations = Array.from(
      new Set(allScenes.map((s) => s.location.trim()).filter(Boolean)),
    );
    const refs = Array.from(
      new Set(allScenes.map((s) => s.refCode.trim()).filter(Boolean)),
    );
    const matchedIds = new Set(
      allScenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
    );
    const tokenSet = new Set<string>();
    const rawTokens = allScenes
      .map((s) => `${s.location} ${s.visualShot} ${s.dialogue} ${s.refCode}`)
      .join(' ')
      .toLowerCase()
      .split(/[\s,.;:!?()\-/|]+/)
      .filter((w) => w.length >= 2);
    for (const t of rawTokens) tokenSet.add(t);
    const bridgeMap: Record<string, string[]> = {
      'ước': ['try-on', 'fitting'],
      'ướm': ['try-on', 'fitting', 'model'],
      'xoay': ['turn', 'turning', '360'],
      'đầm': ['dress', 'outfit', 'coat'],
      'áo': ['blazer', 'jacket', 'coat', 'blouse'],
      'vải': ['fabric', 'macro', 'texture'],
      'phòng': ['studio', 'indoor'],
      'cửa': ['outdoor', 'lookbook', 'wide'],
      'giới': ['presenter', 'introduction', 'livestream'],
      'điện': ['comment', 'chat', 'presenter'],
    };
    for (const [k, extras] of Object.entries(bridgeMap)) {
      if (tokenSet.has(k)) extras.forEach((e) => tokenSet.add(e));
    }
    return {
      totalScenes: allScenes.length,
      locations,
      refs,
      matchedIds,
      tokens: Array.from(tokenSet),
    };
  }, [effectiveTargetScripts]);

  const localUnusedPlan = useMemo(() => {
    if (effectiveTargetScripts.length === 0) return null;
    return buildFolderDistributionPlan(
      effectiveTargetScripts,
      videos,
      includeMatchedInPlan,
      includeScaleArchive,
    );
  }, [effectiveTargetScripts, videos, includeMatchedInPlan, includeScaleArchive]);

  const unusedSignature = useMemo(() => {
    if (effectiveTargetScripts.length === 0 || !localUnusedPlan) return '';
    const scriptKey = effectiveTargetScripts.map((s) => s.id).join(',');
    const bucketSummary = localUnusedPlan.buckets
      .map((b) => `${b.id}:${b.videoIds.length}`)
      .join('|');
    return `${scriptKey}::${includeMatchedInPlan ? '1' : '0'}::${
      includeScaleArchive ? '1k' : 'base'
    }::${videos.length}::${bucketSummary}`;
  }, [
    effectiveTargetScripts,
    localUnusedPlan,
    includeMatchedInPlan,
    includeScaleArchive,
    videos.length,
  ]);

  useEffect(() => {
    setFolderPlanNotice(null);
    if (!unusedSignature) {
      setAiUnusedPlan(null);
      return;
    }
    const cached = aiPlanCacheRef.current.get(unusedSignature);
    setAiUnusedPlan(cached ?? null);
  }, [unusedSignature]);

  useEffect(() => {
    if (
      scriptScope !== 'unused_organize' ||
      effectiveTargetScripts.length === 0 ||
      !unusedSignature ||
      !localUnusedPlan ||
      localUnusedPlan.totalUnusedCount === 0
    ) {
      return;
    }
    if (aiPlanCacheRef.current.has(unusedSignature)) {
      return;
    }

    let cancelled = false;
    const runFetch = async () => {
      if (onOrganizeBatchFolders) {
        return onOrganizeBatchFolders({
          scriptIds: effectiveTargetScripts.map((s) => s.id),
          includeMatchedScripts: includeMatchedInPlan,
        });
      }
      if (onOrganizeUnusedSources && effectiveTargetScripts[0]) {
        return onOrganizeUnusedSources(effectiveTargetScripts[0].id);
      }
      return null;
    };

    setIsOrganizingUnused(true);
    void runFetch()
      .then((plan) => {
        if (cancelled || !plan) return;
        aiPlanCacheRef.current.set(unusedSignature, plan);
        setAiUnusedPlan(plan);
      })
      .catch(() => {
        // Giữ nguyên kế hoạch quy tắc thông minh làm dự phòng nếu mạng/API bận
      })
      .finally(() => {
        if (!cancelled) setIsOrganizingUnused(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    scriptScope,
    effectiveTargetScripts,
    includeMatchedInPlan,
    onOrganizeBatchFolders,
    onOrganizeUnusedSources,
    unusedSignature,
    localUnusedPlan,
  ]);

  const effectiveUnusedPlan = useMemo(() => {
    if (effectiveTargetScripts.length === 0) return null;
    if (aiUnusedPlan) return aiUnusedPlan;
    return localUnusedPlan;
  }, [effectiveTargetScripts, localUnusedPlan, aiUnusedPlan]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  const matchedByScriptCount = useMemo(() => {
    if (!scriptSummary) return 0;
    return videos.filter(
      (v) => (includeScaleArchive || !v.isScaleArchive) && scriptSummary.matchedIds.has(v.id),
    ).length;
  }, [videos, scriptSummary, includeScaleArchive]);

  const unusedByScriptCount = effectiveUnusedPlan?.totalUnusedCount ?? 0;

  const filteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = videos.filter((v) => {
      if (originFilter !== 'all' && v.origin !== originFilter) return false;
      if (statusFilter !== 'all' && v.reviewStatus !== statusFilter) return false;

      if (scriptScope === 'matched_script' && scriptSummary) {
        const alreadyAssigned = scriptSummary.matchedIds.has(v.id);
        if (!alreadyAssigned) {
          const hay = [
            v.filename,
            v.relativePath ?? '',
            v.videoAnalysis?.overallDescription ?? '',
            v.videoAnalysis?.mainCategory ?? '',
            v.videoAnalysis?.productsAppearing.join(' ') ?? '',
            v.videoAnalysis?.tags.join(' ') ?? '',
            v.segments.map((s) => `${s.title} ${s.visualDescription} ${s.mainAction}`).join(' '),
          ]
            .join(' ')
            .toLowerCase();
          const hit = scriptSummary.tokens.some((tok) => hay.includes(tok));
          if (!hit) return false;
        }
      }

      if (categoryFilter !== 'all') {
        const catLower = categoryFilter.toLowerCase();
        const inVideo =
          v.videoAnalysis?.mainCategory.toLowerCase() === catLower ||
          v.videoAnalysis?.categories.some((c) => c.toLowerCase() === catLower) ||
          v.videoAnalysis?.subcategories.some((c) => c.toLowerCase() === catLower);
        const inSegs = v.segments.some(
          (s) =>
            s.category.toLowerCase() === catLower ||
            s.subcategory.toLowerCase() === catLower ||
            s.categories.some((c) => c.toLowerCase() === catLower),
        );
        if (!inVideo && !inSegs) return false;
      }

      if (tagFilter !== 'all') {
        const tagLower = tagFilter.toLowerCase();
        const hasTag =
          v.videoAnalysis?.tags.some((t) => t.toLowerCase() === tagLower) ||
          v.segments.some((s) => s.tags.some((t) => t.toLowerCase() === tagLower));
        if (!hasTag) return false;
      }

      if (q) {
        const haystack = [
          v.filename,
          v.relativePath ?? '',
          v.id,
          v.videoAnalysis?.overallDescription ?? '',
          v.videoAnalysis?.mainCategory ?? '',
          v.videoAnalysis?.productsAppearing.join(' ') ?? '',
          v.videoAnalysis?.tags.join(' ') ?? '',
          v.segments.map((s) => `${s.title} ${s.visualDescription} ${s.mainAction}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'uploadedAt') {
        cmp = new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime();
      } else if (sortBy === 'duration') {
        cmp = a.metadata.durationSec - b.metadata.durationSec;
      } else if (sortBy === 'filename') {
        cmp = a.filename.localeCompare(b.filename);
      } else if (sortBy === 'status') {
        cmp = a.reviewStatus.localeCompare(b.reviewStatus);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [
    videos,
    query,
    categoryFilter,
    statusFilter,
    originFilter,
    tagFilter,
    sortBy,
    sortDir,
    scriptScope,
    scriptSummary,
  ]);

  const segmentResults = useMemo(() => {
    if (searchMode !== 'segments') return [];
    return searchSegmentsAcrossLibrary({
      videos,
      query,
      categoryFilter,
      statusFilter,
      originFilter,
      shotTypeFilter,
    });
  }, [searchMode, videos, query, categoryFilter, statusFilter, originFilter, shotTypeFilter]);

  const totalItems = searchMode === 'videos' ? filteredVideos.length : segmentResults.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const pagedVideos = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredVideos.slice(start, start + PAGE_SIZE);
  }, [filteredVideos, safePage]);

  const pagedSegments = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return segmentResults.slice(start, start + PAGE_SIZE);
  }, [segmentResults, safePage]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectPage = () => {
    const pageIds = pagedVideos.map((v) => v.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleSelectAllFiltered = () => {
    const allIds = filteredVideos.map((v) => v.id);
    const allSelected = allIds.length > 0 && selectedIds.length >= allIds.length;
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allIds);
    }
  };

  const selectedUploadableForAnalysis = selectedIds.filter((id) => {
    const v = videos.find((item) => item.id === id);
    return v?.origin === 'uploaded';
  });

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const items = e.dataTransfer.items;
    if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
      const collected: File[] = [];
      let hasDirectory = false;

      const walkEntry = async (entry: FileSystemEntry, prefix = ''): Promise<void> => {
        if (entry.isFile) {
          const fileEntry = entry as FileSystemFileEntry;
          await new Promise<void>((resolve) => {
            fileEntry.file((file) => {
              const rel = prefix ? `${prefix}/${file.name}` : file.name;
              try {
                Object.defineProperty(file, 'webkitRelativePath', { value: rel });
              } catch {
                // Bỏ qua nếu readonly
              }
              collected.push(file);
              resolve();
            }, () => resolve());
          });
        } else if (entry.isDirectory) {
          hasDirectory = true;
          const dirEntry = entry as FileSystemDirectoryEntry;
          const reader = dirEntry.createReader();
          const readAll = async (): Promise<FileSystemEntry[]> => {
            const all: FileSystemEntry[] = [];
            while (true) {
              const batch = await new Promise<FileSystemEntry[]>((res) =>
                reader.readEntries(res, () => res([])),
              );
              if (batch.length === 0) break;
              all.push(...batch);
            }
            return all;
          };
          const children = await readAll();
          const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
          for (const child of children) {
            await walkEntry(child, nextPrefix);
          }
        }
      };

      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
      for (const entry of entries) {
        await walkEntry(entry);
      }
      if (collected.length > 0) {
        if (hasDirectory) {
          await onImportFolder(collected, folderMode);
        } else {
          await onUploadFiles(collected);
        }
        return;
      }
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-6">
      {/* Khu vực Nguồn Video & Chia Thư mục hợp nhất */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl p-6 lg:p-8 space-y-6 transition-all ${
          isDragging
            ? 'lux-glass border-amber-300/60 bg-amber-300/[0.08]'
            : 'lux-glass'
        }`}
      >
        {/* Hàng trên: Chọn nguồn video gốc */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
                Nguồn Video &amp; Chia Thư mục
              </h2>
              <span className="text-xs text-slate-400 tabular-nums">
                {videos.length.toLocaleString('vi-VN')} video
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {uploadStatusText || 'Kéo thả video hoặc thư mục vào đây, hoặc chọn từ máy — tệp gốc luôn được giữ nguyên.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".mp4,.mov,.avi,.mkv,.webm,video/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onImportFolder(e.target.files, folderMode);
                  e.target.value = '';
                }
              }}
            />

            <button
              type="button"
              onClick={() => {
                onToggleScaleArchive(!includeScaleArchive);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                includeScaleArchive
                  ? 'border-amber-300/45 bg-amber-300/[0.12] text-amber-100'
                  : 'lux-btn-ghost text-slate-300'
              }`}
            >
              <Database className="h-3.5 w-3.5 text-amber-300/90" strokeWidth={1.5} aria-hidden="true" />
              <span>{includeScaleArchive ? 'Kho 1.000: Bật' : 'Bật kho 1.000'}</span>
            </button>

            <select
              aria-label="Chế độ khi chọn thư mục"
              value={folderMode}
              onChange={(e) => setFolderMode(e.target.value as 'link' | 'upload')}
              className="lux-input rounded-lg px-2.5 py-1.5 text-xs text-slate-300"
            >
              <option value="link">Liên kết nhanh</option>
              <option value="upload">Tải lên máy chủ</option>
            </select>

            <button
              type="button"
              onClick={() => setShowPathScanner((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showPathScanner
                  ? 'border-amber-300/45 bg-amber-300/[0.12] text-amber-100'
                  : 'lux-btn-ghost text-slate-300'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5 text-amber-300/90" strokeWidth={1.5} aria-hidden="true" />
              <span>Đường dẫn máy</span>
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-60 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-amber-300/90" strokeWidth={1.5} aria-hidden="true" />
              <span>{isUploading ? 'Đang tải...' : 'Chọn tệp'}</span>
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => folderInputRef.current?.click()}
              className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-60 whitespace-nowrap"
            >
              <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{isUploading ? 'Đang quét...' : 'Chọn cả Thư mục'}</span>
            </button>
          </div>
        </div>

        {showPathScanner && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!localPathInput.trim()) return;
              await onScanLocalDirectory(localPathInput.trim());
            }}
            className="flex flex-wrap items-center gap-2.5 border-t border-amber-200/[0.08] pt-4 text-xs"
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <input
              type="text"
              value={localPathInput}
              onChange={(e) => setLocalPathInput(e.target.value)}
              placeholder="Ví dụ: D:\MediaArchive\RawSourceFootage"
              className="lux-input min-w-[260px] flex-1 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={isUploading || !localPathInput.trim()}
              className="lux-btn-gold rounded-lg px-4 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
            >
              Quét đường dẫn
            </button>
          </form>
        )}

        {/* Hàng đối chiếu Kịch bản & Chia Folder */}
        {effectiveTargetScripts.length > 0 && scriptSummary && (
          <div className="border-t border-amber-200/[0.08] pt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  <span className="text-sm font-medium text-amber-50">
                    {scopeTarget === 'all' && scripts.length > 1
                      ? `Đối chiếu ${scripts.length} Kịch bản (${scriptSummary.totalScenes} cảnh)`
                      : `Đối chiếu: ${effectiveTargetScripts[0]?.title}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 tabular-nums">
                  <span>
                    {scriptSummary.locations.length} bối cảnh · {scriptSummary.refs.length} mã Ref
                  </span>
                  {(scriptSummary.locations.length > 0 || scriptSummary.refs.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setShowMetaDetails((v) => !v)}
                      className="text-amber-200/90 hover:text-amber-100 transition-colors"
                    >
                      {showMetaDetails ? 'Ẩn từ khóa lọc' : 'Xem từ khóa lọc'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {scripts.length > 1 && (
                  <div className="lux-glass-subtle inline-flex items-center rounded-lg p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setScopeTarget('all');
                        setIncludeMatchedInPlan(true);
                        setPage(1);
                      }}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                        scopeTarget === 'all'
                          ? 'lux-btn-gold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Tất cả {scripts.length} KB
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScopeTarget('single');
                        setPage(1);
                      }}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                        scopeTarget === 'single'
                          ? 'bg-amber-200/[0.14] text-amber-50 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      1 KB
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isApplyingToScript || videos.length === 0}
                  onClick={async () => {
                    setIsApplyingToScript(true);
                    setStepActionNotice(null);
                    try {
                      if (onAutoMatchInLibrary) {
                        await onAutoMatchInLibrary(scopeTarget, effectiveTargetScripts[0]?.id);
                      } else if (onAutoMatchAndOpenScript && effectiveTargetScripts[0]) {
                        await onAutoMatchAndOpenScript(effectiveTargetScripts[0].id);
                      }
                      if (scopeTarget === 'all' && scripts.length > 1) {
                        setIncludeMatchedInPlan(true);
                      }
                      setScriptScope('unused_organize');
                      setSearchMode('videos');
                      setStepActionNotice(
                        `Đã đối chiếu ${videos.length.toLocaleString('vi-VN')} video với ${effectiveTargetScripts.length} kịch bản và dựng sơ đồ chia thư mục.`,
                      );
                    } finally {
                      setIsApplyingToScript(false);
                    }
                  }}
                  className="lux-btn-emerald inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs disabled:opacity-60 whitespace-nowrap"
                >
                  {isApplyingToScript ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <FolderTree className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {isApplyingToScript
                      ? 'Đang xếp & chia...'
                      : scopeTarget === 'all' && scripts.length > 1
                        ? `Chạy Xếp Source & Chia Folder (${scripts.length} KB)`
                        : 'Chạy Xếp Source & Chia Folder'}
                  </span>
                </button>

                {onOpenReviewStep && (
                  <button
                    type="button"
                    onClick={onOpenReviewStep}
                    className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-amber-200 whitespace-nowrap"
                  >
                    <span>Bước 03</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                )}

                {onOpenScriptsStep && (
                  <button
                    type="button"
                    onClick={onOpenScriptsStep}
                    className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap"
                  >
                    <span>Kịch bản</span>
                  </button>
                )}
              </div>
            </div>

            {showMetaDetails && (
              <div className="border-t border-amber-200/[0.06] pt-3 text-xs text-slate-300 space-y-1.5">
                {scriptSummary.locations.length > 0 && (
                  <div>
                    <span className="text-slate-400">Bối cảnh:</span>{' '}
                    {scriptSummary.locations.join(' · ')}
                  </div>
                )}
                {scriptSummary.refs.length > 0 && (
                  <div className="text-amber-200/90 tabular-nums">
                    <span className="text-slate-400">Mã Ref:</span>{' '}
                    {scriptSummary.refs.join(', ')}
                  </div>
                )}
              </div>
            )}

            {stepActionNotice && (
              <div className="flex items-center gap-2 border-t border-emerald-400/20 pt-3 text-xs text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={1.5} aria-hidden="true" />
                <span>{stepActionNotice}</span>
              </div>
            )}

            {/* 3 chế độ xem */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200/[0.07] pt-4">
              <div className="lux-glass-subtle inline-flex flex-wrap items-center gap-1 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => {
                    setScriptScope('all');
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    scriptScope === 'all'
                      ? 'bg-amber-200/[0.14] text-amber-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Kho Source gốc ({videos.length.toLocaleString('vi-VN')})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setScriptScope('matched_script');
                    setSearchMode('videos');
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    scriptScope === 'matched_script'
                      ? 'bg-indigo-400/20 text-indigo-100 border border-indigo-300/35'
                      : 'text-indigo-300/90 hover:bg-indigo-400/10'
                  }`}
                >
                  Source khớp Kịch bản ({matchedByScriptCount})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setScriptScope('unused_organize');
                    setSearchMode('videos');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    scriptScope === 'unused_organize'
                      ? 'lux-btn-gold'
                      : 'text-amber-200/90 hover:bg-amber-300/10'
                  }`}
                >
                  <FolderTree className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    Sơ đồ Chia Folder ({matchedByScriptCount} khớp · {unusedByScriptCount} dư)
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Thanh tìm kiếm & bộ lọc */}
      {scriptScope !== 'unused_organize' && (
        <div className="lux-glass rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="lux-glass-subtle inline-flex items-center rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setSearchMode('videos');
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  searchMode === 'videos'
                    ? 'bg-amber-200/[0.14] text-amber-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Kho Video ({filteredVideos.length.toLocaleString('vi-VN')})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchMode('segments');
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  searchMode === 'segments'
                    ? 'bg-amber-200/[0.14] text-amber-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Truy xuất Phân cảnh (
                {searchMode === 'segments' ? segmentResults.length.toLocaleString('vi-VN') : 'Tìm đoạn cảnh'})
              </button>
            </div>

            {searchMode === 'videos' && (
              <div className="lux-glass-subtle inline-flex items-center rounded-lg p-0.5">
                <button
                  type="button"
                  aria-label="Hiển thị dạng lưới"
                  onClick={() => setLayout('grid')}
                  className={`rounded-md p-1.5 transition-colors ${
                    layout === 'grid' ? 'bg-amber-200/[0.14] text-amber-50' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  aria-label="Hiển thị dạng bảng"
                  onClick={() => setLayout('table')}
                  className={`rounded-md p-1.5 transition-colors ${
                    layout === 'table' ? 'bg-amber-200/[0.14] text-amber-50' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={
                  searchMode === 'segments'
                    ? 'Tìm hành động, cỡ cảnh, sản phẩm, góc máy...'
                    : 'Tìm theo tên tệp, mô tả, sản phẩm hoặc thẻ...'
                }
                className="lux-input w-full rounded-lg py-2 pl-9 pr-3 text-xs placeholder:text-slate-500"
              />
            </div>

            <select
              value={originFilter}
              onChange={(e) => {
                setOriginFilter(e.target.value as 'all' | 'uploaded' | 'sample');
                setPage(1);
              }}
              aria-label="Lọc theo nguồn"
              className="lux-input rounded-lg px-2.5 py-2 text-xs text-slate-200 md:col-span-2"
            >
              <option value="all">Tất cả nguồn</option>
              <option value="uploaded">Video từ máy</option>
              <option value="sample">Kho mẫu</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo danh mục"
              className="lux-input rounded-lg px-2.5 py-2 text-xs text-slate-200 md:col-span-2"
            >
              <option value="all">Tất cả danh mục</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.parentId ? `— ${c.name}` : c.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as ReviewStatus | 'all');
                setPage(1);
              }}
              aria-label="Lọc theo trạng thái"
              className="lux-input rounded-lg px-2.5 py-2 text-xs text-slate-200 md:col-span-2"
            >
              <option value="all">Tất cả trạng thái</option>
              {(Object.keys(REVIEW_STATUS_LABELS) as ReviewStatus[]).map((st) => (
                <option key={st} value={st}>
                  {REVIEW_STATUS_LABELS[st]}
                </option>
              ))}
            </select>

            {searchMode === 'videos' ? (
              <select
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [field, dir] = e.target.value.split(':');
                  setSortBy(field as SortField);
                  setSortDir(dir as 'asc' | 'desc');
                }}
                aria-label="Sắp xếp video"
                className="lux-input rounded-lg px-2.5 py-2 text-xs text-slate-200 md:col-span-2"
              >
                <option value="uploadedAt:desc">Mới nhất trước</option>
                <option value="uploadedAt:asc">Cũ nhất trước</option>
                <option value="duration:desc">Dài nhất trước</option>
                <option value="duration:asc">Ngắn nhất trước</option>
                <option value="filename:asc">Tên tệp (A–Z)</option>
                <option value="status:asc">Trạng thái duyệt</option>
              </select>
            ) : (
              <select
                value={shotTypeFilter}
                onChange={(e) => {
                  setShotTypeFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo cỡ cảnh"
                className="lux-input rounded-lg px-2.5 py-2 text-xs text-slate-200 md:col-span-2"
              >
                <option value="all">Tất cả cỡ cảnh</option>
                {availableShotTypes.map((shot) => (
                  <option key={shot} value={shot}>
                    {shot}
                  </option>
                ))}
              </select>
            )}
          </div>

          {searchMode === 'segments' ? (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="text-slate-500">Gợi ý:</span>
              {EXAMPLE_SEGMENT_QUERIES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setQuery(example);
                    setPage(1);
                  }}
                  className="lux-btn-ghost rounded-lg px-2.5 py-1 text-xs text-slate-300"
                >
                  &quot;{example}&quot;
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Thẻ:</span>
                <select
                  value={tagFilter}
                  onChange={(e) => {
                    setTagFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Lọc theo thẻ"
                  className="lux-input rounded-lg px-2.5 py-1 text-xs text-slate-300"
                >
                  <option value="all">Tất cả thẻ</option>
                  {availableTags.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {pagedVideos.length > 0 && (
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={toggleSelectPage}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                  >
                    <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span className="tabular-nums">Chọn trang ({pagedVideos.length})</span>
                  </button>
                  {filteredVideos.length > pagedVideos.length && (
                    <button
                      type="button"
                      onClick={toggleSelectAllFiltered}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200 hover:text-amber-100 transition-colors"
                    >
                      <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span className="tabular-nums">
                        Chọn tất cả ({filteredVideos.length.toLocaleString('vi-VN')})
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Thanh thao tác hàng loạt */}
      {scriptScope !== 'unused_organize' && selectedIds.length > 0 && searchMode === 'videos' && (
        <div className="lux-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl border-amber-300/35 px-6 py-4">
          <div className="text-xs font-medium text-amber-100 tabular-nums">
            Đã chọn {selectedIds.length} video
            {selectedUploadableForAnalysis.length < selectedIds.length && (
              <span className="ml-2 text-slate-400">
                ({selectedUploadableForAnalysis.length} tệp từ máy có thể chạy Gemini)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRunVisualBatch(selectedIds)}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-amber-200 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span className="tabular-nums">Chạy lô ({selectedIds.length})</span>
            </button>
            <button
              type="button"
              disabled={selectedUploadableForAnalysis.length === 0 || analyzingVideoIds.length > 0}
              onClick={() => onAnalyzeVideos(selectedUploadableForAnalysis)}
              className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span className="tabular-nums">
                {analyzingVideoIds.length > 0
                  ? `Đang phân tích (${analyzingVideoIds.length})...`
                  : `Phân tích AI (${selectedUploadableForAnalysis.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onBatchReview(selectedIds, 'approved')}
              className="rounded-lg border border-emerald-400/35 bg-emerald-400/[0.12] px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-400/20 transition-colors whitespace-nowrap"
            >
              Duyệt
            </button>
            <button
              type="button"
              onClick={() => onBatchReview(selectedIds, 'needs_review')}
              className="lux-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium text-amber-200 whitespace-nowrap"
            >
              Cần duyệt
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="lux-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300"
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      {/* Khu vực kết quả: Sơ đồ Chia Folder / Kho Video / Phân cảnh */}
      {scriptScope === 'unused_organize' && effectiveUnusedPlan ? (
        <section className="space-y-6">
          <div className="lux-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6 lg:p-7">
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-3">
                <FolderTree className="h-4 w-4 text-amber-300 self-center" strokeWidth={1.5} aria-hidden="true" />
                <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
                  {includeMatchedInPlan
                    ? `Sơ đồ Chia Folder: ${effectiveTargetScripts.length} Kịch bản + ${effectiveUnusedPlan.totalUnusedCount} Source dư`
                    : `Sơ đồ Chia Folder: ${effectiveUnusedPlan.totalUnusedCount} Source dư`}
                </h2>
                <span className="text-xs text-slate-400 tabular-nums">
                  {isOrganizingUnused
                    ? 'Đang tối ưu...'
                    : `${effectiveUnusedPlan.buckets.length} thư mục`}
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={includeMatchedInPlan}
                  onChange={(e) => setIncludeMatchedInPlan(e.target.checked)}
                  className="accent-amber-300"
                />
                <span>Gồm cả thư mục riêng cho từng Kịch bản đã khớp</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {(onOrganizeBatchFolders || onOrganizeUnusedSources) &&
                effectiveTargetScripts.length > 0 && (
                  <button
                    type="button"
                    disabled={isOrganizingUnused || effectiveUnusedPlan.totalUnusedCount === 0}
                    onClick={async () => {
                      setIsOrganizingUnused(true);
                      setFolderPlanNotice(null);
                      try {
                        const plan = onOrganizeBatchFolders
                          ? await onOrganizeBatchFolders({
                              scriptIds: effectiveTargetScripts.map((s) => s.id),
                              includeMatchedScripts: includeMatchedInPlan,
                            })
                          : await onOrganizeUnusedSources!(effectiveTargetScripts[0].id);
                        if (unusedSignature) {
                          aiPlanCacheRef.current.set(unusedSignature, plan);
                        }
                        setAiUnusedPlan(plan);
                        setFolderPlanNotice(
                          `Đã cập nhật ${plan.buckets.length} thư mục (${effectiveTargetScripts.length} kịch bản · ${plan.totalUnusedCount} source dư).`,
                        );
                      } finally {
                        setIsOrganizingUnused(false);
                      }
                    }}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-amber-200 disabled:opacity-50"
                  >
                    {isOrganizingUnused ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    )}
                    <span>{isOrganizingUnused ? 'Đang chia...' : 'Gợi ý lại'}</span>
                  </button>
                )}

              <button
                type="button"
                disabled={effectiveUnusedPlan.totalUnusedCount === 0}
                onClick={() => {
                  const allUnusedIds = effectiveUnusedPlan.buckets.flatMap((b) => b.videoIds);
                  onRunVisualBatch(allUnusedIds);
                }}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <span>Xem mô phỏng</span>
              </button>

              {onApplyFolderPlan && (
                <button
                  type="button"
                  disabled={isApplyingFolders || effectiveUnusedPlan.buckets.length === 0}
                  onClick={async () => {
                    setIsApplyingFolders(true);
                    setFolderPlanNotice(null);
                    try {
                      const updatedCount = await onApplyFolderPlan(effectiveUnusedPlan.buckets);
                      setFolderPlanNotice(
                        `Đã áp dụng cây thư mục cho ${updatedCount} source dư (tệp gốc giữ nguyên).`,
                      );
                    } finally {
                      setIsApplyingFolders(false);
                    }
                  }}
                  className="lux-btn-emerald inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  {isApplyingFolders ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{isApplyingFolders ? 'Đang áp dụng...' : 'Áp dụng Cây Thư mục'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={effectiveUnusedPlan.totalUnusedCount === 0}
                onClick={() => {
                  const csvEsc = (val: string | number) => {
                    const s = String(val ?? '');
                    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                  };
                  const header = [
                    'Nhóm Thư mục Cha',
                    'Thư mục Đề xuất',
                    'Tên File Video',
                    'Đường dẫn hiện tại',
                    'Thời lượng',
                    'Dung lượng',
                    'Lý do chia nhóm',
                    'Tái sử dụng cho',
                  ];
                  const rows: string[] = [];
                  for (const bucket of effectiveUnusedPlan.buckets) {
                    for (const vidId of bucket.videoIds) {
                      const v = videoMap.get(vidId);
                      if (!v) continue;
                      rows.push(
                        [
                          bucket.parentGroup,
                          bucket.folderName,
                          v.filename,
                          v.localDiskPath || v.relativePath || v.videoAnalysis?.mainCategory || 'Kho mẫu',
                          formatTimecode(v.metadata.durationSec),
                          formatFileSize(v.metadata.sizeBytes),
                          bucket.reason,
                          bucket.reusableFor,
                        ]
                          .map(csvEsc)
                          .join(','),
                      );
                    }
                  }
                  const csv = '\uFEFF' + [header.map(csvEsc).join(','), ...rows].join('\r\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'so_do_chia_thu_muc_source_du.csv';
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>.CSV</span>
              </button>
            </div>
          </div>

          {folderPlanNotice && (
            <div className="lux-glass-subtle flex items-center gap-2 rounded-xl border-emerald-400/30 px-4 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={1.5} aria-hidden="true" />
              <span>{folderPlanNotice}</span>
            </div>
          )}

          {effectiveUnusedPlan.buckets.length === 0 ? (
            <div className="lux-glass rounded-2xl py-12 text-center text-xs text-slate-400">
              Toàn bộ video hiện tại đều đang được sử dụng trong kịch bản.
            </div>
          ) : (
            <div className="space-y-6">
              {Array.from(
                effectiveUnusedPlan.buckets.reduce((groups, bucket) => {
                  const arr = groups.get(bucket.parentGroup) ?? [];
                  arr.push(bucket);
                  groups.set(bucket.parentGroup, arr);
                  return groups;
                }, new Map<string, UnusedFolderBucket[]>()),
              ).map(([parentGroup, groupBuckets]) => (
                <div key={parentGroup} className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-2.5">
                    <span className="text-xs font-medium text-amber-100/90">
                      {parentGroup}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {groupBuckets.length} thư mục ·{' '}
                      {groupBuckets.reduce((sum, b) => sum + b.videoIds.length, 0)} clip
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                    {groupBuckets.map((bucket) => {
                      const bucketVideos = bucket.videoIds
                        .map((id) => videoMap.get(id))
                        .filter((v): v is VideoAsset => Boolean(v));
                      const totalDuration = bucketVideos.reduce(
                        (s, v) => s + v.metadata.durationSec,
                        0,
                      );
                      const totalBytes = bucketVideos.reduce(
                        (s, v) => s + v.metadata.sizeBytes,
                        0,
                      );

                      return (
                        <article
                          key={bucket.id}
                          className="lux-glass rounded-2xl p-6 space-y-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-200/[0.08] pb-3.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <FolderOpen className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                                <h3 className="truncate text-xs font-semibold text-amber-50">
                                  {bucket.folderName}
                                </h3>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                                {bucket.reusableFor}
                              </p>
                            </div>

                            <div className="shrink-0 text-right text-xs text-slate-400 tabular-nums">
                              <div className="font-semibold text-amber-200">
                                {bucketVideos.length} clip
                              </div>
                              <div className="text-[11px]">
                                {formatTimecode(totalDuration)} · {formatFileSize(totalBytes)}
                              </div>
                            </div>
                          </div>

                          <div className="divide-y divide-amber-200/[0.06] max-h-72 overflow-y-auto pr-1">
                            {(expandedBucketIds.has(bucket.id)
                              ? bucketVideos
                              : bucketVideos.slice(0, 10)
                            ).map((vid) => (
                              <div
                                key={vid.id}
                                className="flex items-center justify-between gap-3 py-2.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenVideo(vid.id)}
                                  className="flex min-w-0 flex-1 items-center gap-3 text-left group"
                                >
                                  <div className="w-20 shrink-0">
                                    <MediaThumbnail
                                      src={vid.thumbnailUrl}
                                      alt={vid.filename}
                                      durationSec={vid.metadata.durationSec}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-medium text-slate-100 group-hover:text-amber-200 transition-colors">
                                      {vid.filename}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                      <StatusText status={vid.reviewStatus} compact />
                                      <span>·</span>
                                      <span className="truncate">
                                        {vid.videoAnalysis?.mainCategory || 'Chưa phân loại'}
                                      </span>
                                    </div>
                                  </div>
                                </button>

                                <select
                                  aria-label={`Đổi thư mục cho ${vid.filename}`}
                                  value={bucket.id}
                                  onChange={(e) => {
                                    const targetBucketId = e.target.value;
                                    if (!effectiveUnusedPlan || targetBucketId === bucket.id) return;
                                    const nextBuckets = effectiveUnusedPlan.buckets.map((b) => {
                                      if (b.id === bucket.id) {
                                        return {
                                          ...b,
                                          videoIds: b.videoIds.filter((id) => id !== vid.id),
                                        };
                                      }
                                      if (b.id === targetBucketId) {
                                        return {
                                          ...b,
                                          videoIds: [...b.videoIds, vid.id],
                                        };
                                      }
                                      return b;
                                    });
                                    setAiUnusedPlan({
                                      ...effectiveUnusedPlan,
                                      buckets: nextBuckets.filter((b) => b.videoIds.length > 0),
                                    });
                                  }}
                                  className="lux-input max-w-[140px] rounded-lg px-2 py-1 text-[11px] text-slate-300"
                                >
                                  {effectiveUnusedPlan.buckets.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      → {opt.folderName}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                            {bucketVideos.length > 10 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedBucketIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(bucket.id)) {
                                      next.delete(bucket.id);
                                    } else {
                                      next.add(bucket.id);
                                    }
                                    return next;
                                  });
                                }}
                                className="w-full py-2.5 text-xs font-medium text-amber-200 hover:text-amber-100 tabular-nums"
                              >
                                {expandedBucketIds.has(bucket.id)
                                  ? 'Thu gọn'
                                  : `Xem thêm +${bucketVideos.length - 10} clip`}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : searchMode === 'videos' ? (
        pagedVideos.length === 0 ? (
          <div className="lux-glass rounded-2xl py-14 text-center">
            <Film className="mx-auto h-8 w-8 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
            <div className="mt-3 text-sm font-medium text-slate-200">
              Không tìm thấy video phù hợp bộ lọc
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Hãy thử xóa bớt điều kiện lọc hoặc chọn thêm video mới ở trên.
            </p>
          </div>
        ) : layout === 'grid' ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pagedVideos.map((v) => {
              const isSelected = selectedIds.includes(v.id);
              const isAnalyzing = analyzingVideoIds.includes(v.id);
              return (
                <article
                  key={v.id}
                  className={`lux-glass group flex flex-col justify-between rounded-2xl p-3.5 transition-all ${
                    isSelected
                      ? 'border-amber-300/60 shadow-[0_0_24px_rgba(245,158,11,0.16)]'
                      : 'hover:border-amber-200/25'
                  }`}
                >
                  <div>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => onOpenVideo(v.id)}
                        className="block w-full text-left"
                      >
                        <MediaThumbnail
                          src={v.thumbnailUrl}
                          alt={v.filename}
                          durationSec={v.metadata.durationSec}
                          origin={v.origin}
                        />
                      </button>
                      <button
                        type="button"
                        aria-label={`Chọn ${v.filename}`}
                        onClick={() => toggleSelect(v.id)}
                        className="absolute left-2 top-2 rounded-md border border-amber-200/[0.14] bg-[#060813]/75 p-1 text-slate-200 backdrop-blur-md hover:text-white transition-colors"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-amber-300" strokeWidth={1.75} />
                        ) : (
                          <Square className="h-4 w-4" strokeWidth={1.5} />
                        )}
                      </button>
                    </div>

                    <div className="mt-3.5 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenVideo(v.id)}
                        className="block w-full truncate text-left text-sm font-medium text-amber-50 hover:text-amber-200 transition-colors"
                        title={v.relativePath || v.filename}
                      >
                        {v.filename}
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                        <span>
                          {v.metadata.width > 0 ? `${v.metadata.width}×${v.metadata.height}` : 'HD'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFileSize(v.metadata.sizeBytes)}</span>
                        {v.videoAnalysis?.mainCategory && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[110px] text-slate-300">
                              {v.videoAnalysis.mainCategory}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-amber-200/[0.06] pt-2.5">
                    <StatusText status={v.reviewStatus} compact />
                    <div className="flex items-center gap-2.5">
                      {v.segments.length > 0 && (
                        <button
                          type="button"
                          title="Xem mô phỏng chia thư mục"
                          onClick={() => onOpenFolderStage(v.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-amber-200/90 hover:text-amber-100 whitespace-nowrap"
                        >
                          <FolderOutput className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                          <span>Chia</span>
                        </button>
                      )}
                      {v.origin === 'uploaded' && v.reviewStatus === 'pending_analysis' && (
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => onAnalyzeVideos([v.id])}
                          className="text-xs font-medium text-amber-200 hover:text-amber-100 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isAnalyzing ? 'Đang chạy...' : 'Phân tích'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenVideo(v.id)}
                        className="text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap tabular-nums"
                      >
                        {v.segments.length > 0 ? `${v.segments.length} cảnh` : 'Mở'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="lux-glass overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-amber-200/[0.08] bg-[#060813]/45 text-slate-400">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <button type="button" onClick={toggleSelectPage} aria-label="Chọn trang">
                      <CheckSquare className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-medium">Tệp Video</th>
                  <th className="px-4 py-3 font-medium">Nguồn</th>
                  <th className="px-4 py-3 font-medium">Danh mục</th>
                  <th className="px-4 py-3 font-medium text-right">Thời lượng</th>
                  <th className="px-4 py-3 font-medium text-right">Phân cảnh</th>
                  <th className="px-4 py-3 font-medium">Trạng thái</th>
                  <th className="px-4 py-3 font-medium text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-200/[0.06]">
                {pagedVideos.map((v) => {
                  const isSelected = selectedIds.includes(v.id);
                  return (
                    <tr key={v.id} className="hover:bg-amber-200/[0.03] transition-colors">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => toggleSelect(v.id)}>
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-amber-300" strokeWidth={1.75} />
                          ) : (
                            <Square className="h-4 w-4 text-slate-500" strokeWidth={1.5} />
                          )}
                        </button>
                      </td>
                      <td className="max-w-xs px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenVideo(v.id)}
                          className="block truncate font-medium text-amber-50 hover:text-amber-200 transition-colors"
                        >
                          {v.filename}
                        </button>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {v.metadata.width}×{v.metadata.height} · {formatFileSize(v.metadata.sizeBytes)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {v.origin === 'uploaded' ? 'Từ máy' : 'Kho mẫu'}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {v.videoAnalysis?.mainCategory || '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-300 tabular-nums">
                        {formatTimecode(v.metadata.durationSec)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-300 tabular-nums">
                        {v.segments.length}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={v.reviewStatus} compact />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenVideo(v.id)}
                          className="font-medium text-amber-200 hover:text-amber-100"
                        >
                          Chi tiết
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        /* Kết quả tìm kiếm cấp Phân cảnh */
        <div className="space-y-4">
          {pagedSegments.length === 0 ? (
            <div className="lux-glass rounded-2xl py-14 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
              <div className="mt-3 text-sm font-medium text-slate-200">
                Không tìm thấy phân cảnh phù hợp
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Hãy thử các từ khóa như &quot;vải&quot;, &quot;người mẫu xoay người&quot;, &quot;người dẫn&quot;.
              </p>
            </div>
          ) : (
            pagedSegments.map((item) => (
              <div
                key={item.segment.id}
                className="lux-glass group flex flex-col gap-5 rounded-2xl p-5 sm:flex-row sm:items-center"
              >
                <div className="w-full shrink-0 sm:w-52">
                  <MediaThumbnail
                    src={item.videoThumbnailUrl}
                    alt={item.segment.title}
                    durationSec={item.segment.durationSec}
                    origin={item.videoOrigin}
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-amber-200 tabular-nums">
                        {item.segment.startTimecode} – {item.segment.endTimecode}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-sm font-medium text-amber-50">
                        {item.segment.title}
                      </span>
                    </div>
                    <StatusText status={item.segment.reviewStatus} compact />
                  </div>

                  <div className="text-xs text-slate-400">
                    <button
                      type="button"
                      onClick={() => onOpenVideo(item.videoId, item.segment.id)}
                      className="font-medium text-slate-200 hover:text-amber-200 transition-colors"
                    >
                      {item.videoFilename}
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">
                    {item.segment.visualDescription}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-slate-400">
                    <span>{item.segment.category} / {item.segment.subcategory}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.segment.shotType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.segment.cameraAngle}</span>
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenVideo(item.videoId, item.segment.id)}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium text-amber-200 whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Xem Phân cảnh</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Phân trang */}
      {scriptScope !== 'unused_organize' && totalPages > 1 && (
        <div className="lux-glass flex items-center justify-between rounded-2xl px-6 py-3.5 text-xs text-slate-400">
          <span className="tabular-nums">
            {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('vi-VN')}–
            {Math.min(safePage * PAGE_SIZE, totalItems).toLocaleString('vi-VN')} /{' '}
            {totalItems.toLocaleString('vi-VN')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-slate-200 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Trước</span>
            </button>
            <span className="px-2 text-slate-200 tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-slate-200 disabled:opacity-40"
            >
              <span>Sau</span>
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
