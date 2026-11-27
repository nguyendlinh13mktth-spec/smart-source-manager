import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  Film,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  SceneSegment,
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';
import { formatFileSize, formatTimecode } from '../types/media';
import {
  buildEditPackageSummary,
  createStoreZipBlob,
  generateCutListCsv,
  generateFcp7Xml,
  generateReadmeTxt,
  generateWindowsFolderBat,
  sanitizeAsciiSlug,
  triggerTextOrBlobDownload,
  type FolderLinkMode,
} from '../utils/editPackageExporter';
import { MediaThumbnail } from './MediaThumbnail';

interface ScriptPlannerViewProps {
  scripts: VideoScriptProject[];
  selectedScriptId: string | null;
  videos: VideoAsset[];
  onSelectScript: (id: string) => void;
  onImportScriptLink: (url: string) => Promise<void>;
  onImportScriptText: (params: {
    rawText: string;
    title?: string;
    sourceType?: 'pasted-table' | 'csv-upload';
  }) => Promise<void>;
  onAutoMatchScript: (scriptId: string) => Promise<void>;
  onUpdateScript: (scriptId: string, patch: Partial<VideoScriptProject>) => Promise<void>;
  onDeleteScript: (scriptId: string) => Promise<void>;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onNavigateToLibrary?: () => void;
}

const SOURCE_TYPE_LABELS: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Link Sheets / Drive',
  'pasted-table': 'Dán bảng trực tiếp',
  'csv-upload': 'Tải tệp CSV/TSV',
  'sample-template': 'Kịch bản mẫu',
};

const WINDOWS_ROOT_STORAGE_KEY = 'ssm_windows_root_dir';

export function ScriptPlannerView({
  scripts,
  selectedScriptId,
  videos,
  onSelectScript,
  onImportScriptLink,
  onImportScriptText,
  onAutoMatchScript,
  onUpdateScript,
  onDeleteScript,
  onOpenVideo,
  onNavigateToLibrary,
}: ScriptPlannerViewProps) {
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const [importMode, setImportMode] = useState<'link' | 'paste'>('link');
  const [sheetUrl, setSheetUrl] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isMatching, setIsMatching] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Bộ chọn Source thủ công cho từng cảnh
  const [pickerSceneId, setPickerSceneId] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState<string>('all');

  // Bản nháp ghi chú theo sceneId
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Modal Xuất gói Dựng (0 Token · 0 MB Hardlink)
  const [showExportModal, setShowExportModal] = useState(false);
  const [folderLinkMode, setFolderLinkMode] = useState<FolderLinkMode>('hardlink_0mb');
  const [windowsRootDir, setWindowsRootDir] = useState<string>(() => {
    try {
      return window.localStorage.getItem(WINDOWS_ROOT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const activeScript = useMemo(() => {
    if (scripts.length === 0) return null;
    return scripts.find((s) => s.id === selectedScriptId) ?? scripts[0];
  }, [scripts, selectedScriptId]);

  useEffect(() => {
    if (!activeScript) {
      setNoteDrafts({});
      return;
    }
    const nextDrafts: Record<string, string> = {};
    for (const scene of activeScript.scenes) {
      nextDrafts[scene.id] = scene.editorNote ?? '';
    }
    setNoteDrafts(nextDrafts);
    setConfirmDeleteId(null);
  }, [activeScript]);

  const videoMap = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  const pickerScene = useMemo(
    () => activeScript?.scenes.find((s) => s.id === pickerSceneId) ?? null,
    [activeScript, pickerSceneId],
  );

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

  const matchedCount = useMemo(() => {
    if (!activeScript) return 0;
    return activeScript.scenes.filter((s) => s.matchedVideoId && videoMap.has(s.matchedVideoId)).length;
  }, [activeScript, videoMap]);

  const confirmedCount = useMemo(() => {
    if (!activeScript) return 0;
    return activeScript.scenes.filter((s) => s.confirmedForEdit).length;
  }, [activeScript]);

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sheetUrl.trim()) {
      setLocalError('Vui lòng dán đường link Google Sheets hoặc Google Drive trước.');
      return;
    }
    setLocalError(null);
    setLocalNotice(null);
    setIsImporting(true);
    try {
      await onImportScriptLink(sheetUrl.trim());
      setSheetUrl('');
      setLocalNotice('Đã nhập kịch bản từ link và tự động gợi ý source khớp từng phân cảnh.');
    } catch (err) {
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

  const handleRunAutoMatch = async () => {
    if (!activeScript) return;
    setLocalError(null);
    setLocalNotice(null);
    setIsMatching(true);
    try {
      await onAutoMatchScript(activeScript.id);
      setLocalNotice('AI đã quét lại toàn bộ Kho Video Nguồn và cập nhật gợi ý source cho kịch bản.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể tự động xếp source.');
    } finally {
      setIsMatching(false);
    }
  };

  const patchScene = async (sceneId: string, patch: Partial<ScriptSceneRow>) => {
    if (!activeScript) return;
    const nextScenes = activeScript.scenes.map((s) =>
      s.id === sceneId ? { ...s, ...patch } : s,
    );
    await onUpdateScript(activeScript.id, { scenes: nextScenes });
  };

  const handleSelectPickerAsset = async (video: VideoAsset, segment?: SceneSegment) => {
    if (!pickerScene) return;
    await patchScene(pickerScene.id, {
      matchedVideoId: video.id,
      matchedSegmentId: segment?.id,
      matchConfidence: 1,
      matchReason: segment
        ? `Biên tập viên chọn phân cảnh ${segment.startTimecode}–${segment.endTimecode} (${segment.title})`
        : `Biên tập viên chọn thủ công tệp ${video.filename}`,
    });
    setPickerSceneId(null);
    setPickerQuery('');
  };

  const exportSummary = useMemo(() => {
    if (!activeScript) return null;
    return buildEditPackageSummary(activeScript, videos, windowsRootDir);
  }, [activeScript, videos, windowsRootDir]);

  const hasBrowserOnlyPaths = useMemo(() => {
    if (!exportSummary) return false;
    return exportSummary.entries.some((e) => !e.video.localDiskPath);
  }, [exportSummary]);

  const handleSaveWindowsRoot = (val: string) => {
    setWindowsRootDir(val);
    try {
      window.localStorage.setItem(WINDOWS_ROOT_STORAGE_KEY, val);
    } catch {
      // ignore storage errors
    }
  };

  const handleExportCutSheetCsv = () => {
    if (!activeScript) return;
    const csv = generateCutListCsv(activeScript, videos);
    const slug = sanitizeAsciiSlug(activeScript.title, 42);
    triggerTextOrBlobDownload(`${slug}_cut_list.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleDownloadXmlOnly = () => {
    if (!exportSummary || exportSummary.entries.length === 0) return;
    const xml = generateFcp7Xml(exportSummary);
    const slug = sanitizeAsciiSlug(exportSummary.script.title, 42);
    triggerTextOrBlobDownload(`${slug}_Premiere_DaVinci.xml`, xml, 'application/xml;charset=utf-8;');
    setLocalNotice(
      'Đã tải file .XML (0 Token). Mở Premiere Pro / DaVinci Resolve -> File -> Import để nạp timeline.',
    );
  };

  const handleDownloadBatOnly = () => {
    if (!exportSummary || exportSummary.entries.length === 0) return;
    const bat = generateWindowsFolderBat(exportSummary, {
      mode: folderLinkMode,
      windowsRootDir,
    });
    const slug = sanitizeAsciiSlug(exportSummary.script.title, 42);
    triggerTextOrBlobDownload(
      `Tao_Folder_${slug}.bat`,
      bat,
      'application/x-bat;charset=utf-8;',
    );
    setLocalNotice(
      folderLinkMode === 'hardlink_0mb'
        ? 'Đã tải file .BAT tạo folder 0 MB (Hardlink). Đặt file gần thư mục video gốc và bấm đúp để tạo folder riêng cho CapCut.'
        : 'Đã tải file .BAT copy độc lập. Bấm đúp trên Windows để gom bản sao các cảnh vào thư mục riêng.',
    );
  };

  const handleDownloadFullPackageZip = () => {
    if (!activeScript || !exportSummary || exportSummary.entries.length === 0) return;
    const slug = sanitizeAsciiSlug(activeScript.title, 36);
    const xml = generateFcp7Xml(exportSummary);
    const bat = generateWindowsFolderBat(exportSummary, {
      mode: folderLinkMode,
      windowsRootDir,
    });
    const csv = generateCutListCsv(activeScript, videos);
    const readme = generateReadmeTxt(exportSummary, folderLinkMode);

    const zipBlob = createStoreZipBlob([
      { name: '00_Huong_Dan_Mo_Nhanh.txt', content: readme },
      { name: '01_Timeline_Premiere_DaVinci.xml', content: xml },
      { name: '02_Tao_Folder_CapCut_0MB.bat', content: bat },
      { name: '03_Bang_Cat_Canh_CutList.csv', content: csv },
    ]);

    triggerTextOrBlobDownload(`GoiDung_${slug}.zip`, zipBlob);
    setLocalNotice(
      `Đã tải trọn bộ GoiDung_${slug}.zip (0 Token AI · nhẹ ~15 KB · không nhân đôi dung lượng video).`,
    );
    setShowExportModal(false);
  };

  return (
    <div className="space-y-5">
      {/* Khung Nhập Kịch bản đa nguồn (Hỗ trợ Link từ mọi Mail khác nhau + Dán bảng trực tiếp) */}
      <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-white">
                Nhập Kịch bản Quay &amp; Tự động Xếp Source cho Edit
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Hỗ trợ đúng chuẩn bảng kịch bản 8 cột (Địa điểm, Cảnh, Nhân vật, Lời thoại, Cảnh quay, HOOK TEXT, Thời gian, Ref) và tự ghép với Kho Video Nguồn.
            </p>
          </div>

          <div className="inline-flex rounded-md border border-slate-700 bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setImportMode('link')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                importMode === 'link'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Link Sheets / Drive</span>
            </button>
            <button
              type="button"
              onClick={() => setImportMode('paste')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                importMode === 'paste'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dán bảng / Tải CSV</span>
            </button>
          </div>
        </div>

        {importMode === 'link' ? (
          <form onSubmit={handleLinkSubmit} className="mt-4 space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="url"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="Dán link Google Sheets hoặc Google Drive (ví dụ: https://docs.google.com/spreadsheets/d/...)"
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isImporting}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap"
              >
                {isImporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isImporting ? 'Đang đọc & xếp source...' : 'Nhập Kịch bản từ Link'}</span>
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Dùng được cho Sheet từ <span className="text-slate-200 font-medium">bất kỳ tài khoản Gmail nào khác</span> miễn file đang bật{' '}
              <span className="text-sky-300 font-medium">Chia sẻ → Bất kỳ ai có đường dẫn (Người xem)</span>. Nếu file đang khóa riêng tư nội bộ ở mail khác và chưa bật chia sẻ link, hãy chuyển qua tab{' '}
              <button
                type="button"
                onClick={() => setImportMode('paste')}
                className="text-sky-400 underline hover:text-sky-300"
              >
                Dán bảng / Tải CSV
              </button>{' '}
              để copy-paste trực tiếp trong 3 giây.
            </p>
          </form>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Tên kịch bản (tùy chọn — bỏ trống sẽ tự đọc từ dòng tiêu đề trong bảng)"
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tải tệp .CSV / .TSV</span>
              </button>
            </div>

            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Mở Google Sheets trên bất kỳ tài khoản Gmail nào → Quét chọn toàn bộ bảng kịch bản → Ctrl+C → bấm vào đây và nhấn Ctrl+V..."
              className="w-full rounded-md border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-400">
                Tự động tách đúng các ô xuống dòng và hỗ trợ dán cùng lúc nhiều kịch bản xếp nối tiếp trong 1 sheet.
              </span>
              <button
                type="button"
                disabled={isImporting || !pasteText.trim()}
                onClick={() => void handlePasteSubmit('pasted-table')}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
              >
                {isImporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isImporting ? 'Đang phân tích bảng...' : 'Phân tích & Xếp Source'}</span>
              </button>
            </div>
          </div>
        )}

        {localError && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{localError}</span>
          </div>
        )}

        {localNotice && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>{localNotice}</span>
          </div>
        )}
      </section>

      {/* Thanh chọn Kịch bản & Xuất file cho Editor */}
      {activeScript ? (
        <>
          <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                <select
                  aria-label="Chọn kịch bản"
                  value={activeScript.id}
                  onChange={(e) => onSelectScript(e.target.value)}
                  className="max-w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white focus:border-sky-500 focus:outline-none sm:min-w-[340px]"
                >
                  {scripts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.scenes.length} cảnh)
                    </option>
                  ))}
                </select>

                <span className="text-xs font-medium text-emerald-400">
                  {activeScript.approvalStatus || 'CHỜ DUYỆT'}
                </span>

                <span className="text-xs text-slate-400">
                  {SOURCE_TYPE_LABELS[activeScript.sourceType]}
                </span>

                {activeScript.sourceUrl && (
                  <a
                    href={activeScript.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300"
                  >
                    <span>Mở Sheet gốc</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isMatching}
                  onClick={() => void handleRunAutoMatch()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-60 whitespace-nowrap"
                >
                  {isMatching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isMatching ? 'Đang ghép lại...' : 'AI Tự động Xếp Source'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowExportModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                >
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xuất gói Dựng (XML · Folder 0 MB)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCutSheetCsv}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>.CSV</span>
                </button>

                {confirmDeleteId === activeScript.id ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteScript(activeScript.id);
                        setConfirmDeleteId(null);
                      }}
                      className="rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Xác nhận xóa
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md border border-slate-700 px-2 py-1.5 text-xs text-slate-300 hover:text-white"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Xóa kịch bản này"
                    onClick={() => setConfirmDeleteId(activeScript.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-800 px-2.5 py-1.5 text-xs text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xóa</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
              <div className="flex flex-wrap items-center gap-6 tabular-nums">
                <div>
                  Tổng phân cảnh:{' '}
                  <span className="font-semibold text-white">{activeScript.scenes.length}</span>
                </div>
                <div>
                  Đã có Video Source:{' '}
                  <span className="font-semibold text-sky-400">
                    {matchedCount}/{activeScript.scenes.length}
                  </span>
                </div>
                <div>
                  Đã chốt Edit:{' '}
                  <span className="font-semibold text-emerald-400">
                    {confirmedCount}/{activeScript.scenes.length}
                  </span>
                </div>
                <div>
                  Tổng thời lượng kịch bản:{' '}
                  <span className="font-semibold text-slate-200">
                    {activeScript.scenes.reduce((s, r) => s + (r.durationTargetSec || 0), 0)}s
                  </span>
                </div>
              </div>

              {onNavigateToLibrary && (
                <button
                  type="button"
                  onClick={onNavigateToLibrary}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 whitespace-nowrap"
                >
                  <span>Bước 02: Nạp &amp; Lọc Source cho Kịch bản này</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {(() => {
              const locations = Array.from(
                new Set(activeScript.scenes.map((s) => s.location.trim()).filter(Boolean)),
              );
              const refs = Array.from(
                new Set(activeScript.scenes.map((s) => s.refCode.trim()).filter(Boolean)),
              );
              if (locations.length === 0 && refs.length === 0) return null;
              return (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300">
                  <span className="font-semibold text-slate-400">Từ khóa đang dùng để lọc Source:</span>
                  {locations.length > 0 && (
                    <span>
                      Bối cảnh: <span className="text-sky-300">{locations.join(' · ')}</span>
                    </span>
                  )}
                  {refs.length > 0 && (
                    <span>
                      Mã Ref/SP: <span className="font-mono text-violet-300">{refs.join(', ')}</span>
                    </span>
                  )}
                </div>
              );
            })()}
          </section>

          {/* Bảng Kịch bản & Ghép Source từng phân cảnh */}
          <section className="space-y-3">
            {activeScript.scenes.map((scene) => {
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
                  className={`rounded-lg border bg-[#111827] p-4 transition-colors ${
                    scene.confirmedForEdit
                      ? 'border-emerald-500/40'
                      : 'border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                    {/* Cột trái: Nội dung Kịch bản (7/12) */}
                    <div className="space-y-2.5 xl:col-span-7">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono font-semibold text-sky-300 tabular-nums">
                            Cảnh {scene.sceneNumber}
                          </span>
                          {scene.timeRange && (
                            <span className="font-mono font-medium text-amber-300 tabular-nums">
                              {scene.timeRange}
                              {scene.durationTargetSec > 0 ? ` (${scene.durationTargetSec}s)` : ''}
                            </span>
                          )}
                          {scene.location && (
                            <span className="font-medium text-slate-200">{scene.location}</span>
                          )}
                          {scene.character && (
                            <span className="text-slate-400">· {scene.character}</span>
                          )}
                        </div>

                        {scene.refCode && (
                          <span className="font-mono text-[11px] font-medium text-violet-300">
                            Ref: {scene.refCode}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div>
                          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                            Cảnh quay &amp; Góc máy
                          </div>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-200">
                            {scene.visualShot || 'Chưa ghi mô tả cảnh quay.'}
                          </p>
                        </div>

                        <div>
                          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                            Lời thoại
                          </div>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                            {scene.dialogue || '—'}
                          </p>
                        </div>
                      </div>

                      {scene.hookText && (
                        <div className="rounded border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs">
                          <span className="font-medium text-slate-400">HOOK TEXT: </span>
                          <span className="whitespace-pre-line text-sky-200">{scene.hookText}</span>
                        </div>
                      )}
                    </div>

                    {/* Cột phải: Source Video gợi ý & Điều khiển cho Edit (5/12) */}
                    <div className="flex flex-col justify-between gap-3 rounded-md border border-slate-800 bg-slate-950/70 p-3 xl:col-span-5">
                      {matchedVideo ? (
                        <div className="space-y-2.5">
                          <div className="flex items-start gap-3">
                            <div className="w-32 shrink-0">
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
                                <span className="truncate text-xs font-semibold text-white">
                                  {matchedVideo.filename}
                                </span>
                                {typeof scene.matchConfidence === 'number' && (
                                  <span className="shrink-0 font-mono text-[11px] font-semibold text-sky-400 tabular-nums">
                                    {Math.round(scene.matchConfidence * 100)}%
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                                <FolderOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {matchedVideo.localDiskPath ||
                                    matchedVideo.relativePath ||
                                    matchedVideo.videoAnalysis?.mainCategory ||
                                    'Kho Video Nguồn'}
                                </span>
                              </div>

                              {matchedSegment ? (
                                <div className="text-[11px] text-emerald-300">
                                  <span className="font-mono font-medium tabular-nums">
                                    [{matchedSegment.startTimecode}–{matchedSegment.endTimecode}]
                                  </span>{' '}
                                  <span>{matchedSegment.title}</span>
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-300">
                                  Sử dụng trực tiếp tệp gốc ({formatTimecode(matchedVideo.metadata.durationSec)})
                                </div>
                              )}

                              {scene.matchReason && (
                                <p className="text-[11px] leading-snug text-slate-400">
                                  {scene.matchReason}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Gợi ý source thay thế nhanh */}
                          {scene.alternativeMatches && scene.alternativeMatches.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-2 text-[11px]">
                              <span className="text-slate-500">Gợi ý khác:</span>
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
                                      void patchScene(scene.id, {
                                        matchedVideoId: alt.videoId,
                                        matchedSegmentId: alt.segmentId,
                                        matchConfidence: alt.score,
                                        matchReason: alt.reason,
                                      })
                                    }
                                    title={alt.reason}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-sky-500/50 hover:text-white"
                                  >
                                    <span className="max-w-[140px] truncate">{altVid.filename}</span>
                                    {altSeg && (
                                      <span className="font-mono text-sky-300">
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
                          <span className="text-xs font-medium text-amber-300">
                            Chưa tìm thấy Source tự động phù hợp
                          </span>
                          <p className="text-[11px] text-slate-400">
                            Hãy chọn thủ công bên dưới hoặc quay về Bước 01 nạp thêm video rồi bấm &quot;AI Tự động Xếp Source&quot;.
                          </p>
                          {onNavigateToLibrary && (
                            <button
                              type="button"
                              onClick={onNavigateToLibrary}
                              className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
                            >
                              <span>Quay về Bước 01 nạp thêm Clip</span>
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* Ghi chú editor & Các nút thao tác */}
                      <div className="space-y-2 border-t border-slate-800/80 pt-2">
                        <input
                          type="text"
                          value={noteDrafts[scene.id] ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({ ...prev, [scene.id]: e.target.value }))
                          }
                          onBlur={() => {
                            const draft = noteDrafts[scene.id] ?? '';
                            if (draft !== (scene.editorNote ?? '')) {
                              void patchScene(scene.id, { editorNote: draft });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          placeholder="Ghi chú cho editor (ví dụ: cắt nhịp nhanh 0.8x, chèn zoom)..."
                          className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {matchedVideo && (
                              <button
                                type="button"
                                onClick={() => onOpenVideo(matchedVideo.id, matchedSegment?.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-white"
                              >
                                <Play className="h-3 w-3 text-sky-400" aria-hidden="true" />
                                <span>Xem clip</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setPickerSceneId(scene.id);
                                setPickerQuery('');
                                setPickerCategory('all');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:border-sky-500 hover:text-white"
                            >
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>{matchedVideo ? 'Đổi Source' : 'Chọn Source'}</span>
                            </button>

                            {matchedVideo && (
                              <button
                                type="button"
                                onClick={() =>
                                  void patchScene(scene.id, {
                                    matchedVideoId: undefined,
                                    matchedSegmentId: undefined,
                                    matchConfidence: undefined,
                                    matchReason: undefined,
                                  })
                                }
                                className="rounded px-2 py-1 text-[11px] text-slate-400 hover:text-rose-400"
                              >
                                Gỡ
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void patchScene(scene.id, {
                                confirmedForEdit: !scene.confirmedForEdit,
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              scene.confirmedForEdit
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-slate-900 text-slate-300 border border-slate-700 hover:border-emerald-500/40 hover:text-emerald-300'
                            }`}
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>{scene.confirmedForEdit ? 'Đã chốt Edit' : 'Chốt Edit'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        </>
      ) : (
        <section className="rounded-lg border border-dashed border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
          Chưa có kịch bản nào. Hãy dán link Google Sheets hoặc copy-paste bảng kịch bản ở phía trên để bắt đầu xếp source tự động.
        </section>
      )}

      {/* Modal chọn Source thủ công cho 1 cảnh */}
      {pickerScene && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-lg border border-slate-700 bg-[#0E1420] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">
                  Chọn Source cho Cảnh {pickerScene.sceneNumber}{' '}
                  {pickerScene.timeRange ? `(${pickerScene.timeRange})` : ''}
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {pickerScene.visualShot || pickerScene.dialogue}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng trình chọn Source"
                onClick={() => setPickerSceneId(null)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b border-slate-800/80 px-5 py-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Tìm theo tên file, thư mục, sản phẩm, hành động cảnh quay..."
                  className="w-full rounded-md border border-slate-700 bg-slate-950 py-1.5 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <select
                value={pickerCategory}
                onChange={(e) => setPickerCategory(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                <option value="all">Tất cả thư mục danh mục</option>
                {pickerCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {filteredPickerVideos.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Không tìm thấy video phù hợp với từ khóa lọc.
                </div>
              ) : (
                filteredPickerVideos.map((vid) => (
                  <div
                    key={vid.id}
                    className="rounded-md border border-slate-800 bg-[#111827] p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-28 shrink-0">
                          <MediaThumbnail
                            src={vid.thumbnailUrl}
                            alt={vid.filename}
                            durationSec={vid.metadata.durationSec}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="truncate text-xs font-semibold text-white">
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
                        className="inline-flex items-center gap-1 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 shrink-0"
                      >
                        <span>Chọn cả Video</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {vid.segments.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                        {vid.segments.map((seg) => (
                          <div
                            key={seg.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-950/70 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-mono text-sky-300 tabular-nums">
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
                              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 font-medium text-sky-300 hover:border-sky-500 hover:text-white shrink-0"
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
      {/* Modal Xuất gói Dựng tối ưu 0 Token & 0 MB ổ cứng */}
      {showExportModal && activeScript && exportSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg border border-slate-700 bg-[#0E1420] shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Xuất Gói Dựng Tối ưu (0 Token AI · 0 MB Dung lượng thừa)
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Dùng ngay dữ liệu đã xếp ({exportSummary.entries.length}/
                  {activeScript.scenes.length} cảnh có source) — không gọi thêm AI, không nhân đôi file nặng.
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp xuất gói dựng"
                onClick={() => setShowExportModal(false)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {exportSummary.entries.length === 0 ? (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-amber-200">
                  Chưa có cảnh nào được gắn video source. Hãy bấm &quot;AI Tự động Xếp Source&quot; hoặc chọn thủ công ít nhất 1 cảnh trước khi xuất.
                </div>
              ) : (
                <>
                  {/* Tóm tắt tiết kiệm */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-md border border-slate-800 bg-slate-950/70 p-3">
                      <div className="text-[11px] text-slate-400">Token AI tiêu tốn</div>
                      <div className="mt-0.5 text-sm font-semibold text-emerald-400">0 Token</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Xuất trực tiếp từ bảng đã khớp
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-slate-950/70 p-3">
                      <div className="text-[11px] text-slate-400">Dung lượng gói tải về</div>
                      <div className="mt-0.5 text-sm font-semibold text-sky-400">~15 KB</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Không nén file video vào ZIP
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-800 bg-slate-950/70 p-3">
                      <div className="text-[11px] text-slate-400">Dung lượng ổ cứng phát sinh</div>
                      <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                        {folderLinkMode === 'hardlink_0mb'
                          ? '0 MB (Hardlink)'
                          : formatFileSize(exportSummary.totalEstimatedSourceBytes)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {exportSummary.uniqueVideoCount} tệp gốc được giữ nguyên 100%
                      </div>
                    </div>
                  </div>

                  {/* Tùy chọn cơ chế tạo Folder cho CapCut */}
                  <div className="space-y-2 rounded-md border border-slate-800 bg-[#111827] p-3.5">
                    <div className="flex items-center gap-2 font-semibold text-slate-200">
                      <FolderPlus className="h-4 w-4 text-sky-400" aria-hidden="true" />
                      <span>Cách tạo Thư mục Cảnh riêng cho CapCut / Windows</span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 transition-colors ${
                          folderLinkMode === 'hardlink_0mb'
                            ? 'border-emerald-500/60 bg-emerald-500/10'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="folderLinkMode"
                          checked={folderLinkMode === 'hardlink_0mb'}
                          onChange={() => setFolderLinkMode('hardlink_0mb')}
                          className="mt-0.5 accent-emerald-500"
                        />
                        <div>
                          <div className="font-semibold text-emerald-300">
                            Liên kết 0 MB (mklink /H) — Khuyên dùng
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                            Tạo folder chứa clip <span className="font-mono text-slate-200">01_Canh1_...</span> cùng ổ đĩa mà <strong>tốn 0 MB dung lượng</strong>. CapCut mở như file thật; xóa folder này cũng không mất file gốc.
                          </p>
                        </div>
                      </label>

                      <label
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 transition-colors ${
                          folderLinkMode === 'copy_standalone'
                            ? 'border-sky-500/60 bg-sky-500/10'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="folderLinkMode"
                          checked={folderLinkMode === 'copy_standalone'}
                          onChange={() => setFolderLinkMode('copy_standalone')}
                          className="mt-0.5 accent-sky-500"
                        />
                        <div>
                          <div className="font-semibold text-sky-300">
                            Copy thành bản sao riêng (tốn dung lượng)
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                            Dùng khi bạn muốn chép folder sang USB, ổ cứng di động hoặc gửi sang máy tính khác để dựng.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Đường dẫn thư mục gốc trên Windows (nếu nạp qua trình duyệt) */}
                  {hasBrowserOnlyPaths && (
                    <div className="space-y-1.5 rounded-md border border-slate-800 bg-[#111827] p-3.5">
                      <label className="flex items-center gap-2 font-medium text-slate-200">
                        <HardDrive className="h-4 w-4 text-sky-400" aria-hidden="true" />
                        <span>Thư mục chứa video gốc trên máy Windows của bạn (tùy chọn)</span>
                      </label>
                      <input
                        type="text"
                        value={windowsRootDir}
                        onChange={(e) => handleSaveWindowsRoot(e.target.value)}
                        placeholder="Ví dụ: D:\QuayDung\Tet2026 (bỏ trống cũng được — khi chạy file .BAT máy sẽ tự hỏi hoặc lấy cùng thư mục)"
                        className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                      />
                      <p className="text-[11px] text-slate-400">
                        Trình duyệt bảo mật không tự đọc tên ổ đĩa (C:/D:). Điền 1 lần để file .XML và .BAT trỏ thẳng tới đúng thư mục trên máy bạn.
                      </p>
                    </div>
                  )}

                  {/* Xem trước danh sách clip sẽ xếp */}
                  <div className="rounded-md border border-slate-800 bg-slate-950/70">
                    <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2 text-[11px] font-semibold text-slate-300">
                      <span>Thứ tự Cảnh sẽ xuất ra Timeline (.XML) &amp; Folder (CapCut)</span>
                      {exportSummary.missingScenes.length > 0 && (
                        <span className="text-amber-300">
                          {exportSummary.missingScenes.length} cảnh chưa gắn source sẽ bỏ qua
                        </span>
                      )}
                    </div>
                    <div className="max-h-44 divide-y divide-slate-800/70 overflow-y-auto px-3.5">
                      {exportSummary.entries.map((entry) => (
                        <div
                          key={`${entry.scene.id}_${entry.order}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-semibold text-sky-300">
                              {entry.numberedClipFilename}
                            </span>
                            <div className="truncate text-slate-500">
                              Nguồn: {entry.sourcePathWindows}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-emerald-300 tabular-nums">
                            {formatTimecode(entry.inSec)} – {formatTimecode(entry.outSec)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportSummary.entries.length === 0}
                  onClick={handleDownloadXmlOnly}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white disabled:opacity-50"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  <span>Chỉ .XML (Premiere / DaVinci)</span>
                </button>

                <button
                  type="button"
                  disabled={exportSummary.entries.length === 0}
                  onClick={handleDownloadBatOnly}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white disabled:opacity-50"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Chỉ .BAT Folder 0 MB (CapCut)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCutSheetCsv}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>.CSV</span>
                </button>
              </div>

              <button
                type="button"
                disabled={exportSummary.entries.length === 0}
                onClick={handleDownloadFullPackageZip}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tải trọn bộ Gói Dựng (.ZIP)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
