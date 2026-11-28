import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Database,
  Film,
  FolderOpen,
  Layers,
} from 'lucide-react';
import type {
  AICategorySuggestion,
  ActivityLogEntry,
  CategoryNode,
  LibrarySummaryStats,
  SystemCapabilities,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { buildFolderDistributionPlan } from '../utils/folderSplitPreview';

interface DashboardViewProps {
  stats: LibrarySummaryStats;
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  capabilities: SystemCapabilities | null;
  scripts: VideoScriptProject[];
  matchedScriptScenesCount: number;
  totalScriptScenesCount: number;
  includeScaleArchive: boolean;
  onToggleScaleArchive: (next: boolean) => void;
  isDiscovering: boolean;
  onDiscoverCategories: () => Promise<void>;
  onRespondSuggestion: (id: string, status: 'accepted' | 'dismissed') => Promise<void>;
  onNavigateToLibrary: (categoryFilter?: string) => void;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onOpenFolderStage: (videoId: string) => void;
  onRunBatchShowcase: () => void;
  onNavigateToReview: (scriptId?: string) => void;
  onNavigateToScripts: (scriptId?: string) => void;
}

export function DashboardView({
  videos,
  scripts,
  matchedScriptScenesCount,
  totalScriptScenesCount,
  includeScaleArchive,
  onToggleScaleArchive,
  onNavigateToLibrary,
  onOpenVideo,
  onRunBatchShowcase,
  onNavigateToReview,
  onNavigateToScripts,
}: DashboardViewProps) {
  const [expandedScriptId, setExpandedScriptId] = useState<string | null>(null);

  const overview = useMemo(() => {
    const videoMap = new Map(videos.map((v) => [v.id, v]));
    const plan = buildFolderDistributionPlan(scripts, videos, true, includeScaleArchive);
    const matchedBuckets = plan.buckets.filter((b) => b.id.startsWith('ufb_script_'));
    const unusedBuckets = plan.buckets.filter((b) => !b.id.startsWith('ufb_script_'));
    const bucketByScriptId = new Map(
      matchedBuckets.map((b) => [b.id.replace(/^ufb_script_/, ''), b]),
    );

    const usedVideoIds = new Set<string>();
    let hiddenArchiveMatchCount = 0;
    let totalConfirmedAll = 0;

    for (const sc of scripts) {
      for (const row of sc.scenes) {
        if (row.confirmedForEdit) totalConfirmedAll += 1;
        if (row.matchedVideoId) {
          if (videoMap.has(row.matchedVideoId)) {
            usedVideoIds.add(row.matchedVideoId);
          } else {
            hiddenArchiveMatchCount += 1;
          }
        }
      }
    }

    const totalSources = videos.length;
    const usedCount = usedVideoIds.size;
    const unusedCount = plan.totalUnusedCount;
    const usedPct = totalSources > 0 ? Math.round((usedCount / totalSources) * 100) : 0;
    const unusedPct = totalSources > 0 ? Math.max(0, 100 - usedPct) : 0;
    const maxUnusedBucketCount = Math.max(1, ...unusedBuckets.map((b) => b.videoIds.length));

    return {
      videoMap,
      plan,
      matchedBuckets,
      unusedBuckets,
      bucketByScriptId,
      usedCount,
      unusedCount,
      usedPct,
      unusedPct,
      maxUnusedBucketCount,
      hiddenArchiveMatchCount,
      totalConfirmedAll,
    };
  }, [scripts, videos, includeScaleArchive]);

  // SVG Donut geometry (r = 42, circumference = 263.89)
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const usedDash = (overview.usedPct / 100) * circumference;

  return (
    <div className="space-y-8">
      {/* Phần đầu thoáng: tiêu đề editorial + 2 thao tác & dải 4 số liệu phẳng */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl lg:text-3xl font-semibold tracking-[0.015em] text-amber-50">
              Tổng quan Kịch bản &amp; Nguồn Video
            </h2>
            <p className="text-xs text-slate-400">
              Toàn cảnh phân bổ source vào kịch bản và các thư mục còn lại
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleScaleArchive(!includeScaleArchive)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-200 ${
                includeScaleArchive
                  ? 'border border-amber-300/45 bg-amber-300/[0.12] text-amber-100 shadow-[0_0_18px_rgba(245,158,11,0.14)]'
                  : 'lux-btn-ghost'
              }`}
            >
              <Database className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{includeScaleArchive ? 'Kho 1.000: Bật' : 'Bật kho 1.000'}</span>
            </button>

            <button
              type="button"
              onClick={onRunBatchShowcase}
              className="lux-btn-ghost inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Layers className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <span>{includeScaleArchive ? 'Chạy lô 1.000' : 'Chạy lô'}</span>
            </button>
          </div>
        </div>

        {/* 4 số liệu lõi phẳng với đường phân cách mảnh */}
        <div className="grid grid-cols-2 gap-y-5 border-y border-amber-200/[0.08] py-6 sm:grid-cols-4 sm:divide-x sm:divide-amber-200/[0.08]">
          <div className="sm:pr-6">
            <div className="text-xs font-medium text-slate-400">Kịch bản</div>
            <div className="mt-1.5 flex items-baseline gap-2.5 text-2xl lg:text-3xl font-semibold text-amber-50 tabular-nums">
              <span>{scripts.length}</span>
              <span className="text-xs font-normal text-slate-400 tabular-nums">
                {totalScriptScenesCount} cảnh
              </span>
            </div>
          </div>

          <div className="sm:px-6">
            <div className="text-xs font-medium text-slate-400">Tổng Source</div>
            <div className="mt-1.5 flex items-baseline gap-2.5 text-2xl lg:text-3xl font-semibold text-amber-200 tabular-nums">
              <span>{videos.length.toLocaleString('vi-VN')}</span>
              <span className="text-xs font-normal text-slate-400 tabular-nums">
                {overview.plan.buckets.length} folder
              </span>
            </div>
          </div>

          <div className="sm:px-6">
            <div className="text-xs font-medium text-slate-400">Đã khớp Cảnh</div>
            <div className="mt-1.5 text-2xl lg:text-3xl font-semibold text-amber-300 tabular-nums">
              {matchedScriptScenesCount}/{totalScriptScenesCount}
            </div>
          </div>

          <div className="sm:pl-6">
            <div className="text-xs font-medium text-slate-400">Đã chốt Edit</div>
            <div className="mt-1.5 text-2xl lg:text-3xl font-semibold text-emerald-300 tabular-nums">
              {overview.totalConfirmedAll}/{totalScriptScenesCount}
            </div>
          </div>
        </div>

        {overview.hiddenArchiveMatchCount > 0 && !includeScaleArchive && (
          <div className="lux-glass-subtle flex flex-wrap items-center justify-between gap-4 rounded-2xl border-amber-300/25 px-5 py-3.5 text-xs">
            <div className="flex items-center gap-2.5 text-amber-100">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <span>
                Có <strong className="font-semibold text-amber-200 tabular-nums">{overview.hiddenArchiveMatchCount}</strong> cảnh khớp với Kho 1.000 video (đang tắt).
              </span>
            </div>
            <button
              type="button"
              onClick={() => onToggleScaleArchive(true)}
              className="lux-btn-gold rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              Bật để xem đủ
            </button>
          </div>
        )}
      </section>

      {/* Khối trực quan chính: Donut Tỷ lệ & Phân nhóm Thư mục dư */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-center">
          {/* Cột trái: Donut Chart phát sáng ấm */}
          <div className="flex flex-col sm:flex-row items-center gap-8 lg:col-span-5 lg:border-r lg:border-amber-200/[0.08] lg:pr-8">
            <div className="relative h-36 w-36 shrink-0">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90 overflow-visible" aria-hidden="true">
                <defs>
                  <linearGradient id="luxDonutGold" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FFFBEB" />
                    <stop offset="45%" stopColor="#FDE68A" />
                    <stop offset="100%" stopColor="#F59E0B" />
                  </linearGradient>
                  <filter id="luxDonutGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="2.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.06)"
                  strokeWidth="7.5"
                />
                {videos.length > 0 && (
                  <>
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="rgba(129, 140, 248, 0.42)"
                      strokeWidth="7.5"
                      strokeDasharray={circumference}
                      strokeDashoffset={0}
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="url(#luxDonutGold)"
                      filter="url(#luxDonutGlow)"
                      strokeWidth="7.5"
                      strokeDasharray={`${usedDash} ${circumference}`}
                      strokeDashoffset={0}
                      strokeLinecap="round"
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-semibold text-amber-50 tabular-nums">
                  {videos.length.toLocaleString('vi-VN')}
                </span>
                <span className="text-[11px] text-slate-400">source</span>
              </div>
            </div>

            <div className="space-y-3.5 text-xs w-full sm:w-auto">
              <div className="flex items-center justify-between sm:justify-start gap-4">
                <span className="inline-flex items-center gap-2 text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.65)]" aria-hidden="true" />
                  Vào Kịch bản
                </span>
                <span className="font-semibold text-amber-200 tabular-nums">
                  {overview.usedCount.toLocaleString('vi-VN')} ({overview.usedPct}%)
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-4">
                <span className="inline-flex items-center gap-2 text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-indigo-400/75" aria-hidden="true" />
                  Source dư
                </span>
                <span className="font-semibold text-indigo-200/90 tabular-nums">
                  {overview.unusedCount.toLocaleString('vi-VN')} ({overview.unusedPct}%)
                </span>
              </div>
              <div className="border-t border-amber-200/[0.08] pt-3 text-[11px] text-slate-400 tabular-nums">
                {overview.matchedBuckets.length} thư mục Kịch bản · {overview.unusedBuckets.length} thư mục Dư
              </div>
            </div>
          </div>

          {/* Cột phải: Phân bổ các Thư mục Source dư */}
          <div className="space-y-5 lg:col-span-7">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-xl font-semibold tracking-[0.015em] text-amber-50">
                Phân nhóm <span className="font-body text-lg tabular-nums">{overview.unusedCount.toLocaleString('vi-VN')}</span> Source dư
              </h3>
              <button
                type="button"
                onClick={() => onNavigateToLibrary()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200 hover:text-amber-100 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>Chia chi tiết</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            {overview.unusedBuckets.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Toàn bộ source hiện tại đã được phân vào kịch bản.
              </div>
            ) : (
              <div className="space-y-4">
                {overview.unusedBuckets.map((bucket) => {
                  const pct = Math.max(
                    6,
                    Math.round((bucket.videoIds.length / overview.maxUnusedBucketCount) * 100),
                  );
                  const firstVidId = bucket.videoIds[0];
                  return (
                    <div key={bucket.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-4 text-xs">
                        <button
                          type="button"
                          onClick={() => (firstVidId ? onOpenVideo(firstVidId) : onNavigateToLibrary())}
                          className="flex min-w-0 items-center gap-2.5 text-left text-slate-200 hover:text-amber-100 transition-colors"
                        >
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300/85" strokeWidth={1.5} aria-hidden="true" />
                          <span className="truncate font-medium">{bucket.folderName}</span>
                          <span className="hidden sm:inline truncate text-[11px] text-slate-500">
                            · {bucket.reusableFor}
                          </span>
                        </button>
                        <span className="shrink-0 font-medium text-amber-200 tabular-nums">
                          {bucket.videoIds.length.toLocaleString('vi-VN')} file
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-200/90 via-amber-300 to-amber-500 shadow-[0_0_12px_rgba(251,191,36,0.35)] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Danh sách Tiến độ từng Kịch bản — thoáng, chỉ giữ thông tin cốt lõi */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-200/[0.08] pb-5">
          <div className="flex flex-wrap items-center gap-6">
            <h3 className="font-display text-xl font-semibold tracking-[0.015em] text-amber-50">
              Tiến độ Kịch bản <span className="font-body text-base font-normal text-amber-200/80 tabular-nums">({scripts.length})</span>
            </h3>
            <div className="hidden sm:flex items-center gap-4 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" /> Chốt
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" /> Đã khớp
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400/80" aria-hidden="true" /> Kho 1.000
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-white/20" aria-hidden="true" /> Thiếu
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToScripts()}
            className="inline-flex items-center gap-1 text-xs font-medium text-amber-200 hover:text-amber-100 whitespace-nowrap transition-colors"
          >
            <span>Quản lý Kịch bản</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {scripts.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-4 py-6 text-xs text-slate-400">
            <span>Chưa có kịch bản nào được nạp.</span>
            <button
              type="button"
              onClick={() => onNavigateToScripts()}
              className="lux-btn-gold rounded-xl px-4 py-2 text-xs"
            >
              Nhập Kịch bản (B1)
            </button>
          </div>
        ) : (
          <div className="divide-y divide-amber-200/[0.06]">
            {scripts.map((sc, idx) => {
              const isExpanded = expandedScriptId === sc.id;
              const bucket = overview.bucketByScriptId.get(sc.id);
              const matchedInPool = sc.scenes.filter(
                (r) => r.matchedVideoId && overview.videoMap.has(r.matchedVideoId),
              );
              const uniqueFiles = new Set(matchedInPool.map((r) => r.matchedVideoId));
              const confirmed = sc.scenes.filter((r) => r.confirmedForEdit).length;

              return (
                <div key={sc.id}>
                  <div className="flex flex-wrap items-center justify-between gap-4 py-4 hover:bg-white/[0.02] px-2.5 rounded-xl transition-colors">
                    <button
                      type="button"
                      onClick={() => setExpandedScriptId(isExpanded ? null : sc.id)}
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span className="text-xs font-semibold text-amber-300 tabular-nums shrink-0">
                        KB{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate text-[13px] font-medium text-slate-100">
                        {sc.title}
                      </span>
                      {bucket && (
                        <span className="hidden lg:inline truncate max-w-[180px] text-[11px] text-slate-500">
                          / {bucket.folderName}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-5 shrink-0">
                      <div
                        className="flex items-center gap-1"
                        title={`${matchedInPool.length}/${sc.scenes.length} cảnh có source`}
                      >
                        {sc.scenes.slice(0, 12).map((row) => {
                          const inPool = Boolean(row.matchedVideoId && overview.videoMap.has(row.matchedVideoId));
                          const inHiddenArchive = Boolean(row.matchedVideoId && !inPool);
                          const color = row.confirmedForEdit
                            ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.45)]'
                            : inPool
                              ? 'bg-amber-300/90'
                              : inHiddenArchive
                                ? 'bg-indigo-400/75'
                                : 'bg-white/12';
                          return <span key={row.id} className={`h-1.5 w-3 rounded-full ${color}`} />;
                        })}
                        {sc.scenes.length > 12 && (
                          <span className="text-[10px] text-slate-500 tabular-nums">
                            +{sc.scenes.length - 12}
                          </span>
                        )}
                      </div>

                      <span className="w-12 text-right text-xs font-medium tabular-nums text-amber-200">
                        {matchedInPool.length}/{sc.scenes.length}
                      </span>
                      <span className="hidden sm:inline w-14 text-right text-xs tabular-nums text-slate-400">
                        {uniqueFiles.size} file
                      </span>
                      <span className="hidden md:inline w-16 text-right text-xs font-medium tabular-nums text-emerald-300">
                        {confirmed}/{sc.scenes.length} chốt
                      </span>

                      <button
                        type="button"
                        onClick={() => onNavigateToReview(sc.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 hover:text-emerald-200 whitespace-nowrap transition-colors"
                      >
                        <span>Xuất</span>
                        <ArrowRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mb-3 ml-8 border-l border-amber-200/[0.1] pl-5 py-2 space-y-2">
                      {sc.scenes.map((row, rIdx) => {
                        const vid = row.matchedVideoId
                          ? overview.videoMap.get(row.matchedVideoId)
                          : undefined;
                        const seg =
                          vid && row.matchedSegmentId
                            ? vid.segments.find((s) => s.id === row.matchedSegmentId)
                            : undefined;
                        return (
                          <div
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2.5 text-slate-300">
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                C{row.sceneNumber || rIdx + 1}
                              </span>
                              <span className="truncate">{row.location || row.visualShot}</span>
                            </div>
                            {vid ? (
                              <button
                                type="button"
                                onClick={() => onOpenVideo(vid.id, seg?.id)}
                                className="inline-flex items-center gap-1.5 text-[11px] text-amber-200 hover:text-amber-100 transition-colors"
                              >
                                <Film className="h-3 w-3 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                                <span className="max-w-[220px] truncate">{vid.filename}</span>
                                {seg && (
                                  <span className="text-slate-400 tabular-nums">
                                    [{seg.startTimecode}–{seg.endTimecode}]
                                  </span>
                                )}
                              </button>
                            ) : row.matchedVideoId ? (
                              <span className="text-[11px] text-indigo-300">
                                Kho 1.000 (đang tắt)
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">Chưa gắn</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
