import React from 'react';
import { MessageSquareText } from 'lucide-react';

interface ExplainSectionButtonProps {
  onClick: () => void;
  label?: string;
  title?: string;
  testId?: string;
  compact?: boolean;
  className?: string;
}

export const ExplainSectionButton: React.FC<ExplainSectionButtonProps> = ({
  onClick,
  label = 'Jelaskan',
  title = 'Jelaskan angka dan grafik bagian ini dengan AI',
  testId,
  compact = false,
  className = '',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 rounded-[9px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/18 hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/28 text-xs font-semibold text-[#0062CC] dark:text-[#64D2FF] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'px-2.5 py-1.5' : 'px-2.5 py-1.5 sm:px-3 sm:py-1.5'
      } ${className}`}
    >
      <MessageSquareText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
};
