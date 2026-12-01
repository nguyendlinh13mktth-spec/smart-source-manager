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
      className={`relative aspect-video w-full overflow-hidden rounded-xl bg-[#070914] border border-amber-200/[0.1] shadow-[inset_0_1px_0_0_rgba(253,230,138,0.08)] ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#0A0E20] via-[#101531] to-[#171E42] px-3 text-center">
          <Film className="h-5 w-5 text-amber-200/40" strokeWidth={1.5} aria-hidden="true" />
          <span className="max-w-full truncate text-[11px] text-slate-400">{alt}</span>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#05060D]/90 via-[#05060D]/35 to-transparent" />

      {origin && (
        <span className="pointer-events-none absolute left-2.5 bottom-2 rounded-full bg-[#060813]/70 px-2 py-0.5 text-[10px] font-medium tracking-wide text-amber-100/85 backdrop-blur-md border border-white/[0.08]">
          {origin === 'uploaded' ? 'Từ máy' : 'Từ ổ đĩa'}
        </span>
      )}

      {typeof durationSec === 'number' && durationSec > 0 && (
        <span className="pointer-events-none absolute right-2.5 bottom-2 rounded-full bg-[#060813]/75 px-2 py-0.5 text-[11px] font-medium text-amber-50/95 backdrop-blur-md border border-amber-200/[0.12] tabular-nums">
          {formatTimecode(durationSec)}
        </span>
      )}
    </div>
  );
}
