import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Printer,
  Sparkles,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { SMOOTH_EASE } from './MotionPrimitives';

interface ExportReportMenuProps {
  onDownloadExcel: () => Promise<void> | void;
  onDownloadInfographicPdf: () => Promise<void> | void;
  onDownloadPdf: () => Promise<void> | void;
  onDownloadNarrativePdf?: () => Promise<void> | void;
  onOpenVideoSummary?: () => void;
  onOpenVisualAssets?: () => void;
  onDownloadCsv?: () => void;
  onPrint?: () => void;
  variant?: 'hero' | 'surface';
  className?: string;
}

export const ExportReportMenu: React.FC<ExportReportMenuProps> = ({
  onDownloadExcel,
  onDownloadInfographicPdf,
  onDownloadPdf,
  onDownloadNarrativePdf,
  onOpenVideoSummary,
  onOpenVisualAssets,
  onDownloadCsv,
  onPrint,
  variant = 'hero',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [menuStyle, setMenuStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 288,
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const menuW = Math.min(288, Math.max(220, vw - 24));
      const desired = rect.width - menuW;
      const minLeft = 12 - rect.left;
      const maxLeft = vw - 12 - menuW - rect.left;
      const clampedLeft = Math.max(minLeft, Math.min(desired, maxLeft));
      setMenuStyle({ left: clampedLeft, width: menuW });
    };

    updatePosition();

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen]);

  const runAction = async (label: string, fn: () => Promise<void> | void) => {
    setIsOpen(false);
    setBusyAction(label);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const triggerClass =
    variant === 'hero'
      ? 'w-full justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white text-[#1C1C1E] text-xs sm:text-sm font-semibold hover:bg-white/95 shadow-sm active:scale-[0.965] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75'
      : 'w-full justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] shadow-sm active:scale-[0.965] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75';

  return (
    <div ref={containerRef} className={`relative w-full sm:w-auto ${className}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={busyAction !== null}
        onClick={() => setIsOpen((prev) => !prev)}
        data-testid="export-report-menu-trigger"
        className={triggerClass}
      >
        <AnimatePresence mode="wait" initial={false}>
          {busyAction ? (
            <motion.span
              key="busy-state"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ duration: 0.14, ease: SMOOTH_EASE }}
              className="inline-flex items-center gap-1.5"
            >
              <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" aria-hidden="true" />
              <span>Membuat {busyAction}...</span>
            </motion.span>
          ) : (
            <motion.span
              key="idle-state"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.14, ease: SMOOTH_EASE }}
              className="inline-flex items-center gap-1.5"
            >
              <Download
                className={`w-4 h-4 ${variant === 'hero' ? 'text-[#007AFF]' : 'text-white'}`}
                aria-hidden="true"
              />
              <span>Ekspor Laporan</span>
            </motion.span>
          )}
        </AnimatePresence>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-70 ios-chevron-spring ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="menu"
            aria-label="Pilihan ekspor laporan"
            initial={{ opacity: 0, scale: 0.94, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.16, ease: SMOOTH_EASE }}
            style={{
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              transformOrigin: 'top right',
            }}
            className="absolute mt-2 rounded-[18px] ios-glass-popover text-[#1C1C1E] dark:text-[#F5F5F7] p-1.5 z-50"
          >
          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.16, delay: 0.02, ease: SMOOTH_EASE }}
            onClick={() => void runAction('Excel', onDownloadExcel)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#15803D] dark:text-[#30D158] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Kertas Kerja Excel (.xlsx)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                7 sheet lengkap + rumus &amp; rasio tahunan
              </span>
            </span>
          </motion.button>

          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.16, delay: 0.04, ease: SMOOTH_EASE }}
            onClick={() => void runAction('Infografis', onDownloadInfographicPdf)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#FF9500]/15 dark:bg-[#FF9F0A]/20 text-[#D97706] dark:text-[#FBBF24] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Infografis PDF (.pdf)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                2 halaman ringkasan visual eksekutif
              </span>
            </span>
          </motion.button>

          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.16, delay: 0.06, ease: SMOOTH_EASE }}
            onClick={() => void runAction('PDF', onDownloadPdf)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#C81E1E] dark:text-[#FF6961] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Laporan PDF Lengkap (.pdf)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Grafik, rincian, rasio &amp; tabel arus kas
              </span>
            </span>
          </motion.button>

          {onDownloadNarrativePdf && (
            <motion.button
              type="button"
              role="menuitem"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.16, delay: 0.08, ease: SMOOTH_EASE }}
              onClick={() => void runAction('Narasi PDF', onDownloadNarrativePdf)}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#5856D6]/15 dark:bg-[#5E5CE6]/25 text-[#4338CA] dark:text-[#A5B4FC] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <BookOpen className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Laporan Narasi PDF (.pdf)
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Ringkasan naratif 7 bagian siap cetak
                </span>
              </span>
            </motion.button>
          )}

          {onOpenVideoSummary && (
            <motion.button
              type="button"
              role="menuitem"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.16, delay: 0.1, ease: SMOOTH_EASE }}
              onClick={() => {
                setIsOpen(false);
                onOpenVideoSummary();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#00C7BE]/15 dark:bg-[#64D2FF]/20 text-[#0F766E] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Film className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Video Animasi Ringkas
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  10–15 detik · 4 babak eksekutif
                </span>
              </span>
            </motion.button>
          )}

          {onOpenVisualAssets && (
            <motion.button
              type="button"
              role="menuitem"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.16, delay: 0.12, ease: SMOOTH_EASE }}
              onClick={() => {
                setIsOpen(false);
                onOpenVisualAssets();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#007AFF]/15 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <ImageIcon className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Kartu KPI &amp; Grafik (PNG/SVG)
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Unduh satuan siap tempel slide &amp; Canva
                </span>
              </span>
            </motion.button>
          )}

          {(onDownloadCsv || onPrint) && (
            <div className="my-1 border-t border-black/[0.06] dark:border-white/[0.08]" />
          )}

          {onDownloadCsv && (
            <motion.button
              type="button"
              role="menuitem"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.16, delay: 0.14, ease: SMOOTH_EASE }}
              onClick={() => void runAction('CSV', onDownloadCsv)}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Download className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Ekspor Arus Kas (.csv)
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Data proyeksi arus kas siap olah
                </span>
              </span>
            </motion.button>
          )}

          {onPrint && (
            <motion.button
              type="button"
              role="menuitem"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.16, delay: 0.16, ease: SMOOTH_EASE }}
              onClick={() => {
                setIsOpen(false);
                onPrint();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-all cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-slate-500/12 dark:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Printer className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Cetak Halaman
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Buka dialog cetak ringkas browser
                </span>
              </span>
            </motion.button>
          )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
