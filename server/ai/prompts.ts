import type {
  CategoryNode,
  EngineSettings,
  SampledFramePayload,
  SceneSegment,
  VideoAsset,
} from '../../src/types/media.ts';

function formatCategoryHierarchy(categories: CategoryNode[]): string {
  const roots = categories.filter((c) => !c.parentId);
  if (roots.length === 0) return 'No user-defined categories configured yet.';

  return roots
    .map((root) => {
      const children = categories.filter((c) => c.parentId === root.id);
      const childText =
        children.length > 0
          ? children.map((ch) => `    - ${ch.name}: ${ch.description}`).join('\n')
          : '    (no subcategories)';
      return `- ${root.name}: ${root.description}\n${childText}`;
    })
    .join('\n');
}

export function buildVideoAndScenePrompt(params: {
  video: VideoAsset;
  frames: SampledFramePayload[];
  categories: CategoryNode[];
  settings: EngineSettings;
  customInstructions?: string;
  hasAudio?: boolean;
}): string {
  const { video, frames, categories, settings, customInstructions, hasAudio = false } = params;
  const frameTimeline = frames
    .map((f, idx) => `Frame ${idx + 1}: timestamp=${f.timecode} (${f.timestampSec.toFixed(1)}s)`)
    .join('\n');
  const isDialogueMode = settings.matchingMode !== 'visual_only';

  const userDirective =
    customInstructions?.trim() || settings.customClassificationInstructions.trim();

  return `You are an expert Media Asset Management (MAM) video analyst for Smart Source Manager.
Analyze the provided video metadata and chronologically ordered representative frames extracted from the source video.

VIDEO METADATA:
- Filename: ${video.filename}
- Duration: ${video.metadata.durationSec.toFixed(1)} seconds
- Resolution: ${video.metadata.width}x${video.metadata.height}
- Sampled Frames Provided: ${frames.length}
- Audio Track Attached: ${hasAudio ? 'YES (listen carefully to extract spoken Vietnamese/English dialogue)' : 'NO (no spoken audio track detected or silent)'}
${frameTimeline}

USER-DEFINED CATEGORY TAXONOMY:
${formatCategoryHierarchy(categories)}

CUSTOM CLASSIFICATION INSTRUCTIONS:
${userDirective || 'None specified.'}

STRICT ANALYTICAL RULES:
1. Distinguish actual visual/audio evidence from assumptions. If an attribute (such as location or specific product brand) cannot be observed, return "Unknown". For spokenDialogue, transcribe or summarize the actual spoken words heard in the attached audio track; if no audio is attached or no speech is heard, return "Không có thoại". NEVER invent spoken dialogue.
2. Perform TWO-LEVEL CLASSIFICATION:
   - Level 1 (Video-Level): Summarize the entire video, assign mainCategory, subcategories, categories, productsAppearing, peopleAndActivities, locationEnvironment, cameraAnglesAndShots, visualStyle, potentialEditingUsage, tags, qualityObservations, spokenDialogue (concise summary/transcript of speech heard in the video, or "Không có thoại"), and confidenceScore (0.0 to 1.0).
   - Level 2 (Scene-Level): Group the video into meaningful semantic segments across [0, ${Math.max(1, Math.round(video.metadata.durationSec))}] seconds, including spokenDialogue for each segment ("Không có thoại" if silent).
3. SCENE GROUPING RULES (CRITICAL):
   - Do NOT assume every fixed frame interval is a new scene.
   - ${isDialogueMode ? 'DIALOGUE-FIRST SEGMENTATION ACTIVE: Split segments primarily at natural spoken-sentence / talking-point / topic transitions when speech is present, OR when the visual activity, shot composition, or editorial purpose changes meaningfully.' : 'Merge consecutive frames that depict essentially the same activity, subject, and shot purpose into a single continuous segment, splitting only when activity, shot composition, or editorial purpose changes meaningfully.'}
   - Avoid excessive micro-segments; aim for clean editorial segments that cover the full video timeline accurately without gaps or overlaps.
   - Every segment's startTimeSec must be >= 0, endTimeSec <= ${Math.max(1, Math.round(video.metadata.durationSec))}, and startTimeSec < endTimeSec.
4. Use categories from the user-defined taxonomy whenever they fit. If a shot clearly needs a descriptive category not yet in the taxonomy, still provide the best fitting user category as mainCategory/category and note specific descriptors in tags.
5. Write all human-readable descriptive values (overallDescription, title, visualDescription, mainAction, peopleAndActivities, locationEnvironment, cameraAnglesAndShots, visualStyle, potentialEditingUsage, qualityObservations, spokenDialogue, tags) in natural, professional Vietnamese, while keeping JSON keys exact and returning "Unknown" (or "Không có thoại" for dialogue) when evidence is absent.`;
}

export function buildSegmentReanalysisPrompt(params: {
  video: VideoAsset;
  segment: SceneSegment;
  frames: SampledFramePayload[];
  categories: CategoryNode[];
  customInstructions?: string;
}): string {
  const { video, segment, frames, categories, customInstructions } = params;
  const frameList = frames
    .map((f, idx) => `Frame ${idx + 1}: ${f.timecode} (${f.timestampSec.toFixed(1)}s)`)
    .join('\n');

  return `Re-analyze a single video segment from "${video.filename}" covering ${segment.startTimecode} to ${segment.endTimecode} (${segment.durationSec.toFixed(1)}s).

SAMPLED FRAMES IN THIS SEGMENT:
${frameList}

USER-DEFINED TAXONOMY:
${formatCategoryHierarchy(categories)}

CUSTOM INSTRUCTIONS:
${customInstructions?.trim() || 'Refine visual description, main action, products visible, camera angle, shot type, category/subcategory, tags, and potential editing usage.'}

RULES:
- Base everything strictly on visible evidence in the sampled frames.
- Return "Unknown" for any field that cannot be visually determined.
- Write all human-readable descriptive fields in natural, professional Vietnamese and prefer category names from the USER-DEFINED TAXONOMY.
- Provide an accurate confidenceScore between 0.0 and 1.0.`;
}

export function buildCategoryDiscoveryPrompt(params: {
  videos: VideoAsset[];
  existingCategories: CategoryNode[];
}): string {
  const { videos, existingCategories } = params;
  const existingList = existingCategories
    .map((c) => `- ${c.name}${c.parentId ? ' (subcategory)' : ' (root)'}: ${c.description}`)
    .join('\n');

  const analyzedSummaries = videos
    .filter((v) => v.videoAnalysis)
    .slice(0, 25)
    .map((v) => {
      const segSummaries = v.segments
        .slice(0, 6)
        .map(
          (s) =>
            `  * [${s.startTimecode}-${s.endTimecode}] ${s.category}/${s.subcategory}: ${s.mainAction} (tags: ${s.tags.join(', ')})`,
        )
        .join('\n');
      return `Video ${v.id} (${v.filename}): ${v.videoAnalysis?.overallDescription}\n  Tags: ${v.videoAnalysis?.tags.join(', ')}\n${segSummaries}`;
    })
    .join('\n\n');

  return `You are a taxonomy architect for Smart Source Manager.
Review the analyzed video and segment summaries below alongside the user's EXISTING category hierarchy.
Identify 2 to 4 recurring visual, production, or editorial patterns that are NOT cleanly represented as dedicated categories or subcategories yet.

EXISTING USER CATEGORIES (DO NOT DUPLICATE THESE):
${existingList}

ANALYZED LIBRARY:
${analyzedSummaries}

RULES:
1. Suggest genuinely useful, distinct categories or subcategories in Vietnamese for video editors searching footage (for example: "Cận cảnh Chất liệu", "Bàn xoay Studio 360°", "Mở hộp & Trải nghiệm", "Tư vấn Size & Phom dáng", or deeper subcategories under root trees that have no subcategories yet like "Promotion").
2. Never suggest a name that already exists in the user's taxonomy.
3. Include parentCategoryName (matching an existing root category such as "Promotion" if it should be a deeper subcategory, or empty string if top-level), clear Vietnamese description, Vietnamese rationale grounded in the analyzed videos, and matching exampleVideoIds.`;
}
