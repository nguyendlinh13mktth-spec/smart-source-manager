import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Film,
  FolderOpen,
  Play,
  Search,
  Square,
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
import { LuxSelect } from './LuxSelect';
import { MediaThumbnail } from './MediaThumbnail';
import { StatusText } from './StatusText';

interface ReviewQueueViewProps {
  videos: VideoAsset[];
  scripts: VideoScriptProject[];
  selectedScriptId: string | null;
  initialSection?: 'finalize_export' | 'manual_review' | 'review_clips';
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
  'sample-template': 'Kịch bản nhập thủ công',
};

export function ReviewQueueView({
  videos,
  scripts,
  selectedScriptId,
  initialSection,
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

  const [stepSection, setStepSection] = useState<'finalize_export' | 'manual_review' | 'review_clips'>(() =>
    initialSection ?? (scripts.length > 0 ? 'finalize_export' : 'review_clips'),
  );

  useEffect(() => {
    if (initialSection) {
      setStepSection(initialSection);
    }
  }, [initialSection]);
  const [activeTab, setActiveTab] = useState<ReviewStatus | 'all'>('needs_review');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    selectedScriptId ? [selectedScriptId] : scripts[0] ? [scripts[0].id] : [],
  );
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [pickerTarget, setPickerTarget] = useState<{ scriptId: string; sceneId: string } | null>(
    null,
  );
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState('all');
  const [exportScriptId, setExportScriptId] = useState<string | null>(null);
  const [isBulkConfirming, setIsBulkConfirming] = useState(false);
  const [manualFilter, setManualFilter] = useState<'all' | 'pending' | 'approved'>('all');
  const [selectedManualKeys, setSelectedManualKeys] = useState<string[]>([]);
  const [isBulkManualApproving, setIsBulkManualApproving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeScript = useMemo(() => {
    if (scripts.length === 0) return null;
    return scripts.find((s) => s.id === selectedScriptId) ?? scripts[0];
  }, [scripts, selectedScriptId]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const validSet = new Set(scripts.map((s) => s.id));
      const kept = prev.filter((id) => validSet.has(id));
      if (kept.length > 0) return kept;
      if (selectedScriptId && validSet.has(selectedScriptId)) return [selectedScriptId];
      return scripts[0] ? [scripts[0].id] : [];
    });
  }, [scripts, selectedScriptId]);

  const toggleSelectScript = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allSelected = scripts.length > 0 && selectedIds.length === scripts.length;

  const visibleScripts = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const idSet = new Set(selectedIds);
    return scripts.filter((s) => idSet.has(s.id));
  }, [scripts, selectedIds]);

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

  const manualReviewItems = useMemo(() => {
    const items: Array<{
      key: string;
      script: VideoScriptProject;
      scriptIndex: number;
      scene: ScriptSceneRow;
    }> = [];
    scripts.forEach((sc, idx) => {
      for (const scene of sc.scenes) {
        if (scene.needsManualReview || scene.manualApproved) {
          items.push({
            key: `${sc.id}::${scene.id}`,
            script: sc,
            scriptIndex: idx,
            scene,
          });
        }
      }
    });
    return items;
  }, [scripts]);

  const pendingManualCount = useMemo(
    () => manualReviewItems.filter((item) => !item.scene.manualApproved).length,
    [manualReviewItems],
  );

  const approvedManualCount = useMemo(
    () => manualReviewItems.filter((item) => Boolean(item.scene.manualApproved)).length,
    [manualReviewItems],
  );

  const filteredManualItems = useMemo(() => {
    if (manualFilter === 'pending') {
      return manualReviewItems.filter((item) => !item.scene.manualApproved);
    }
    if (manualFilter === 'approved') {
      return manualReviewItems.filter((item) => Boolean(item.scene.manualApproved));
    }
    return manualReviewItems;
  }, [manualReviewItems, manualFilter]);

  useEffect(() => {
    const validKeys = new Set(manualReviewItems.map((item) => item.key));
    setSelectedManualKeys((prev) => prev.filter((k) => validKeys.has(k)));
  }, [manualReviewItems]);

  const selectedManualKeySet = useMemo(() => new Set(selectedManualKeys), [selectedManualKeys]);

  const allVisibleManualSelected =
    filteredManualItems.length > 0 &&
    filteredManualItems.every((item) => selectedManualKeySet.has(item.key));

  const toggleSelectManualItem = (key: string) => {
    setSelectedManualKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleSelectAllVisibleManual = () => {
    const visibleKeys = filteredManualItems.map((item) => item.key);
    if (allVisibleManualSelected) {
      const visibleSet = new Set(visibleKeys);
      setSelectedManualKeys((prev) => prev.filter((k) => !visibleSet.has(k)));
    } else {
      setSelectedManualKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  const handleBulkManualApprove = async (approve: boolean) => {
    if (selectedManualKeys.length === 0) return;
    setIsBulkManualApproving(true);
    try {
      const scenesByScript = new Map<string, Set<string>>();
      for (const key of selectedManualKeys) {
        const sepIdx = key.indexOf('::');
        if (sepIdx < 0) continue;
        const scId = key.slice(0, sepIdx);
        const sceneId = key.slice(sepIdx + 2);
        const set = scenesByScript.get(scId) ?? new Set<string>();
        set.add(sceneId);
        scenesByScript.set(scId, set);
      }

      let updatedCount = 0;
      for (const [scId, sceneIdSet] of scenesByScript.entries()) {
        const targetScript = scripts.find((s) => s.id === scId);
        if (!targetScript) continue;
        const nextScenes = targetScript.scenes.map((s) => {
          if (!sceneIdSet.has(s.id)) return s;
          updatedCount += 1;
          return {
            ...s,
            manualApproved: approve,
            confirmedForEdit: approve,
          };
        });
        await onUpdateScript(targetScript.id, { scenes: nextScenes });
      }

      setSelectedManualKeys([]);
      setNotice(
        approve
          ? `Đã đánh dấu "Đã duyệt cảnh" cho ${updatedCount} cảnh.`
          : `Đã chuyển ${updatedCount} cảnh về trạng thái chờ duyệt chay.`,
      );
    } finally {
      setIsBulkManualApproving(false);
    }
  };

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

  const handleConfirmSelectedScriptsMatched = async (targetScripts: VideoScriptProject[]) => {
    if (targetScripts.length === 0) return;
    setIsBulkConfirming(true);
    try {
      let confirmedCount = 0;
      for (const sc of targetScripts) {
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
      setNotice(
        `Đã chốt Edit hàng loạt cho ${confirmedCount}/${targetScripts.length} kịch bản có Source.`,
      );
    } finally {
      setIsBulkConfirming(false);
    }
  };

  const handleConfirmAllScriptsMatched = async () => {
    await handleConfirmSelectedScriptsMatched(scripts);
  };

  const handleSelectPickerAsset = async (video: VideoAsset, segment?: SceneSegment) => {
    if (!pickerTarget || !pickerScene) return;
    const keepInManualList = Boolean(pickerScene.needsManualReview || pickerScene.manualApproved);
    await patchScene(pickerTarget.scriptId, pickerTarget.sceneId, {
      matchedVideoId: video.id,
      matchedSegmentId: segment?.id,
      matchConfidence: 1,
      matchReason: segment
        ? `Biên tập viên chọn phân cảnh ${segment.startTimecode}–${segment.endTimecode} (${segment.title})`
        : `Biên tập viên chọn thủ công tệp ${video.filename}`,
      needsManualReview: false,
      manualApproved: keepInManualList ? true : pickerScene.manualApproved,
      confirmedForEdit: true,
      matchDeviationNote: undefined,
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
    <div className="space-y-10">
      {/* Thanh chuyển 2 chế độ của Bước 03 — mở trực tiếp trên nền */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#08090F]/70 backdrop-blur-xl p-1">
          <button
            type="button"
            onClick={() => setStepSection('finalize_export')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
              stepSection === 'finalize_export'
                ? 'lux-btn-gold'
                : 'text-slate-300 hover:text-amber-50'
            }`}
          >
            <Archive className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Chốt &amp; Xuất Gói Dựng ({scripts.length} KB)</span>
          </button>

          <button
            type="button"
            onClick={() => setStepSection('manual_review')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap tabular-nums ${
              stepSection === 'manual_review'
                ? 'lux-btn-gold'
                : 'text-amber-200/90 hover:text-amber-50'
            }`}
          >
            {pendingManualCount > 0 && stepSection !== 'manual_review' && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
            )}
            <span>
              Duyệt chay ngoài (
              {approvedManualCount > 0
                ? `${pendingManualCount}/${manualReviewItems.length}`
                : manualReviewItems.length}
              )
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStepSection('review_clips')}
            className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap tabular-nums ${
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
        <div className="lux-glass-subtle flex items-center justify-between gap-3 rounded-2xl border-amber-300/25 px-5 py-3.5 text-xs text-amber-100">
          <div className="flex items-center gap-2.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-amber-100 transition-colors"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {stepSection === 'manual_review' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
            <div>
              <h2 className="font-display text-2xl font-medium text-amber-50">
                Cảnh lệch kịch bản · Duyệt chay ngoài
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Các cảnh dưới đây có lời thoại hoặc bối cảnh quay thực tế khác nhiều (&lt; ngưỡng khớp hiện tại). Khi bấm đánh dấu, cảnh vẫn giữ nguyên vị trí và chuyển sang trạng thái <span className="text-emerald-300">Đã duyệt cảnh</span>.
              </p>
            </div>
            {manualReviewItems.length > 0 && (
              <button
                type="button"
                onClick={() => setStepSection('finalize_export')}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-amber-200 whitespace-nowrap"
              >
                <span>Sang Chốt &amp; Xuất</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>

          {manualReviewItems.length === 0 ? (
            <div className="lux-glass rounded-2xl py-16 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-7 w-7 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
              <div className="font-display text-2xl font-medium text-amber-50">
                Chưa có cảnh nào bị lệch quá ngưỡng
              </div>
              <p className="text-xs text-slate-400">
                Tất cả cảnh đã khớp từ ngưỡng cho phép (~70%) trở lên hoặc chưa chạy đối chiếu kịch bản với kho video.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Thanh lọc trạng thái + Chọn tất cả & Duyệt nhanh */}
              <div className="lux-glass-subtle flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={allVisibleManualSelected}
                    onClick={toggleSelectAllVisibleManual}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                      allVisibleManualSelected
                        ? 'border-amber-300/45 bg-amber-300/[0.14] text-amber-100'
                        : 'border-white/[0.08] bg-white/[0.02] text-slate-200 hover:border-amber-200/30 hover:text-amber-50'
                    }`}
                  >
                    {allVisibleManualSelected ? (
                      <CheckSquare className="h-4 w-4 text-amber-300" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                    )}
                    <span className="tabular-nums">
                      {allVisibleManualSelected
                        ? `Bỏ chọn tất cả (${filteredManualItems.length})`
                        : `Chọn tất cả (${filteredManualItems.length})`}
                    </span>
                  </button>

                  <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.07] bg-[#08090F]/70 p-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setManualFilter('all')}
                      className={`rounded-lg px-3 py-1 font-medium transition-colors tabular-nums whitespace-nowrap ${
                        manualFilter === 'all'
                          ? 'bg-amber-300/[0.14] text-amber-50'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Tất cả ({manualReviewItems.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualFilter('pending')}
                      className={`rounded-lg px-3 py-1 font-medium transition-colors tabular-nums whitespace-nowrap ${
                        manualFilter === 'pending'
                          ? 'bg-amber-300/[0.14] text-amber-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Chờ duyệt ({pendingManualCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualFilter('approved')}
                      className={`rounded-lg px-3 py-1 font-medium transition-colors tabular-nums whitespace-nowrap ${
                        manualFilter === 'approved'
                          ? 'bg-emerald-400/[0.16] text-emerald-200'
                          : 'text-slate-400 hover:text-emerald-200'
                      }`}
                    >
                      Đã duyệt cảnh ({approvedManualCount})
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {selectedManualKeys.length > 0 && (
                    <span className="text-xs text-slate-300 tabular-nums">
                      Đã chọn <span className="font-semibold text-amber-200">{selectedManualKeys.length}</span> cảnh
                    </span>
                  )}

                  {selectedManualKeys.length > 0 &&
                    manualReviewItems.some(
                      (it) => selectedManualKeySet.has(it.key) && Boolean(it.scene.manualApproved),
                    ) && (
                      <button
                        type="button"
                        disabled={isBulkManualApproving}
                        onClick={() => void handleBulkManualApprove(false)}
                        className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium text-slate-200 disabled:opacity-50 whitespace-nowrap"
                      >
                        <span>Bỏ duyệt đã chọn</span>
                      </button>
                    )}

                  <button
                    type="button"
                    disabled={isBulkManualApproving || selectedManualKeys.length === 0}
                    onClick={() => void handleBulkManualApprove(true)}
                    className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs disabled:opacity-40 whitespace-nowrap tabular-nums"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {isBulkManualApproving
                        ? 'Đang duyệt...'
                        : `Đánh dấu đã duyệt chay (${selectedManualKeys.length})`}
                    </span>
                  </button>
                </div>
              </div>

              {filteredManualItems.length === 0 ? (
                <div className="lux-glass rounded-2xl py-12 text-center text-xs text-slate-400">
                  Không có cảnh nào trong bộ lọc này.
                </div>
              ) : (
                filteredManualItems.map(({ key, script, scriptIndex, scene }) => {
                  const isApproved = Boolean(scene.manualApproved);
                  const isChecked = selectedManualKeySet.has(key);
                  const matchedVid = scene.matchedVideoId
                    ? videoMap.get(scene.matchedVideoId)
                    : undefined;

                  return (
                    <article
                      key={key}
                      className={`lux-glass rounded-2xl p-6 lg:p-7 space-y-5 transition-all duration-200 ${
                        isChecked
                          ? 'border-amber-300/60 bg-amber-300/[0.04]'
                          : isApproved
                            ? 'border-emerald-400/35'
                            : 'border-amber-400/35'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isChecked}
                            aria-label={`Chọn KB${String(scriptIndex + 1).padStart(2, '0')} Cảnh ${scene.sceneNumber}`}
                            onClick={() => toggleSelectManualItem(key)}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors shrink-0 ${
                              isChecked
                                ? 'border-amber-300 bg-amber-300/20 text-amber-200'
                                : 'border-white/20 bg-white/[0.02] text-slate-400 hover:border-amber-200/40'
                            }`}
                          >
                            {isChecked ? (
                              <Check className="h-3.5 w-3.5 text-amber-200" strokeWidth={2.2} aria-hidden="true" />
                            ) : null}
                          </button>

                          <span className="font-semibold text-amber-300 tabular-nums">
                            KB{String(scriptIndex + 1).padStart(2, '0')} · Cảnh {scene.sceneNumber}
                          </span>
                          <span className="text-slate-300 truncate max-w-md">{script.title}</span>
                          {scene.location && (
                            <span className="font-medium text-slate-100">· {scene.location}</span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs tabular-nums">
                          {isApproved ? (
                            <span className="inline-flex items-center gap-2 font-medium text-emerald-300">
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]"
                                aria-hidden="true"
                              />
                              <span>Đã duyệt cảnh</span>
                              {typeof scene.matchConfidence === 'number' && scene.matchConfidence > 0 && (
                                <span className="text-slate-400 font-normal">
                                  · {Math.round(scene.matchConfidence * 100)}%
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2 text-amber-200">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                              <span>
                                {typeof scene.matchConfidence === 'number' && scene.matchConfidence > 0
                                  ? `Ước tính ${Math.round(scene.matchConfidence * 100)}%`
                                  : 'Lệch kịch bản'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                        <div className="space-y-3 xl:col-span-6 text-xs">
                          <div>
                            <div className="text-[11px] font-medium text-slate-400">Cảnh quay &amp; Góc máy</div>
                            <p className="mt-1 text-slate-100 leading-relaxed">
                              {scene.visualShot || 'Chưa ghi mô tả cảnh quay.'}
                            </p>
                          </div>
                          <div>
                            <div className="text-[11px] font-medium text-slate-400">Lời thoại kịch bản</div>
                            <p className="mt-1 text-slate-300 leading-relaxed">
                              {scene.dialogue || '—'}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-4 xl:col-span-6 xl:border-l xl:border-white/[0.06] xl:pl-6">
                          {matchedVid ? (
                            <div className="text-xs leading-relaxed text-emerald-200/90">
                              <span className="text-slate-400">Source đã gắn: </span>
                              <span className="font-medium">{matchedVid.filename}</span>
                            </div>
                          ) : (
                            <div className="text-xs leading-relaxed text-amber-100/90">
                              <span className="text-slate-400">Lý do tách riêng: </span>
                              {scene.matchDeviationNote ||
                                scene.matchReason ||
                                'Thoại hoặc cảnh thực tế khác nhiều so với kịch bản, cần duyệt chay ngoài.'}
                            </div>
                          )}

                          {scene.alternativeMatches && scene.alternativeMatches.length > 0 && (
                            <div className="space-y-2">
                              <div className="text-[11px] text-slate-400">Ứng viên gần nhất trong kho:</div>
                              <div className="flex flex-wrap gap-2">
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
                                        void patchScene(script.id, scene.id, {
                                          matchedVideoId: alt.videoId,
                                          matchedSegmentId: alt.segmentId,
                                          matchConfidence: alt.score,
                                          matchReason: alt.reason,
                                          needsManualReview: false,
                                          manualApproved: true,
                                          confirmedForEdit: true,
                                          matchDeviationNote: undefined,
                                        }).then(() => {
                                          setNotice(
                                            `Đã gắn "${altVid.filename}" và đánh dấu Đã duyệt cảnh cho Cảnh ${scene.sceneNumber}.`,
                                          );
                                        })
                                      }
                                      className="lux-btn-ghost inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] text-amber-100 hover:border-amber-300/40"
                                    >
                                      <span className="max-w-[160px] truncate font-medium">{altVid.filename}</span>
                                      {altSeg && (
                                        <span className="text-amber-300 tabular-nums">{altSeg.startTimecode}</span>
                                      )}
                                      <span className="text-slate-400 tabular-nums">
                                        ({Math.round(alt.score * 100)}%)
                                      </span>
                                      <span className="text-emerald-300">Gắn nhanh</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <input
                            type="text"
                            value={noteDrafts[scene.id] ?? ''}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [scene.id]: e.target.value }))
                            }
                            onBlur={() => {
                              const draft = noteDrafts[scene.id] ?? '';
                              if (draft !== (scene.editorNote ?? '')) {
                                void patchScene(script.id, scene.id, { editorNote: draft });
                              }
                            }}
                            placeholder="Ghi chú duyệt chay cho editor (vd: giữ lại câu thoại mới tại bối cảnh)..."
                            className="lux-input w-full rounded-xl px-3.5 py-2 text-[11px]"
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPickerTarget({ scriptId: script.id, sceneId: scene.id });
                                setPickerQuery('');
                                setPickerCategory('all');
                              }}
                              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium text-amber-200"
                            >
                              <Film className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>{matchedVid ? 'Đổi Source thủ công' : 'Chọn Source thủ công'}</span>
                            </button>

                            {isApproved ? (
                              <button
                                type="button"
                                title="Bấm để chuyển về chờ duyệt chay"
                                onClick={() =>
                                  void patchScene(script.id, scene.id, {
                                    manualApproved: false,
                                    confirmedForEdit: false,
                                  }).then(() => {
                                    setNotice(
                                      `Đã chuyển Cảnh ${scene.sceneNumber} (${script.title}) về trạng thái chờ duyệt chay.`,
                                    );
                                  })
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/[0.12] px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-400/[0.18] transition-colors whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" strokeWidth={1.75} aria-hidden="true" />
                                <span>Đã duyệt cảnh</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void patchScene(script.id, scene.id, {
                                    manualApproved: true,
                                    confirmedForEdit: true,
                                  }).then(() => {
                                    setNotice(
                                      `Đã xác nhận Đã duyệt cảnh cho Cảnh ${scene.sceneNumber} (${script.title}).`,
                                    );
                                  })
                                }
                                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap"
                              >
                                <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Đánh dấu đã duyệt chay</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          )}
        </div>
      ) : stepSection === 'review_clips' ? (
        <>
          {/* Thanh tab trạng thái clip */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#08090F]/70 p-1">
              {QUEUE_TABS.map((tab) => {
                const count = tab.key === 'all' ? videos.length : counts[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap tabular-nums ${
                      activeTab === tab.key
                        ? 'bg-amber-300/[0.14] text-amber-50'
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
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
              >
                <span>Xong duyệt clip → Chốt &amp; Xuất</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Danh sách clip cần duyệt */}
          {queueItems.length === 0 ? (
            <div className="lux-glass rounded-2xl py-16 text-center space-y-4">
              <CheckCircle2 className="mx-auto h-7 w-7 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
              <div className="font-display text-2xl font-medium text-amber-50">
                Không có video nào ở mục &quot;{activeTab === 'all' ? 'Tất cả' : REVIEW_STATUS_LABELS[activeTab]}&quot;
              </div>
              <p className="text-xs text-slate-400">
                Nếu đã duyệt xong clip, hãy chuyển sang tab Chốt &amp; Xuất Gói Dựng ngay bên trên.
              </p>
              {scripts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStepSection('finalize_export')}
                  className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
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
                  className="lux-glass rounded-2xl p-6 lg:p-7 space-y-4"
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
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenVideo(video.id)}
                            className="text-sm font-semibold text-amber-50 hover:text-amber-200 transition-colors"
                          >
                            {video.filename}
                          </button>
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
                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                          <span>Danh mục: <span className="text-slate-200">{video.videoAnalysis.mainCategory}</span></span>
                          <span>
                            Sản phẩm: <span className="text-slate-200">{video.videoAnalysis.productsAppearing.join(', ') || 'Unknown'}</span>
                          </span>
                          <span className="tabular-nums">
                            {video.segments.length} phân cảnh ({formatTimecode(video.metadata.durationSec)})
                          </span>
                        </div>
                      )}

                      {video.segments.length > 0 && (
                        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06] pt-2">
                          {video.segments.slice(0, 4).map((seg) => (
                            <div
                              key={seg.id}
                              className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs"
                            >
                              <div className="min-w-0 flex-1 flex items-baseline gap-2.5">
                                <span className="font-medium text-amber-300 tabular-nums shrink-0">
                                  {seg.startTimecode}–{seg.endTimecode}
                                </span>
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
                        className="lux-btn-gold inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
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
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/25 bg-rose-500/[0.07] px-3.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/[0.14] whitespace-nowrap transition-colors"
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
        <div className="space-y-10">
          {/* Header thống kê editorial thoáng — đặt trực tiếp trên nền, không bọc box nặng */}
          <section className="space-y-7">
            <div className="flex flex-wrap items-end justify-between gap-8 border-b border-white/[0.06] pb-7">
              <div className="flex flex-wrap items-end gap-8 lg:gap-12">
                <div>
                  <div className="font-display text-3xl lg:text-4xl font-medium text-amber-50 tabular-nums leading-none">
                    {scripts.length}
                  </div>
                  <div className="mt-2 text-[10px] uppercase tracking-[0.14em] text-slate-400 whitespace-nowrap">
                    Kịch bản
                  </div>
                </div>

                <div className="h-9 w-px bg-white/[0.07] hidden sm:block" aria-hidden="true" />

                <div>
                  <div className="font-display text-3xl lg:text-4xl font-medium text-amber-200 tabular-nums leading-none">
                    {totalOverviewStats.totalMatched}
                    <span className="text-xl lg:text-2xl text-slate-500">/{totalOverviewStats.totalScenes}</span>
                  </div>
                  <div className="mt-2 text-[10px] uppercase tracking-[0.14em] text-slate-400 whitespace-nowrap">
                    Đã khớp Cảnh
                  </div>
                </div>

                <div className="h-9 w-px bg-white/[0.07] hidden sm:block" aria-hidden="true" />

                <div>
                  <div className="flex items-center gap-2.5 font-display text-3xl lg:text-4xl font-medium text-amber-100 tabular-nums leading-none">
                    <span>
                      {totalOverviewStats.totalConfirmed}
                      <span className="text-xl lg:text-2xl text-slate-500">/{totalOverviewStats.totalScenes}</span>
                    </span>
                    {totalOverviewStats.totalConfirmed > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
                    )}
                  </div>
                  <div className="mt-2 text-[10px] uppercase tracking-[0.14em] text-slate-400 whitespace-nowrap">
                    Đã chốt Edit
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {scripts.length > 1 && (
                  <button
                    type="button"
                    disabled={isBulkConfirming || totalOverviewStats.totalMatched === 0}
                    onClick={() => void handleConfirmAllScriptsMatched()}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-amber-200 disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {isBulkConfirming ? 'Đang chốt...' : `Chốt tất cả (${scripts.length})`}
                    </span>
                  </button>
                )}

                {visibleScripts.length === 1 && (
                  <button
                    type="button"
                    disabled={activeScriptMatchedCount === 0}
                    onClick={() => void handleConfirmMatchedScenesForScript(visibleScripts[0])}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-amber-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                    <span>Chốt KB này</span>
                  </button>
                )}

                {visibleScripts.length > 1 && !allSelected && (
                  <button
                    type="button"
                    disabled={isBulkConfirming}
                    onClick={() => void handleConfirmSelectedScriptsMatched(visibleScripts)}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-amber-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                    <span>Chốt {visibleScripts.length} KB đã chọn</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setExportScriptId(activeScript.id)}
                  className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                >
                  <Archive className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Xuất gói Dựng (XML · Folder 0 MB)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExportCsv(activeScript)}
                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
                  <span>.CSV</span>
                </button>
              </div>
            </div>

            {/* Thanh chọn kịch bản: Chọn từng ô hoặc Chọn hết */}
            {scripts.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-400 tabular-nums">
                  Đang chọn{' '}
                  <span className="font-semibold text-amber-200">{selectedIds.length}</span>/{scripts.length} kịch bản
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (allSelected) {
                      setSelectedIds(activeScript ? [activeScript.id] : []);
                    } else {
                      setSelectedIds(scripts.map((s) => s.id));
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                    allSelected
                      ? 'lux-btn-gold'
                      : 'lux-btn-ghost text-amber-200 hover:border-amber-300/40'
                  }`}
                >
                  {allSelected ? (
                    <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Square className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{allSelected ? 'Bỏ chọn hết' : `Chọn hết (${scripts.length})`}</span>
                </button>
              </div>
            )}

            {/* Nhóm theo từng Sheet — thẻ kịch bản giàu hình ảnh (preview 16:9), tiêu đề đầy đủ 2 dòng */}
            <div className="space-y-8">
              {scriptsByLinkGroup.map((group) => (
                <div key={group.key} className="space-y-4">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-amber-300/85" strokeWidth={1.5} aria-hidden="true" />
                      <span className="font-medium text-amber-100 truncate">
                        {group.sheetName}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                        {group.items.length} kịch bản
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

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {group.items.map(({ script: sc, globalIndex }) => {
                      const isSelected = selectedIds.includes(sc.id);
                      const matchedCount = sc.scenes.filter(
                        (r) => r.matchedVideoId && videoMap.has(r.matchedVideoId),
                      ).length;
                      const confirmedCount = sc.scenes.filter((r) => r.confirmedForEdit).length;
                      const isAllConfirmed = confirmedCount === sc.scenes.length && sc.scenes.length > 0;
                      const dur = sc.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0);

                      // Lấy tối đa 3 thumbnail 16:9 của các cảnh đã khớp để hiển thị dải hình ảnh trong thẻ
                      const previewThumbs = sc.scenes
                        .map((sceneRow) => {
                          if (!sceneRow.matchedVideoId) return null;
                          const vid = videoMap.get(sceneRow.matchedVideoId);
                          if (!vid) return null;
                          const seg = sceneRow.matchedSegmentId
                            ? vid.segments.find((s) => s.id === sceneRow.matchedSegmentId)
                            : undefined;
                          return {
                            id: sceneRow.id,
                            src: seg?.thumbnailUrl ?? vid.thumbnailUrl,
                            alt: vid.filename,
                          };
                        })
                        .filter((item): item is { id: string; src: string | undefined; alt: string } => Boolean(item))
                        .slice(0, 3);

                      return (
                        <article
                          key={sc.id}
                          onClick={() => {
                            onSelectScript(sc.id);
                            setSelectedIds([sc.id]);
                          }}
                          className={`group cursor-pointer flex flex-col justify-between gap-4 rounded-2xl border p-5 text-left transition-all duration-200 ${
                            isSelected
                              ? 'border-amber-300/50 bg-[#0A0C16]/85 backdrop-blur-xl shadow-[inset_0_1px_0_0_rgba(253,230,138,0.18),0_16px_40px_-20px_rgba(245,158,11,0.22)]'
                              : 'lux-glass hover:border-amber-200/25'
                          }`}
                        >
                          <div className="space-y-3">
                            {/* Dòng 1: Mã KB + Trạng thái chấm 6px + Nút Chọn */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[11px] font-semibold tracking-wide text-amber-300 tabular-nums shrink-0">
                                  KB{String(globalIndex + 1).padStart(2, '0')}
                                </span>
                                <span
                                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                    isAllConfirmed
                                      ? 'bg-emerald-400/80'
                                      : matchedCount === sc.scenes.length && sc.scenes.length > 0
                                        ? 'bg-amber-300'
                                        : 'bg-white/25'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                                  {confirmedCount}/{sc.scenes.length} chốt
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isSelected) {
                                    onSelectScript(sc.id);
                                  }
                                  toggleSelectScript(sc.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                                  isSelected
                                    ? 'border-amber-300/45 bg-amber-300/[0.14] text-amber-100'
                                    : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-amber-200/30 hover:text-amber-100'
                                }`}
                              >
                                {isSelected ? (
                                  <CheckSquare className="h-3 w-3 text-amber-300" strokeWidth={1.75} aria-hidden="true" />
                                ) : (
                                  <Square className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                                )}
                                <span>{isSelected ? 'Đã chọn' : 'Chọn'}</span>
                              </button>
                            </div>

                            {/* Dòng 2: Tiêu đề đầy đủ 2 dòng rõ nét, không cắt cụt */}
                            <div className="line-clamp-2 text-[13px] font-medium leading-snug text-amber-50 group-hover:text-amber-100 transition-colors">
                              {sc.title}
                            </div>

                            {/* Dải 3 khung hình 16:9 trực quan từ clip đã khớp */}
                            {previewThumbs.length > 0 && (
                              <div className="grid grid-cols-3 gap-1.5 pt-1">
                                {previewThumbs.map((thumb) => (
                                  <div
                                    key={thumb.id}
                                    className="relative aspect-video overflow-hidden rounded-lg border border-white/[0.06] bg-[#05060D]"
                                  >
                                    {thumb.src ? (
                                      <img
                                        src={thumb.src}
                                        alt={thumb.alt}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-slate-600">
                                        <Film className="h-3 w-3" strokeWidth={1.5} />
                                      </div>
                                    )}
                                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Dải chỉ số tabular thoáng tách bằng vạch đứng mảnh */}
                          <div className="flex items-center divide-x divide-white/[0.08] border-t border-white/[0.06] pt-3 text-[11px] text-slate-400 tabular-nums">
                            <span className="pr-3 whitespace-nowrap">{sc.scenes.length} cảnh</span>
                            <span className="px-3 whitespace-nowrap">{dur}s</span>
                            <span className="pl-3 font-medium text-amber-200 whitespace-nowrap">
                              {matchedCount}/{sc.scenes.length} khớp
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {visibleScripts.length === 0 ? (
            <section className="lux-glass rounded-2xl border-dashed p-10 text-center text-xs text-slate-400">
              Chưa chọn kịch bản nào — bấm vào một thẻ hoặc bấm Chọn hết ở trên để chốt và xuất gói dựng.
            </section>
          ) : visibleScripts.map((scriptItem, sIdx) => {
            const globalIdx = scripts.findIndex((x) => x.id === scriptItem.id);
            const itemMatched = scriptItem.scenes.filter(
              (r) => r.matchedVideoId && videoMap.has(r.matchedVideoId),
            ).length;
            const itemConfirmed = scriptItem.scenes.filter((r) => r.confirmedForEdit).length;

            return (
              <section key={scriptItem.id} className="space-y-5">
                {visibleScripts.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4 pt-2">
                    <div className="flex items-baseline gap-3 min-w-0">
                      <span className="text-xs font-semibold text-amber-300 tabular-nums shrink-0">
                        KB{String((globalIdx >= 0 ? globalIdx : sIdx) + 1).padStart(2, '0')}
                      </span>
                      <h3 className="font-display text-xl lg:text-2xl font-medium text-amber-50 leading-snug">
                        {scriptItem.title}
                      </h3>
                      <span className="text-xs text-slate-400 tabular-nums shrink-0 whitespace-nowrap">
                        {itemMatched}/{scriptItem.scenes.length} khớp
                        <span className="mx-2 text-slate-600" aria-hidden="true">/</span>
                        {itemConfirmed} chốt
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={itemMatched === 0}
                        onClick={() => void handleConfirmMatchedScenesForScript(scriptItem)}
                        className="lux-btn-ghost inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-medium text-amber-200 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="h-3 w-3 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                        <span>Chốt hết KB</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectScript(scriptItem.id);
                          setExportScriptId(scriptItem.id);
                        }}
                        className="lux-btn-gold inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-[11px] whitespace-nowrap"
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
                          ? 'border-amber-300/35'
                          : 'hover:border-amber-200/20'
                      }`}
                    >
                      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                        <div className="space-y-3.5 xl:col-span-6">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3.5">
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
                              <span className="text-[11px] font-medium text-amber-200/80 tabular-nums">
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

                        <div className="flex flex-col justify-between gap-4 xl:col-span-6 xl:border-l xl:border-white/[0.06] xl:pl-6">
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
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="truncate text-xs font-semibold text-amber-50">
                                    {matchedVideo.filename}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                                    <FolderOpen className="h-3 w-3 shrink-0 text-amber-300/75" strokeWidth={1.5} aria-hidden="true" />
                                    <span className="truncate">
                                      {matchedVideo.videoAnalysis?.mainCategory ||
                                        matchedVideo.relativePath ||
                                        'Kho Video Nguồn'}
                                    </span>
                                  </div>
                                  {matchedSegment ? (
                                    <div className="text-[11px] text-amber-200">
                                      <span className="tabular-nums">
                                        {matchedSegment.startTimecode}–{matchedSegment.endTimecode}
                                      </span>
                                      <span className="mx-1.5 text-slate-500">/</span>
                                      <span className="text-slate-300">{matchedSegment.title}</span>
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
                                            needsManualReview: false,
                                            matchDeviationNote: undefined,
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
                              <span
                                className={
                                  scene.manualApproved ? 'text-emerald-300 font-medium' : 'text-amber-200'
                                }
                              >
                                {scene.manualApproved
                                  ? 'Đã duyệt cảnh (Duyệt chay ngoài)'
                                  : scene.needsManualReview
                                    ? 'Cảnh lệch kịch bản · Đang chờ duyệt chay ngoài'
                                    : 'Chưa gắn Source cho cảnh này'}
                              </span>
                              {scene.needsManualReview || scene.manualApproved ? (
                                <button
                                  type="button"
                                  onClick={() => setStepSection('manual_review')}
                                  className="text-[11px] font-medium text-amber-300 hover:text-amber-200"
                                >
                                  {scene.manualApproved
                                    ? 'Xem ở tab Duyệt chay ngoài →'
                                    : 'Mở tab Duyệt chay ngoài →'}
                                </button>
                              ) : onNavigateToLibrary ? (
                                <button
                                  type="button"
                                  onClick={onNavigateToLibrary}
                                  className="text-[11px] font-medium text-amber-300 hover:text-amber-200"
                                >
                                  Bổ sung ở Bước 02 →
                                </button>
                              ) : null}
                            </div>
                          )}

                          <div className="space-y-3 border-t border-white/[0.06] pt-3.5">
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
                                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-[11px] font-semibold transition-all ${
                                  scene.confirmedForEdit
                                    ? 'border border-amber-300/45 bg-amber-300/[0.14] text-amber-100 shadow-[0_0_18px_rgba(245,158,11,0.14)]'
                                    : 'lux-btn-ghost text-slate-300 hover:text-amber-100'
                                }`}
                              >
                                {scene.confirmedForEdit ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/85" aria-hidden="true" />
                                ) : (
                                  <Check className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                                )}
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
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] px-6 py-4">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-medium text-amber-50">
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

            <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-6 py-3.5">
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
              <LuxSelect
                value={pickerCategory}
                onChange={setPickerCategory}
                ariaLabel="Lọc theo thư mục danh mục"
                className="w-full sm:w-56"
                options={[
                  { value: 'all', label: 'Tất cả thư mục danh mục' },
                  ...pickerCategories.map((cat) => ({ value: cat, label: cat })),
                ]}
              />
            </div>

            <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto px-6 py-2">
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
                      <div className="ml-4 space-y-1.5 border-l border-white/[0.08] pl-4">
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
                                <span className="text-slate-400"> — {seg.mainAction}</span>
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
