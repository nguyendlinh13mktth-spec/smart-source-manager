import { useRef, useState } from 'react';
import { Cpu, HardDrive, RotateCcw, Save, Server, Trash2, Type, Upload } from 'lucide-react';
import type { EngineSettings, SystemCapabilities } from '../types/media';
import type { CustomFontsConfig } from '../utils/customFonts';

interface SettingsViewProps {
  settings: EngineSettings;
  capabilities: SystemCapabilities | null;
  customFonts: CustomFontsConfig;
  onUploadCustomFont: (slot: 'display' | 'body', file: File) => Promise<void>;
  onDeleteCustomFont: (slot: 'display' | 'body') => Promise<void>;
  onSaveSettings: (settings: EngineSettings) => Promise<void>;
  onResetDemoCatalog: () => Promise<void>;
}

export function SettingsView({
  settings,
  capabilities,
  customFonts,
  onUploadCustomFont,
  onDeleteCustomFont,
  onSaveSettings,
  onResetDemoCatalog,
}: SettingsViewProps) {
  const displayFontInputRef = useRef<HTMLInputElement>(null);
  const bodyFontInputRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<EngineSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'display' | 'body' | null>(null);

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
    <div className="space-y-6">
      {savedNotice && (
        <div className="lux-glass-subtle rounded-xl border-emerald-400/25 px-4 py-2.5 text-xs text-emerald-200">
          {savedNotice}
        </div>
      )}

      {fontError && (
        <div className="lux-glass-subtle rounded-xl border-rose-400/30 px-4 py-2.5 text-xs text-rose-200">
          {fontError}
        </div>
      )}

      {/* Nạp trực tiếp file .OTF / .TTF Việt hóa */}
      <section className="lux-glass rounded-2xl p-6 lg:p-8 space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <Type className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Font chữ Việt hóa (Lourena &amp; Ronzino)
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">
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

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:divide-x md:divide-amber-200/[0.08]">
          {/* Slot 1: Display / Lourena */}
          <div className="flex items-center justify-between gap-4 md:pr-6">
            <div className="min-w-0">
              <div className="font-medium text-amber-50">Font Tiêu đề (Lourena)</div>
              <div className="mt-0.5 truncate text-[11px] text-slate-400">
                {customFonts.display
                  ? `Đang dùng: ${customFonts.display.originalName}`
                  : 'Mặc định: Cormorant Garamond (ưu tiên Lourena nếu máy đã cài)'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {customFonts.display && (
                <button
                  type="button"
                  aria-label="Gỡ font tiêu đề"
                  onClick={() => void onDeleteCustomFont('display')}
                  className="lux-btn-ghost rounded-lg p-2 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                disabled={uploadingSlot === 'display'}
                onClick={() => displayFontInputRef.current?.click()}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{uploadingSlot === 'display' ? 'Đang nạp...' : 'Chọn .OTF / .TTF'}</span>
              </button>
            </div>
          </div>

          {/* Slot 2: Body / Ronzino */}
          <div className="flex items-center justify-between gap-4 md:pl-6">
            <div className="min-w-0">
              <div className="font-medium text-amber-50">Font Nội dung (Ronzino)</div>
              <div className="mt-0.5 truncate text-[11px] text-slate-400">
                {customFonts.body
                  ? `Đang dùng: ${customFonts.body.originalName}`
                  : 'Mặc định: Be Vietnam Pro (ưu tiên Ronzino nếu máy đã cài)'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {customFonts.body && (
                <button
                  type="button"
                  aria-label="Gỡ font nội dung"
                  onClick={() => void onDeleteCustomFont('body')}
                  className="lux-btn-ghost rounded-lg p-2 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                disabled={uploadingSlot === 'body'}
                onClick={() => bodyFontInputRef.current?.click()}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <span>{uploadingSlot === 'body' ? 'Đang nạp...' : 'Chọn .OTF / .TTF'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Cấu hình Bộ máy AI */}
        <form
          onSubmit={handleSubmit}
          className="lux-glass rounded-2xl p-6 lg:p-8 lg:col-span-7 space-y-5 text-xs"
        >
          <div className="flex items-center gap-2.5 border-b border-amber-200/[0.08] pb-4">
            <Cpu className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Cấu hình Bộ máy Phân loại AI
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100 tabular-nums"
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
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100 tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-slate-400">
                Số luồng xử lý song song khi chạy Lô (1–12 luồng)
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={form.batchConcurrency ?? 6}
                onChange={(e) =>
                  setForm({
                    ...form,
                    batchConcurrency: Math.max(1, Math.min(12, Number(e.target.value) || 6)),
                  })
                }
                className="lux-input w-full rounded-lg px-3 py-2 text-slate-100 tabular-nums"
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
              className="lux-input w-full rounded-lg p-2.5 text-slate-100"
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
              className="lux-input w-full rounded-lg px-3 py-2 text-slate-200"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Lưu cấu hình</span>
            </button>
          </div>
        </form>

        {/* Kiến trúc vận hành & Khả năng hệ thống */}
        <section className="lux-glass rounded-2xl p-6 lg:p-8 lg:col-span-5 space-y-5 text-xs">
          <div className="flex items-center gap-2.5 border-b border-amber-200/[0.08] pb-4">
            <Server className="h-4 w-4 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="font-display text-xl lg:text-2xl font-medium text-amber-50">
              Môi trường Vận hành
            </h2>
          </div>

          {capabilities && (
            <div className="divide-y divide-amber-200/[0.06]">
              <div className="flex justify-between py-2.5">
                <span className="text-slate-400">Chế độ hiện tại</span>
                <span className="text-amber-200">
                  {capabilities.demoMode ? 'Demo Trình duyệt' : 'Windows Local Web'}
                </span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-400">Gemini API</span>
                <span
                  className={capabilities.geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}
                >
                  {capabilities.geminiConfigured ? 'Đã cấu hình' : 'Chưa phát hiện'}
                </span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-400">Mô hình Gemini</span>
                <span className="text-slate-200 tabular-nums">{capabilities.geminiModel}</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-400">Lưu trữ</span>
                <span className="text-slate-200 text-right">JSON (Sẵn sàng SQLite)</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-400">FFmpeg / CUDA</span>
                <span className="text-amber-200">Sẵn sàng Windows Local</span>
              </div>
            </div>
          )}

          <div className="border-t border-amber-200/[0.08] pt-4 space-y-1.5 text-slate-400">
            <div className="flex items-center gap-1.5 font-medium text-amber-50">
              <HardDrive className="h-3.5 w-3.5 text-amber-300/80" strokeWidth={1.5} aria-hidden="true" />
              <span>Bảo toàn tệp gốc</span>
            </div>
            <p className="leading-relaxed">
              Video nguồn tải lên hoặc liên kết từ máy được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hay xóa khi duyệt.
            </p>
          </div>

          <div className="border-t border-amber-200/[0.08] pt-4">
            <button
              type="button"
              onClick={async () => {
                await onResetDemoCatalog();
                setSavedNotice('Đã khôi phục kho dữ liệu mẫu; toàn bộ video bạn đã tải lên vẫn được giữ nguyên.');
              }}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Khôi phục Kho mẫu</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
