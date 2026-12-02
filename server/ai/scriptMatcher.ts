import { Type } from '@google/genai';
import { getGeminiClient, isGeminiConfigured, withGeminiRetry } from './geminiClient.ts';
import type {
  ScriptSceneRow,
  VideoAsset,
  VideoScriptProject,
} from '../../src/types/media.ts';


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

const VI_STOP_WORDS = new Set([
  'thi',
  'la',
  'ma',
  'nha',
  'nhe',
  'oi',
  'a',
  'cua',
  'cho',
  'voi',
  'nay',
  'kia',
  'do',
  'day',
  'duoc',
  'khong',
  'roi',
  'luon',
  'nua',
  'minh',
  'ban',
  'cac',
  'em',
  'chi',
  'anh',
  'oi',
  'nhung',
  'nhieu',
  'rat',
  'qua',
  'dang',
  'se',
  'da',
  'co',
  'va',
  'hay',
  'hoac',
  'de',
  'den',
  'tu',
  'tai',
  'o',
  'trong',
  'ngoai',
]);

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
  sale: ['promotion', 'uu dai', 'khuyen mai', 'giam gia', 'deal'],
  deal: ['promotion', 'san deal', 'uu dai', 'voucher'],
  voucher: ['promotion', 'ma giam gia', 'uu dai'],
};

interface IndexedPoolEntry {
  video: VideoAsset;
  videoHay: string;
  videoDialogueTokens: string[];
  segments: Array<{
    segmentId: string;
    shotType: string;
    durationSec: number;
    hay: string;
    dialogueTokens: string[];
  }>;
}

function extractDialogueTokens(rawText: string | undefined): string[] {
  if (!rawText) return [];
  const norm = normalizeText(rawText);
  if (!norm || norm === 'khong co thoai' || norm === 'unknown') return [];
  return Array.from(
    new Set(
      norm
        .split(' ')
        .filter((t) => t.length >= 2 && !VI_STOP_WORDS.has(t)),
    ),
  );
}

function computeFlexibleDialogueScore(
  scriptDialogueTokens: string[],
  clipDialogueTokens: string[],
): number {
  if (scriptDialogueTokens.length === 0 || clipDialogueTokens.length === 0) return 0;
  const clipSet = new Set(clipDialogueTokens);
  let hits = 0;
  for (const tok of scriptDialogueTokens) {
    if (clipSet.has(tok)) {
      hits += 1;
      continue;
    }
    const synonyms = SCRIPT_VI_SYNONYMS[tok];
    if (synonyms && synonyms.some((syn) => clipSet.has(normalizeText(syn)))) {
      hits += 0.85;
    }
  }
  const recall = hits / scriptDialogueTokens.length;
  const precision = hits / Math.max(1, clipDialogueTokens.length);
  return Math.min(1, recall * 0.72 + precision * 0.28);
}

function buildPoolIndex(pool: VideoAsset[]): IndexedPoolEntry[] {
  return pool.map((vid) => {
    const vidDialogue = vid.videoAnalysis?.spokenDialogue ?? '';
    return {
      video: vid,
      videoHay: normalizeText(
        `${vid.filename} ${vid.relativePath ?? ''} ${vid.videoAnalysis?.overallDescription ?? ''} ${
          vid.videoAnalysis?.mainCategory ?? ''
        } ${vid.videoAnalysis?.productsAppearing.join(' ') ?? ''} ${
          vid.videoAnalysis?.tags.join(' ') ?? ''
        } ${vid.videoAnalysis?.locationEnvironment ?? ''} ${vidDialogue}`,
      ),
      videoDialogueTokens: extractDialogueTokens(vidDialogue),
      segments: vid.segments.map((seg) => {
        const segDialogue = seg.spokenDialogue || vidDialogue;
        return {
          segmentId: seg.id,
          shotType: seg.shotType,
          durationSec: seg.durationSec,
          hay: normalizeText(
            `${vid.filename} ${vid.relativePath ?? ''} ${seg.title} ${seg.visualDescription} ${
              seg.mainAction
            } ${seg.category} ${seg.subcategory} ${seg.shotType} ${seg.cameraAngle} ${
              seg.productsVisible.join(' ')
            } ${seg.tags.join(' ')} ${vid.videoAnalysis?.locationEnvironment ?? ''} ${segDialogue}`,
          ),
          dialogueTokens: extractDialogueTokens(segDialogue),
        };
      }),
    };
  });
}

function scoreSegmentFallbackIndexed(
  scene: ScriptSceneRow,
  index: IndexedPoolEntry[],
  matchingMode: 'dialogue_flexible' | 'visual_only',
  usedVideoIds?: Set<string>,
): Array<{ videoId: string; segmentId?: string; score: number; reason: string }> {
  const queryNorm = normalizeText(
    `${scene.location} ${scene.visualShot} ${scene.dialogue} ${scene.hookText} ${scene.refCode} ${scene.character}`,
  );
  const tokens = Array.from(new Set(queryNorm.split(' ').filter((t) => t.length >= 2)));
  const expandedGroups = tokens.map((t) => [t, ...(SCRIPT_VI_SYNONYMS[t] ?? [])]);
  const scriptDialogueTokens = extractDialogueTokens(`${scene.dialogue} ${scene.hookText}`);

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
      const visualScore =
        hits > 0 ? 0.3 + (hits / Math.max(1, expandedGroups.length)) * 0.58 : 0;
      const dialogueScore =
        matchingMode === 'dialogue_flexible'
          ? computeFlexibleDialogueScore(scriptDialogueTokens, entry.videoDialogueTokens)
          : 0;

      const combinedRaw =
        matchingMode === 'dialogue_flexible' && scriptDialogueTokens.length > 0 && entry.videoDialogueTokens.length > 0
          ? dialogueScore * 0.62 + visualScore * 0.38
          : visualScore;

      if (combinedRaw > 0.2) {
        const score = Math.min(0.95, Math.max(0.2, combinedRaw + freshnessBonus + statusBonus));
        const reasonPrefix =
          matchingMode === 'dialogue_flexible' && dialogueScore >= 0.45
            ? `Khớp ý thoại (~${Math.round(dialogueScore * 100)}%)`
            : 'Khớp tên tệp/mô tả';
        candidates.push({
          videoId: vid.id,
          score: Number(score.toFixed(2)),
          reason: `${reasonPrefix} (${Array.from(new Set(matched)).slice(0, 4).join(', ') || 'ngữ cảnh'})`,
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
      const visualScore =
        hits > 0 ? 0.25 + (hits / Math.max(1, expandedGroups.length)) * 0.62 : 0;
      const dialogueScore =
        matchingMode === 'dialogue_flexible'
          ? computeFlexibleDialogueScore(scriptDialogueTokens, seg.dialogueTokens)
          : 0;

      const combinedRaw =
        matchingMode === 'dialogue_flexible' && scriptDialogueTokens.length > 0 && seg.dialogueTokens.length > 0
          ? dialogueScore * 0.6 + visualScore * 0.4
          : visualScore;

      if (combinedRaw <= 0.2) continue;

      const durationBonus = seg.durationSec >= scene.durationTargetSec ? 0.06 : 0;
      const rawScore = Math.min(
        0.97,
        combinedRaw + durationBonus + freshnessBonus + statusBonus,
      );
      const rounded = Number(rawScore.toFixed(2));
      if (!bestForVideo || rounded > bestForVideo.score) {
        const reasonPrefix =
          matchingMode === 'dialogue_flexible' && dialogueScore >= 0.45
            ? `Khớp thoại linh hoạt (~${Math.round(dialogueScore * 100)}%)`
            : `Khớp từ khóa (${Array.from(new Set(matched)).slice(0, 4).join(', ')})`;
        bestForVideo = {
          videoId: vid.id,
          segmentId: seg.segmentId,
          score: rounded,
          reason: `${reasonPrefix} · ${seg.shotType}`,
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
  matchingMode?: 'dialogue_flexible' | 'visual_only';
  dialogueMatchThreshold?: number;
}): Promise<VideoScriptProject> {
  const {
    script,
    videos,
    includeScaleArchive = false,
    usedVideoIds,
    matchingMode = 'dialogue_flexible',
    dialogueMatchThreshold = 0.7,
  } = params;

  const effectiveThreshold = Math.min(0.95, Math.max(0.4, Number(dialogueMatchThreshold) || 0.7));
  const thresholdPct = Math.round(effectiveThreshold * 100);

  const pool = includeScaleArchive ? videos : videos.filter((v) => !v.isScaleArchive);
  const validVideoMap = new Map(pool.map((v) => [v.id, v]));
  const validSegSet = new Set<string>();
  for (const v of pool) {
    for (const s of v.segments) validSegSet.add(s.id);
  }

  const poolIndex = buildPoolIndex(pool);

  const fallbackByScene = new Map<
    string,
    Array<{ videoId: string; segmentId?: string; score: number; reason: string }>
  >();
  const topCandidateIds = new Set<string>();

  for (const scene of script.scenes) {
    const ranked = scoreSegmentFallbackIndexed(scene, poolIndex, matchingMode, usedVideoIds);
    fallbackByScene.set(scene.id, ranked);
    if (ranked[0] && ranked[0].score >= effectiveThreshold && usedVideoIds) {
      usedVideoIds.add(ranked[0].videoId);
    }
    for (const hit of ranked) {
      topCandidateIds.add(hit.videoId);
    }
  }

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
    spokenDialogue: v.videoAnalysis?.spokenDialogue ?? 'Không có thoại',
    products: v.videoAnalysis?.productsAppearing ?? [],
    segments: v.segments.map((s) => ({
      segmentId: s.id,
      timecode: `${s.startTimecode}-${s.endTimecode}`,
      durationSec: s.durationSec,
      title: s.title,
      visual: s.visualDescription,
      action: s.mainAction,
      spokenDialogue: s.spokenDialogue ?? 'Không có thoại',
      shotType: s.shotType,
      category: `${s.category}/${s.subcategory}`,
      products: s.productsVisible,
    })),
  }));

  const applyThresholdRule = (
    scene: ScriptSceneRow,
    candidate:
      | {
          videoId: string;
          segmentId?: string;
          confidence: number;
          reason: string;
          needsManualReview?: boolean;
          deviationNote?: string;
        }
      | null,
    alternatives: Array<{ videoId: string; segmentId?: string; score: number; reason: string }>,
  ): ScriptSceneRow => {
    if (pool.length === 0) {
      return {
        ...scene,
        matchedVideoId: undefined,
        matchedSegmentId: undefined,
        matchConfidence: undefined,
        matchReason: undefined,
        needsManualReview: false,
        matchDeviationNote: undefined,
        alternativeMatches: [],
      };
    }

    const score = candidate ? Math.min(1, Math.max(0, Number(candidate.confidence) || 0)) : 0;
    const isBelowThreshold = !candidate || !candidate.videoId || score < effectiveThreshold;
    const flaggedManual = Boolean(candidate?.needsManualReview) || isBelowThreshold;

    if (!flaggedManual && candidate && validVideoMap.has(candidate.videoId)) {
      return {
        ...scene,
        matchedVideoId: candidate.videoId,
        matchedSegmentId:
          candidate.segmentId && validSegSet.has(candidate.segmentId) ? candidate.segmentId : undefined,
        matchConfidence: Number(score.toFixed(2)),
        matchReason: candidate.reason,
        needsManualReview: false,
        matchDeviationNote: undefined,
        alternativeMatches: alternatives.filter(
          (alt) => alt.videoId !== candidate.videoId || alt.segmentId !== candidate.segmentId,
        ),
      };
    }

    // Cảnh khác nhiều (< 70% hoặc thiếu thoại/bối cảnh quá xa): tách riêng ra để user duyệt chay ngoài
    const dedupAlts = [...alternatives];
    if (
      candidate &&
      candidate.videoId &&
      validVideoMap.has(candidate.videoId) &&
      !dedupAlts.some((a) => a.videoId === candidate.videoId && a.segmentId === candidate.segmentId)
    ) {
      dedupAlts.unshift({
        videoId: candidate.videoId,
        segmentId: candidate.segmentId,
        score: Number(score.toFixed(2)),
        reason: candidate.reason,
      });
    }

    const defaultNote =
      pool.length === 0
        ? 'Kho video đang trống — chưa có source để đối chiếu.'
        : score > 0
          ? `Mức tương đồng ước tính ${Math.round(score * 100)}% (< ngưỡng ${thresholdPct}%). Thoại hoặc bối cảnh thực tế khác nhiều so với kịch bản, tách riêng để duyệt chay ngoài.`
          : 'Thoại/cảnh thực tế khác nhiều hoặc chưa tìm thấy source đạt ngưỡng — tách riêng để duyệt chay ngoài.';

    return {
      ...scene,
      matchedVideoId: undefined,
      matchedSegmentId: undefined,
      matchConfidence: Number(score.toFixed(2)),
      matchReason: candidate?.reason || defaultNote,
      needsManualReview: true,
      matchDeviationNote: candidate?.deviationNote?.trim() || candidate?.reason || defaultNote,
      alternativeMatches: dedupAlts.slice(0, 3),
    };
  };

  if (isGeminiConfigured() && catalogEntries.length > 0) {
    try {
      const ai = getGeminiClient();

      const modeInstructions =
        matchingMode === 'dialogue_flexible'
          ? `CHẾ ĐỘ ĐỐI CHIẾU: CHIA THEO THOẠI LINH HOẠT (NGƯỠNG TỐI THIỂU ${thresholdPct}%):
- Ưu tiên đối chiếu LỜI THOẠI / Ý CHÍNH (dialogue, hookText) giữa kịch bản và spokenDialogue của video/phân cảnh, kết hợp ngữ cảnh hình ảnh.
- KHÔNG đòi hỏi khớp 100% từng chữ hay đúng hệt bối cảnh trên giấy: diễn viên/MC thường biến tấu câu chữ hoặc đổi góc quay nhẹ để hợp địa điểm quay thực tế. Chỉ cần giống khoảng ${thresholdPct}% trở lên về ý thoại và bối cảnh/sản phẩm là CHẤP NHẬN KHỚP (confidence >= ${effectiveThreshold.toFixed(2)}, needsManualReview = false).
- QUY TẮC TÁCH DUYỆT CHAY NGOÀI (QUAN TRỌNG): Nếu cảnh nào thoại thực tế hoặc bối cảnh/nội dung KHÁC QUÁ XA so với kịch bản (confidence < ${effectiveThreshold.toFixed(2)}), ĐỪNG ép ghép bừa! Hãy đặt needsManualReview = true, trả confidence < ${effectiveThreshold.toFixed(2)}, và giải thích rõ phần khác biệt ở deviationNote để người dùng tự duyệt chay ngoài.`
          : `CHẾ ĐỘ ĐỐI CHIẾU: CHỈ KHỚP HÌNH ẢNH & BỐI CẢNH (NGƯỠNG ${thresholdPct}%):
- Đối chiếu góc máy, hành động, sản phẩm và bối cảnh quay. Nếu độ khớp < ${effectiveThreshold.toFixed(2)} hoặc cảnh khác hẳn kịch bản, đặt needsManualReview = true và ghi chú vào deviationNote để duyệt chay ngoài.`;

      const prompt = `Bạn là trợ lý dựng phim (Video Editor Assistant). Hãy ghép từng cảnh trong KỊCH BẢN dưới đây với source video & phân cảnh (segmentId) phù hợp từ KHO SOURCE HIỆN CÓ.

${modeInstructions}

KỊCH BẢN: "${script.title}"
${JSON.stringify(
  script.scenes.map((s) => ({
    sceneId: s.id,
    sceneNumber: s.sceneNumber,
    location: s.location,
    character: s.character,
    visualShot: s.visualShot,
    dialogue: s.dialogue,
    hookText: s.hookText,
    timeRange: s.timeRange,
    durationTargetSec: s.durationTargetSec,
    refCode: s.refCode,
  })),
)}

KHO SOURCE HIỆN CÓ (${pool.length} video tổng, đang hiển thị ${catalogEntries.length} ứng viên tiêu biểu):
${JSON.stringify(catalogEntries)}

QUY TẮC BẮT BUỘC:
1. Chỉ được trả về videoId và segmentId CÓ THẬT trong danh sách KHO SOURCE HIỆN CÓ. Không được tự bịa ID.
2. Nếu video chưa có segments nhưng hợp nội dung/thoại, trả về videoId và để segmentId rỗng "".
3. Nếu không có source nào đạt ngưỡng ${thresholdPct}% (hoặc thoại/bối cảnh khác quá nhiều), đặt needsManualReview = true, để videoId rỗng "" (hoặc gợi ý gần nhất kèm confidence < ${effectiveThreshold.toFixed(2)}) và ghi rõ lý do lệch ở deviationNote.
4. Viết reason và deviationNote bằng tiếng Việt ngắn gọn, tự nhiên.`;

      const response = await withGeminiRetry('matchScript', (model) => ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'Match video script scenes strictly to existing catalog videoId and segmentId values. Support flexible 70% dialogue matching and quarantine divergent scenes with needsManualReview=true. Never fabricate IDs.',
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
                    needsManualReview: { type: Type.BOOLEAN },
                    deviationNote: { type: Type.STRING },
                  },
                  required: [
                    'sceneId',
                    'videoId',
                    'segmentId',
                    'confidence',
                    'reason',
                    'needsManualReview',
                    'deviationNote',
                  ],
                },
              },
            },
            required: ['matches'],
          },
        },
      }), { maxAttempts: 3 });

      const raw = (response.text ?? '').trim();
      if (raw) {
        const parsed = JSON.parse(raw) as {
          matches: Array<{
            sceneId: string;
            videoId: string;
            segmentId: string;
            confidence: number;
            reason: string;
            needsManualReview?: boolean;
            deviationNote?: string;
          }>;
        };

        const aiMap = new Map(parsed.matches.map((m) => [m.sceneId, m]));
        const nextScenes: ScriptSceneRow[] = script.scenes.map((scene) => {
          const fallbackList = fallbackByScene.get(scene.id) ?? [];
          const aiHit = aiMap.get(scene.id);
          const validVid = Boolean(aiHit?.videoId && validVideoMap.has(aiHit.videoId));

          if (aiHit && validVid) {
            return applyThresholdRule(
              scene,
              {
                videoId: aiHit.videoId,
                segmentId: aiHit.segmentId,
                confidence: aiHit.confidence,
                reason: aiHit.reason,
                needsManualReview: aiHit.needsManualReview,
                deviationNote: aiHit.deviationNote,
              },
              fallbackList,
            );
          }

          if (fallbackList[0]) {
            return applyThresholdRule(
              scene,
              {
                videoId: fallbackList[0].videoId,
                segmentId: fallbackList[0].segmentId,
                confidence: fallbackList[0].score,
                reason: fallbackList[0].reason,
                needsManualReview: aiHit?.needsManualReview,
                deviationNote: aiHit?.deviationNote,
              },
              fallbackList.slice(1),
            );
          }

          return applyThresholdRule(
            scene,
            aiHit
              ? {
                  videoId: '',
                  confidence: aiHit.confidence ?? 0,
                  reason: aiHit.reason,
                  needsManualReview: true,
                  deviationNote: aiHit.deviationNote || aiHit.reason,
                }
              : null,
            [],
          );
        });

        return {
          ...script,
          updatedAt: new Date().toISOString(),
          scenes: nextScenes,
        };
      }
    } catch (err) {
      // Gemini lỗi -> dùng thuật toán đối chiếu thoại & từ khóa cục bộ (dữ liệu thật trong kho, không bịa)
      console.warn('[matchScript] Gemini lỗi, chuyển sang đối chiếu thoại/từ khóa cục bộ:', err instanceof Error ? err.message : err);
    }
  }

  const nextScenes = script.scenes.map((scene) => {
    const candidates = fallbackByScene.get(scene.id) ?? [];
    if (candidates[0]) {
      return applyThresholdRule(
        scene,
        {
          videoId: candidates[0].videoId,
          segmentId: candidates[0].segmentId,
          confidence: candidates[0].score,
          reason: candidates[0].reason,
        },
        candidates.slice(1),
      );
    }
    return applyThresholdRule(scene, null, []);
  });

  return {
    ...script,
    updatedAt: new Date().toISOString(),
    scenes: nextScenes,
  };
}
