import { GoogleGenAI, Type } from '@google/genai';
import type {
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../../src/types/media.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SCRIPT_VI_SYNONYMS: Record<string, string[]> = {
  trung: ['medium', 'mid', 'goc trung'],
  rong: ['wide', 'full', 'toan than'],
  can: ['close', 'macro', 'chi tiet'],
  uom: ['try-on', 'tries', 'thu do', 'fitting'],
  thu: ['try-on', 'tries', 'fitting'],
  xoay: ['turn', 'turning', '360', 'turntable'],
  sao: ['rack', 'hanger', 'treo do'],
  dam: ['dress', 'skirt', 'vay'],
  vay: ['skirt', 'pleated', 'dress'],
  ao: ['blazer', 'coat', 'blouse', 'jacket', 'shirt', 'trench', 'overcoat'],
  khoac: ['coat', 'trench', 'blazer', 'overcoat'],
  vai: ['fabric', 'linen', 'wool', 'textile', 'twill', 'weave'],
  da: ['leather', 'wool', 'overcoat'],
  len: ['wool', 'twill', 'overcoat'],
  chi: ['stitching', 'seam', 'seams'],
  duong: ['stitching', 'seam', 'seams'],
  may: ['stitching', 'seam', 'seams'],
  giay: ['sneaker', 'sneakers', 'footwear'],
  sneaker: ['sneakers', 'footwear', 'leather'],
  de: ['footwear', 'sneaker', 'turntable'],
  cua: ['outdoor', 'storefront', 'plaza', 'ngoai troi'],
  ngoai: ['outdoor', 'lookbook', 'plaza', 'steps'],
  bac: ['steps', 'architectural', 'outdoor'],
  thang: ['steps', 'architectural', 'outdoor'],
  pho: ['outdoor', 'lookbook', 'campaign'],
  phong: ['studio', 'indoor', 'room'],
  do: ['red', 'crimson', 'outfit'],
  kem: ['cream', 'beige', 'ivory'],
  dien: ['phone', 'chat', 'comments', 'screen'],
  binh: ['comment', 'chat', 'livestream'],
  luan: ['comment', 'chat', 'livestream'],
  live: ['livestream', 'presenter'],
  livestream: ['livestream', 'presenter', 'session'],
  mc: ['presenter', 'livestream'],
  mau: ['model', 'try-on', 'silhouette'],
  toan: ['full-body', 'wide', 'establishing'],
  than: ['full-body', 'silhouette'],
  ban: ['turntable', 'tabletop', 'pedestal'],
  phu: ['accessories', 'footwear', 'sneaker'],
  kien: ['accessories', 'footwear', 'sneaker'],
};

interface IndexedPoolEntry {
  video: VideoAsset;
  videoHay: string;
  segments: Array<{
    segmentId: string;
    shotType: string;
    durationSec: number;
    hay: string;
  }>;
}

function buildPoolIndex(pool: VideoAsset[]): IndexedPoolEntry[] {
  return pool.map((vid) => ({
    video: vid,
    videoHay: normalizeText(
      `${vid.filename} ${vid.relativePath ?? ''} ${vid.videoAnalysis?.overallDescription ?? ''} ${
        vid.videoAnalysis?.mainCategory ?? ''
      } ${vid.videoAnalysis?.productsAppearing.join(' ') ?? ''} ${
        vid.videoAnalysis?.tags.join(' ') ?? ''
      } ${vid.videoAnalysis?.locationEnvironment ?? ''}`,
    ),
    segments: vid.segments.map((seg) => ({
      segmentId: seg.id,
      shotType: seg.shotType,
      durationSec: seg.durationSec,
      hay: normalizeText(
        `${vid.filename} ${vid.relativePath ?? ''} ${seg.title} ${seg.visualDescription} ${
          seg.mainAction
        } ${seg.category} ${seg.subcategory} ${seg.shotType} ${seg.cameraAngle} ${
          seg.productsVisible.join(' ')
        } ${seg.tags.join(' ')} ${vid.videoAnalysis?.locationEnvironment ?? ''}`,
      ),
    })),
  }));
}

function scoreSegmentFallbackIndexed(
  scene: ScriptSceneRow,
  index: IndexedPoolEntry[],
  usedVideoIds?: Set<string>,
): Array<{ videoId: string; segmentId?: string; score: number; reason: string }> {
  const queryNorm = normalizeText(
    `${scene.location} ${scene.visualShot} ${scene.dialogue} ${scene.refCode} ${scene.character}`,
  );
  const tokens = Array.from(new Set(queryNorm.split(' ').filter((t) => t.length >= 2)));
  const expandedGroups = tokens.map((t) => [t, ...(SCRIPT_VI_SYNONYMS[t] ?? [])]);

  const candidates: Array<{
    videoId: string;
    segmentId?: string;
    score: number;
    reason: string;
  }> = [];

  for (const entry of index) {
    const vid = entry.video;
    if (vid.reviewStatus === 'rejected') continue;

    const freshnessBonus = usedVideoIds && !usedVideoIds.has(vid.id) ? 0.03 : 0;
    const statusBonus =
      vid.reviewStatus === 'approved' ? 0.02 : vid.reviewStatus === 'pending_analysis' ? -0.08 : 0;

    if (entry.segments.length === 0) {
      let hits = 0;
      const matched: string[] = [];
      for (const group of expandedGroups) {
        if (group.some((term) => entry.videoHay.includes(term))) {
          hits += 1;
          matched.push(group[0]);
        }
      }
      if (hits > 0) {
        const score = Math.min(
          0.9,
          Math.max(0.25, 0.35 + (hits / Math.max(1, expandedGroups.length)) * 0.55 + freshnessBonus + statusBonus),
        );
        candidates.push({
          videoId: vid.id,
          score: Number(score.toFixed(2)),
          reason: `Khớp tên tệp/mô tả (${Array.from(new Set(matched)).slice(0, 4).join(', ')})`,
        });
      }
      continue;
    }

    let bestForVideo: {
      videoId: string;
      segmentId: string;
      score: number;
      reason: string;
    } | null = null;

    for (const seg of entry.segments) {
      let hits = 0;
      const matched: string[] = [];
      for (const group of expandedGroups) {
        if (group.some((term) => seg.hay.includes(term))) {
          hits += 1;
          matched.push(group[0]);
        }
      }
      if (hits === 0) continue;

      const durationBonus = seg.durationSec >= scene.durationTargetSec ? 0.08 : 0;
      const rawScore = Math.min(
        0.97,
        0.25 +
          (hits / Math.max(1, expandedGroups.length)) * 0.65 +
          durationBonus +
          freshnessBonus +
          statusBonus,
      );
      const rounded = Number(rawScore.toFixed(2));
      if (!bestForVideo || rounded > bestForVideo.score) {
        bestForVideo = {
          videoId: vid.id,
          segmentId: seg.segmentId,
          score: rounded,
          reason: `Khớp từ khóa (${Array.from(new Set(matched)).slice(0, 4).join(', ')}) · ${seg.shotType}`,
        };
      }
    }

    if (bestForVideo) {
      candidates.push(bestForVideo);
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 3);
}

export async function matchScriptScenesToSources(params: {
  script: VideoScriptProject;
  videos: VideoAsset[];
  includeScaleArchive?: boolean;
  usedVideoIds?: Set<string>;
}): Promise<VideoScriptProject> {
  const { script, videos, includeScaleArchive = false, usedVideoIds } = params;

  const pool = includeScaleArchive ? videos : videos.filter((v) => !v.isScaleArchive);
  const validVideoMap = new Map(pool.map((v) => [v.id, v]));
  const validSegSet = new Set<string>();
  for (const v of pool) {
    for (const s of v.segments) validSegSet.add(s.id);
  }

  const poolIndex = buildPoolIndex(pool);

  // Pre-compute top ranked candidates for every scene across the full pool (scales to 1,000+ videos cleanly)
  const fallbackByScene = new Map<
    string,
    Array<{ videoId: string; segmentId?: string; score: number; reason: string }>
  >();
  const topCandidateIds = new Set<string>();

  for (const scene of script.scenes) {
    const ranked = scoreSegmentFallbackIndexed(scene, poolIndex, usedVideoIds);
    fallbackByScene.set(scene.id, ranked);
    if (ranked[0] && usedVideoIds) {
      usedVideoIds.add(ranked[0].videoId);
    }
    for (const hit of ranked) {
      topCandidateIds.add(hit.videoId);
    }
  }

  // Build concise Gemini catalog from top pre-ranked candidates + core non-scale videos (capped at 45)
  const candidateVideos: VideoAsset[] = [];
  const addedToCatalog = new Set<string>();
  for (const id of topCandidateIds) {
    const v = validVideoMap.get(id);
    if (v && !addedToCatalog.has(v.id)) {
      addedToCatalog.add(v.id);
      candidateVideos.push(v);
    }
  }
  for (const v of pool) {
    if (candidateVideos.length >= 45) break;
    if (
      !addedToCatalog.has(v.id) &&
      !v.isScaleArchive &&
      (v.segments.length > 0 || v.videoAnalysis !== null || v.origin === 'uploaded')
    ) {
      addedToCatalog.add(v.id);
      candidateVideos.push(v);
    }
  }

  const catalogEntries = candidateVideos.slice(0, 45).map((v) => ({
    videoId: v.id,
    filename: v.filename,
    folderPath: v.relativePath ?? '',
    summary: v.videoAnalysis?.overallDescription ?? 'Chưa phân tích AI',
    location: v.videoAnalysis?.locationEnvironment ?? 'Unknown',
    products: v.videoAnalysis?.productsAppearing ?? [],
    segments: v.segments.map((s) => ({
      segmentId: s.id,
      timecode: `${s.startTimecode}-${s.endTimecode}`,
      durationSec: s.durationSec,
      title: s.title,
      visual: s.visualDescription,
      action: s.mainAction,
      shotType: s.shotType,
      category: `${s.category}/${s.subcategory}`,
      products: s.productsVisible,
    })),
  }));

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey.trim() !== '' && apiKey !== 'MY_GEMINI_API_KEY' && catalogEntries.length > 0) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const prompt = `Bạn là trợ lý dựng phim (Video Editor Assistant). Hãy ghép từng cảnh trong KỊCH BẢN dưới đây với đúng source video & phân cảnh (segmentId) phù hợp nhất từ KHO SOURCE HIỆN CÓ.

KỊCH BẢN: "${script.title}"
${JSON.stringify(
  script.scenes.map((s) => ({
    sceneId: s.id,
    sceneNumber: s.sceneNumber,
    location: s.location,
    character: s.character,
    visualShot: s.visualShot,
    dialogue: s.dialogue,
    timeRange: s.timeRange,
    durationTargetSec: s.durationTargetSec,
    refCode: s.refCode,
  })),
)}

KHO SOURCE HIỆN CÓ (${pool.length} video tổng, đang hiển thị ${catalogEntries.length} ứng viên tiêu biểu):
${JSON.stringify(catalogEntries)}

QUY TẮC BẮT BUỘC:
1. Chỉ được trả về videoId và segmentId CÓ THẬT trong danh sách KHO SOURCE HIỆN CÓ. Không được tự bịa ID.
2. Nếu video chưa có segments nhưng hợp nội dung, có thể trả về videoId và để segmentId rỗng "".
3. Nếu không có source nào trong kho phù hợp hợp lý với cảnh đó (ví dụ bối cảnh/sản phẩm hoàn toàn khác), trả về videoId rỗng "" và giải thích ngắn gọn lý do chưa có source phù hợp trong trường reason.
4. Giải thích reason bằng tiếng Việt ngắn gọn, tập trung vào bối cảnh, hành động, cỡ cảnh hoặc sản phẩm khớp với kịch bản.`;

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'Match video script scenes strictly to existing catalog videoId and segmentId values. Never fabricate IDs. Output valid JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneId: { type: Type.STRING },
                    videoId: { type: Type.STRING },
                    segmentId: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    reason: { type: Type.STRING },
                  },
                  required: ['sceneId', 'videoId', 'segmentId', 'confidence', 'reason'],
                },
              },
            },
            required: ['matches'],
          },
        },
      });

      const raw = (response.text ?? '').trim();
      if (raw) {
        const parsed = JSON.parse(raw) as {
          matches: Array<{
            sceneId: string;
            videoId: string;
            segmentId: string;
            confidence: number;
            reason: string;
          }>;
        };

        const aiMap = new Map(parsed.matches.map((m) => [m.sceneId, m]));
        const nextScenes: ScriptSceneRow[] = script.scenes.map((scene) => {
          const fallbackList = fallbackByScene.get(scene.id) ?? [];
          const aiHit = aiMap.get(scene.id);
          const validVid = aiHit?.videoId && validVideoMap.has(aiHit.videoId);
          const validSeg =
            aiHit?.segmentId && validSegSet.has(aiHit.segmentId) ? aiHit.segmentId : undefined;

          if (validVid && aiHit) {
            return {
              ...scene,
              matchedVideoId: aiHit.videoId,
              matchedSegmentId: validSeg,
              matchConfidence: Math.min(1, Math.max(0.2, Number(aiHit.confidence) || 0.78)),
              matchReason: aiHit.reason,
              alternativeMatches: fallbackList,
            };
          }

          if (fallbackList[0]) {
            return {
              ...scene,
              matchedVideoId: fallbackList[0].videoId,
              matchedSegmentId: fallbackList[0].segmentId,
              matchConfidence: fallbackList[0].score,
              matchReason: fallbackList[0].reason,
              alternativeMatches: fallbackList.slice(1),
            };
          }

          return {
            ...scene,
            matchedVideoId: undefined,
            matchedSegmentId: undefined,
            matchConfidence: 0,
            matchReason:
              aiHit?.reason || 'Chưa có source phù hợp trong kho — hãy tải thêm footage hoặc chọn tay.',
            alternativeMatches: [],
          };
        });

        return {
          ...script,
          updatedAt: new Date().toISOString(),
          scenes: nextScenes,
        };
      }
    } catch {
      // Fallback sang thuật toán so khớp từ khóa cục bộ bên dưới
    }
  }

  // Deterministic keyword/duration fallback
  const nextScenes = script.scenes.map((scene) => {
    const candidates = fallbackByScene.get(scene.id) ?? [];
    if (candidates[0]) {
      return {
        ...scene,
        matchedVideoId: candidates[0].videoId,
        matchedSegmentId: candidates[0].segmentId,
        matchConfidence: candidates[0].score,
        matchReason: candidates[0].reason,
        alternativeMatches: candidates.slice(1),
      };
    }
    return {
      ...scene,
      matchedVideoId: undefined,
      matchedSegmentId: undefined,
      matchConfidence: 0,
      matchReason: 'Chưa có phân cảnh khớp từ khóa trong kho — bạn có thể chọn source thủ công.',
      alternativeMatches: [],
    };
  });

  return {
    ...script,
    updatedAt: new Date().toISOString(),
    scenes: nextScenes,
  };
}
