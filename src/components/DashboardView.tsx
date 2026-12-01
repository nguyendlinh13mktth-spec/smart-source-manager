import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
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
  onNavigateToLibrary,
  onOpenVideo,
  onRunBatchShowcase,
  onNavigateToReview,
  onNavigateToScripts,
}: DashboardViewProps) {
  const [expandedScriptId, setExpandedScriptId] = useState<string | null>(null);

  const overview = useMemo(() => {
    const videoMap = new Map(videos.map((v) => [v.id, v]));
    const plan = buildFolderDistributionPlan(scripts, videos, true);
    const matchedBuckets = plan.buckets.filter((b) => b.id.startsWith('ufb_script_'));
    const unusedBuckets = plan.buckets.filter((b) => !b.id.startsWith('ufb_script_'));
    const bucketByScriptId = new Map(
      matchedBuckets.map((b) => [b.id.replace(/^ufb_script_/, ''), b]),
    );

    const usedVideoIds = new Set<string>();
    let totalConfirmedAll = 0;

    for (const sc of scripts) {
      for (const row of sc.scenes) {
        if (row.confirmedForEdit) totalConfirmedAll += 1;
        if (row.matchedVideoId && videoMap.has(row.matchedVideoId)) {
          usedVideoIds.add(row.matchedVideoId);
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
      totalConfirmedAll,
    };
  }, [scripts, videos]);

  // SVG Donut geometry (r = 42, circumference = 263.89)
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const usedDash = (overview.usedPct / 100) * circumference;

  return (
    <div className="space-y-10">
      {/* Phần đầu editorial thoáng trực tiếp trên nền đêm đèn lồng */}
      <section className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-display text-3xl lg:text-4xl font-medium tracking-[0.015em] text-amber-50">
              Tổng quan Kịch bản &amp; Nguồn Video
            </h2>
            <p className="text-xs leading-relaxed text-slate-400">
              Toàn cảnh phân bổ source vào kịch bản và cấu trúc thư mục sẵn sàng dựng phim
            </p>
          </div>

          {videos.some((v) => v.segments.length > 0) && (
            <button
              type="button"
              onClick={onRunBatchShowcase}
              className="lux-btn-ghost inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Layers className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <span>Chạy lô</span>
            </button>
          )}
        </div>

        {/* 4 khối số liệu editorial: Số lớn nổi bật trên nền, nhãn rõ nét căn giữa cân đối */}
        <div className="grid grid-cols-2 gap-8 border-y border-white/[0.08] py-8 lg:py-9 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-white/[0.07]">
          <div className="flex flex-col items-center justify-center text-center sm:px-6">
            <div className="font-display text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight text-amber-50 tabular-nums leading-none drop-shadow-[0_2px_18px_rgba(253,230,138,0.16)]">
              {scripts.length}
            </div>
            <div className="mt-3.5 flex items-center justify-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
              <span>Kịch bản</span>
              <span className="text-slate-600" aria-hidden="true">/</span>
              <span className="text-amber-200/90 tabular-nums whitespace-nowrap">
                {totalScriptScenesCount} cảnh
              </span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center text-center sm:px-6">
            <div className="font-display text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight text-amber-200 tabular-nums leading-none drop-shadow-[0_2px_20px_rgba(251,191,36,0.22)]">
              {videos.length.toLocaleString('vi-VN')}
            </div>
            <div className="mt-3.5 flex items-center justify-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400">
              <span>Tổng Source</span>
              <span className="text-slate-600" aria-hidden="true">/</span>
              <span className="text-amber-200/90 tabular-nums whitespace-nowrap">
                {overview.plan.buckets.length} folder
              </span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center text-center sm:px-6">
            <div className="font-display text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight text-amber-300 tabular-nums leading-none drop-shadow-[0_2px_22px_rgba(245,158,11,0.26)]">
              {matchedScriptScenesCount}
              <span className="text-2xl lg:text-3xl font-medium text-slate-400/75">/{totalScriptScenesCount}</span>
            </div>
            <div className="mt-3.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-300">
              Đã khớp Cảnh
            </div>
          </div>

          <div className="flex flex-col items-center justify-center text-center sm:px-6">
            <div className="flex items-center justify-center gap-3 font-display text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight text-amber-100 tabular-nums leading-none drop-shadow-[0_2px_18px_rgba(253,230,138,0.18)]">
              <span>
                {overview.totalConfirmedAll}
                <span className="text-2xl lg:text-3xl font-medium text-slate-400/75">/{totalScriptScenesCount}</span>
              </span>
              {overview.totalConfirmedAll > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
              )}
            </div>
            <div className="mt-3.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-300">
              Đã chốt Edit
            </div>
          </div>
        </div>

        {videos.length === 0 && scripts.length === 0 && (
          <div className="lux-glass-subtle flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4 text-xs">
            <div className="space-y-1">
              <div className="font-medium text-amber-100">Kho làm việc đang trống — sẵn sàng nạp dữ liệu thật</div>
              <p className="text-slate-400">
                Bắt đầu từ Bước 01 để nhập kịch bản (Google Sheets / bảng CSV), sau đó qua Bước 02 để cấp quyền chọn thư mục source trên máy.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateToScripts()}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
              >
                <span>01 · Nhập Kịch bản</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateToLibrary()}
                className="lux-btn-ghost rounded-xl px-4 py-2 text-xs font-medium"
              >
                02 · Nguồn &amp; Chia
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Khối trực quan chính: Donut Tỷ lệ & Phân nhóm Thư mục dư */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-center">
          {/* Cột trái: Donut Chart phát sáng ấm */}
          <div className="flex flex-col sm:flex-row items-center gap-8 lg:col-span-5 lg:border-r lg:border-white/[0.06] lg:pr-8">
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
                  strokeWidth="6.5"
                />
                {videos.length > 0 && (
                  <>
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke="rgba(255, 255, 255, 0.14)"
                      strokeWidth="6.5"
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
                      strokeWidth="6.5"
                      strokeDasharray={`${usedDash} ${circumference}`}
                      strokeDashoffset={0}
                      strokeLinecap="round"
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-2xl font-medium text-amber-50 tabular-nums">
                  {videos.length.toLocaleString('vi-VN')}
                </span>
                <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">source</span>
              </div>
            </div>

            <div className="space-y-4 text-xs w-full sm:w-auto">
              <div className="flex items-center justify-between sm:justify-start gap-5">
                <span className="inline-flex items-center gap-2.5 text-slate-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.65)]" aria-hidden="true" />
                  Vào Kịch bản
                </span>
                <span className="font-semibold text-amber-200 tabular-nums whitespace-nowrap">
                  {overview.usedCount.toLocaleString('vi-VN')} ({overview.usedPct}%)
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-5">
                <span className="inline-flex items-center gap-2.5 text-slate-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/30" aria-hidden="true" />
                  Source dư
                </span>
                <span className="font-medium text-slate-300 tabular-nums whitespace-nowrap">
                  {overview.unusedCount.toLocaleString('vi-VN')} ({overview.unusedPct}%)
                </span>
              </div>
            </div>
          </div>

          {/* Cột phải: Phân bổ các Thư mục Source dư */}
          <div className="space-y-5 lg:col-span-7">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-xl font-medium tracking-[0.015em] text-amber-50">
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

            {videos.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Chưa có video nguồn nào được liên kết từ máy.
              </div>
            ) : overview.unusedBuckets.length === 0 ? (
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
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
                          <span className="truncate font-medium">{bucket.folderName}</span>
                          <span className="hidden sm:inline truncate text-[11px] text-slate-500">
                            — {bucket.reusableFor}
                          </span>
                        </button>
                        <span className="shrink-0 font-medium text-amber-200 tabular-nums whitespace-nowrap">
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

      {/* Danh sách Tiến độ từng Kịch bản — CSS Grid thẳng hàng, không cắt cụt tiêu đề */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
          <div className="flex flex-wrap items-center gap-6">
            <h3 className="font-display text-xl lg:text-2xl font-medium tracking-[0.015em] text-amber-50">
              Tiến độ Kịch bản{' '}
              <span className="font-body text-base font-normal text-amber-200/75 tabular-nums">
                ({scripts.length})
              </span>
            </h3>
            <div className="hidden sm:flex items-center gap-5 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-2">
                <span className="h-1 w-4 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.5)]" aria-hidden="true" />
                Đã chốt
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1 w-4 rounded-full bg-amber-200/50" aria-hidden="true" />
                Đã khớp
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1 w-4 rounded-full bg-white/[0.12]" aria-hidden="true" />
                Thiếu
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateToScripts()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200 hover:text-amber-100 whitespace-nowrap transition-colors"
          >
            <span>Quản lý Kịch bản</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {scripts.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-4 py-8 text-xs text-slate-400">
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
          <div className="divide-y divide-white/[0.06]">
            {scripts.map((sc, idx) => {
              const isExpanded = expandedScriptId === sc.id;
              const bucket = overview.bucketByScriptId.get(sc.id);
              const matchedInPool = sc.scenes.filter(
                (r) => r.matchedVideoId && overview.videoMap.has(r.matchedVideoId),
              );
              const confirmed = sc.scenes.filter((r) => r.confirmedForEdit).length;
              const isFullyConfirmed = confirmed === sc.scenes.length && sc.scenes.length > 0;

              return (
                <div key={sc.id}>
                  <div className="grid grid-cols-1 gap-3 py-4 px-2 rounded-xl hover:bg-white/[0.02] transition-colors lg:grid-cols-[70px_1fr_140px_72px_64px] lg:items-center lg:gap-4">
                    {/* Col 1: KB code + expand toggle */}
                    <button
                      type="button"
                      onClick={() => setExpandedScriptId(isExpanded ? null : sc.id)}
                      className="flex items-center gap-2 text-left"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span className="text-xs font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                        KB{String(idx + 1).padStart(2, '0')}
                      </span>
                    </button>

                    {/* Col 2: Full readable Title (clean 2-line wrap, never awkwardly cut mid-word) */}
                    <button
                      type="button"
                      onClick={() => setExpandedScriptId(isExpanded ? null : sc.id)}
                      className="min-w-0 text-left space-y-0.5"
                    >
                      <div className="text-[13px] font-medium leading-snug text-slate-100 hover:text-amber-100 transition-colors">
                        {sc.title}
                      </div>
                      {bucket && (
                        <div className="text-[11px] text-slate-500">
                          {bucket.folderName}
                        </div>
                      )}
                    </button>

                    {/* Col 3: Ultra-thin (h-1) segmented champagne-gold progress track */}
                    <div
                      className="flex h-1 w-full max-w-[160px] items-center gap-[2px] overflow-hidden rounded-full"
                      title={`${matchedInPool.length}/${sc.scenes.length} khớp · ${confirmed}/${sc.scenes.length} chốt`}
                    >
                      {sc.scenes.map((row) => {
                        const inPool = Boolean(row.matchedVideoId && overview.videoMap.has(row.matchedVideoId));
                        const segClass = row.confirmedForEdit
                          ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.55)]'
                          : inPool
                            ? 'bg-amber-200/50'
                            : 'bg-white/[0.10]';
                        return <span key={row.id} className={`h-full flex-1 rounded-full ${segClass}`} />;
                      })}
                    </div>

                    {/* Col 4: Matched ratio + tiny 6px status dot when fully confirmed */}
                    <div className="flex items-center gap-1.5 text-xs font-medium tabular-nums text-amber-200 lg:justify-end whitespace-nowrap">
                      {isFullyConfirmed && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {matchedInPool.length}/{sc.scenes.length}
                      </span>
                      <span className="text-[11px] font-normal text-slate-500 lg:hidden">khớp</span>
                    </div>

                    {/* Col 5: Action */}
                    <div className="flex lg:justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigateToReview(sc.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-amber-200 hover:text-amber-100 whitespace-nowrap transition-colors"
                      >
                        <span>Xuất</span>
                        <ArrowRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mb-4 ml-6 border-l border-white/[0.08] pl-5 py-2 space-y-2.5">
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
                            className="flex flex-wrap items-center justify-between gap-3 py-1 text-xs"
                          >
                            <div className="flex min-w-0 flex-1 items-baseline gap-2.5 text-slate-300">
                              <span className="text-[11px] font-medium text-amber-200/80 tabular-nums shrink-0">
                                C{row.sceneNumber || rIdx + 1}
                              </span>
                              <span className="leading-snug">{row.location || row.visualShot}</span>
                            </div>
                            {vid ? (
                              <button
                                type="button"
                                onClick={() => onOpenVideo(vid.id, seg?.id)}
                                className="inline-flex items-center gap-2 text-[11px] text-amber-200 hover:text-amber-100 transition-colors shrink-0"
                              >
                                <Film className="h-3 w-3 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                                <span className="max-w-[240px] truncate">{vid.filename}</span>
                                {seg && (
                                  <span className="text-slate-400 tabular-nums">
                                    [{seg.startTimecode}–{seg.endTimecode}]
                                  </span>
                                )}
                              </button>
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
