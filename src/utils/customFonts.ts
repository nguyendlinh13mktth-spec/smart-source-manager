export interface CustomFontEntry {
  slot: 'display' | 'body';
  originalName: string;
  filename: string;
  url: string;
  uploadedAt: string;
}

export interface CustomFontsConfig {
  display: CustomFontEntry | null;
  body: CustomFontEntry | null;
}

function inferFontFormat(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.woff')) return 'woff';
  if (lower.endsWith('.ttf')) return 'truetype';
  return 'opentype';
}

export function applyCustomFonts(fonts: CustomFontsConfig): void {
  if (typeof document === 'undefined') return;

  const rules: string[] = [];
  if (fonts.display?.url) {
    const fmt = inferFontFormat(fonts.display.filename);
    rules.push(`
@font-face {
  font-family: 'CustomDisplayFont';
  src: url('${fonts.display.url}') format('${fmt}');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}`);
  }

  if (fonts.body?.url) {
    const fmt = inferFontFormat(fonts.body.filename);
    rules.push(`
@font-face {
  font-family: 'CustomBodyFont';
  src: url('${fonts.body.url}') format('${fmt}');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}`);
  }

  let styleEl = document.getElementById('ssm-custom-fonts') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'ssm-custom-fonts';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = rules.join('\n');
}
