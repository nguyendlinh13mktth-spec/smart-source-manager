import type { SceneSegment, ScriptSceneRow, VideoAsset, VideoScriptProject } from '../types/media';
import { formatTimecode } from '../types/media';

export type FolderLinkMode = 'hardlink_0mb' | 'copy_standalone';

export interface EditPackageSceneEntry {
  order: number;
  scene: ScriptSceneRow;
  video: VideoAsset;
  segment?: SceneSegment;
  sourcePathWindows: string;
  numberedClipFilename: string;
  inSec: number;
  outSec: number;
  clipDurationSec: number;
}

export interface EditPackageSummary {
  script: VideoScriptProject;
  entries: EditPackageSceneEntry[];
  missingScenes: ScriptSceneRow[];
  uniqueVideoCount: number;
  totalEstimatedSourceBytes: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function csvEscape(value: string | number | boolean | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sanitizeAsciiSlug(input: string, maxLen = 48): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return (normalized || 'clip').slice(0, maxLen);
}

function splitExt(filename: string): { base: string; ext: string } {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0) return { base: filename, ext: '.mp4' };
  return { base: filename.slice(0, idx), ext: filename.slice(idx) };
}

function joinWindowsPath(root: string, sub: string): string {
  const cleanRoot = root.trim().replace(/\//g, '\\').replace(/\\+$/, '');
  const cleanSub = sub.trim().replace(/\//g, '\\').replace(/^\\+/, '');
  if (!cleanRoot) return cleanSub;
  if (!cleanSub) return cleanRoot;
  return `${cleanRoot}\\${cleanSub}`;
}

export function resolveWindowsSourcePath(video: VideoAsset, windowsRootDir?: string): string {
  if (video.localDiskPath && video.localDiskPath.trim()) {
    return video.localDiskPath.trim().replace(/\//g, '\\');
  }
  const rel = (video.relativePath || video.filename).replace(/\//g, '\\').replace(/^\\+/, '');
  if (windowsRootDir && windowsRootDir.trim()) {
    return joinWindowsPath(windowsRootDir, rel);
  }
  return rel;
}

function toFcp7PathUrl(winPath: string): string {
  const forward = winPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const encoded = forward
    .split('/')
    .map((part, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join('/');
  return `file://localhost/${encoded}`;
}

export function buildEditPackageSummary(
  script: VideoScriptProject,
  videos: VideoAsset[],
  windowsRootDir?: string,
): EditPackageSummary {
  const videoMap = new Map(videos.map((v) => [v.id, v]));
  const entries: EditPackageSceneEntry[] = [];
  const missingScenes: ScriptSceneRow[] = [];
  const uniqueVideos = new Map<string, VideoAsset>();

  script.scenes.forEach((scene, index) => {
    const video = scene.matchedVideoId ? videoMap.get(scene.matchedVideoId) : undefined;
    if (!video) {
      missingScenes.push(scene);
      return;
    }

    uniqueVideos.set(video.id, video);
    const segment = scene.matchedSegmentId
      ? video.segments.find((s) => s.id === scene.matchedSegmentId)
      : undefined;

    const totalDur = Math.max(1, video.metadata.durationSec || 5);
    const inSec = segment ? Math.max(0, Math.min(segment.startTimeSec, totalDur - 0.1)) : 0;
    const outSec = segment
      ? Math.max(inSec + 0.2, Math.min(segment.endTimeSec, totalDur))
      : totalDur;

    const order = index + 1;
    const orderStr = String(order).padStart(2, '0');
    const sceneLabel = sanitizeAsciiSlug(`Canh${scene.sceneNumber || order}`, 16);
    const { base, ext } = splitExt(video.filename);
    const cleanBase = sanitizeAsciiSlug(base, 36);
    const numberedClipFilename = `${orderStr}_${sceneLabel}_${cleanBase}${ext}`;

    entries.push({
      order,
      scene,
      video,
      segment,
      sourcePathWindows: resolveWindowsSourcePath(video, windowsRootDir),
      numberedClipFilename,
      inSec,
      outSec,
      clipDurationSec: Math.max(0.2, outSec - inSec),
    });
  });

  const totalEstimatedSourceBytes = Array.from(uniqueVideos.values()).reduce(
    (sum, v) => sum + (v.metadata.sizeBytes || 0),
    0,
  );

  return {
    script,
    entries,
    missingScenes,
    uniqueVideoCount: uniqueVideos.size,
    totalEstimatedSourceBytes,
  };
}

/**
 * Tạo file FCP7 XML (xmeml v4) chuẩn để mở trực tiếp trong Adobe Premiere Pro & DaVinci Resolve.
 * Hoàn toàn không gọi AI (0 token) và chỉ nặng vài KB.
 */
export function generateFcp7Xml(summary: EditPackageSummary): string {
  const firstVideo = summary.entries[0]?.video;
  const fps = Math.max(24, Math.round(firstVideo?.metadata.fps || 30));
  const width = firstVideo?.metadata.width || 1080;
  const height = firstVideo?.metadata.height || 1920;

  let cursorFrame = 0;
  const definedFileIds = new Set<string>();
  const videoClipItemsXml: string[] = [];
  const audioClipItemsXml: string[] = [];
  const sequenceMarkersXml: string[] = [];

  summary.entries.forEach((entry, idx) => {
    const fileDurationFrames = Math.max(
      1,
      Math.round(Math.max(entry.video.metadata.durationSec || 5, entry.outSec) * fps),
    );
    const inFrame = Math.max(0, Math.round(entry.inSec * fps));
    const outFrame = Math.max(inFrame + 1, Math.round(entry.outSec * fps));
    const spanFrames = outFrame - inFrame;
    const startFrame = cursorFrame;
    const endFrame = cursorFrame + spanFrames;
    cursorFrame = endFrame;

    const fileId = `file_${sanitizeAsciiSlug(entry.video.id, 32)}`;
    const firstFileDef = !definedFileIds.has(fileId);
    definedFileIds.add(fileId);

    const clipName = escapeXml(
      `Canh ${entry.scene.sceneNumber} - ${entry.video.filename}`,
    );
    const fileBlock = firstFileDef
      ? `
          <file id="${escapeXml(fileId)}">
            <name>${escapeXml(entry.video.filename)}</name>
            <pathurl>${escapeXml(toFcp7PathUrl(entry.sourcePathWindows))}</pathurl>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <duration>${fileDurationFrames}</duration>
            <media>
              <video>
                <samplecharacteristics>
                  <width>${entry.video.metadata.width || width}</width>
                  <height>${entry.video.metadata.height || height}</height>
                </samplecharacteristics>
              </video>
              <audio>
                <samplecharacteristics>
                  <depth>16</depth>
                  <samplerate>48000</samplerate>
                </samplecharacteristics>
                <channelcount>2</channelcount>
              </audio>
            </media>
          </file>`
      : `<file id="${escapeXml(fileId)}"/>`;

    const videoItemId = `clipitem_v_${idx + 1}`;
    const audioItemId = `clipitem_a_${idx + 1}`;

    videoClipItemsXml.push(`
        <clipitem id="${videoItemId}">
          <name>${clipName}</name>
          <duration>${fileDurationFrames}</duration>
          <rate>
            <timebase>${fps}</timebase>
            <ntsc>FALSE</ntsc>
          </rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          <enabled>TRUE</enabled>
          ${fileBlock}
          <link>
            <linkclipref>${videoItemId}</linkclipref>
            <mediatype>video</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
          </link>
          <link>
            <linkclipref>${audioItemId}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
          </link>
        </clipitem>`);

    audioClipItemsXml.push(`
        <clipitem id="${audioItemId}">
          <name>${clipName}</name>
          <duration>${fileDurationFrames}</duration>
          <rate>
            <timebase>${fps}</timebase>
            <ntsc>FALSE</ntsc>
          </rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          <enabled>TRUE</enabled>
          <file id="${escapeXml(fileId)}"/>
          <sourcetrack>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
          </sourcetrack>
        </clipitem>`);

    const markerCommentParts = [
      entry.scene.location ? `Boi canh: ${entry.scene.location}` : '',
      entry.scene.visualShot ? `Canh quay: ${entry.scene.visualShot}` : '',
      entry.scene.dialogue ? `Loi thoai: ${entry.scene.dialogue}` : '',
      entry.scene.hookText ? `Hook: ${entry.scene.hookText}` : '',
      entry.scene.editorNote ? `Ghi chu: ${entry.scene.editorNote}` : '',
    ].filter(Boolean);

    sequenceMarkersXml.push(`
      <marker>
        <name>${escapeXml(`Canh ${entry.scene.sceneNumber}${entry.scene.refCode ? ` (${entry.scene.refCode})` : ''}`)}</name>
        <comment>${escapeXml(markerCommentParts.join(' | '))}</comment>
        <in>${startFrame}</in>
        <out>-1</out>
      </marker>`);
  });

  const seqDuration = Math.max(1, cursorFrame);
  const seqName = escapeXml(summary.script.title || 'SmartSource_Timeline');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="seq_${escapeXml(sanitizeAsciiSlug(summary.script.id, 24))}">
    <name>${seqName}</name>
    <duration>${seqDuration}</duration>
    <rate>
      <timebase>${fps}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <timecode>
      <rate>
        <timebase>${fps}</timebase>
        <ntsc>FALSE</ntsc>
      </rate>
      <string>00:00:00:00</string>
      <frame>0</frame>
      <displayformat>NDF</displayformat>
    </timecode>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <width>${width}</width>
            <height>${height}</height>
            <pixelaspectratio>square</pixelaspectratio>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
          </samplecharacteristics>
        </format>
        <track>${videoClipItemsXml.join('')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
      </video>
      <audio>
        <track>${audioClipItemsXml.join('')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
      </audio>
    </media>${sequenceMarkersXml.join('')}
  </sequence>
</xmeml>
`;
}

/**
 * Tạo script .BAT cho Windows để tạo thư mục riêng chứa các clip theo đúng thứ tự Cảnh 1 -> 2 -> 3.
 * Mặc định dùng NTFS Hardlink (mklink /H): tốn 0 MB dung lượng thêm khi cùng ổ đĩa,
 * vẫn được CapCut / Premiere / DaVinci nhận như file video thật và KHÔNG đụng vào file gốc.
 */
export function generateWindowsFolderBat(
  summary: EditPackageSummary,
  options: {
    mode: FolderLinkMode;
    windowsRootDir?: string;
    targetFolderName?: string;
  },
): string {
  const folderSlug =
    options.targetFolderName ||
    `Source_${sanitizeAsciiSlug(summary.script.title, 32)}`;
  const rootHint = (options.windowsRootDir || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
  const forceCopy = options.mode === 'copy_standalone';

  const lines: string[] = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal EnableDelayedExpansion',
    `set "TARGET_DIR=%~dp0${folderSlug}"`,
    'if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"',
    '',
    'echo ================================================================',
    `echo  SMART SOURCE MANAGER - TAO THU MUC SOURCE RIENG (${forceCopy ? 'COPY DOC LAP' : 'HARDLINK 0 MB'})`,
    `echo  Thu muc dich: "%TARGET_DIR%"`,
    'echo  Luu y: File video goc se duoc giu nguyen 100%%, khong bi sua hay xoa.',
    'echo ================================================================',
    'echo.',
    `set "ROOT_HINT=${rootHint}"`,
    'set "ASKED_ROOT=0"',
    'set /a OK_COUNT=0',
    'set /a MISS_COUNT=0',
    '',
  ];

  // Ghi danh sách thứ tự cắt cảnh vào file text ngay trong thư mục đích
  lines.push(`(`);
  lines.push(`  echo BANG THU TU CAT CANH - ${sanitizeAsciiSlug(summary.script.title, 60)}`);
  lines.push(`  echo ================================================================`);
  for (const entry of summary.entries) {
    const tc = entry.segment
      ? `[${entry.segment.startTimecode} - ${entry.segment.endTimecode}]`
      : `[00:00 - ${formatTimecode(entry.clipDurationSec)}]`;
    const note = entry.scene.editorNote ? ` | Ghi chu: ${entry.scene.editorNote}` : '';
    lines.push(
      `  echo ${entry.numberedClipFilename}  ^|  Canh ${entry.scene.sceneNumber} ${tc}${note}`,
    );
  }
  lines.push(`) > "%TARGET_DIR%\\00_ThuTu_CatCanh.txt"`);
  lines.push('');

  for (const entry of summary.entries) {
    const rawPath = entry.video.localDiskPath
      ? entry.video.localDiskPath.trim().replace(/\//g, '\\')
      : '';
    const relPath = (entry.video.relativePath || entry.video.filename)
      .replace(/\//g, '\\')
      .replace(/^\\+/, '');
    const fileOnly = entry.video.filename;

    lines.push(`call :LINK_OR_COPY "${rawPath}" "${relPath}" "${fileOnly}" "${entry.numberedClipFilename}"`);
  }

  lines.push('');
  lines.push('echo.');
  lines.push('echo ================================================================');
  lines.push('echo  HOAN TAT: Da xu ly !OK_COUNT! clip vao thu muc:');
  lines.push('echo  "%TARGET_DIR%"');
  lines.push('if !MISS_COUNT! GTR 0 echo  Canh bao: !MISS_COUNT! clip chua tim thay dung duong dan.');
  lines.push('echo  Mo CapCut, boi den toan bo file 01_, 02_... trong thu muc tren va keo vao Timeline.');
  lines.push('echo ================================================================');
  lines.push('start "" "%TARGET_DIR%"');
  lines.push('pause');
  lines.push('exit /b 0');
  lines.push('');
  lines.push(':LINK_OR_COPY');
  lines.push('set "ABS_PATH=%~1"');
  lines.push('set "REL_PATH=%~2"');
  lines.push('set "FILE_ONLY=%~3"');
  lines.push('set "OUT_NAME=%~4"');
  lines.push('set "SRC="');
  lines.push('');
  lines.push('if not "%ABS_PATH%"=="" if exist "%ABS_PATH%" set "SRC=%ABS_PATH%"');
  lines.push('if "%SRC%"=="" if not "%ROOT_HINT%"=="" if exist "%ROOT_HINT%\\%REL_PATH%" set "SRC=%ROOT_HINT%\\%REL_PATH%"');
  lines.push('if "%SRC%"=="" if not "%ROOT_HINT%"=="" if exist "%ROOT_HINT%\\%FILE_ONLY%" set "SRC=%ROOT_HINT%\\%FILE_ONLY%"');
  lines.push('if "%SRC%"=="" if exist "%~dp0%REL_PATH%" set "SRC=%~dp0%REL_PATH%"');
  lines.push('if "%SRC%"=="" if exist "%~dp0%FILE_ONLY%" set "SRC=%~dp0%FILE_ONLY%"');
  lines.push('');
  lines.push('if "%SRC%"=="" if "%ASKED_ROOT%"=="0" (');
  lines.push('  set "ASKED_ROOT=1"');
  lines.push('  echo Khong thay file video nam canh file .bat.');
  lines.push('  set /p "ROOT_HINT=Nhap duong dan thu muc chua video goc tren may (VD: D:\\SourceQuay): "');
  lines.push('  set "ROOT_HINT=!ROOT_HINT:"=!"');
  lines.push('  if not "!ROOT_HINT!"=="" if exist "!ROOT_HINT!\\%REL_PATH%" set "SRC=!ROOT_HINT!\\%REL_PATH%"');
  lines.push('  if "!SRC!"=="" if not "!ROOT_HINT!"=="" if exist "!ROOT_HINT!\\%FILE_ONLY%" set "SRC=!ROOT_HINT!\\%FILE_ONLY%"');
  lines.push(')');
  lines.push('');
  lines.push('if "%SRC%"=="" (');
  lines.push('  echo [BO QUA] Khong tim thay: %FILE_ONLY%');
  lines.push('  set /a MISS_COUNT+=1');
  lines.push('  exit /b 0');
  lines.push(')');
  lines.push('');
  lines.push('set "DST=%TARGET_DIR%\\%OUT_NAME%"');
  lines.push('if exist "%DST%" del /f /q "%DST%" >nul 2>&1');
  if (forceCopy) {
    lines.push('copy /Y "%SRC%" "%DST%" >nul');
    lines.push('if errorlevel 1 (');
    lines.push('  echo [LOI] Khong copy duoc: %OUT_NAME%');
    lines.push('  set /a MISS_COUNT+=1');
    lines.push(') else (');
    lines.push('  echo [COPY] %OUT_NAME%');
    lines.push('  set /a OK_COUNT+=1');
    lines.push(')');
  } else {
    lines.push('mklink /H "%DST%" "%SRC%" >nul 2>&1');
    lines.push('if errorlevel 1 (');
    lines.push('  copy /Y "%SRC%" "%DST%" >nul');
    lines.push('  if errorlevel 1 (');
    lines.push('    echo [LOI] Khong lien ket duoc: %OUT_NAME%');
    lines.push('    set /a MISS_COUNT+=1');
    lines.push('  ) else (');
    lines.push('    echo [COPY - Khac o dia] %OUT_NAME%');
    lines.push('    set /a OK_COUNT+=1');
    lines.push('  )');
    lines.push(') else (');
    lines.push('  echo [0 MB - Hardlink] %OUT_NAME%');
    lines.push('  set /a OK_COUNT+=1');
    lines.push(')');
  }
  lines.push('exit /b 0');
  lines.push('');

  return lines.join('\r\n');
}

export function generateCutListCsv(
  script: VideoScriptProject,
  videos: VideoAsset[],
): string {
  const videoMap = new Map(videos.map((v) => [v.id, v]));
  const headers = [
    'Cảnh',
    'Thời gian',
    'Địa điểm',
    'Nhân vật',
    'Ref',
    'Cảnh quay',
    'Lời thoại',
    'HOOK TEXT VIDEO',
    'Tệp Source đề xuất',
    'Thư mục / Đường dẫn nguồn',
    'Phân cảnh dùng',
    'Đoạn cắt (Timecode)',
    'Độ khớp',
    'Trạng thái Edit',
    'Ghi chú Editor',
  ];

  const rows = script.scenes.map((scene) => {
    const vid = scene.matchedVideoId ? videoMap.get(scene.matchedVideoId) : undefined;
    const seg =
      vid && scene.matchedSegmentId
        ? vid.segments.find((s) => s.id === scene.matchedSegmentId)
        : undefined;
    return [
      scene.sceneNumber,
      scene.timeRange,
      scene.location,
      scene.character,
      scene.refCode,
      scene.visualShot,
      scene.dialogue,
      scene.hookText,
      vid?.filename ?? 'Chưa chọn',
      vid?.localDiskPath || vid?.relativePath || vid?.videoAnalysis?.mainCategory || '',
      seg?.title ?? (vid ? 'Dùng cả clip gốc' : ''),
      seg ? `${seg.startTimecode} - ${seg.endTimecode}` : '',
      typeof scene.matchConfidence === 'number' ? `${Math.round(scene.matchConfidence * 100)}%` : '',
      scene.confirmedForEdit ? 'Đã chốt' : 'Chờ chốt',
      scene.editorNote ?? '',
    ]
      .map(csvEscape)
      .join(',');
  });

  return '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\r\n');
}

export function generateReadmeTxt(
  summary: EditPackageSummary,
  mode: FolderLinkMode,
): string {
  return [
    `GOI DUNG VIDEO - ${summary.script.title}`,
    `Tao boi Smart Source Manager (0 Token AI · Toi uu dung luong may)`,
    `So canh da co source: ${summary.entries.length}/${summary.script.scenes.length}`,
    '',
    '1. DUNG PREMIERE PRO HOAC DAVINCI RESOLVE:',
    '   - Mo Premiere Pro / DaVinci Resolve -> File -> Import -> chon file "01_Timeline_Premiere_DaVinci.xml".',
    '   - Timeline da xep san dung thu tu Canh 1 -> 2 -> 3 kem diem cat In/Out va Marker ghi chu.',
    '   - Neu phan mem bao Relink Media, chi can tro 1 lan toi thu muc chua video goc tren may.',
    '',
    '2. DUNG CAPCUT (HOAC TAO THU MUC SOURCE RIENG CHO DU AN):',
    '   - Giai nen goi ZIP nay (nen dat chung o dia voi video goc, VD: cung o D:\\ de ton 0 MB dung luong).',
    '   - Bam dup chuot vao file "02_Tao_Folder_CapCut_0MB.bat".',
    mode === 'hardlink_0mb'
      ? '   - Script dung NTFS Hardlink (mklink /H): tao thu muc moi voi cac clip da danh so 01_Canh1_..., 02_Canh2_... ma TON 0 MB DUNG LUONG THEM (khi cung o dia) va KHONG XOA / SUA FILE GOC.'
      : '   - Script dang o che do Copy doc lap: tao ban sao cac clip da danh so 01_Canh1_..., 02_Canh2_... sang thu muc moi de tien chep qua o khac/USB.',
    '   - Mo CapCut -> keo ca thu muc moi tao (hoac boi den toan bo file 01_, 02_...) vao Timeline la tu dung thu tu kich ban.',
    '',
    '3. BANG TRA CUU CHI TIET:',
    '   - Mo "03_Bang_Cat_Canh_CutList.csv" bang Excel / Google Sheets de xem loi thoai, Hook Text va doan giay can cat.',
    '',
  ].join('\r\n');
}

// Pure-TypeScript PKZIP STORE (method 0) builder — không cần cài thư viện ngoài
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createStoreZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression method 0 (STORE)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [...localParts, ...centralParts, eocd].map(
    (u8) => u8.buffer as ArrayBuffer,
  );
  return new Blob(blobParts, { type: 'application/zip' });
}

export function triggerTextOrBlobDownload(
  filename: string,
  payload: string | Blob,
  mimeType = 'text/plain;charset=utf-8;',
): void {
  const blob =
    payload instanceof Blob ? payload : new Blob([payload], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
