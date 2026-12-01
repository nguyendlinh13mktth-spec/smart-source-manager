import { GoogleGenAI, Type } from '@google/genai';
import type {
  CategoryNode,
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../../src/types/media.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function classifyUnusedVideoRule(video: VideoAsset): {
  folderName: string;
  parentGroup: string;
  reason: string;
  reusableFor: string;
} {
  if (video.reviewStatus === 'rejected') {
    return {
      folderName: 'Archive_Loi_Ky_Thuat',
      parentGroup: '04 · Cần loại / Lưu tạm',
      reason: 'Clip bị đánh dấu Từ chối (lỗi ánh sáng/lấy nét), nên tách riêng để tránh lẫn vào source dựng.',
      reusableFor: 'Chỉ lưu trữ tham khảo kỹ thuật',
    };
  }

  if (video.reviewStatus === 'needs_review') {
    return {
      folderName: 'Canh_Lech_Kich_Ban_Duyet_Chay',
      parentGroup: '02 · Cần duyệt chay ngoài (Lệch kịch bản)',
      reason: 'Clip có thoại/bối cảnh khác nhiều so với kịch bản (< ngưỡng khớp) hoặc cần người dựng kiểm tra tay.',
      reusableFor: 'Tách riêng để duyệt chay ngoài trước khi đưa vào dựng',
    };
  }

  if (video.reviewStatus === 'pending_analysis' || !video.videoAnalysis) {
    return {
      folderName: 'Cho_AI_Quet_Phan_Loai',
      parentGroup: '03 · Hàng chờ xử lý',
      reason: 'Clip chưa qua AI phân tích nên chưa rõ bối cảnh/sản phẩm để gán vào kịch bản.',
      reusableFor: 'Chạy AI phân tách cảnh trước khi dùng',
    };
  }

  const va = video.videoAnalysis;
  const mainCatLower = va.mainCategory.toLowerCase();
  const primaryBlob = [
    video.filename,
    va.mainCategory,
    va.overallDescription,
    ...va.subcategories,
    ...va.tags,
  ]
    .join(' ')
    .toLowerCase();

  if (
    mainCatLower.includes('footwear') ||
    mainCatLower.includes('accessories') ||
    mainCatLower.includes('giày') ||
    mainCatLower.includes('phụ kiện') ||
    primaryBlob.includes('turntable') ||
    primaryBlob.includes('bàn xoay') ||
    primaryBlob.includes('sneaker') ||
    primaryBlob.includes('footwear') ||
    primaryBlob.includes('handbag') ||
    primaryBlob.includes('túi xách')
  ) {
    return {
      folderName: 'Phu_Kien_San_Pham_360',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Footage sản phẩm/phụ kiện quay độc lập, có thể tái sử dụng cho clip chạy ads hoặc phối đồ kỳ sau.',
      reusableFor: 'Video quảng cáo sản phẩm & phối đồ',
    };
  }

  if (
    mainCatLower.includes('livestream') ||
    mainCatLower.includes('tư vấn') ||
    primaryBlob.includes('livestream') ||
    primaryBlob.includes('bình luận') ||
    primaryBlob.includes('tư vấn') ||
    primaryBlob.includes('comment') ||
    primaryBlob.includes('sizing') ||
    primaryBlob.includes('presenter')
  ) {
    return {
      folderName: 'Livestream_Tu_Van_FAQ',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Đoạn MC dẫn, tư vấn size hoặc trả lời bình luận chưa dùng trong kịch bản hiện tại — hữu ích cho chuỗi clip Q&A ngắn.',
      reusableFor: 'Reels tư vấn khách hàng & cắt hook livestream',
    };
  }

  if (
    mainCatLower.includes('editorial') ||
    mainCatLower.includes('ngoại cảnh') ||
    mainCatLower.includes('chiến dịch') ||
    primaryBlob.includes('outdoor') ||
    primaryBlob.includes('ngoại cảnh') ||
    primaryBlob.includes('lookbook') ||
    primaryBlob.includes('campaign') ||
    primaryBlob.includes('chiến dịch')
  ) {
    return {
      folderName: 'Lookbook_Ngoai_Troi_Campaign',
      parentGroup: '02 · Kho Thương hiệu & Lookbook',
      reason: 'Cảnh quay ngoại cảnh/campaign góc rộng không nằm trong kịch bản hiện tại, phù hợp ghép intro hoặc video thương hiệu.',
      reusableFor: 'Intro mở đầu, recap bộ sưu tập & banner web',
    };
  }

  if (
    primaryBlob.includes('fabric') ||
    primaryBlob.includes('chất liệu') ||
    primaryBlob.includes('cận cảnh') ||
    primaryBlob.includes('vải') ||
    primaryBlob.includes('đường may') ||
    primaryBlob.includes('macro') ||
    primaryBlob.includes('texture') ||
    primaryBlob.includes('stitching')
  ) {
    return {
      folderName: 'BRoll_Can_Chat_Lieu',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Các shot cận chất liệu, đường may & chi tiết bề mặt — rất dễ chèn phủ giọng hoặc làm nhịp chuyển cho các clip bán hàng sau.',
      reusableFor: 'Chèn B-Roll nhấn chất lượng sản phẩm',
    };
  }

  if (
    mainCatLower.includes('promotion') ||
    primaryBlob.includes('promotion') ||
    primaryBlob.includes('khuyến mãi') ||
    primaryBlob.includes('flash sale') ||
    primaryBlob.includes('voucher') ||
    primaryBlob.includes('săn deal') ||
    primaryBlob.includes('giảm giá') ||
    primaryBlob.includes('chốt đơn')
  ) {
    return {
      folderName: 'Promotion_Uu_Dai_CTA',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Clip thông báo ưu đãi, voucher hoặc CTA chốt đơn — dễ cắt ghép vào phần cuối video bán hàng hoặc chạy ads.',
      reusableFor: 'Clip CTA chốt đơn, flash sale & quảng cáo ưu đãi',
    };
  }

  return {
    folderName: 'TryOn_Mau_Trang_Phuc',
    parentGroup: '01 · Kho Dự phòng Tái sử dụng',
    reason: 'Cảnh người mẫu mặc thử và xoay dáng trang phục dư từ buổi quay — sẵn sàng dùng cho clip review mẫu lẻ.',
    reusableFor: 'Clip showcase sản phẩm trên TikTok / Reels',
  };
}

function sanitizeFolderShortName(title: string, idx: number): string {
  const compact = title
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 46);
  const prefix = String(idx + 1).padStart(2, '0');
  return compact ? `KB${prefix}_${compact}` : `KB${prefix}_Kich_Ban`;
}

function buildMatchedScriptBuckets(
  scripts: VideoScriptProject[],
  videos: VideoAsset[],
  includeScaleArchive = false,
): UnusedFolderBucket[] {
  const validIds = new Set(
    videos.filter((v) => includeScaleArchive || !v.isScaleArchive).map((v) => v.id),
  );
  const buckets: UnusedFolderBucket[] = [];

  scripts.forEach((sc, idx) => {
    const matchedIds = Array.from(
      new Set(
        sc.scenes
          .map((row) => row.matchedVideoId)
          .filter((id): id is string => Boolean(id && validIds.has(id))),
      ),
    );
    if (matchedIds.length === 0) return;

    buckets.push({
      id: `ufb_script_${sc.id}`,
      folderName: sanitizeFolderShortName(sc.title, idx),
      parentGroup: '00 · Source theo Kịch bản đã khớp',
      reason: `Các clip đã được ghép cho kịch bản "${sc.title}" (${sc.scenes.length} cảnh).`,
      reusableFor: `Dựng video cho ${sc.title}`,
      videoIds: matchedIds,
    });
  });

  return buckets;
}

export function buildSmartRuleUnusedPlan(
  scriptOrScripts: VideoScriptProject | VideoScriptProject[],
  videos: VideoAsset[],
  options?: { includeMatchedScripts?: boolean; includeScaleArchive?: boolean },
): UnusedOrganizationPlan {
  const scripts = Array.isArray(scriptOrScripts) ? scriptOrScripts : [scriptOrScripts];
  const includeMatchedScripts = Boolean(options?.includeMatchedScripts);
  const includeScaleArchive = Boolean(options?.includeScaleArchive);

  const usedIds = new Set<string>();
  for (const sc of scripts) {
    for (const row of sc.scenes) {
      if (row.matchedVideoId) usedIds.add(row.matchedVideoId);
    }
  }
  const unused = videos.filter(
    (v) => (includeScaleArchive || !v.isScaleArchive) && !usedIds.has(v.id),
  );

  const bucketMap = new Map<string, UnusedFolderBucket>();

  for (const vid of unused) {
    const rule = classifyUnusedVideoRule(vid);
    const key = `${rule.parentGroup}::${rule.folderName}`;
    const existing = bucketMap.get(key);
    if (existing) {
      existing.videoIds.push(vid.id);
    } else {
      bucketMap.set(key, {
        id: `ufb_${bucketMap.size + 1}_${rule.folderName.toLowerCase().slice(0, 16)}`,
        folderName: rule.folderName,
        parentGroup: rule.parentGroup,
        reason: rule.reason,
        reusableFor: rule.reusableFor,
        videoIds: [vid.id],
      });
    }
  }

  const unusedBuckets = Array.from(bucketMap.values()).sort(
    (a, b) => a.parentGroup.localeCompare(b.parentGroup) || b.videoIds.length - a.videoIds.length,
  );
  const matchedBuckets = includeMatchedScripts
    ? buildMatchedScriptBuckets(scripts, videos, includeScaleArchive)
    : [];

  return {
    scriptId: scripts[0]?.id ?? 'all',
    scriptIds: scripts.map((s) => s.id),
    includeMatchedScripts,
    generatedAt: new Date().toISOString(),
    method: 'smart-rules',
    totalUnusedCount: unused.length,
    buckets: [...matchedBuckets, ...unusedBuckets],
  };
}

export async function organizeUnusedSourcesWithAI(params: {
  script?: VideoScriptProject;
  scripts?: VideoScriptProject[];
  videos: VideoAsset[];
  categories: CategoryNode[];
  includeMatchedScripts?: boolean;
  includeScaleArchive?: boolean;
}): Promise<UnusedOrganizationPlan> {
  const {
    videos,
    categories,
    includeMatchedScripts = false,
    includeScaleArchive = false,
  } = params;
  const scripts = params.scripts?.length
    ? params.scripts
    : params.script
      ? [params.script]
      : [];

  const usedIds = new Set<string>();
  for (const sc of scripts) {
    for (const row of sc.scenes) {
      if (row.matchedVideoId) usedIds.add(row.matchedVideoId);
    }
  }

  const unused = videos.filter(
    (v) => (includeScaleArchive || !v.isScaleArchive) && !usedIds.has(v.id),
  );
  const fallbackPlan = buildSmartRuleUnusedPlan(scripts, videos, {
    includeMatchedScripts,
    includeScaleArchive,
  });
  const matchedBuckets = includeMatchedScripts
    ? buildMatchedScriptBuckets(scripts, videos, includeScaleArchive)
    : [];

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY' || unused.length === 0) {
    return fallbackPlan;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    // Sample evenly across large unused pools (e.g. ~970 videos) so Gemini sees all categories
    const sampleStep = Math.max(1, Math.floor(unused.length / 60));
    const sampledUnused: VideoAsset[] = [];
    for (let i = 0; i < unused.length && sampledUnused.length < 60; i += sampleStep) {
      sampledUnused.push(unused[i]);
    }

    const unusedPayload = sampledUnused.map((v) => ({
      videoId: v.id,
      filename: v.filename,
      status: v.reviewStatus,
      durationSec: v.metadata.durationSec,
      mainCategory: v.videoAnalysis?.mainCategory ?? 'Chưa phân tích',
      products: v.videoAnalysis?.productsAppearing ?? [],
      description: v.videoAnalysis?.overallDescription ?? 'Chưa có mô tả',
      tags: v.videoAnalysis?.tags ?? [],
      segmentsCount: v.segments.length,
    }));

    const existingCats = categories.map((c) => c.name).join(', ');
    const scriptTitleSummary =
      scripts.length <= 1
        ? `"${scripts[0]?.title ?? 'Kịch bản'}"`
        : `${scripts.length} kịch bản trong buổi quay (${scripts
            .slice(0, 5)
            .map((s) => s.title)
            .join(', ')}${scripts.length > 5 ? ', ...' : ''})`;

    const prompt = [
      'Bạn là chuyên gia tổ chức kho Media (DAM) cho đội sản xuất video thời trang.',
      `Phạm vi kịch bản đang xử lý: ${scriptTitleSummary} (đã dùng ${usedIds.size} video, còn ${unused.length} source dư).`,
      `Danh mục đang có trong hệ thống: ${existingCats}.`,
      `Dưới đây là mẫu đại diện (${unusedPayload.length}/${unused.length} clip) các SOURCE VIDEO DƯ (chưa dùng trong các kịch bản trên). Hãy đề xuất cấu trúc thư mục chia nhóm thật KHOA HỌC, DỄ HIỂU bằng tiếng Việt để đội dựng cất gọn và tái sử dụng cho các chiến dịch sau:`,
      JSON.stringify(unusedPayload),
      '',
      'Yêu cầu bắt buộc:',
      '1. Chỉ sử dụng đúng videoId có trong danh sách trên, mỗi videoId chỉ thuộc về 1 thư mục.',
      '2. Đặt tên thư mục ngắn gọn, rõ ràng (tiếng Việt có dấu hoặc chuẩn quy tắc folder dễ nhìn, tối đa 4-5 từ) kèm parentGroup phân tầng logic (ví dụ: "01 · Kho Dự phòng Tái sử dụng", "02 · Kho Thương hiệu & Lookbook", "03 · Hàng chờ xử lý", "04 · Cần loại / Lưu tạm").',
      '3. Nêu rõ reason (vì sao chia vào thư mục này) và reusableFor (sau này dùng dựng loại clip nào).',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            buckets: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  folderName: { type: Type.STRING },
                  parentGroup: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  reusableFor: { type: Type.STRING },
                  videoIds: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['folderName', 'parentGroup', 'reason', 'reusableFor', 'videoIds'],
              },
            },
          },
          required: ['buckets'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      buckets?: Array<{
        folderName: string;
        parentGroup: string;
        reason: string;
        reusableFor: string;
        videoIds: string[];
      }>;
    };

    if (!Array.isArray(parsed.buckets) || parsed.buckets.length === 0) {
      return fallbackPlan;
    }

    const validUnusedIds = new Set(unused.map((v) => v.id));
    const assigned = new Set<string>();
    const cleanBuckets: UnusedFolderBucket[] = [];

    for (const b of parsed.buckets) {
      const uniqueIds = (b.videoIds ?? []).filter((id) => {
        if (!validUnusedIds.has(id) || assigned.has(id)) return false;
        assigned.add(id);
        return true;
      });
      if (uniqueIds.length === 0) continue;
      cleanBuckets.push({
        id: `ufb_ai_${cleanBuckets.length + 1}`,
        folderName: String(b.folderName || 'Kho Dự phòng').trim(),
        parentGroup: String(b.parentGroup || '01 · Kho Dự phòng').trim(),
        reason: String(b.reason || 'Nhóm theo đặc điểm nội dung chung.').trim(),
        reusableFor: String(b.reusableFor || 'Tái sử dụng cho video sau.').trim(),
        videoIds: uniqueIds,
      });
    }

    // Phân loại toàn bộ các video dư còn lại (ngoài 60 mẫu gửi Gemini) bằng bộ quy tắc ngữ nghĩa thay vì dồn hết vào 1 thư mục
    const remainingVideos = unused.filter((v) => !assigned.has(v.id));
    if (remainingVideos.length > 0) {
      const overflowMap = new Map<string, UnusedFolderBucket>();
      for (const vid of remainingVideos) {
        const rule = classifyUnusedVideoRule(vid);
        const key = `${rule.parentGroup}::${rule.folderName}`;
        const existingBucket = overflowMap.get(key);
        if (existingBucket) {
          existingBucket.videoIds.push(vid.id);
        } else {
          overflowMap.set(key, {
            id: `ufb_rule_${overflowMap.size + 1}_${rule.folderName.toLowerCase().slice(0, 14)}`,
            folderName: rule.folderName,
            parentGroup: rule.parentGroup,
            reason: rule.reason,
            reusableFor: rule.reusableFor,
            videoIds: [vid.id],
          });
        }
      }
      for (const b of overflowMap.values()) {
        cleanBuckets.push(b);
      }
    }

    if (cleanBuckets.length === 0) {
      return fallbackPlan;
    }

    return {
      scriptId: scripts[0]?.id ?? 'all',
      scriptIds: scripts.map((s) => s.id),
      includeMatchedScripts,
      generatedAt: new Date().toISOString(),
      method: 'gemini-ai',
      totalUnusedCount: unused.length,
      buckets: [...matchedBuckets, ...cleanBuckets],
    };
  } catch (err) {
    console.warn('Gemini organizeUnusedSources fallback to smart rules:', err);
    return fallbackPlan;
  }
}
