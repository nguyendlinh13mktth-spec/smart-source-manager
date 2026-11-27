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
  xoay: ['turn', 'turning', '360'],
  sao: ['rack', 'hanger', 'treo do'],
  dam: ['dress', 'skirt', 'vay'],
  ao: ['blazer', 'coat', 'blouse', 'jacket', 'shirt', 'trench'],
  vai: ['fabric', 'linen', 'wool', 'textile', 'chat lieu'],
  cua: ['outdoor', 'storefront', 'plaza', 'ngoai troi'],
  phong: ['studio', 'indoor', 'room'],
  do: ['red', 'crimson'],
  kem: ['cream', 'beige', 'ivory'],
  dien: ['phone', 'chat', 'comments', 'screen'],
};

function scoreSegmentFallback(
  scene: ScriptSceneRow,
  videos: VideoAsset[],
): Array<{ videoId: string; segmentId?: string; score: number; reason: string }> {
  const queryNorm = normalizeText(
    `${scene.location} ${scene.visualShot} ${scene.dialogue} ${scene.refCode} ${scene.character}`,
  );
  const tokens = queryNorm.split(' ').filter((t) => t.length >= 2);
  const expandedGroups = tokens.map((t) => [t, ...(SCRIPT_VI_SYNONYMS[t] ?? [])]);

  const candidates: Array<{
    videoId: string;
    segmentId?: string;
    score: number;
    reason: string;
  }> = [];

  for (const vid of videos) {
    if (vid.isScaleArchive) continue;

    if (vid.segments.length === 0) {
      const hay = normalizeText(
        `${vid.filename} ${vid.relativePath ?? ''} ${vid.videoAnalysis?.overallDescription ?? ''} ${
          vid.videoAnalysis?.productsAppearing.join(' ') ?? ''
        } ${vid.videoAnalysis?.tags.join(' ') ?? ''}`,
      );
      let hits = 0;
      const matched: string[] = [];
      for (const group of expandedGroups) {
        if (group.some((term) => hay.includes(term))) {
          hits += 1;
          matched.push(group[0]);
        }
      }
      if (hits > 0) {
        candidates.push({
          videoId: vid.id,
          score: Math.min(0.88, 0.35 + (hits / Math.max(1, expandedGroups.length)) * 0.55),
          reason: `Khớp tên tệp/mô tả (${Array.from(new Set(matched)).slice(0, 4).join(', ')})`,
        });
      }
      continue;
    }

    for (const seg of vid.segments) {
      const hay = normalizeText(
        `${vid.filename} ${vid.relativePath ?? ''} ${seg.title} ${seg.visualDescription} ${
          seg.mainAction
        } ${seg.category} ${seg.subcategory} ${seg.shotType} ${seg.cameraAngle} ${
          seg.productsVisible.join(' ')
        } ${seg.tags.join(' ')} ${vid.videoAnalysis?.locationEnvironment ?? ''}`,
      );
      let hits = 0;
      const matched: string[] = [];
      for (const group of expandedGroups) {
        if (group.some((term) => hay.includes(term))) {
          hits += 1;
          matched.push(group[0]);
        }
      }
      const durationBonus =
        seg.durationSec >= scene.durationTargetSec ? 0.08 : 0;
      if (hits > 0 || vid.segments.length > 0) {
        const rawScore =
          0.25 +
          (hits / Math.max(1, expandedGroups.length)) * 0.65 +
          durationBonus;
        if (hits > 0) {
          candidates.push({
            videoId: vid.id,
            segmentId: seg.id,
            score: Math.min(0.95, Number(rawScore.toFixed(2))),
            reason: `Khớp từ khóa (${Array.from(new Set(matched)).slice(0, 4).join(', ')}) · ${seg.shotType}`,
          });
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 3);
}

export async function matchScriptScenesToSources(params: {
  script: VideoScriptProject;
  videos: VideoAsset[];
}): Promise<VideoScriptProject> {
  const { script, videos } = params;

  // Ưu tiên video đã phân tích hoặc video tải lên thực tế (không quét 1.000 mẫu giả lập trừ khi không có gì khác)
  const pool = videos.filter((v) => !v.isScaleArchive);
  const validVideoMap = new Map(pool.map((v) => [v.id, v]));
  const validSegSet = new Set<string>();
  for (const v of pool) {
    for (const s of v.segments) validSegSet.add(s.id);
  }

  const catalogEntries = pool
    .filter((v) => v.segments.length > 0 || v.videoAnalysis !== null || v.origin === 'uploaded')
    .slice(0, 45)
    .map((v) => ({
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

KHO SOURCE HIỆN CÓ:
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
          const fallbackList = scoreSegmentFallback(scene, pool);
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
    const candidates = scoreSegmentFallback(scene, pool);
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
