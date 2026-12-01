import type { VideoScriptProject } from '../types/media';

const FALLBACK_SOURCE_TYPE_NAMES: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Sheet Google / Drive',
  'pasted-table': 'Bảng dán trực tiếp',
  'csv-upload': 'Tệp CSV / TSV tải lên',
  'sample-template': 'Kịch bản nhập thủ công',
};

export function formatScriptGroupSheetName(
  sourceUrl: string | undefined,
  sourceType: VideoScriptProject['sourceType'],
  sheetTabName?: string,
  spreadsheetTitle?: string,
): string {
  const cleanUrl = (sourceUrl ?? '').trim();
  const cleanTab = (sheetTabName ?? '').trim();
  const cleanTitle = (spreadsheetTitle ?? '').trim();

  if (cleanTab && cleanTitle) {
    return `${cleanTitle} · Tab "${cleanTab}"`;
  }
  if (cleanTab) {
    return `Tab "${cleanTab}"`;
  }
  if (!cleanUrl) {
    return FALLBACK_SOURCE_TYPE_NAMES[sourceType];
  }

  const sheetMatch = cleanUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const driveFileMatch = cleanUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  const openIdMatch = cleanUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  const fileId = sheetMatch?.[1] ?? driveFileMatch?.[1] ?? openIdMatch?.[1];

  const gidMatch = cleanUrl.match(/[#?&]gid=([0-9]+)/);
  if (fileId) {
    const shortId = fileId.length > 10 ? `...${fileId.slice(-6)}` : fileId;
    const gidPart = gidMatch?.[1] && gidMatch[1] !== '0' ? ` · tab #${gidMatch[1]}` : '';
    return sheetMatch
      ? `Sheet Google (${shortId}${gidPart})`
      : `Tệp Drive (${shortId})`;
  }

  return FALLBACK_SOURCE_TYPE_NAMES[sourceType];
}
