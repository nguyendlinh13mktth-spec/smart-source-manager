import { useState } from 'react';
import { Film } from 'lucide-react';
import { formatTimecode } from '../types/media';

interface MediaThumbnailProps {
  src?: string;
  alt: string;
  durationSec?: number;
  origin?: 'uploaded' | 'sample';
  className?: string;
}

export function MediaThumbnail({
  src,
  alt,
  durationSec,
  origin,
  className = '',
}: MediaThumbnailProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-md bg-slate-900 border border-slate-800/80 ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 px-3 text-center">
          <Film className="h-6 w-6 text-slate-500" aria-hidden="true" />
          <span className="max-w-full truncate text-xs text-slate-400">{alt}</span>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

      {origin && (
        <span className="pointer-events-none absolute left-2 bottom-1.5 text-[11px] font-medium tracking-wide text-slate-200">
          {origin === 'uploaded' ? 'Đã tải lên' : 'Dữ liệu mẫu'}
        </span>
      )}

      {typeof durationSec === 'number' && durationSec > 0 && (
        <span className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-100 tabular-nums">
          {formatTimecode(durationSec)}
        </span>
      )}
    </div>
  );
}
