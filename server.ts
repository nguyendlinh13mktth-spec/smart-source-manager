import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type {
  BatchLinkImportItemResult,
  CategoryNode,
  EngineSettings,
  ReviewStatus,
  SampledAudioPayload,
  SampledFramePayload,
  SceneSegment,
  UnusedFolderBucket,
  VideoAsset,
  VideoScriptProject,
} from './src/types/media.ts';
import { formatTimecode } from './src/types/media.ts';
import {
  analyzeVideoWithFrames,
  discoverCategoriesWithAI,
  reanalyzeSingleSegment,
} from './server/ai/geminiService.ts';
import { matchScriptScenesToSources } from './server/ai/scriptMatcher.ts';
import { organizeUnusedSourcesWithAI } from './server/ai/unusedSourceOrganizer.ts';
import {
  SheetTabSelectionRequiredError,
  fetchAndParseGoogleSheetUrl,
  listGoogleSheetTabsFromUrl,
  parseDelimitedGrid,
  parseScriptBlocksFromGrid,
} from './server/scripts/scriptParser.ts';
import {
  JsonFileStorageAdapter,
  sanitizeWorkspaceId,
} from './server/storage/StorageAdapter.ts';
import {
  createDefaultSettings,
  createInitialCategories,
} from './server/data/seedData.ts';
import {
  BrowserDemoVideoAdapter,
  createVideoProcessingAdapter,
  type VideoProcessingAdapter,
} from './server/video/VideoProcessingAdapter.ts';
import { GeminiRequestError } from './server/ai/geminiClient.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const FONTS_DIR = path.resolve(DATA_DIR, 'fonts');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(FONTS_DIR)) {
  fs.mkdirSync(FONTS_DIR, { recursive: true });
}

function extractWorkspaceId(req: express.Request): string {
  const headerVal = req.header('x-workspace-id');
  const queryVal = typeof req.query.ws === 'string' ? req.query.ws : undefined;
  return sanitizeWorkspaceId(headerVal || queryVal);
}

function getFontManifestPath(workspaceId: string): string {
  const safeWs = sanitizeWorkspaceId(workspaceId);
  const resolved = path.resolve(FONTS_DIR, `manifest_${safeWs}.json`);
  if (!resolved.startsWith(FONTS_DIR + path.sep)) {
    throw new Error('Đường dẫn manifest font không hợp lệ.');
  }
  return resolved;
}

const storageAdapter = new JsonFileStorageAdapter(DATA_DIR);
let videoAdapter: VideoProcessingAdapter = new BrowserDemoVideoAdapter();

/** Đường dẫn tệp thật trên ổ đĩa máy chủ (quét ổ đĩa hoặc đã tải lên), null nếu chỉ tồn tại trong trình duyệt. */
function resolveServerVideoPath(video: VideoAsset): string | null {
  let fullPath: string | null = null;
  if (video.accessMode === 'local-disk-path' && video.localDiskPath) {
    fullPath = video.localDiskPath;
  } else if (video.videoUrl) {
    try {
      const parsedUrl = new URL(video.videoUrl, 'http://localhost');
      const storedFile = parsedUrl.searchParams.get('file');
      if (storedFile) {
        const candidate = path.resolve(UPLOADS_DIR, path.basename(storedFile));
        if (candidate.startsWith(UPLOADS_DIR + path.sep)) {
          fullPath = candidate;
        }
      }
    } catch {
      fullPath = null;
    }
  }
  return fullPath && fs.existsSync(fullPath) ? fullPath : null;
}

function httpStatusForError(error: unknown, fallback = 502): number {
  return error instanceof GeminiRequestError ? error.status : fallback;
}

interface ServerExtractOptions {
  intervalSec?: number;
  maxFrames?: number;
  maxWidth?: number;
  quality?: number;
  includeAudio?: boolean;
  audioMaxSec?: number;
}

function clampNum(v: unknown, min: number, max: number, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    // Non-destructive unique filename: never overwrite original files
    const safeBase = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeBase}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: 500 * 1024 * 1024, // 500 MB cap per upload
  },
});

const ALLOWED_FONT_EXTS = new Set(['.otf', '.ttf', '.woff2', '.woff']);

const fontStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, FONTS_DIR);
  },
  filename: (req, file, cb) => {
    const wsId = extractWorkspaceId(req);
    const slot = req.params.slot === 'display' ? 'display' : 'body';
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_FONT_EXTS.has(ext) ? ext : '.otf';
    cb(null, `${wsId}_${slot}_${Date.now()}${safeExt}`);
  },
});

const fontUpload = multer({
  storage: fontStorage,
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB cap per font file
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_FONT_EXTS.has(ext)) {
      cb(new Error('Chỉ hỗ trợ định dạng font .otf, .ttf, .woff2 hoặc .woff.'));
      return;
    }
    cb(null, true);
  },
});

interface StoredFontEntry {
  slot: 'display' | 'body';
  originalName: string;
  filename: string;
  url: string;
  uploadedAt: string;
}

interface StoredFontManifest {
  display: StoredFontEntry | null;
  body: StoredFontEntry | null;
}

function readFontManifest(workspaceId = 'default'): StoredFontManifest {
  try {
    const manifestPath = getFontManifestPath(workspaceId);
    if (!fs.existsSync(manifestPath)) {
      return { display: null, body: null };
    }
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredFontManifest>;
    return {
      display: parsed.display ?? null,
      body: parsed.body ?? null,
    };
  } catch {
    return { display: null, body: null };
  }
}

function writeFontManifest(manifest: StoredFontManifest, workspaceId = 'default'): void {
  const manifestPath = getFontManifestPath(workspaceId);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
}

async function startServer() {
  await storageAdapter.init('default');
  videoAdapter = await createVideoProcessingAdapter();

  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  app.get('/api/system/capabilities', (_req, res) => {
    const caps = videoAdapter.getCapabilities();
    caps.storageDriver = storageAdapter.driverName;
    res.json(caps);
  });

  app.get('/api/fonts', (req, res) => {
    const wsId = extractWorkspaceId(req);
    res.json(readFontManifest(wsId));
  });

  app.get('/api/fonts/file/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName) return res.status(400).end();
    const targetPath = path.resolve(FONTS_DIR, safeName);
    if (!targetPath.startsWith(FONTS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      return res.status(404).end();
    }
    const ext = path.extname(safeName).toLowerCase();
    const mime =
      ext === '.woff2'
        ? 'font/woff2'
        : ext === '.woff'
          ? 'font/woff'
          : ext === '.ttf'
            ? 'font/ttf'
            : 'font/otf';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(targetPath);
  });

  app.post('/api/fonts/:slot', (req, res) => {
    const wsId = extractWorkspaceId(req);
    const slot = req.params.slot;
    if (slot !== 'display' && slot !== 'body') {
      return res.status(400).json({ error: 'Loại font không hợp lệ.' });
    }
    fontUpload.single('font')(req, res, (err) => {
      if (err) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể tải tệp font lên.',
        });
      }
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'Chưa nhận được tệp font.' });
      }
      const manifest = readFontManifest(wsId);
      const prev = manifest[slot];
      if (prev?.filename) {
        const oldPath = path.resolve(FONTS_DIR, path.basename(prev.filename));
        if (
          oldPath.startsWith(FONTS_DIR + path.sep) &&
          oldPath !== file.path &&
          fs.existsSync(oldPath)
        ) {
          fs.unlinkSync(oldPath);
        }
      }
      manifest[slot] = {
        slot,
        originalName: file.originalname,
        filename: file.filename,
        url: `/api/fonts/file/${encodeURIComponent(file.filename)}?ws=${encodeURIComponent(wsId)}`,
        uploadedAt: new Date().toISOString(),
      };
      writeFontManifest(manifest, wsId);
      return res.status(201).json({ fonts: manifest });
    });
  });

  app.delete('/api/fonts/:slot', (req, res) => {
    const wsId = extractWorkspaceId(req);
    const slot = req.params.slot;
    if (slot !== 'display' && slot !== 'body') {
      return res.status(400).json({ error: 'Loại font không hợp lệ.' });
    }
    const manifest = readFontManifest(wsId);
    const prev = manifest[slot];
    if (prev?.filename) {
      const oldPath = path.resolve(FONTS_DIR, path.basename(prev.filename));
      if (oldPath.startsWith(FONTS_DIR + path.sep) && fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }
    manifest[slot] = null;
    writeFontManifest(manifest, wsId);
    return res.json({ fonts: manifest });
  });

  app.get('/api/bootstrap', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      const capabilities = videoAdapter.getCapabilities();
      capabilities.storageDriver = storageAdapter.driverName;

      res.json({
        videos: state.videos,
        categories: state.categories,
        suggestions: state.suggestions,
        activity: state.activity,
        settings: state.settings,
        capabilities,
        scripts: state.scripts,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load application state.',
      });
    }
  });

  app.post('/api/workspace/restore', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const defaultSettings = createDefaultSettings();
      const rawSettings =
        body.settings && typeof body.settings === 'object'
          ? (body.settings as Partial<EngineSettings>)
          : {};
      const rawThreshold =
        rawSettings.dialogueMatchThreshold ?? defaultSettings.dialogueMatchThreshold ?? 0.7;
      const clampedThreshold = Math.min(
        0.95,
        Math.max(0.4, Number.isFinite(Number(rawThreshold)) ? Number(rawThreshold) : 0.7),
      );
      const mergedSettings: EngineSettings = {
        ...defaultSettings,
        ...rawSettings,
        matchingMode:
          rawSettings.matchingMode === 'visual_only' ||
          rawSettings.matchingMode === 'dialogue_flexible'
            ? rawSettings.matchingMode
            : defaultSettings.matchingMode,
        dialogueMatchThreshold: Number(clampedThreshold.toFixed(2)),
      };

      const rawCategories = Array.isArray(body.categories) ? (body.categories as CategoryNode[]) : [];
      const restoredState = {
        videos: Array.isArray(body.videos) ? (body.videos as VideoAsset[]) : [],
        categories: rawCategories.length > 0 ? rawCategories : createInitialCategories(),
        suggestions: Array.isArray(body.suggestions) ? body.suggestions : [],
        activity: Array.isArray(body.activity) ? body.activity.slice(0, 60) : [],
        settings: mergedSettings,
        scripts: Array.isArray(body.scripts) ? (body.scripts as VideoScriptProject[]) : [],
      };

      await storageAdapter.writeState(restoredState, wsId);
      const capabilities = videoAdapter.getCapabilities();
      capabilities.storageDriver = storageAdapter.driverName;

      return res.json({
        videos: restoredState.videos,
        categories: restoredState.categories,
        suggestions: restoredState.suggestions,
        activity: restoredState.activity,
        settings: restoredState.settings,
        capabilities,
        scripts: restoredState.scripts,
      });
    } catch (error) {
      return res.status(400).json({
        error:
          error instanceof Error ? error.message : 'Không thể khôi phục tiến trình cục bộ.',
      });
    }
  });

  app.get('/api/activity', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      res.json({ activity: state.activity });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load activity log.',
      });
    }
  });

  app.post('/api/videos/upload', upload.single('video'), async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'No video file was received.' });
      }

      const id = `vid_up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const width = Number(req.body.width) || 0;
      const height = Number(req.body.height) || 0;
      const durationSec = Math.max(1, Number(req.body.durationSec) || 1);
      const rawFps = req.body.fps ? Number(req.body.fps) : null;
      const fpsSource =
        (req.body.fpsSource as VideoAsset['metadata']['fpsSource']) || 'unknown';
      const thumbnailDataUrl =
        typeof req.body.thumbnailDataUrl === 'string' && req.body.thumbnailDataUrl.startsWith('data:image/')
          ? req.body.thumbnailDataUrl
          : undefined;

      // Save stored filename map inside videoUrl query or metadata path
      const storedFileName = file.filename;
      const relativePath =
        typeof req.body.relativePath === 'string' && req.body.relativePath.trim()
          ? req.body.relativePath.trim()
          : undefined;

      const newVideo: VideoAsset = {
        id,
        filename: file.originalname,
        relativePath,
        accessMode: 'uploaded',
        origin: 'uploaded',
        uploadedAt: new Date().toISOString(),
        videoUrl: `/api/videos/${id}/stream?file=${encodeURIComponent(storedFileName)}&ws=${encodeURIComponent(wsId)}`,
        thumbnailUrl: thumbnailDataUrl,
        metadata: {
          width,
          height,
          fps: rawFps,
          fpsSource,
          sizeBytes: file.size,
          durationSec,
          mimeType: file.mimetype || 'video/mp4',
        },
        reviewStatus: 'pending_analysis',
        videoAnalysis: null,
        segments: [],
        analysisError: null,
      };

      await storageAdapter.upsertVideoWithActivity(
        newVideo,
        {
          id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: new Date().toISOString(),
          action: 'Tải lên Video Nguồn',
          targetTitle: newVideo.relativePath || newVideo.filename,
          targetId: newVideo.id,
          origin: 'uploaded',
          details: `Đã xếp hàng Chờ phân tích (${Math.round(durationSec)}s, ${width || '?'}x${height || '?'}).`,
        },
        wsId,
      );

      return res.status(201).json({ video: newVideo });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to upload video file.',
      });
    }
  });

  app.post('/api/videos/link-folder', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { items, folderLabel } = req.body as {
        folderLabel?: string;
        items?: Array<{
          filename: string;
          relativePath?: string;
          width: number;
          height: number;
          durationSec: number;
          fps: number | null;
          fpsSource: VideoAsset['metadata']['fpsSource'];
          sizeBytes: number;
          mimeType: string;
          thumbnailDataUrl?: string;
        }>;
      };

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Không có tệp video hợp lệ nào trong thư mục.' });
      }

      const state = await storageAdapter.readState(wsId);
      const linkedVideos: VideoAsset[] = [];
      let newlyAddedCount = 0;

      for (const item of items) {
        const keyRel = (item.relativePath || item.filename).trim().toLowerCase();
        const existing = state.videos.find(
          (v) =>
            v.accessMode === 'browser-folder-link' &&
            (v.relativePath || v.filename).trim().toLowerCase() === keyRel &&
            v.metadata.sizeBytes === item.sizeBytes,
        );

        if (existing) {
          if (!existing.thumbnailUrl && item.thumbnailDataUrl) {
            existing.thumbnailUrl = item.thumbnailDataUrl;
          }
          linkedVideos.push(existing);
          continue;
        }

        const id = `vid_dir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const created: VideoAsset = {
          id,
          filename: item.filename,
          relativePath: item.relativePath,
          accessMode: 'browser-folder-link',
          origin: 'uploaded',
          uploadedAt: new Date().toISOString(),
          thumbnailUrl:
            item.thumbnailDataUrl && item.thumbnailDataUrl.startsWith('data:image/')
              ? item.thumbnailDataUrl
              : undefined,
          metadata: {
            width: Number(item.width) || 0,
            height: Number(item.height) || 0,
            fps: item.fps ?? null,
            fpsSource: item.fpsSource || 'unknown',
            sizeBytes: Number(item.sizeBytes) || 0,
            durationSec: Math.max(1, Number(item.durationSec) || 1),
            mimeType: item.mimeType || 'video/mp4',
          },
          reviewStatus: 'pending_analysis',
          videoAnalysis: null,
          segments: [],
          analysisError: null,
        };
        state.videos.unshift(created);
        linkedVideos.push(created);
        newlyAddedCount += 1;
      }

      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Liên kết Thư mục Cục bộ',
          targetTitle: folderLabel || `${items.length} video từ thư mục`,
          targetId: linkedVideos[0]?.id ?? 'folder',
          origin: 'uploaded' as const,
          details: `Đã quét ${items.length} video (${newlyAddedCount} mới, ${items.length - newlyAddedCount} liên kết lại) không cần upload file gốc.`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.status(201).json({
        videos: linkedVideos,
        newlyAddedCount,
        relinkedCount: items.length - newlyAddedCount,
      });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể liên kết thư mục video.',
      });
    }
  });

  app.post('/api/local/scan-directory', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const rawDir = String((req.body as { directoryPath?: string }).directoryPath ?? '').trim();
      if (!rawDir) {
        return res.status(400).json({ error: 'Vui lòng nhập đường dẫn thư mục cần quét.' });
      }

      const resolved = path.resolve(rawDir);
      if (!fs.existsSync(resolved)) {
        const looksLikeWindowsDrive = /^[a-zA-Z]:[\\/]/.test(rawDir);
        const message = looksLikeWindowsDrive
          ? `Không thể đọc trực tiếp đường dẫn "${rawDir}" từ Cloud Preview vì máy chủ hiện đang chạy trên Linux cloud, không nằm trên ổ đĩa máy bạn. Hãy bấm nút "Chọn cả Thư mục" ngay bên cạnh để trình duyệt quét trực tiếp thư mục trên máy bạn (không cần tải file gốc), hoặc chạy Smart Source Manager ở chế độ Windows Local Web.`
          : `Thư mục "${rawDir}" không tồn tại trên máy chủ hiện tại.`;
        return res.status(400).json({ error: message });
      }

      const stat = await fs.promises.stat(resolved);
      if (!stat.isDirectory()) {
        return res.status(400).json({ error: `"${rawDir}" không phải là một thư mục hợp lệ.` });
      }

      const SUPPORTED_EXT = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm']);
      const MIME_MAP: Record<string, string> = {
        '.mp4': 'video/mp4',
        '.mov': 'video/quicktime',
        '.avi': 'video/x-msvideo',
        '.mkv': 'video/x-matroska',
        '.webm': 'video/webm',
      };

      const foundFiles: Array<{ fullPath: string; relPath: string; size: number; ext: string }> = [];
      const walk = async (dir: string) => {
        if (foundFiles.length >= 2000) return;
        const entries = await fs.promises.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (foundFiles.length >= 2000) break;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(full);
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (SUPPORTED_EXT.has(ext)) {
              const fStat = await fs.promises.stat(full);
              foundFiles.push({
                fullPath: full,
                relPath: path.relative(resolved, full).replace(/\\/g, '/'),
                size: fStat.size,
                ext,
              });
            }
          }
        }
      };

      await walk(resolved);
      if (foundFiles.length === 0) {
        return res.status(400).json({
          error: `Không tìm thấy tệp video (MP4, MOV, AVI, MKV, WEBM) nào trong "${rawDir}".`,
        });
      }

      // Có ffprobe: đọc metadata thật (thời lượng, kích thước, fps) + ảnh thumbnail song song có giới hạn
      const probedMeta = new Map<
        string,
        { width: number; height: number; fps: number | null; durationSec: number; thumbnailUrl?: string }
      >();
      if (videoAdapter.supportsServerExtraction) {
        await Promise.all(
          foundFiles.map(async (f) => {
            try {
              const meta = await videoAdapter.probeMetadata(f.fullPath);
              const thumbnailUrl = await videoAdapter.extractThumbnailDataUrl(f.fullPath, meta.durationSec);
              probedMeta.set(f.fullPath, {
                width: meta.width,
                height: meta.height,
                fps: meta.fps,
                durationSec: meta.durationSec,
                thumbnailUrl,
              });
            } catch {
              // Tệp lỗi: vẫn lập chỉ mục, metadata sẽ được đọc lại khi phân tích
            }
          }),
        );
      }

      const state = await storageAdapter.readState(wsId);
      const added: VideoAsset[] = [];

      for (const f of foundFiles) {
        const existing = state.videos.find(
          (v) => v.localDiskPath === f.fullPath && v.metadata.sizeBytes === f.size,
        );
        if (existing) {
          added.push(existing);
          continue;
        }
        const id = `vid_local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const meta = probedMeta.get(f.fullPath);
        const created: VideoAsset = {
          id,
          filename: path.basename(f.fullPath),
          relativePath: f.relPath,
          localDiskPath: f.fullPath,
          accessMode: 'local-disk-path',
          origin: 'uploaded',
          uploadedAt: new Date().toISOString(),
          videoUrl: `/api/videos/${id}/stream?ws=${encodeURIComponent(wsId)}`,
          thumbnailUrl: meta?.thumbnailUrl,
          metadata: {
            width: meta?.width ?? 0,
            height: meta?.height ?? 0,
            fps: meta?.fps ?? null,
            fpsSource: meta?.fps ? 'ffprobe' : 'unknown',
            sizeBytes: f.size,
            durationSec: meta?.durationSec ?? 1,
            mimeType: MIME_MAP[f.ext] || 'video/mp4',
          },
          reviewStatus: 'pending_analysis',
          videoAnalysis: null,
          segments: [],
          analysisError: null,
        };
        state.videos.unshift(created);
        added.push(created);
      }

      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Quét Thư mục Ổ đĩa Cục bộ',
          targetTitle: rawDir,
          targetId: added[0]?.id ?? 'local_dir',
          origin: 'uploaded' as const,
          details: `Đã lập chỉ mục ${foundFiles.length} video nguyên bản từ đường dẫn cục bộ.`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.status(201).json({ videos: added, totalFound: foundFiles.length });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Lỗi khi quét đường dẫn thư mục.',
      });
    }
  });

  app.post('/api/local/check-access', async (req, res) => {
    try {
      const rawDir = String((req.body as { directoryPath?: string }).directoryPath ?? '').trim();
      const isWindowsHost = process.platform === 'win32';
      if (!rawDir) {
        return res.json({
          accessible: false,
          isWindowsHost,
          serverPlatform: process.platform,
          message: 'Chưa nhập đường dẫn thư mục máy chủ cục bộ.',
        });
      }

      const resolved = path.resolve(rawDir);
      if (!fs.existsSync(resolved)) {
        const looksLikeWindowsDrive = /^[a-zA-Z]:[\\/]/.test(rawDir);
        return res.json({
          accessible: false,
          isWindowsHost,
          serverPlatform: process.platform,
          resolvedPath: resolved,
          message:
            looksLikeWindowsDrive && !isWindowsHost
              ? `Máy chủ hiện đang chạy trên môi trường ${process.platform} nên chưa đọc trực tiếp được ổ "${rawDir}" trên máy Windows. Hãy dùng quyền Trình duyệt ("Cấp quyền Thư mục trên Máy") hoặc chạy server trực tiếp trên Windows (localhost:3000).`
              : `Không tìm thấy thư mục "${rawDir}" trên máy chủ hiện tại.`,
        });
      }

      const stat = await fs.promises.stat(resolved);
      if (!stat.isDirectory()) {
        return res.json({
          accessible: false,
          isWindowsHost,
          serverPlatform: process.platform,
          resolvedPath: resolved,
          message: `"${rawDir}" không phải là thư mục hợp lệ.`,
        });
      }

      await fs.promises.access(resolved, fs.constants.R_OK);
      let writable = false;
      try {
        await fs.promises.access(resolved, fs.constants.W_OK);
        writable = true;
      } catch {
        writable = false;
      }

      return res.json({
        accessible: true,
        writable,
        isWindowsHost,
        serverPlatform: process.platform,
        resolvedPath: resolved,
        message: writable
          ? `Đã xác nhận quyền đọc & tạo thư mục tại "${resolved}".`
          : `Đã xác nhận quyền đọc tại "${resolved}" (chỉ đọc).`,
      });
    } catch (error) {
      return res.status(500).json({
        accessible: false,
        error: error instanceof Error ? error.message : 'Không kiểm tra được quyền truy cập thư mục.',
      });
    }
  });

  app.get('/api/videos/:id/stream', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const video = await storageAdapter.getVideo(req.params.id, wsId);
      if (!video) {
        return res.status(404).json({ error: 'Uploaded video stream not found.' });
      }

      const fullPath = resolveServerVideoPath(video);
      if (!fullPath) {
        return res.status(404).json({ error: 'Media file does not exist on disk.' });
      }

      const stat = fs.statSync(fullPath);
      const fileSize = stat.size;
      const range = req.headers.range;
      const contentType = video.metadata.mimeType || 'video/mp4';

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;
        const stream = fs.createReadStream(fullPath, { start, end });
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': contentType,
        });
        stream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': contentType,
        });
        fs.createReadStream(fullPath).pipe(res);
      }
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to stream video.',
      });
    }
  });

  app.post('/api/videos/:id/analyze', async (req, res) => {
    const wsId = extractWorkspaceId(req);
    const videoId = req.params.id;
    try {
      const state = await storageAdapter.readState(wsId);
      const video = state.videos.find((v) => v.id === videoId);
      if (!video) {
        return res.status(404).json({ error: 'Video asset not found in persisted library.' });
      }

      const body = req.body as {
        frames?: SampledFramePayload[];
        customInstructions?: string;
        audioClip?: SampledAudioPayload;
        serverExtract?: ServerExtractOptions;
      };
      const { customInstructions } = body;
      let frames = Array.isArray(body.frames) ? body.frames : [];
      let audioClip = body.audioClip;

      // Ưu tiên ffmpeg phía máy chủ khi client yêu cầu và tệp nằm trên ổ đĩa server
      if (frames.length === 0 && body.serverExtract) {
        const filePath = resolveServerVideoPath(video);
        if (!videoAdapter.supportsServerExtraction || !filePath) {
          return res.status(409).json({
            error:
              'Máy chủ không thể tự tách khung hình cho video này (chưa có ffmpeg hoặc tệp chỉ nằm trong trình duyệt). Hãy để trình duyệt tách khung hình.',
            code: 'SERVER_EXTRACT_UNAVAILABLE',
          });
        }
        const opts = body.serverExtract;
        const [extractedFrames, extractedAudio] = await Promise.all([
          videoAdapter.extractFrames(filePath, {
            intervalSec: clampNum(opts.intervalSec, 1, 120, state.settings.defaultSampleIntervalSec || 5),
            maxFrames: clampNum(opts.maxFrames, 2, 24, state.settings.maxFramesPerVideo || 8),
            maxWidth: clampNum(opts.maxWidth, 160, 1280, 512),
            quality: clampNum(opts.quality, 0.3, 0.95, 0.72),
          }),
          opts.includeAudio
            ? videoAdapter.extractAudioSample(filePath, clampNum(opts.audioMaxSec, 5, 300, 90))
            : Promise.resolve(undefined),
        ]);
        frames = extractedFrames;
        audioClip = extractedAudio;
      }

      if (frames.length === 0) {
        return res.status(400).json({
          error:
            'Chưa có khung hình đại diện nào để gửi Gemini. Video tải lên/liên kết cần được tách khung hình (trình duyệt hoặc ffmpeg) trước khi phân tích.',
        });
      }

      const result = await analyzeVideoWithFrames({
        video,
        frames,
        audioClip,
        categories: state.categories,
        settings: state.settings,
        customInstructions,
      });

      const updated: VideoAsset = {
        ...video,
        thumbnailUrl: video.thumbnailUrl || result.segments[0]?.thumbnailUrl,
        videoAnalysis: result.videoAnalysis,
        segments: result.segments,
        reviewStatus:
          result.videoAnalysis.confidenceScore < 0.78 ? 'needs_review' : 'analyzed',
        analysisError: null,
      };

      await storageAdapter.upsertVideoWithActivity(
        updated,
        {
          id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: new Date().toISOString(),
          action: 'Hoàn tất Phân tích Gemini',
          targetTitle: updated.filename,
          targetId: updated.id,
          origin: updated.origin,
          details: `Phân loại "${updated.videoAnalysis?.mainCategory}" · ${updated.segments.length} phân cảnh.`,
        },
        wsId,
      );

      return res.json({ video: updated });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Gemini AI analysis failed unexpectedly.';
      const existing = await storageAdapter.getVideo(videoId, wsId);
      if (existing) {
        await storageAdapter.upsertVideo(
          {
            ...existing,
            analysisError: message,
          },
          wsId,
        );
      }
      return res.status(httpStatusForError(error)).json({ error: message });
    }
  });

  app.post('/api/videos/:id/segments/:segmentId/analyze', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      const video = state.videos.find((v) => v.id === req.params.id);
      if (!video) {
        return res.status(404).json({ error: 'Parent video not found.' });
      }
      const segmentIdx = video.segments.findIndex((s) => s.id === req.params.segmentId);
      if (segmentIdx < 0) {
        return res.status(404).json({ error: 'Segment not found.' });
      }

      const segBody = req.body as {
        frames?: SampledFramePayload[];
        customInstructions?: string;
        serverExtract?: ServerExtractOptions;
      };
      const { customInstructions } = segBody;
      let frames = Array.isArray(segBody.frames) ? segBody.frames : [];
      const targetSegment = video.segments[segmentIdx];
      if (frames.length === 0 && segBody.serverExtract) {
        const filePath = resolveServerVideoPath(video);
        if (!videoAdapter.supportsServerExtraction || !filePath) {
          return res.status(409).json({
            error: 'Máy chủ không thể tự tách khung hình cho phân cảnh này.',
            code: 'SERVER_EXTRACT_UNAVAILABLE',
          });
        }
        frames = await videoAdapter.extractFrames(filePath, {
          intervalSec: clampNum(segBody.serverExtract.intervalSec, 1, 30, 2),
          maxFrames: clampNum(segBody.serverExtract.maxFrames, 2, 12, 6),
          maxWidth: clampNum(segBody.serverExtract.maxWidth, 160, 1280, 512),
          quality: clampNum(segBody.serverExtract.quality, 0.3, 0.95, 0.72),
          rangeStartSec: targetSegment.startTimeSec,
          rangeEndSec: targetSegment.endTimeSec,
        });
      }

      if (frames.length === 0) {
        return res.status(400).json({
          error: 'No sampled frames provided for this segment time range.',
        });
      }

      const updatedSegment = await reanalyzeSingleSegment({
        video,
        segment: video.segments[segmentIdx],
        frames,
        categories: state.categories,
        customInstructions,
      });

      const nextSegments = [...video.segments];
      nextSegments[segmentIdx] = updatedSegment;

      const updatedVideo: VideoAsset = {
        ...video,
        segments: nextSegments,
      };

      await storageAdapter.upsertVideo(updatedVideo, wsId);
      await storageAdapter.appendActivity(
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Segment Re-analyzed',
          targetTitle: `${video.filename} (${updatedSegment.startTimecode}–${updatedSegment.endTimecode})`,
          targetId: video.id,
          origin: video.origin,
          details: `Updated segment "${updatedSegment.title}" via Gemini.`,
        },
        wsId,
      );

      return res.json({ video: updatedVideo, segment: updatedSegment });
    } catch (error) {
      return res.status(httpStatusForError(error)).json({
        error: error instanceof Error ? error.message : 'Segment re-analysis failed.',
      });
    }
  });

  app.patch('/api/videos/:id', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const existing = await storageAdapter.getVideo(req.params.id, wsId);
      if (!existing) {
        return res.status(404).json({ error: 'Video asset not found.' });
      }

      const patch = req.body as Partial<VideoAsset>;
      let nextSegments: SceneSegment[] = existing.segments;

      if (Array.isArray(patch.segments)) {
        nextSegments = patch.segments
          .map((seg) => {
            const start = Math.max(0, Number(seg.startTimeSec) || 0);
            const end = Math.max(start + 1, Number(seg.endTimeSec) || start + 1);
            return {
              ...seg,
              parentVideoId: existing.id,
              startTimeSec: start,
              endTimeSec: end,
              startTimecode: formatTimecode(start),
              endTimecode: formatTimecode(end),
              durationSec: Math.max(1, end - start),
            };
          })
          .sort((a, b) => a.startTimeSec - b.startTimeSec);
      }

      const updated: VideoAsset = {
        ...existing,
        reviewStatus: patch.reviewStatus ?? existing.reviewStatus,
        videoAnalysis:
          patch.videoAnalysis !== undefined ? patch.videoAnalysis : existing.videoAnalysis,
        segments: nextSegments,
        analysisError:
          patch.analysisError !== undefined ? patch.analysisError : existing.analysisError,
      };

      await storageAdapter.upsertVideo(updated, wsId);

      if (patch.reviewStatus && patch.reviewStatus !== existing.reviewStatus) {
        await storageAdapter.appendActivity(
          {
            id: `act_${Date.now()}`,
            timestamp: new Date().toISOString(),
            action: `Review Status -> ${patch.reviewStatus}`,
            targetTitle: updated.filename,
            targetId: updated.id,
            origin: updated.origin,
            details: `Updated review status to ${patch.reviewStatus}.`,
          },
          wsId,
        );
      }

      return res.json({ video: updated });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update video record.',
      });
    }
  });

  app.post('/api/videos/batch-review', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { videoIds, reviewStatus } = req.body as {
        videoIds: string[];
        reviewStatus: ReviewStatus;
      };
      if (!Array.isArray(videoIds) || videoIds.length === 0) {
        return res.status(400).json({ error: 'No videoIds provided.' });
      }
      const state = await storageAdapter.readState(wsId);
      const idSet = new Set(videoIds);
      let updatedCount = 0;

      state.videos = state.videos.map((v) => {
        if (!idSet.has(v.id)) return v;
        updatedCount += 1;
        return {
          ...v,
          reviewStatus,
          segments:
            reviewStatus === 'approved' || reviewStatus === 'rejected'
              ? v.segments.map((s) => ({ ...s, reviewStatus }))
              : v.segments,
        };
      });

      await storageAdapter.writeState(state, wsId);
      await storageAdapter.appendActivity(
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: `Batch Review (${reviewStatus})`,
          targetTitle: `${updatedCount} video asset(s)`,
          targetId: videoIds[0],
          origin: 'uploaded',
          details: `Applied ${reviewStatus} across ${updatedCount} selected asset(s).`,
        },
        wsId,
      );

      return res.json({ videos: state.videos, updatedCount });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Batch review failed.',
      });
    }
  });

  app.put('/api/categories', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { categories } = req.body as { categories: CategoryNode[] };
      if (!Array.isArray(categories)) {
        return res.status(400).json({ error: 'Invalid categories payload.' });
      }
      const saved = await storageAdapter.saveCategories(categories, wsId);
      return res.json({ categories: saved });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save categories.',
      });
    }
  });

  app.post('/api/categories/merge', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { sourceCategoryId, targetCategoryId } = req.body as {
        sourceCategoryId: string;
        targetCategoryId: string;
      };
      const state = await storageAdapter.readState(wsId);
      const source = state.categories.find((c) => c.id === sourceCategoryId);
      const target = state.categories.find((c) => c.id === targetCategoryId);

      if (!source || !target || source.id === target.id) {
        return res.status(400).json({ error: 'Invalid source or target category for merge.' });
      }

      const replaceName = (val: string) => (val === source.name ? target.name : val);
      const dedupe = (arr: string[]) => Array.from(new Set(arr.map(replaceName)));

      state.videos = state.videos.map((v) => ({
        ...v,
        videoAnalysis: v.videoAnalysis
          ? {
              ...v.videoAnalysis,
              mainCategory: replaceName(v.videoAnalysis.mainCategory),
              subcategories: dedupe(v.videoAnalysis.subcategories),
              categories: dedupe(v.videoAnalysis.categories),
            }
          : null,
        segments: v.segments.map((s) => ({
          ...s,
          category: replaceName(s.category),
          subcategory: replaceName(s.subcategory),
          categories: dedupe(s.categories),
        })),
      }));

      state.categories = state.categories
        .filter((c) => c.id !== source.id)
        .map((c) => (c.parentId === source.id ? { ...c, parentId: target.id } : c));

      await storageAdapter.writeState(state, wsId);
      await storageAdapter.appendActivity(
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Merged Categories',
          targetTitle: `${source.name} -> ${target.name}`,
          targetId: target.id,
          origin: 'sample',
          details: `Reassigned videos and segments from "${source.name}" into "${target.name}".`,
        },
        wsId,
      );

      return res.json({ categories: state.categories, videos: state.videos });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to merge categories.',
      });
    }
  });

  app.post('/api/tags/manage', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { action, tag, nextTag } = req.body as {
        action: 'rename' | 'delete';
        tag: string;
        nextTag?: string;
      };
      const state = await storageAdapter.readState(wsId);
      const targetLower = tag.trim().toLowerCase();

      const updateTagList = (tags: string[]): string[] => {
        if (action === 'delete') {
          return tags.filter((t) => t.trim().toLowerCase() !== targetLower);
        }
        const replacement = (nextTag ?? '').trim();
        if (!replacement) return tags;
        return Array.from(
          new Set(tags.map((t) => (t.trim().toLowerCase() === targetLower ? replacement : t))),
        );
      };

      state.videos = state.videos.map((v) => ({
        ...v,
        videoAnalysis: v.videoAnalysis
          ? { ...v.videoAnalysis, tags: updateTagList(v.videoAnalysis.tags) }
          : null,
        segments: v.segments.map((s) => ({ ...s, tags: updateTagList(s.tags) })),
      }));

      await storageAdapter.writeState(state, wsId);
      return res.json({ videos: state.videos });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update tags.',
      });
    }
  });

  app.post('/api/suggestions/discover', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      const discovered = await discoverCategoriesWithAI({
        videos: state.videos,
        existingCategories: state.categories,
      });

      const existingSuggestionNames = new Set(
        state.suggestions.map((s) => s.name.trim().toLowerCase()),
      );
      const uniqueNew = discovered.filter(
        (d) => !existingSuggestionNames.has(d.name.toLowerCase()),
      );

      state.suggestions = [...uniqueNew, ...state.suggestions];
      await storageAdapter.writeState(state, wsId);

      await storageAdapter.appendActivity(
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'AI Category Discovery',
          targetTitle: `${uniqueNew.length} new suggestion(s)`,
          targetId: 'taxonomy',
          origin: 'sample',
          details: 'Generated taxonomy recommendations in review queue without altering active categories.',
        },
        wsId,
      );

      return res.json({ suggestions: state.suggestions, addedCount: uniqueNew.length });
    } catch (error) {
      return res.status(httpStatusForError(error)).json({
        error:
          error instanceof Error ? error.message : 'Failed to discover categories with Gemini.',
      });
    }
  });

  app.patch('/api/suggestions/:id', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { status } = req.body as { status: 'accepted' | 'dismissed' };
      const state = await storageAdapter.readState(wsId);
      const sug = state.suggestions.find((s) => s.id === req.params.id);
      if (!sug) {
        return res.status(404).json({ error: 'Suggestion not found.' });
      }

      sug.status = status;

      if (status === 'accepted') {
        const exists = state.categories.some(
          (c) => c.name.trim().toLowerCase() === sug.name.trim().toLowerCase(),
        );
        if (!exists) {
          const parent = sug.parentCategoryName
            ? state.categories.find(
                (c) =>
                  !c.parentId &&
                  c.name.trim().toLowerCase() === sug.parentCategoryName!.trim().toLowerCase(),
              )
            : undefined;
          state.categories.push({
            id: `cat_${Date.now()}`,
            name: sug.name,
            description: sug.description,
            parentId: parent ? parent.id : null,
            createdAt: new Date().toISOString(),
          });
        }
      }

      await storageAdapter.writeState(state, wsId);
      return res.json({ suggestions: state.suggestions, categories: state.categories });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update suggestion.',
      });
    }
  });

  app.put('/api/settings', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      const incoming = (req.body ?? {}) as Partial<EngineSettings>;
      const rawThreshold =
        incoming.dialogueMatchThreshold ?? state.settings.dialogueMatchThreshold ?? 0.7;
      const clampedThreshold = Math.min(
        0.95,
        Math.max(0.4, Number.isFinite(Number(rawThreshold)) ? Number(rawThreshold) : 0.7),
      );
      const nextSettings: EngineSettings = {
        ...state.settings,
        ...incoming,
        matchingMode:
          incoming.matchingMode === 'visual_only' || incoming.matchingMode === 'dialogue_flexible'
            ? incoming.matchingMode
            : (state.settings.matchingMode ?? 'dialogue_flexible'),
        dialogueMatchThreshold: Number(clampedThreshold.toFixed(2)),
      };
      const saved = await storageAdapter.saveSettings(nextSettings, wsId);
      return res.json({ settings: saved });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update settings.',
      });
    }
  });

  app.post('/api/demo/reset', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.resetSampleCatalog(wsId);
      return res.json(state);
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể làm mới kho dữ liệu.',
      });
    }
  });

  app.post('/api/scripts/inspect-sheet-tabs', async (req, res) => {
    try {
      const rawUrl = String((req.body as { url?: string } | undefined)?.url ?? '').trim();
      if (!rawUrl) {
        return res.status(400).json({ error: 'Chưa có đường link Google Sheets.' });
      }
      const inspection = await listGoogleSheetTabsFromUrl(rawUrl);
      return res.json(inspection);
    } catch (error) {
      return res.status(400).json({
        error:
          error instanceof Error
            ? error.message
            : 'Không thể đọc danh sách tab từ link Google Sheets.',
      });
    }
  });

  app.post('/api/scripts/import-link', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { url: rawUrl, selectedGids } = req.body as {
        url?: string;
        includeScale?: boolean;
        selectedGids?: string[];
      };
      const url = String(rawUrl ?? '').trim();
      if (!url) {
        return res.status(400).json({ error: 'Vui lòng dán link Google Sheets hoặc Google Drive.' });
      }
      const safeSelectedGids = (Array.isArray(selectedGids) ? selectedGids : [])
        .map((g) => String(g ?? '').trim())
        .filter((g) => /^\d{1,20}$/.test(g));

      const parsedProjects = await fetchAndParseGoogleSheetUrl({
        rawUrl: url,
        selectedGids: safeSelectedGids,
      });

      const state = await storageAdapter.readState(wsId);
      const effectiveVideos = state.videos;
      const usedVideoIds = new Set<string>();
      const matchedProjects: VideoScriptProject[] = [];
      for (const proj of parsedProjects) {
        const matched = await matchScriptScenesToSources({
          script: proj,
          videos: effectiveVideos,
          includeScaleArchive: false,
          usedVideoIds,
          matchingMode: state.settings.matchingMode ?? 'dialogue_flexible',
          dialogueMatchThreshold: state.settings.dialogueMatchThreshold ?? 0.7,
        });
        matchedProjects.push(matched);
      }

      const incomingUrls = new Set(
        matchedProjects.map((p) => (p.sourceUrl ?? '').trim()).filter(Boolean),
      );
      const keptScripts = state.scripts.filter(
        (s) => !incomingUrls.has((s.sourceUrl ?? '').trim()),
      );
      state.scripts = [...matchedProjects, ...keptScripts];
      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Nhập Kịch bản từ Link Drive/Sheets',
          targetTitle: matchedProjects.map((p) => p.title).join(', '),
          targetId: matchedProjects[0]?.id ?? 'script',
          origin: 'uploaded' as const,
          details: `Đã tách ${matchedProjects.length} kịch bản và tự động ghép source cho ${matchedProjects.reduce((s, p) => s + p.scenes.length, 0)} phân cảnh (trên kho ${effectiveVideos.length} source).`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.status(201).json({
        scripts: state.scripts,
        importedIds: matchedProjects.map((p) => p.id),
        importedCount: matchedProjects.length,
      });
    } catch (error) {
      if (error instanceof SheetTabSelectionRequiredError) {
        return res.status(400).json({
          error: error.message,
          needsTabSelection: true,
          inspection: error.inspection,
        });
      }
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Không thể đọc kịch bản từ link đã nhập.',
      });
    }
  });

  app.post('/api/scripts/import-links', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { urls: rawUrls, tabSelections } = req.body as {
        urls?: string[];
        includeScale?: boolean;
        tabSelections?: Record<string, string[]>;
      };
      const urls = Array.from(
        new Set(
          (Array.isArray(rawUrls) ? rawUrls : [])
            .map((u) => String(u ?? '').trim())
            .filter(Boolean),
        ),
      );
      if (urls.length === 0) {
        return res.status(400).json({ error: 'Vui lòng nhập ít nhất 1 link Google Sheets hoặc Google Drive.' });
      }

      const state = await storageAdapter.readState(wsId);
      const effectiveVideos = state.videos;
      const usedVideoIds = new Set<string>();
      const results: BatchLinkImportItemResult[] = new Array(urls.length);
      const parsedPerUrl: VideoScriptProject[][] = new Array(urls.length);

      let cursor = 0;
      const worker = async () => {
        while (true) {
          const idx = cursor;
          cursor += 1;
          if (idx >= urls.length) break;
          const url = urls[idx];
          try {
            const rawSel =
              tabSelections && typeof tabSelections === 'object' ? tabSelections[url] : undefined;
            const safeSelectedGids = (Array.isArray(rawSel) ? rawSel : [])
              .map((g) => String(g ?? '').trim())
              .filter((g) => /^\d{1,20}$/.test(g));

            const parsedProjects = await fetchAndParseGoogleSheetUrl({
              rawUrl: url,
              selectedGids: safeSelectedGids,
            });
            const matchedProjects: VideoScriptProject[] = [];
            for (const proj of parsedProjects) {
              const matched = await matchScriptScenesToSources({
                script: proj,
                videos: effectiveVideos,
                includeScaleArchive: false,
                usedVideoIds,
                matchingMode: state.settings.matchingMode ?? 'dialogue_flexible',
                dialogueMatchThreshold: state.settings.dialogueMatchThreshold ?? 0.7,
              });
              matchedProjects.push(matched);
            }
            parsedPerUrl[idx] = matchedProjects;
            results[idx] = {
              url,
              ok: true,
              importedCount: matchedProjects.length,
              titles: matchedProjects.map((p) => p.title),
            };
          } catch (err) {
            parsedPerUrl[idx] = [];
            if (err instanceof SheetTabSelectionRequiredError) {
              results[idx] = {
                url,
                ok: false,
                importedCount: 0,
                titles: [],
                error: err.message,
                needsTabSelection: true,
                spreadsheetTitle: err.inspection.spreadsheetTitle,
                tabs: err.inspection.tabs,
                promotionTabs: err.inspection.promotionTabs,
              };
            } else {
              results[idx] = {
                url,
                ok: false,
                importedCount: 0,
                titles: [],
                error: err instanceof Error ? err.message : 'Không thể đọc link này.',
              };
            }
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(4, urls.length) }, () => worker()));

      const allImported = parsedPerUrl.flat();
      if (allImported.length === 0) {
        return res.status(400).json({
          error: results[0]?.error || 'Không đọc được kịch bản nào từ danh sách link đã nhập.',
          results,
        });
      }

      const incomingUrls = new Set(
        allImported.map((p) => (p.sourceUrl ?? '').trim()).filter(Boolean),
      );
      const keptScripts = state.scripts.filter(
        (s) => !incomingUrls.has((s.sourceUrl ?? '').trim()),
      );
      state.scripts = [...allImported, ...keptScripts];
      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: `Nhập hàng loạt ${urls.length} Link Kịch bản`,
          targetTitle: `${allImported.length} kịch bản từ ${results.filter((r) => r.ok).length}/${urls.length} link`,
          targetId: allImported[0]?.id ?? 'script',
          origin: 'uploaded' as const,
          details: `Đã phân tích ${allImported.reduce((s, p) => s + p.scenes.length, 0)} phân cảnh và tự động ghép trên kho ${effectiveVideos.length} source.`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.status(201).json({
        scripts: state.scripts,
        importedIds: allImported.map((p) => p.id),
        importedCount: allImported.length,
        results,
      });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Không thể nhập hàng loạt link kịch bản.',
      });
    }
  });

  app.post('/api/scripts/import-text', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { rawText, title, sourceType, includeScale } = req.body as {
        rawText?: string;
        title?: string;
        sourceType?: 'pasted-table' | 'csv-upload';
        includeScale?: boolean;
      };
      if (!rawText || !rawText.trim()) {
        return res.status(400).json({ error: 'Nội dung bảng kịch bản đang trống.' });
      }

      const grid = parseDelimitedGrid(rawText);
      const parsedProjects = parseScriptBlocksFromGrid({
        grid,
        sourceType: sourceType ?? 'pasted-table',
        fallbackTitle: title?.trim() || undefined,
      });

      const state = await storageAdapter.readState(wsId);
      const effectiveVideos = state.videos;
      const usedVideoIds = new Set<string>();
      const matchedProjects: VideoScriptProject[] = [];
      for (const proj of parsedProjects) {
        const matched = await matchScriptScenesToSources({
          script: proj,
          videos: effectiveVideos,
          includeScaleArchive: false,
          usedVideoIds,
          matchingMode: state.settings.matchingMode ?? 'dialogue_flexible',
          dialogueMatchThreshold: state.settings.dialogueMatchThreshold ?? 0.7,
        });
        matchedProjects.push(matched);
      }

      state.scripts = [...matchedProjects, ...state.scripts];
      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Nhập Bảng Kịch bản',
          targetTitle: matchedProjects[0]?.title ?? 'Kịch bản mới',
          targetId: matchedProjects[0]?.id ?? 'script',
          origin: 'uploaded' as const,
          details: `Đã phân tích ${matchedProjects.reduce((s, p) => s + p.scenes.length, 0)} cảnh quay và tự động xếp source.`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.status(201).json({
        scripts: state.scripts,
        importedIds: matchedProjects.map((p) => p.id),
        importedCount: matchedProjects.length,
      });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Không thể phân tích bảng kịch bản.',
      });
    }
  });

  app.post('/api/scripts/:id/auto-match', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { matchingMode, dialogueMatchThreshold } = (req.body ?? {}) as {
        includeScale?: boolean;
        matchingMode?: 'dialogue_flexible' | 'visual_only';
        dialogueMatchThreshold?: number;
      };
      const state = await storageAdapter.readState(wsId);
      const idx = state.scripts.findIndex((s) => s.id === req.params.id);
      if (idx < 0) {
        return res.status(404).json({ error: 'Không tìm thấy kịch bản.' });
      }
      const effectiveVideos = state.videos;
      const matched = await matchScriptScenesToSources({
        script: state.scripts[idx],
        videos: effectiveVideos,
        includeScaleArchive: false,
        matchingMode: matchingMode ?? state.settings.matchingMode ?? 'dialogue_flexible',
        dialogueMatchThreshold:
          dialogueMatchThreshold ?? state.settings.dialogueMatchThreshold ?? 0.7,
      });
      state.scripts[idx] = matched;
      await storageAdapter.writeState(state, wsId);
      return res.json({ script: matched });
    } catch (error) {
      return res.status(502).json({
        error: error instanceof Error ? error.message : 'Tự động xếp source thất bại.',
      });
    }
  });

  app.post('/api/scripts/auto-match-all', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { scriptIds, matchingMode, dialogueMatchThreshold } = (req.body ?? {}) as {
        scriptIds?: string[];
        includeScale?: boolean;
        matchingMode?: 'dialogue_flexible' | 'visual_only';
        dialogueMatchThreshold?: number;
      };
      const state = await storageAdapter.readState(wsId);
      const effectiveVideos = state.videos;
      const usedVideoIds = new Set<string>();
      const targetSet =
        Array.isArray(scriptIds) && scriptIds.length > 0 ? new Set(scriptIds) : null;

      const resolvedMode = matchingMode ?? state.settings.matchingMode ?? 'dialogue_flexible';
      const resolvedThreshold =
        dialogueMatchThreshold ?? state.settings.dialogueMatchThreshold ?? 0.7;

      let matchedScriptCount = 0;
      const nextScripts: VideoScriptProject[] = [];
      for (const sc of state.scripts) {
        if (targetSet && !targetSet.has(sc.id)) {
          nextScripts.push(sc);
          continue;
        }
        const matched = await matchScriptScenesToSources({
          script: sc,
          videos: effectiveVideos,
          includeScaleArchive: false,
          usedVideoIds,
          matchingMode: resolvedMode,
          dialogueMatchThreshold: resolvedThreshold,
        });
        nextScripts.push(matched);
        matchedScriptCount += 1;
      }

      state.scripts = nextScripts;
      await storageAdapter.writeState(state, wsId);
      return res.json({ scripts: state.scripts, matchedScriptCount });
    } catch (error) {
      return res.status(502).json({
        error: error instanceof Error ? error.message : 'Tự động xếp source hàng loạt thất bại.',
      });
    }
  });

  app.patch('/api/scripts/:id', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      const idx = state.scripts.findIndex((s) => s.id === req.params.id);
      if (idx < 0) {
        return res.status(404).json({ error: 'Không tìm thấy kịch bản.' });
      }
      const patch = req.body as Partial<VideoScriptProject>;
      const updated: VideoScriptProject = {
        ...state.scripts[idx],
        title: patch.title ?? state.scripts[idx].title,
        approvalStatus: patch.approvalStatus ?? state.scripts[idx].approvalStatus,
        scenes: patch.scenes ?? state.scripts[idx].scenes,
        updatedAt: new Date().toISOString(),
      };
      state.scripts[idx] = updated;
      await storageAdapter.writeState(state, wsId);
      return res.json({ script: updated });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể lưu thay đổi kịch bản.',
      });
    }
  });

  app.delete('/api/scripts/:id', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      state.scripts = state.scripts.filter((s) => s.id !== req.params.id);
      await storageAdapter.writeState(state, wsId);
      return res.json({ scripts: state.scripts });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể xóa kịch bản.',
      });
    }
  });

  app.delete('/api/scripts', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const state = await storageAdapter.readState(wsId);
      state.scripts = [];
      await storageAdapter.writeState(state, wsId);
      return res.json({ scripts: state.scripts });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể dọn danh sách kịch bản.',
      });
    }
  });

  app.post('/api/scripts/:id/organize-unused', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { includeScale } = (req.body ?? {}) as { includeScale?: boolean };
      const state = await storageAdapter.readState(wsId);
      const script = state.scripts.find((s) => s.id === req.params.id);
      if (!script) {
        return res.status(404).json({ error: 'Không tìm thấy kịch bản.' });
      }
      const plan = await organizeUnusedSourcesWithAI({
        scripts: [script],
        videos: state.videos,
        categories: state.categories,
        includeScaleArchive: false,
      });
      return res.json({ plan });
    } catch (error) {
      return res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : 'Không thể tạo gợi ý chia thư mục cho source dư.',
      });
    }
  });

  app.post('/api/scripts/organize-folders', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { scriptIds, includeMatchedScripts, includeScale } = (req.body ?? {}) as {
        scriptIds?: string[];
        includeMatchedScripts?: boolean;
        includeScale?: boolean;
      };
      const state = await storageAdapter.readState(wsId);
      const targetScripts =
        Array.isArray(scriptIds) && scriptIds.length > 0
          ? state.scripts.filter((s) => scriptIds.includes(s.id))
          : state.scripts;

      if (targetScripts.length === 0) {
        return res.status(400).json({ error: 'Chưa có kịch bản nào để chia thư mục.' });
      }

      const plan = await organizeUnusedSourcesWithAI({
        scripts: targetScripts,
        videos: state.videos,
        categories: state.categories,
        includeMatchedScripts: Boolean(includeMatchedScripts),
        includeScaleArchive: false,
      });
      return res.json({ plan });
    } catch (error) {
      return res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : 'Không thể tạo sơ đồ chia thư mục cho các kịch bản.',
      });
    }
  });

  app.post('/api/videos/apply-folder-plan', async (req, res) => {
    try {
      const wsId = extractWorkspaceId(req);
      const { buckets, includeScale } = req.body as {
        buckets?: UnusedFolderBucket[];
        includeScale?: boolean;
      };
      if (!Array.isArray(buckets) || buckets.length === 0) {
        return res.status(400).json({ error: 'Chưa có danh sách thư mục cần áp dụng.' });
      }

      const state = await storageAdapter.readState(wsId);
      const now = new Date().toISOString();

      // Tạo các danh mục cha / con nếu chưa tồn tại trong cây danh mục
      const findCategoryByName = (name: string) =>
        state.categories.find(
          (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase(),
        );

      const videoTargetFolders = new Map<string, string[]>();
      for (const bucket of buckets) {
        const folderName = bucket.folderName.trim();
        if (!folderName) continue;

        let parentCat = bucket.parentGroup.trim()
          ? findCategoryByName(bucket.parentGroup.trim())
          : undefined;
        if (bucket.parentGroup.trim() && !parentCat) {
          parentCat = {
            id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: bucket.parentGroup.trim(),
            description: 'Nhóm thư mục lưu trữ & tái sử dụng theo kịch bản và source dư.',
            parentId: null,
            createdAt: now,
          };
          state.categories.push(parentCat);
        }

        let leafCat = findCategoryByName(folderName);
        if (!leafCat) {
          leafCat = {
            id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: folderName,
            description: `${bucket.reason} (${bucket.reusableFor})`,
            parentId: parentCat ? parentCat.id : null,
            createdAt: now,
          };
          state.categories.push(leafCat);
        }

        for (const vidId of bucket.videoIds) {
          const existingList = videoTargetFolders.get(vidId) ?? [];
          if (!existingList.includes(leafCat.name)) {
            existingList.push(leafCat.name);
            videoTargetFolders.set(vidId, existingList);
          }
        }
      }

      let updatedCount = 0;
      const applyFoldersToVideo = (v: VideoAsset): VideoAsset => {
        const assignedFolders = videoTargetFolders.get(v.id);
        if (!assignedFolders || assignedFolders.length === 0) return v;
        updatedCount += 1;

        const primaryFolder = assignedFolders[0];
        const existingAnalysis = v.videoAnalysis;
        const nextCategories = Array.from(
          new Set([...assignedFolders, ...(existingAnalysis?.categories ?? [])]),
        );

        return {
          ...v,
          videoAnalysis: existingAnalysis
            ? {
                ...existingAnalysis,
                mainCategory: primaryFolder,
                categories: nextCategories,
              }
            : {
                overallDescription: 'Đã phân loại sơ bộ vào thư mục theo kế hoạch chia kho.',
                mainCategory: primaryFolder,
                subcategories: [],
                categories: nextCategories,
                productsAppearing: ['Unknown'],
                peopleAndActivities: 'Chưa quét khung hình AI',
                locationEnvironment: 'Unknown',
                cameraAnglesAndShots: 'Unknown',
                visualStyle: 'Unknown',
                potentialEditingUsage: ['Kho dự phòng ngoài kịch bản'],
                tags: assignedFolders,
                qualityObservations: 'Phân loại theo kế hoạch sắp xếp thư mục.',
                confidenceScore: 0.8,
                analyzedAt: now,
                analysisMethod: 'sample-catalog',
              },
        };
      };

      state.videos = state.videos.map(applyFoldersToVideo);

      state.activity = [
        {
          id: `act_${Date.now()}`,
          timestamp: now,
          action: 'Áp dụng Chia Thư mục',
          targetTitle: `${updatedCount} video · ${buckets.length} thư mục`,
          targetId: 'categories',
          origin: 'uploaded' as const,
          details: `Đã xếp ${updatedCount} video vào ${buckets.length} thư mục lưu trữ khoa học (file gốc giữ nguyên).`,
        },
        ...state.activity,
      ].slice(0, 60);

      await storageAdapter.writeState(state, wsId);
      return res.json({
        categories: state.categories,
        videos: state.videos,
        updatedCount,
      });
    } catch (error) {
      return res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Không thể áp dụng kế hoạch chia thư mục.',
      });
    }
  });

  // Vite dev middleware vs production static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Source Manager server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Smart Source Manager server:', err);
  process.exit(1);
});
