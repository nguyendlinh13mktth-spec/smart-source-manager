import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  FolderOutput,
  GitMerge,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Trash2,
  Wand2,
  XCircle,
} from 'lucide-react';
import type {
  CategoryNode,
  ReviewStatus,
  SceneSegment,
  VideoAsset,
} from '../types/media';
import {
  formatFileSize,
  formatTimecode,
  parseTimecodeToSec,
} from '../types/media';
import { LuxSelect } from './LuxSelect';
import { StatusText } from './StatusText';

interface VideoDetailViewProps {
  video: VideoAsset | null;
  allVideos: VideoAsset[];
  categories: CategoryNode[];
  initialSegmentId?: string;
  isAnalyzing: boolean;
  isReanalyzingSegment: boolean;
  onSelectVideo: (videoId: string) => void;
  onBackToLibrary: () => void;
  onAnalyzeVideo: (videoId: string, customInstructions?: string) => Promise<void>;
  onReanalyzeSegment: (
    videoId: string,
    segmentId: string,
    customInstructions?: string,
  ) => Promise<void>;
  onSaveVideoPatch: (videoId: string, patch: Partial<VideoAsset>) => Promise<void>;
  onOpenFolderStage: (videoId: string) => void;
}

const SEGMENT_COLORS = [
  'bg-amber-400/20 border-amber-400/60 hover:bg-amber-400/30',
  'bg-amber-300/15 border-amber-300/45 hover:bg-amber-300/25',
  'bg-amber-500/25 border-amber-400/60 hover:bg-amber-500/35',
  'bg-white/[0.08] border-white/25 hover:bg-white/[0.14]',
  'bg-amber-200/15 border-amber-200/40 hover:bg-amber-200/25',
];

const BOUNDARY_SOURCE_LABELS: Record<SceneSegment['boundarySource'], string> = {
  'ai-semantic-grouping': 'Gom nhóm ngữ nghĩa AI (theo khung hình)',
  'manual-edit': 'Chỉnh sửa thủ công bởi biên tập viên',
  'interval-candidate': 'Gợi ý theo khoảng thời gian',
  'sample-catalog': 'Chỉ mục từ kho cục bộ',
};

export function VideoDetailView({
  video,
  allVideos,
  categories,
  initialSegmentId,
  isAnalyzing,
  isReanalyzingSegment,
  onSelectVideo,
  onBackToLibrary,
  onAnalyzeVideo,
  onReanalyzeSegment,
  onSaveVideoPatch,
  onOpenFolderStage,
}: VideoDetailViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopSegment, setLoopSegment] = useState(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | undefined>(
    initialSegmentId,
  );
  const [customInstructions, setCustomInstructions] = useState('');
  const [segmentCustomPrompt, setSegmentCustomPrompt] = useState('');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [boundaryError, setBoundaryError] = useState<string | null>(null);

  const [vidDesc, setVidDesc] = useState('');
  const [vidMainCat, setVidMainCat] = useState('');
  const [vidCategories, setVidCategories] = useState('');
  const [vidSubcategories, setVidSubcategories] = useState('');
  const [vidProducts, setVidProducts] = useState('');
  const [vidTags, setVidTags] = useState('');
  const [vidPeople, setVidPeople] = useState('');
  const [vidLocation, setVidLocation] = useState('');
  const [vidCamera, setVidCamera] = useState('');
  const [vidStyle, setVidStyle] = useState('');
  const [vidUsage, setVidUsage] = useState('');
  const [vidDialogue, setVidDialogue] = useState('');

  const [segTitle, setSegTitle] = useState('');
  const [segStartInput, setSegStartInput] = useState('00:00');
  const [segEndInput, setSegEndInput] = useState('00:10');
  const [segDesc, setSegDesc] = useState('');
  const [segAction, setSegAction] = useState('');
  const [segProducts, setSegProducts] = useState('');
  const [segAngle, setSegAngle] = useState('');
  const [segShotType, setSegShotType] = useState('');
  const [segCategory, setSegCategory] = useState('');
  const [segSubcategory, setSegSubcategory] = useState('');
  const [segTags, setSegTags] = useState('');
  const [segUsage, setSegUsage] = useState('');
  const [segDialogue, setSegDialogue] = useState('');

  const selectedSegment = useMemo(() => {
    if (!video || video.segments.length === 0) return null;
    return (
      video.segments.find((s) => s.id === selectedSegmentId) ?? video.segments[0]
    );
  }, [video, selectedSegmentId]);

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(video?.metadata.durationSec ?? 0, sec));
    setCurrentTimeSec(clamped);
    if (videoRef.current && video?.videoUrl) {
      videoRef.current.currentTime = clamped;
    }
  };

  useEffect(() => {
    if (!video) return;
    if (initialSegmentId && video.segments.some((s) => s.id === initialSegmentId)) {
      setSelectedSegmentId(initialSegmentId);
      const target = video.segments.find((s) => s.id === initialSegmentId);
      if (target) {
        seekTo(target.startTimeSec);
      }
    } else if (video.segments.length > 0) {
      setSelectedSegmentId(video.segments[0].id);
    } else {
      setSelectedSegmentId(undefined);
    }
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setSaveMessage(null);
    setBoundaryError(null);
  }, [video?.id, initialSegmentId]);

  useEffect(() => {
    if (!video?.videoAnalysis) {
      setVidDesc('');
      setVidMainCat('');
      setVidCategories('');
      setVidSubcategories('');
      setVidProducts('');
      setVidTags('');
      setVidPeople('');
      setVidLocation('');
      setVidCamera('');
      setVidStyle('');
      setVidUsage('');
      setVidDialogue('');
      return;
    }
    const va = video.videoAnalysis;
    setVidDesc(va.overallDescription);
    setVidMainCat(va.mainCategory);
    setVidCategories(va.categories.join(', '));
    setVidSubcategories(va.subcategories.join(', '));
    setVidProducts(va.productsAppearing.join(', '));
    setVidTags(va.tags.join(', '));
    setVidPeople(va.peopleAndActivities);
    setVidLocation(va.locationEnvironment);
    setVidCamera(va.cameraAnglesAndShots);
    setVidStyle(va.visualStyle);
    setVidUsage(va.potentialEditingUsage.join(', '));
    setVidDialogue(va.spokenDialogue ?? '');
  }, [video?.id, video?.videoAnalysis]);

  useEffect(() => {
    if (!selectedSegment) return;
    setSegTitle(selectedSegment.title);
    setSegStartInput(selectedSegment.startTimecode);
    setSegEndInput(selectedSegment.endTimecode);
    setSegDesc(selectedSegment.visualDescription);
    setSegAction(selectedSegment.mainAction);
    setSegProducts(selectedSegment.productsVisible.join(', '));
    setSegAngle(selectedSegment.cameraAngle);
    setSegShotType(selectedSegment.shotType);
    setSegCategory(selectedSegment.category);
    setSegSubcategory(selectedSegment.subcategory);
    setSegTags(selectedSegment.tags.join(', '));
    setSegUsage(selectedSegment.potentialEditingUsage);
    setSegDialogue(selectedSegment.spokenDialogue ?? '');
    setBoundaryError(null);
  }, [selectedSegment?.id, selectedSegment?.startTimeSec, selectedSegment?.endTimeSec, selectedSegment?.visualDescription, selectedSegment?.spokenDialogue]);

  useEffect(() => {
    if (!video || video.videoUrl || !isPlaying) return;
    const interval = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = prev + 0.5;
        if (loopSegment && selectedSegment && next >= selectedSegment.endTimeSec) {
          return selectedSegment.startTimeSec;
        }
        if (next >= video.metadata.durationSec) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
    }, 500);
    return () => window.clearInterval(interval);
  }, [video, isPlaying, loopSegment, selectedSegment]);

  const togglePlayback = () => {
    if (!video) return;
    if (video.videoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play();
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((p) => !p);
    }
  };

  if (!video) {
    return (
      <div className="lux-glass rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-300">Hãy chọn một video từ kho để xem chi tiết.</p>
      </div>
    );
  }

  const splitCommaList = (val: string) =>
    val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveVideoLevel = async () => {
    if (!video.videoAnalysis) return;
    await onSaveVideoPatch(video.id, {
      videoAnalysis: {
        ...video.videoAnalysis,
        overallDescription: vidDesc.trim() || 'Unknown',
        mainCategory: vidMainCat.trim() || 'Chưa phân loại',
        categories: splitCommaList(vidCategories),
        subcategories: splitCommaList(vidSubcategories),
        productsAppearing: splitCommaList(vidProducts),
        tags: splitCommaList(vidTags),
        peopleAndActivities: vidPeople.trim() || 'Unknown',
        locationEnvironment: vidLocation.trim() || 'Unknown',
        cameraAnglesAndShots: vidCamera.trim() || 'Unknown',
        visualStyle: vidStyle.trim() || 'Unknown',
        potentialEditingUsage: splitCommaList(vidUsage),
        spokenDialogue: vidDialogue.trim() || undefined,
      },
    });
    setSaveMessage('Đã lưu thông tin phân loại cấp Video.');
  };

  const handleSaveSegment = async (overrideStatus?: ReviewStatus) => {
    if (!selectedSegment) return;
    const startSec = parseTimecodeToSec(segStartInput);
    const endSec = parseTimecodeToSec(segEndInput);

    if (startSec === null || endSec === null || startSec >= endSec) {
      setBoundaryError('Vui lòng nhập mã thời gian MM:SS hợp lệ với Bắt đầu < Kết thúc.');
      return;
    }
    if (endSec > Math.ceil(video.metadata.durationSec)) {
      setBoundaryError(
        `Thời điểm kết thúc không thể vượt quá tổng thời lượng video (${formatTimecode(video.metadata.durationSec)}).`,
      );
      return;
    }

    const boundaryChanged =
      startSec !== selectedSegment.startTimeSec || endSec !== selectedSegment.endTimeSec;

    const updatedSegments = video.segments.map((seg) =>
      seg.id === selectedSegment.id
        ? {
            ...seg,
            title: segTitle.trim() || seg.title,
            startTimeSec: startSec,
            endTimeSec: endSec,
            startTimecode: formatTimecode(startSec),
            endTimecode: formatTimecode(endSec),
            durationSec: Math.max(1, endSec - startSec),
            visualDescription: segDesc.trim() || 'Unknown',
            mainAction: segAction.trim() || 'Unknown',
            productsVisible: splitCommaList(segProducts),
            cameraAngle: segAngle.trim() || 'Unknown',
            shotType: segShotType.trim() || 'Unknown',
            category: segCategory.trim() || 'Chưa phân loại',
            subcategory: segSubcategory.trim() || 'Chung',
            categories: Array.from(
              new Set([segCategory.trim() || 'Chưa phân loại', ...seg.categories.slice(1)]),
            ),
            tags: splitCommaList(segTags),
            potentialEditingUsage: segUsage.trim() || 'B-roll chung',
            spokenDialogue: segDialogue.trim() || undefined,
            reviewStatus: overrideStatus ?? seg.reviewStatus,
            boundarySource: boundaryChanged ? 'manual-edit' : seg.boundarySource,
          }
        : seg,
    );

    await onSaveVideoPatch(video.id, { segments: updatedSegments });
    setBoundaryError(null);
    setSaveMessage(
      overrideStatus
        ? 'Đã cập nhật trạng thái duyệt cho phân cảnh.'
        : 'Đã lưu chỉnh sửa phân cảnh.',
    );
  };

  const handleSplitAtPlayhead = async () => {
    if (!selectedSegment) return;
    const splitPoint = Math.round(currentTimeSec);
    if (splitPoint <= selectedSegment.startTimeSec || splitPoint >= selectedSegment.endTimeSec) {
      setBoundaryError(
        `Hãy đưa kim phát vào bên trong khoảng ${selectedSegment.startTimecode}–${selectedSegment.endTimecode} để tách đôi.`,
      );
      return;
    }

    const firstHalf: SceneSegment = {
      ...selectedSegment,
      title: `${selectedSegment.title} (Phần A)`,
      endTimeSec: splitPoint,
      endTimecode: formatTimecode(splitPoint),
      durationSec: splitPoint - selectedSegment.startTimeSec,
      boundarySource: 'manual-edit',
    };

    const secondHalf: SceneSegment = {
      ...selectedSegment,
      id: `${video.id}_seg_split_${Date.now()}`,
      title: `${selectedSegment.title} (Phần B)`,
      startTimeSec: splitPoint,
      startTimecode: formatTimecode(splitPoint),
      durationSec: selectedSegment.endTimeSec - splitPoint,
      boundarySource: 'manual-edit',
      reviewStatus: 'needs_review',
    };

    const nextSegments = video.segments.flatMap((s) =>
      s.id === selectedSegment.id ? [firstHalf, secondHalf] : [s],
    );
    await onSaveVideoPatch(video.id, { segments: nextSegments });
    setSelectedSegmentId(secondHalf.id);
    setSaveMessage(`Đã tách phân cảnh tại ${formatTimecode(splitPoint)}.`);
  };

  const handleMergeWithNext = async () => {
    if (!selectedSegment) return;
    const idx = video.segments.findIndex((s) => s.id === selectedSegment.id);
    if (idx < 0 || idx >= video.segments.length - 1) {
      setBoundaryError('Hãy chọn một phân cảnh có phân cảnh kế tiếp để gộp.');
      return;
    }
    const nextSeg = video.segments[idx + 1];
    const merged: SceneSegment = {
      ...selectedSegment,
      endTimeSec: nextSeg.endTimeSec,
      endTimecode: nextSeg.endTimecode,
      durationSec: Math.max(1, nextSeg.endTimeSec - selectedSegment.startTimeSec),
      visualDescription: `${selectedSegment.visualDescription} ${nextSeg.visualDescription}`.trim(),
      tags: Array.from(new Set([...selectedSegment.tags, ...nextSeg.tags])),
      boundarySource: 'manual-edit',
    };
    const nextSegments = [
      ...video.segments.slice(0, idx),
      merged,
      ...video.segments.slice(idx + 2),
    ];
    await onSaveVideoPatch(video.id, { segments: nextSegments });
    setSelectedSegmentId(merged.id);
    setSaveMessage('Đã gộp hai phân cảnh liên tiếp.');
  };

  const handleAddCandidateSegment = async () => {
    const start = Math.max(
      0,
      Math.min(Math.round(currentTimeSec), Math.max(0, Math.round(video.metadata.durationSec) - 2)),
    );
    const end = Math.min(Math.round(video.metadata.durationSec), start + 8);
    const created: SceneSegment = {
      id: `${video.id}_seg_man_${Date.now()}`,
      parentVideoId: video.id,
      title: `Phân cảnh ${String(video.segments.length + 1).padStart(2, '0')} — Tạo thủ công`,
      startTimeSec: start,
      endTimeSec: end,
      startTimecode: formatTimecode(start),
      endTimecode: formatTimecode(end),
      durationSec: Math.max(1, end - start),
      thumbnailUrl: video.thumbnailUrl,
      visualDescription: 'Phân cảnh do biên tập viên thêm thủ công.',
      mainAction: 'Unknown',
      productsVisible: ['Unknown'],
      cameraAngle: 'Unknown',
      shotType: 'Unknown',
      category: video.videoAnalysis?.mainCategory || 'Chưa phân loại',
      subcategory: 'Chung',
      categories: [video.videoAnalysis?.mainCategory || 'Chưa phân loại'],
      tags: [],
      potentialEditingUsage: 'Đang chờ mô tả',
      confidenceScore: 1,
      reviewStatus: 'needs_review',
      boundarySource: 'manual-edit',
    };
    await onSaveVideoPatch(video.id, { segments: [...video.segments, created] });
    setSelectedSegmentId(created.id);
    setSaveMessage(`Đã thêm phân cảnh (${created.startTimecode}–${created.endTimecode}).`);
  };

  const handleDeleteSegment = async () => {
    if (!selectedSegment) return;
    const remaining = video.segments.filter((s) => s.id !== selectedSegment.id);
    await onSaveVideoPatch(video.id, { segments: remaining });
    setSelectedSegmentId(remaining[0]?.id);
    setSaveMessage('Đã xóa phân cảnh khỏi dòng thời gian.');
  };

  const activePreviewThumb =
    selectedSegment &&
    currentTimeSec >= selectedSegment.startTimeSec &&
    currentTimeSec <= selectedSegment.endTimeSec
      ? selectedSegment.thumbnailUrl || video.thumbnailUrl
      : video.segments.find(
          (s) => currentTimeSec >= s.startTimeSec && currentTimeSec <= s.endTimeSec,
        )?.thumbnailUrl || video.thumbnailUrl;

  const duration = Math.max(1, video.metadata.durationSec);
  const playheadPct = Math.min(100, Math.max(0, (currentTimeSec / duration) * 100));

  return (
    <div className="space-y-6">
      {/* Thanh chuyển đổi video & thao tác duyệt */}
      <div className="lux-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-6 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBackToLibrary}
            className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Kho Video</span>
          </button>

          <LuxSelect
            compact
            ariaLabel="Chọn video để kiểm tra"
            value={video.id}
            onChange={onSelectVideo}
            className="w-64 sm:w-72"
            options={allVideos.slice(0, 60).map((item) => ({
              value: item.id,
              label: item.filename,
            }))}
          />

          <StatusText status={video.reviewStatus} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(video.segments.length > 0 || video.videoAnalysis) && (
            <button
              type="button"
              onClick={() => onOpenFolderStage(video.id)}
              className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg border-amber-300/35 px-3 py-1.5 text-xs font-medium text-amber-200 whitespace-nowrap"
            >
              <FolderOutput className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Hiệu ứng chia Thư mục</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSaveVideoPatch(video.id, { reviewStatus: 'approved' })}
            className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Duyệt Video</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveVideoPatch(video.id, { reviewStatus: 'rejected' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/25 bg-rose-500/[0.07] px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/[0.14] transition-colors whitespace-nowrap"
          >
            <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>Từ chối</span>
          </button>
        </div>
      </div>

      {saveMessage && (
        <div className="lux-glass-subtle flex items-center gap-2.5 rounded-xl border-amber-300/25 px-4 py-2.5 text-xs text-amber-100">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80" aria-hidden="true" />
          <span>{saveMessage}</span>
        </div>
      )}

      {video.analysisError && (
        <div className="lux-glass-subtle flex items-start gap-2 rounded-xl border-rose-400/30 px-4 py-2.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" strokeWidth={1.5} aria-hidden="true" />
          <div>
            <span className="font-semibold">Lỗi phân tích AI:</span> {video.analysisError}
          </div>
        </div>
      )}

      {/* A. Trình phát Video + B. Phân loại cấp Video */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lux-glass rounded-2xl p-6 lg:col-span-6 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl font-medium text-amber-50">Xem trước Video</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {video.metadata.width > 0
                ? `${video.metadata.width}×${video.metadata.height}`
                : 'Chưa rõ độ phân giải'}{' '}
              · {formatFileSize(video.metadata.sizeBytes)}
            </span>
          </div>

          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-amber-200/[0.1] bg-[#04060E]">
            {video.videoUrl ? (
              <video
                ref={videoRef}
                src={video.videoUrl}
                controls
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurrentTimeSec(t);
                  if (
                    loopSegment &&
                    selectedSegment &&
                    t >= selectedSegment.endTimeSec
                  ) {
                    e.currentTarget.currentTime = selectedSegment.startTimeSec;
                  }
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="relative h-full w-full">
                {activePreviewThumb && (
                  <img
                    src={activePreviewThumb}
                    alt={video.filename}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#05060D]/95 via-[#05060D]/55 to-transparent p-3.5">
                  <div className="text-xs font-medium text-amber-200">
                    Chưa có luồng phát trực tiếp cho tệp liên kết này
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Hãy cấp lại quyền đọc thư mục chứa video ở Bước 02 để trình duyệt phát và tách khung hình AI trực tiếp từ tệp gốc trên máy.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Điều khiển phát & mã thời gian */}
          <div className="lux-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlayback}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-amber-50"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                ) : (
                  <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                <span>{isPlaying ? 'Tạm dừng' : 'Phát'}</span>
              </button>
              <button
                type="button"
                onClick={() => seekTo(currentTimeSec - 1)}
                className="lux-btn-ghost rounded-lg px-2 py-1 text-[11px] text-slate-300 tabular-nums"
              >
                -1s
              </button>
              <button
                type="button"
                onClick={() => seekTo(currentTimeSec + 1)}
                className="lux-btn-ghost rounded-lg px-2 py-1 text-[11px] text-slate-300 tabular-nums"
              >
                +1s
              </button>
              <label className="ml-1 inline-flex items-center gap-1.5 text-xs text-slate-400">
                <input
                  type="checkbox"
                  checked={loopSegment}
                  onChange={(e) => setLoopSegment(e.target.checked)}
                  className="accent-amber-300"
                />
                <span>Lặp phân cảnh đang chọn</span>
              </label>
            </div>

            <div className="text-xs font-semibold text-amber-200 tabular-nums">
              {formatTimecode(currentTimeSec)} / {formatTimecode(duration)}
            </div>
          </div>

          {/* Khung chạy phân tích Gemini */}
          <div className="border-t border-amber-200/[0.08] pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-amber-50">
                Bộ máy Phân loại AI (Gemini)
              </span>
              {video.origin !== 'uploaded' && (
                <span className="text-[11px] text-slate-400">
                  Cấp quyền đọc video trên máy để chạy trích xuất khung hình trực tiếp
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Hướng dẫn phân loại tùy chỉnh (vd: chú ý chất liệu vải, góc máy cận cảnh)..."
                className="lux-input flex-1 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="button"
                disabled={video.origin !== 'uploaded' || isAnalyzing}
                onClick={() => onAnalyzeVideo(video.id, customInstructions)}
                className="lux-btn-gold inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {isAnalyzing
                    ? 'Đang lấy khung hình & phân tích...'
                    : video.videoAnalysis
                      ? 'Phân tích lại với Gemini'
                      : 'Phân tích với Gemini'}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* B. Phân loại cấp Video */}
        <section className="lux-glass rounded-2xl p-6 lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-3.5">
            <div>
              <h2 className="font-display text-xl font-medium text-amber-50">Phân loại Cấp Video</h2>
              <p className="text-xs text-slate-400 tabular-nums">
                {video.videoAnalysis
                  ? `Độ tin cậy ${Math.round(video.videoAnalysis.confidenceScore * 100)}% · Phương thức: ${video.videoAnalysis.analysisMethod}`
                  : 'Chưa phân tích — chạy Gemini để tạo dữ liệu phân loại có cấu trúc'}
              </p>
            </div>
            {video.videoAnalysis && (
              <button
                type="button"
                onClick={handleSaveVideoLevel}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                <Save className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Lưu thông tin Video</span>
              </button>
            )}
          </div>

          {!video.videoAnalysis ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {video.origin === 'uploaded'
                ? 'Nhấn "Phân tích với Gemini" bên trái để trích xuất khung hình đại diện và sinh dữ liệu cấp Video + cấp Phân cảnh.'
                : 'Video đang ở trạng thái Chờ phân tích.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">Mô tả tổng quan nội dung</label>
                <textarea
                  rows={2}
                  value={vidDesc}
                  onChange={(e) => setVidDesc(e.target.value)}
                  className="lux-input w-full rounded-lg p-2 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Danh mục chính</label>
                <input
                  type="text"
                  list="category-options"
                  value={vidMainCat}
                  onChange={(e) => setVidMainCat(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
                <datalist id="category-options">
                  {categories.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Các danh mục gán (phân cách bằng dấu phẩy)</label>
                <input
                  type="text"
                  value={vidCategories}
                  onChange={(e) => setVidCategories(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Danh mục con</label>
                <input
                  type="text"
                  value={vidSubcategories}
                  onChange={(e) => setVidSubcategories(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Sản phẩm xuất hiện</label>
                <input
                  type="text"
                  value={vidProducts}
                  onChange={(e) => setVidProducts(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Nhân vật &amp; Hoạt động</label>
                <input
                  type="text"
                  value={vidPeople}
                  onChange={(e) => setVidPeople(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Bối cảnh / Môi trường quay</label>
                <input
                  type="text"
                  value={vidLocation}
                  onChange={(e) => setVidLocation(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Góc máy &amp; Cỡ cảnh</label>
                <input
                  type="text"
                  value={vidCamera}
                  onChange={(e) => setVidCamera(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Phong cách hình ảnh</label>
                <input
                  type="text"
                  value={vidStyle}
                  onChange={(e) => setVidStyle(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Gợi ý sử dụng dựng phim</label>
                <input
                  type="text"
                  value={vidUsage}
                  onChange={(e) => setVidUsage(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Thẻ nội dung (Tags)</label>
                <input
                  type="text"
                  value={vidTags}
                  onChange={(e) => setVidTags(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">
                  Lời thoại nhận diện cấp Video (dùng để chia &amp; khớp Kịch bản)
                </label>
                <textarea
                  rows={2}
                  value={vidDialogue}
                  onChange={(e) => setVidDialogue(e.target.value)}
                  placeholder="Chưa ghi nhận lời thoại hoặc video không có thoại..."
                  className="lux-input w-full rounded-lg p-2 text-slate-100 placeholder:text-slate-500"
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* C. Dòng thời gian Phân cảnh */}
      <section className="lux-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-medium text-amber-50 tabular-nums">
              Dòng thời gian Phân cảnh ({video.segments.length} phân cảnh)
            </h2>
            <p className="text-xs text-slate-400">
              Nhấn vào khối phân cảnh để kiểm tra &amp; tua nhanh. Ranh giới được tạo từ gom nhóm ngữ nghĩa AI hoặc chỉnh sửa thủ công.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddCandidateSegment}
              className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Thêm phân cảnh</span>
            </button>
            <button
              type="button"
              disabled={!selectedSegment}
              onClick={handleSplitAtPlayhead}
              className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              <Scissors className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Tách tại kim phát</span>
            </button>
            <button
              type="button"
              disabled={!selectedSegment || video.segments.length < 2}
              onClick={handleMergeWithNext}
              className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              <GitMerge className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>Gộp với cảnh sau</span>
            </button>
          </div>
        </div>

        {/* Thanh Timeline tỷ lệ */}
        <div
          className="lux-glass-subtle relative h-16 w-full overflow-hidden rounded-xl"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            seekTo(ratio * duration);
          }}
        >
          {video.segments.map((seg, idx) => {
            const leftPct = (seg.startTimeSec / duration) * 100;
            const widthPct = Math.max(2, ((seg.endTimeSec - seg.startTimeSec) / duration) * 100);
            const isActive = selectedSegment?.id === seg.id;
            const colorClass = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
            return (
              <button
                key={seg.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedSegmentId(seg.id);
                  seekTo(seg.startTimeSec);
                }}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className={`absolute top-1.5 bottom-1.5 flex flex-col justify-between overflow-hidden rounded-lg border px-2 py-1 text-left transition-colors ${colorClass} ${
                  isActive ? 'ring-1 ring-amber-200' : ''
                }`}
              >
                <span className="truncate text-[11px] font-semibold text-white">
                  {seg.title}
                </span>
                <span className="text-[10px] text-slate-200 tabular-nums">
                  {seg.startTimecode}–{seg.endTimecode}
                </span>
              </button>
            );
          })}

          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.75)]"
            style={{ left: `${playheadPct}%` }}
          />
        </div>

        {/* Dải thẻ thumbnail phân cảnh */}
        {video.segments.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {video.segments.map((seg) => {
              const active = selectedSegment?.id === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => {
                    setSelectedSegmentId(seg.id);
                    seekTo(seg.startTimeSec);
                  }}
                  className={`rounded-xl border p-2 text-left transition-all ${
                    active
                      ? 'border-amber-300/60 bg-amber-300/[0.1] shadow-[0_0_20px_rgba(245,158,11,0.12)]'
                      : 'lux-glass-subtle hover:border-amber-200/20'
                  }`}
                >
                  <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#05060E]">
                    {seg.thumbnailUrl ? (
                      <img
                        src={seg.thumbnailUrl}
                        alt={seg.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[11px] text-slate-500">
                        Chưa có ảnh
                      </div>
                    )}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-amber-200 tabular-nums">
                    <span>
                      {seg.startTimecode}–{seg.endTimecode}
                    </span>
                    <span className="text-slate-400">{seg.durationSec}s</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs font-medium text-amber-50">
                    {seg.title}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* D. Chi tiết Phân loại Cấp Phân cảnh */}
      {selectedSegment && (
        <section className="lux-glass rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/[0.08] pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-xl font-medium text-amber-50">
                  Chi tiết Phân cảnh: {selectedSegment.title}
                </h2>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <StatusText status={selectedSegment.reviewStatus} compact />
              </div>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                Nguồn ranh giới: {BOUNDARY_SOURCE_LABELS[selectedSegment.boundarySource]} · Độ tin cậy{' '}
                {Math.round(selectedSegment.confidenceScore * 100)}%
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveSegment('approved')}
                className="lux-btn-gold inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Duyệt phân cảnh</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveSegment('rejected')}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/[0.07] px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/[0.14] transition-colors whitespace-nowrap"
              >
                <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Từ chối</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveSegment()}
                className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                <Save className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Lưu phân cảnh</span>
              </button>
              <button
                type="button"
                onClick={handleDeleteSegment}
                aria-label="Xóa phân cảnh"
                className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {boundaryError && (
            <div className="lux-glass-subtle rounded-lg border-rose-400/30 px-3 py-2 text-xs text-rose-200">
              {boundaryError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 text-xs">
            <div className="lg:col-span-4 space-y-4">
              <div className="aspect-video overflow-hidden rounded-xl border border-amber-200/[0.1] bg-[#05060E]">
                {selectedSegment.thumbnailUrl ? (
                  <img
                    src={selectedSegment.thumbnailUrl}
                    alt={selectedSegment.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-500">
                    Chưa có ảnh đại diện
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">Bắt đầu (MM:SS)</label>
                  <input
                    type="text"
                    value={segStartInput}
                    onChange={(e) => setSegStartInput(e.target.value)}
                    className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Kết thúc (MM:SS)</label>
                  <input
                    type="text"
                    value={segEndInput}
                    onChange={(e) => setSegEndInput(e.target.value)}
                    className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100 tabular-nums"
                  />
                </div>
              </div>

              <div className="border-t border-amber-200/[0.08] pt-3.5 space-y-2.5">
                <div className="font-medium text-amber-50">Phân tích lại Phân cảnh này</div>
                <input
                  type="text"
                  value={segmentCustomPrompt}
                  onChange={(e) => setSegmentCustomPrompt(e.target.value)}
                  placeholder="Hướng dẫn riêng cho đoạn cảnh này..."
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  disabled={video.origin !== 'uploaded' || isReanalyzingSegment}
                  onClick={() =>
                    onReanalyzeSegment(video.id, selectedSegment.id, segmentCustomPrompt)
                  }
                  className="lux-btn-ghost inline-flex w-full items-center justify-center gap-1.5 rounded-lg border-amber-300/35 px-3 py-2 font-medium text-amber-200 disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {isReanalyzingSegment
                      ? 'Đang phân tích lại...'
                      : 'Phân tích lại phân cảnh với Gemini'}
                  </span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">Tiêu đề phân cảnh</label>
                <input
                  type="text"
                  value={segTitle}
                  onChange={(e) => setSegTitle(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">Mô tả hình ảnh</label>
                <textarea
                  rows={2}
                  value={segDesc}
                  onChange={(e) => setSegDesc(e.target.value)}
                  className="lux-input w-full rounded-lg p-2 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Hành động chính</label>
                <input
                  type="text"
                  value={segAction}
                  onChange={(e) => setSegAction(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Sản phẩm hiển thị</label>
                <input
                  type="text"
                  value={segProducts}
                  onChange={(e) => setSegProducts(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Danh mục</label>
                <input
                  type="text"
                  list="category-options"
                  value={segCategory}
                  onChange={(e) => setSegCategory(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Danh mục con</label>
                <input
                  type="text"
                  list="category-options"
                  value={segSubcategory}
                  onChange={(e) => setSegSubcategory(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Góc máy</label>
                <input
                  type="text"
                  value={segAngle}
                  onChange={(e) => setSegAngle(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Cỡ cảnh</label>
                <input
                  type="text"
                  value={segShotType}
                  onChange={(e) => setSegShotType(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Mục đích dựng phim tiềm năng</label>
                <input
                  type="text"
                  value={segUsage}
                  onChange={(e) => setSegUsage(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Thẻ phân cảnh (Tags)</label>
                <input
                  type="text"
                  value={segTags}
                  onChange={(e) => setSegTags(e.target.value)}
                  className="lux-input w-full rounded-lg px-2.5 py-1.5 text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">
                  Lời thoại phân cảnh (nhận diện từ âm thanh)
                </label>
                <textarea
                  rows={2}
                  value={segDialogue}
                  onChange={(e) => setSegDialogue(e.target.value)}
                  placeholder="Không có thoại hoặc chưa tách thoại cho phân cảnh này..."
                  className="lux-input w-full rounded-lg p-2 text-slate-100 placeholder:text-slate-500"
                />
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
