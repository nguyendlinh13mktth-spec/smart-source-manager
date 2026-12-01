import os from 'os';
import type { SystemCapabilities } from '../../src/types/media.ts';

export interface LocalProbeResult {
  width: number;
  height: number;
  fps: number | null;
  durationSec: number;
  codec: string;
}

export interface LocalFrameCandidate {
  timestampSec: number;
  imagePath: string;
  sceneCutScore?: number;
}

/**
 * Modular VideoProcessingAdapter interface designed to decouple the web app
 * from browser-only frame sampling. When deployed on Windows Local Web,
 * FfmpegLocalWorkerAdapter implements this interface using ffprobe, ffmpeg,
 * OpenCV scene-cut detection, and optional NVIDIA CUDA/NVDEC acceleration.
 */
export interface VideoProcessingAdapter {
  readonly adapterName: string;
  probeMetadata(filePath: string): Promise<LocalProbeResult>;
  extractSampledFrames(
    filePath: string,
    intervalSec: number,
    maxFrames: number,
  ): Promise<LocalFrameCandidate[]>;
  detectSceneCutCandidates(filePath: string): Promise<number[]>;
  getCapabilities(): SystemCapabilities;
}

export class BrowserDemoVideoAdapter implements VideoProcessingAdapter {
  readonly adapterName = 'BrowserCanvasVideoAdapter (HTML5 Canvas Frame Sampling)';

  async probeMetadata(): Promise<LocalProbeResult> {
    throw new Error(
      'Server-side ffprobe is not available in browser preview mode. Metadata is probed via browser HTML5 <video> element.',
    );
  }

  async extractSampledFrames(): Promise<LocalFrameCandidate[]> {
    throw new Error(
      'Server-side ffmpeg extraction is not available in browser preview mode. Representative frames are sampled in the browser via Canvas.',
    );
  }

  async detectSceneCutCandidates(): Promise<number[]> {
    return [];
  }

  getCapabilities(): SystemCapabilities {
    const isWindows = process.platform === 'win32';
    return {
      runtimeMode: isWindows ? 'windows-local-hybrid' : 'ai-studio-browser-demo',
      demoMode: !isWindows,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      geminiModel: 'gemini-4-hydrogen',
      ffmpegAvailable: false,
      pythonWorkerAvailable: false,
      cudaNvdecAvailable: false,
      storageDriver: 'JsonFileStorageAdapter (SQLite-ready)',
      videoProcessingAdapter: this.adapterName,
      serverPlatform: process.platform,
      serverHostname: os.hostname(),
      supportsLocalDiskScan: isWindows,
      notes: [
        'Trình duyệt trích xuất khung hình trực tiếp qua HTML5 <video> + <canvas> để gửi phân tích Gemini AI mà không cần tải file gốc lên mạng.',
        'Tệp video gốc trên máy luôn được bảo toàn nguyên vẹn, không bao giờ bị ghi đè hay xóa.',
        'Để máy chủ Node truy cập trực tiếp ổ đĩa Windows (D:\\...) và tạo thư mục hardlink 0 MB tự động, hãy chạy ứng dụng trực tiếp trên máy Windows (localhost:3000).',
      ],
    };
  }
}

/**
 * Blueprint adapter for future Windows Local Web deployment.
 * Replace BrowserDemoVideoAdapter with FfmpegLocalWorkerAdapter when running on a local workstation
 * with FFmpeg, Python 3.11+, OpenCV, and optional CUDA/NVDEC drivers.
 */
export class FfmpegLocalWorkerAdapter implements VideoProcessingAdapter {
  readonly adapterName = 'FfmpegLocalWorkerAdapter (Windows Local Blueprint)';

  async probeMetadata(): Promise<LocalProbeResult> {
    throw new Error('FfmpegLocalWorkerAdapter requires local Windows runtime with ffprobe on PATH.');
  }

  async extractSampledFrames(): Promise<LocalFrameCandidate[]> {
    throw new Error('FfmpegLocalWorkerAdapter requires local Windows runtime with ffmpeg on PATH.');
  }

  async detectSceneCutCandidates(): Promise<number[]> {
    throw new Error('FfmpegLocalWorkerAdapter requires local Python OpenCV / PySceneDetect worker.');
  }

  getCapabilities(): SystemCapabilities {
    return {
      runtimeMode: 'windows-local-hybrid',
      demoMode: false,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      geminiModel: 'gemini-4-hydrogen',
      ffmpegAvailable: true,
      pythonWorkerAvailable: true,
      cudaNvdecAvailable: false,
      storageDriver: 'SqliteStorageAdapter',
      videoProcessingAdapter: this.adapterName,
      notes: ['Local Windows workstation mode enabled.'],
    };
  }
}
