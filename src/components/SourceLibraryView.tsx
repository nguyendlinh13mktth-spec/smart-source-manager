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
  Sparkles,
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
import {
  REVIEW_STATUS_LABELS,
  searchSegmentsAcrossLibrary,
} from '../utils/libraryMetrics';
import { MediaThumbnail } from './MediaThumbnail';
import { StatusText } from './StatusText';

interface SourceLibraryViewProps {
  videos: VideoAsset[];
  categories: CategoryNode[];
  activeScript?: VideoScriptProject | null;
  initialSearchQuery?: string;
  initialCategoryFilter?: string;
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
  onOrganizeUnusedSources?: (scriptId: string) => Promise<UnusedOrganizationPlan>;
  onApplyFolderPlan?: (buckets: UnusedFolderBucket[]) => Promise<number>;
}

type SearchMode = 'videos' | 'segments';
type SortField = 'uploadedAt' | 'duration' | 'filename' | 'status';
type ViewLayout = 'grid' | 'table';
type ScriptScopeMode = 'all' | 'matched_script' | 'unused_organize';

function buildLocalUnusedPlan(
  script: VideoScriptProject,
  videos: VideoAsset[],
): UnusedOrganizationPlan {
  const usedIds = new Set(
    script.scenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
  );
  const unused = videos.filter((v) => !v.isScaleArchive && !usedIds.has(v.id));
  const map = new Map<string, UnusedFolderBucket>();

  const classify = (v: VideoAsset) => {
    if (v.reviewStatus === 'rejected') {
      return {
        folderName: 'Archive_Loi_Ky_Thuat',
        parentGroup: '04 · Cần loại / Lưu tạm',
        reason: 'Clip bị đánh dấu Từ chối — tách riêng để không lẫn vào source dựng.',
        reusableFor: 'Chỉ lưu trữ tham khảo kỹ thuật',
      };
    }
    if (v.reviewStatus === 'pending_analysis' || !v.videoAnalysis) {
      return {
        folderName: 'Cho_AI_Quet_Phan_Loai',
        parentGroup: '03 · Hàng chờ xử lý',
        reason: 'Chưa qua AI phân tích nên chưa rõ nội dung để ghép kịch bản.',
        reusableFor: 'Chạy AI phân tách cảnh trước khi dùng',
      };
    }
    const va = v.videoAnalysis;
    const blob = [
      v.filename,
      va.mainCategory,
      va.overallDescription,
      ...va.subcategories,
      ...va.tags,
      ...v.segments.map((s) => `${s.subcategory} ${s.shotType} ${s.tags.join(' ')}`),
    ]
      .join(' ')
      .toLowerCase();

    if (
      blob.includes('fabric') ||
      blob.includes('macro') ||
      blob.includes('texture') ||
      blob.includes('close-up') ||
      blob.includes('stitching')
    ) {
      return {
        folderName: 'BRoll_Can_Chat_Lieu',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Cảnh macro cận vải & đường may — dùng làm B-roll chèn phủ giọng cho các clip sau.',
        reusableFor: 'B-Roll nhấn chất lượng sản phẩm',
      };
    }
    if (
      va.mainCategory.toLowerCase().includes('footwear') ||
      va.mainCategory.toLowerCase().includes('accessories') ||
      blob.includes('turntable') ||
      blob.includes('sneaker') ||
      blob.includes('handbag')
    ) {
      return {
        folderName: 'Phu_Kien_San_Pham_360',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Clip quay sản phẩm/phụ kiện độc lập, dùng được cho video ads hoặc phối đồ kỳ sau.',
        reusableFor: 'Clip quảng cáo sản phẩm & phối đồ',
      };
    }
    if (
      va.mainCategory.toLowerCase().includes('livestream') ||
      blob.includes('livestream') ||
      blob.includes('comment') ||
      blob.includes('presenter')
    ) {
      return {
        folderName: 'Livestream_Tu_Van_FAQ',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Đoạn MC dẫn và tư vấn size/chat không dùng trong kịch bản này.',
        reusableFor: 'Reels tư vấn & hook Q&A',
      };
    }
    if (
      va.mainCategory.toLowerCase().includes('editorial') ||
      blob.includes('outdoor') ||
      blob.includes('lookbook') ||
      blob.includes('campaign')
    ) {
      return {
        folderName: 'Lookbook_Ngoai_Troi_Campaign',
        parentGroup: '02 · Kho Thương hiệu & Lookbook',
        reason: 'Cảnh ngoại cảnh/campaign góc rộng dư — giữ làm intro hoặc recap bộ sưu tập.',
        reusableFor: 'Intro mở đầu & banner chiến dịch',
      };
    }
    return {
      folderName: 'TryOn_Mau_Trang_Phuc',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Clip người mẫu mặc thử và xoay dáng dư từ buổi quay.',
      reusableFor: 'Video review mẫu lẻ trên TikTok / Reels',
    };
  };

  for (const vid of unused) {
    const rule = classify(vid);
    const key = `${rule.parentGroup}::${rule.folderName}`;
    const existing = map.get(key);
    if (existing) {
      existing.videoIds.push(vid.id);
    } else {
      map.set(key, {
        id: `ufb_local_${map.size + 1}`,
        folderName: rule.folderName,
        parentGroup: rule.parentGroup,
        reason: rule.reason,
        reusableFor: rule.reusableFor,
        videoIds: [vid.id],
      });
    }
  }

  return {
    scriptId: script.id,
    generatedAt: new Date().toISOString(),
    method: 'smart-rules',
    totalUnusedCount: unused.length,
    buckets: Array.from(map.values()).sort(
      (a, b) => a.parentGroup.localeCompare(b.parentGroup) || b.videoIds.length - a.videoIds.length,
    ),
  };
}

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
  activeScript = null,
  initialSearchQuery = '',
  initialCategoryFilter = 'all',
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
  onOrganizeUnusedSources,
  onApplyFolderPlan,
}: SourceLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [folderMode, setFolderMode] = useState<'link' | 'upload'>('link');
  const [localPathInput, setLocalPathInput] = useState('');
  const [showPathScanner, setShowPathScanner] = useState(false);
  const [scriptScope, setScriptScope] = useState<ScriptScopeMode>('all');
  const [isApplyingToScript, setIsApplyingToScript] = useState(false);
  const [aiUnusedPlan, setAiUnusedPlan] = useState<UnusedOrganizationPlan | null>(null);
  const [isOrganizingUnused, setIsOrganizingUnused] = useState(false);
  const [isApplyingFolders, setIsApplyingFolders] = useState(false);
  const [folderPlanNotice, setFolderPlanNotice] = useState<string | null>(null);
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

  const scriptSummary = useMemo(() => {
    if (!activeScript) return null;
    const locations = Array.from(
      new Set(activeScript.scenes.map((s) => s.location.trim()).filter(Boolean)),
    );
    const refs = Array.from(
      new Set(activeScript.scenes.map((s) => s.refCode.trim()).filter(Boolean)),
    );
    const matchedIds = new Set(
      activeScript.scenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
    );
    const tokenSet = new Set<string>();
    const rawTokens = activeScript.scenes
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
      locations,
      refs,
      matchedIds,
      tokens: Array.from(tokenSet),
    };
  }, [activeScript]);

  const localUnusedPlan = useMemo(() => {
    if (!activeScript) return null;
    return buildLocalUnusedPlan(activeScript, videos);
  }, [activeScript, videos]);

  const unusedSignature = useMemo(() => {
    if (!activeScript || !localUnusedPlan) return '';
    const ids = localUnusedPlan.buckets.flatMap((b) => b.videoIds).sort().join(',');
    return `${activeScript.id}::${ids}`;
  }, [activeScript, localUnusedPlan]);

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
      !activeScript ||
      !onOrganizeUnusedSources ||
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
    setIsOrganizingUnused(true);
    void onOrganizeUnusedSources(activeScript.id)
      .then((plan) => {
        if (cancelled) return;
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
  }, [scriptScope, activeScript, onOrganizeUnusedSources, unusedSignature, localUnusedPlan]);

  const effectiveUnusedPlan = useMemo(() => {
    if (!activeScript) return null;
    if (aiUnusedPlan && aiUnusedPlan.scriptId === activeScript.id) return aiUnusedPlan;
    return localUnusedPlan;
  }, [activeScript, localUnusedPlan, aiUnusedPlan]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  const matchedByScriptCount = useMemo(() => {
    if (!scriptSummary) return 0;
    return videos.filter((v) => !v.isScaleArchive && scriptSummary.matchedIds.has(v.id)).length;
  }, [videos, scriptSummary]);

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
    <div className="space-y-5">
      {/* Ngữ cảnh lọc Source theo Kịch bản đang mở ở Bước 01 */}
      {activeScript && scriptSummary && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                <span className="font-semibold text-white">Đang lọc Source theo Kịch bản:</span>
                <span className="truncate font-medium text-sky-300">{activeScript.title}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                {scriptSummary.locations.length > 0 && (
                  <span>Bối cảnh cần: {scriptSummary.locations.slice(0, 5).join(' · ')}</span>
                )}
                {scriptSummary.refs.length > 0 && (
                  <span className="font-mono text-violet-300">
                    Mã Ref: {scriptSummary.refs.join(', ')}
                  </span>
                )}
              </div>
            </div>

            {onAutoMatchAndOpenScript && (
              <button
                type="button"
                disabled={isApplyingToScript}
                title="Quét lại toàn bộ video đang có (kể cả video mới nạp) để AI tự điền clip gợi ý vào từng dòng Cảnh của Kịch bản ở Bước 01 — không cắt nối file video."
                onClick={async () => {
                  setIsApplyingToScript(true);
                  try {
                    await onAutoMatchAndOpenScript(activeScript.id);
                  } finally {
                    setIsApplyingToScript(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 shrink-0"
              >
                <span>
                  {isApplyingToScript
                    ? 'Đang xếp vào Kịch bản...'
                    : 'AI Xếp Source vào Bảng Kịch bản'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Bộ chuyển 3 chế độ lọc rõ ràng: Tất cả / Khớp Kịch bản / Source dư gợi ý chia Thư mục */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-500/20 pt-2.5">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-700/80 bg-slate-950/90 p-1">
              <button
                type="button"
                onClick={() => {
                  setScriptScope('all');
                  setPage(1);
                }}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  scriptScope === 'all'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tất cả kho ({videos.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  setScriptScope('matched_script');
                  setSearchMode('videos');
                  setPage(1);
                }}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  scriptScope === 'matched_script'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Dùng cho Kịch bản ({matchedByScriptCount})
              </button>

              <button
                type="button"
                onClick={() => {
                  setScriptScope('unused_organize');
                  setSearchMode('videos');
                }}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  scriptScope === 'unused_organize'
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'text-amber-300 hover:bg-amber-500/10'
                }`}
              >
                <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Source dư · Gợi ý chia Thư mục ({unusedByScriptCount})</span>
              </button>
            </div>

            <span className="text-[11px] text-slate-400">
              {scriptScope === 'unused_organize'
                ? 'Tự gom các clip ngoài kịch bản vào cấu trúc thư mục tái sử dụng — tệp gốc vẫn giữ nguyên.'
                : 'Chọn "Source dư · Gợi ý chia Thư mục" để sắp xếp gọn các clip không dùng hết trong kịch bản.'}
            </span>
          </div>
        </div>
      )}

      {/* Vùng tải lên nhiều video hoặc quét cả thư mục */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-lg border border-dashed px-5 py-4 space-y-3 transition-colors ${
          isDragging
            ? 'border-sky-400 bg-sky-500/10'
            : 'border-slate-700/80 bg-[#111827] hover:border-slate-600'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-sky-400">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-100">
                Tải lên Video hoặc Quét cả Thư mục Nguồn (MP4, MOV, AVI, MKV, WEBM)
              </div>
              <p className="text-xs text-slate-400">
                {uploadStatusText ||
                  'Kéo thả thư mục/tệp vào đây, chọn cả thư mục từ máy tính (không cần upload file nặng) hoặc quét theo đường dẫn trên Windows Local.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
              disabled={isUploading}
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/50 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <FolderUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUploading ? 'Đang quét...' : 'Chọn cả Thư mục'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPathScanner((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                showPathScanner
                  ? 'border-sky-500/50 bg-slate-800 text-sky-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nhập đường dẫn máy</span>
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isUploading ? 'Đang tải lên...' : 'Chọn tệp Video'}</span>
            </button>
          </div>
        </div>

        {/* Chế độ xử lý thư mục & nhập đường dẫn */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-400">
            <span className="font-medium text-slate-300">Khi chọn cả Thư mục:</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
              <input
                type="radio"
                name="folderMode"
                checked={folderMode === 'link'}
                onChange={() => setFolderMode('link')}
                className="accent-sky-500"
              />
              <span>Liên kết nhanh từ máy (không upload file nặng — giữ nguyên thư mục gốc)</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="radio"
                name="folderMode"
                checked={folderMode === 'upload'}
                onChange={() => setFolderMode('upload')}
                className="accent-sky-500"
              />
              <span>Tải toàn bộ file lên máy chủ</span>
            </label>
          </div>
        </div>

        {showPathScanner && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!localPathInput.trim()) return;
              await onScanLocalDirectory(localPathInput.trim());
            }}
            className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <input
              type="text"
              value={localPathInput}
              onChange={(e) => setLocalPathInput(e.target.value)}
              placeholder="Ví dụ: D:\MediaArchive\RawSourceFootage (hoạt động trực tiếp khi chạy Windows Local Web)"
              className="min-w-[260px] flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isUploading || !localPathInput.trim()}
              className="rounded bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
            >
              Quét đường dẫn
            </button>
          </form>
        )}
      </div>

      {/* Thanh tìm kiếm & bộ lọc */}
      <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center rounded-md border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => {
                setSearchMode('videos');
                setPage(1);
              }}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                searchMode === 'videos'
                  ? 'bg-slate-800 text-white'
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
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                searchMode === 'segments'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Truy xuất Phân cảnh ({searchMode === 'segments' ? segmentResults.length.toLocaleString('vi-VN') : 'Tìm đoạn cảnh'})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onToggleScaleArchive(!includeScaleArchive);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                includeScaleArchive
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{includeScaleArchive ? 'Đang bật 1.000 mẫu' : 'Bật kho mẫu 1.000 video'}</span>
            </button>

            {searchMode === 'videos' && (
              <div className="inline-flex items-center rounded-md border border-slate-800 bg-slate-950 p-0.5">
                <button
                  type="button"
                  aria-label="Hiển thị dạng lưới"
                  onClick={() => setLayout('grid')}
                  className={`rounded p-1.5 transition-colors ${
                    layout === 'grid' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Hiển thị dạng bảng"
                  onClick={() => setLayout('table')}
                  className={`rounded p-1.5 transition-colors ${
                    layout === 'table' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Ô tìm kiếm & Bộ lọc */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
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
                  ? 'Tìm hành động, cỡ cảnh, sản phẩm, góc máy hoặc mô tả cảnh...'
                  : 'Tìm theo tên tệp, mô tả, sản phẩm hoặc thẻ (tag)...'
              }
              className="w-full rounded-md border border-slate-700/80 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <select
            value={originFilter}
            onChange={(e) => {
              setOriginFilter(e.target.value as 'all' | 'uploaded' | 'sample');
              setPage(1);
            }}
            aria-label="Lọc theo nguồn"
            className="rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none md:col-span-2"
          >
            <option value="all">Tất cả nguồn</option>
            <option value="uploaded">Chỉ tệp đã tải lên</option>
            <option value="sample">Chỉ dữ liệu mẫu</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo danh mục"
            className="rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none md:col-span-2"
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
            className="rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none md:col-span-2"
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
              className="rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none md:col-span-2"
            >
              <option value="uploadedAt:desc">Mới nhất trước</option>
              <option value="uploadedAt:asc">Cũ nhất trước</option>
              <option value="duration:desc">Thời lượng dài nhất</option>
              <option value="duration:asc">Thời lượng ngắn nhất</option>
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
              className="rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none md:col-span-2"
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

        {/* Gợi ý tìm kiếm nhanh hoặc lọc theo Tag */}
        {searchMode === 'segments' ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-500">Truy vấn nhanh:</span>
            {EXAMPLE_SEGMENT_QUERIES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setQuery(example);
                  setPage(1);
                }}
                className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:border-sky-500/50 hover:text-sky-300 transition-colors"
              >
                &quot;{example}&quot;
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Lọc theo thẻ (Tag):</span>
              <select
                value={tagFilter}
                onChange={(e) => {
                  setTagFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo thẻ"
                className="rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-300 focus:border-sky-500 focus:outline-none"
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
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
                >
                  <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Chọn trang này ({pagedVideos.length})</span>
                </button>
                {filteredVideos.length > pagedVideos.length && (
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300"
                  >
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Chọn tất cả ({filteredVideos.length.toLocaleString('vi-VN')})
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Thanh thao tác hàng loạt */}
      {selectedIds.length > 0 && searchMode === 'videos' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3">
          <div className="text-xs font-medium text-sky-200 tabular-nums">
            Đã chọn {selectedIds.length} video
            {selectedUploadableForAnalysis.length < selectedIds.length && (
              <span className="ml-2 text-slate-400">
                ({selectedUploadableForAnalysis.length} tệp tải lên có thể trích xuất khung hình để phân tích Gemini)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRunVisualBatch(selectedIds)}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/30 transition-colors whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chạy hiệu ứng Chia Lô ({selectedIds.length})</span>
            </button>
            <button
              type="button"
              disabled={selectedUploadableForAnalysis.length === 0 || analyzingVideoIds.length > 0}
              onClick={() => onAnalyzeVideos(selectedUploadableForAnalysis)}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {analyzingVideoIds.length > 0
                  ? `Đang phân tích (${analyzingVideoIds.length})...`
                  : `Phân tích AI đã chọn (${selectedUploadableForAnalysis.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onBatchReview(selectedIds, 'approved')}
              className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
            >
              Duyệt hàng loạt
            </button>
            <button
              type="button"
              onClick={() => onBatchReview(selectedIds, 'needs_review')}
              className="rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
            >
              Đánh dấu Cần duyệt
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      {/* Khu vực kết quả */}
      {scriptScope === 'unused_organize' && effectiveUnusedPlan ? (
        <section className="space-y-4">
          {/* Thanh điều khiển kế hoạch chia thư mục Source dư */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-[#111827] p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <FolderTree className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white">
                  Sơ đồ Gợi ý Chia Thư mục cho {effectiveUnusedPlan.totalUnusedCount} Source dư (ngoài Kịch bản)
                </h2>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-400">
                  {isOrganizingUnused ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span>AI nền tảng đang phân tích &amp; tối ưu thư mục...</span>
                    </>
                  ) : effectiveUnusedPlan.method === 'gemini-ai' ? (
                    'AI nền tảng tự động đề xuất'
                  ) : (
                    'Phân nhóm tự động'
                  )}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Gom khoa học thành {effectiveUnusedPlan.buckets.length} thư mục theo mục đích tái sử dụng, tình trạng AI và chất lượng kỹ thuật. Có thể chuyển đổi thư mục từng clip trước khi áp dụng.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOrganizeUnusedSources && activeScript && (
                <button
                  type="button"
                  disabled={isOrganizingUnused || effectiveUnusedPlan.totalUnusedCount === 0}
                  onClick={async () => {
                    setIsOrganizingUnused(true);
                    setFolderPlanNotice(null);
                    try {
                      const plan = await onOrganizeUnusedSources(activeScript.id);
                      if (unusedSignature) {
                        aiPlanCacheRef.current.set(unusedSignature, plan);
                      }
                      setAiUnusedPlan(plan);
                      setFolderPlanNotice(
                        `AI nền tảng đã phân tích và cập nhật ${plan.buckets.length} thư mục gợi ý cho ${plan.totalUnusedCount} source dư.`,
                      );
                    } finally {
                      setIsOrganizingUnused(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                >
                  {isOrganizingUnused ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isOrganizingUnused ? 'AI đang gợi ý...' : 'AI Gợi ý lại'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={effectiveUnusedPlan.totalUnusedCount === 0}
                onClick={() => {
                  const allUnusedIds = effectiveUnusedPlan.buckets.flatMap((b) => b.videoIds);
                  onRunVisualBatch(allUnusedIds);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>Xem hiệu ứng Thả vào Thư mục</span>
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
                        `Đã tạo cây thư mục và xếp ${updatedCount} source dư vào đúng thư mục trong Kho (tệp gốc giữ nguyên).`,
                      );
                    } finally {
                      setIsApplyingFolders(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isApplyingFolders ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isApplyingFolders ? 'Đang áp dụng...' : 'Áp dụng vào Cây Thư mục'}</span>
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
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xuất Sơ đồ (.CSV)</span>
              </button>
            </div>
          </div>

          {folderPlanNotice && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{folderPlanNotice}</span>
            </div>
          )}

          {effectiveUnusedPlan.buckets.length === 0 ? (
            <div className="rounded-lg border border-slate-800/90 bg-[#111827] py-12 text-center text-xs text-slate-400">
              Tuyệt vời — toàn bộ video hiện tại đều đang được sử dụng trong kịch bản này, chưa có source dư nào.
            </div>
          ) : (
            <div className="space-y-5">
              {Array.from(
                effectiveUnusedPlan.buckets.reduce((groups, bucket) => {
                  const arr = groups.get(bucket.parentGroup) ?? [];
                  arr.push(bucket);
                  groups.set(bucket.parentGroup, arr);
                  return groups;
                }, new Map<string, UnusedFolderBucket[]>()),
              ).map(([parentGroup, groupBuckets]) => (
                <div key={parentGroup} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {parentGroup}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {groupBuckets.length} thư mục ·{' '}
                      {groupBuckets.reduce((sum, b) => sum + b.videoIds.length, 0)} clip
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                          className="rounded-lg border border-slate-800/90 bg-[#111827] p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <FolderOpen className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                                <h3 className="truncate font-mono text-xs font-bold text-white">
                                  {bucket.folderName}
                                </h3>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                                {bucket.reason}
                              </p>
                              <div className="mt-1 text-[11px] text-emerald-300">
                                Tái sử dụng: {bucket.reusableFor}
                              </div>
                            </div>

                            <div className="shrink-0 text-right font-mono text-[11px] text-slate-400 tabular-nums">
                              <div className="font-semibold text-sky-300">
                                {bucketVideos.length} clip
                              </div>
                              <div>{formatTimecode(totalDuration)}</div>
                              <div>{formatFileSize(totalBytes)}</div>
                            </div>
                          </div>

                          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                            {bucketVideos.map((vid) => (
                              <div
                                key={vid.id}
                                className="flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-slate-950/75 p-2"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenVideo(vid.id)}
                                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left group"
                                >
                                  <div className="w-20 shrink-0">
                                    <MediaThumbnail
                                      src={vid.thumbnailUrl}
                                      alt={vid.filename}
                                      durationSec={vid.metadata.durationSec}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-medium text-slate-100 group-hover:text-sky-300">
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
                                  className="max-w-[140px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 focus:border-sky-500 focus:outline-none"
                                >
                                  {effectiveUnusedPlan.buckets.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      → {opt.folderName}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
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
          <div className="rounded-lg border border-slate-800/90 bg-[#111827] py-14 text-center">
            <Film className="mx-auto h-8 w-8 text-slate-600" aria-hidden="true" />
            <div className="mt-3 text-sm font-medium text-slate-200">
              Không tìm thấy video phù hợp bộ lọc
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Hãy thử xóa bớt điều kiện lọc hoặc tải lên tệp MP4, MOV, WEBM mới ở trên.
            </p>
          </div>
        ) : layout === 'grid' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pagedVideos.map((v) => {
              const isSelected = selectedIds.includes(v.id);
              const isAnalyzing = analyzingVideoIds.includes(v.id);
              return (
                <article
                  key={v.id}
                  className={`flex flex-col justify-between rounded-lg border bg-[#111827] p-3 transition-colors ${
                    isSelected ? 'border-sky-500/70' : 'border-slate-800/90 hover:border-slate-700'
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
                        className="absolute left-2 top-2 rounded bg-black/75 p-1 text-slate-200 hover:text-white"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-sky-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="mt-3 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenVideo(v.id)}
                        className="block w-full truncate text-left text-sm font-semibold text-slate-100 hover:text-sky-300 transition-colors"
                        title={v.relativePath || v.filename}
                      >
                        {v.filename}
                      </button>

                      {v.relativePath && v.relativePath !== v.filename && (
                        <div
                          className="truncate font-mono text-[10px] text-sky-400/90"
                          title={v.relativePath}
                        >
                          Thư mục: {v.relativePath}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>
                          {v.metadata.width > 0
                            ? `${v.metadata.width}×${v.metadata.height}`
                            : 'Chưa rõ độ phân giải'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {v.metadata.fps ? `${v.metadata.fps}fps` : 'Chưa rõ FPS'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFileSize(v.metadata.sizeBytes)}</span>
                      </div>

                      <div className="pt-1 text-xs text-slate-400 line-clamp-2">
                        {v.videoAnalysis?.overallDescription ||
                          (v.analysisError
                            ? `Lỗi phân tích: ${v.analysisError}`
                            : 'Đang chờ phân loại AI. Chọn để phân tích bằng Gemini.')}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                    <StatusText status={v.reviewStatus} compact />
                    <div className="flex items-center gap-2.5">
                      {v.segments.length > 0 && (
                        <button
                          type="button"
                          title="Xem hiệu ứng tách & bay vào thư mục"
                          onClick={() => onOpenFolderStage(v.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                        >
                          <FolderOutput className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Chia thư mục</span>
                        </button>
                      )}
                      {v.origin === 'uploaded' && v.reviewStatus === 'pending_analysis' && (
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => onAnalyzeVideos([v.id])}
                          className="text-xs font-medium text-sky-400 hover:text-sky-300 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isAnalyzing ? 'Đang chạy...' : 'Phân tích'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenVideo(v.id)}
                        className="text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap"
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
          <div className="overflow-x-auto rounded-lg border border-slate-800/90 bg-[#111827]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <button type="button" onClick={toggleSelectPage} aria-label="Chọn trang">
                      <CheckSquare className="h-4 w-4" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-medium">Tệp Video</th>
                  <th className="px-3 py-2.5 font-medium">Nguồn</th>
                  <th className="px-3 py-2.5 font-medium">Danh mục</th>
                  <th className="px-3 py-2.5 font-medium text-right">Thời lượng</th>
                  <th className="px-3 py-2.5 font-medium text-right">Phân cảnh</th>
                  <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                  <th className="px-3 py-2.5 font-medium text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {pagedVideos.map((v) => {
                  const isSelected = selectedIds.includes(v.id);
                  return (
                    <tr key={v.id} className="hover:bg-slate-900/50">
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => toggleSelect(v.id)}>
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-sky-400" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-500" />
                          )}
                        </button>
                      </td>
                      <td className="max-w-xs px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenVideo(v.id)}
                          className="block truncate font-medium text-slate-100 hover:text-sky-300"
                        >
                          {v.filename}
                        </button>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {v.metadata.width}×{v.metadata.height} · {formatFileSize(v.metadata.sizeBytes)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {v.origin === 'uploaded' ? 'Đã tải lên' : 'Dữ liệu mẫu'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {v.videoAnalysis?.mainCategory || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {formatTimecode(v.metadata.durationSec)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {v.segments.length}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusText status={v.reviewStatus} compact />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenVideo(v.id)}
                          className="font-medium text-sky-400 hover:text-sky-300"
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
        <div className="space-y-3">
          {pagedSegments.length === 0 ? (
            <div className="rounded-lg border border-slate-800/90 bg-[#111827] py-14 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-600" aria-hidden="true" />
              <div className="mt-3 text-sm font-medium text-slate-200">
                Không tìm thấy phân cảnh phù hợp
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Hãy thử các từ khóa như &quot;vải&quot;, &quot;người mẫu xoay người&quot;, &quot;người dẫn&quot; hoặc nhấn các nút truy vấn nhanh bên trên.
              </p>
            </div>
          ) : (
            pagedSegments.map((item) => (
              <div
                key={item.segment.id}
                className="flex flex-col gap-4 rounded-lg border border-slate-800/90 bg-[#111827] p-4 sm:flex-row sm:items-center"
              >
                <div className="w-full shrink-0 sm:w-48">
                  <MediaThumbnail
                    src={item.videoThumbnailUrl}
                    alt={item.segment.title}
                    durationSec={item.segment.durationSec}
                    origin={item.videoOrigin}
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-sky-400 tabular-nums">
                        {item.segment.startTimecode} – {item.segment.endTimecode}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-sm font-semibold text-white">
                        {item.segment.title}
                      </span>
                    </div>
                    <StatusText status={item.segment.reviewStatus} compact />
                  </div>

                  <div className="text-xs text-slate-400">
                    Video gốc:{' '}
                    <button
                      type="button"
                      onClick={() => onOpenVideo(item.videoId, item.segment.id)}
                      className="font-medium text-slate-200 hover:text-sky-300"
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
                    {item.segment.tags.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          Thẻ: {item.segment.tags.slice(0, 5).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenVideo(item.videoId, item.segment.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xem Phân cảnh</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Phân trang */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-[#111827] px-4 py-2.5 text-xs text-slate-400">
          <span className="tabular-nums">
            Hiển thị {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('vi-VN')}–
            {Math.min(safePage * PAGE_SIZE, totalItems).toLocaleString('vi-VN')} trên tổng{' '}
            {totalItems.toLocaleString('vi-VN')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200 hover:text-white disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Trước</span>
            </button>
            <span className="font-mono tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200 hover:text-white disabled:opacity-40"
            >
              <span>Sau</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
