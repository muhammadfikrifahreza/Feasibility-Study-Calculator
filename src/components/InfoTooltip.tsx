import React, { useState, useRef, useEffect } from 'react';
import { HelpCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SMOOTH_EASE } from './MotionPrimitives';

interface InfoTooltipProps {
  term: string;
  description: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({ term, description }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <span
      ref={containerRef}
      className="relative inline-flex items-center align-middle ml-1"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={`Penjelasan istilah ${term}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center justify-center w-5 h-5 rounded-full text-slate-400 hover:text-[#007AFF] dark:text-slate-400 dark:hover:text-[#0A84FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-colors cursor-pointer"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, y: 4, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.95 }}
            transition={{ duration: 0.16, ease: SMOOTH_EASE }}
            style={{ transformOrigin: 'bottom center' }}
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-3 rounded-[14px] bg-[#1C1C1E]/95 dark:bg-[#2C2C2E]/95 backdrop-blur-xl text-slate-100 border border-white/12 text-xs leading-relaxed shadow-[0_8px_24px_rgba(0,0,0,0.28)] z-50 pointer-events-none text-left font-normal normal-case"
          >
            <span className="block font-semibold text-white mb-1">{term}</span>
            <span>{description}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
};
