import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { IOS_SPRING_SNAPPY, PROMOTION_EASE } from './MotionPrimitives';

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
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 12,
    width: 288,
    maxHeight: 560,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuW = Math.min(288, Math.max(220, vw - 24));
    const desiredLeft = rect.right - menuW;
    const clampedLeft = Math.max(12, Math.min(desiredLeft, vw - 12 - menuW));
    const top = rect.bottom + 8;
    const maxH = Math.max(180, vh - top - 12);

    setMenuStyle({
      top,
      left: clampedLeft,
      width: menuW,
      maxHeight: maxH,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    updatePosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const inTrigger = containerRef.current?.contains(target) ?? false;
      const inMenu = menuRef.current?.contains(target) ?? false;
      if (!inTrigger && !inMenu) {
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
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  const handleToggle = () => {
    if (!isOpen) {
      updatePosition();
    }
    setIsOpen((prev) => !prev);
  };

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
      ? 'w-full justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white/82 hover:bg-white/92 backdrop-blur-md border border-white/75 text-[#1C1C1E] text-xs sm:text-sm font-semibold shadow-sm active:scale-[0.965] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75'
      : 'w-full justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF]/90 text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] backdrop-blur-md border border-white/25 shadow-sm active:scale-[0.965] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75';

  const menuContent = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label="Pilihan ekspor laporan"
          initial={{ opacity: 0, scale: 0.95, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.965, y: -4 }}
          transition={{
            opacity: { duration: 0.12, ease: PROMOTION_EASE },
            scale: IOS_SPRING_SNAPPY,
            y: IOS_SPRING_SNAPPY,
          }}
          style={{
            position: 'fixed',
            top: `${menuStyle.top}px`,
            left: `${menuStyle.left}px`,
            width: `${menuStyle.width}px`,
            maxHeight: `${menuStyle.maxHeight}px`,
            transformOrigin: 'top right',
            willChange: 'transform, opacity',
          }}
          className="gpu-layer overflow-y-auto overscroll-contain rounded-[18px] ios-glass-dropdown text-[#1C1C1E] dark:text-[#F5F5F7] p-1.5 z-[9999]"
        >
          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.12, delay: 0.01, ease: PROMOTION_EASE }}
            onClick={() => void runAction('Excel', onDownloadExcel)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#15803D] dark:text-[#30D158] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Kertas Kerja Excel (.xlsx)
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-300/85">
                7 sheet lengkap + rumus &amp; rasio tahunan
              </span>
            </span>
          </motion.button>

          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.12, delay: 0.02, ease: PROMOTION_EASE }}
            onClick={() => void runAction('Infografis', onDownloadInfographicPdf)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#FF9500]/15 dark:bg-[#FF9F0A]/20 text-[#D97706] dark:text-[#FBBF24] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Infografis PDF (.pdf)
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-300/85">
                2 halaman ringkasan visual eksekutif
              </span>
            </span>
          </motion.button>

          <motion.button
            type="button"
            role="menuitem"
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.12, delay: 0.03, ease: PROMOTION_EASE }}
            onClick={() => void runAction('PDF', onDownloadPdf)}
            className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#C81E1E] dark:text-[#FF6961] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs sm:text-sm font-semibold">
                Laporan PDF Lengkap (.pdf)
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-300/85">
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
              transition={{ duration: 0.12, delay: 0.04, ease: PROMOTION_EASE }}
              onClick={() => void runAction('Narasi PDF', onDownloadNarrativePdf)}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#5856D6]/15 dark:bg-[#5E5CE6]/25 text-[#4338CA] dark:text-[#A5B4FC] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <BookOpen className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Laporan Narasi PDF (.pdf)
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300/85">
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
              transition={{ duration: 0.12, delay: 0.05, ease: PROMOTION_EASE }}
              onClick={() => {
                setIsOpen(false);
                onOpenVideoSummary();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#00C7BE]/15 dark:bg-[#64D2FF]/20 text-[#0F766E] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Film className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Video Animasi Ringkas
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300/85">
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
              transition={{ duration: 0.12, delay: 0.06, ease: PROMOTION_EASE }}
              onClick={() => {
                setIsOpen(false);
                onOpenVisualAssets();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#007AFF]/15 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <ImageIcon className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Kartu KPI &amp; Grafik (PNG/SVG)
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300/85">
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
              transition={{ duration: 0.12, delay: 0.07, ease: PROMOTION_EASE }}
              onClick={() => void runAction('CSV', onDownloadCsv)}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Download className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Ekspor Arus Kas (.csv)
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300/85">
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
              transition={{ duration: 0.12, delay: 0.08, ease: PROMOTION_EASE }}
              onClick={() => {
                setIsOpen(false);
                onPrint();
              }}
              className="group w-full flex items-start gap-2.5 px-3 py-2.5 rounded-[12px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.985] transition-[transform,background-color] duration-150 cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-slate-500/12 dark:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5 transition-transform duration-150 group-hover:scale-105">
                <Printer className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-sm font-semibold">
                  Cetak Halaman
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300/85">
                  Buka dialog cetak ringkas browser
                </span>
              </span>
            </motion.button>
          )}
          </motion.div>
        )}
      </AnimatePresence>
  );

  return (
    <div ref={containerRef} className={`relative w-full sm:w-auto ${className}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={busyAction !== null}
        onClick={handleToggle}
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
              transition={{ duration: 0.1, ease: PROMOTION_EASE }}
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
              transition={{ duration: 0.1, ease: PROMOTION_EASE }}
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

      {typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
    </div>
  );
};
