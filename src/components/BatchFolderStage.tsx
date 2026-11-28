import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Folder,
  FolderOpen,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type {
  BatchJobItem,
  CategoryNode,
  SceneSegment,
  VideoAsset,
} from '../types/media';

interface BatchFolderStageProps {
  jobs: BatchJobItem[];
  videos: VideoAsset[];
  categories: CategoryNode[];
  concurrency: number;
  isRunning: boolean;
  onCancelBatch: () => void;
  onReplayVisualBatch: () => void;
  onClose: () => void;
  onOpenVideo: (videoId: string, segmentId?: string) => void;
  onFilterByCategory: (categoryName: string) => void;
}

interface FlyingDrop {
  key: string;
  title: string;
  thumbnailUrl?: string;
  timecode: string;
  folderName: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  delay: number;
}

interface CaughtEntry {
  videoId: string;
  videoFilename: string;
  segment?: SceneSegment;
  thumbnailUrl?: string;
  label: string;
}

const MAX_ACTIVE_FLIGHTS = 14;
const MAX_QUEUE_ROWS_RENDERED = 60;
const MAX_FOLDER_ROWS_RENDERED = 80;

export function BatchFolderStage({
  jobs,
  videos,
  categories,
  concurrency,
  isRunning,
  onCancelBatch,
  onReplayVisualBatch,
  onClose,
  onOpenVideo,
  onFilterByCategory,
}: BatchFolderStageProps) {
  const prefersReducedMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const centerHubRef = useRef<HTMLDivElement>(null);
  const folderRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const processedCompletedRef = useRef<Set<string>>(new Set());
  const pendingTimersRef = useRef<number[]>([]);
  const batchStartTimeRef = useRef<number>(Date.now());
  const jobsRef = useRef<BatchJobItem[]>(jobs);
  jobsRef.current = jobs;

  const [smallElapsedSec, setSmallElapsedSec] = useState(0);
  const [activeFlights, setActiveFlights] = useState<FlyingDrop[]>([]);
  const [smallCaughtByFolder, setSmallCaughtByFolder] = useState<Record<string, CaughtEntry[]>>({});
  const [bouncingFolder, setBouncingFolder] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);

  const isLargeScale = jobs.length > 40;

  const clearAllTimers = () => {
    pendingTimersRef.current.forEach((id) => window.clearTimeout(id));
    pendingTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, []);

  useEffect(() => {
    if (!isRunning || isLargeScale) return;
    const interval = window.setInterval(() => {
      setSmallElapsedSec(Math.max(0.1, (Date.now() - batchStartTimeRef.current) / 1000));
    }, 150);
    return () => window.clearInterval(interval);
  }, [isRunning, isLargeScale]);

  const videoMap = useMemo(() => {
    const m = new Map<string, VideoAsset>();
    for (const v of videos) m.set(v.id, v);
    return m;
  }, [videos]);

  const batchRunSignature = useMemo(
    () => `${jobs.length}:${jobs[0]?.videoId ?? ''}:${jobs[jobs.length - 1]?.videoId ?? ''}`,
    [jobs],
  );

  const folderList = useMemo(() => {
    const set = new Set<string>();
    for (const job of jobsRef.current) {
      for (const f of job.targetFolders) {
        if (f) set.add(f);
      }
      const vid = videoMap.get(job.videoId);
      if (vid) {
        for (const seg of vid.segments) {
          if (seg.category) set.add(seg.category);
        }
        if (vid.videoAnalysis?.mainCategory) {
          set.add(vid.videoAnalysis.mainCategory);
        }
      }
    }
    if (set.size === 0) {
      for (const c of categories.filter((c) => !c.parentId).slice(0, 6)) {
        set.add(c.name);
      }
    }
    return Array.from(set);
  }, [batchRunSignature, categories, videoMap]);

  const allQueuedReset = useMemo(
    () =>
      jobs.length > 0 &&
      jobs.every(
        (j) => j.status === 'queued' || j.status === 'extracting' || j.status === 'ai_analyzing',
      ),
    [jobs],
  );

  useEffect(() => {
    if (allQueuedReset) {
      clearAllTimers();
      processedCompletedRef.current = new Set();
      batchStartTimeRef.current = Date.now();
      setSmallElapsedSec(0);
      setActiveFlights([]);
      setSmallCaughtByFolder({});
      setBouncingFolder(null);
      setSelectedFolder(folderList[0] ?? null);
    }
  }, [batchRunSignature, allQueuedReset, folderList]);

  useEffect(() => {
    if (!selectedFolder && folderList.length > 0) {
      setSelectedFolder(folderList[0]);
    }
  }, [folderList, selectedFolder]);

  // Lô vừa & nhỏ (<= 40 video): hiệu ứng rơi từng phân cảnh vào thư mục
  useEffect(() => {
    if (isLargeScale) return;
    const stageEl = stageRef.current;
    const centerEl = centerHubRef.current;
    if (!stageEl || !centerEl) return;

    const newlyCompleted = jobs.filter(
      (j) => j.status === 'completed' && !processedCompletedRef.current.has(j.videoId),
    );
    if (newlyCompleted.length === 0) return;

    const newDrops: FlyingDrop[] = [];
    const groupedMap = new Map<string, CaughtEntry[]>();

    let startX = 0;
    let startY = 0;
    let stageRect: DOMRect | null = null;
    if (!prefersReducedMotion) {
      stageRect = stageEl.getBoundingClientRect();
      const centerRect = centerEl.getBoundingClientRect();
      startX = centerRect.left - stageRect.left + centerRect.width / 2 - 64;
      startY = centerRect.top - stageRect.top + centerRect.height / 2 - 24;
    }

    newlyCompleted.forEach((job, jobOffset) => {
      processedCompletedRef.current.add(job.videoId);
      const vid = videoMap.get(job.videoId);
      if (!vid) return;

      const entries: Array<{ folderName: string; entry: CaughtEntry; timecode: string }> = [];
      if (vid.segments.length > 0) {
        for (const seg of vid.segments) {
          entries.push({
            folderName: seg.category || vid.videoAnalysis?.mainCategory || 'Chưa phân loại',
            timecode: `${seg.startTimecode}–${seg.endTimecode}`,
            entry: {
              videoId: vid.id,
              videoFilename: vid.filename,
              segment: seg,
              thumbnailUrl: seg.thumbnailUrl || vid.thumbnailUrl,
              label: seg.title,
            },
          });
        }
      } else {
        entries.push({
          folderName: vid.videoAnalysis?.mainCategory || 'Chưa phân loại',
          timecode: 'Toàn video',
          entry: {
            videoId: vid.id,
            videoFilename: vid.filename,
            thumbnailUrl: vid.thumbnailUrl,
            label: vid.filename,
          },
        });
      }

      if (prefersReducedMotion) {
        for (const item of entries) {
          const arr = groupedMap.get(item.folderName);
          if (arr) arr.push(item.entry);
          else groupedMap.set(item.folderName, [item.entry]);
        }
        return;
      }

      const batchGrouped: Record<string, CaughtEntry[]> = {};
      const firstFolder = entries[0]?.folderName;
      entries.forEach((item, segIdx) => {
        if (!batchGrouped[item.folderName]) batchGrouped[item.folderName] = [];
        batchGrouped[item.folderName].push(item.entry);

        if (segIdx < 3 && newDrops.length < MAX_ACTIVE_FLIGHTS && stageRect) {
          const targetEl = folderRefs.current[item.folderName];
          let endX = startX;
          let endY = startY + 180;
          if (targetEl) {
            const rect = targetEl.getBoundingClientRect();
            endX = rect.left - stageRect.left + rect.width / 2 - 64;
            endY = rect.top - stageRect.top + 14;
          }
          newDrops.push({
            key: `${vid.id}-${item.entry.segment?.id ?? segIdx}-${Date.now()}-${segIdx}`,
            title: item.entry.label,
            thumbnailUrl: item.entry.thumbnailUrl,
            timecode: item.timecode,
            folderName: item.folderName,
            startX,
            startY,
            endX,
            endY,
            delay: Math.min(jobOffset, 3) * 0.04 + segIdx * 0.035,
          });
        }
      });

      const landMs = Math.round((Math.min(jobOffset, 3) * 0.04 + 0.36) * 1000);
      const landTimer = window.setTimeout(() => {
        if (firstFolder) setBouncingFolder(firstFolder);
        setSmallCaughtByFolder((prev) => {
          const next = { ...prev };
          for (const [folder, list] of Object.entries(batchGrouped)) {
            next[folder] = prev[folder] ? [...prev[folder], ...list] : list;
          }
          return next;
        });
      }, landMs);
      pendingTimersRef.current.push(landTimer);

      const settleBounceTimer = window.setTimeout(() => {
        setBouncingFolder((curr) => (curr === firstFolder ? null : curr));
      }, landMs + 220);
      pendingTimersRef.current.push(settleBounceTimer);
    });

    if (groupedMap.size > 0) {
      setSmallCaughtByFolder((prev) => {
        const next = { ...prev };
        for (const [folder, additions] of groupedMap.entries()) {
          next[folder] = prev[folder] ? [...prev[folder], ...additions] : additions;
        }
        return next;
      });
    }

    if (newDrops.length > 0) {
      setActiveFlights((prev) => [...prev.slice(-(MAX_ACTIVE_FLIGHTS - newDrops.length)), ...newDrops]);
      const clearFlightTimer = window.setTimeout(() => {
        const keysToClear = new Set(newDrops.map((d) => d.key));
        setActiveFlights((prev) => prev.filter((f) => !keysToClear.has(f.key)));
      }, 480);
      pendingTimersRef.current.push(clearFlightTimer);
    }

    setSmallElapsedSec(Math.max(0.1, (Date.now() - batchStartTimeRef.current) / 1000));
  }, [jobs, videoMap, prefersReducedMotion, isLargeScale]);

  // Lô lớn (> 40 video): tính trực tiếp trong 1 lần render để không gây double-render mỗi nhịp
  const largeScaleDerived = useMemo(() => {
    if (!isLargeScale) return null;
    const byFolder: Record<string, CaughtEntry[]> = {};
    let totalClips = 0;

    for (const job of jobs) {
      if (job.status !== 'completed') continue;
      const vid = videoMap.get(job.videoId);
      if (!vid) continue;
      if (vid.segments.length > 0) {
        for (const seg of vid.segments) {
          const folder = seg.category || vid.videoAnalysis?.mainCategory || 'Chưa phân loại';
          if (!byFolder[folder]) byFolder[folder] = [];
          byFolder[folder].push({
            videoId: vid.id,
            videoFilename: vid.filename,
            segment: seg,
            thumbnailUrl: seg.thumbnailUrl || vid.thumbnailUrl,
            label: seg.title,
          });
          totalClips += 1;
        }
      } else {
        const folder = vid.videoAnalysis?.mainCategory || 'Chưa phân loại';
        if (!byFolder[folder]) byFolder[folder] = [];
        byFolder[folder].push({
          videoId: vid.id,
          videoFilename: vid.filename,
          thumbnailUrl: vid.thumbnailUrl,
          label: vid.filename,
        });
        totalClips += 1;
      }
    }

    const elapsed = Math.max(0.1, (Date.now() - batchStartTimeRef.current) / 1000);
    return { byFolder, totalClips, elapsed };
  }, [isLargeScale, jobs, videoMap]);

  const caughtByFolder = largeScaleDerived ? largeScaleDerived.byFolder : smallCaughtByFolder;
  const elapsedSec = largeScaleDerived ? largeScaleDerived.elapsed : smallElapsedSec;

  const { completedCount, failedCount, activeJobs, queuedRemaining, queueSample } = useMemo(() => {
    let done = 0;
    let failed = 0;
    let queued = 0;
    const active: BatchJobItem[] = [];
    const recentDone: BatchJobItem[] = [];
    const queuedList: BatchJobItem[] = [];

    for (const j of jobs) {
      if (j.status === 'completed') {
        done += 1;
        recentDone.push(j);
      } else if (j.status === 'failed') {
        failed += 1;
        recentDone.push(j);
      } else if (j.status === 'extracting' || j.status === 'ai_analyzing') {
        active.push(j);
      } else if (j.status === 'queued') {
        queued += 1;
        if (queuedList.length < 25) queuedList.push(j);
      }
    }

    let displayList: BatchJobItem[];
    if (jobs.length <= MAX_QUEUE_ROWS_RENDERED) {
      displayList = jobs;
    } else {
      // Giữ cố định tối đa 25 dòng để bảng hàng đợi không giật nhảy chiều cao giữa các nhịp
      const pickedActive = active.slice(0, 8);
      const remainingSlots = 25 - pickedActive.length;
      const pickedDone = recentDone.slice(-remainingSlots).reverse();
      const padCount = Math.max(0, 25 - pickedActive.length - pickedDone.length);
      displayList = [...pickedActive, ...pickedDone, ...queuedList.slice(0, padCount)];
    }

    return {
      completedCount: done,
      failedCount: failed,
      activeJobs: active,
      queuedRemaining: queued,
      queueSample: displayList,
    };
  }, [jobs]);

  const progressPct =
    jobs.length > 0 ? Math.round(((completedCount + failedCount) / jobs.length) * 100) : 0;

  const throughputPerSec =
    elapsedSec > 0 && completedCount > 0 ? (completedCount / elapsedSec).toFixed(1) : '—';

  const activeFolderEntries = selectedFolder ? caughtByFolder[selectedFolder] ?? [] : [];
  const totalDroppedClips = useMemo(
    () =>
      largeScaleDerived
        ? largeScaleDerived.totalClips
        : Object.values(caughtByFolder).reduce((sum, arr) => sum + arr.length, 0),
    [largeScaleDerived, caughtByFolder],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040614]/85 p-3 sm:p-5 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Xử lý và chia thư mục hàng loạt"
    >
      <div className="lux-modal relative flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/[0.08] px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate font-display text-xl font-medium text-amber-50 tabular-nums">
                Trình Xử lý &amp; Chia Thư mục Hàng loạt ({jobs.length.toLocaleString('vi-VN')} video)
              </h2>
              <p className="text-xs text-slate-400 tabular-nums">
                {concurrency} luồng song song · Hoàn tất {completedCount.toLocaleString('vi-VN')}/{jobs.length.toLocaleString('vi-VN')} video · Đã chia {totalDroppedClips.toLocaleString('vi-VN')} phân cảnh
                {throughputPerSec !== '—' ? ` · Tốc độ ${throughputPerSec} video/giây` : ''}
                {failedCount > 0 ? ` · ${failedCount} lỗi` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRunning ? (
              <button
                type="button"
                onClick={onCancelBatch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-400/[0.12] px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-400/20 transition-colors"
              >
                <Square className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span>Dừng hàng đợi</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearAllTimers();
                  processedCompletedRef.current = new Set();
                  batchStartTimeRef.current = Date.now();
                  setSmallElapsedSec(0);
                  setActiveFlights([]);
                  setSmallCaughtByFolder({});
                  setBouncingFolder(null);
                  onReplayVisualBatch();
                }}
                className="lux-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Chạy lại hiệu ứng lô</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Đóng"
              onClick={onClose}
              className="lux-btn-ghost rounded-lg p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Nội dung chính */}
        <div ref={stageRef} className="relative flex-1 overflow-y-auto p-6 space-y-6">
          {/* 1. Trung tâm Xử lý Lô */}
          <div className="flex flex-col items-center">
            <div
              ref={centerHubRef}
              className="lux-glass w-full max-w-3xl rounded-2xl border-amber-300/30 p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-50">
                  <Zap className="h-3.5 w-3.5 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                  {isRunning
                    ? `Đang xử lý song song ${activeJobs.length} luồng (tối ưu lô lớn)...`
                    : `Đã hoàn tất toàn bộ ${jobs.length.toLocaleString('vi-VN')} video trong ${elapsedSec.toFixed(1)}s`}
                </span>
                <span className="font-semibold text-amber-200 tabular-nums">
                  {progressPct}% ({completedCount.toLocaleString('vi-VN')}/{jobs.length.toLocaleString('vi-VN')})
                </span>
              </div>

              <div className="h-1 w-full overflow-hidden rounded-full bg-amber-200/[0.12]">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-300 shadow-[0_0_12px_rgba(251,191,36,0.6)] transition-transform duration-100 ease-linear"
                  style={{ transform: `scaleX(${progressPct / 100})` }}
                />
              </div>

              {isLargeScale ? (
                <div className="flex h-9 items-center justify-between gap-3 border-t border-amber-200/[0.06] pt-2 text-xs">
                  {activeJobs.length > 0 ? (
                    <>
                      <div className="flex min-w-0 items-center gap-2 text-amber-200">
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                        <span className="truncate">
                          Đang phân tích: {activeJobs.slice(0, 2).map((j) => j.filename).join(', ')}
                          {activeJobs.length > 2 ? ` (+${activeJobs.length - 2})` : ''}
                        </span>
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                        {activeJobs.length} video/nhịp
                      </span>
                    </>
                  ) : (
                    <span className="w-full text-center text-slate-400">
                      Các phân cảnh đã được tách và phân bổ tức thì vào đúng từng thư mục bên dưới.
                    </span>
                  )}
                </div>
              ) : activeJobs.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {activeJobs.slice(0, 6).map((job) => (
                    <div
                      key={job.videoId}
                      className="lux-glass-subtle flex items-center gap-2 rounded-lg border-amber-300/25 p-1.5"
                    >
                      <div className="h-8 w-12 shrink-0 overflow-hidden rounded bg-[#05060E]">
                        {job.thumbnailUrl && (
                          <img
                            src={job.thumbnailUrl}
                            alt={job.filename}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium text-slate-100">
                          {job.filename}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-amber-300">
                          <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                          <span>
                            {job.status === 'extracting' ? 'Lấy khung hình...' : 'Gemini AI...'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center text-xs text-slate-400">
                  Các phân cảnh đã được tách và phân bổ tức thì vào đúng từng thư mục bên dưới.
                </div>
              )}
            </div>
          </div>

          {/* Các thẻ bay vòng cung từ Hub trung tâm xuống các Thư mục */}
          <AnimatePresence>
            {activeFlights.map((f) => {
              const midX = (f.startX + f.endX) / 2;
              const midY = Math.min(f.startY, f.endY) - 52;
              return (
                <motion.div
                  key={f.key}
                  initial={{
                    x: f.startX,
                    y: f.startY,
                    scale: 0.9,
                    opacity: 0,
                  }}
                  animate={{
                    x: [f.startX, midX, f.endX],
                    y: [f.startY, midY, f.endY],
                    scale: [0.9, 1, 0.3],
                    opacity: [0, 1, 1, 0],
                  }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: 0.38,
                    delay: f.delay,
                    times: [0, 0.45, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  style={{ position: 'absolute', top: 0, left: 0 }}
                  className="lux-modal pointer-events-none z-30 w-32 overflow-hidden rounded-lg border-amber-300/60 p-1 shadow-xl"
                >
                  <div className="aspect-video w-full overflow-hidden rounded bg-[#05060E]">
                    {f.thumbnailUrl && (
                      <img
                        src={f.thumbnailUrl}
                        alt={f.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-amber-200 tabular-nums">
                    {f.timecode}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {/* 2. Lưới các Thư mục đích */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
            {folderList.map((folderName) => {
              const caught = caughtByFolder[folderName] ?? [];
              const isCatching = bouncingFolder === folderName;
              const isSelected = selectedFolder === folderName;

              return (
                <button
                  key={folderName}
                  ref={(el) => {
                    folderRefs.current[folderName] = el;
                  }}
                  type="button"
                  onClick={() => setSelectedFolder(folderName)}
                  className={`flex flex-col rounded-xl border p-3.5 text-left transition-all duration-150 ${
                    isSelected
                      ? 'border-amber-300/60 bg-amber-300/[0.1] shadow-[0_0_20px_rgba(245,158,11,0.12)]'
                      : isCatching
                        ? 'border-emerald-400/60 bg-emerald-400/[0.1]'
                        : 'lux-glass-subtle hover:border-amber-200/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {caught.length > 0 || isCatching ? (
                        <FolderOpen
                          className={`h-4 w-4 shrink-0 ${
                            isCatching ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                          strokeWidth={1.5}
                        />
                      ) : (
                        <Folder className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.5} />
                      )}
                      <span className="truncate text-xs font-medium text-amber-50">
                        {folderName}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-amber-200 tabular-nums shrink-0">
                      {caught.length.toLocaleString('vi-VN')}
                    </span>
                  </div>

                  <div className="mt-2.5 flex h-10 items-center gap-1.5 overflow-hidden rounded-lg bg-[#05060E]/65 px-1.5">
                    {caught.length === 0 ? (
                      <span className="w-full text-center text-[10px] text-slate-500">
                        Chờ clip rơi vào...
                      </span>
                    ) : (
                      caught.slice(0, 4).map((item, i) => (
                        <div
                          key={`${item.videoId}-${item.segment?.id ?? i}`}
                          className="h-7 w-11 shrink-0 overflow-hidden rounded border border-amber-200/[0.1] bg-[#07091A]"
                        >
                          {item.thumbnailUrl && (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.label}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 3. Hàng đợi Worker & Chi tiết thư mục đang chọn */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lux-glass rounded-2xl p-5 lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-2.5 text-xs font-medium text-amber-50">
                <span className="tabular-nums">Tiến trình Hàng đợi ({jobs.length.toLocaleString('vi-VN')} video)</span>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {queuedRemaining > 0 ? `${queuedRemaining.toLocaleString('vi-VN')} chờ lượt · ` : ''}
                  {concurrency} luồng
                </span>
              </div>
              {jobs.length > MAX_QUEUE_ROWS_RENDERED && (
                <div className="text-[11px] text-slate-400">
                  Đang tối ưu hiển thị {queueSample.length} mục mới nhất/đang chạy trên tổng {jobs.length.toLocaleString('vi-VN')} video để giữ tốc độ 60fps.
                </div>
              )}
              <div className="h-56 divide-y divide-amber-200/[0.06] overflow-y-auto pr-1">
                {queueSample.map((job) => (
                  <div
                    key={job.videoId}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-slate-200">
                        {job.filename}
                      </div>
                      {job.error ? (
                        <div className="truncate text-[11px] text-rose-400">{job.error}</div>
                      ) : job.targetFolders.length > 0 ? (
                        <div className="truncate text-[11px] text-slate-400">
                          → {job.targetFolders.join(', ')}
                        </div>
                      ) : null}
                    </div>
                    <div className="shrink-0 tabular-nums">
                      {job.status === 'queued' && (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Clock className="h-3 w-3" strokeWidth={1.5} /> Chờ lượt
                        </span>
                      )}
                      {job.status === 'extracting' && (
                        <span className="inline-flex items-center gap-1 text-indigo-300">
                          {!isLargeScale && <Loader2 className="h-3 w-3 animate-spin" />} Lấy khung hình
                        </span>
                      )}
                      {job.status === 'ai_analyzing' && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          {!isLargeScale && <Loader2 className="h-3 w-3 animate-spin" />} Gemini AI
                        </span>
                      )}
                      {job.status === 'completed' && (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} /> {job.segmentsCount} cảnh
                        </span>
                      )}
                      {job.status === 'failed' && (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <AlertCircle className="h-3 w-3" strokeWidth={1.5} /> Lỗi
                        </span>
                      )}
                      {job.status === 'cancelled' && (
                        <span className="text-slate-500">Đã dừng</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lux-glass rounded-2xl p-5 lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between border-b border-amber-200/[0.08] pb-2.5 text-xs">
                <span className="font-medium text-amber-50 tabular-nums">
                  Thư mục: <span className="text-amber-200">{selectedFolder ?? '—'}</span> (
                  {activeFolderEntries.length.toLocaleString('vi-VN')})
                </span>
                {selectedFolder && (
                  <button
                    type="button"
                    onClick={() => onFilterByCategory(selectedFolder)}
                    className="font-medium text-amber-200 hover:text-amber-100 transition-colors"
                  >
                    Lọc trong Kho Video
                  </button>
                )}
              </div>

              {activeFolderEntries.length > MAX_FOLDER_ROWS_RENDERED && (
                <div className="text-[11px] text-slate-400">
                  Hiển thị {MAX_FOLDER_ROWS_RENDERED} phân cảnh đầu tiên trên tổng {activeFolderEntries.length.toLocaleString('vi-VN')} phân cảnh trong thư mục này.
                </div>
              )}

              <div className="h-56 divide-y divide-amber-200/[0.06] overflow-y-auto pr-1">
                {activeFolderEntries.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    Chưa có phân cảnh nào rơi vào thư mục này.
                  </div>
                ) : (
                  activeFolderEntries.slice(0, MAX_FOLDER_ROWS_RENDERED).map((item, idx) => (
                    <div
                      key={`${item.videoId}-${item.segment?.id ?? idx}`}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-100">
                          {item.segment ? (
                            <>
                              <span className="mr-2 text-amber-200 tabular-nums">
                                {item.segment.startTimecode}–{item.segment.endTimecode}
                              </span>
                              <span>{item.segment.title}</span>
                            </>
                          ) : (
                            item.videoFilename
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          Từ: {item.videoFilename}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenVideo(item.videoId, item.segment?.id)}
                        className="lux-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] shrink-0"
                      >
                        <Play className="h-3 w-3" strokeWidth={1.5} />
                        <span>Mở</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
