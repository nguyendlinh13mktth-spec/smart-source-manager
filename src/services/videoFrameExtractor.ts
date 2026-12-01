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
      }, 45000);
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

export async function extractAudioSampleFromVideo(params: {
  localFile?: File;
  videoUrl?: string;
  maxDurationSec?: number;
}): Promise<import('../types/media').SampledAudioPayload | undefined> {
  const { localFile, videoUrl, maxDurationSec = 90 } = params;
  if (localFile && localFile.size > 120 * 1024 * 1024) {
    return undefined;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return undefined;

  let arrayBuffer: ArrayBuffer | null = null;
  try {
    if (localFile) {
      arrayBuffer = await localFile.arrayBuffer();
    } else if (videoUrl) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(videoUrl, { signal: controller.signal });
        if (!res.ok) return undefined;
        const lenHeader = Number(res.headers.get('content-length') || 0);
        if (lenHeader > 120 * 1024 * 1024) return undefined;
        arrayBuffer = await res.arrayBuffer();
      } finally {
        window.clearTimeout(timer);
      }
    }
  } catch {
    return undefined;
  }

  if (!arrayBuffer || arrayBuffer.byteLength === 0) return undefined;

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const targetRate = 8000;
    const clippedSec = Math.min(decoded.duration, maxDurationSec);
    if (!Number.isFinite(clippedSec) || clippedSec < 0.3) return undefined;

    const outputLength = Math.max(1, Math.floor(clippedSec * targetRate));
    const mono = new Float32Array(outputLength);
    const ratio = decoded.sampleRate / targetRate;
    const channels = Math.max(1, decoded.numberOfChannels);
    const channelData = Array.from({ length: channels }, (_, ch) => decoded.getChannelData(ch));

    let peak = 0;
    for (let i = 0; i < outputLength; i += 1) {
      const srcIdx = Math.min(decoded.length - 1, Math.floor(i * ratio));
      let sum = 0;
      for (let ch = 0; ch < channels; ch += 1) {
        sum += channelData[ch][srcIdx] || 0;
      }
      const val = sum / channels;
      mono[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }

    // Bỏ qua nếu video hoàn toàn câm để không gửi dữ liệu thừa
    if (peak < 0.002) {
      return undefined;
    }

    const wavBytes = encodeMonoWav16Bit(mono, targetRate);
    return {
      mimeType: 'audio/wav',
      base64Data: uint8ToBase64(wavBytes),
      durationSec: Number(clippedSec.toFixed(1)),
    };
  } catch {
    return undefined;
  } finally {
    void ctx.close().catch(() => {});
  }
}


