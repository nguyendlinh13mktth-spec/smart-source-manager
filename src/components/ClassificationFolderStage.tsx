import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, FolderOpen, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { SceneSegment, VideoAsset } from '../types/media';
import { formatTimecode } from '../types/media';

interface ClassificationFolderStageProps {
  video: VideoAsset;
  isAnalyzing?: boolean;
  onClose: () => void;
  onOpenSegment: (videoId: string, segmentId: string) => void;
  onFilterByCategory: (categoryName: string) => void;
}

interface FolderBucket {
  name: string;
  segments: SceneSegment[];
}

interface FlightPath {
  segment: SceneSegment;
  folderName: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  index: number;
}

export function ClassificationFolderStage({
  video,
  isAnalyzing = false,
  onClose,
  onOpenSegment,
  onFilterByCategory,
}: ClassificationFolderStageProps) {
  const prefersReducedMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const centerCardRef = useRef<HTMLDivElement>(null);
  const folderRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [runKey, setRunKey] = useState(1);
  const [phase, setPhase] = useState<'analyzing' | 'splitting' | 'flying' | 'settled'>(
    isAnalyzing ? 'analyzing' : 'splitting',
  );
  const [flights, setFlights] = useState<FlightPath[]>([]);
  const [caughtByFolder, setCaughtByFolder] = useState<Record<string, SceneSegment[]>>({});
  const [bouncingFolder, setBouncingFolder] = useState<string | null>(null);
  const [activeFolderName, setActiveFolderName] = useState<string | null>(null);

  // Gom các phân cảnh vào từng thư mục danh mục tương ứng (hoặc tạo thư mục từ phân loại cấp Video nếu chưa có phân cảnh)
  const folderBuckets = useMemo<FolderBucket[]>(() => {
    const map = new Map<string, SceneSegment[]>();

    if (video.segments.length > 0) {
      for (const seg of video.segments) {
        const folderLabel =
          seg.subcategory && seg.subcategory !== 'General' && seg.subcategory !== 'Chung'
            ? `${seg.category} / ${seg.subcategory}`
            : seg.category || video.videoAnalysis?.mainCategory || 'Chưa phân loại';
        if (!map.has(folderLabel)) map.set(folderLabel, []);
        map.get(folderLabel)!.push(seg);
      }
    } else if (video.videoAnalysis) {
      const cats =
        video.videoAnalysis.categories.length > 0
          ? video.videoAnalysis.categories
          : [video.videoAnalysis.mainCategory || 'Chưa phân loại'];
      for (const cat of cats) {
        map.set(cat, []);
      }
    } else {
      map.set('Chờ phân loại AI', []);
    }

    return Array.from(map.entries()).map(([name, segments]) => ({ name, segments }));
  }, [video]);

  // Theo dõi trạng thái đang phân tích
  useEffect(() => {
    if (isAnalyzing) {
      setPhase('analyzing');
      setFlights([]);
      setCaughtByFolder({});
    } else {
      setPhase('splitting');
      setRunKey((k) => k + 1);
    }
  }, [isAnalyzing, video.id]);

  // Tính tọa độ bay từ video trung tâm tới từng thư mục đích và chạy chuỗi hiệu ứng
  useEffect(() => {
    if (isAnalyzing) return;

    setCaughtByFolder({});
    setBouncingFolder(null);
    setActiveFolderName(folderBuckets[0]?.name ?? null);
    setPhase('splitting');

    const startTimer = window.setTimeout(() => {
      const stageEl = stageRef.current;
      const centerEl = centerCardRef.current;
      if (!stageEl || !centerEl) return;

      const stageRect = stageEl.getBoundingClientRect();
      const centerRect = centerEl.getBoundingClientRect();
      const startX = centerRect.left - stageRect.left + centerRect.width / 2 - 76;
      const startY = centerRect.top - stageRect.top + centerRect.height / 2 - 36;

      const itemsToFly: Array<{ segment: SceneSegment; folderName: string }> = [];
      for (const bucket of folderBuckets) {
        for (const seg of bucket.segments) {
          itemsToFly.push({ segment: seg, folderName: bucket.name });
        }
      }

      if (itemsToFly.length === 0) {
        setPhase('settled');
        return;
      }

      const computedFlights: FlightPath[] = itemsToFly.map((item, idx) => {
        const targetEl = folderRefs.current[item.folderName];
        let endX = startX;
        let endY = startY + 210;
        if (targetEl) {
          const rect = targetEl.getBoundingClientRect();
          endX = rect.left - stageRect.left + rect.width / 2 - 76;
          endY = rect.top - stageRect.top + 18;
        }
        return {
          segment: item.segment,
          folderName: item.folderName,
          startX,
          startY,
          endX,
          endY,
          index: idx,
        };
      });

      if (prefersReducedMotion) {
        const instant: Record<string, SceneSegment[]> = {};
        for (const item of itemsToFly) {
          if (!instant[item.folderName]) instant[item.folderName] = [];
          instant[item.folderName].push(item.segment);
        }
        setCaughtByFolder(instant);
        setPhase('settled');
        return;
      }

      setFlights(computedFlights);
      setPhase('flying');

      const timers: number[] = [];
      computedFlights.forEach((f) => {
        const landMs = f.index * 320 + 680;
        const t = window.setTimeout(() => {
          setBouncingFolder(f.folderName);
          setCaughtByFolder((prev) => {
            const list = prev[f.folderName] ?? [];
            if (list.some((s) => s.id === f.segment.id)) return prev;
            return { ...prev, [f.folderName]: [...list, f.segment] };
          });
        }, landMs);
        timers.push(t);
      });

      const finishMs = computedFlights.length * 320 + 950;
      const doneTimer = window.setTimeout(() => {
        setBouncingFolder(null);
        setPhase('settled');
      }, finishMs);
      timers.push(doneTimer);

      return () => {
        timers.forEach((id) => window.clearTimeout(id));
      };
    }, 480);

    return () => {
      window.clearTimeout(startTimer);
    };
  }, [runKey, isAnalyzing, folderBuckets, prefersReducedMotion]);

  const activeBucket =
    folderBuckets.find((b) => b.name === activeFolderName) ?? folderBuckets[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Hiệu ứng phân chia video vào thư mục"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#0D131F] shadow-2xl">
        {/* Header Modal */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-white">
                Phân chia &amp; Đóng gói Video vào Thư mục Danh mục
              </h2>
              <p className="truncate text-xs text-slate-400">
                {video.filename} · {video.segments.length} phân cảnh · {folderBuckets.length} thư mục đích
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isAnalyzing && (
              <button
                type="button"
                onClick={() => setRunKey((k) => k + 1)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Phát lại hiệu ứng</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Đóng cửa sổ"
              onClick={onClose}
              className="rounded-md border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sân khấu Animation chính */}
        <div ref={stageRef} className="relative flex-1 overflow-y-auto p-6 space-y-8">
          {/* 1. Video ở giữa sân khấu */}
          <div className="flex flex-col items-center justify-center">
            <motion.div
              ref={centerCardRef}
              animate={
                phase === 'analyzing'
                  ? { scale: [1, 1.02, 1] }
                  : phase === 'splitting'
                    ? { scale: [1, 1.04, 0.98, 1] }
                    : { scale: 1 }
              }
              transition={{
                duration: phase === 'analyzing' ? 1.4 : 0.45,
                repeat: phase === 'analyzing' ? Infinity : 0,
              }}
              className="relative w-full max-w-sm overflow-hidden rounded-lg border border-sky-500/50 bg-[#111827] p-3 shadow-lg"
            >
              <div className="relative aspect-video w-full overflow-hidden rounded bg-slate-950">
                {video.thumbnailUrl ? (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.filename}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Video nguồn
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/85 to-transparent" />
                <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-xs">
                  <span className="truncate font-medium text-white">{video.filename}</span>
                  <span className="ml-2 shrink-0 font-mono text-[11px] text-sky-300 tabular-nums">
                    {formatTimecode(video.metadata.durationSec)}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-300">
                  {phase === 'analyzing'
                    ? 'AI đang đọc khung hình & tách phân cảnh...'
                    : phase === 'splitting'
                      ? 'Đang tách thành các đoạn cảnh độc lập...'
                      : phase === 'flying'
                        ? 'Đang thả từng đoạn cảnh vào thư mục phù hợp...'
                        : 'Đã phân loại xong toàn bộ phân cảnh vào thư mục'}
                </span>
                <span className="font-mono text-[11px] text-sky-400 tabular-nums">
                  {video.segments.length} đoạn
                </span>
              </div>
            </motion.div>
          </div>

          {/* Các thẻ phân cảnh bay theo quỹ đạo vòng cung rơi vào hộp thư mục */}
          <AnimatePresence>
            {phase === 'flying' &&
              flights.map((f) => {
                const midX = (f.startX + f.endX) / 2;
                const midY = Math.min(f.startY, f.endY) - 70;
                return (
                  <motion.div
                    key={`${runKey}-${f.segment.id}`}
                    initial={{
                      x: f.startX,
                      y: f.startY,
                      scale: 0.95,
                      opacity: 0,
                      rotate: -3,
                    }}
                    animate={{
                      x: [f.startX, midX, f.endX],
                      y: [f.startY, midY, f.endY],
                      scale: [0.95, 1.02, 0.34],
                      opacity: [0, 1, 1, 0],
                      rotate: [-3, 3, 0],
                    }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration: 0.72,
                      delay: f.index * 0.32,
                      times: [0, 0.45, 1],
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    style={{ position: 'absolute', top: 0, left: 0 }}
                    className="pointer-events-none z-30 w-38 overflow-hidden rounded-md border border-sky-400 bg-[#161E2E] p-1.5 shadow-xl"
                  >
                    <div className="aspect-video w-full overflow-hidden rounded bg-slate-900">
                      {f.segment.thumbnailUrl && (
                        <img
                          src={f.segment.thumbnailUrl}
                          alt={f.segment.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="mt-1 truncate text-[10px] font-medium text-white">
                      {f.segment.startTimecode}–{f.segment.endTimecode}
                    </div>
                  </motion.div>
                );
              })}
          </AnimatePresence>

          {/* 2. Hàng các Thư mục (kiểu hộp nhận phân cảnh rơi vào) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {folderBuckets.map((bucket) => {
              const caught = caughtByFolder[bucket.name] ?? [];
              const isCatching = bouncingFolder === bucket.name;
              const isSelected = activeBucket?.name === bucket.name;

              return (
                <motion.button
                  key={bucket.name}
                  ref={(el) => {
                    folderRefs.current[bucket.name] = el;
                  }}
                  type="button"
                  onClick={() => setActiveFolderName(bucket.name)}
                  animate={
                    isCatching
                      ? { scale: [1, 1.06, 0.97, 1], y: [0, 4, -2, 0] }
                      : { scale: 1, y: 0 }
                  }
                  transition={{ duration: 0.36 }}
                  className={`group relative flex flex-col rounded-lg border p-3.5 text-left transition-colors ${
                    isSelected
                      ? 'border-sky-400 bg-sky-500/10'
                      : isCatching
                        ? 'border-emerald-400/80 bg-emerald-500/10'
                        : 'border-slate-800 bg-[#111827] hover:border-slate-700'
                  }`}
                >
                  {/* Nắp thư mục mở ra khi hứng clip rơi vào (giống nắp hộp quà) */}
                  <motion.div
                    animate={isCatching ? { y: -5, rotate: -4 } : { y: 0, rotate: 0 }}
                    transition={{ duration: 0.25 }}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isCatching || caught.length > 0 ? (
                        <FolderOpen
                          className={`h-5 w-5 shrink-0 ${
                            isCatching ? 'text-emerald-400' : 'text-sky-400'
                          }`}
                          aria-hidden="true"
                        />
                      ) : (
                        <Folder className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                      )}
                      <span className="truncate text-xs font-semibold text-white">
                        {bucket.name}
                      </span>
                    </div>

                    <span className="font-mono text-xs font-semibold text-sky-400 tabular-nums shrink-0">
                      {caught.length}/{bucket.segments.length}
                    </span>
                  </motion.div>

                  {/* Xấp khung hình nhỏ đã rơi vào trong thư mục */}
                  <div className="mt-3 flex min-h-12 items-center gap-1.5 overflow-hidden rounded border border-slate-800/90 bg-slate-950/70 p-1.5">
                    {caught.length === 0 ? (
                      <span className="w-full text-center text-[11px] text-slate-500">
                        {phase === 'analyzing' ? 'Đang chờ...' : 'Đang hứng phân cảnh...'}
                      </span>
                    ) : (
                      caught.slice(0, 4).map((seg) => (
                        <motion.div
                          key={seg.id}
                          initial={{ scale: 0.5, y: -16, opacity: 0 }}
                          animate={{ scale: 1, y: 0, opacity: 1 }}
                          transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                          className="relative h-10 w-16 shrink-0 overflow-hidden rounded border border-slate-700 bg-slate-900"
                        >
                          {seg.thumbnailUrl && (
                            <img
                              src={seg.thumbnailUrl}
                              alt={seg.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                          <span className="absolute right-0.5 bottom-0.5 rounded bg-black/80 px-1 font-mono text-[9px] text-slate-100 tabular-nums">
                            {seg.startTimecode}
                          </span>
                        </motion.div>
                      ))
                    )}
                    {caught.length > 4 && (
                      <span className="font-mono text-[11px] text-slate-400 pl-1">
                        +{caught.length - 4}
                      </span>
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* 3. Xem nhanh các phân cảnh nằm trong thư mục đang chọn */}
          {activeBucket && (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="text-xs font-semibold text-white">
                  Bên trong thư mục: <span className="text-sky-400">{activeBucket.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const baseCat = activeBucket.name.split(' / ')[0];
                    onFilterByCategory(baseCat);
                  }}
                  className="text-xs font-medium text-sky-400 hover:text-sky-300"
                >
                  Lọc Kho Video theo thư mục này
                </button>
              </div>

              {activeBucket.segments.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Video này được gắn vào thư mục ở cấp độ toàn video.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {activeBucket.segments.map((seg) => (
                    <div
                      key={seg.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-mono font-semibold text-sky-400 tabular-nums">
                          {seg.startTimecode}–{seg.endTimecode}
                        </span>
                        <span className="mx-2 text-slate-600">·</span>
                        <span className="font-medium text-slate-100">{seg.title}</span>
                        <div className="mt-0.5 truncate text-slate-400">{seg.mainAction}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSegment(video.id, seg.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:border-sky-500/50 hover:text-white"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Mở cảnh này</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
