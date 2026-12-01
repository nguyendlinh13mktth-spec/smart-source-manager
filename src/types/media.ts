export type ReviewStatus =
  | 'pending_analysis'
  | 'analyzed'
  | 'needs_review'
  | 'approved'
  | 'rejected';

export type AssetOrigin = 'uploaded' | 'sample';

export type BoundarySource =
  | 'ai-semantic-grouping'
  | 'manual-edit'
  | 'interval-candidate'
  | 'sample-catalog';

export interface VideoMetadata {
  width: number;
  height: number;
  fps: number | null;
  fpsSource: 'browser-estimated' | 'ffprobe' | 'sample' | 'unknown';
  sizeBytes: number;
  durationSec: number;
  mimeType: string;
}

export interface VideoLevelAnalysis {
  overallDescription: string;
  mainCategory: string;
  subcategories: string[];
  categories: string[];
  productsAppearing: string[];
  peopleAndActivities: string;
  locationEnvironment: string;
  cameraAnglesAndShots: string;
  visualStyle: string;
  potentialEditingUsage: string[];
  tags: string[];
  qualityObservations: string;
  spokenDialogue?: string;
  confidenceScore: number;
  analyzedAt: string;
  analysisMethod: 'gemini-frame-sampling' | 'sample-catalog';
  customInstructionsUsed?: string;
}

export interface SceneSegment {
  id: string;
  parentVideoId: string;
  title: string;
  startTimeSec: number;
  endTimeSec: number;
  startTimecode: string;
  endTimecode: string;
  durationSec: number;
  thumbnailUrl?: string;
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
  reviewStatus: ReviewStatus;
  boundarySource: BoundarySource;
  notes?: string;
}

export interface VideoAsset {
  id: string;
  filename: string;
  relativePath?: string;
  localDiskPath?: string;
  accessMode?: 'uploaded' | 'browser-folder-link' | 'local-disk-path';
  origin: AssetOrigin;
  uploadedAt: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  metadata: VideoMetadata;
  reviewStatus: ReviewStatus;
  videoAnalysis: VideoLevelAnalysis | null;
  segments: SceneSegment[];
  analysisError?: string | null;
  isScaleArchive?: boolean;
}

export interface CategoryNode {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  createdAt: string;
}

export interface AICategorySuggestion {
  id: string;
  name: string;
  parentCategoryName: string | null;
  description: string;
  rationale: string;
  exampleVideoIds: string[];
  status: 'pending' | 'accepted' | 'dismissed';
  createdAt: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  action: string;
  targetTitle: string;
  targetId: string;
  origin: AssetOrigin;
  details: string;
}

export interface EngineSettings {
  defaultSampleIntervalSec: number;
  maxFramesPerVideo: number;
  batchConcurrency: number;
  fastBatchMode?: boolean;
  customClassificationInstructions: string;
  preferStrictUnknownFallback: boolean;
  matchingMode?: 'dialogue_flexible' | 'visual_only';
  dialogueMatchThreshold?: number;
  runtimeMode: 'ai-studio-browser-demo' | 'windows-local-hybrid';
  localWatchDirectory: string;
}

export type BatchJobStatus =
  | 'queued'
  | 'extracting'
  | 'ai_analyzing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BatchJobItem {
  videoId: string;
  filename: string;
  thumbnailUrl?: string;
  status: BatchJobStatus;
  error?: string;
  segmentsCount: number;
  targetFolders: string[];
}

export interface SystemCapabilities {
  runtimeMode: 'ai-studio-browser-demo' | 'windows-local-hybrid';
  demoMode: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  ffmpegAvailable: boolean;
  pythonWorkerAvailable: boolean;
  cudaNvdecAvailable: boolean;
  storageDriver: string;
  videoProcessingAdapter: string;
  serverPlatform?: string;
  serverHostname?: string;
  supportsLocalDiskScan?: boolean;
  notes: string[];
}

export interface SampledFramePayload {
  timestampSec: number;
  timecode: string;
  mimeType: 'image/jpeg';
  base64Data: string;
}

export interface SampledAudioPayload {
  mimeType: 'audio/wav';
  base64Data: string;
  durationSec: number;
}

export interface SearchResultSegment {
  segment: SceneSegment;
  videoId: string;
  videoFilename: string;
  videoOrigin: AssetOrigin;
  videoDurationSec: number;
  videoThumbnailUrl?: string;
  matchReason: string;
}

export interface ScriptSceneRow {
  id: string;
  sceneNumber: string;
  location: string;
  character: string;
  dialogue: string;
  visualShot: string;
  hookText: string;
  timeRange: string;
  durationTargetSec: number;
  refCode: string;
  matchedVideoId?: string;
  matchedSegmentId?: string;
  matchConfidence?: number;
  matchReason?: string;
  needsManualReview?: boolean;
  matchDeviationNote?: string;
  alternativeMatches?: Array<{
    videoId: string;
    segmentId?: string;
    score: number;
    reason: string;
  }>;
  editorNote?: string;
  confirmedForEdit?: boolean;
  manualApproved?: boolean;
}

export interface GoogleSheetTabInfo {
  gid: string;
  name: string;
  isPromotion: boolean;
}

export interface SheetTabInspectionResult {
  fileId: string;
  spreadsheetTitle?: string;
  urlGid?: string;
  tabs: GoogleSheetTabInfo[];
  promotionTabs: GoogleSheetTabInfo[];
}

export interface VideoScriptProject {
  id: string;
  title: string;
  approvalStatus: string;
  sourceType: 'google-sheet-link' | 'pasted-table' | 'csv-upload' | 'sample-template';
  sourceUrl?: string;
  sheetTabName?: string;
  spreadsheetTitle?: string;
  createdAt: string;
  updatedAt: string;
  scenes: ScriptSceneRow[];
}

export interface UnusedFolderBucket {
  id: string;
  folderName: string;
  parentGroup: string;
  reason: string;
  reusableFor: string;
  videoIds: string[];
}

export interface UnusedOrganizationPlan {
  scriptId: string;
  scriptIds?: string[];
  includeMatchedScripts?: boolean;
  generatedAt: string;
  method: 'gemini-ai' | 'smart-rules';
  totalUnusedCount: number;
  buckets: UnusedFolderBucket[];
}

export interface BatchLinkImportItemResult {
  url: string;
  ok: boolean;
  importedCount: number;
  titles: string[];
  error?: string;
  needsTabSelection?: boolean;
  spreadsheetTitle?: string;
  tabs?: GoogleSheetTabInfo[];
  promotionTabs?: GoogleSheetTabInfo[];
}

export interface LibrarySummaryStats {
  totalVideos: number;
  uploadedVideos: number;
  sampleVideos: number;
  analyzedVideos: number;
  pendingAnalysisVideos: number;
  needsReviewVideos: number;
  approvedVideos: number;
  rejectedVideos: number;
  totalSegments: number;
  approvedSegments: number;
  categoryCounts: Array<{
    categoryName: string;
    videoCount: number;
    segmentCount: number;
  }>;
}

export interface BootstrapResponse {
  videos: VideoAsset[];
  categories: CategoryNode[];
  suggestions: AICategorySuggestion[];
  activity: ActivityLogEntry[];
  settings: EngineSettings;
  capabilities: SystemCapabilities;
  scripts?: VideoScriptProject[];
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function parseTimecodeToSec(tc: string): number | null {
  const trimmed = tc.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
