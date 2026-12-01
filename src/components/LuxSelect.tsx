import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface LuxSelectOption {
  value: string;
  label: string;
}

interface LuxSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: LuxSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  menuClassName?: string;
  compact?: boolean;
}

export function LuxSelect({
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  ariaLabel,
  className = '',
  menuClassName = '',
  compact = false,
}: LuxSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2.5 rounded-xl border bg-[#08090F]/70 backdrop-blur-xl text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-300/60 focus-visible:border-amber-300/50 ${
          open
            ? 'border-amber-300/45 bg-[#0A0C15]/90 text-amber-50 shadow-[0_0_0_3px_rgba(251,191,36,0.08)]'
            : 'border-white/[0.08] text-slate-200 hover:border-amber-200/25 hover:text-amber-50'
        } ${compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'}`}
      >
        <span className={`truncate ${selectedOption ? 'text-slate-100' : 'text-slate-500'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-amber-300/70 transition-transform duration-150 ${
            open ? 'rotate-180 text-amber-200' : ''
          }`}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className={`lux-modal absolute left-0 right-0 z-40 mt-1.5 max-h-60 min-w-[180px] overflow-y-auto rounded-xl p-1.5 shadow-2xl ${menuClassName}`}
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">Không có lựa chọn</div>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-amber-300/[0.14] font-medium text-amber-100'
                      : 'text-slate-300 hover:bg-white/[0.05] hover:text-amber-50'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-amber-300" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
