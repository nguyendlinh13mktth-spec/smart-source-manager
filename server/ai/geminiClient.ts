import { GoogleGenAI } from '@google/genai';

/**
 * Cấu hình Gemini dùng chung cho mọi tác vụ AI phía server.
 * - Model mặc định: gemini-2.5-flash (hỗ trợ đa phương thức ảnh + audio + JSON schema).
 * - Có thể đổi bằng biến môi trường GEMINI_MODEL (ví dụ gemini-2.5-pro).
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export function getGeminiModel(): string {
  const fromEnv = (process.env.GEMINI_MODEL ?? '').trim();
  return fromEnv || DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(): boolean {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(apiKey) && apiKey !== 'MY_GEMINI_API_KEY';
}

/** Lỗi có mã HTTP rõ ràng để route Express trả đúng status cho client. */
export class GeminiRequestError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, status: number, retryable = false) {
    super(message);
    this.name = 'GeminiRequestError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiRequestError(
      'Chưa cấu hình GEMINI_API_KEY. Hãy thêm khóa API hợp lệ vào file .env (GEMINI_API_KEY=...) rồi khởi động lại server trước khi chạy phân tích AI.',
      503,
    );
  }
  return new GoogleGenAI({ apiKey: (process.env.GEMINI_API_KEY ?? '').trim() });
}

function extractStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const anyErr = err as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof anyErr.status === 'number') return anyErr.status;
  if (typeof anyErr.code === 'number') return anyErr.code;
  const msg = typeof anyErr.message === 'string' ? anyErr.message : '';
  const m = msg.match(/\b(429|500|502|503|504)\b/);
  if (m) return Number(m[1]);
  if (/RESOURCE_EXHAUSTED/i.test(msg)) return 429;
  if (/UNAVAILABLE|overloaded/i.test(msg)) return 503;
  return undefined;
}

/** Đọc gợi ý retryDelay (vd "17s") mà Gemini trả kèm lỗi 429 nếu có. */
function extractRetryDelayMs(err: unknown): number | undefined {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const m = msg.match(/retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/i);
  if (m) return Math.round(Number(m[1]) * 1000);
  return undefined;
}

function describeGeminiError(err: unknown, model: string): GeminiRequestError {
  if (err instanceof GeminiRequestError) return err;
  const status = extractStatus(err);
  const raw = err instanceof Error ? err.message : String(err ?? 'Lỗi không xác định');
  const short = raw.length > 400 ? `${raw.slice(0, 400)}…` : raw;
  if (status === 429) {
    return new GeminiRequestError(
      `Gemini đang giới hạn tần suất (429 RESOURCE_EXHAUSTED) cho model "${model}". Hãy giảm số luồng song song trong Cài đặt hoặc thử lại sau ít phút. Chi tiết: ${short}`,
      429,
      true,
    );
  }
  if (status === 404 || /not found|is not supported/i.test(raw)) {
    return new GeminiRequestError(
      `Model Gemini "${model}" không tồn tại hoặc không hỗ trợ generateContent đa phương thức. Đặt GEMINI_MODEL trong .env thành model hợp lệ (vd gemini-2.5-flash). Chi tiết: ${short}`,
      502,
    );
  }
  if (status === 401 || status === 403 || /API key not valid|PERMISSION_DENIED/i.test(raw)) {
    return new GeminiRequestError(
      `GEMINI_API_KEY không hợp lệ hoặc không có quyền dùng model "${model}". Chi tiết: ${short}`,
      401,
    );
  }
  if (status && status >= 500) {
    return new GeminiRequestError(
      `Máy chủ Gemini tạm thời quá tải (${status}). Chi tiết: ${short}`,
      503,
      true,
    );
  }
  return new GeminiRequestError(`Gọi Gemini thất bại: ${short}`, 502);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Chạy 1 lời gọi Gemini với retry lũy thừa cho lỗi tạm thời (429 / 5xx).
 * Lỗi không thể thử lại (sai key, sai model, JSON hỏng...) được ném ngay.
 */
export async function withGeminiRetry<T>(
  label: string,
  fn: (model: string) => Promise<T>,
  opts: { maxAttempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const model = getGeminiModel();
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 5);
  const baseDelayMs = opts.baseDelayMs ?? 2000;
  let lastErr: GeminiRequestError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn(model);
    } catch (err) {
      const described = describeGeminiError(err, model);
      lastErr = described;
      if (!described.retryable || attempt >= maxAttempts) break;
      const hinted = extractRetryDelayMs(err);
      const backoff = Math.min(60_000, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.round(Math.random() * 750);
      const waitMs = Math.max(hinted ?? 0, backoff) + jitter;
      console.warn(
        `[gemini] ${label}: lỗi ${described.status}, thử lại lần ${attempt + 1}/${maxAttempts} sau ${Math.round(waitMs / 1000)}s`,
      );
      await sleep(waitMs);
    }
  }
  throw lastErr ?? new GeminiRequestError(`Gọi Gemini thất bại (${label}).`, 502);
}

/** Parse JSON trả về từ Gemini, báo lỗi rõ ràng khi rỗng hoặc hỏng. */
export function parseGeminiJson<T>(rawText: string | undefined, label: string): T {
  const text = (rawText ?? '').trim();
  if (!text) {
    throw new GeminiRequestError(`Gemini trả về phản hồi rỗng (${label}).`, 502);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiRequestError(
      `Gemini trả về JSON không hợp lệ (${label}): ${text.slice(0, 200)}`,
      502,
    );
  }
}
