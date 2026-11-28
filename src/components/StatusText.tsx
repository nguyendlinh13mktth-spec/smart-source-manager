import { AlertTriangle, CheckCircle2, Clock, Eye, XCircle } from 'lucide-react';
import type { ReviewStatus } from '../types/media';
import { REVIEW_STATUS_LABELS } from '../utils/libraryMetrics';

interface StatusTextProps {
  status: ReviewStatus;
  compact?: boolean;
}

export function StatusText({ status, compact = false }: StatusTextProps) {
  const config: Record<
    ReviewStatus,
    { textClass: string; dotClass: string; Icon: typeof CheckCircle2 }
  > = {
    pending_analysis: {
      textClass: 'text-slate-400',
      dotClass: 'bg-slate-400/70',
      Icon: Clock,
    },
    analyzed: {
      textClass: 'text-indigo-200/90',
      dotClass: 'bg-indigo-300',
      Icon: Eye,
    },
    needs_review: {
      textClass: 'text-amber-200',
      dotClass: 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.6)]',
      Icon: AlertTriangle,
    },
    approved: {
      textClass: 'text-emerald-300',
      dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]',
      Icon: CheckCircle2,
    },
    rejected: {
      textClass: 'text-rose-300',
      dotClass: 'bg-rose-400',
      Icon: XCircle,
    },
  };

  const { textClass, dotClass } = config[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
        compact ? 'text-[11px]' : 'text-xs'
      } ${textClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
      <span>{REVIEW_STATUS_LABELS[status]}</span>
    </span>
  );
}
