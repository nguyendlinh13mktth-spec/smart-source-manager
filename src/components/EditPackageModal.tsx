import { useMemo, useState } from 'react';
import {
  Archive,
  Download,
  FileCode2,
  FolderPlus,
  HardDrive,
  X,
} from 'lucide-react';
import type { VideoAsset, VideoScriptProject } from '../types/media';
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

const WINDOWS_ROOT_STORAGE_KEY = 'ssm_windows_root_dir';

interface EditPackageModalProps {
  script: VideoScriptProject;
  videos: VideoAsset[];
  onClose: () => void;
  onNotice?: (message: string) => void;
}

export function EditPackageModal({
  script,
  videos,
  onClose,
  onNotice,
}: EditPackageModalProps) {
  const [folderLinkMode, setFolderLinkMode] = useState<FolderLinkMode>('hardlink_0mb');
  const [windowsRootDir, setWindowsRootDir] = useState<string>(() => {
    try {
      return window.localStorage.getItem(WINDOWS_ROOT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const exportSummary = useMemo(
    () => buildEditPackageSummary(script, videos, windowsRootDir),
    [script, videos, windowsRootDir],
  );

  const hasBrowserOnlyPaths = useMemo(
    () => exportSummary.entries.some((e) => !e.video.localDiskPath),
    [exportSummary],
  );

  const handleSaveWindowsRoot = (val: string) => {
    setWindowsRootDir(val);
    try {
      window.localStorage.setItem(WINDOWS_ROOT_STORAGE_KEY, val);
    } catch {
      // ignore storage errors
    }
  };

  const handleExportCutSheetCsv = () => {
    const csv = generateCutListCsv(script, videos);
    const slug = sanitizeAsciiSlug(script.title, 42);
    triggerTextOrBlobDownload(`${slug}_cut_list.csv`, csv, 'text/csv;charset=utf-8;');
    onNotice?.(`Đã tải bảng cắt cảnh ${slug}_cut_list.csv.`);
  };

  const handleDownloadXmlOnly = () => {
    if (exportSummary.entries.length === 0) return;
    const xml = generateFcp7Xml(exportSummary);
    const slug = sanitizeAsciiSlug(script.title, 42);
    triggerTextOrBlobDownload(`${slug}_Premiere_DaVinci.xml`, xml, 'application/xml;charset=utf-8;');
    onNotice?.(
      'Đã tải file .XML (0 Token). Mở Premiere Pro / DaVinci Resolve → File → Import để nạp timeline.',
    );
  };

  const handleDownloadBatOnly = () => {
    if (exportSummary.entries.length === 0) return;
    const bat = generateWindowsFolderBat(exportSummary, {
      mode: folderLinkMode,
      windowsRootDir,
    });
    const slug = sanitizeAsciiSlug(script.title, 42);
    triggerTextOrBlobDownload(
      `Tao_Folder_${slug}.bat`,
      bat,
      'application/x-bat;charset=utf-8;',
    );
    onNotice?.(
      folderLinkMode === 'hardlink_0mb'
        ? 'Đã tải file .BAT tạo folder 0 MB (Hardlink). Đặt file gần thư mục video gốc và bấm đúp để tạo folder riêng cho CapCut.'
        : 'Đã tải file .BAT copy độc lập. Bấm đúp trên Windows để gom bản sao các cảnh vào thư mục riêng.',
    );
  };

  const handleDownloadFullPackageZip = () => {
    if (exportSummary.entries.length === 0) return;
    const slug = sanitizeAsciiSlug(script.title, 36);
    const xml = generateFcp7Xml(exportSummary);
    const bat = generateWindowsFolderBat(exportSummary, {
      mode: folderLinkMode,
      windowsRootDir,
    });
    const csv = generateCutListCsv(script, videos);
    const readme = generateReadmeTxt(exportSummary, folderLinkMode);

    const zipBlob = createStoreZipBlob([
      { name: '00_Huong_Dan_Mo_Nhanh.txt', content: readme },
      { name: '01_Timeline_Premiere_DaVinci.xml', content: xml },
      { name: '02_Tao_Folder_CapCut_0MB.bat', content: bat },
      { name: '03_Bang_Cat_Canh_CutList.csv', content: csv },
    ]);

    triggerTextOrBlobDownload(`GoiDung_${slug}.zip`, zipBlob);
    onNotice?.(
      `Đã tải trọn bộ GoiDung_${slug}.zip (0 Token AI · nhẹ ~15 KB · không nhân đôi dung lượng video).`,
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#040614]/80 p-4 backdrop-blur-md">
      <div className="lux-modal flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-amber-200/[0.08] px-6 py-5">
          <div>
            <h3 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Xuất Gói Dựng
            </h3>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {script.title} — {exportSummary.entries.length}/{script.scenes.length} cảnh có source
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp xuất gói dựng"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-200/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {exportSummary.entries.length === 0 ? (
            <div className="lux-glass-subtle rounded-xl border-amber-300/30 p-4 text-amber-200">
              Chưa có cảnh nào được gắn video source. Hãy chạy xếp source ở Bước 02 hoặc chọn thủ công ít nhất 1 cảnh trước khi xuất.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 border-b border-white/[0.06] pb-5 sm:grid-cols-3 sm:divide-x sm:divide-white/[0.06]">
                <div className="sm:pr-4">
                  <div className="text-[11px] text-slate-400">Token AI tiêu tốn</div>
                  <div className="mt-1 flex items-center gap-2 text-base font-semibold text-amber-200 tabular-nums">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" aria-hidden="true" />
                    <span>0 Token</span>
                  </div>
                </div>
                <div className="sm:px-4">
                  <div className="text-[11px] text-slate-400">Gói tải về</div>
                  <div className="mt-1 text-base font-semibold text-amber-100 tabular-nums">
                    ~15 KB
                  </div>
                </div>
                <div className="sm:pl-4">
                  <div className="text-[11px] text-slate-400">Ổ cứng phát sinh</div>
                  <div className="mt-1 flex items-center gap-2 text-base font-semibold text-amber-200 tabular-nums">
                    {folderLinkMode === 'hardlink_0mb' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {folderLinkMode === 'hardlink_0mb'
                        ? '0 MB (Hardlink)'
                        : formatFileSize(exportSummary.totalEstimatedSourceBytes)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 font-medium text-amber-50">
                  <FolderPlus className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  <span>Cách tạo Thư mục Cảnh riêng cho CapCut / Windows</span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors ${
                      folderLinkMode === 'hardlink_0mb'
                        ? 'border-amber-300/45 bg-amber-300/[0.1]'
                        : 'lux-glass-subtle hover:border-amber-200/20'
                    }`}
                  >
                    <input
                      type="radio"
                      name="folderLinkMode"
                      checked={folderLinkMode === 'hardlink_0mb'}
                      onChange={() => setFolderLinkMode('hardlink_0mb')}
                      className="mt-0.5 accent-amber-300"
                    />
                    <div>
                      <div className="font-medium text-amber-100">
                        Liên kết 0 MB (mklink /H) — Khuyên dùng
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                        Tạo folder cùng ổ đĩa tốn 0 MB dung lượng; xóa folder không mất file gốc.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors ${
                      folderLinkMode === 'copy_standalone'
                        ? 'border-amber-300/45 bg-amber-300/[0.1]'
                        : 'lux-glass-subtle hover:border-amber-200/20'
                    }`}
                  >
                    <input
                      type="radio"
                      name="folderLinkMode"
                      checked={folderLinkMode === 'copy_standalone'}
                      onChange={() => setFolderLinkMode('copy_standalone')}
                      className="mt-0.5 accent-amber-300"
                    />
                    <div>
                      <div className="font-medium text-amber-100">
                        Copy thành bản sao riêng
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                        Dùng khi chép folder sang USB, ổ di động hoặc máy tính khác.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {hasBrowserOnlyPaths && (
                <div className="space-y-2 border-t border-amber-200/[0.08] pt-4">
                  <label className="flex items-center gap-2 font-medium text-amber-50">
                    <HardDrive className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                    <span>Thư mục chứa video gốc trên Windows (tùy chọn)</span>
                  </label>
                  <input
                    type="text"
                    value={windowsRootDir}
                    onChange={(e) => handleSaveWindowsRoot(e.target.value)}
                    placeholder="Ví dụ: D:\QuayDung\Tet2026"
                    className="lux-input w-full rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                  />
                </div>
              )}

              <div className="border-t border-amber-200/[0.08] pt-4">
                <div className="flex items-center justify-between pb-2.5 text-[11px] font-medium text-slate-300">
                  <span>Thứ tự Cảnh xuất ra Timeline (.XML) &amp; Folder</span>
                  {exportSummary.missingScenes.length > 0 && (
                    <span className="text-amber-300 tabular-nums">
                      {exportSummary.missingScenes.length} cảnh chưa gắn source sẽ bỏ qua
                    </span>
                  )}
                </div>
                <div className="max-h-44 divide-y divide-amber-200/[0.06] overflow-y-auto pr-1">
                  {exportSummary.entries.map((entry) => (
                    <div
                      key={`${entry.scene.id}_${entry.order}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-amber-200 tabular-nums">
                          {entry.numberedClipFilename}
                        </span>
                        <div className="truncate text-slate-400">
                          {entry.sourcePathWindows}
                        </div>
                      </div>
                      <span className="shrink-0 text-amber-200 tabular-nums">
                        {formatTimecode(entry.inSec)} – {formatTimecode(entry.outSec)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200/[0.08] px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportSummary.entries.length === 0}
              onClick={handleDownloadXmlOnly}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <FileCode2 className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <span>.XML (Premiere / DaVinci)</span>
            </button>

            <button
              type="button"
              disabled={exportSummary.entries.length === 0}
              onClick={handleDownloadBatOnly}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
              <span>.BAT CapCut</span>
            </button>

            <button
              type="button"
              onClick={handleExportCutSheetCsv}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              <span>.CSV</span>
            </button>
          </div>

          <button
            type="button"
            disabled={exportSummary.entries.length === 0}
            onClick={handleDownloadFullPackageZip}
            className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
          >
            <Archive className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Tải trọn bộ Gói Dựng (.ZIP)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
