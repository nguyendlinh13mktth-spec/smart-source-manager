import { useState } from 'react';
import { Cpu, HardDrive, RotateCcw, Save, Server } from 'lucide-react';
import type { EngineSettings, SystemCapabilities } from '../types/media';

interface SettingsViewProps {
  settings: EngineSettings;
  capabilities: SystemCapabilities | null;
  onSaveSettings: (settings: EngineSettings) => Promise<void>;
  onResetDemoCatalog: () => Promise<void>;
}

export function SettingsView({
  settings,
  capabilities,
  onSaveSettings,
  onResetDemoCatalog,
}: SettingsViewProps) {
  const [form, setForm] = useState<EngineSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(form);
    setSavedNotice('Đã lưu cấu hình Bộ máy Phân loại AI.');
  };

  return (
    <div className="space-y-6">
      {savedNotice && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Cấu hình Bộ máy AI */}
        <form
          onSubmit={handleSubmit}
          className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-7 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Cpu className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">
              Cấu hình Bộ máy Phân loại AI
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-400">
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
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Khoảng thời gian trích xuất khung hình đại diện ở chế độ demo trình duyệt.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-slate-400">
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
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Giới hạn kích thước dữ liệu gửi lên Gemini đối với video dài.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-slate-400">
                Số luồng xử lý song song khi chạy Lô nhiều Video (1–12 luồng)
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
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Mặc định 6 luồng AI song song (kết hợp tách khung hình đệm trước). Có thể tăng lên 8–12 luồng nếu API key có hạn mức cao; bản Windows Local (FFmpeg + CUDA) hỗ trợ hàng đợi 16+ luồng không giới hạn bộ nhớ trình duyệt.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-slate-300">
            <input
              type="checkbox"
              checked={form.fastBatchMode ?? true}
              onChange={(e) => setForm({ ...form, fastBatchMode: e.target.checked })}
              className="rounded border-slate-700 bg-slate-900"
            />
            <span>
              Bật Chế độ Lô Siêu tốc (nén khung hình 360px &amp; tối đa 6 khung/video khi chạy nhiều video để tăng tốc gấp ~3 lần)
            </span>
          </label>

          <div>
            <label className="mb-1 block text-slate-400">
              Hướng dẫn Phân loại Mặc định cho AI
            </label>
            <textarea
              rows={3}
              value={form.customClassificationInstructions}
              onChange={(e) =>
                setForm({ ...form, customClassificationInstructions: e.target.value })
              }
              className="w-full rounded border border-slate-700 bg-slate-950 p-2.5 text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2.5 text-slate-300">
            <input
              type="checkbox"
              checked={form.preferStrictUnknownFallback}
              onChange={(e) =>
                setForm({ ...form, preferStrictUnknownFallback: e.target.checked })
              }
              className="rounded border-slate-700 bg-slate-900"
            />
            <span>
              Bắt buộc trả về &quot;Unknown&quot; khi không quan sát rõ thông tin trong khung hình
            </span>
          </label>

          <div>
            <label className="mb-1 block text-slate-400">
              Thư mục theo dõi cục bộ Windows (Dành cho bản triển khai Local)
            </label>
            <input
              type="text"
              value={form.localWatchDirectory}
              onChange={(e) => setForm({ ...form, localWatchDirectory: e.target.value })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lưu cấu hình</span>
            </button>
          </div>
        </form>

        {/* Kiến trúc vận hành & Khả năng hệ thống */}
        <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-5 space-y-4 text-xs">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Server className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">
              Môi trường Vận hành &amp; Kiến trúc Local
            </h2>
          </div>

          {capabilities && (
            <div className="space-y-2.5">
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">Chế độ hiện tại</span>
                <span className="font-mono text-sky-300">
                  {capabilities.demoMode ? 'Demo Trình duyệt (Cloud)' : 'Windows Local Web'}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">Khóa Gemini API</span>
                <span
                  className={`font-mono ${
                    capabilities.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {capabilities.geminiConfigured ? 'Đã cấu hình (Server)' : 'Chưa phát hiện'}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">Mô hình Gemini</span>
                <span className="font-mono text-slate-200">{capabilities.geminiModel}</span>
              </div>
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">Lớp lưu trữ</span>
                <span className="font-mono text-slate-200 text-right">JSON (Sẵn sàng SQLite)</span>
              </div>
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">Bộ xử lý Video</span>
                <span className="font-mono text-slate-200 text-right">
                  BrowserDemoVideoAdapter
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-800/70 pb-2">
                <span className="text-slate-400">FFmpeg / Python / CUDA</span>
                <span className="font-mono text-amber-400">
                  Dành cho bản Windows Local
                </span>
              </div>
            </div>
          )}

          <div className="rounded-md border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 font-medium text-slate-200">
              <HardDrive className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Ghi chú môi trường</span>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-slate-400">
              <li>Chạy lô trình duyệt sử dụng Worker Pool (2–4 luồng), tự động giải phóng bộ nhớ &lt;video&gt;/&lt;canvas&gt; sau mỗi tệp và retry khi gặp giới hạn tốc độ API.</li>
              <li>Môi trường cloud preview chưa cài đặt FFmpeg / FFprobe và Python OpenCV worker.</li>
              <li>Để chạy liên tục 1.000+ video dung lượng lớn trên máy trạm Windows: chuyển adapter sang FFmpeg + NVIDIA NVDEC (giải mã phần cứng), hàng đợi BullMQ/SQLite WAL và lưu cache thumbnail cục bộ.</li>
              <li>Tệp video gốc tải lên được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hoặc xóa khi duyệt.</li>
            </ul>
          </div>

          <div className="border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={async () => {
                await onResetDemoCatalog();
                setSavedNotice('Đã khôi phục kho dữ liệu mẫu; toàn bộ video bạn đã tải lên vẫn được giữ nguyên.');
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Khôi phục Kho mẫu (Giữ lại Video đã tải lên)</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
