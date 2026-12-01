import { useEffect, useRef, useState } from 'react';
import { Cpu, FolderKey, HardDrive, RotateCcw, Save, Server, Trash2, Type, Upload, X } from 'lucide-react';
import type { EngineSettings, SystemCapabilities } from '../types/media';
import type { CustomFontsConfig } from '../utils/customFonts';
import { LuxSelect } from './LuxSelect';

interface SettingsViewProps {
  settings: EngineSettings;
  capabilities: SystemCapabilities | null;
  localWorkspaceId?: string;
  customFonts: CustomFontsConfig;
  onUploadCustomFont: (slot: 'display' | 'body', file: File) => Promise<void>;
  onDeleteCustomFont: (slot: 'display' | 'body') => Promise<void>;
  onSaveSettings: (settings: EngineSettings) => Promise<void>;
  onResetDemoCatalog: () => Promise<void>;
  onOpenPermissionModal?: () => void;
}

export function SettingsView({
  settings,
  capabilities,
  localWorkspaceId,
  customFonts,
  onUploadCustomFont,
  onDeleteCustomFont,
  onSaveSettings,
  onResetDemoCatalog,
  onOpenPermissionModal,
}: SettingsViewProps) {
  const displayFontInputRef = useRef<HTMLInputElement>(null);
  const bodyFontInputRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<EngineSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'display' | 'body' | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(form);
    setSavedNotice('Đã lưu cấu hình Bộ máy Phân loại AI.');
  };

  const handleFontFile = async (slot: 'display' | 'body', file?: File) => {
    if (!file) return;
    setFontError(null);
    setSavedNotice(null);
    setUploadingSlot(slot);
    try {
      await onUploadCustomFont(slot, file);
      setSavedNotice(
        `Đã áp dụng font ${slot === 'display' ? 'Tiêu đề' : 'Nội dung'} (${file.name}) cho toàn bộ giao diện.`,
      );
    } catch (err) {
      setFontError(err instanceof Error ? err.message : 'Không thể tải tệp font lên.');
    } finally {
      setUploadingSlot(null);
    }
  };

  return (
    <div className="space-y-8">
      {savedNotice && (
        <div className="lux-glass-subtle flex items-center justify-between gap-3 rounded-2xl border-amber-300/25 px-5 py-3 text-xs text-amber-100">
          <div className="flex items-center gap-2.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSavedNotice(null)}
            className="text-slate-400 hover:text-amber-100"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {fontError && (
        <div className="lux-glass-subtle rounded-2xl border-rose-400/30 px-5 py-3 text-xs text-rose-200">
          {fontError}
        </div>
      )}

      {/* Nạp trực tiếp file .OTF / .TTF Việt hóa */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-6 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-2.5">
            <Type className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Font chữ Việt hóa (Lourena &amp; Ronzino)
            </h2>
          </div>
          <span className="text-[11px] text-slate-400 whitespace-nowrap">
            Hỗ trợ trực tiếp file .otf, .ttf, .woff2 từ máy
          </span>
        </div>

        <input
          ref={displayFontInputRef}
          type="file"
          accept=".otf,.ttf,.woff,.woff2"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handleFontFile('display', file);
          }}
        />
        <input
          ref={bodyFontInputRef}
          type="file"
          accept=".otf,.ttf,.woff,.woff2"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handleFontFile('body', file);
          }}
        />

        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:divide-x md:divide-white/[0.06]">
          {/* Slot 1: Display / Lourena */}
          <div className="flex items-center justify-between gap-4 md:pr-8">
            <div className="min-w-0">
              <div className="font-medium text-amber-50">Font Tiêu đề (Lourena)</div>
              <div className="mt-1 truncate text-[11px] text-slate-400">
                {customFonts.display
                  ? `Đang dùng: ${customFonts.display.originalName}`
                  : 'Mặc định: Playfair Display (ưu tiên Lourena nếu máy đã cài hoặc tải tệp lên)'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {customFonts.display && (
                <button
                  type="button"
                  aria-label="Gỡ font tiêu đề"
                  onClick={() => void onDeleteCustomFont('display')}
                  className="lux-btn-ghost rounded-xl p-2 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                disabled={uploadingSlot === 'display'}
                onClick={() => displayFontInputRef.current?.click()}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{uploadingSlot === 'display' ? 'Đang nạp...' : 'Chọn .OTF / .TTF'}</span>
              </button>
            </div>
          </div>

          {/* Slot 2: Body / Ronzino */}
          <div className="flex items-center justify-between gap-4 md:pl-8">
            <div className="min-w-0">
              <div className="font-medium text-amber-50">Font Nội dung (Ronzino)</div>
              <div className="mt-1 truncate text-[11px] text-slate-400">
                {customFonts.body
                  ? `Đang dùng: ${customFonts.body.originalName}`
                  : 'Mặc định: Plus Jakarta Sans (ưu tiên Ronzino nếu máy đã cài hoặc tải tệp lên)'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {customFonts.body && (
                <button
                  type="button"
                  aria-label="Gỡ font nội dung"
                  onClick={() => void onDeleteCustomFont('body')}
                  className="lux-btn-ghost rounded-xl p-2 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                disabled={uploadingSlot === 'body'}
                onClick={() => bodyFontInputRef.current?.click()}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <span>{uploadingSlot === 'body' ? 'Đang nạp...' : 'Chọn .OTF / .TTF'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Cấu hình Bộ máy AI */}
        <form
          onSubmit={handleSubmit}
          className="lux-glass rounded-2xl p-6 lg:p-8 lg:col-span-7 space-y-5 text-xs"
        >
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-4">
            <Cpu className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Cấu hình Bộ máy Phân loại AI
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-slate-400">
                Chu kỳ lấy mẫu khung hình (giây)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={form.defaultSampleIntervalSec}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultSampleIntervalSec: Math.max(1, Number(e.target.value) || 5),
                  })
                }
                className="lux-input w-full rounded-xl px-3.5 py-2.5 text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-slate-400">
                Số khung hình tối đa mỗi Video
              </label>
              <input
                type="number"
                min={2}
                max={24}
                value={form.maxFramesPerVideo}
                onChange={(e) =>
                  setForm({
                    ...form,
                    maxFramesPerVideo: Math.max(2, Math.min(24, Number(e.target.value) || 12)),
                  })
                }
                className="lux-input w-full rounded-xl px-3.5 py-2.5 text-slate-100 tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-slate-400">
                Số luồng xử lý song song khi chạy Lô (1–16 luồng tối ưu ổn định cho 300+ source)
              </label>
              <input
                type="number"
                min={1}
                max={16}
                value={form.batchConcurrency ?? 12}
                onChange={(e) =>
                  setForm({
                    ...form,
                    batchConcurrency: Math.max(1, Math.min(16, Number(e.target.value) || 12)),
                  })
                }
                className="lux-input w-full rounded-xl px-3.5 py-2.5 text-slate-100 tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-slate-300">
            <input
              type="checkbox"
              checked={form.fastBatchMode ?? true}
              onChange={(e) => setForm({ ...form, fastBatchMode: e.target.checked })}
              className="accent-amber-300"
            />
            <span>Chế độ Lô Siêu tốc (nén khung hình 360px khi chạy nhiều video)</span>
          </label>

          <div className="grid grid-cols-1 gap-5 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-slate-400">
                Chế độ chia &amp; khớp Kịch bản
              </label>
              <LuxSelect
                value={form.matchingMode ?? 'dialogue_flexible'}
                onChange={(val) =>
                  setForm({
                    ...form,
                    matchingMode: val as 'dialogue_flexible' | 'visual_only',
                  })
                }
                ariaLabel="Chế độ chia và khớp kịch bản"
                options={[
                  {
                    value: 'dialogue_flexible',
                    label: 'Chia theo Thoại linh hoạt (~70%)',
                  },
                  {
                    value: 'visual_only',
                    label: 'Chỉ phân tích & khớp Hình ảnh',
                  },
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-slate-400">
                Ngưỡng khớp tối thiểu (%) — Mặc định 70%
              </label>
              <input
                type="number"
                min={40}
                max={95}
                step={5}
                value={Math.round((form.dialogueMatchThreshold ?? 0.7) * 100)}
                onChange={(e) => {
                  const pct = Math.max(40, Math.min(95, Number(e.target.value) || 70));
                  setForm({
                    ...form,
                    dialogueMatchThreshold: Number((pct / 100).toFixed(2)),
                  });
                }}
                className="lux-input w-full rounded-xl px-3.5 py-2.5 text-slate-100 tabular-nums"
              />
            </div>

            <p className="sm:col-span-2 text-[11px] leading-relaxed text-slate-400">
              Không yêu cầu đúng 100%: chỉ cần thoại hoặc bối cảnh quay thực tế đạt từ{' '}
              <span className="text-amber-200 font-medium tabular-nums">
                {Math.round((form.dialogueMatchThreshold ?? 0.7) * 100)}%
              </span>{' '}
              trở lên sẽ được ghép tự động. Các cảnh lệch quá xa được tách riêng vào mục Duyệt chay ngoài ở Bước 03.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-slate-400">
              Hướng dẫn Phân loại Mặc định cho AI
            </label>
            <textarea
              rows={3}
              value={form.customClassificationInstructions}
              onChange={(e) =>
                setForm({ ...form, customClassificationInstructions: e.target.value })
              }
              className="lux-input w-full rounded-xl p-3 text-slate-100"
            />
          </div>

          <label className="flex items-center gap-2.5 text-slate-300">
            <input
              type="checkbox"
              checked={form.preferStrictUnknownFallback}
              onChange={(e) =>
                setForm({ ...form, preferStrictUnknownFallback: e.target.checked })
              }
              className="accent-amber-300"
            />
            <span>Trả về &quot;Unknown&quot; khi không quan sát rõ thông tin</span>
          </label>

          <div>
            <label className="mb-1.5 block text-slate-400">
              Thư mục theo dõi cục bộ Windows
            </label>
            <input
              type="text"
              value={form.localWatchDirectory}
              onChange={(e) => setForm({ ...form, localWatchDirectory: e.target.value })}
              className="lux-input w-full rounded-xl px-3.5 py-2.5 text-slate-200"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Lưu cấu hình</span>
            </button>
          </div>
        </form>

        {/* Kiến trúc vận hành & Khả năng hệ thống */}
        <section className="lux-glass rounded-2xl p-6 lg:p-8 lg:col-span-5 space-y-5 text-xs">
          <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-4">
            <Server className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Môi trường Vận hành
            </h2>
          </div>

          {capabilities && (
            <div className="divide-y divide-white/[0.06]">
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-slate-400">Chế độ hiện tại</span>
                <span className="text-amber-200 whitespace-nowrap">
                  {capabilities.supportsLocalDiskScan
                    ? 'Windows Local Web'
                    : `Cloud Preview (${capabilities.serverPlatform ?? 'linux'})`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-slate-400">Gemini API</span>
                <span className="inline-flex items-center gap-2 text-slate-200 whitespace-nowrap">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      capabilities.geminiConfigured ? 'bg-emerald-400/80' : 'bg-amber-300/80'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{capabilities.geminiConfigured ? 'Đã cấu hình' : 'Chưa phát hiện'}</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-slate-400">Mô hình Gemini</span>
                <span className="text-slate-200 tabular-nums whitespace-nowrap">{capabilities.geminiModel}</span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-slate-400">Lưu trữ</span>
                <span className="text-slate-200 text-right whitespace-nowrap">JSON (Sẵn sàng SQLite)</span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-slate-400">FFmpeg / CUDA</span>
                <span className="text-amber-200 whitespace-nowrap">
                  {capabilities.ffmpegAvailable ? 'Đã kích hoạt' : 'Sẵn sàng Windows Local'}
                </span>
              </div>
              {localWorkspaceId && (
                <div className="flex items-center justify-between gap-4 py-3">
                  <span className="text-slate-400">Phiên máy cục bộ</span>
                  <span className="text-slate-200 tabular-nums whitespace-nowrap">
                    Độc lập ({localWorkspaceId})
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="border-t border-white/[0.06] pt-4 space-y-2 text-slate-400">
            <div className="flex items-center gap-2 font-medium text-amber-50">
              <HardDrive className="h-3.5 w-3.5 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
              <span>Bảo toàn tệp gốc</span>
            </div>
            <p className="leading-relaxed">
              Video nguồn tải lên hoặc liên kết từ máy được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hay xóa khi duyệt.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-4">
            {onOpenPermissionModal && (
              <button
                type="button"
                onClick={onOpenPermissionModal}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
              >
                <FolderKey className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Quyền Truy cập Máy</span>
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await onResetDemoCatalog();
                setSavedNotice('Đã dọn sạch kho video và kịch bản về trạng thái trống ban đầu.');
              }}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-slate-300 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Dọn sạch Kho làm việc</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
