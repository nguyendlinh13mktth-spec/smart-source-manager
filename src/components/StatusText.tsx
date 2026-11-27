import { AlertTriangle, CheckCircle2, Clock, Sparkles, XCircle } from 'lucide-react';
import type { ReviewStatus } from '../types/media';
import { REVIEW_STATUS_LABELS } from '../utils/libraryMetrics';

interface StatusTextProps {
  status: ReviewStatus;
  compact?: boolean;
}

export function StatusText({ status, compact = false }: StatusTextProps) {
  const config: Record<
    ReviewStatus,
    { textClass: string; Icon: typeof CheckCircle2 }
  > = {
    pending_analysis: { textClass: 'text-slate-400', Icon: Clock },
    analyzed: { textClass: 'text-sky-400', Icon: Sparkles },
    needs_review: { textClass: 'text-amber-400', Icon: AlertTriangle },
    approved: { textClass: 'text-emerald-400', Icon: CheckCircle2 },
    rejected: { textClass: 'text-rose-400', Icon: XCircle },
  };

  const { textClass, Icon } = config[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
        compact ? 'text-xs' : 'text-xs'
      } ${textClass}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{REVIEW_STATUS_LABELS[status]}</span>
    </span>
  );
}
