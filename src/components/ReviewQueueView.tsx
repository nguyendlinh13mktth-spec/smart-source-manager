import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Film,
  FolderOpen,
  Play,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ReviewStatus,
  SceneSegment,
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { formatTimecode } from '../types/media';
import { generateCutListCsv, sanitizeAsciiSlug, triggerTextOrBlobDownload } from '../utils/editPackageExporter';
import { REVIEW_STATUS_LABELS } from '../utils/libraryMetrics';
import { formatScriptGroupSheetName } from '../utils/scriptSourceLabel';
import { EditPackageModal } from './EditPackageModal';
import { MediaThumbnail } from './MediaThumbnail';
import { StatusText } from './StatusText';

interface ReviewQueueViewProps {
  videos: VideoAsset[];
  scripts: VideoScriptProject[];
  selectedScriptId: string | null;
  onSelectScript: (id: string) => void;
  onUpdateScript: (scriptId: string, patch: Partial<VideoScriptProject>) => Promise<void>;
  onUpdateStatus: (videoId: string, status: ReviewStatus) => Promise<void>;
  onApproveAllSegments: (video: VideoAsset) => Promise<void>;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onNavigateToLibrary?: () => void;
}

const QUEUE_TABS: Array<{ key: ReviewStatus | 'all'; label: string }> = [
  { key: 'needs_review', label: 'Cần duyệt' },
  { key: 'analyzed', label: 'Đã phân tích (Chờ duyệt)' },
  { key: 'pending_analysis', label: 'Chờ phân tích' },
  { key: 'approved', label: 'Đã duyệt' },
  { key: 'rejected', label: 'Từ chối' },
];

const SOURCE_TYPE_LABELS: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Link Sheets / Drive',
  'pasted-table': 'Dán bảng trực tiếp',
  'csv-upload': 'Tải tệp CSV/TSV',
  'sample-template': 'Kịch bản mẫu',
};

export function ReviewQueueView({
  videos,
  scripts,
  selectedScriptId,
  onSelectScript,
  onUpdateScript,
  onUpdateStatus,
  onApproveAllSegments,
  onOpenVideo,
  onNavigateToLibrary,
}: ReviewQueueViewProps) {
  const counts = useMemo(() => {
    const map: Record<ReviewStatus, number> = {
      pending_analysis: 0,
      analyzed: 0,
      needs_review: 0,
      approved: 0,
      rejected: 0,
    };
    for (const v of videos) {
      map[v.reviewStatus] += 1;
    }
    return map;
  }, [videos]);

  const [stepSection, setStepSection] = useState<'review_clips' | 'finalize_export'>(() =>
    scripts.length > 0 ? 'finalize_export' : 'review_clips',
  );
  const [activeTab, setActiveTab] = useState<ReviewStatus | 'all'>('needs_review');
  const [viewScope, setViewScope] = useState<'single' | 'all'>('single');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [pickerTarget, setPickerTarget] = useState<{ scriptId: string; sceneId: string } | null>(
    null,
  );
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState('all');
  const [exportScriptId, setExportScriptId] = useState<string | null>(null);
  const [isBulkConfirming, setIsBulkConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeScript = useMemo(() => {
    if (scripts.length === 0) return null;
    return scripts.find((s) => s.id === selectedScriptId) ?? scripts[0];
  }, [scripts, selectedScriptId]);

  const exportModalScript = useMemo(() => {
    if (!exportScriptId) return null;
    return scripts.find((s) => s.id === exportScriptId) ?? activeScript;
  }, [exportScriptId, scripts, activeScript]);

  const scriptsByLinkGroup = useMemo(() => {
    const groups: Array<{
      key: string;
      sheetName: string;
      label: string;
      sourceUrl?: string;
      items: Array<{ script: VideoScriptProject; globalIndex: number }>;
    }> = [];
    const map = new Map<string, number>();

    scripts.forEach((sc, idx) => {
      const key = sc.sourceUrl ? `url::${sc.sourceUrl}` : `origin::${sc.sourceType}`;
      const existingIdx = map.get(key);
      if (existingIdx !== undefined) {
        groups[existingIdx].items.push({ script: sc, globalIndex: idx });
      } else {
        map.set(key, groups.length);
        groups.push({
          key,
          sheetName: formatScriptGroupSheetName(sc.sourceUrl, sc.sourceType),
          label: sc.sourceUrl || SOURCE_TYPE_LABELS[sc.sourceType],
          sourceUrl: sc.sourceUrl,
          items: [{ script: sc, globalIndex: idx }],
        });
      }
    });
    return groups;
  }, [scripts]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const sc of scripts) {
      for (const scene of sc.scenes) {
        nextDrafts[scene.id] = scene.editorNote ?? '';
      }
    }
    setNoteDrafts(nextDrafts);
  }, [scripts]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  const queueItems = useMemo(() => {
    return videos.filter((v) =>
      activeTab === 'all' ? true : v.reviewStatus === activeTab,
    );
  }, [videos, activeTab]);

  const pickerScene = useMemo(() => {
    if (!pickerTarget) return null;
    const sc = scripts.find((s) => s.id === pickerTarget.scriptId);
    return sc?.scenes.find((s) => s.id === pickerTarget.sceneId) ?? null;
  }, [scripts, pickerTarget]);

  const pickerCategories = useMemo(() => {
    const set = new Set<string>();
    for (const v of videos) {
      if (v.videoAnalysis?.mainCategory) set.add(v.videoAnalysis.mainCategory);
    }
    return Array.from(set);
  }, [videos]);

  const filteredPickerVideos = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return videos
      .filter((v) => !v.isScaleArchive || q.length > 0)
      .filter((v) => {
        if (pickerCategory !== 'all' && v.videoAnalysis?.mainCategory !== pickerCategory) {
          return false;
        }
        if (!q) return true;
        const hay = [
          v.filename,
          v.relativePath,
          v.localDiskPath,
          v.videoAnalysis?.overallDescription,
          v.videoAnalysis?.mainCategory,
          ...(v.videoAnalysis?.productsAppearing ?? []),
          ...(v.videoAnalysis?.tags ?? []),
          ...v.segments.flatMap((s) => [s.title, s.visualDescription, s.mainAction, ...s.tags]),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [videos, pickerQuery, pickerCategory]);

  const totalOverviewStats = useMemo(() => {
    let totalScenes = 0;
    let totalMatched = 0;
    let totalConfirmed = 0;
    for (const sc of scripts) {
      totalScenes += sc.scenes.length;
      for (const row of sc.scenes) {
        if (row.matchedVideoId && videoMap.has(row.matchedVideoId)) totalMatched += 1;
        if (row.confirmedForEdit) totalConfirmed += 1;
      }
    }
    return { totalScenes, totalMatched, totalConfirmed };
  }, [scripts, videoMap]);

  const activeScriptMatchedCount = useMemo(() => {
    if (!activeScript) return 0;
    return activeScript.scenes.filter((s) => s.matchedVideoId && videoMap.has(s.matchedVideoId)).length;
  }, [activeScript, videoMap]);

  const patchScene = async (
    scriptId: string,
    sceneId: string,
    patch: Partial<ScriptSceneRow>,
  ) => {
    const targetScript = scripts.find((s) => s.id === scriptId);
    if (!targetScript) return;
    const nextScenes = targetScript.scenes.map((s) =>
      s.id === sceneId ? { ...s, ...patch } : s,
    );
    await onUpdateScript(targetScript.id, { scenes: nextScenes });
  };

  const handleConfirmMatchedScenesForScript = async (targetScript: VideoScriptProject) => {
    const nextScenes = targetScript.scenes.map((s) =>
      s.matchedVideoId && videoMap.has(s.matchedVideoId)
        ? { ...s, confirmedForEdit: true }
        : s,
    );
    await onUpdateScript(targetScript.id, {
      scenes: nextScenes,
      approvalStatus: 'ĐÃ DUYỆT',
    });
    setNotice(
      `Đã chốt toàn bộ cảnh có Source cho "${targetScript.title}". Bạn có thể bấm "Xuất gói Dựng" ngay bên cạnh.`,
    );
  };

  const handleConfirmAllScriptsMatched = async () => {
    if (scripts.length === 0) return;
    setIsBulkConfirming(true);
    try {
      let confirmedCount = 0;
      for (const sc of scripts) {
        const hasAnyMatched = sc.scenes.some(
          (s) => s.matchedVideoId && videoMap.has(s.matchedVideoId),
        );
        if (!hasAnyMatched) continue;
        const nextScenes = sc.scenes.map((s) =>
          s.matchedVideoId && videoMap.has(s.matchedVideoId)
            ? { ...s, confirmedForEdit: true }
            : s,
        );
        await onUpdateScript(sc.id, {
          scenes: nextScenes,
          approvalStatus: 'ĐÃ DUYỆT',
        });
        confirmedCount += 1;
      }
      setNotice(`Đã chốt Edit hàng loạt cho ${confirmedCount}/${scripts.length} kịch bản có Source.`);
    } finally {
      setIsBulkConfirming(false);
    }
  };

  const handleSelectPickerAsset = async (video: VideoAsset, segment?: SceneSegment) => {
    if (!pickerTarget || !pickerScene) return;
    await patchScene(pickerTarget.scriptId, pickerTarget.sceneId, {
      matchedVideoId: video.id,
      matchedSegmentId: segment?.id,
      matchConfidence: 1,
      matchReason: segment
        ? `Biên tập viên chọn phân cảnh ${segment.startTimecode}–${segment.endTimecode} (${segment.title})`
        : `Biên tập viên chọn thủ công tệp ${video.filename}`,
    });
    setPickerTarget(null);
    setPickerQuery('');
  };

  const handleExportCsv = (targetScript: VideoScriptProject) => {
    const csv = generateCutListCsv(targetScript, videos);
    const slug = sanitizeAsciiSlug(targetScript.title, 42);
    triggerTextOrBlobDownload(`${slug}_cut_list.csv`, csv, 'text/csv;charset=utf-8;');
    setNotice(`Đã tải bảng cắt cảnh ${slug}_cut_list.csv.`);
  };

  return (
    <div className="space-y-8">
      {/* Thanh chuyển 2 chế độ của Bước 03 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-amber-200/[0.1] bg-[#060813]/70 backdrop-blur-md p-1">
          <button
            type="button"
            onClick={() => setStepSection('finalize_export')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
              stepSection === 'finalize_export'
                ? 'lux-btn-emerald'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Archive className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Chốt &amp; Xuất Gói Dựng ({scripts.length} KB)</span>
          </button>

          <button
            type="button"
            onClick={() => setStepSection('review_clips')}
            className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
              stepSection === 'review_clips'
                ? 'lux-btn-gold'
                : 'text-slate-400 hover:text-amber-100'
            }`}
          >
            Kiểm duyệt Clip lẻ ({counts.needs_review})
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-950/30 backdrop-blur-xl px-5 py-3 text-xs text-emerald-100">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" strokeWidth={1.5} aria-hidden="true" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-300/80 hover:text-white"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {stepSection === 'review_clips' ? (
        <>
          {/* Thanh tab trạng thái clip */}
          <div className="lux-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-amber-200/[0.08] bg-[#060813]/70 p-1">
              {QUEUE_TABS.map((tab) => {
                const count = tab.key === 'all' ? videos.length : counts[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap tabular-nums ${
                      activeTab === tab.key
                        ? 'bg-white/[0.1] text-amber-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label} ({count})
                  </button>
                );
              })}
            </div>

            {scripts.length > 0 && (
              <button
                type="button"
                onClick={() => setStepSection('finalize_export')}
                className="lux-btn-emerald inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
              >
                <span>Xong duyệt clip → Chốt &amp; Xuất</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Danh sách clip cần duyệt */}
          {queueItems.length === 0 ? (
            <div className="lux-glass rounded-2xl py-16 text-center space-y-3.5">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-300" strokeWidth={1.5} aria-hidden="true" />
              <div className="font-display text-xl font-semibold text-amber-50">
                Không có video nào ở mục &quot;{activeTab === 'all' ? 'Tất cả' : REVIEW_STATUS_LABELS[activeTab]}&quot;
              </div>
              <p className="text-xs text-slate-400">
                Nếu đã duyệt xong clip, hãy chuyển sang tab Chốt &amp; Xuất Gói Dựng ngay bên trên.
              </p>
              {scripts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStepSection('finalize_export')}
                  className="lux-btn-emerald inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
                >
                  <span>Chốt &amp; Xuất Gói Dựng ngay</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {queueItems.slice(0, 40).map((video) => (
                <article
                  key={video.id}
                  className="lux-glass rounded-2xl p-6 space-y-4"
                >
                  <div className="flex flex-col gap-6 md:flex-row md:items-start">
                    <div className="w-full shrink-0 md:w-60">
                      <MediaThumbnail
                        src={video.thumbnailUrl}
                        alt={video.filename}
                        durationSec={video.metadata.durationSec}
                        origin={video.origin}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenVideo(video.id)}
                            className="text-sm font-semibold text-amber-50 hover:text-amber-200 transition-colors"
                          >
                            {video.filename}
                          </button>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <StatusText status={video.reviewStatus} compact />
                        </div>

                        {video.videoAnalysis && (
                          <span className="text-xs text-slate-400 tabular-nums">
                            Độ tin cậy {Math.round(video.videoAnalysis.confidenceScore * 100)}%
                          </span>
                        )}
                      </div>

                      <p className="text-xs leading-relaxed text-slate-300">
                        {video.videoAnalysis?.overallDescription || 'Đang chờ AI phân loại.'}
                      </p>

                      {video.videoAnalysis && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <span>Danh mục: {video.videoAnalysis.mainCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Sản phẩm: {video.videoAnalysis.productsAppearing.join(', ') || 'Unknown'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {video.segments.length} phân cảnh ({formatTimecode(video.metadata.durationSec)})
                          </span>
                        </div>
                      )}

                      {video.segments.length > 0 && (
                        <div className="divide-y divide-amber-200/[0.06] border-t border-amber-200/[0.08] pt-2">
                          {video.segments.slice(0, 4).map((seg) => (
                            <div
                              key={seg.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-medium text-amber-300 tabular-nums">
                                  {seg.startTimecode}–{seg.endTimecode}
                                </span>
                                <span className="mx-2 text-slate-600">·</span>
                                <span className="text-slate-200">{seg.mainAction}</span>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <StatusText status={seg.reviewStatus} compact />
                                <button
                                  type="button"
                                  onClick={() => onOpenVideo(video.id, seg.id)}
                                  className="text-amber-200 hover:text-amber-100"
                                >
                                  Sửa
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-row flex-wrap gap-2 md:flex-col">
                      <button
                        type="button"
                        onClick={() => onApproveAllSegments(video)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-400/[0.1] px-3.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-400/[0.18] whitespace-nowrap transition-colors"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>Duyệt tất cả</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(video.id, 'needs_review')}
                        className="lux-btn-ghost inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium text-amber-200 whitespace-nowrap"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>Cần duyệt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(video.id, 'rejected')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/[0.08] px-3.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/[0.16] whitespace-nowrap transition-colors"
                      >
                        <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>Từ chối</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenVideo(video.id)}
                        className="lux-btn-ghost inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
                      >
                        <span>Mở kiểm tra</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : activeScript ? (
        /* CHỐT SOURCE THEO KỊCH BẢN & XUẤT GÓI DỰNG */
        <div className="space-y-8">
          <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-200/[0.08] pb-5">
              <div className="flex flex-wrap items-center gap-4 min-w-0">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-300" strokeWidth={1.5} aria-hidden="true" />
                  <h2 className="font-display text-2xl font-semibold text-amber-50">
                    <span className="font-body text-xl tabular-nums">{scripts.length}</span> Kịch bản ·{' '}
                    <span className="font-body text-xl tabular-nums">{totalOverviewStats.totalScenes}</span> cảnh
                  </h2>
                </div>

                <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  Khớp{' '}
                  <span className="font-semibold text-amber-200">
                    {totalOverviewStats.totalMatched}/{totalOverviewStats.totalScenes}
                  </span>
                  {' · '}
                  Chốt{' '}
                  <span className="font-semibold text-emerald-300">
                    {totalOverviewStats.totalConfirmed}/{totalOverviewStats.totalScenes}
                  </span>
                </span>

                {scripts.length > 1 && (
                  <div className="inline-flex rounded-xl border border-amber-200/[0.1] bg-[#060813]/70 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setViewScope('single')}
                      className={`rounded-lg px-3 py-1 font-medium whitespace-nowrap transition-all ${
                        viewScope === 'single'
                          ? 'lux-btn-emerald'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Xem 1 KB
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewScope('all')}
                      className={`rounded-lg px-3 py-1 font-medium whitespace-nowrap transition-all ${
                        viewScope === 'all'
                          ? 'lux-btn-emerald'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Tất cả ({scripts.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {scripts.length > 1 && (
                  <button
                    type="button"
                    disabled={isBulkConfirming || totalOverviewStats.totalMatched === 0}
                    onClick={() => void handleConfirmAllScriptsMatched()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-400/[0.1] px-3.5 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-400/[0.18] disabled:opacity-50 whitespace-nowrap transition-colors"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {isBulkConfirming ? 'Đang chốt...' : `Chốt tất cả (${scripts.length})`}
                    </span>
                  </button>
                )}

                {viewScope === 'single' && (
                  <button
                    type="button"
                    disabled={activeScriptMatchedCount === 0}
                    onClick={() => void handleConfirmMatchedScenesForScript(activeScript)}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-amber-200 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Chốt KB này</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setExportScriptId(activeScript.id)}
                  className="lux-btn-emerald inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                >
                  <Archive className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Xuất gói Dựng (XML · Folder 0 MB)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExportCsv(activeScript)}
                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>.CSV</span>
                </button>
              </div>
            </div>

            {/* Nhóm theo từng Sheet — ẩn link URL dài thô */}
            <div className="space-y-5">
              {scriptsByLinkGroup.map((group) => (
                <div key={group.key} className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-medium text-emerald-300 truncate">
                        {group.sheetName}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        · {group.items.length} kịch bản
                      </span>
                    </div>
                    {group.sourceUrl && (
                      <a
                        href={group.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-200 shrink-0 transition-colors"
                      >
                        <span>Mở Sheet</span>
                        <ExternalLink className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {group.items.map(({ script: sc, globalIndex }) => {
                      const isSelected = sc.id === activeScript.id;
                      const matchedCount = sc.scenes.filter(
                        (r) => r.matchedVideoId && videoMap.has(r.matchedVideoId),
                      ).length;
                      const confirmedCount = sc.scenes.filter((r) => r.confirmedForEdit).length;
                      const dur = sc.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0);

                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => {
                            onSelectScript(sc.id);
                            setViewScope('single');
                          }}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all duration-200 ${
                            isSelected && viewScope === 'single'
                              ? 'border-emerald-400/50 bg-emerald-400/[0.09] shadow-[inset_0_1px_0_0_rgba(167,243,208,0.16)]'
                              : 'border-amber-200/[0.07] bg-white/[0.02] hover:border-amber-200/[0.18] hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-semibold text-emerald-300 tabular-nums shrink-0">
                                KB{String(globalIndex + 1).padStart(2, '0')}
                              </span>
                              <span className="truncate text-xs font-medium text-slate-100">
                                {sc.title}
                              </span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                              {sc.scenes.length} cảnh · {dur}s ·{' '}
                              <span className="text-amber-200">
                                {matchedCount}/{sc.scenes.length} khớp
                              </span>{' '}
                              ·{' '}
                              <span
                                className={
                                  confirmedCount === sc.scenes.length && sc.scenes.length > 0
                                    ? 'text-emerald-300'
                                    : 'text-slate-400'
                                }
                              >
                                {confirmedCount} chốt
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {(viewScope === 'all' ? scripts : [activeScript]).map((scriptItem, sIdx) => {
            const globalIdx = scripts.findIndex((x) => x.id === scriptItem.id);
            const itemMatched = scriptItem.scenes.filter(
              (r) => r.matchedVideoId && videoMap.has(r.matchedVideoId),
            ).length;
            const itemConfirmed = scriptItem.scenes.filter((r) => r.confirmedForEdit).length;

            return (
              <section key={scriptItem.id} className="space-y-5">
                {viewScope === 'all' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/[0.08] pb-3 pt-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                        KB{String((globalIdx >= 0 ? globalIdx : sIdx) + 1).padStart(2, '0')}
                      </span>
                      <h3 className="font-display truncate text-xl font-semibold text-amber-50">
                        {scriptItem.title}
                      </h3>
                      <span className="text-xs text-slate-400 tabular-nums shrink-0">
                        {itemMatched}/{scriptItem.scenes.length} khớp · {itemConfirmed} chốt
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={itemMatched === 0}
                        onClick={() => void handleConfirmMatchedScenesForScript(scriptItem)}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/35 bg-emerald-400/[0.1] px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-400/[0.18] disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                        <span>Chốt hết KB</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectScript(scriptItem.id);
                          setExportScriptId(scriptItem.id);
                        }}
                        className="lux-btn-emerald inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] whitespace-nowrap"
                      >
                        <Archive className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>Xuất gói</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCsv(scriptItem)}
                        className="lux-btn-ghost inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] whitespace-nowrap"
                      >
                        <Download className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                        <span>.CSV</span>
                      </button>
                    </div>
                  </div>
                )}

                {scriptItem.scenes.map((scene) => {
                  const matchedVideo = scene.matchedVideoId
                    ? videoMap.get(scene.matchedVideoId)
                    : undefined;
                  const matchedSegment =
                    matchedVideo && scene.matchedSegmentId
                      ? matchedVideo.segments.find((s) => s.id === scene.matchedSegmentId)
                      : undefined;

                  return (
                    <article
                      key={scene.id}
                      className={`lux-glass rounded-2xl p-6 lg:p-7 transition-all duration-200 ${
                        scene.confirmedForEdit
                          ? 'border-emerald-400/35'
                          : 'hover:border-amber-200/[0.16]'
                      }`}
                    >
                      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                        <div className="space-y-3.5 xl:col-span-6">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/[0.07] pb-3.5">
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <span className="font-semibold text-amber-300 tabular-nums">
                                Cảnh {scene.sceneNumber}
                              </span>
                              {scene.timeRange && (
                                <span className="text-slate-300 tabular-nums">
                                  {scene.timeRange}
                                  {scene.durationTargetSec > 0
                                    ? ` (${scene.durationTargetSec}s)`
                                    : ''}
                                </span>
                              )}
                              {scene.location && (
                                <span className="font-medium text-slate-100">{scene.location}</span>
                              )}
                            </div>
                            {scene.refCode && (
                              <span className="text-[11px] font-medium text-indigo-300 tabular-nums">
                                {scene.refCode}
                              </span>
                            )}
                          </div>

                          <p className="text-xs leading-relaxed text-slate-100">
                            {scene.visualShot || 'Chưa ghi mô tả cảnh quay.'}
                          </p>
                          {scene.dialogue && (
                            <p className="text-[11px] leading-relaxed text-slate-400">
                              <span className="font-medium text-slate-500">Thoại: </span>
                              {scene.dialogue}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col justify-between gap-4 xl:col-span-6 xl:border-l xl:border-amber-200/[0.08] xl:pl-6">
                          {matchedVideo ? (
                            <div className="space-y-3">
                              <div className="flex items-start gap-4">
                                <div className="w-36 shrink-0">
                                  <MediaThumbnail
                                    src={matchedSegment?.thumbnailUrl ?? matchedVideo.thumbnailUrl}
                                    alt={matchedVideo.filename}
                                    durationSec={
                                      matchedSegment
                                        ? matchedSegment.durationSec
                                        : matchedVideo.metadata.durationSec
                                    }
                                  />
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="truncate text-xs font-semibold text-amber-50">
                                    {matchedVideo.filename}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                                    <FolderOpen className="h-3 w-3 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                                    <span className="truncate">
                                      {matchedVideo.videoAnalysis?.mainCategory ||
                                        matchedVideo.relativePath ||
                                        'Kho Video Nguồn'}
                                    </span>
                                  </div>
                                  {matchedSegment ? (
                                    <div className="text-[11px] text-emerald-300">
                                      <span className="tabular-nums">
                                        {matchedSegment.startTimecode}–{matchedSegment.endTimecode}
                                      </span>{' '}
                                      <span>· {matchedSegment.title}</span>
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-400 tabular-nums">
                                      Toàn bộ file ({formatTimecode(matchedVideo.metadata.durationSec)})
                                    </div>
                                  )}
                                </div>
                              </div>

                              {scene.alternativeMatches && scene.alternativeMatches.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="text-slate-500">Đổi nhanh:</span>
                                  {scene.alternativeMatches.map((alt, i) => {
                                    const altVid = videoMap.get(alt.videoId);
                                    if (!altVid) return null;
                                    const altSeg = alt.segmentId
                                      ? altVid.segments.find((s) => s.id === alt.segmentId)
                                      : undefined;
                                    return (
                                      <button
                                        key={`${alt.videoId}_${alt.segmentId ?? i}`}
                                        type="button"
                                        onClick={() =>
                                          void patchScene(scriptItem.id, scene.id, {
                                            matchedVideoId: alt.videoId,
                                            matchedSegmentId: alt.segmentId,
                                            matchConfidence: alt.score,
                                            matchReason: alt.reason,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 text-slate-300 hover:text-amber-200 underline decoration-white/15 underline-offset-2"
                                      >
                                        <span className="max-w-[130px] truncate">{altVid.filename}</span>
                                        {altSeg && (
                                          <span className="text-amber-300 tabular-nums">
                                            {altSeg.startTimecode}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                              <span className="text-amber-200">Chưa gắn Source cho cảnh này</span>
                              {onNavigateToLibrary && (
                                <button
                                  type="button"
                                  onClick={onNavigateToLibrary}
                                  className="text-[11px] font-medium text-amber-300 hover:text-amber-200"
                                >
                                  Bổ sung ở Bước 02 →
                                </button>
                              )}
                            </div>
                          )}

                          <div className="space-y-3 border-t border-amber-200/[0.07] pt-3.5">
                            <input
                              type="text"
                              value={noteDrafts[scene.id] ?? ''}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({ ...prev, [scene.id]: e.target.value }))
                              }
                              onBlur={() => {
                                const draft = noteDrafts[scene.id] ?? '';
                                if (draft !== (scene.editorNote ?? '')) {
                                  void patchScene(scriptItem.id, scene.id, { editorNote: draft });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              placeholder="Ghi chú cho editor..."
                              className="lux-input w-full rounded-xl px-3.5 py-2 text-[11px]"
                            />

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {matchedVideo && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenVideo(matchedVideo.id, matchedSegment?.id)}
                                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-medium"
                                  >
                                    <Play className="h-3 w-3 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                                    <span>Xem</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setPickerTarget({ scriptId: scriptItem.id, sceneId: scene.id });
                                    setPickerQuery('');
                                    setPickerCategory('all');
                                  }}
                                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-medium text-amber-200"
                                >
                                  <Film className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                                  <span>{matchedVideo ? 'Đổi Source' : 'Chọn Source'}</span>
                                </button>

                                {matchedVideo && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void patchScene(scriptItem.id, scene.id, {
                                        matchedVideoId: undefined,
                                        matchedSegmentId: undefined,
                                        matchConfidence: undefined,
                                        matchReason: undefined,
                                      })
                                    }
                                    className="px-2 py-1 text-[11px] text-slate-500 hover:text-rose-300 transition-colors"
                                  >
                                    Gỡ
                                  </button>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  void patchScene(scriptItem.id, scene.id, {
                                    confirmedForEdit: !scene.confirmedForEdit,
                                  })
                                }
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition-all ${
                                  scene.confirmedForEdit
                                    ? 'bg-emerald-400/15 text-emerald-200 border border-emerald-400/40 shadow-[0_0_16px_rgba(16,185,129,0.12)]'
                                    : 'lux-btn-ghost text-slate-300 hover:border-emerald-400/40 hover:text-emerald-200'
                                }`}
                              >
                                <Check className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                                <span>{scene.confirmedForEdit ? 'Đã chốt' : 'Chốt Edit'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="lux-glass rounded-2xl border-dashed p-12 text-center text-xs text-slate-400">
          Chưa có kịch bản nào. Hãy nạp kịch bản ở Bước 01 rồi chọn nguồn ở Bước 02.
        </div>
      )}

      {/* Modal chọn Source thủ công ngay tại Bước 03 */}
      {pickerScene && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="lux-modal flex max-h-[86vh] w-full max-w-4xl flex-col rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-4 border-b border-amber-200/[0.08] px-6 py-4">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-semibold text-amber-50">
                  Chọn Source cho Cảnh <span className="font-body tabular-nums">{pickerScene.sceneNumber}</span>{' '}
                  {pickerScene.timeRange ? (
                    <span className="font-body text-sm text-amber-200/80 tabular-nums">({pickerScene.timeRange})</span>
                  ) : null}
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {pickerScene.visualShot || pickerScene.dialogue}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng trình chọn Source"
                onClick={() => setPickerTarget(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b border-amber-200/[0.07] px-6 py-3.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-3.5 w-3.5 text-slate-400" strokeWidth={1.5} />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Tìm theo tên file, thư mục, sản phẩm, hành động cảnh quay..."
                  className="lux-input w-full rounded-xl py-2 pl-9 pr-3 text-xs"
                />
              </div>
              <select
                value={pickerCategory}
                onChange={(e) => setPickerCategory(e.target.value)}
                className="lux-input rounded-xl px-3.5 py-2 text-xs"
              >
                <option value="all">Tất cả thư mục danh mục</option>
                {pickerCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 divide-y divide-amber-200/[0.07] overflow-y-auto px-6 py-2">
              {filteredPickerVideos.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Không tìm thấy video phù hợp với từ khóa lọc.
                </div>
              ) : (
                filteredPickerVideos.map((vid) => (
                  <div key={vid.id} className="py-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        <div className="w-32 shrink-0">
                          <MediaThumbnail
                            src={vid.thumbnailUrl}
                            alt={vid.filename}
                            durationSec={vid.metadata.durationSec}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="truncate text-xs font-semibold text-amber-50">
                            {vid.filename}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {vid.localDiskPath ||
                              vid.relativePath ||
                              vid.videoAnalysis?.mainCategory ||
                              'Kho Video Nguồn'}
                          </div>
                          {vid.videoAnalysis?.overallDescription && (
                            <p className="line-clamp-2 text-[11px] text-slate-300">
                              {vid.videoAnalysis.overallDescription}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSelectPickerAsset(vid)}
                        className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs shrink-0"
                      >
                        <span>Chọn cả Video</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>

                    {vid.segments.length > 0 && (
                      <div className="ml-4 space-y-1.5 border-l border-amber-200/[0.1] pl-4">
                        {vid.segments.map((seg) => (
                          <div
                            key={seg.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-1 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-medium text-amber-300 tabular-nums">
                                {seg.startTimecode}–{seg.endTimecode}
                              </span>{' '}
                              <span className="font-medium text-slate-200">{seg.title}</span>
                              {seg.mainAction && (
                                <span className="text-slate-400"> · {seg.mainAction}</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleSelectPickerAsset(vid, seg)}
                              className="lux-btn-ghost rounded-xl px-3 py-1 font-medium text-amber-200 shrink-0"
                            >
                              Chọn phân cảnh này
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Xuất gói Dựng ngay tại Bước 03 */}
      {exportModalScript && (
        <EditPackageModal
          script={exportModalScript}
          videos={videos}
          onClose={() => setExportScriptId(null)}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
