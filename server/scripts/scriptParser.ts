import type {
  GoogleSheetTabInfo,
  ScriptSceneRow,
  SheetTabInspectionResult,
  VideoScriptProject,
} from '../../src/types/media.ts';

function normalizeHeader(cell: string): string {
  return cell
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPromotionTabName(name: string): boolean {
  const norm = normalizeHeader(name);
  // Bắt cả tên tiếng Anh (Promotion, Promo_T12) lẫn tiếng Việt (Khuyến mãi, KM Tết)
  return /promotion|\bpromos?\b|promo[_\-\d]|khuyen ?mai|\bkm\b/.test(norm);
}

function decodeJsStringLiteral(raw: string): string {
  try {
    const jsonFriendly = raw.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1');
    return JSON.parse(`"${jsonFriendly}"`) as string;
  } catch {
    return raw
      .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\\//g, '/')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export class SheetTabSelectionRequiredError extends Error {
  readonly inspection: SheetTabInspectionResult;

  constructor(message: string, inspection: SheetTabInspectionResult) {
    super(message);
    this.name = 'SheetTabSelectionRequiredError';
    this.inspection = inspection;
  }
}

export function extractGoogleSheetTarget(rawUrl: string): {
  fileId: string;
  gid?: string;
} | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const sheetMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const driveFileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  const openIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);

  const fileId = sheetMatch?.[1] ?? driveFileMatch?.[1] ?? openIdMatch?.[1];
  if (!fileId) return null;

  const gidMatch = trimmed.match(/[#?&]gid=([0-9]+)/);
  return { fileId, gid: gidMatch?.[1] };
}

export function withGoogleSheetGid(rawUrl: string, gid: string): string {
  const target = extractGoogleSheetTarget(rawUrl);
  if (!target) return rawUrl;
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    target.fileId,
  )}/edit?gid=${encodeURIComponent(gid)}#gid=${encodeURIComponent(gid)}`;
}

export async function listGoogleSheetTabsFromUrl(
  rawUrl: string,
): Promise<SheetTabInspectionResult> {
  const target = extractGoogleSheetTarget(rawUrl);
  if (!target) {
    throw new Error(
      'Link chưa đúng định dạng Google Sheets hoặc Google Drive. Hãy dán link dạng https://docs.google.com/spreadsheets/d/...',
    );
  }

  const htmlViewUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    target.fileId,
  )}/htmlview`;

  const res = await fetch(htmlViewUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; SmartSourceManager/1.0)',
    },
  });

  const html = await res.text();
  const redirectedToLogin =
    res.url.includes('accounts.google.com') ||
    /<title>[^<]*(Sign in|Đăng nhập)[^<]*<\/title>/i.test(html);

  if (!res.ok || redirectedToLogin) {
    throw new Error(
      'Không đọc được file vì Google Sheets đang ở chế độ riêng tư (hoặc không tồn tại). Hãy bật "Chia sẻ -> Bất kỳ ai có đường dẫn -> Người xem" rồi thử lại!',
    );
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
  const spreadsheetTitle = rawTitle
    .replace(/\s*-\s*Google\s+(Sheets|Trang tính)\s*$/i, '')
    .trim() || undefined;

  const seenGids = new Set<string>();
  const tabs: GoogleSheetTabInfo[] = [];

  const pushPattern = /items\.push\(\{name:\s*"((?:\\.|[^"\\])*)"[^}]*?gid:\s*"(\d+)"/g;
  let match: RegExpExecArray | null;
  while ((match = pushPattern.exec(html)) !== null) {
    const gid = match[2];
    if (seenGids.has(gid)) continue;
    seenGids.add(gid);
    const name = decodeJsStringLiteral(match[1]).trim() || `Tab #${gid}`;
    tabs.push({
      gid,
      name,
      isPromotion: isPromotionTabName(name),
    });
  }

  if (tabs.length === 0) {
    const fallbackPattern = /\{name:\s*"((?:\\.|[^"\\])*)"[^}]*?gid=(\d+)/g;
    while ((match = fallbackPattern.exec(html)) !== null) {
      const gid = match[2];
      if (seenGids.has(gid)) continue;
      seenGids.add(gid);
      const name = decodeJsStringLiteral(match[1]).trim() || `Tab #${gid}`;
      tabs.push({
        gid,
        name,
        isPromotion: isPromotionTabName(name),
      });
    }
  }

  if (tabs.length === 0 && target.gid) {
    tabs.push({
      gid: target.gid,
      name: `Tab #${target.gid}`,
      isPromotion: false,
    });
  }

  const promotionTabs = tabs.filter((t) => t.isPromotion);
  return {
    fileId: target.fileId,
    spreadsheetTitle,
    urlGid: target.gid,
    tabs,
    promotionTabs,
  };
}

export async function fetchGoogleSheetCsvFromUrl(
  rawUrl: string,
  overrideGid?: string,
): Promise<string> {
  const target = extractGoogleSheetTarget(rawUrl);
  if (!target) {
    throw new Error(
      'Link chưa đúng định dạng Google Sheets hoặc Google Drive. Hãy dán link dạng https://docs.google.com/spreadsheets/d/... hoặc https://drive.google.com/file/d/...',
    );
  }

  const effectiveGid = overrideGid ?? target.gid;
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    target.fileId,
  )}/export?format=csv${effectiveGid ? `&gid=${encodeURIComponent(effectiveGid)}` : ''}`;

  const res = await fetch(exportUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'SmartSourceManager/1.0',
    },
  });

  const text = await res.text();
  const contentType = res.headers.get('content-type') ?? '';
  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^\s*<!doctype\s+html|^\s*<html/i.test(text);

  if (!res.ok || looksLikeHtml) {
    throw new Error(
      'Không đọc được file vì Google Sheets/Drive đang ở chế độ riêng tư (hoặc thuộc mail khác chưa mở chia sẻ link). Hãy bật "Chia sẻ -> Bất kỳ ai có đường dẫn -> Người xem" trên Sheet đó rồi thử lại, HOẶC bôi đen copy bảng (Ctrl+C) dán thẳng sang tab "Dán bảng / Tải CSV" bên cạnh!',
    );
  }

  if (!text.trim()) {
    throw new Error('Bảng tính Google Sheets trả về nội dung trống.');
  }

  return text;
}

/**
 * Bộ tách CSV/TSV chuẩn RFC 4180 hỗ trợ ô chứa xuống dòng (multi-line quoted cells).
 */
export function parseDelimitedGrid(rawText: string): string[][] {
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Đoán dấu phân cách từ dòng đầu tiên (Google Sheets copy-paste dùng \t, export CSV dùng ,)
  const firstLine = clean.split('\n')[0] ?? '';
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const delimiter = tabCount >= Math.max(2, commaCount) ? '\t' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

export function parseDurationTargetSec(timeRange: string): number {
  const clean = timeRange.replace(/[–—]/g, '-').trim();
  // Dạng "0-3s" hoặc "15-19"
  const secMatch = clean.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*s?/i);
  if (secMatch) {
    const start = Number(secMatch[1]);
    const end = Number(secMatch[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      return Math.max(1, Math.round(end - start));
    }
  }
  // Dạng "00:05-00:12"
  const tcMatch = clean.match(/(\d+):(\d+)\s*-\s*(\d+):(\d+)/);
  if (tcMatch) {
    const start = Number(tcMatch[1]) * 60 + Number(tcMatch[2]);
    const end = Number(tcMatch[3]) * 60 + Number(tcMatch[4]);
    if (end > start) return end - start;
  }
  return 3;
}

interface ColumnMapping {
  location?: number;
  sceneNumber?: number;
  character?: number;
  dialogue?: number;
  visualShot?: number;
  hookText?: number;
  timeRange?: number;
  refCode?: number;
}

function detectHeaderRow(row: string[]): ColumnMapping | null {
  const norm = row.map(normalizeHeader);
  const mapping: ColumnMapping = {};
  let score = 0;

  norm.forEach((col, idx) => {
    if (!col) return;
    if (col.includes('dia diem') || col === 'boi canh' || col === 'location') {
      mapping.location = idx;
      score += 1;
    } else if (col === 'canh' || col === 'stt' || col === 'scene' || col === 'so canh') {
      mapping.sceneNumber = idx;
      score += 1;
    } else if (col.includes('nhan vat') || col.includes('character') || col.includes('dien vien')) {
      mapping.character = idx;
      score += 1;
    } else if (col.includes('loi thoai') || col.includes('thoai') || col.includes('dialogue') || col.includes('voice')) {
      mapping.dialogue = idx;
      score += 1;
    } else if (col.includes('canh quay') || col.includes('hanh dong') || col.includes('visual') || col.includes('mo ta')) {
      mapping.visualShot = idx;
      score += 1;
    } else if (col.includes('hook') || col.includes('text')) {
      mapping.hookText = idx;
      score += 1;
    } else if (col.includes('thoi gian') || col.includes('duration') || col.includes('time')) {
      mapping.timeRange = idx;
      score += 1;
    } else if (col === 'ref' || col.includes('ma sp') || col.includes('sku') || col.includes('reference')) {
      mapping.refCode = idx;
      score += 1;
    }
  });

  return score >= 3 ? mapping : null;
}

export function parseScriptBlocksFromGrid(params: {
  grid: string[][];
  sourceType: VideoScriptProject['sourceType'];
  sourceUrl?: string;
  fallbackTitle?: string;
  sheetTabName?: string;
  spreadsheetTitle?: string;
}): VideoScriptProject[] {
  const { grid, sourceType, sourceUrl, fallbackTitle, sheetTabName, spreadsheetTitle } = params;
  const now = new Date().toISOString();

  const headerPositions: Array<{ rowIdx: number; mapping: ColumnMapping }> = [];
  grid.forEach((row, rowIdx) => {
    const detected = detectHeaderRow(row);
    if (detected) {
      headerPositions.push({ rowIdx, mapping: detected });
    }
  });

  if (headerPositions.length === 0) {
    throw new Error(
      'Không nhận diện được các cột kịch bản (cần ít nhất 3 cột như: Địa điểm, Cảnh, Nhân vật, Lời thoại, Cảnh quay, HOOK TEXT VIDEO, Thời gian, Ref).',
    );
  }

  const projects: VideoScriptProject[] = [];

  headerPositions.forEach((hdr, blockIdx) => {
    const startDataIdx = hdr.rowIdx + 1;
    const nextHeaderIdx =
      blockIdx + 1 < headerPositions.length ? headerPositions[blockIdx + 1].rowIdx : grid.length;

    // Tìm dòng tiêu đề clip & trạng thái (như "CLIP PRO CONTENT 3 – Tết này mặc gì?" | "ĐÃ DUYỆT") ở 1-2 dòng ngay trên header
    let title = fallbackTitle || (sheetTabName ? `${sheetTabName} #${blockIdx + 1}` : `Kịch bản Video #${blockIdx + 1}`);
    let approvalStatus = 'CHỜ XẾP SOURCE';

    for (let lookback = Math.max(0, hdr.rowIdx - 2); lookback < hdr.rowIdx; lookback++) {
      const prevRow = grid[lookback] ?? [];
      const nonEmpty = prevRow.filter((c) => c.trim() !== '');
      if (nonEmpty.length === 0) continue;
      // Không lấy nhầm dòng data của block trước
      if (blockIdx > 0 && lookback <= headerPositions[blockIdx - 1].rowIdx) continue;

      const statusCell = nonEmpty.find((c) =>
        /da duyet|cho duyet|approved|pending|draft|nhap/i.test(normalizeHeader(c)),
      );
      if (statusCell) {
        approvalStatus = statusCell.trim();
      }
      const titleCell = nonEmpty.find(
        (c) => c !== statusCell && c.length > 4,
      );
      if (titleCell) {
        title = titleCell.replace(/\s*\n+\s*/g, ' – ').trim();
      }
    }

    // Chặn phần đuôi trước dòng tiêu đề của block tiếp theo
    let endDataIdx = nextHeaderIdx;
    if (blockIdx + 1 < headerPositions.length) {
      for (let k = Math.max(startDataIdx, nextHeaderIdx - 2); k < nextHeaderIdx; k++) {
        const candidate = (grid[k] ?? []).filter((c) => c.trim() !== '');
        if (
          candidate.some((c) => /clip|content|da duyet|cho duyet/i.test(normalizeHeader(c))) &&
          candidate.length <= 3
        ) {
          endDataIdx = k;
          break;
        }
      }
    }

    const m = hdr.mapping;
    const baseTitle = title;
    const baseStatus = approvalStatus;

    let currentTitle = baseTitle;
    let currentStatus = baseStatus;
    let currentScenes: ScriptSceneRow[] = [];
    let subBlockIndex = 0;
    let lastNumericScene = 0;

    const flushCurrentSubScript = () => {
      if (currentScenes.length === 0) return;
      projects.push({
        id: `script_${Date.now()}_${blockIdx}_${subBlockIndex}_${Math.random().toString(36).slice(2, 6)}`,
        title: currentTitle,
        approvalStatus: currentStatus,
        sourceType,
        sourceUrl,
        sheetTabName,
        spreadsheetTitle,
        createdAt: now,
        updatedAt: now,
        scenes: currentScenes,
      });
      subBlockIndex += 1;
      currentScenes = [];
      lastNumericScene = 0;
    };

    for (let r = startDataIdx; r < endDataIdx; r++) {
      const row = grid[r] ?? [];
      const nonEmptyCells = row.map((c) => c.trim()).filter(Boolean);
      if (nonEmptyCells.length === 0) continue;

      const get = (idx?: number) => (idx !== undefined ? (row[idx] ?? '').trim() : '');

      const rawLocation = get(m.location);
      const rawSceneNumber = get(m.sceneNumber);
      const rawCharacter = get(m.character);
      const rawDialogue = get(m.dialogue);
      const rawVisualShot = get(m.visualShot);
      const rawHookText = get(m.hookText);
      const rawTimeRange = get(m.timeRange);
      const rawRefCode = get(m.refCode);

      // Nhận diện dòng tiêu đề phân tách kịch bản mới nằm dưới cùng 1 dòng header (ví dụ: "CLIP 02 – ...", "Kịch bản 2", "ĐÃ DUYỆT")
      const looksLikeStatusOrBanner = nonEmptyCells.some((c) =>
        /^(clip|kich ban|kịch bản|video|bai|content|phan|tap)\b|da duyet|cho duyet|approved|pending/i.test(
          normalizeHeader(c),
        ),
      );
      const hasTimeDigits = /\d/.test(rawTimeRange);
      const parsedSceneInt = /^\d+$/.test(rawSceneNumber) ? Number(rawSceneNumber) : null;
      const isSparseNonSceneRow =
        nonEmptyCells.length <= 3 &&
        !hasTimeDigits &&
        parsedSceneInt === null &&
        (!rawDialogue || !rawVisualShot);

      if (currentScenes.length > 0 && isSparseNonSceneRow && (looksLikeStatusOrBanner || nonEmptyCells.length <= 2)) {
        flushCurrentSubScript();

        let nextTitle = `${baseTitle} – Kịch bản ${subBlockIndex + 1}`;
        let nextStatus = baseStatus;
        const statusCell = nonEmptyCells.find((c) =>
          /da duyet|cho duyet|approved|pending|draft|nhap/i.test(normalizeHeader(c)),
        );
        if (statusCell) nextStatus = statusCell;
        const titleCell = nonEmptyCells.find((c) => c !== statusCell && c.length > 3);
        if (titleCell) nextTitle = titleCell.replace(/\s*\n+\s*/g, ' – ').trim();

        currentTitle = nextTitle;
        currentStatus = nextStatus;
        continue;
      }

      if (!rawDialogue && !rawVisualShot && !rawLocation && !rawHookText) {
        continue;
      }

      // Nếu người dùng gộp nhiều kịch bản liên tiếp chỉ ngăn bằng số Cảnh quay lại "1"
      if (
        parsedSceneInt === 1 &&
        lastNumericScene >= 2 &&
        currentScenes.length >= 2
      ) {
        if (subBlockIndex === 0 && currentTitle === baseTitle) {
          currentTitle = `${baseTitle} (Phần 1)`;
        }
        flushCurrentSubScript();
        currentTitle = `${baseTitle} (Phần ${subBlockIndex + 1})`;
        currentStatus = baseStatus;
      }

      if (parsedSceneInt !== null) {
        lastNumericScene = parsedSceneInt;
      }

      const sceneNumber = rawSceneNumber || String(currentScenes.length + 1);
      currentScenes.push({
        id: `sc_${Date.now()}_${blockIdx}_${subBlockIndex}_${currentScenes.length + 1}_${Math.random().toString(36).slice(2, 5)}`,
        sceneNumber,
        location: rawLocation || 'Chưa rõ bối cảnh',
        character: rawCharacter || 'Chưa rõ',
        dialogue: rawDialogue,
        visualShot: rawVisualShot || rawDialogue,
        hookText: rawHookText,
        timeRange: rawTimeRange || '—',
        durationTargetSec: parseDurationTargetSec(rawTimeRange),
        refCode: rawRefCode,
      });
    }

    flushCurrentSubScript();
  });

  if (projects.length === 0) {
    throw new Error('Đã nhận diện bảng kịch bản nhưng chưa thấy dòng phân cảnh nào có nội dung.');
  }

  return projects;
}

export async function fetchAndParseGoogleSheetUrl(params: {
  rawUrl: string;
  selectedGids?: string[];
}): Promise<VideoScriptProject[]> {
  const { rawUrl, selectedGids } = params;
  const target = extractGoogleSheetTarget(rawUrl);
  if (!target) {
    throw new Error(
      'Link chưa đúng định dạng Google Sheets hoặc Google Drive. Hãy dán link dạng https://docs.google.com/spreadsheets/d/...',
    );
  }

  const cleanSelected = Array.from(
    new Set((selectedGids ?? []).map((g) => String(g).trim()).filter(Boolean)),
  );

  let inspection: SheetTabInspectionResult | null = null;
  try {
    inspection = await listGoogleSheetTabsFromUrl(rawUrl);
  } catch (err) {
    if (cleanSelected.length === 0 && !target.gid) {
      throw err;
    }
  }

  // Trường hợp 1: Người dùng đã chủ động chọn 1 hoặc nhiều tab cụ thể (bao gồm từ ô chọn Promotion)
  if (cleanSelected.length > 0) {
    const allParsed: VideoScriptProject[] = [];
    for (const gid of cleanSelected) {
      const tabInfo = inspection?.tabs.find((t) => t.gid === gid);
      const csvText = await fetchGoogleSheetCsvFromUrl(rawUrl, gid);
      const grid = parseDelimitedGrid(csvText);
      const parsed = parseScriptBlocksFromGrid({
        grid,
        sourceType: 'google-sheet-link',
        sourceUrl: withGoogleSheetGid(rawUrl, gid),
        sheetTabName: tabInfo?.name,
        spreadsheetTitle: inspection?.spreadsheetTitle,
        fallbackTitle: tabInfo?.name,
      });
      allParsed.push(...parsed);
    }
    return allParsed;
  }

  // Trường hợp 2: Link đã trỏ sẵn tới 1 tab cụ thể khác tab mặc định 0
  if (target.gid && target.gid !== '0') {
    const tabInfo = inspection?.tabs.find((t) => t.gid === target.gid);
    const csvText = await fetchGoogleSheetCsvFromUrl(rawUrl, target.gid);
    const grid = parseDelimitedGrid(csvText);
    return parseScriptBlocksFromGrid({
      grid,
      sourceType: 'google-sheet-link',
      sourceUrl: rawUrl.trim(),
      sheetTabName: tabInfo?.name,
      spreadsheetTitle: inspection?.spreadsheetTitle,
      fallbackTitle: tabInfo?.name,
    });
  }

  // Trường hợp 3: Link tổng (chưa chỉ định tab hoặc đang ở gid=0) -> Tự động tìm các tab tên Promotion
  if (inspection && inspection.promotionTabs.length === 1) {
    const promoTab = inspection.promotionTabs[0];
    const csvText = await fetchGoogleSheetCsvFromUrl(rawUrl, promoTab.gid);
    const grid = parseDelimitedGrid(csvText);
    return parseScriptBlocksFromGrid({
      grid,
      sourceType: 'google-sheet-link',
      sourceUrl: withGoogleSheetGid(rawUrl, promoTab.gid),
      sheetTabName: promoTab.name,
      spreadsheetTitle: inspection.spreadsheetTitle,
      fallbackTitle: promoTab.name,
    });
  }

  if (inspection && inspection.promotionTabs.length > 1) {
    throw new SheetTabSelectionRequiredError(
      `Tìm thấy ${inspection.promotionTabs.length} tab Promotion trong "${
        inspection.spreadsheetTitle || 'bảng tính'
      }". Vui lòng chọn tab Promotion bạn muốn ở ô lựa chọn bên dưới.`,
      inspection,
    );
  }

  // Không có tab Promotion -> thử đọc tab mặc định hoặc tab có bảng kịch bản
  const fallbackGid = target.gid || inspection?.tabs[0]?.gid;
  try {
    const tabInfo = inspection?.tabs.find((t) => t.gid === fallbackGid);
    const csvText = await fetchGoogleSheetCsvFromUrl(rawUrl, fallbackGid);
    const grid = parseDelimitedGrid(csvText);
    return parseScriptBlocksFromGrid({
      grid,
      sourceType: 'google-sheet-link',
      sourceUrl: fallbackGid ? withGoogleSheetGid(rawUrl, fallbackGid) : rawUrl.trim(),
      sheetTabName: tabInfo?.name,
      spreadsheetTitle: inspection?.spreadsheetTitle,
      fallbackTitle: tabInfo?.name,
    });
  } catch (err) {
    if (inspection && inspection.tabs.length > 1) {
      throw new SheetTabSelectionRequiredError(
        `Tab đầu tiên không phải bảng kịch bản (file có ${inspection.tabs.length} tab). Hãy chọn đúng tab chứa kịch bản ở ô bên dưới.`,
        inspection,
      );
    }
    throw err;
  }
}
