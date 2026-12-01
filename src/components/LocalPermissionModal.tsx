import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FolderKey,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient, type LocalAccessCheckResult } from '../services/apiClient';
import {
  isRunningInIframe,
  listSavedDirectoryHandles,
  removeSavedDirectoryHandle,
  type SavedLocalFolder,
} from '../services/localAccessService';
import type { SystemCapabilities } from '../types/media';

interface LocalPermissionModalProps {
  isOpen: boolean;
  capabilities: SystemCapabilities | null;
  defaultWatchDir: string;
  isBusy: boolean;
  onClose: () => void;
  onRequestBrowserFolderAccess: () => Promise<void>;
  onReauthorizeFolder: (handleId: string) => Promise<void>;
  onScanLocalPath?: (directoryPath: string) => Promise<void>;
}

export function LocalPermissionModal({
  isOpen,
  capabilities,
  defaultWatchDir,
  isBusy,
  onClose,
  onRequestBrowserFolderAccess,
  onReauthorizeFolder,
  onScanLocalPath,
}: LocalPermissionModalProps) {
  const [savedFolders, setSavedFolders] = useState<SavedLocalFolder[]>([]);
  const [localDirInput, setLocalDirInput] = useState(defaultWatchDir);
  const [checkingServer, setCheckingServer] = useState(false);
  const [serverCheck, setServerCheck] = useState<LocalAccessCheckResult | null>(null);

  const inIframe = isRunningInIframe();
  const isWindowsHost = Boolean(capabilities?.supportsLocalDiskScan);

  const refreshHandles = async () => {
    const list = await listSavedDirectoryHandles();
    setSavedFolders(list);
  };

  useEffect(() => {
    if (!isOpen) return;
    setLocalDirInput(defaultWatchDir);
    void refreshHandles();
  }, [isOpen, defaultWatchDir]);

  if (!isOpen) return null;

  const handleCheckServerAccess = async () => {
    if (!localDirInput.trim()) return;
    setCheckingServer(true);
    try {
      const res = await apiClient.checkLocalAccess(localDirInput.trim());
      setServerCheck(res);
    } catch (err) {
      setServerCheck({
        accessible: false,
        isWindowsHost,
        serverPlatform: capabilities?.serverPlatform ?? 'unknown',
        message: err instanceof Error ? err.message : 'Không kiểm tra được máy chủ cục bộ.',
      });
    } finally {
      setCheckingServer(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#040614]/80 p-4 backdrop-blur-md">
      <div className="lux-modal flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b border-amber-200/[0.08] px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-xl border border-amber-300/30 bg-amber-300/[0.1] p-2 text-amber-200">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
                Cấp quyền Truy cập Máy &amp; Kho Source Cục bộ
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Smart Source chỉ đọc để lập chỉ mục &amp; trích khung hình AI — tệp video gốc luôn giữ nguyên vẹn.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Đóng hộp cấp quyền"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-200/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {/* Quyền Trình duyệt đọc Thư mục Video trên Máy */}
          <section className="rounded-2xl border border-amber-200/[0.12] bg-[#080912]/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FolderKey className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <span className="text-sm font-medium text-amber-50">
                  {isWindowsHost
                    ? '1. Quyền đọc Thư mục Video trên Máy (Trình duyệt)'
                    : 'Quyền đọc Thư mục Video trên Máy'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    savedFolders.some((f) => f.permission === 'granted')
                      ? 'bg-emerald-400/80'
                      : 'bg-amber-300/80'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {savedFolders.some((f) => f.permission === 'granted')
                    ? 'Đã cấp quyền đọc'
                    : 'Chờ cấp quyền'}
                </span>
              </span>
            </div>

            <p className="leading-relaxed text-slate-400">
              Bấm nút bên dưới để trình duyệt mở hộp thoại chọn thư mục chứa video nguồn trên máy của bạn.
              Video được xem và tách khung hình AI trực tiếp từ ổ cứng, không tải toàn bộ file gốc lên mạng.
              {inIframe &&
                ' (Khi dùng trong khung preview nhúng, trình duyệt sẽ mở hộp thoại Chọn Thư mục chuẩn cho phiên làm việc hiện tại.)'}
            </p>

            {savedFolders.length > 0 && (
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06] bg-[#05060D]/70 px-3.5">
                {savedFolders.map((folder) => (
                  <div
                    key={folder.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300" strokeWidth={1.5} />
                      <span className="truncate font-medium text-amber-100">{folder.folderName}</span>
                      <span className="text-[11px] text-slate-400">
                        ({folder.permission === 'granted' ? 'Đã cấp quyền' : 'Cần xác nhận lại'})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          await onReauthorizeFolder(folder.id);
                          await refreshHandles();
                        }}
                        className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-amber-200"
                      >
                        <RefreshCw className="h-3 w-3" strokeWidth={1.5} />
                        <span>Cấp lại quyền &amp; Quét</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Gỡ ${folder.folderName}`}
                        onClick={async () => {
                          await removeSavedDirectoryHandle(folder.id);
                          await refreshHandles();
                        }}
                        className="rounded-lg p-1 text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={async () => {
                  await onRequestBrowserFolderAccess();
                  await refreshHandles();
                }}
                className="lux-btn-gold inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs disabled:opacity-60 whitespace-nowrap"
              >
                {isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <FolderKey className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                <span>{isBusy ? 'Đang quét thư mục...' : 'Hỏi quyền & Chọn Thư mục trên Máy'}</span>
              </button>
            </div>
          </section>

          {/* Chỉ hiển thị phần Quét trực tiếp ổ đĩa D:\ khi app chạy cục bộ trên máy Windows */}
          {isWindowsHost && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#080912]/60 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Server className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  <span className="text-sm font-medium text-amber-50">
                    2. Kết nối Máy chủ Local Windows (Quét ổ đĩa D:\ &amp; Hardlink 0 MB)
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
                  <span>Windows Local (Đủ quyền ổ đĩa)</span>
                </span>
              </div>

              <p className="leading-relaxed text-slate-400">
                App đang chạy trực tiếp trên Windows của bạn. Nhập đường dẫn thư mục nguồn bên dưới để xác nhận quyền đọc/ghi và lập chỉ mục trực tiếp không qua hộp thoại trình duyệt.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <HardDrive className="h-4 w-4 shrink-0 text-amber-300/85" strokeWidth={1.5} />
                <input
                  type="text"
                  value={localDirInput}
                  onChange={(e) => setLocalDirInput(e.target.value)}
                  placeholder="Ví dụ: D:\MediaArchive\RawSourceFootage"
                  className="lux-input min-w-[240px] flex-1 rounded-xl px-3.5 py-2 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={checkingServer || !localDirInput.trim()}
                  onClick={() => void handleCheckServerAccess()}
                  className="lux-btn-ghost rounded-xl px-3.5 py-2 text-xs font-medium text-amber-200 disabled:opacity-50 whitespace-nowrap"
                >
                  {checkingServer ? 'Đang kiểm tra...' : 'Kiểm tra Máy chủ Local'}
                </button>
                {serverCheck?.accessible && onScanLocalPath && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      await onScanLocalPath(localDirInput.trim());
                      onClose();
                    }}
                    className="lux-btn-gold rounded-xl px-3.5 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
                  >
                    Quét thư mục này
                  </button>
                )}
              </div>

              {serverCheck && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[11px] leading-relaxed ${
                    serverCheck.accessible
                      ? 'border-emerald-400/30 bg-emerald-950/25 text-emerald-200'
                      : 'border-amber-300/25 bg-amber-300/[0.06] text-amber-100'
                  }`}
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{serverCheck.message}</span>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-amber-200/[0.08] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="lux-btn-ghost rounded-xl px-4 py-2 text-xs font-medium text-slate-300"
          >
            Để sau (Đóng)
          </button>
        </div>
      </div>
    </div>
  );
}
