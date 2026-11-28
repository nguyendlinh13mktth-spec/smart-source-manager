import type {
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';

export function buildFolderDistributionPlan(
  scripts: VideoScriptProject[],
  videos: VideoAsset[],
  includeMatchedScripts = true,
  includeScaleArchive = true,
): UnusedOrganizationPlan {
  const validIds = new Set(
    videos.filter((v) => includeScaleArchive || !v.isScaleArchive).map((v) => v.id),
  );
  const usedIds = new Set<string>();
  const matchedBuckets: UnusedFolderBucket[] = [];

  scripts.forEach((sc, idx) => {
    const matchedForScript = Array.from(
      new Set(
        sc.scenes
          .map((s) => s.matchedVideoId)
          .filter((id): id is string => Boolean(id && validIds.has(id))),
      ),
    );
    matchedForScript.forEach((id) => usedIds.add(id));
    if (includeMatchedScripts && matchedForScript.length > 0) {
      const compact = sc.title.replace(/\s+/g, ' ').trim().slice(0, 46);
      const prefix = String(idx + 1).padStart(2, '0');
      matchedBuckets.push({
        id: `ufb_script_${sc.id}`,
        folderName: compact ? `KB${prefix}_${compact}` : `KB${prefix}_Kich_Ban`,
        parentGroup: '00 · Source theo Kịch bản đã khớp',
        reason: `Các clip đã ghép cho "${sc.title}" (${sc.scenes.length} cảnh).`,
        reusableFor: `Dựng video cho ${sc.title}`,
        videoIds: matchedForScript,
      });
    }
  });

  const unused = videos.filter(
    (v) => (includeScaleArchive || !v.isScaleArchive) && !usedIds.has(v.id),
  );
  const map = new Map<string, UnusedFolderBucket>();

  const classify = (v: VideoAsset) => {
    if (v.reviewStatus === 'rejected') {
      return {
        folderName: 'Archive_Loi_Ky_Thuat',
        parentGroup: '04 · Cần loại / Lưu tạm',
        reason: 'Clip bị đánh dấu Từ chối — tách riêng để không lẫn vào source dựng.',
        reusableFor: 'Chỉ lưu trữ tham khảo kỹ thuật',
      };
    }
    if (v.reviewStatus === 'pending_analysis' || !v.videoAnalysis) {
      return {
        folderName: 'Cho_AI_Quet_Phan_Loai',
        parentGroup: '03 · Hàng chờ xử lý',
        reason: 'Chưa qua AI phân tích nên chưa rõ nội dung để ghép kịch bản.',
        reusableFor: 'Chạy AI phân tách cảnh trước khi dùng',
      };
    }
    const va = v.videoAnalysis;
    const mainCatLower = va.mainCategory.toLowerCase();
    const primaryBlob = [
      v.filename,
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
      primaryBlob.includes('turntable') ||
      primaryBlob.includes('sneaker') ||
      primaryBlob.includes('footwear') ||
      primaryBlob.includes('handbag')
    ) {
      return {
        folderName: 'Phu_Kien_San_Pham_360',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Clip quay sản phẩm/phụ kiện độc lập, dùng được cho video ads hoặc phối đồ kỳ sau.',
        reusableFor: 'Clip quảng cáo sản phẩm & phối đồ',
      };
    }
    if (
      mainCatLower.includes('livestream') ||
      primaryBlob.includes('livestream') ||
      primaryBlob.includes('comment') ||
      primaryBlob.includes('presenter')
    ) {
      return {
        folderName: 'Livestream_Tu_Van_FAQ',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Đoạn MC dẫn và tư vấn size/chat không dùng trong kịch bản này.',
        reusableFor: 'Reels tư vấn & hook Q&A',
      };
    }
    if (
      mainCatLower.includes('editorial') ||
      primaryBlob.includes('outdoor') ||
      primaryBlob.includes('lookbook') ||
      primaryBlob.includes('campaign')
    ) {
      return {
        folderName: 'Lookbook_Ngoai_Troi_Campaign',
        parentGroup: '02 · Kho Thương hiệu & Lookbook',
        reason: 'Cảnh ngoại cảnh/campaign góc rộng dư — giữ làm intro hoặc recap bộ sưu tập.',
        reusableFor: 'Intro mở đầu & banner chiến dịch',
      };
    }
    if (
      primaryBlob.includes('fabric') ||
      primaryBlob.includes('macro') ||
      primaryBlob.includes('texture') ||
      primaryBlob.includes('stitching')
    ) {
      return {
        folderName: 'BRoll_Can_Chat_Lieu',
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: 'Cảnh macro cận vải & đường may — dùng làm B-roll chèn phủ giọng cho các clip sau.',
        reusableFor: 'B-Roll nhấn chất lượng sản phẩm',
      };
    }
    return {
      folderName: 'TryOn_Mau_Trang_Phuc',
      parentGroup: '01 · Kho Dự phòng Tái sử dụng',
      reason: 'Clip người mẫu mặc thử và xoay dáng dư từ buổi quay.',
      reusableFor: 'Video review mẫu lẻ trên TikTok / Reels',
    };
  };

  for (const vid of unused) {
    const rule = classify(vid);
    const key = `${rule.parentGroup}::${rule.folderName}`;
    const existing = map.get(key);
    if (existing) {
      existing.videoIds.push(vid.id);
    } else {
      map.set(key, {
        id: `ufb_local_${map.size + 1}`,
        folderName: rule.folderName,
        parentGroup: rule.parentGroup,
        reason: rule.reason,
        reusableFor: rule.reusableFor,
        videoIds: [vid.id],
      });
    }
  }

  const unusedBuckets = Array.from(map.values()).sort(
    (a, b) => a.parentGroup.localeCompare(b.parentGroup) || b.videoIds.length - a.videoIds.length,
  );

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
