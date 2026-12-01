import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardPaste,
  ExternalLink,
  FileSpreadsheet,
  Film,
  FolderOpen,
  Link2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BatchLinkImportItemResult,
  EngineSettings,
  GoogleSheetTabInfo,
  SceneSegment,
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { apiClient } from '../services/apiClient';
import { formatTimecode } from '../types/media';
import { formatScriptGroupSheetName } from '../utils/scriptSourceLabel';
import { LuxSelect } from './LuxSelect';
import { MediaThumbnail } from './MediaThumbnail';

interface LinkTabDiscoveryState {
  loading: boolean;
  spreadsheetTitle?: string;
  tabs: GoogleSheetTabInfo[];
  promotionTabs: GoogleSheetTabInfo[];
  /** '' = chưa chọn (khi có nhiều tab Promotion), '__ALL_PROMO__' = lấy hết tab Promotion, hoặc 'gid:<id>' */
  selectedMode: string;
  error?: string;
}

const GOOGLE_SHEETS_URL_RE = /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/;

interface ScriptPlannerViewProps {
  scripts: VideoScriptProject[];
  selectedScriptId: string | null;
  videos: VideoAsset[];
  settings?: EngineSettings | null;
  onSelectScript: (id: string) => void;
  onImportScriptLinks: (
    urls: string[],
    tabSelections?: Record<string, string[]>,
  ) => Promise<{
    importedCount: number;
    results: BatchLinkImportItemResult[];
  }>;
  onImportScriptText: (params: {
    rawText: string;
    title?: string;
    sourceType?: 'pasted-table' | 'csv-upload';
  }) => Promise<void>;
  onUpdateScript: (scriptId: string, patch: Partial<VideoScriptProject>) => Promise<void>;
  onDeleteScript: (scriptId: string) => Promise<void>;
  onClearAllScripts?: () => Promise<void>;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onNavigateToLibrary?: () => void;
  onNavigateToReview?: () => void;
  onOpenBatchFolderOrganizer?: () => void;
  onUpdateMatchingSettings?: (patch: Partial<EngineSettings>) => Promise<void>;
  onRematchAllScripts?: (overrides?: {
    matchingMode?: 'dialogue_flexible' | 'visual_only';
    dialogueMatchThreshold?: number;
  }) => Promise<number>;
}

const SOURCE_TYPE_LABELS: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Link Sheets / Drive',
  'pasted-table': 'Dán bảng trực tiếp',
  'csv-upload': 'Tải tệp CSV/TSV',
  'sample-template': 'Kịch bản nhập thủ công',
};

export function ScriptPlannerView({
  scripts,
  selectedScriptId,
  videos,
  settings,
  onSelectScript,
  onImportScriptLinks,
  onImportScriptText,
  onUpdateScript,
  onDeleteScript,
  onClearAllScripts,
  onOpenVideo,
  onNavigateToLibrary,
  onNavigateToReview,
  onOpenBatchFolderOrganizer,
  onUpdateMatchingSettings,
  onRematchAllScripts,
}: ScriptPlannerViewProps) {
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const [importMode, setImportMode] = useState<'link' | 'paste'>('link');
  const [linkInputs, setLinkInputs] = useState<string[]>(['']);
  const [tabDiscoveryByUrl, setTabDiscoveryByUrl] = useState<
    Record<string, LinkTabDiscoveryState>
  >({});
  const inspectedUrlsRef = useRef<Set<string>>(new Set());
  const [batchImportResults, setBatchImportResults] = useState<BatchLinkImportItemResult[] | null>(
    null,
  );
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isRematching, setIsRematching] = useState(false);
  const [sceneFilter, setSceneFilter] = useState<'all' | 'matched' | 'manual_review'>('all');
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    selectedScriptId ? [selectedScriptId] : scripts[0] ? [scripts[0].id] : [],
  );

  // Bộ chọn Source thủ công cho từng cảnh
  const [pickerTarget, setPickerTarget] = useState<{ scriptId: string; sceneId: string } | null>(
    null,
  );
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState<string>('all');

  // Bản nháp ghi chú theo sceneId
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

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
          sheetName: formatScriptGroupSheetName(
            sc.sourceUrl,
            sc.sourceType,
            sc.sheetTabName,
            sc.spreadsheetTitle,
          ),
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
    setConfirmDeleteId(null);
  }, [scripts]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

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

  const validLinkUrls = useMemo(
    () =>
      Array.from(
        new Set(linkInputs.map((u) => u.trim()).filter(Boolean)),
      ),
    [linkInputs],
  );

  // Tự động dò danh sách tab & nhận diện tab "Promotion" ngay khi người dùng dán link Google Sheets
  useEffect(() => {
    const sheetUrls = validLinkUrls.filter((u) => GOOGLE_SHEETS_URL_RE.test(u));
    if (sheetUrls.length === 0) return;

    const pendingUrls = sheetUrls.filter((u) => !inspectedUrlsRef.current.has(u));
    if (pendingUrls.length === 0) return;

    const timer = window.setTimeout(() => {
      pendingUrls.forEach((url) => {
        inspectedUrlsRef.current.add(url);
        setTabDiscoveryByUrl((prev) => ({
          ...prev,
          [url]: {
            loading: true,
            tabs: [],
            promotionTabs: [],
            selectedMode: prev[url]?.selectedMode ?? '',
          },
        }));

        void apiClient
          .inspectSheetTabs(url)
          .then((info) => {
            setTabDiscoveryByUrl((prev) => {
              const existingMode = prev[url]?.selectedMode;
              let defaultMode = existingMode ?? '';
              if (!defaultMode) {
                if (info.promotionTabs.length === 1) {
                  defaultMode = `gid:${info.promotionTabs[0].gid}`;
                } else if (info.promotionTabs.length > 1) {
                  // Nhiều tab Promotion: để trống để người dùng chọn đích danh ở ô chọn Promotion
                  defaultMode = '';
                } else if (info.urlGid && info.tabs.some((t) => t.gid === info.urlGid)) {
                  defaultMode = `gid:${info.urlGid}`;
                } else if (info.tabs.length === 1) {
                  defaultMode = `gid:${info.tabs[0].gid}`;
                }
              }
              return {
                ...prev,
                [url]: {
                  loading: false,
                  spreadsheetTitle: info.spreadsheetTitle,
                  tabs: info.tabs,
                  promotionTabs: info.promotionTabs,
                  selectedMode: defaultMode,
                },
              };
            });
          })
          .catch((err) => {
            setTabDiscoveryByUrl((prev) => ({
              ...prev,
              [url]: {
                loading: false,
                tabs: [],
                promotionTabs: [],
                selectedMode: '',
                error: err instanceof Error ? err.message : undefined,
              },
            }));
          });
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [validLinkUrls]);

  const handleAddLinkRow = () => {
    setLinkInputs((prev) => [...prev, '']);
  };

  const handleUpdateLinkRow = (idx: number, value: string) => {
    setLinkInputs((prev) => prev.map((item, i) => (i === idx ? value : item)));
  };

  const handleRemoveLinkRow = (idx: number) => {
    setLinkInputs((prev) => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleLinkRowPaste = (idx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    const lines = text
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length <= 1) return;

    e.preventDefault();
    setLinkInputs((prev) => {
      const before = prev.slice(0, idx);
      const after = prev.slice(idx + 1).filter((u) => u.trim() !== '');
      return [...before, ...lines, ...after];
    });
  };

  const hydrateTabPickerFromResults = (results?: BatchLinkImportItemResult[]) => {
    if (!results) return;
    setTabDiscoveryByUrl((prev) => {
      const next = { ...prev };
      for (const r of results) {
        if (r.needsTabSelection && Array.isArray(r.tabs) && r.tabs.length > 0) {
          inspectedUrlsRef.current.add(r.url);
          next[r.url] = {
            loading: false,
            spreadsheetTitle: r.spreadsheetTitle,
            tabs: r.tabs,
            promotionTabs: r.promotionTabs ?? r.tabs.filter((t) => t.isPromotion),
            selectedMode: prev[r.url]?.selectedMode ?? '',
          };
        }
      }
      return next;
    });
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validLinkUrls.length === 0) {
      setLocalError('Vui lòng dán ít nhất 1 đường link Google Sheets hoặc Google Drive trước.');
      return;
    }

    // Kiểm tra nếu có link chứa nhiều tab Promotion mà người dùng chưa chọn tab cụ thể
    const tabSelections: Record<string, string[]> = {};
    for (const url of validLinkUrls) {
      const state = tabDiscoveryByUrl[url];
      if (!state) continue;
      if (state.promotionTabs.length > 1 && !state.selectedMode) {
        setLocalError(
          `Link có ${state.promotionTabs.length} tab Promotion — hãy chọn tab Promotion bạn muốn ở ô lựa chọn bên dưới (hoặc chọn "Tất cả ${state.promotionTabs.length} tab Promotion").`,
        );
        return;
      }
      if (state.selectedMode === '__ALL_PROMO__' && state.promotionTabs.length > 0) {
        tabSelections[url] = state.promotionTabs.map((t) => t.gid);
      } else if (state.selectedMode.startsWith('gid:')) {
        tabSelections[url] = [state.selectedMode.slice(4)];
      }
    }

    setLocalError(null);
    setLocalNotice(null);
    setBatchImportResults(null);
    setIsImporting(true);
    try {
      const res = await onImportScriptLinks(
        validLinkUrls,
        Object.keys(tabSelections).length > 0 ? tabSelections : undefined,
      );
      setBatchImportResults(res.results);
      hydrateTabPickerFromResults(res.results);
      const okLinks = res.results.filter((r) => r.ok).length;
      const failedResults = res.results.filter((r) => !r.ok);
      if (failedResults.length > 0) {
        // Giữ lại các link bị lỗi / chờ chọn tab để người dùng chọn tiếp
        setLinkInputs(failedResults.map((r) => r.url));
        setLocalNotice(
          `Đã nhập ${res.importedCount} kịch bản từ ${okLinks}/${res.results.length} link. Còn ${failedResults.length} link cần kiểm tra hoặc chọn tab bên trên.`,
        );
      } else {
        setLinkInputs(['']);
        setLocalNotice(
          `Đã nhận ${res.importedCount} kịch bản từ ${okLinks} link! Chuyển sang Bước 02 để chọn Thư mục Nguồn và bấm Chia Folder.`,
        );
      }
    } catch (err) {
      const maybeResults = (err as Error & { results?: BatchLinkImportItemResult[] }).results;
      if (maybeResults) {
        setBatchImportResults(maybeResults);
        hydrateTabPickerFromResults(maybeResults);
      }
      setLocalError(
        err instanceof Error ? err.message : 'Không thể đọc kịch bản từ link đã nhập.',
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handlePasteSubmit = async (sourceType: 'pasted-table' | 'csv-upload' = 'pasted-table') => {
    if (!pasteText.trim()) {
      setLocalError('Vui lòng dán bảng kịch bản từ Google Sheets / Excel hoặc tải tệp CSV.');
      return;
    }
    setLocalError(null);
    setLocalNotice(null);
    setIsImporting(true);
    try {
      await onImportScriptText({
        rawText: pasteText,
        title: pasteTitle.trim() || undefined,
        sourceType,
      });
      setPasteText('');
      setPasteTitle('');
      setLocalNotice('Đã phân tích bảng kịch bản và tự động ghép source video cho từng cảnh.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể phân tích bảng kịch bản.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleCsvFileSelected = async (file: File) => {
    setLocalError(null);
    setLocalNotice(null);
    try {
      const content = await file.text();
      setPasteText(content);
      if (!pasteTitle.trim()) {
        setPasteTitle(file.name.replace(/\.(csv|tsv|txt)$/i, ''));
      }
      setIsImporting(true);
      await onImportScriptText({
        rawText: content,
        title: pasteTitle.trim() || file.name.replace(/\.(csv|tsv|txt)$/i, ''),
        sourceType: 'csv-upload',
      });
      setPasteText('');
      setPasteTitle('');
      setLocalNotice(`Đã nhập kịch bản từ tệp "${file.name}" và tự động ghép source.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể đọc tệp CSV/TSV.');
    } finally {
      setIsImporting(false);
    }
  };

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

  const handleSelectPickerAsset = async (video: VideoAsset, segment?: SceneSegment) => {
    if (!pickerTarget || !pickerScene) return;
    await patchScene(pickerTarget.scriptId, pickerTarget.sceneId, {
      matchedVideoId: video.id,
      matchedSegmentId: segment?.id,
      matchConfidence: 1,
      matchReason: segment
        ? `Biên tập viên chọn phân cảnh ${segment.startTimecode}–${segment.endTimecode} (${segment.title})`
        : `Biên tập viên chọn thủ công tệp ${video.filename}`,
      needsManualReview: false,
      matchDeviationNote: undefined,
    });
    setPickerTarget(null);
    setPickerQuery('');
  };

  const activeMatchingMode = settings?.matchingMode ?? 'dialogue_flexible';
  const activeThresholdPct = Math.round((settings?.dialogueMatchThreshold ?? 0.7) * 100);
  const manualReviewTotal = useMemo(
    () =>
      scripts.reduce(
        (sum, s) =>
          sum + s.scenes.filter((r) => Boolean(r.needsManualReview && !r.manualApproved)).length,
        0,
      ),
    [scripts],
  );
  const matchedTotal = useMemo(
    () =>
      scripts.reduce(
        (sum, s) =>
          sum + s.scenes.filter((r) => Boolean(r.matchedVideoId && videoMap.has(r.matchedVideoId))).length,
        0,
      ),
    [scripts, videoMap],
  );

  return (
    <div className="space-y-8">
      {/* Khung Nhập Kịch bản tinh gọn */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="h-5 w-5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold tracking-[0.015em] text-amber-50">
              Nhập Kịch bản Quay
            </h2>
          </div>

          <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#08090F]/70 p-1 text-xs">
            <button
              type="button"
              onClick={() => setImportMode('link')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-medium transition-all whitespace-nowrap ${
                importMode === 'link'
                  ? 'lux-btn-gold'
                  : 'text-slate-300 hover:text-amber-100'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Link Sheets / Drive</span>
            </button>
            <button
              type="button"
              onClick={() => setImportMode('paste')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-medium transition-all whitespace-nowrap ${
                importMode === 'paste'
                  ? 'lux-btn-gold'
                  : 'text-slate-300 hover:text-amber-100'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Dán bảng / CSV</span>
            </button>
          </div>
        </div>

        {importMode === 'link' ? (
          <form onSubmit={handleLinkSubmit} className="space-y-4">
            <div className="space-y-3">
              {linkInputs.map((urlVal, idx) => {
                const cleanUrl = urlVal.trim();
                const tabState = cleanUrl ? tabDiscoveryByUrl[cleanUrl] : undefined;
                const promoTabs = tabState?.promotionTabs ?? [];
                const otherTabs = (tabState?.tabs ?? []).filter((t) => !t.isPromotion);
                const showTabSelector =
                  tabState &&
                  !tabState.loading &&
                  (promoTabs.length >= 1 || tabState.tabs.length > 1);

                const selectorOptions = [
                  ...(promoTabs.length > 1
                    ? [
                        {
                          value: '__ALL_PROMO__',
                          label: `Tất cả ${promoTabs.length} tab Promotion`,
                        },
                      ]
                    : []),
                  ...promoTabs.map((t) => ({
                    value: `gid:${t.gid}`,
                    label: `Promotion · ${t.name}`,
                  })),
                  ...otherTabs.map((t) => ({
                    value: `gid:${t.gid}`,
                    label: promoTabs.length > 0 ? `Tab khác · ${t.name}` : t.name,
                  })),
                ];

                return (
                  <div key={idx} className="space-y-2">
                    <div className="flex items-center gap-3">
                      <span className="w-7 shrink-0 text-center text-xs text-slate-500 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <input
                        type="url"
                        value={urlVal}
                        onChange={(e) => handleUpdateLinkRow(idx, e.target.value)}
                        onPaste={(e) => handleLinkRowPaste(idx, e)}
                        placeholder="Dán link Google Sheets / Drive (tự động tìm tab Promotion)..."
                        className="lux-input flex-1 rounded-xl px-4 py-2.5 text-xs"
                      />
                      {linkInputs.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Xóa dòng link #${idx + 1}`}
                          onClick={() => handleRemoveLinkRow(idx)}
                          className="lux-btn-ghost rounded-xl p-2.5 text-slate-400 hover:border-rose-400/40 hover:text-rose-300"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {tabState?.loading && (
                      <div className="flex items-center gap-2 pl-10 text-[11px] text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                        <span>Đang dò các tab &amp; tìm tab Promotion trong file...</span>
                      </div>
                    )}

                    {showTabSelector && (
                      <div className="flex flex-col gap-2 pl-10 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2 text-[11px] min-w-0">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              promoTabs.length > 0 ? 'bg-amber-300' : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate text-slate-300">
                            {promoTabs.length > 1 ? (
                              <>
                                Tìm thấy{' '}
                                <span className="font-semibold text-amber-200 tabular-nums">
                                  {promoTabs.length} tab Promotion
                                </span>
                                {tabState.spreadsheetTitle ? ` (${tabState.spreadsheetTitle})` : ''}
                              </>
                            ) : promoTabs.length === 1 ? (
                              <>
                                Tự động tìm thấy tab{' '}
                                <span className="font-semibold text-amber-200">
                                  {promoTabs[0].name}
                                </span>
                                {tabState.spreadsheetTitle ? ` · ${tabState.spreadsheetTitle}` : ''}
                              </>
                            ) : (
                              <>
                                File có{' '}
                                <span className="font-medium text-amber-100 tabular-nums">
                                  {tabState.tabs.length} tab
                                </span>
                                {tabState.spreadsheetTitle ? ` (${tabState.spreadsheetTitle})` : ''}
                              </>
                            )}
                          </span>
                        </div>

                        <LuxSelect
                          compact
                          ariaLabel="Chọn tab Promotion hoặc tab kịch bản"
                          value={tabState.selectedMode}
                          placeholder={
                            promoTabs.length > 1
                              ? `Chọn tab Promotion (${promoTabs.length} tab)...`
                              : 'Chọn tab muốn nhập...'
                          }
                          onChange={(val) => {
                            setLocalError(null);
                            setTabDiscoveryByUrl((prev) => ({
                              ...prev,
                              [cleanUrl]: {
                                ...prev[cleanUrl],
                                selectedMode: val,
                              },
                            }));
                          }}
                          className="w-full sm:w-80 shrink-0"
                          options={selectorOptions}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleAddLinkRow}
                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  <span>Thêm link</span>
                </button>

                {linkInputs.length > 1 && (
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => {
                      setLinkInputs(['']);
                      setBatchImportResults(null);
                    }}
                    className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-amber-100 disabled:opacity-50"
                  >
                    Xóa ({linkInputs.length})
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={isImporting || validLinkUrls.length === 0}
                className="lux-btn-gold inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
              >
                {isImporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {isImporting
                    ? `Đang đọc ${validLinkUrls.length} link...`
                    : validLinkUrls.length > 1
                      ? `Nhập ${validLinkUrls.length} Link`
                      : 'Nhập Kịch bản'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Tên kịch bản (tùy chọn — bỏ trống tự đọc từ bảng)"
                className="lux-input flex-1 rounded-xl px-4 py-2.5 text-xs"
              />
              <input
                ref={csvFileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleCsvFileSelected(file);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => csvFileInputRef.current?.click()}
                className="lux-btn-ghost inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-medium disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Tải tệp .CSV / .TSV</span>
              </button>
            </div>

            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Quét chọn bảng kịch bản trong Google Sheets hoặc Excel → Ctrl+C → Ctrl+V vào đây..."
              className="lux-input w-full rounded-xl p-4 font-mono text-xs"
            />

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isImporting || !pasteText.trim()}
                onClick={() => void handlePasteSubmit('pasted-table')}
                className="lux-btn-gold inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
              >
                {isImporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{isImporting ? 'Đang xử lý...' : 'Phân tích & Nhập'}</span>
              </button>
            </div>
          </div>
        )}

        {localError && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" strokeWidth={1.5} aria-hidden="true" />
            <span>{localError}</span>
          </div>
        )}

        {localNotice && (
          <div className="lux-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-xl border-amber-300/25 px-4 py-3 text-xs text-amber-100">
            <div className="flex items-start gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80" aria-hidden="true" />
              <span>{localNotice}</span>
            </div>
            {onOpenBatchFolderOrganizer && scripts.length > 0 && (
              <button
                type="button"
                onClick={onOpenBatchFolderOrganizer}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap"
              >
                <span>Sang Bước 02 ({scripts.length} KB)</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {batchImportResults && batchImportResults.some((r) => !r.ok) && (
          <div className="border-t border-amber-200/[0.08] pt-3 space-y-1.5 text-[11px]">
            {batchImportResults
              .filter((item) => !item.ok)
              .map((item, i) => (
                <div key={`${item.url}_${i}`} className="flex items-center justify-between gap-2 text-rose-300">
                  <span className="truncate font-mono max-w-md">{item.url}</span>
                  <span>{item.error}</span>
                </div>
              ))}
          </div>
        )}
      </section>

      {/* Danh sách Kịch bản đã tách & Chi tiết từng cảnh */}
      {activeScript ? (
        <>
          <section className="space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-8 border-b border-white/[0.06] pb-7">
              <div className="flex flex-wrap items-end gap-8 lg:gap-12 min-w-0">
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
                    {scripts.reduce((sum, s) => sum + s.scenes.length, 0)}
                  </div>
                  <div className="mt-2 text-[10px] uppercase tracking-[0.14em] text-slate-400 whitespace-nowrap">
                    Cảnh quay
                  </div>
                </div>

                <div className="h-9 w-px bg-white/[0.07] hidden sm:block" aria-hidden="true" />

                <div>
                  <div className="font-display text-3xl lg:text-4xl font-medium text-amber-100 tabular-nums leading-none">
                    {scripts.reduce(
                      (sum, s) =>
                        sum +
                        s.scenes.filter((r) => r.matchedVideoId && videoMap.has(r.matchedVideoId))
                          .length,
                      0,
                    )}
                    <span className="text-xl lg:text-2xl text-slate-500">
                      /{scripts.reduce((sum, s) => sum + s.scenes.length, 0)}
                    </span>
                  </div>
                  <div className="mt-2 text-[10px] uppercase tracking-[0.14em] text-slate-400 whitespace-nowrap">
                    Đã khớp Source
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {confirmDeleteId === activeScript.id ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteScript(activeScript.id);
                        setConfirmDeleteId(null);
                      }}
                      className="rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 whitespace-nowrap"
                    >
                      Xóa KB này
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="lux-btn-ghost rounded-xl px-3 py-1.5 text-xs whitespace-nowrap"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Xóa kịch bản đang chọn"
                    onClick={() => setConfirmDeleteId(activeScript.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Xóa KB</span>
                  </button>
                )}

                {scripts.length > 1 && onClearAllScripts && (
                  confirmClearAll ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onClearAllScripts();
                          setConfirmClearAll(false);
                          setLocalNotice('Đã xóa toàn bộ kịch bản.');
                        }}
                        className="rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 whitespace-nowrap"
                      >
                        Xác nhận xóa ({scripts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="lux-btn-ghost rounded-xl px-3 py-1.5 text-xs whitespace-nowrap"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300 transition-colors whitespace-nowrap"
                    >
                      <span>Xóa hết</span>
                    </button>
                  )
                )}

                {onNavigateToLibrary && (
                  <button
                    type="button"
                    onClick={onNavigateToLibrary}
                    className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                  >
                    <span>Chọn Nguồn &amp; Chia Folder</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Thanh Chế độ Chia theo Thoại & Bộ lọc Cảnh lệch */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <LuxSelect
                  compact
                  ariaLabel="Chế độ đối chiếu kịch bản"
                  value={activeMatchingMode}
                  onChange={async (val) => {
                    const nextMode = val as 'dialogue_flexible' | 'visual_only';
                    if (onUpdateMatchingSettings) {
                      await onUpdateMatchingSettings({ matchingMode: nextMode });
                    }
                  }}
                  className="w-60"
                  options={[
                    {
                      value: 'dialogue_flexible',
                      label: `Chia theo Thoại (${activeThresholdPct}%)`,
                    },
                    {
                      value: 'visual_only',
                      label: `Khớp Hình ảnh (${activeThresholdPct}%)`,
                    },
                  ]}
                />

                {onRematchAllScripts && videos.length > 0 && (
                  <button
                    type="button"
                    disabled={isRematching}
                    onClick={async () => {
                      setIsRematching(true);
                      setLocalError(null);
                      try {
                        const count = await onRematchAllScripts({
                          matchingMode: activeMatchingMode,
                          dialogueMatchThreshold: activeThresholdPct / 100,
                        });
                        setLocalNotice(
                          `Đã đối chiếu lại ${count} kịch bản theo chế độ ${
                            activeMatchingMode === 'dialogue_flexible' ? 'Thoại linh hoạt' : 'Hình ảnh'
                          } (ngưỡng ${activeThresholdPct}%). Các cảnh khác nhiều đã tách riêng vào mục Duyệt chay ngoài.`,
                        );
                      } catch (err) {
                        setLocalError(
                          err instanceof Error ? err.message : 'Không thể đối chiếu lại kịch bản.',
                        );
                      } finally {
                        setIsRematching(false);
                      }
                    }}
                    className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-amber-200 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isRematching ? 'animate-spin' : ''}`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>{isRematching ? 'Đang khớp lại...' : 'Khớp lại theo Thoại'}</span>
                  </button>
                )}

              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#08090F]/70 p-1">
                  <button
                    type="button"
                    onClick={() => setSceneFilter('all')}
                    className={`rounded-lg px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                      sceneFilter === 'all'
                        ? 'bg-amber-300/[0.14] text-amber-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Tất cả cảnh
                  </button>
                  <button
                    type="button"
                    onClick={() => setSceneFilter('matched')}
                    className={`rounded-lg px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                      sceneFilter === 'matched'
                        ? 'bg-amber-300/[0.14] text-amber-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Đạt ngưỡng ({matchedTotal})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSceneFilter('manual_review')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums ${
                      sceneFilter === 'manual_review'
                        ? 'bg-amber-400/20 text-amber-100'
                        : 'text-amber-200/85 hover:text-amber-100'
                    }`}
                  >
                    {manualReviewTotal > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                    )}
                    <span>Duyệt chay ngoài ({manualReviewTotal})</span>
                  </button>
                </div>

                {manualReviewTotal > 0 && onNavigateToReview && (
                  <button
                    type="button"
                    onClick={onNavigateToReview}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 whitespace-nowrap"
                  >
                    <span>Mở hàng đợi Bước 03</span>
                    <ArrowRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Thanh chọn kịch bản: Chọn từng ô hoặc Chọn hết */}
            {scripts.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-400 tabular-nums">
                  Đang chọn{' '}
                  <span className="font-semibold text-amber-200">{selectedIds.length}</span>/{scripts.length} kịch bản
                </span>
                <div className="flex items-center gap-2">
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
              </div>
            )}

            {/* Nhóm theo từng tên Sheet — tiêu đề đọc trọn vẹn 2 dòng, không cắt cụt */}
            <div className="space-y-7">
              {scriptsByLinkGroup.map((group) => (
                <div key={group.key} className="space-y-3.5">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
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
                      const isAllMatched = matchedCount === sc.scenes.length && sc.scenes.length > 0;
                      const isAllConfirmed = confirmedCount === sc.scenes.length && sc.scenes.length > 0;
                      const dur = sc.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0);
                      return (
                        <article
                          key={sc.id}
                          onClick={() => {
                            onSelectScript(sc.id);
                            setSelectedIds([sc.id]);
                          }}
                          className={`group cursor-pointer flex flex-col justify-between gap-3.5 rounded-2xl border p-5 text-left transition-all duration-200 ${
                            isSelected
                              ? 'border-amber-300/50 bg-[#0A0C16]/85 backdrop-blur-xl shadow-[inset_0_1px_0_0_rgba(253,230,138,0.18),0_16px_40px_-20px_rgba(245,158,11,0.22)]'
                              : 'lux-glass hover:border-amber-200/25'
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[11px] font-semibold tracking-wide text-amber-300 tabular-nums shrink-0">
                                  KB{String(globalIndex + 1).padStart(2, '0')}
                                </span>
                                <span
                                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                    isAllConfirmed
                                      ? 'bg-emerald-400/80'
                                      : isAllMatched
                                        ? 'bg-amber-300'
                                        : 'bg-white/25'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                                  {isAllConfirmed ? 'Đã chốt' : `${confirmedCount}/${sc.scenes.length} chốt`}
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

                            <div className="line-clamp-2 text-[13px] font-medium leading-snug text-amber-50 group-hover:text-amber-100 transition-colors">
                              {sc.title}
                            </div>
                          </div>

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

          {/* Danh sách phân cảnh — hiển thị cho các KB đang chọn */}
          {visibleScripts.length === 0 ? (
            <section className="lux-glass rounded-2xl border-dashed p-10 text-center text-xs text-slate-400">
              Chưa chọn kịch bản nào — bấm vào một thẻ hoặc bấm Chọn hết ở trên để xem chi tiết cảnh quay.
            </section>
          ) : visibleScripts.map((scriptItem, sIdx) => {
            const globalIdx = scripts.findIndex((x) => x.id === scriptItem.id);
            return (
              <section key={scriptItem.id} className="space-y-5">
                {visibleScripts.length > 1 && (
                  <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-white/[0.06] pb-4 pt-2">
                    <div className="flex items-baseline gap-3 min-w-0">
                      <span className="text-xs font-semibold text-amber-300 tabular-nums shrink-0">
                        KB{String((globalIdx >= 0 ? globalIdx : sIdx) + 1).padStart(2, '0')}
                      </span>
                      <h3 className="font-display text-xl lg:text-2xl font-medium text-amber-50 leading-snug">
                        {scriptItem.title}
                      </h3>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {scriptItem.scenes.length} cảnh
                      <span className="mx-2 text-slate-600" aria-hidden="true">/</span>
                      {scriptItem.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0)}s
                    </span>
                  </div>
                )}

                {scriptItem.scenes
                  .filter((scene) => {
                    if (sceneFilter === 'matched') {
                      return Boolean(scene.matchedVideoId && videoMap.has(scene.matchedVideoId));
                    }
                    if (sceneFilter === 'manual_review') {
                      return Boolean(scene.needsManualReview || scene.manualApproved);
                    }
                    return true;
                  })
                  .map((scene) => {
                  const matchedVideo = scene.matchedVideoId
                    ? videoMap.get(scene.matchedVideoId)
                    : undefined;
                  const matchedSegment =
                    matchedVideo && scene.matchedSegmentId
                      ? matchedVideo.segments.find((s) => s.id === scene.matchedSegmentId)
                      : undefined;
                  const spokenSnippet =
                    matchedSegment?.spokenDialogue && matchedSegment.spokenDialogue !== 'Không có thoại'
                      ? matchedSegment.spokenDialogue
                      : matchedVideo?.videoAnalysis?.spokenDialogue &&
                          matchedVideo.videoAnalysis.spokenDialogue !== 'Không có thoại'
                        ? matchedVideo.videoAnalysis.spokenDialogue
                        : undefined;

                  return (
                    <article
                      key={scene.id}
                      className={`lux-glass rounded-2xl p-6 lg:p-7 transition-all duration-200 ${
                        scene.confirmedForEdit
                          ? 'border-amber-300/40'
                          : scene.needsManualReview
                            ? 'border-amber-400/35'
                            : 'hover:border-amber-200/20'
                      }`}
                    >
                      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                        {/* Cột trái: Nội dung Kịch bản (7/12) */}
                        <div className="space-y-4 xl:col-span-7">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/[0.07] pb-3.5">
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                              <span className="font-semibold text-amber-300 tabular-nums">
                                Cảnh {scene.sceneNumber}
                              </span>
                              {scene.timeRange && (
                                <span className="text-slate-300 tabular-nums">
                                  {scene.timeRange}
                                  {scene.durationTargetSec > 0 ? ` (${scene.durationTargetSec}s)` : ''}
                                </span>
                              )}
                              {scene.location && (
                                <span className="font-medium text-slate-100">{scene.location}</span>
                              )}
                              {scene.character && (
                                <span className="text-slate-400">· {scene.character}</span>
                              )}
                            </div>

                            {scene.refCode && (
                              <span className="text-[11px] font-medium text-indigo-300 tabular-nums">
                                {scene.refCode}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                            <div>
                              <div className="text-[11px] font-medium text-slate-400">
                                Cảnh quay &amp; Góc máy
                              </div>
                              <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-100">
                                {scene.visualShot || 'Chưa ghi mô tả cảnh quay.'}
                              </p>
                            </div>

                            <div>
                              <div className="text-[11px] font-medium text-slate-400">
                                Lời thoại
                              </div>
                              <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                                {scene.dialogue || '—'}
                              </p>
                            </div>
                          </div>

                          {scene.hookText && (
                            <div className="pt-1 text-xs">
                              <span className="text-slate-400">Hook · </span>
                              <span className="whitespace-pre-line text-amber-200">{scene.hookText}</span>
                            </div>
                          )}
                        </div>

                        {/* Cột phải: Source đại diện — phân cách bằng đường mảnh */}
                        <div className="flex flex-col justify-between gap-4 xl:col-span-5 xl:border-l xl:border-amber-200/[0.08] xl:pl-6">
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
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="truncate text-xs font-semibold text-amber-50">
                                      {matchedVideo.filename}
                                    </div>
                                    {typeof scene.matchConfidence === 'number' && scene.matchConfidence > 0 && (
                                      <span className="text-[11px] font-medium text-emerald-300/90 tabular-nums shrink-0">
                                        {Math.round(scene.matchConfidence * 100)}%
                                      </span>
                                    )}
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
                                    <div className="text-[11px] text-amber-200">
                                      <span className="tabular-nums">
                                        {matchedSegment.startTimecode}–{matchedSegment.endTimecode}
                                      </span>
                                      <span className="mx-1.5 text-slate-600" aria-hidden="true">/</span>
                                      <span className="text-slate-300">{matchedSegment.title}</span>
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-400 tabular-nums">
                                      Toàn bộ file ({formatTimecode(matchedVideo.metadata.durationSec)})
                                    </div>
                                  )}

                                  {spokenSnippet && (
                                    <p className="line-clamp-2 pt-0.5 text-[11px] leading-relaxed text-slate-300">
                                      <span className="text-slate-500">Thoại clip: </span>
                                      &ldquo;{spokenSnippet}&rdquo;
                                    </p>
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
                          ) : scene.needsManualReview ? (
                            <div className="space-y-2.5 py-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center gap-2 text-xs font-medium ${
                                    scene.manualApproved ? 'text-emerald-300' : 'text-amber-200'
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                      scene.manualApproved
                                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]'
                                        : 'bg-amber-300'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {scene.manualApproved
                                      ? 'Đã duyệt cảnh · Duyệt chay ngoài'
                                      : 'Tách riêng · Duyệt chay ngoài'}
                                  </span>
                                </span>
                                {typeof scene.matchConfidence === 'number' && scene.matchConfidence > 0 && (
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    Ước tính {Math.round(scene.matchConfidence * 100)}%
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] leading-relaxed text-slate-300">
                                {scene.matchDeviationNote ||
                                  scene.matchReason ||
                                  `Thoại hoặc cảnh thực tế khác nhiều (< ngưỡng ${activeThresholdPct}%), cần người dựng duyệt tay.`}
                              </p>
                              {scene.alternativeMatches && scene.alternativeMatches.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="text-slate-500">Gợi ý gần nhất:</span>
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
                                        className="inline-flex items-center gap-1 text-amber-200 hover:text-amber-100 underline decoration-amber-300/30 underline-offset-2"
                                      >
                                        <span className="max-w-[140px] truncate">{altVid.filename}</span>
                                        {altSeg && (
                                          <span className="text-amber-300 tabular-nums">
                                            {altSeg.startTimecode}
                                          </span>
                                        )}
                                        <span className="text-slate-400 tabular-nums">
                                          ({Math.round(alt.score * 100)}%)
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col items-start justify-center gap-1.5 py-2">
                              <span className="text-xs font-medium text-amber-200">
                                Chưa gắn Source cho cảnh này
                              </span>
                              {onNavigateToLibrary && (
                                <button
                                  type="button"
                                  onClick={onNavigateToLibrary}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200"
                                >
                                  <span>Chọn nguồn ở Bước 02</span>
                                  <ArrowRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          )}

                          {/* Ghi chú & Thao tác */}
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
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[11px] font-semibold transition-all whitespace-nowrap ${
                                  scene.confirmedForEdit
                                    ? 'border border-amber-300/45 bg-amber-300/[0.12] text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.12)]'
                                    : 'lux-btn-ghost text-slate-300 hover:border-amber-300/40 hover:text-amber-100'
                                }`}
                              >
                                {scene.confirmedForEdit ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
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
        </>
      ) : (
        <section className="lux-glass rounded-2xl border-dashed p-12 text-center text-xs text-slate-400">
          Chưa có kịch bản nào. Dán link Google Sheets hoặc bảng kịch bản ở trên để bắt đầu.
        </section>
      )}

      {/* Modal chọn Source thủ công cho 1 cảnh */}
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
    </div>
  );
}
