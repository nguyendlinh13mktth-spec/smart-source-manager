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

  if (video.reviewStatus === 'pending_analysis' || !video.videoAnalysis) {
    return {
      folderName: 'Cho_AI_Quet_Phan_Loai',
      parentGroup: '03 · Hàng chờ xử lý',
      reason: 'Clip chưa qua AI phân tích nên chưa rõ bối cảnh/sản phẩm để gán vào kịch bản.',
      reusableFor: 'Chạy AI phân tách cảnh trước khi dùng',
    };
  }

  const va = video.videoAnalysis;
  const textBlob = [
    video.filename,
    va.mainCategory,
    va.overallDescription,
    ...va.subcategories,
    ...va.tags,
    ...video.segments.map((s) => `${s.subcategory} ${s.shotType} ${s.tags.join(' ')}`),
  ]
    .join(' ')
    .toLowerCase();

  if (
    textBlob.includes('fabric') ||
    textBlob.includes('macro') ||
    textBlob.includes('texture') ||
    textBlob.includes('close-up') ||
    textBlob.includes('stitching')
  ) {
    return {
      folderName: 'BRoll_Can_Chat_Lieu',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Các shot cận chất liệu, đường may & chi tiết bề mặt — rất dễ chèn phủ giọng hoặc làm nhịp chuyển cho các clip bán hàng sau.',
      reusableFor: 'Chèn B-Roll nhấn chất lượng sản phẩm',
    };
  }

  if (
    va.mainCategory.toLowerCase().includes('footwear') ||
    va.mainCategory.toLowerCase().includes('accessories') ||
    textBlob.includes('turntable') ||
    textBlob.includes('sneaker') ||
    textBlob.includes('footwear') ||
    textBlob.includes('handbag')
  ) {
    return {
      folderName: 'Phu_Kien_San_Pham_360',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Footage sản phẩm/phụ kiện quay độc lập, có thể tái sử dụng cho clip chạy ads hoặc phối đồ kỳ sau.',
      reusableFor: 'Video quảng cáo sản phẩm & phối đồ',
    };
  }

  if (
    va.mainCategory.toLowerCase().includes('livestream') ||
    textBlob.includes('livestream') ||
    textBlob.includes('comment') ||
    textBlob.includes('sizing') ||
    textBlob.includes('presenter')
  ) {
    return {
      folderName: 'Livestream_Tu_Van_FAQ',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Đoạn MC dẫn, tư vấn size hoặc trả lời bình luận chưa dùng trong kịch bản hiện tại — hữu ích cho chuỗi clip Q&A ngắn.',
      reusableFor: 'Reels tư vấn khách hàng & cắt hook livestream',
    };
  }

  if (
    va.mainCategory.toLowerCase().includes('editorial') ||
    textBlob.includes('outdoor') ||
    textBlob.includes('lookbook') ||
    textBlob.includes('campaign')
  ) {
    return {
      folderName: 'Lookbook_Ngoai_Troi_Campaign',
      parentGroup: '02 · Kho Thương hiệu & Lookbook',
      reason: 'Cảnh quay ngoại cảnh/campaign góc rộng không nằm trong kịch bản hiện tại, phù hợp ghép intro hoặc video thương hiệu.',
      reusableFor: 'Intro mở đầu, recap bộ sưu tập & banner web',
    };
  }

  return {
    folderName: 'TryOn_Mau_Trang_Phuc',
    parentGroup: '01 · Kho Dự phòng Tái sử dụng',
    reason: 'Cảnh người mẫu mặc thử và xoay dáng trang phục dư từ buổi quay — sẵn sàng dùng cho clip review mẫu lẻ.',
    reusableFor: 'Clip showcase sản phẩm trên TikTok / Reels',
  };
}

export function buildSmartRuleUnusedPlan(
  script: VideoScriptProject,
  videos: VideoAsset[],
): UnusedOrganizationPlan {
  const usedIds = new Set(
    script.scenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
  );
  const unused = videos.filter((v) => !v.isScaleArchive && !usedIds.has(v.id));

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

  const buckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.parentGroup.localeCompare(b.parentGroup) || b.videoIds.length - a.videoIds.length,
  );

  return {
    scriptId: script.id,
    generatedAt: new Date().toISOString(),
    method: 'smart-rules',
    totalUnusedCount: unused.length,
    buckets,
  };
}

export async function organizeUnusedSourcesWithAI(params: {
  script: VideoScriptProject;
  videos: VideoAsset[];
  categories: CategoryNode[];
}): Promise<UnusedOrganizationPlan> {
  const { script, videos, categories } = params;
  const usedIds = new Set(
    script.scenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
  );
  const unused = videos.filter((v) => !v.isScaleArchive && !usedIds.has(v.id));

  const fallbackPlan = buildSmartRuleUnusedPlan(script, videos);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || unused.length === 0) {
    return fallbackPlan;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    const unusedPayload = unused.slice(0, 80).map((v) => ({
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
    const prompt = [
      'Bạn là chuyên gia tổ chức kho Media (DAM) cho đội sản xuất video thời trang.',
      `Kịch bản hiện tại: "${script.title}" (đã dùng ${usedIds.size} video trong kho).`,
      `Danh mục đang có trong hệ thống: ${existingCats}.`,
      'Dưới đây là danh sách các SOURCE VIDEO DƯ (chưa dùng trong kịch bản trên). Hãy đề xuất cấu trúc thư mục chia nhóm thật KHOA HỌC, DỄ HIỂU bằng tiếng Việt để đội dựng cất gọn và tái sử dụng cho các chiến dịch sau:',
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

    // Đảm bảo không bỏ sót video dư nào chưa được AI xếp
    const remainingIds = unused.filter((v) => !assigned.has(v.id)).map((v) => v.id);
    if (remainingIds.length > 0) {
      cleanBuckets.push({
        id: `ufb_ai_rest`,
        folderName: 'Source_Du_Bo_Sung',
        parentGroup: '03 · Hàng chờ xử lý',
        reason: 'Các video dư chưa phân tích hoặc chưa được xếp vào nhóm trên.',
        reusableFor: 'Kiểm tra & phân loại bổ sung',
        videoIds: remainingIds,
      });
    }

    if (cleanBuckets.length === 0) {
      return fallbackPlan;
    }

    return {
      scriptId: script.id,
      generatedAt: new Date().toISOString(),
      method: 'gemini-ai',
      totalUnusedCount: unused.length,
      buckets: cleanBuckets,
    };
  } catch (err) {
    console.warn('Gemini organizeUnusedSources fallback to smart rules:', err);
    return fallbackPlan;
  }
}
