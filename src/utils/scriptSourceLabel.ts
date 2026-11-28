import type { VideoScriptProject } from '../types/media';

const SIMULATED_SHEET_NAME_MAP: Record<string, string> = {
  'demo-buoi-quay-01-lookbook-thu-dong': 'Sheet Buổi quay 01 — Lookbook Trench Coat',
  'demo-buoi-quay-02-livestream-blazer': 'Sheet Buổi quay 02 — Livestream Blazer Linen',
  'demo-buoi-quay-03-review-chat-lieu': 'Sheet Buổi quay 03 — Review Cận Chất Liệu',
  'demo-buoi-quay-04-sneaker-phu-kien': 'Sheet Buổi quay 04 — Sneaker Da Trắng 360',
  'demo-buoi-quay-05-phoi-do-5-cong-thuc': 'Sheet Buổi quay 05 — 5 Công thức Phối đồ',
  'demo-1-link-5-kich-ban-gop': 'Sheet Tổng hợp 5 Kịch bản (1 Link)',
};

const FALLBACK_SOURCE_TYPE_NAMES: Record<VideoScriptProject['sourceType'], string> = {
  'google-sheet-link': 'Sheet Google / Drive',
  'pasted-table': 'Bảng dán trực tiếp',
  'csv-upload': 'Tệp CSV / TSV tải lên',
  'sample-template': 'Kịch bản mẫu hệ thống',
};

export function formatScriptGroupSheetName(
  sourceUrl: string | undefined,
  sourceType: VideoScriptProject['sourceType'],
): string {
  const cleanUrl = (sourceUrl ?? '').trim();
  if (!cleanUrl) {
    return FALLBACK_SOURCE_TYPE_NAMES[sourceType];
  }

  const sheetMatch = cleanUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const driveFileMatch = cleanUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  const openIdMatch = cleanUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  const fileId = sheetMatch?.[1] ?? driveFileMatch?.[1] ?? openIdMatch?.[1];

  if (fileId && SIMULATED_SHEET_NAME_MAP[fileId]) {
    return SIMULATED_SHEET_NAME_MAP[fileId];
  }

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
