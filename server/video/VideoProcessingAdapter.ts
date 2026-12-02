import { spawn } from 'child_process';
import os from 'os';
import type {
  SampledAudioPayload,
  SampledFramePayload,
  SystemCapabilities,
} from '../../src/types/media.ts';
import { formatTimecode } from '../../src/types/media.ts';
import { getGeminiModel, isGeminiConfigured } from '../ai/geminiClient.ts';

export interface LocalProbeResult {
  width: number;
  height: number;
  fps: number | null;
  durationSec: number;
  codec: string;
  hasAudio: boolean;
}

export interface FrameExtractionOptions {
  intervalSec: number;
  maxFrames: number;
  maxWidth?: number;
  /** Chất lượng JPEG kiểu trình duyệt 0..1 (đổi sang thang -q:v 2..31 của ffmpeg). */
  quality?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
}

/**
 * Tách lớp xử lý video khỏi trình duyệt.
 * - BrowserDemoVideoAdapter: máy chủ không có ffmpeg -> trình duyệt tự tách khung qua <video>+<canvas>.
 * - FfmpegLocalWorkerAdapter: máy chủ (Windows Local / Linux / macOS) có ffmpeg + ffprobe
 *   -> server tự đọc file trên ổ đĩa, tách frame JPEG & audio WAV 8kHz cực nhanh, trình duyệt không phải giải mã.
 */
export interface VideoProcessingAdapter {
  readonly adapterName: string;
  readonly supportsServerExtraction: boolean;
  probeMetadata(filePath: string): Promise<LocalProbeResult>;
  extractFrames(filePath: string, opts: FrameExtractionOptions): Promise<SampledFramePayload[]>;
  extractAudioSample(
    filePath: string,
    maxDurationSec: number,
  ): Promise<SampledAudioPayload | undefined>;
  extractThumbnailDataUrl(filePath: string, durationSec: number): Promise<string | undefined>;
  getCapabilities(): SystemCapabilities;
}

function baseCapabilities(): Pick<
  SystemCapabilities,
  'geminiConfigured' | 'geminiModel' | 'serverPlatform' | 'serverHostname' | 'supportsLocalDiskScan'
> {
  return {
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModel(),
    serverPlatform: process.platform,
    serverHostname: os.hostname(),
    supportsLocalDiskScan: process.platform === 'win32',
  };
}

export class BrowserDemoVideoAdapter implements VideoProcessingAdapter {
  readonly adapterName = 'BrowserCanvasVideoAdapter (HTML5 Canvas Frame Sampling)';
  readonly supportsServerExtraction = false;

  async probeMetadata(): Promise<LocalProbeResult> {
    throw new Error('Máy chủ chưa có ffprobe: metadata được đọc qua thẻ <video> của trình duyệt.');
  }

  async extractFrames(): Promise<SampledFramePayload[]> {
    throw new Error('Máy chủ chưa có ffmpeg: khung hình được tách trong trình duyệt qua Canvas.');
  }

  async extractAudioSample(): Promise<SampledAudioPayload | undefined> {
    return undefined;
  }

  async extractThumbnailDataUrl(): Promise<string | undefined> {
    return undefined;
  }

  getCapabilities(): SystemCapabilities {
    const isWindows = process.platform === 'win32';
    return {
      ...baseCapabilities(),
      runtimeMode: isWindows ? 'windows-local-hybrid' : 'ai-studio-browser-demo',
      demoMode: !isWindows,
      ffmpegAvailable: false,
      pythonWorkerAvailable: false,
      cudaNvdecAvailable: false,
      storageDriver: 'JsonFileStorageAdapter (SQLite-ready)',
      videoProcessingAdapter: this.adapterName,
      notes: [
        'Trình duyệt trích xuất khung hình trực tiếp qua HTML5 <video> + <canvas> (hàng đợi giải mã giới hạn để không treo tab).',
        'Cài ffmpeg + ffprobe vào PATH (hoặc đặt FFMPEG_PATH / FFPROBE_PATH trong .env) rồi khởi động lại server để tách frame/audio phía máy chủ nhanh hơn nhiều cho lô hàng trăm video.',
        'Tệp video gốc trên máy luôn được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hay xóa.',
      ],
    };
  }
}

/* ------------------------------------------------------------------ */
/* FFmpeg local worker                                                 */
/* ------------------------------------------------------------------ */

interface RunResult {
  stdout: Buffer;
  stderr: string;
  code: number | null;
}

function runBinary(
  bin: string,
  args: string[],
  opts: { timeoutMs: number; maxStdoutBytes?: number },
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderr = '';
    let settled = false;
    const maxOut = opts.maxStdoutBytes ?? 64 * 1024 * 1024;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(() => reject(new Error(`${bin} quá thời gian ${Math.round(opts.timeoutMs / 1000)}s`)));
    }, opts.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxOut) {
        child.kill('SIGKILL');
        finish(() => reject(new Error(`${bin} trả dữ liệu vượt giới hạn bộ nhớ.`)));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 8000) stderr += chunk.toString();
    });
    child.on('error', (err) => finish(() => reject(err)));
    child.on('close', (code) =>
      finish(() => resolve({ stdout: Buffer.concat(chunks), stderr, code })),
    );
  });
}

/** Hàng đợi giới hạn số tiến trình ffmpeg chạy đồng thời để không quá tải CPU/ổ đĩa. */
class ProcessLimiter {
  private active = 0;
  private waiters: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    while (this.active >= this.limit) {
      await new Promise<void>((r) => this.waiters.push(r));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      this.waiters.shift()?.();
    }
  }
}

function parseFps(raw: string | undefined): number | null {
  if (!raw) return null;
  const [num, den] = raw.split('/').map(Number);
  if (!Number.isFinite(num) || num <= 0) return null;
  const fps = den && Number.isFinite(den) && den > 0 ? num / den : num;
  return fps > 0 && fps < 1000 ? Number(fps.toFixed(3)) : null;
}

function jpegQualityToQscale(quality: number): number {
  // 1.0 -> 2 (tốt nhất), 0.0 -> 31 (thấp nhất)
  const q = Math.min(1, Math.max(0, quality));
  return Math.round(31 - q * 29);
}

function buildTimestamps(durationSec: number, opts: FrameExtractionOptions): number[] {
  const safeDur = Math.max(0.5, durationSec);
  const start = Math.max(0, Math.min(opts.rangeStartSec ?? 0, Math.max(0, safeDur - 0.5)));
  const end = Math.max(start + 0.5, Math.min(opts.rangeEndSec ?? safeDur, safeDur));
  const span = Math.max(0.5, end - start);
  const countByInterval = Math.max(2, Math.ceil(span / Math.max(1, opts.intervalSec)) + 1);
  const frameCount = Math.max(2, Math.min(Math.max(1, opts.maxFrames), countByInterval));
  const usable = Math.max(0.2, span - 0.3);
  const out: number[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const ratio = frameCount === 1 ? 0 : i / (frameCount - 1);
    out.push(Number((start + ratio * usable).toFixed(2)));
  }
  return out;
}

export class FfmpegLocalWorkerAdapter implements VideoProcessingAdapter {
  readonly adapterName: string;
  readonly supportsServerExtraction = true;
  private readonly limiter: ProcessLimiter;

  constructor(
    private readonly ffmpegPath: string,
    private readonly ffprobePath: string,
    private readonly version: string,
    concurrency?: number,
  ) {
    const cpu = Math.max(1, os.cpus()?.length ?? 4);
    const envLimit = Number(process.env.FFMPEG_CONCURRENCY);
    const limit =
      concurrency ??
      (Number.isFinite(envLimit) && envLimit > 0 ? envLimit : Math.max(2, Math.min(8, Math.floor(cpu / 2))));
    this.limiter = new ProcessLimiter(limit);
    this.adapterName = `FfmpegLocalWorkerAdapter (${version}, ${limit} tiến trình song song)`;
  }

  /** Dò ffmpeg/ffprobe trên PATH hoặc qua FFMPEG_PATH / FFPROBE_PATH. Trả null nếu không có. */
  static async detect(): Promise<FfmpegLocalWorkerAdapter | null> {
    if (process.env.DISABLE_FFMPEG === '1') return null;
    const ffmpegBin = (process.env.FFMPEG_PATH ?? '').trim() || 'ffmpeg';
    const ffprobeBin = (process.env.FFPROBE_PATH ?? '').trim() || 'ffprobe';
    try {
      const [ff, fp] = await Promise.all([
        runBinary(ffmpegBin, ['-hide_banner', '-version'], { timeoutMs: 8000 }),
        runBinary(ffprobeBin, ['-hide_banner', '-version'], { timeoutMs: 8000 }),
      ]);
      if (ff.code !== 0 || fp.code !== 0) return null;
      const firstLine = ff.stdout.toString().split(/\r?\n/)[0] ?? 'ffmpeg';
      const versionMatch = firstLine.match(/ffmpeg version (\S+)/i);
      return new FfmpegLocalWorkerAdapter(
        ffmpegBin,
        ffprobeBin,
        versionMatch ? `ffmpeg ${versionMatch[1]}` : 'ffmpeg',
      );
    } catch {
      return null;
    }
  }

  probeMetadata(filePath: string): Promise<LocalProbeResult> {
    return this.limiter.run(async () => {
      const res = await runBinary(
        this.ffprobePath,
        [
          '-v', 'error',
          '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate',
          '-of', 'json',
          filePath,
        ],
        { timeoutMs: 20000, maxStdoutBytes: 2 * 1024 * 1024 },
      );
      if (res.code !== 0) {
        throw new Error(`ffprobe không đọc được tệp: ${res.stderr.trim().slice(0, 300)}`);
      }
      const data = JSON.parse(res.stdout.toString() || '{}') as {
        format?: { duration?: string };
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          avg_frame_rate?: string;
          r_frame_rate?: string;
        }>;
      };
      const vStream = data.streams?.find((s) => s.codec_type === 'video');
      const hasAudio = Boolean(data.streams?.some((s) => s.codec_type === 'audio'));
      const duration = Number(data.format?.duration);
      return {
        width: vStream?.width ?? 0,
        height: vStream?.height ?? 0,
        fps: parseFps(vStream?.avg_frame_rate) ?? parseFps(vStream?.r_frame_rate),
        durationSec: Number.isFinite(duration) && duration > 0 ? duration : 1,
        codec: vStream?.codec_name ?? 'unknown',
        hasAudio,
      };
    });
  }

  private grabJpeg(filePath: string, ts: number, maxWidth: number, qscale: number): Promise<Buffer> {
    return this.limiter.run(async () => {
      const res = await runBinary(
        this.ffmpegPath,
        [
          '-hide_banner', '-loglevel', 'error', '-nostdin',
          // -ss trước -i: seek nhanh theo keyframe, không phải giải mã từ đầu file
          '-ss', ts.toFixed(2),
          '-i', filePath,
          '-frames:v', '1',
          '-an', '-sn', '-dn',
          '-vf', `scale='min(${maxWidth},iw)':-2`,
          '-q:v', String(qscale),
          '-f', 'image2pipe', '-c:v', 'mjpeg',
          'pipe:1',
        ],
        { timeoutMs: 30000, maxStdoutBytes: 8 * 1024 * 1024 },
      );
      if (res.code !== 0 || res.stdout.length === 0) {
        throw new Error(res.stderr.trim().slice(0, 300) || 'ffmpeg không trả khung hình.');
      }
      return res.stdout;
    });
  }

  async extractFrames(filePath: string, opts: FrameExtractionOptions): Promise<SampledFramePayload[]> {
    const probe = await this.probeMetadata(filePath);
    const timestamps = buildTimestamps(probe.durationSec, opts);
    const maxWidth = Math.max(160, Math.min(1280, opts.maxWidth ?? 512));
    const qscale = jpegQualityToQscale(opts.quality ?? 0.72);

    const results = await Promise.all(
      timestamps.map(async (ts) => {
        try {
          const jpeg = await this.grabJpeg(filePath, ts, maxWidth, qscale);
          const frame: SampledFramePayload = {
            timestampSec: ts,
            timecode: formatTimecode(ts),
            mimeType: 'image/jpeg',
            base64Data: jpeg.toString('base64'),
          };
          return frame;
        } catch {
          return null;
        }
      }),
    );
    const frames = results.filter((f): f is SampledFramePayload => Boolean(f));
    if (frames.length === 0) {
      throw new Error('ffmpeg không tách được khung hình nào từ tệp video này (tệp hỏng hoặc codec không hỗ trợ).');
    }
    return frames;
  }

  async extractAudioSample(
    filePath: string,
    maxDurationSec: number,
  ): Promise<SampledAudioPayload | undefined> {
    const sampleRate = 8000;
    const dur = Math.max(1, Math.min(600, maxDurationSec));
    const res = await this.limiter.run(() =>
      runBinary(
        this.ffmpegPath,
        [
          '-hide_banner', '-loglevel', 'error', '-nostdin',
          '-t', String(dur),
          '-i', filePath,
          '-vn', '-sn', '-dn',
          '-ac', '1', '-ar', String(sampleRate),
          '-c:a', 'pcm_s16le', '-f', 'wav',
          'pipe:1',
        ],
        { timeoutMs: 60000, maxStdoutBytes: (dur + 2) * sampleRate * 2 + 4096 },
      ),
    ).catch(() => null);

    if (!res || res.code !== 0 || res.stdout.length <= 44) return undefined;
    const wav = res.stdout;
    // Bỏ qua video câm để không gửi dữ liệu thừa lên Gemini
    let peak = 0;
    for (let i = 44; i + 1 < wav.length; i += 2) {
      const v = Math.abs(wav.readInt16LE(i));
      if (v > peak) peak = v;
      if (peak > 70) break;
    }
    if (peak <= 70) return undefined;

    const pcmBytes = wav.length - 44;
    return {
      mimeType: 'audio/wav',
      base64Data: wav.toString('base64'),
      durationSec: Number((pcmBytes / 2 / sampleRate).toFixed(1)),
    };
  }

  async extractThumbnailDataUrl(filePath: string, durationSec: number): Promise<string | undefined> {
    try {
      const ts = Math.min(durationSec * 0.15, Math.max(0.2, durationSec - 0.2));
      const jpeg = await this.grabJpeg(filePath, Math.max(0, ts), 560, jpegQualityToQscale(0.78));
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    } catch {
      return undefined;
    }
  }

  getCapabilities(): SystemCapabilities {
    const isWindows = process.platform === 'win32';
    return {
      ...baseCapabilities(),
      runtimeMode: isWindows ? 'windows-local-hybrid' : 'ai-studio-browser-demo',
      demoMode: false,
      ffmpegAvailable: true,
      pythonWorkerAvailable: false,
      cudaNvdecAvailable: false,
      storageDriver: 'JsonFileStorageAdapter (SQLite-ready)',
      videoProcessingAdapter: this.adapterName,
      notes: [
        `Đã phát hiện ${this.version} + ffprobe trên máy chủ: video quét từ ổ đĩa hoặc đã tải lên được tách frame/audio trực tiếp phía server, trình duyệt không phải giải mã.`,
        'Video liên kết qua quyền thư mục của trình duyệt (File System Access) vẫn tách khung trong trình duyệt với hàng đợi giải mã giới hạn.',
        'Tệp video gốc trên máy luôn được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hay xóa.',
      ],
    };
  }
}

/** Chọn adapter tốt nhất hiện có: ưu tiên ffmpeg local, nếu không có thì dùng Canvas trình duyệt. */
export async function createVideoProcessingAdapter(): Promise<VideoProcessingAdapter> {
  const ffmpeg = await FfmpegLocalWorkerAdapter.detect();
  if (ffmpeg) {
    console.log(`[video] ${ffmpeg.adapterName}`);
    return ffmpeg;
  }
  console.log('[video] Không tìm thấy ffmpeg/ffprobe -> tách khung hình trong trình duyệt.');
  return new BrowserDemoVideoAdapter();
}
