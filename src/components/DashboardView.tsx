import { ArrowRight, Check, Database, Layers, Sparkles, X } from 'lucide-react';
import type {
  AICategorySuggestion,
  ActivityLogEntry,
  CategoryNode,
  LibrarySummaryStats,
  SystemCapabilities,
  VideoAsset,
} from '../types/media';
import { StatusText } from './StatusText';

interface DashboardViewProps {
  stats: LibrarySummaryStats;
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  capabilities: SystemCapabilities | null;
  scriptsCount: number;
  matchedScriptScenesCount: number;
  totalScriptScenesCount: number;
  includeScaleArchive: boolean;
  onToggleScaleArchive: (next: boolean) => void;
  isDiscovering: boolean;
  onDiscoverCategories: () => Promise<void>;
  onRespondSuggestion: (id: string, status: 'accepted' | 'dismissed') => Promise<void>;
  onNavigateToLibrary: (categoryFilter?: string) => void;
  onOpenVideo: (videoId: string) => void;
  onOpenFolderStage: (videoId: string) => void;
  onRunBatchShowcase: () => void;
  onNavigateToReview: () => void;
  onNavigateToScripts: () => void;
}

export function DashboardView({
  stats,
  videos,
  suggestions,
  activity,
  capabilities,
  scriptsCount,
  matchedScriptScenesCount,
  totalScriptScenesCount,
  includeScaleArchive,
  onToggleScaleArchive,
  isDiscovering,
  onDiscoverCategories,
  onRespondSuggestion,
  onNavigateToLibrary,
  onOpenVideo,
  onOpenFolderStage,
  onRunBatchShowcase,
  onNavigateToReview,
  onNavigateToScripts,
}: DashboardViewProps) {
  const pendingSuggestions = suggestions.filter((s) => s.status === 'pending');
  const maxCatTotal = Math.max(
    1,
    ...stats.categoryCounts.slice(0, 8).map((c) => c.videoCount + c.segmentCount),
  );

  const recentVideos = videos.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Quy trình 3 bước liền mạch */}
      <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Quy trình làm việc 3 bước (Kịch bản dẫn đường)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Nhận kịch bản cần dựng → Dựa theo kịch bản để nạp &amp; lọc source bằng AI → Kiểm duyệt &amp; xuất bảng cắt cho Editor.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            {capabilities?.demoMode ? 'Chế độ Demo Trình duyệt' : 'Chế độ Windows Local'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="flex flex-col justify-between rounded-md border border-slate-800 bg-slate-950/70 p-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-sky-400">BƯỚC 01</span>
                <span className="font-mono text-xs text-emerald-300 tabular-nums">
                  {scriptsCount} kịch bản · {matchedScriptScenesCount}/{totalScriptScenesCount} cảnh khớp
                </span>
              </div>
              <div className="text-sm font-semibold text-white">Nhận Kịch bản &amp; Yêu cầu Source</div>
              <p className="text-xs leading-relaxed text-slate-400">
                Dán link Google Sheets (hoặc Ctrl+V bảng từ mail khác) để xác định cảnh quay, mã sản phẩm Ref cần tìm &amp; xuất cắt CSV.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToScripts}
              className="mt-4 inline-flex items-center justify-between rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <span>Mở Bước 01: Kịch bản</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-md border border-slate-800 bg-slate-950/70 p-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-emerald-400">BƯỚC 02</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {stats.totalVideos} clip · {stats.pendingAnalysisVideos} chờ AI
                </span>
              </div>
              <div className="text-sm font-semibold text-white">Nạp &amp; Lọc Source theo Kịch bản</div>
              <p className="text-xs leading-relaxed text-slate-400">
                Chọn cả thư mục trên máy hoặc tải clip lên, chạy AI tách cảnh và lọc đúng các source khớp bối cảnh/mã hàng của kịch bản.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToLibrary()}
              className="mt-4 inline-flex items-center justify-between rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
            >
              <span>Mở Bước 02: Kho &amp; Lọc Source</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-md border border-slate-800 bg-slate-950/70 p-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-amber-400">BƯỚC 03</span>
                <span className="font-mono text-xs text-amber-300 tabular-nums">
                  {stats.needsReviewVideos} cần duyệt · {stats.approvedVideos} đã duyệt
                </span>
              </div>
              <div className="text-sm font-semibold text-white">Kiểm duyệt &amp; Chốt Nhãn</div>
              <p className="text-xs leading-relaxed text-slate-400">
                Rà nhanh các phân cảnh AI vừa chấm, chỉnh lại timecode nếu cần rồi bấm Duyệt để đưa về bảng Kịch bản xuất cho Editor.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToReview}
              className="mt-4 inline-flex items-center justify-between rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-white"
            >
              <span>Mở Bước 03: Kiểm duyệt</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Thanh thông tin chế độ vận hành & mô phỏng kho lớn */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800/90 bg-[#111827] px-5 py-3.5">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-100">
            <span>Trạng thái Kho lưu trữ</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono text-xs text-sky-400 tabular-nums">
              {stats.uploadedVideos} Đã tải lên
            </span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {stats.sampleVideos} Kho mẫu minh họa
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Dữ liệu mẫu được tách biệt hoàn toàn với tệp bạn tải lên hoặc quét từ thư mục máy tính.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onToggleScaleArchive(!includeScaleArchive)}
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              includeScaleArchive
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {includeScaleArchive
                ? 'Đang bật Kho mẫu 1.000 video'
                : 'Mô phỏng Kho 1.000 video'}
            </span>
          </button>

          <button
            type="button"
            onClick={onRunBatchShowcase}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>
              {includeScaleArchive ? 'Chạy thử Lô 1.000 Video' : 'Chạy thử Lô nhiều Video'}
            </span>
          </button>
        </div>
      </div>

      {/* Dải KPI chính */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
          <div className="text-xs font-medium text-slate-400">Tổng số Video</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {stats.totalVideos.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.uploadedVideos} tải lên · {stats.sampleVideos} mẫu
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
          <div className="text-xs font-medium text-slate-400">Video đã phân tích</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-sky-400 tabular-nums">
            {stats.analyzedVideos.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.totalVideos > 0
              ? `${Math.round((stats.analyzedVideos / stats.totalVideos) * 100)}% tổng thư viện`
              : '0% đã lập chỉ mục'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
          <div className="text-xs font-medium text-slate-400">Phân cảnh đã tách</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
            {stats.totalSegments.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.approvedSegments.toLocaleString('vi-VN')} phân cảnh đã duyệt
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
          <div className="text-xs font-medium text-slate-400">Chờ phân tích</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-200 tabular-nums">
            {stats.pendingAnalysisVideos.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Chờ chọn để chạy AI</div>
        </div>

        <div className="rounded-lg border border-slate-800/90 bg-[#111827] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Cần duyệt</span>
            {stats.needsReviewVideos > 0 && (
              <button
                type="button"
                onClick={onNavigateToReview}
                className="text-xs font-medium text-amber-400 hover:text-amber-300 whitespace-nowrap"
              >
                Mở hàng đợi
              </button>
            )}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {stats.needsReviewVideos.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.approvedVideos.toLocaleString('vi-VN')} đã duyệt · {stats.rejectedVideos} từ chối
          </div>
        </div>
      </div>

      {/* Lưới phân tích 2 cột */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Phân bổ danh mục */}
        <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Phân bổ theo Danh mục</h2>
              <p className="text-xs text-slate-400">
                Thống kê số lượng ở cả cấp Video và cấp Phân cảnh trên cây danh mục
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToLibrary()}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
            >
              Lọc trong Kho
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {stats.categoryCounts.slice(0, 8).map((item) => {
              const total = item.videoCount + item.segmentCount;
              const pct = Math.max(4, Math.round((total / maxCatTotal) * 100));
              return (
                <button
                  key={item.categoryName}
                  type="button"
                  onClick={() => onNavigateToLibrary(item.categoryName)}
                  className="group block w-full text-left"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200 group-hover:text-sky-300 transition-colors">
                      {item.categoryName}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      {item.videoCount.toLocaleString('vi-VN')} video · {item.segmentCount.toLocaleString('vi-VN')} phân cảnh
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-sky-500/80 group-hover:bg-sky-400 transition-colors"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Đề xuất danh mục từ AI */}
        <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Đề xuất Danh mục từ AI</h2>
              <p className="text-xs text-slate-400">
                Đợi người dùng duyệt — không tự động ghi đè cây danh mục hiện có
              </p>
            </div>
            <button
              type="button"
              disabled={isDiscovering}
              onClick={onDiscoverCategories}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 border border-sky-500/40 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isDiscovering ? 'Đang quét...' : 'Khám phá AI'}</span>
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {pendingSuggestions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Chưa có đề xuất nào đang chờ duyệt. Nhấn &quot;Khám phá AI&quot; để quét các video đã phân tích.
              </div>
            ) : (
              pendingSuggestions.slice(0, 4).map((sug) => (
                <div
                  key={sug.id}
                  className="border-b border-slate-800/70 pb-3 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        {sug.name}
                        {sug.parentCategoryName && (
                          <span className="ml-2 text-xs font-normal text-slate-400">
                            thuộc {sug.parentCategoryName}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        {sug.description}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">{sug.rationale}</p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRespondSuggestion(sug.id, 'accepted')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Thêm vào Danh mục</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespondSuggestion(sug.id, 'dismissed')}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Bỏ qua</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Hàng dưới: Video gần đây & Nhật ký hoạt động */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">Video Gần đây trong Kho</h2>
            <span className="text-xs text-slate-400">Tải lên &amp; Dữ liệu mẫu</span>
          </div>
          <div className="mt-2 divide-y divide-slate-800/70">
            {recentVideos.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-4 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenVideo(v.id)}
                      className="truncate text-sm font-medium text-slate-100 hover:text-sky-300 transition-colors"
                    >
                      {v.filename}
                    </button>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                    <span className={v.origin === 'uploaded' ? 'text-sky-400' : 'text-slate-400'}>
                      {v.origin === 'uploaded' ? 'Tệp đã tải lên' : 'Kho mẫu'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{v.segments.length} phân cảnh</span>
                    {v.videoAnalysis?.mainCategory && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{v.videoAnalysis.mainCategory}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <StatusText status={v.reviewStatus} compact />
                  {v.segments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenFolderStage(v.id)}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                    >
                      Chia thư mục
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenVideo(v.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    <span>Chi tiết</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">Hoạt động Phân tích Gần đây</h2>
            <span className="text-xs text-slate-400">Nhật ký xử lý</span>
          </div>
          <div className="mt-2 divide-y divide-slate-800/70">
            {activity.slice(0, 6).map((entry) => (
              <div key={entry.id} className="py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">{entry.action}</span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {new Date(entry.timestamp).toLocaleDateString('vi-VN')}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-xs text-sky-400/90">{entry.targetTitle}</div>
                <div className="mt-0.5 text-xs text-slate-400">{entry.details}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
