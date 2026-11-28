import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileSpreadsheet,
  Film,
  FolderOpen,
  Link2,
  Loader2,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BatchLinkImportItemResult,
  SceneSegment,
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { formatTimecode } from '../types/media';
import { formatScriptGroupSheetName } from '../utils/scriptSourceLabel';
import { MediaThumbnail } from './MediaThumbnail';

interface ScriptPlannerViewProps {
  scripts: VideoScriptProject[];
  selectedScriptId: string | null;
  videos: VideoAsset[];
  includeScaleArchive?: boolean;
  onToggleScaleArchive?: (next: boolean) => void;
  onSelectScript: (id: string) => void;
  onImportScriptLinks: (
    urls: string[],
    overrideIncludeScale?: boolean,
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
  onOpenBatchFolderOrganizer?: () => void;
}

const SIMULATED_SINGLE_LINK_FIVE_SCRIPTS =
  'https://docs.google.com/spreadsheets/d/demo-1-link-5-kich-ban-gop/edit?gid=0';

const SIMULATED_DEMO_SHEET_LINKS = [
  'https://docs.google.com/spreadsheets/d/demo-buoi-quay-01-lookbook-thu-dong/edit?gid=0',
  'https://docs.google.com/spreadsheets/d/demo-buoi-quay-02-livestream-blazer/edit?gid=0',
  'https://docs.google.com/spreadsheets/d/demo-buoi-quay-03-review-chat-lieu/edit?gid=0',
  'https://docs.google.com/spreadsheets/d/demo-buoi-quay-04-sneaker-phu-kien/edit?gid=0',
  'https://docs.google.com/spreadsheets/d/demo-buoi-quay-05-phoi-do-5-cong-thuc/edit?gid=0',
];

const SOURCE_TYPE_LABELS: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Link Sheets / Drive',
  'pasted-table': 'Dán bảng trực tiếp',
  'csv-upload': 'Tải tệp CSV/TSV',
  'sample-template': 'Kịch bản mẫu',
};

export function ScriptPlannerView({
  scripts,
  selectedScriptId,
  videos,
  includeScaleArchive = false,
  onToggleScaleArchive,
  onSelectScript,
  onImportScriptLinks,
  onImportScriptText,
  onUpdateScript,
  onDeleteScript,
  onClearAllScripts,
  onOpenVideo,
  onNavigateToLibrary,
  onOpenBatchFolderOrganizer,
}: ScriptPlannerViewProps) {
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const [importMode, setImportMode] = useState<'link' | 'paste'>('link');
  const [showDemoMenu, setShowDemoMenu] = useState(false);
  const [linkInputs, setLinkInputs] = useState<string[]>(['']);
  const [batchImportResults, setBatchImportResults] = useState<BatchLinkImportItemResult[] | null>(
    null,
  );
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [viewScope, setViewScope] = useState<'single' | 'all'>('single');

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

  const validLinkUrls = useMemo(
    () =>
      Array.from(
        new Set(linkInputs.map((u) => u.trim()).filter(Boolean)),
      ),
    [linkInputs],
  );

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

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validLinkUrls.length === 0) {
      setLocalError('Vui lòng dán ít nhất 1 đường link Google Sheets hoặc Google Drive trước.');
      return;
    }
    setLocalError(null);
    setLocalNotice(null);
    setBatchImportResults(null);
    setIsImporting(true);
    try {
      const res = await onImportScriptLinks(validLinkUrls);
      setBatchImportResults(res.results);
      const okLinks = res.results.filter((r) => r.ok).length;
      const failedResults = res.results.filter((r) => !r.ok);
      if (failedResults.length > 0) {
        // Giữ lại các link bị lỗi để người dùng dễ sửa/bật quyền chia sẻ
        setLinkInputs(failedResults.map((r) => r.url));
        setLocalNotice(
          `Đã nhập ${res.importedCount} kịch bản từ ${okLinks}/${res.results.length} link. Còn ${failedResults.length} link bị lỗi được giữ lại bên trên để bạn kiểm tra.`,
        );
      } else {
        setLinkInputs(['']);
        setLocalNotice(
          `Đã nhận ${res.importedCount} kịch bản từ ${okLinks} link! Chuyển sang Bước 02 để chọn Thư mục Nguồn và bấm Chia Folder.`,
        );
      }
    } catch (err) {
      const maybeResults = (err as Error & { results?: BatchLinkImportItemResult[] }).results;
      if (maybeResults) setBatchImportResults(maybeResults);
      setLocalError(
        err instanceof Error ? err.message : 'Không thể đọc kịch bản từ link đã nhập.',
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleRunSimulatedFiveWithScale = async () => {
    setLocalError(null);
    setLocalNotice(null);
    setBatchImportResults(null);
    setShowDemoMenu(false);
    setLinkInputs(SIMULATED_DEMO_SHEET_LINKS);
    onToggleScaleArchive?.(true);
    setIsImporting(true);
    try {
      const res = await onImportScriptLinks(SIMULATED_DEMO_SHEET_LINKS, true);
      setBatchImportResults(res.results);
      setLocalNotice(
        `Đã nạp ${res.importedCount} kịch bản mẫu cùng kho 1.000 source. Sang Bước 02 để xem sơ đồ chia thư mục.`,
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Không thể chạy thử 5 link giả định.',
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
    });
    setPickerTarget(null);
    setPickerQuery('');
  };

  return (
    <div className="space-y-8">
      {/* Khung Nhập Kịch bản tinh gọn */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-200/[0.08] pb-5">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="h-5 w-5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold tracking-[0.015em] text-amber-50">
              Nhập Kịch bản Quay
            </h2>
          </div>

          <div className="inline-flex rounded-xl border border-amber-200/[0.1] bg-[#060813]/70 p-1 text-xs">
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
            <div className="space-y-2.5">
              {linkInputs.map((urlVal, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <span className="w-7 shrink-0 text-center text-xs text-slate-500 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="url"
                    value={urlVal}
                    onChange={(e) => handleUpdateLinkRow(idx, e.target.value)}
                    onPaste={(e) => handleLinkRowPaste(idx, e)}
                    placeholder="Dán link Google Sheets / Drive (có thể dán nhiều dòng link cùng lúc)..."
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
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="relative flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleAddLinkRow}
                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  <span>Thêm link</span>
                </button>

                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => setShowDemoMenu((v) => !v)}
                  className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-300 disabled:opacity-50 whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
                  <span>Dữ liệu mẫu</span>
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

                {showDemoMenu && (
                  <div className="lux-modal absolute left-0 top-full z-20 mt-2 w-72 rounded-2xl p-2 space-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setLinkInputs([SIMULATED_SINGLE_LINK_FIVE_SCRIPTS]);
                        setBatchImportResults(null);
                        setLocalError(null);
                        setShowDemoMenu(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-slate-200 hover:bg-white/[0.05] hover:text-amber-100"
                    >
                      <span>Điền 1 Link (5 kịch bản gộp)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkInputs(SIMULATED_DEMO_SHEET_LINKS);
                        setBatchImportResults(null);
                        setLocalError(null);
                        setShowDemoMenu(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-slate-200 hover:bg-white/[0.05] hover:text-amber-100"
                    >
                      <span>Điền 5 Link (3–4 kịch bản/link)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunSimulatedFiveWithScale()}
                      className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left font-medium text-amber-200 hover:bg-amber-300/[0.12]"
                    >
                      <span>Chạy thử 5 Link + 1.000 Source</span>
                    </button>
                    {onToggleScaleArchive && (
                      <label className="flex cursor-pointer items-center justify-between border-t border-amber-200/[0.08] px-3.5 pt-2.5 pb-1.5 text-[11px] text-slate-300">
                        <span>Kho 1.000 source mẫu</span>
                        <input
                          type="checkbox"
                          checked={includeScaleArchive}
                          onChange={(e) => onToggleScaleArchive(e.target.checked)}
                          className="accent-amber-400"
                        />
                      </label>
                    )}
                  </div>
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-950/25 px-4 py-3 text-xs text-emerald-100">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" strokeWidth={1.5} aria-hidden="true" />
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
          <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-200/[0.08] pb-5">
              <div className="flex flex-wrap items-center gap-4 min-w-0">
                <span className="font-display text-xl font-semibold text-amber-50">
                  <span className="font-body text-lg tabular-nums">{scripts.length}</span> Kịch bản ·{' '}
                  <span className="font-body text-lg tabular-nums">
                    {scripts.reduce((sum, s) => sum + s.scenes.length, 0)}
                  </span>{' '}
                  cảnh
                </span>

                {scripts.length > 1 && (
                  <div className="inline-flex rounded-xl border border-amber-200/[0.1] bg-[#060813]/70 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setViewScope('single')}
                      className={`rounded-lg px-3 py-1 font-medium whitespace-nowrap transition-all ${
                        viewScope === 'single'
                          ? 'lux-btn-gold'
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
                          ? 'lux-btn-gold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Tất cả ({scripts.length})
                    </button>
                  </div>
                )}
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
                      className="rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                    >
                      Xóa KB này
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="lux-btn-ghost rounded-xl px-3 py-1.5 text-xs"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Xóa kịch bản đang chọn"
                    onClick={() => setConfirmDeleteId(activeScript.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300 transition-colors"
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
                        className="rounded-xl bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                      >
                        Xác nhận xóa ({scripts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="lux-btn-ghost rounded-xl px-3 py-1.5 text-xs"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300 transition-colors"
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

            {/* Nhóm theo từng tên Sheet — ẩn link URL dài thô */}
            <div className="space-y-5">
              {scriptsByLinkGroup.map((group) => (
                <div key={group.key} className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-amber-200 truncate">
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
                              ? 'border-amber-300/50 bg-amber-300/[0.09] shadow-[inset_0_1px_0_0_rgba(253,230,138,0.18)]'
                              : 'border-amber-200/[0.07] bg-white/[0.02] hover:border-amber-200/[0.18] hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-semibold text-amber-300 tabular-nums shrink-0">
                                KB{String(globalIndex + 1).padStart(2, '0')}
                              </span>
                              <span className="truncate text-xs font-medium text-slate-100">
                                {sc.title}
                              </span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                              {sc.scenes.length} cảnh · {dur}s ·{' '}
                              <span className={matchedCount === sc.scenes.length ? 'text-emerald-300' : 'text-amber-200'}>
                                {matchedCount}/{sc.scenes.length} khớp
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

          {/* Danh sách phân cảnh — thẻ kính khói đơn lớp thoáng sạch */}
          {(viewScope === 'all' ? scripts : [activeScript]).map((scriptItem, sIdx) => {
            const globalIdx = scripts.findIndex((x) => x.id === scriptItem.id);
            return (
              <section key={scriptItem.id} className="space-y-5">
                {viewScope === 'all' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/[0.08] pb-3 pt-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-semibold text-amber-300 tabular-nums">
                        KB{String((globalIdx >= 0 ? globalIdx : sIdx) + 1).padStart(2, '0')}
                      </span>
                      <h3 className="font-display truncate text-xl font-semibold text-amber-50">
                        {scriptItem.title}
                      </h3>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {scriptItem.scenes.length} cảnh ·{' '}
                      {scriptItem.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0)}s
                    </span>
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
    </div>
  );
}
