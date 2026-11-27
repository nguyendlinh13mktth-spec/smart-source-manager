import type {
  CategoryNode,
  LibrarySummaryStats,
  ReviewStatus,
  SearchResultSegment,
  VideoAsset,
} from '../types/media';

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending_analysis: 'Chờ phân tích',
  analyzed: 'Đã phân tích',
  needs_review: 'Cần duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
};

export function computeLibraryStats(
  videos: VideoAsset[],
  categories: CategoryNode[],
): LibrarySummaryStats {
  let uploadedVideos = 0;
  let sampleVideos = 0;
  let analyzedVideos = 0;
  let pendingAnalysisVideos = 0;
  let needsReviewVideos = 0;
  let approvedVideos = 0;
  let rejectedVideos = 0;
  let totalSegments = 0;
  let approvedSegments = 0;

  const catVideoMap = new Map<string, Set<string>>();
  const catSegMap = new Map<string, number>();

  for (const c of categories) {
    catVideoMap.set(c.name, new Set());
    catSegMap.set(c.name, 0);
  }

  for (const v of videos) {
    if (v.origin === 'uploaded') uploadedVideos += 1;
    else sampleVideos += 1;

    if (v.videoAnalysis) analyzedVideos += 1;
    if (v.reviewStatus === 'pending_analysis') pendingAnalysisVideos += 1;
    if (v.reviewStatus === 'needs_review') needsReviewVideos += 1;
    if (v.reviewStatus === 'approved') approvedVideos += 1;
    if (v.reviewStatus === 'rejected') rejectedVideos += 1;

    if (v.videoAnalysis) {
      const allCats = new Set([
        v.videoAnalysis.mainCategory,
        ...v.videoAnalysis.categories,
        ...v.videoAnalysis.subcategories,
      ]);
      for (const name of allCats) {
        if (!name) continue;
        if (!catVideoMap.has(name)) catVideoMap.set(name, new Set());
        catVideoMap.get(name)!.add(v.id);
      }
    }

    for (const seg of v.segments) {
      totalSegments += 1;
      if (seg.reviewStatus === 'approved') approvedSegments += 1;
      const segCats = new Set([seg.category, seg.subcategory, ...seg.categories]);
      for (const name of segCats) {
        if (!name) continue;
        catSegMap.set(name, (catSegMap.get(name) ?? 0) + 1);
      }
    }
  }

  const categoryCounts = Array.from(
    new Set([...catVideoMap.keys(), ...catSegMap.keys()]),
  )
    .map((categoryName) => ({
      categoryName,
      videoCount: catVideoMap.get(categoryName)?.size ?? 0,
      segmentCount: catSegMap.get(categoryName) ?? 0,
    }))
    .sort((a, b) => b.videoCount + b.segmentCount - (a.videoCount + a.segmentCount));

  return {
    totalVideos: videos.length,
    uploadedVideos,
    sampleVideos,
    analyzedVideos,
    pendingAnalysisVideos,
    needsReviewVideos,
    approvedVideos,
    rejectedVideos,
    totalSegments,
    approvedSegments,
    categoryCounts,
  };
}

const STOP_WORDS = new Set([
  'find',
  'all',
  'segments',
  'segment',
  'clips',
  'clip',
  'footage',
  'videos',
  'video',
  'showing',
  'where',
  'with',
  'the',
  'and',
  'for',
  'that',
  'suitable',
  'into',
  'from',
  'a',
  'an',
  'to',
  'in',
  'of',
  'on',
  'tìm',
  'các',
  'đoạn',
  'phân',
  'cảnh',
  'có',
  'những',
  'của',
  'cho',
  'với',
  'trong',
  'là',
  'để',
  'khi',
  'đang',
]);

const VI_EN_SYNONYMS: Record<string, string[]> = {
  xoay: ['turning', 'turn', '360', 'turntable'],
  mẫu: ['model'],
  vải: ['fabric', 'wool', 'linen', 'textile'],
  cận: ['close-up', 'macro'],
  chi: ['detail'],
  tiết: ['detail'],
  giới: ['introduces', 'introduction'],
  thiệu: ['introduces', 'introduction'],
  dẫn: ['presenter', 'host'],
  sản: ['product'],
  phẩm: ['product'],
  trưng: ['showcase'],
  bày: ['showcase'],
  trang: ['outfit'],
  phục: ['outfit'],
  thử: ['try-on', 'tries'],
  giày: ['sneaker', 'footwear'],
  áo: ['blazer', 'coat', 'trench', 'jacket'],
  ngoài: ['outdoor'],
  trời: ['outdoor'],
  bình: ['comments'],
  luận: ['comments'],
};

export function tokenizeSearchQuery(query: string): string[][] {
  const rawTokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));

  return rawTokens.map((token) => {
    const synonyms = VI_EN_SYNONYMS[token] ?? [];
    return [token, ...synonyms];
  });
}

export function searchSegmentsAcrossLibrary(params: {
  videos: VideoAsset[];
  query: string;
  categoryFilter?: string;
  statusFilter?: ReviewStatus | 'all';
  originFilter?: 'all' | 'uploaded' | 'sample';
  shotTypeFilter?: string;
}): SearchResultSegment[] {
  const {
    videos,
    query,
    categoryFilter = 'all',
    statusFilter = 'all',
    originFilter = 'all',
    shotTypeFilter = 'all',
  } = params;

  const tokenGroups = tokenizeSearchQuery(query);
  const results: Array<SearchResultSegment & { score: number }> = [];

  for (const video of videos) {
    if (originFilter !== 'all' && video.origin !== originFilter) continue;

    for (const seg of video.segments) {
      if (statusFilter !== 'all' && seg.reviewStatus !== statusFilter) continue;

      if (categoryFilter !== 'all') {
        const matchesCat =
          seg.category.toLowerCase() === categoryFilter.toLowerCase() ||
          seg.subcategory.toLowerCase() === categoryFilter.toLowerCase() ||
          seg.categories.some((c) => c.toLowerCase() === categoryFilter.toLowerCase());
        if (!matchesCat) continue;
      }

      if (
        shotTypeFilter !== 'all' &&
        !seg.shotType.toLowerCase().includes(shotTypeFilter.toLowerCase())
      ) {
        continue;
      }

      if (tokenGroups.length === 0) {
        results.push({
          segment: seg,
          videoId: video.id,
          videoFilename: video.filename,
          videoOrigin: video.origin,
          videoDurationSec: video.metadata.durationSec,
          videoThumbnailUrl: seg.thumbnailUrl || video.thumbnailUrl,
          matchReason: 'Khớp bộ lọc phân cảnh',
          score: 1,
        });
        continue;
      }

      const haystack = [
        video.filename,
        video.videoAnalysis?.overallDescription ?? '',
        seg.title,
        seg.visualDescription,
        seg.mainAction,
        seg.category,
        seg.subcategory,
        seg.categories.join(' '),
        seg.productsVisible.join(' '),
        seg.cameraAngle,
        seg.shotType,
        seg.tags.join(' '),
        seg.potentialEditingUsage,
      ]
        .join(' ')
        .toLowerCase();

      let matchedCount = 0;
      const matchedTerms: string[] = [];
      for (const variants of tokenGroups) {
        const hit = variants.find((term) => haystack.includes(term));
        if (hit) {
          matchedCount += 1;
          matchedTerms.push(variants[0]);
        }
      }

      if (matchedCount > 0) {
        results.push({
          segment: seg,
          videoId: video.id,
          videoFilename: video.filename,
          videoOrigin: video.origin,
          videoDurationSec: video.metadata.durationSec,
          videoThumbnailUrl: seg.thumbnailUrl || video.thumbnailUrl,
          matchReason: `Khớp: ${matchedTerms.join(', ')}`,
          score: matchedCount / tokenGroups.length,
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || b.segment.confidenceScore - a.segment.confidenceScore)
    .map(({ score: _score, ...rest }) => rest);
}
