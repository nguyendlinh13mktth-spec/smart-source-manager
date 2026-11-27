import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, XCircle } from 'lucide-react';
import type { ReviewStatus, VideoAsset } from '../types/media';
import { formatTimecode } from '../types/media';
import { REVIEW_STATUS_LABELS } from '../utils/libraryMetrics';
import { MediaThumbnail } from './MediaThumbnail';
import { StatusText } from './StatusText';

interface ReviewQueueViewProps {
  videos: VideoAsset[];
  onUpdateStatus: (videoId: string, status: ReviewStatus) => Promise<void>;
  onApproveAllSegments: (video: VideoAsset) => Promise<void>;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onNavigateToScripts?: () => void;
}

const QUEUE_TABS: Array<{ key: ReviewStatus | 'all'; label: string }> = [
  { key: 'needs_review', label: 'Cần duyệt' },
  { key: 'analyzed', label: 'Đã phân tích (Chờ duyệt)' },
  { key: 'pending_analysis', label: 'Chờ phân tích' },
  { key: 'approved', label: 'Đã duyệt' },
  { key: 'rejected', label: 'Từ chối' },
];

export function ReviewQueueView({
  videos,
  onUpdateStatus,
  onApproveAllSegments,
  onOpenVideo,
  onNavigateToScripts,
}: ReviewQueueViewProps) {
  const [activeTab, setActiveTab] = useState<ReviewStatus | 'all'>('needs_review');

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

  const queueItems = useMemo(() => {
    return videos.filter((v) =>
      activeTab === 'all' ? true : v.reviewStatus === activeTab,
    );
  }, [videos, activeTab]);

  return (
    <div className="space-y-5">
      {/* Thanh tab trạng thái */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-[#111827] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-slate-950 p-1">
          {QUEUE_TABS.map((tab) => {
            const count = tab.key === 'all' ? videos.length : counts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.key
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-400">
            Tệp gốc luôn được giữ nguyên.
          </span>
          {onNavigateToScripts && (
            <button
              type="button"
              onClick={onNavigateToScripts}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
            >
              <span>Về Kịch bản chốt &amp; Xuất dựng (.CSV)</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Danh sách duyệt */}
      {queueItems.length === 0 ? (
        <div className="rounded-lg border border-slate-800/90 bg-[#111827] py-14 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-slate-600" aria-hidden="true" />
          <div className="mt-2.5 text-sm font-medium text-slate-200">
            Không có video nào ở mục &quot;{activeTab === 'all' ? 'Tất cả' : REVIEW_STATUS_LABELS[activeTab]}&quot;
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Hãy chuyển sang tab khác hoặc phân tích thêm video trong Kho Video Nguồn.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {queueItems.slice(0, 40).map((video) => (
            <article
              key={video.id}
              className="rounded-lg border border-slate-800/90 bg-[#111827] p-4 space-y-3"
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-start">
                <div className="w-full shrink-0 md:w-52">
                  <MediaThumbnail
                    src={video.thumbnailUrl}
                    alt={video.filename}
                    durationSec={video.metadata.durationSec}
                    origin={video.origin}
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenVideo(video.id)}
                        className="text-sm font-semibold text-white hover:text-sky-300"
                      >
                        {video.filename}
                      </button>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <StatusText status={video.reviewStatus} compact />
                    </div>

                    {video.videoAnalysis && (
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        Độ tin cậy {Math.round(video.videoAnalysis.confidenceScore * 100)}%
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">
                    {video.videoAnalysis?.overallDescription ||
                      'Đang chờ AI phân loại.'}
                  </p>

                  {video.videoAnalysis && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>Danh mục: {video.videoAnalysis.mainCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Sản phẩm: {video.videoAnalysis.productsAppearing.join(', ') || 'Unknown'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {video.segments.length} phân cảnh ({formatTimecode(video.metadata.durationSec)})
                      </span>
                    </div>
                  )}

                  {video.segments.length > 0 && (
                    <div className="divide-y divide-slate-800/70 rounded border border-slate-800 bg-slate-950/60 px-3">
                      {video.segments.slice(0, 4).map((seg) => (
                        <div
                          key={seg.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono text-sky-400 tabular-nums">
                              {seg.startTimecode}–{seg.endTimecode}
                            </span>
                            <span className="mx-2 text-slate-600">/</span>
                            <span className="text-slate-200">{seg.mainAction}</span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <StatusText status={seg.reviewStatus} compact />
                            <button
                              type="button"
                              onClick={() => onOpenVideo(video.id, seg.id)}
                              className="text-sky-400 hover:text-sky-300"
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
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Duyệt tất cả</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(video.id, 'needs_review')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25 whitespace-nowrap"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đánh dấu Cần duyệt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(video.id, 'rejected')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25 whitespace-nowrap"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Từ chối</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenVideo(video.id)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap"
                  >
                    <span>Mở trình kiểm tra</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
