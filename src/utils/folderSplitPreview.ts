import type {
  CategoryNode,
  UnusedFolderBucket,
  UnusedOrganizationPlan,
  VideoAsset,
  VideoScriptProject,
} from '../types/media';

export interface ScriptFolderSuggestion {
  id: string;
  name: string;
  groupLabel: 'Bối cảnh quay' | 'Chiến dịch Kịch bản' | 'Nhóm cảnh & B-Roll';
  description: string;
  sceneCount: number;
  scriptCount: number;
  matchingLibraryVideos: number;
  existsInCategories: boolean;
}

export function buildSuggestedFoldersFromScripts(
  scripts: VideoScriptProject[],
  categories: CategoryNode[],
  videos: VideoAsset[],
): ScriptFolderSuggestion[] {
  if (scripts.length === 0) return [];

  const existingNames = new Set(
    categories.map((c) => c.name.trim().toLowerCase()),
  );

  const countLibraryMatches = (keywords: string[]) => {
    const clean = keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2);
    if (clean.length === 0) return 0;
    let count = 0;
    for (const v of videos) {
      const hay = [
        v.filename,
        v.relativePath,
        v.videoAnalysis?.mainCategory,
        v.videoAnalysis?.overallDescription,
        ...(v.videoAnalysis?.tags ?? []),
        ...v.segments.flatMap((s) => [s.title, s.visualDescription, s.mainAction]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (clean.some((kw) => hay.includes(kw))) {
        count += 1;
      }
    }
    return count;
  };

  const results: ScriptFolderSuggestion[] = [];
  const seenLower = new Set<string>();

  // 1. Nhóm theo Bối cảnh quay xuất hiện trong kịch bản
  const locationMap = new Map<
    string,
    { displayName: string; sceneCount: number; scriptIds: Set<string> }
  >();
  for (const sc of scripts) {
    for (const scene of sc.scenes) {
      const loc = scene.location?.trim();
      if (!loc || /^chưa rõ/i.test(loc)) continue;
      const key = loc.toLowerCase();
      const entry = locationMap.get(key) ?? {
        displayName: loc,
        sceneCount: 0,
        scriptIds: new Set<string>(),
      };
      entry.sceneCount += 1;
      entry.scriptIds.add(sc.id);
      locationMap.set(key, entry);
    }
  }

  for (const [key, entry] of Array.from(locationMap.entries()).sort(
    (a, b) => b[1].sceneCount - a[1].sceneCount,
  )) {
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    results.push({
      id: `sfs_loc_${key.replace(/[^a-z0-9]+/gi, '_').slice(0, 32)}`,
      name: entry.displayName,
      groupLabel: 'Bối cảnh quay',
      description: `Bối cảnh quay xuất hiện trong ${entry.sceneCount} cảnh thuộc ${entry.scriptIds.size} kịch bản.`,
      sceneCount: entry.sceneCount,
      scriptCount: entry.scriptIds.size,
      matchingLibraryVideos: countLibraryMatches(entry.displayName.split(/[\s/,]+/)),
      existsInCategories: existingNames.has(key),
    });
  }

  // 2. Nhóm theo từng Chiến dịch / Chủ đề Kịch bản
  scripts.forEach((sc, idx) => {
    const cleanTitle = sc.title.replace(/\s+/g, ' ').trim();
    if (!cleanTitle) return;
    const prefix = `KB${String(idx + 1).padStart(2, '0')}`;
    const shortTitle = cleanTitle.slice(0, 48);
    const folderName = `${prefix}_${shortTitle}`;
    const key = folderName.toLowerCase();
    const rawKey = cleanTitle.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    const matchedIds = new Set(
      sc.scenes.map((s) => s.matchedVideoId).filter(Boolean) as string[],
    );
    results.push({
      id: `sfs_script_${sc.id}`,
      name: folderName,
      groupLabel: 'Chiến dịch Kịch bản',
      description: sc.spreadsheetTitle
        ? `Thư mục dựng cho "${cleanTitle}" (từ sheet ${sc.spreadsheetTitle}).`
        : `Thư mục dựng riêng cho "${cleanTitle}" (${sc.scenes.length} cảnh).`,
      sceneCount: sc.scenes.length,
      scriptCount: 1,
      matchingLibraryVideos: matchedIds.size,
      existsInCategories: existingNames.has(key) || existingNames.has(rawKey),
    });
  });

  // 3. Nhóm B-roll & Nội dung tái sử dụng rút ra từ mô tả cảnh & lời thoại
  const pillarRules: Array<{
    id: string;
    name: string;
    description: string;
    keywords: string[];
  }> = [
    {
      id: 'broll_fabric',
      name: 'BRoll_Can_Chat_Lieu',
      description: 'Cảnh quay cận chất liệu vải, đường may, chi tiết bề mặt.',
      keywords: ['chất liệu', 'vải', 'đường may', 'cận cảnh', 'chi tiết', 'họa tiết', 'fabric', 'macro'],
    },
    {
      id: 'tryon_model',
      name: 'TryOn_Mau_Trang_Phuc',
      description: 'Cảnh người mẫu mặc thử, lên dáng, xoay người giới thiệu trang phục.',
      keywords: ['mặc thử', 'ướm', 'xoay', 'dáng', 'outfit', 'phối đồ', 'try-on', 'người mẫu'],
    },
    {
      id: 'accessories_360',
      name: 'Phu_Kien_San_Pham_360',
      description: 'Cảnh quay phụ kiện, giày dép, túi xách hoặc góc 360 độ sản phẩm.',
      keywords: ['phụ kiện', 'giày', 'sneaker', 'túi', '360', 'bàn xoay', 'trưng bày'],
    },
    {
      id: 'lookbook_outdoor',
      name: 'Lookbook_Ngoai_Troi_Campaign',
      description: 'Cảnh dạo phố, ngoại cảnh hoặc lookbook mở rộng cho chiến dịch.',
      keywords: ['ngoại cảnh', 'dạo phố', 'lookbook', 'campaign', 'chiến dịch', 'outdoor'],
    },
    {
      id: 'livestream_faq',
      name: 'Livestream_Tu_Van_FAQ',
      description: 'Đoạn MC tư vấn size, giải đáp thắc mắc hoặc tương tác trực tiếp.',
      keywords: ['tư vấn', 'giới thiệu', 'livestream', 'hỏi đáp', 'size', 'chốt đơn', 'bình luận'],
    },
    {
      id: 'promo_cta',
      name: 'Promotion_Uu_Dai_CTA',
      description: 'Đoạn báo giá ưu đãi, flash sale, voucher hoặc kêu gọi hành động (CTA).',
      keywords: ['ưu đãi', 'giảm giá', 'đồng giá', 'voucher', 'khuyến mãi', 'flash sale', '99k', 'mua ngay'],
    },
  ];

  for (const pillar of pillarRules) {
    let sceneCount = 0;
    const scriptIds = new Set<string>();
    for (const sc of scripts) {
      for (const scene of sc.scenes) {
        const blob = `${scene.visualShot} ${scene.dialogue} ${scene.hookText} ${scene.location}`.toLowerCase();
        if (pillar.keywords.some((kw) => blob.includes(kw))) {
          sceneCount += 1;
          scriptIds.add(sc.id);
        }
      }
    }
    if (sceneCount > 0 && !seenLower.has(pillar.name.toLowerCase())) {
      seenLower.add(pillar.name.toLowerCase());
      results.push({
        id: `sfs_pillar_${pillar.id}`,
        name: pillar.name,
        groupLabel: 'Nhóm cảnh & B-Roll',
        description: pillar.description,
        sceneCount,
        scriptCount: scriptIds.size,
        matchingLibraryVideos: countLibraryMatches(pillar.keywords),
        existsInCategories: existingNames.has(pillar.name.toLowerCase()),
      });
    }
  }

  return results;
}

export function buildFolderDistributionPlan(
  scripts: VideoScriptProject[],
  videos: VideoAsset[],
  includeMatchedScripts = true,
): UnusedOrganizationPlan {
  const validIds = new Set(videos.map((v) => v.id));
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

  const unused = videos.filter((v) => !usedIds.has(v.id));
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
    if (v.reviewStatus === 'needs_review') {
      return {
        folderName: 'Canh_Lech_Kich_Ban_Duyet_Chay',
        parentGroup: '02 · Cần duyệt chay ngoài (Lệch kịch bản)',
        reason: 'Clip có thoại/bối cảnh khác nhiều so với kịch bản (< ngưỡng khớp) hoặc cần người dựng kiểm tra tay.',
        reusableFor: 'Tách riêng để duyệt chay ngoài',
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
        reason: 'Clip quay sản phẩm/phụ kiện độc lập, dùng được cho video ads hoặc phối đồ kỳ sau.',
        reusableFor: 'Clip quảng cáo sản phẩm & phối đồ',
      };
    }
    if (
      mainCatLower.includes('livestream') ||
      mainCatLower.includes('tư vấn') ||
      primaryBlob.includes('livestream') ||
      primaryBlob.includes('bình luận') ||
      primaryBlob.includes('tư vấn') ||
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
        reason: 'Cảnh ngoại cảnh/campaign góc rộng dư — giữ làm intro hoặc recap bộ sưu tập.',
        reusableFor: 'Intro mở đầu & banner chiến dịch',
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
        reason: 'Cảnh macro cận vải & đường may — dùng làm B-roll chèn phủ giọng cho các clip sau.',
        reusableFor: 'B-Roll nhấn chất lượng sản phẩm',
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
        reason: 'Clip ưu đãi, voucher hoặc CTA chốt đơn dư — dùng ghép cuối video bán hàng.',
        reusableFor: 'CTA chốt đơn & clip quảng cáo khuyến mãi',
      };
    }
    const cleanMain = va.mainCategory.trim();
    if (cleanMain && !/^(chưa phân loại|unknown|uncategorized)$/i.test(cleanMain)) {
      return {
        folderName: cleanMain,
        parentGroup: '01 · Kho Dự phòng Tái sử dụng',
        reason: `Clip thuộc nhóm "${cleanMain}" chưa dùng hết trong đợt dựng này.`,
        reusableFor: `Tái sử dụng theo nhóm ${cleanMain}`,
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
