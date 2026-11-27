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

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Trình duyệt không thể giải mã khung hình tại thời điểm này.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = Math.max(0, timeSec);
  });
}

function captureCanvasFrame(
  video: HTMLVideoElement,
  maxWidth = 560,
  quality = 0.74,
): { dataUrl: string; base64: string } {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const scale = vw > maxWidth ? maxWidth / vw : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vw * scale));
  canvas.height = Math.max(1, Math.round(vh * scale));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Không thể khởi tạo 2D canvas để trích xuất khung hình.');
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] ?? '';
    return { dataUrl, base64 };
  } finally {
    // Giải phóng bộ nhớ canvas ngay lập tức khi xử lý hàng loạt video
    canvas.width = 0;
    canvas.height = 0;
  }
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

export async function probeBrowserVideoFile(file: File): Promise<BrowserVideoProbe> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('Hết thời gian đọc metadata video trên trình duyệt.'));
      }, 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(
          new Error(
            `Trình giải mã HTML5 của trình duyệt không hỗ trợ xem trước "${file.name}". Bản Windows Local dùng FFmpeg sẽ xử lý được định dạng này.`,
          ),
        );
      };
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;

    let thumbnailDataUrl: string | undefined;
    try {
      const targetTime = Math.min(durationSec * 0.15, Math.max(0.2, durationSec - 0.2));
      await seekVideo(video, targetTime);
      thumbnailDataUrl = captureCanvasFrame(video, 560, 0.78).dataUrl;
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
    releaseVideoElement(video);
    URL.revokeObjectURL(objectUrl);
  }
}

export async function extractFramesFromVideoUrl(params: {
  videoUrl: string;
  localFile?: File;
  durationSec: number;
  intervalSec: number;
  maxFrames: number;
  maxWidth?: number;
  quality?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
}): Promise<SampledFramePayload[]> {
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
  video.crossOrigin = 'anonymous';
  // Dùng preload='metadata' khi đọc từ URL để tránh tải toàn bộ file trước khi seek; file cục bộ đọc tức thì
  video.preload = objectUrl ? 'auto' : 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl ?? videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('Hết thời gian tải luồng video để lấy khung hình.'));
      }, 15000);
      const onReady = () => {
        window.clearTimeout(timer);
        resolve();
      };
      // loadedmetadata đủ để seek ngay trên HTTP range stream, fallback loadeddata nếu cần
      video.onloadedmetadata = onReady;
      video.onloadeddata = onReady;
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(
          new Error(
            'Trình duyệt không giải mã được luồng video này (các định dạng như AVI hoặc MKV cần worker FFmpeg cục bộ).',
          ),
        );
      };
    });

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
    for (const ts of timestamps) {
      await seekVideo(video, ts);
      const { base64 } = captureCanvasFrame(video, maxWidth, quality);
      if (base64) {
        frames.push({
          timestampSec: ts,
          timecode: formatTimecode(ts),
          mimeType: 'image/jpeg',
          base64Data: base64,
        });
      }
    }

    return frames;
  } finally {
    releaseVideoElement(video);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

