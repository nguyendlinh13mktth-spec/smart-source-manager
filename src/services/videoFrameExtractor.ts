import type { SampledFramePayload } from '../types/media';
import { formatTimecode } from '../types/media';

export interface BrowserVideoProbe {
  width: number;
  height: number;
  durationSec: number;
  fps: number | null;
  fpsSource: 'browser-estimated' | 'unknown';
  thumbnailDataUrl?: string;
  playableInBrowser: boolean;
  probeWarning?: string;
}

/* ------------------------------------------------------------------ */
/* Hàng đợi giải mã dùng chung cho toàn bộ tab                         */
/* ------------------------------------------------------------------ */

/**
 * Trình duyệt chỉ cho phép một số ít bộ giải mã video phần cứng chạy cùng lúc.
 * Mở 12–16 thẻ <video> song song (như trước) làm các luồng bị "đói" decoder,
 * đứng yên đến khi hết thời gian chờ -> lỗi "Hết thời gian tải luồng video".
 * Mọi thao tác dùng <video> (đọc metadata, tách frame) đều phải đi qua hàng đợi này.
 */
class AsyncLimiter {
  private active = 0;
  private waiters: Array<() => void> = [];

  constructor(private limit: number) {}

  setLimit(limit: number) {
    this.limit = Math.max(1, Math.floor(limit));
    while (this.active < this.limit && this.waiters.length > 0) {
      this.active += 1;
      this.waiters.shift()?.();
    }
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active < this.limit) {
      this.active += 1;
    } else {
      // Slot được chuyển thẳng cho người chờ khi có ai đó nhả ra
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    try {
      return await fn();
    } finally {
      const next = this.waiters.shift();
      if (next) {
        next();
      } else {
        this.active = Math.max(0, this.active - 1);
      }
    }
  }
}

function defaultVideoDecoderSlots(): number {
  const cores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  return Math.max(2, Math.min(4, Math.floor(cores / 2)));
}

const videoDecodeLimiter = new AsyncLimiter(defaultVideoDecoderSlots());
// Giải mã audio cần đọc nguyên tệp vào RAM -> chỉ chạy 1 tệp mỗi lần
const audioDecodeLimiter = new AsyncLimiter(1);

export function getBrowserVideoDecoderSlots(): number {
  return defaultVideoDecoderSlots();
}

const yieldToMainThread = () => new Promise<void>((r) => setTimeout(r, 0));

function seekVideo(video: HTMLVideoElement, timeSec: number, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer = 0;
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Trình duyệt không thể giải mã khung hình tại thời điểm này.'));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Seek tới ${timeSec.toFixed(1)}s quá ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = Math.max(0, timeSec);
  });
}

function waitForVideoReady(
  video: HTMLVideoElement,
  timeoutMs: number,
  decodeErrorMessage: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (video.readyState >= 1) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Hết thời gian tải luồng video để lấy khung hình.'));
    }, timeoutMs);
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(decodeErrorMessage));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onReady);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('error', onError);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.split(',')[1] ?? '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('Không đọc được dữ liệu ảnh.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Vẽ khung hình hiện tại lên canvas dùng lại và mã hóa JPEG.
 * Dùng canvas.toBlob (mã hóa bất đồng bộ, ngoài luồng chính) thay cho toDataURL đồng bộ
 * để UI không giật khi chạy lô lớn.
 */
async function captureCanvasFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  maxWidth = 560,
  quality = 0.74,
): Promise<string> {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const scale = vw > maxWidth ? maxWidth / vw : 1;
  canvas.width = Math.max(1, Math.round(vw * scale));
  canvas.height = Math.max(1, Math.round(vh * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo 2D canvas để trích xuất khung hình.');
  }
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality),
  );
  if (!blob) {
    // Fallback hiếm gặp (canvas bị taint hoặc trình duyệt cũ)
    return canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
  }
  return blobToBase64(blob);
}

function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

function releaseVideoElement(video: HTMLVideoElement) {
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    // Bỏ qua lỗi giải phóng
  }
}

export function probeBrowserVideoFile(file: File): Promise<BrowserVideoProbe> {
  return videoDecodeLimiter.run(() => probeBrowserVideoFileUnqueued(file));
}

async function probeBrowserVideoFileUnqueued(file: File): Promise<BrowserVideoProbe> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await waitForVideoReady(
      video,
      15000,
      `Trình giải mã HTML5 của trình duyệt không hỗ trợ xem trước "${file.name}". Chạy server có cài FFmpeg để xử lý định dạng này.`,
    );

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;

    let thumbnailDataUrl: string | undefined;
    try {
      const targetTime = Math.min(durationSec * 0.15, Math.max(0.2, durationSec - 0.2));
      await seekVideo(video, targetTime, 8000);
      const base64 = await captureCanvasFrame(video, canvas, 560, 0.78);
      if (base64) thumbnailDataUrl = `data:image/jpeg;base64,${base64}`;
    } catch {
      // Không nghiêm trọng: vẫn giữ metadata
    }

    return {
      width,
      height,
      durationSec,
      fps: null,
      fpsSource: 'unknown',
      thumbnailDataUrl,
      playableInBrowser: width > 0 && height > 0,
    };
  } catch (error) {
    return {
      width: 0,
      height: 0,
      durationSec: 1,
      fps: null,
      fpsSource: 'unknown',
      playableInBrowser: false,
      probeWarning:
        error instanceof Error
          ? error.message
          : 'Trình duyệt không giải mã được định dạng video này.',
    };
  } finally {
    releaseCanvas(canvas);
    releaseVideoElement(video);
    URL.revokeObjectURL(objectUrl);
  }
}

export interface ExtractFramesParams {
  videoUrl: string;
  localFile?: File;
  durationSec: number;
  intervalSec: number;
  maxFrames: number;
  maxWidth?: number;
  quality?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
}

/**
 * Tách khung hình đại diện trong trình duyệt. Tự xếp hàng qua videoDecodeLimiter
 * nên có thể gọi từ nhiều worker song song mà không làm nghẽn decoder.
 */
export function extractFramesFromVideoUrl(params: ExtractFramesParams): Promise<SampledFramePayload[]> {
  return videoDecodeLimiter.run(async () => {
    try {
      return await extractFramesOnce(params, 30000);
    } catch (firstErr) {
      // Thử lại 1 lần với thời gian chờ dài hơn (ổ mạng/HDD chậm, file nặng)
      const msg = firstErr instanceof Error ? firstErr.message : '';
      if (!/Hết thời gian|quá/.test(msg)) throw firstErr;
      return extractFramesOnce(params, 60000);
    }
  });
}

async function extractFramesOnce(
  params: ExtractFramesParams,
  readyTimeoutMs: number,
): Promise<SampledFramePayload[]> {
  const {
    videoUrl,
    localFile,
    durationSec,
    intervalSec,
    maxFrames,
    maxWidth = 512,
    quality = 0.72,
    rangeStartSec = 0,
    rangeEndSec,
  } = params;

  const objectUrl = localFile ? URL.createObjectURL(localFile) : null;
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  if (!objectUrl) video.crossOrigin = 'anonymous';
  // 'metadata': chỉ đọc phần đầu file, các lần seek sau đọc đúng đoạn cần (không nạp cả file vào bộ đệm)
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl ?? videoUrl;

  try {
    await waitForVideoReady(
      video,
      readyTimeoutMs,
      'Trình duyệt không giải mã được luồng video này (AVI/MKV/HEVC... cần server có cài FFmpeg).',
    );

    const actualDuration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSec;
    const start = Math.max(0, Math.min(rangeStartSec, Math.max(0, actualDuration - 0.5)));
    const end = Math.max(start + 0.5, Math.min(rangeEndSec ?? actualDuration, actualDuration));
    const span = Math.max(0.5, end - start);

    const countByInterval = Math.max(2, Math.ceil(span / Math.max(1, intervalSec)) + 1);
    const frameCount = Math.max(2, Math.min(maxFrames, countByInterval));

    const timestamps: number[] = [];
    for (let i = 0; i < frameCount; i++) {
      const ratio = frameCount === 1 ? 0 : i / (frameCount - 1);
      const ts = start + ratio * Math.max(0.2, span - 0.2);
      timestamps.push(Number(ts.toFixed(2)));
    }

    const frames: SampledFramePayload[] = [];
    let lastError: unknown = null;
    let consecutiveFailures = 0;
    for (const ts of timestamps) {
      try {
        await seekVideo(video, ts, 10000);
        const base64 = await captureCanvasFrame(video, canvas, maxWidth, quality);
        consecutiveFailures = 0;
        if (base64) {
          frames.push({
            timestampSec: ts,
            timecode: formatTimecode(ts),
            mimeType: 'image/jpeg',
            base64Data: base64,
          });
        }
      } catch (err) {
        // Bỏ qua khung lỗi thay vì hỏng cả video; dừng sớm nếu decoder kẹt liên tục
        lastError = err;
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) break;
      }
      await yieldToMainThread();
    }

    if (frames.length === 0) {
      throw lastError instanceof Error
        ? lastError
        : new Error('Không tách được khung hình nào từ video này.');
    }
    return frames;
  } finally {
    releaseCanvas(canvas);
    releaseVideoElement(video);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function encodeMonoWav16Bit(samples: Float32Array, sampleRate: number): Uint8Array {
  const byteLength = 44 + samples.length * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Giới hạn kích thước tệp đọc vào RAM để tách audio trong trình duyệt. */
const MAX_BROWSER_AUDIO_FILE_BYTES = 160 * 1024 * 1024;
const AUDIO_TARGET_RATE = 8000;

/**
 * Tách mẫu thoại WAV mono 8kHz trong trình duyệt.
 * - Chạy tuần tự qua audioDecodeLimiter (chỉ 1 tệp trong RAM mỗi lúc).
 * - Giải mã bằng OfflineAudioContext 8kHz: bộ đệm PCM nhỏ hơn ~12 lần so với 48kHz stereo mặc định.
 * - Tệp quá lớn được bỏ qua (khuyên dùng ffmpeg phía server cho file nặng).
 */
export function extractAudioSampleFromVideo(params: {
  localFile?: File;
  videoUrl?: string;
  maxDurationSec?: number;
}): Promise<import('../types/media').SampledAudioPayload | undefined> {
  if (params.localFile && params.localFile.size > MAX_BROWSER_AUDIO_FILE_BYTES) {
    return Promise.resolve(undefined);
  }
  return audioDecodeLimiter.run(() => extractAudioSampleUnqueued(params));
}

async function extractAudioSampleUnqueued(params: {
  localFile?: File;
  videoUrl?: string;
  maxDurationSec?: number;
}): Promise<import('../types/media').SampledAudioPayload | undefined> {
  const { localFile, videoUrl, maxDurationSec = 90 } = params;

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) return undefined;

  let arrayBuffer: ArrayBuffer | null = null;
  try {
    if (localFile) {
      arrayBuffer = await localFile.arrayBuffer();
    } else if (videoUrl) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 30000);
      try {
        const res = await fetch(videoUrl, { signal: controller.signal });
        if (!res.ok) return undefined;
        const lenHeader = Number(res.headers.get('content-length') || 0);
        if (lenHeader > MAX_BROWSER_AUDIO_FILE_BYTES) {
          void res.body?.cancel().catch(() => {});
          return undefined;
        }
        arrayBuffer = await res.arrayBuffer();
      } finally {
        window.clearTimeout(timer);
      }
    }
  } catch {
    return undefined;
  }

  if (!arrayBuffer || arrayBuffer.byteLength === 0) return undefined;

  try {
    // OfflineAudioContext chỉ dùng để giải mã + resample về 8kHz, không phát âm thanh
    const ctx = new OfflineCtx(1, AUDIO_TARGET_RATE, AUDIO_TARGET_RATE);
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    arrayBuffer = null;

    const clippedSec = Math.min(decoded.duration, maxDurationSec);
    if (!Number.isFinite(clippedSec) || clippedSec < 0.3) return undefined;

    const outputLength = Math.max(1, Math.min(decoded.length, Math.floor(clippedSec * decoded.sampleRate)));
    const mono = new Float32Array(outputLength);
    const channels = Math.max(1, decoded.numberOfChannels);

    let peak = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < outputLength; i += 1) {
        mono[i] += (data[i] || 0) / channels;
      }
    }
    for (let i = 0; i < outputLength; i += 1) {
      const abs = Math.abs(mono[i]);
      if (abs > peak) peak = abs;
    }

    // Bỏ qua nếu video hoàn toàn câm để không gửi dữ liệu thừa
    if (peak < 0.002) {
      return undefined;
    }

    const wavBytes = encodeMonoWav16Bit(mono, decoded.sampleRate);
    return {
      mimeType: 'audio/wav',
      base64Data: uint8ToBase64(wavBytes),
      durationSec: Number(clippedSec.toFixed(1)),
    };
  } catch {
    return undefined;
  }
}
