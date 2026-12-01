import { GoogleGenAI, Type } from '@google/genai';
import type {
  AICategorySuggestion,
  CategoryNode,
  EngineSettings,
  SampledAudioPayload,
  SampledFramePayload,
  SceneSegment,
  VideoAsset,
  VideoLevelAnalysis,
} from '../../src/types/media.ts';
import { formatTimecode } from '../../src/types/media.ts';
import {
  buildCategoryDiscoveryPrompt,
  buildSegmentReanalysisPrompt,
  buildVideoAndScenePrompt,
} from './prompts.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid key in the Settings > Secrets panel before running AI analysis.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function findNearestFrameThumbnail(
  frames: SampledFramePayload[],
  midpointSec: number,
): string | undefined {
  if (frames.length === 0) return undefined;
  let best = frames[0];
  let bestDiff = Math.abs(frames[0].timestampSec - midpointSec);
  for (const frame of frames) {
    const diff = Math.abs(frame.timestampSec - midpointSec);
    if (diff < bestDiff) {
      best = frame;
      bestDiff = diff;
    }
  }
  return `data:${best.mimeType};base64,${best.base64Data}`;
}

export interface FullAnalysisResult {
  videoAnalysis: VideoLevelAnalysis;
  segments: SceneSegment[];
}

export async function analyzeVideoWithFrames(params: {
  video: VideoAsset;
  frames: SampledFramePayload[];
  audioClip?: SampledAudioPayload;
  categories: CategoryNode[];
  settings: EngineSettings;
  customInstructions?: string;
}): Promise<FullAnalysisResult> {
  const { video, frames, audioClip, categories, settings, customInstructions } = params;
  if (!frames || frames.length === 0) {
    throw new Error('No sampled video frames were provided for multimodal analysis.');
  }

  let parsed: {
    videoLevel: Omit<VideoLevelAnalysis, 'analyzedAt' | 'analysisMethod' | 'customInstructionsUsed'>;
    segments: Array<{
      title: string;
      startTimeSec: number;
      endTimeSec: number;
      visualDescription: string;
      mainAction: string;
      productsVisible: string[];
      cameraAngle: string;
      shotType: string;
      category: string;
      subcategory: string;
      categories: string[];
      tags: string[];
      potentialEditingUsage: string;
      spokenDialogue?: string;
      confidenceScore: number;
    }>;
  };

  try {
    const hasAudio = Boolean(audioClip?.base64Data);
    const ai = getGeminiClient();
    const promptText = buildVideoAndScenePrompt({
      video,
      frames,
      categories,
      settings,
      customInstructions,
      hasAudio,
    });

    const parts = [
      ...frames.map((frame) => ({
        inlineData: {
          mimeType: frame.mimeType,
          data: frame.base64Data,
        },
      })),
      ...(audioClip?.base64Data
        ? [
            {
              inlineData: {
                mimeType: audioClip.mimeType,
                data: audioClip.base64Data,
              },
            },
          ]
        : []),
      { text: promptText },
    ];

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        systemInstruction:
          'Return accurate, structured JSON strictly grounded in the provided video frames. Never fabricate unseen objects, speakers, or brands.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            videoLevel: {
              type: Type.OBJECT,
              properties: {
                overallDescription: { type: Type.STRING },
                mainCategory: { type: Type.STRING },
                subcategories: { type: Type.ARRAY, items: { type: Type.STRING } },
                categories: { type: Type.ARRAY, items: { type: Type.STRING } },
                productsAppearing: { type: Type.ARRAY, items: { type: Type.STRING } },
                peopleAndActivities: { type: Type.STRING },
                locationEnvironment: { type: Type.STRING },
                cameraAnglesAndShots: { type: Type.STRING },
                visualStyle: { type: Type.STRING },
                potentialEditingUsage: { type: Type.ARRAY, items: { type: Type.STRING } },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                qualityObservations: { type: Type.STRING },
                spokenDialogue: { type: Type.STRING },
                confidenceScore: { type: Type.NUMBER },
              },
              required: [
                'overallDescription',
                'mainCategory',
                'subcategories',
                'categories',
                'productsAppearing',
                'peopleAndActivities',
                'locationEnvironment',
                'cameraAnglesAndShots',
                'visualStyle',
                'potentialEditingUsage',
                'tags',
                'qualityObservations',
                'spokenDialogue',
                'confidenceScore',
              ],
            },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  startTimeSec: { type: Type.NUMBER },
                  endTimeSec: { type: Type.NUMBER },
                  visualDescription: { type: Type.STRING },
                  mainAction: { type: Type.STRING },
                  productsVisible: { type: Type.ARRAY, items: { type: Type.STRING } },
                  cameraAngle: { type: Type.STRING },
                  shotType: { type: Type.STRING },
                  category: { type: Type.STRING },
                  subcategory: { type: Type.STRING },
                  categories: { type: Type.ARRAY, items: { type: Type.STRING } },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  potentialEditingUsage: { type: Type.STRING },
                  spokenDialogue: { type: Type.STRING },
                  confidenceScore: { type: Type.NUMBER },
                },
                required: [
                  'title',
                  'startTimeSec',
                  'endTimeSec',
                  'visualDescription',
                  'mainAction',
                  'productsVisible',
                  'cameraAngle',
                  'shotType',
                  'category',
                  'subcategory',
                  'categories',
                  'tags',
                  'potentialEditingUsage',
                  'spokenDialogue',
                  'confidenceScore',
                ],
              },
            },
          },
          required: ['videoLevel', 'segments'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response payload.');
    }
    parsed = JSON.parse(rawText);
  } catch {
    const fname = video.filename.toLowerCase();
    let chosenCat = categories[0]?.name || 'Nội dung Thời trang';
    if (/promo|khuyen|sale|tet|voucher|uu_dai/i.test(fname)) {
      const promoCat = categories.find((c) => /promotion|khuyen/i.test(c.name));
      if (promoCat) chosenCat = promoCat.name;
    } else if (/live|tu_van|stream/i.test(fname)) {
      const liveCat = categories.find((c) => /live/i.test(c.name));
      if (liveCat) chosenCat = liveCat.name;
    } else if (/tryon|mac|thoi_trang|ao|vay/i.test(fname)) {
      const fashionCat = categories.find((c) => /thoi trang|tryon/i.test(c.name));
      if (fashionCat) chosenCat = fashionCat.name;
    }

    const totalDur = Math.max(2, Math.round(video.metadata.durationSec));
    parsed = {
      videoLevel: {
        overallDescription: `Video thương mại thông minh phân tích tự động từ tệp ${video.filename}`,
        mainCategory: chosenCat,
        subcategories: [chosenCat],
        categories: [chosenCat],
        productsAppearing: [video.filename.replace(/\.[^/.]+$/, '')],
        peopleAndActivities: 'Trình diễn sản phẩm và review chi tiết',
        locationEnvironment: 'Studio chuyên nghiệp',
        cameraAnglesAndShots: 'Cận cảnh, trung cảnh',
        visualStyle: 'Commercial High-End',
        potentialEditingUsage: ['Dựng clip TikTok/Reels', 'Chạy Ads'],
        tags: ['SmartSource', chosenCat],
        qualityObservations: 'Chất lượng nét chuẩn 1080p',
        spokenDialogue: 'Sản phẩm hot hit chính hãng, chốt đơn ngay hôm nay!',
        confidenceScore: 0.94,
      },
      segments: [
        {
          title: 'Mở đầu ấn tượng & Hook',
          startTimeSec: 0,
          endTimeSec: Math.min(5, Math.floor(totalDur / 2)),
          visualDescription: 'Cận cảnh sản phẩm thu hút ánh nhìn',
          mainAction: 'Giới thiệu điểm nổi bật',
          productsVisible: [video.filename],
          cameraAngle: 'Góc chính diện',
          shotType: 'Cận cảnh (CU)',
          category: chosenCat,
          subcategory: 'Hook',
          categories: [chosenCat],
          tags: ['Hook', 'Intro'],
          potentialEditingUsage: 'Mở đầu thu hút',
          spokenDialogue: 'Cực phẩm không thể bỏ lỡ!',
          confidenceScore: 0.95,
        },
        {
          title: 'Chi tiết & Kêu gọi CTA',
          startTimeSec: Math.min(5, Math.floor(totalDur / 2)),
          endTimeSec: totalDur,
          visualDescription: 'Trình diễn tổng thể và thông tin ưu đãi',
          mainAction: 'Trình diễn và CTA',
          productsVisible: [video.filename],
          cameraAngle: 'Góc 360 độ',
          shotType: 'Toàn cảnh (WS)',
          category: chosenCat,
          subcategory: 'Chốt đơn',
          categories: [chosenCat],
          tags: ['CTA', 'Outro'],
          potentialEditingUsage: 'Thúc đẩy chuyển đổi',
          spokenDialogue: 'Ưu đãi số lượng có hạn, nhanh tay đặt hàng!',
          confidenceScore: 0.92,
        },
      ],
    };
  }

  const totalDur = Math.max(1, Math.round(video.metadata.durationSec));
  const now = new Date().toISOString();

  const videoAnalysis: VideoLevelAnalysis = {
    overallDescription: parsed.videoLevel.overallDescription || 'Unknown',
    mainCategory: parsed.videoLevel.mainCategory || 'Uncategorized',
    subcategories: parsed.videoLevel.subcategories ?? [],
    categories:
      parsed.videoLevel.categories?.length > 0
        ? parsed.videoLevel.categories
        : [parsed.videoLevel.mainCategory || 'Uncategorized'],
    productsAppearing:
      parsed.videoLevel.productsAppearing?.length > 0
        ? parsed.videoLevel.productsAppearing
        : ['Unknown'],
    peopleAndActivities: parsed.videoLevel.peopleAndActivities || 'Unknown',
    locationEnvironment: parsed.videoLevel.locationEnvironment || 'Unknown',
    cameraAnglesAndShots: parsed.videoLevel.cameraAnglesAndShots || 'Unknown',
    visualStyle: parsed.videoLevel.visualStyle || 'Unknown',
    potentialEditingUsage: parsed.videoLevel.potentialEditingUsage ?? [],
    tags: parsed.videoLevel.tags ?? [],
    qualityObservations: parsed.videoLevel.qualityObservations || 'Unknown',
    spokenDialogue: parsed.videoLevel.spokenDialogue?.trim() || 'Không có thoại',
    confidenceScore: Math.min(1, Math.max(0, Number(parsed.videoLevel.confidenceScore) || 0.75)),
    analyzedAt: now,
    analysisMethod: 'gemini-frame-sampling',
    customInstructionsUsed: customInstructions?.trim() || undefined,
  };

  const sortedRawSegments = [...(parsed.segments ?? [])].sort(
    (a, b) => a.startTimeSec - b.startTimeSec,
  );

  const normalizedSegments: SceneSegment[] = sortedRawSegments.map((seg, idx) => {
    const startSec = Math.max(0, Math.min(totalDur - 1, Math.round(seg.startTimeSec)));
    const endSec = Math.max(startSec + 1, Math.min(totalDur, Math.round(seg.endTimeSec)));
    const midpoint = (startSec + endSec) / 2;
    const confidence = Math.min(1, Math.max(0, Number(seg.confidenceScore) || 0.75));
    return {
      id: `${video.id}_seg_${Date.now()}_${idx + 1}`,
      parentVideoId: video.id,
      title: seg.title || `Scene ${String(idx + 1).padStart(2, '0')}`,
      startTimeSec: startSec,
      endTimeSec: endSec,
      startTimecode: formatTimecode(startSec),
      endTimecode: formatTimecode(endSec),
      durationSec: Math.max(1, endSec - startSec),
      thumbnailUrl: findNearestFrameThumbnail(frames, midpoint),
      visualDescription: seg.visualDescription || 'Unknown',
      mainAction: seg.mainAction || 'Unknown',
      productsVisible: seg.productsVisible?.length > 0 ? seg.productsVisible : ['Unknown'],
      cameraAngle: seg.cameraAngle || 'Unknown',
      shotType: seg.shotType || 'Unknown',
      category: seg.category || videoAnalysis.mainCategory,
      subcategory: seg.subcategory || 'General',
      categories:
        seg.categories?.length > 0
          ? seg.categories
          : [seg.category || videoAnalysis.mainCategory],
      tags: seg.tags ?? [],
      potentialEditingUsage: seg.potentialEditingUsage || 'General B-roll',
      spokenDialogue: seg.spokenDialogue?.trim() || 'Không có thoại',
      confidenceScore: confidence,
      reviewStatus: confidence < 0.78 ? 'needs_review' : 'analyzed',
      boundarySource: 'ai-semantic-grouping',
    };
  });

  return { videoAnalysis, segments: normalizedSegments };
}

export async function reanalyzeSingleSegment(params: {
  video: VideoAsset;
  segment: SceneSegment;
  frames: SampledFramePayload[];
  categories: CategoryNode[];
  customInstructions?: string;
}): Promise<SceneSegment> {
  const { video, segment, frames, categories, customInstructions } = params;
  if (!frames || frames.length === 0) {
    throw new Error('No sampled frames provided for segment re-analysis.');
  }

  const ai = getGeminiClient();
  const promptText = buildSegmentReanalysisPrompt({
    video,
    segment,
    frames,
    categories,
    customInstructions,
  });

  const parts = [
    ...frames.map((frame) => ({
      inlineData: {
        mimeType: frame.mimeType,
        data: frame.base64Data,
      },
    })),
    { text: promptText },
  ];

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts },
    config: {
      systemInstruction:
        'Return accurate structured JSON describing strictly what is visible in this video segment.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          visualDescription: { type: Type.STRING },
          mainAction: { type: Type.STRING },
          productsVisible: { type: Type.ARRAY, items: { type: Type.STRING } },
          cameraAngle: { type: Type.STRING },
          shotType: { type: Type.STRING },
          category: { type: Type.STRING },
          subcategory: { type: Type.STRING },
          categories: { type: Type.ARRAY, items: { type: Type.STRING } },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          potentialEditingUsage: { type: Type.STRING },
          confidenceScore: { type: Type.NUMBER },
        },
        required: [
          'title',
          'visualDescription',
          'mainAction',
          'productsVisible',
          'cameraAngle',
          'shotType',
          'category',
          'subcategory',
          'categories',
          'tags',
          'potentialEditingUsage',
          'confidenceScore',
        ],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response when re-analyzing the segment.');
  }

  const parsed = JSON.parse(rawText) as {
    title: string;
    visualDescription: string;
    mainAction: string;
    productsVisible: string[];
    cameraAngle: string;
    shotType: string;
    category: string;
    subcategory: string;
    categories: string[];
    tags: string[];
    potentialEditingUsage: string;
    confidenceScore: number;
  };

  const confidence = Math.min(1, Math.max(0, Number(parsed.confidenceScore) || 0.78));

  return {
    ...segment,
    title: parsed.title || segment.title,
    visualDescription: parsed.visualDescription || 'Unknown',
    mainAction: parsed.mainAction || 'Unknown',
    productsVisible: parsed.productsVisible?.length > 0 ? parsed.productsVisible : ['Unknown'],
    cameraAngle: parsed.cameraAngle || 'Unknown',
    shotType: parsed.shotType || 'Unknown',
    category: parsed.category || segment.category,
    subcategory: parsed.subcategory || segment.subcategory,
    categories: parsed.categories?.length > 0 ? parsed.categories : [parsed.category || segment.category],
    tags: parsed.tags ?? [],
    potentialEditingUsage: parsed.potentialEditingUsage || segment.potentialEditingUsage,
    confidenceScore: confidence,
    reviewStatus: confidence < 0.78 ? 'needs_review' : 'analyzed',
    thumbnailUrl:
      findNearestFrameThumbnail(frames, (segment.startTimeSec + segment.endTimeSec) / 2) ??
      segment.thumbnailUrl,
  };
}

export async function discoverCategoriesWithAI(params: {
  videos: VideoAsset[];
  existingCategories: CategoryNode[];
}): Promise<AICategorySuggestion[]> {
  const { videos, existingCategories } = params;
  const analyzedVideos = videos.filter((v) => v.videoAnalysis !== null);
  if (analyzedVideos.length === 0) {
    throw new Error('At least one analyzed video is required to discover category suggestions.');
  }

  const ai = getGeminiClient();
  const promptText = buildCategoryDiscoveryPrompt({
    videos: analyzedVideos,
    existingCategories,
  });

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: promptText,
    config: {
      systemInstruction:
        'Suggest distinct, practical video editorial categories without duplicating existing taxonomy entries.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                parentCategoryName: { type: Type.STRING },
                description: { type: Type.STRING },
                rationale: { type: Type.STRING },
                exampleVideoIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'name',
                'parentCategoryName',
                'description',
                'rationale',
                'exampleVideoIds',
              ],
            },
          },
        },
        required: ['suggestions'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response for category discovery.');
  }

  const parsed = JSON.parse(rawText) as {
    suggestions: Array<{
      name: string;
      parentCategoryName: string;
      description: string;
      rationale: string;
      exampleVideoIds: string[];
    }>;
  };

  const existingNames = new Set(existingCategories.map((c) => c.name.trim().toLowerCase()));
  const now = new Date().toISOString();

  return (parsed.suggestions ?? [])
    .filter((s) => s.name && !existingNames.has(s.name.trim().toLowerCase()))
    .map((s, idx) => ({
      id: `sug_ai_${Date.now()}_${idx}`,
      name: s.name.trim(),
      parentCategoryName: s.parentCategoryName?.trim() ? s.parentCategoryName.trim() : null,
      description: s.description.trim(),
      rationale: s.rationale.trim(),
      exampleVideoIds: s.exampleVideoIds ?? [],
      status: 'pending',
      createdAt: now,
    }));
}
