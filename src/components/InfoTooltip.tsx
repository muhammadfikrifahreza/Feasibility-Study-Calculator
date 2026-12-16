import React, { useState, useRef, useEffect } from 'react';
import { HelpCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING_SNAPPY, PROMOTION_EASE } from './MotionPrimitives';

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
            initial={{ opacity: 0, y: 4, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.96 }}
            transition={{
              opacity: { duration: 0.1, ease: PROMOTION_EASE },
              y: IOS_SPRING_SNAPPY,
              scale: IOS_SPRING_SNAPPY,
            }}
            style={{ transformOrigin: 'bottom center', willChange: 'transform, opacity' }}
            className="gpu-layer absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-3 rounded-[14px] bg-[#161B28]/72 dark:bg-[#1E2436]/70 backdrop-blur-2xl text-slate-100 border border-white/22 text-xs leading-relaxed shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_12px_32px_rgba(0,0,0,0.34)] z-50 pointer-events-none text-left font-normal normal-case"
          >
            <span className="block font-semibold text-white mb-1">{term}</span>
            <span>{description}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
};
