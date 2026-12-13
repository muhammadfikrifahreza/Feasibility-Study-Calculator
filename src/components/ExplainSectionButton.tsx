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
      className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-[10px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 hover:bg-[#007AFF]/20 dark:hover:bg-[#0A84FF]/28 backdrop-blur-md border border-[#007AFF]/20 dark:border-[#0A84FF]/25 text-xs font-semibold text-[#0062CC] dark:text-[#64D2FF] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-1.5'
      } ${className}`}
    >
      <MessageSquareText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
};
