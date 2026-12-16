import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  ClipboardCopy,
  Download,
  FileCode2,
  FolderDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Moon,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
} from '../utils/currencies';
import type { MatrixMode } from '../utils/advancedAnalysis';
import {
  buildVisualAssetCatalog,
  copyPngAssetToClipboard,
  downloadPngAsset,
  downloadSvgAsset,
  renderVisualAssetSvg,
  type VisualAssetCategory,
  type VisualAssetId,
  type VisualDriverKind,
} from '../utils/visualAssetSvgBuilder';
import { AutoScrollText } from './AutoScrollText';
import { IOS_SPRING_SHEET, PROMOTION_EASE } from './MotionPrimitives';

interface VisualAssetExportModalProps {
  isOpen: boolean;
  isDark: boolean;
  state: ProjectState;
  result: FeasibilityResult;
  initialAssetId?: VisualAssetId;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
}

const CATEGORY_TABS: Array<{ id: VisualAssetCategory; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'kpi', label: 'Kartu KPI' },
  { id: 'charts', label: 'Grafik' },
  { id: 'risk', label: 'Sensitivitas' },
];

const PNG_SCALES: Array<{ scale: 1 | 2 | 3; label: string; hint: string }> = [
  { scale: 1, label: '1x', hint: 'Ringan (WhatsApp)' },
  { scale: 2, label: '2x', hint: 'HD (Slide / Canva)' },
  { scale: 3, label: '3x', hint: 'Ultra HD (Cetak)' },
];

export const VisualAssetExportModal: React.FC<VisualAssetExportModalProps> = ({
  isOpen,
  isDark,
  state,
  result,
  initialAssetId,
  onClose,
  onNotify,
}) => {
  const catalog = useMemo(() => buildVisualAssetCatalog(state), [state]);

  const [category, setCategory] = useState<VisualAssetCategory>('all');
  const [selectedAssetId, setSelectedAssetId] = useState<VisualAssetId>(
    initialAssetId ?? 'kpi_scorecard',
  );
  const [assetThemeDark, setAssetThemeDark] = useState<boolean>(isDark);
  const [transparentBg, setTransparentBg] = useState<boolean>(false);
  const [showProjectHeader, setShowProjectHeader] = useState<boolean>(true);
  const [currency, setCurrency] = useState<CurrencyCode>(() =>
    normalizeCurrencyCode(state.general.displayCurrency),
  );
  const [pngScale, setPngScale] = useState<1 | 2 | 3>(2);

  // Contextual asset options
  const [driverKind, setDriverKind] = useState<VisualDriverKind>('revenue');
  const [matrixMode, setMatrixMode] = useState<MatrixMode>('revenue_vs_opex');
  const [tornadoDeltaPct, setTornadoDeltaPct] = useState<number>(20);

  // Action states
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [copiedFlag, setCopiedFlag] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAssetThemeDark(isDark);
    setCurrency(normalizeCurrencyCode(state.general.displayCurrency));
    if (initialAssetId) {
      setSelectedAssetId(initialAssetId);
      setCategory('all');
    }
    setActionError(null);
  }, [isOpen, isDark, state.general.displayCurrency, initialAssetId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !batchProgress) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, batchProgress, onClose]);

  const filteredCatalog = useMemo(() => {
    if (category === 'all') return catalog;
    return catalog.filter((item) => item.category === category);
  }, [catalog, category]);

  const activeAssetExists = useMemo(
    () => catalog.some((item) => item.id === selectedAssetId),
    [catalog, selectedAssetId],
  );
  const resolvedAssetId: VisualAssetId = activeAssetExists
    ? selectedAssetId
    : 'kpi_scorecard';

  const renderOptions = useMemo(
    () => ({
      isDark: assetThemeDark,
      transparentBg,
      currency,
      showProjectHeader,
      driverKind,
      matrixMode,
      tornadoDeltaPct,
    }),
    [
      assetThemeDark,
      transparentBg,
      currency,
      showProjectHeader,
      driverKind,
      matrixMode,
      tornadoDeltaPct,
    ],
  );

  const renderedAsset = useMemo(
    () => renderVisualAssetSvg(resolvedAssetId, state, result, renderOptions),
    [resolvedAssetId, state, result, renderOptions],
  );

  const [previewUrl, setPreviewUrl] = useState<string>('');
  useEffect(() => {
    if (!isOpen) {
      setPreviewUrl('');
      return;
    }
    const blob = new Blob([renderedAsset.svg], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, renderedAsset.svg]);

  const projectName = state.general.projectName.trim() || 'studi-kelayakan';

  const handleDownloadPng = async () => {
    setIsExportingPng(true);
    setActionError(null);
    try {
      await downloadPngAsset(renderedAsset, projectName, pngScale);
      onNotify?.(
        `Gambar "${renderedAsset.title}" (${pngScale}x PNG) berhasil diunduh.`,
        'success',
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal membuat gambar PNG.',
      );
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleDownloadSvg = () => {
    setActionError(null);
    try {
      downloadSvgAsset(renderedAsset, projectName);
      onNotify?.(
        `Vektor "${renderedAsset.title}" (.svg) berhasil diunduh.`,
        'success',
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal membuat berkas SVG.',
      );
    }
  };

  const handleCopyPng = async () => {
    setIsCopying(true);
    setActionError(null);
    try {
      const ok = await copyPngAssetToClipboard(renderedAsset, pngScale);
      if (!ok) {
        setActionError(
          'Browser membatasi salin gambar langsung ke clipboard. Gunakan tombol Unduh PNG.',
        );
        return;
      }
      setCopiedFlag(true);
      onNotify?.(
        `Gambar "${renderedAsset.title}" disalin ke clipboard — siap ditempel (Ctrl+V).`,
        'success',
      );
      window.setTimeout(() => setCopiedFlag(false), 2400);
    } catch {
      setActionError(
        'Gagal menyalin ke clipboard (izin browser). Gunakan tombol Unduh PNG.',
      );
    } finally {
      setIsCopying(false);
    }
  };

  const handleDownloadAllPng = async () => {
    if (batchProgress) return;
    setActionError(null);
    const items = filteredCatalog;
    setBatchProgress({ done: 0, total: items.length });
    try {
      for (let i = 0; i < items.length; i++) {
        const asset = renderVisualAssetSvg(
          items[i].id,
          state,
          result,
          renderOptions,
        );
        await downloadPngAsset(asset, projectName, pngScale);
        setBatchProgress({ done: i + 1, total: items.length });
        if (i < items.length - 1) {
          await new Promise((r) => window.setTimeout(r, 220));
        }
      }
      onNotify?.(
        `${items.length} aset visual (${pngScale}x PNG) berhasil diunduh.`,
        'success',
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal mengunduh paket aset PNG.',
      );
    } finally {
      setBatchProgress(null);
    }
  };

  const checkerboardStyle: React.CSSProperties = transparentBg
    ? {
        backgroundImage: assetThemeDark
          ? 'linear-gradient(45deg, #1E2534 25%, transparent 25%), linear-gradient(-45deg, #1E2534 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1E2534 75%), linear-gradient(-45deg, transparent 75%, #1E2534 75%)'
          : 'linear-gradient(45deg, #E2E8F0 25%, transparent 25%), linear-gradient(-45deg, #E2E8F0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #E2E8F0 75%), linear-gradient(-45deg, transparent 75%, #E2E8F0 75%)',
        backgroundSize: '20px 20px',
        backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
        backgroundColor: assetThemeDark ? '#111827' : '#F8FAFC',
      }
    : {};

  const actionButtonsBar = (
    <div className="px-4 sm:px-5 py-3 border-t border-black/[0.06] dark:border-white/[0.08] bg-white/55 dark:bg-white/[0.04] backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
      <div className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        Output PNG:{' '}
        <strong className="text-[#1C1C1E] dark:text-white">
          {renderedAsset.width * pngScale} × {renderedAsset.height * pngScale} px
        </strong>{' '}
        · Vektor SVG siap edit
      </div>

      <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopyPng}
          disabled={isCopying || batchProgress !== null}
          className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[40px] rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {isCopying ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : copiedFlag ? (
            <Check className="w-4 h-4 text-[#34C759]" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
          )}
          <span>{copiedFlag ? 'Disalin!' : 'Salin PNG'}</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadSvg}
          disabled={batchProgress !== null}
          className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[40px] rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <FileCode2 className="w-4 h-4 text-[#AF52DE] dark:text-[#BF5AF2]" aria-hidden="true" />
          <span>SVG</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadPng}
          disabled={isExportingPng || batchProgress !== null}
          data-testid="download-visual-png-btn"
          className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF] dark:bg-[#0A84FF] hover:bg-[#0062CC] dark:hover:bg-[#0070E0] text-white text-xs sm:text-sm font-semibold shadow-[0_2px_10px_rgba(0,122,255,0.28)] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          {isExportingPng ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="w-4 h-4" aria-hidden="true" />
          )}
          <span>PNG ({pngScale}x)</span>
        </button>
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="visual-asset-export-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: PROMOTION_EASE }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !batchProgress) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 overflow-hidden print:hidden"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="visual-export-title"
            initial={{ opacity: 0, scale: 0.965, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.975, y: 6 }}
            transition={{
              opacity: { duration: 0.15, ease: PROMOTION_EASE },
              scale: IOS_SPRING_SHEET,
              y: IOS_SPRING_SHEET,
            }}
            style={{ willChange: 'transform, opacity' }}
            className="gpu-layer w-full max-w-6xl max-h-[94dvh] sm:max-h-[92dvh] rounded-[22px] sm:rounded-[26px] ios-glass-popover text-[#1C1C1E] dark:text-[#F5F5F7] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-4 py-3 sm:px-5 sm:py-4 bg-white/50 dark:bg-white/[0.04] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] sm:rounded-[12px] bg-[#007AFF] dark:bg-[#0A84FF] text-white flex items-center justify-center shrink-0">
                  <ImageIcon className="w-4.5 h-4.5 sm:w-5 sm:h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="visual-export-title"
                    className="text-sm sm:text-lg font-bold tracking-tight truncate"
                  >
                    Studio Ekspor Grafik &amp; Kartu KPI
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Unduh satuan PNG resolusi tinggi atau vektor SVG siap edit
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={batchProgress !== null}
                aria-label="Tutup studio ekspor visual"
                className="w-9 h-9 rounded-[11px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Body Split: scrollable vertically on mobile, 2-col locked height on desktop */}
            <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden overscroll-contain">
              {/* Left Rail: Asset Catalog */}
              <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-black/[0.06] dark:border-white/[0.08] flex flex-col shrink-0 lg:min-h-0 lg:overflow-hidden bg-white/35 dark:bg-white/[0.02]">
                {/* Category Filter Tabs + Mobile Batch Action */}
                <div className="p-2.5 sm:p-3 border-b border-black/[0.05] dark:border-white/[0.07] shrink-0 flex flex-col gap-2">
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-[11px] ios-glass-nav">
                    {CATEGORY_TABS.map((tab) => {
                      const active = category === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCategory(tab.id)}
                          className={`px-2 py-1.5 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Scrollable Catalog List: horizontal swipe strip on mobile, vertical list on desktop */}
                <div className="flex flex-row lg:flex-col gap-2 lg:gap-1.5 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto lg:flex-1 p-2.5 sm:p-3">
                  {filteredCatalog.map((item) => {
                    const selected = resolvedAssetId === item.id;
                    const Icon =
                      item.category === 'kpi'
                        ? Layers
                        : item.category === 'risk'
                          ? ShieldAlert
                          : BarChart3;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedAssetId(item.id)}
                        data-testid={`visual-asset-item-${item.id}`}
                        className={`min-w-[215px] max-w-[235px] lg:min-w-0 lg:max-w-none lg:w-full shrink-0 text-left flex items-start gap-2.5 p-2.5 rounded-[14px] border transition-[background-color,border-color] duration-150 cursor-pointer ${
                          selected
                            ? 'bg-white/75 dark:bg-white/[0.15] backdrop-blur-md border-[#007AFF]/50 dark:border-[#0A84FF]/60 shadow-xs'
                            : 'bg-white/45 lg:bg-transparent dark:bg-white/[0.05] lg:dark:bg-transparent border-white/50 lg:border-transparent dark:border-white/[0.07] lg:dark:border-transparent hover:bg-white/45 dark:hover:bg-white/[0.07]'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 ${
                            selected
                              ? 'bg-[#007AFF] text-white'
                              : 'bg-black/[0.05] dark:bg-white/[0.08] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <AutoScrollText className="text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white">
                            {item.title}
                          </AutoScrollText>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 line-clamp-1 lg:line-clamp-2 mt-0.5 leading-snug">
                            {item.subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Batch Export Footer in Sidebar */}
                <div className="px-3 py-2.5 lg:p-3 border-t border-black/[0.06] dark:border-white/[0.08] shrink-0 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400 lg:hidden tabular-nums">
                    {renderedAsset.width * pngScale}×{renderedAsset.height * pngScale} px
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadAllPng}
                    disabled={batchProgress !== null}
                    className="lg:w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[38px] lg:min-h-[40px] rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-[#1C1C1E] dark:text-white transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {batchProgress ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" aria-hidden="true" />
                        <span className="tabular-nums">
                          Mengunduh {batchProgress.done}/{batchProgress.total}...
                        </span>
                      </>
                    ) : (
                      <>
                        <FolderDown className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                        <span>
                          Unduh Semua ({filteredCatalog.length} PNG)
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </aside>

              {/* Right Main Area: Options + Live Preview + Desktop Export Bar */}
              <div className="lg:col-span-8 flex flex-col lg:min-h-0 lg:overflow-hidden">
                {/* Customization Toolbar */}
                <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-white/48 dark:bg-white/[0.04] backdrop-blur-xl shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {/* Theme Toggle */}
                    <div className="inline-flex items-center gap-1 p-1 rounded-[10px] ios-glass-nav">
                      <button
                        type="button"
                        onClick={() => setAssetThemeDark(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          !assetThemeDark
                            ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                        <span>Terang</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAssetThemeDark(true)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          assetThemeDark
                            ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5 text-[#6366F1]" aria-hidden="true" />
                        <span>Gelap</span>
                      </button>
                    </div>

                    {/* Transparent Outer Background Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={transparentBg}
                      onClick={() => setTransparentBg((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-[10px] border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        transparentBg
                          ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 border-[#007AFF]/45 text-[#0062CC] dark:text-[#64D2FF] backdrop-blur-sm'
                          : 'ios-glass-control text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>Latar Transparan</span>
                    </button>

                    {/* Project Header Toggle */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showProjectHeader}
                      onClick={() => setShowProjectHeader((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-[10px] border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        showProjectHeader
                          ? 'bg-[#34C759]/12 dark:bg-[#30D158]/20 border-[#34C759]/40 text-[#15803D] dark:text-[#30D158] backdrop-blur-sm'
                          : 'ios-glass-control text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>Judul Proyek</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Currency Picker */}
                    <select
                      aria-label="Mata uang ekspor visual"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-[10px] ios-glass-control text-xs font-bold text-[#1C1C1E] dark:text-white cursor-pointer"
                    >
                      {SUPPORTED_CURRENCIES.map((code) => (
                        <option key={code} value={code} className="bg-white dark:bg-[#1C1C1E]">
                          {CURRENCY_META[code].shortLabel}
                        </option>
                      ))}
                    </select>

                    {/* PNG Scale */}
                    <div
                      className="inline-flex items-center gap-1 p-1 rounded-[10px] ios-glass-nav"
                      role="group"
                      aria-label="Resolusi PNG"
                    >
                      {PNG_SCALES.map((item) => (
                        <button
                          key={item.scale}
                          type="button"
                          title={item.hint}
                          onClick={() => setPngScale(item.scale)}
                          className={`px-2.5 py-1 rounded-[7px] text-xs font-bold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                            pngScale === item.scale
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#007AFF] dark:text-[#64D2FF] shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Contextual Sub-options Row when applicable */}
                {(resolvedAssetId === 'driver_breakdown' ||
                  resolvedAssetId === 'sensitivity_matrix' ||
                  resolvedAssetId === 'tornado_sensitivity') && (
                  <div className="px-3.5 sm:px-5 py-2 border-b border-black/[0.05] dark:border-white/[0.07] bg-white/35 dark:bg-white/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Opsi Tampilan Grafik:
                    </span>

                    {resolvedAssetId === 'driver_breakdown' && (
                      <div className="inline-flex items-center gap-1 p-1 rounded-[10px] ios-glass-nav">
                        {(
                          [
                            { id: 'revenue', label: 'Pendapatan' },
                            { id: 'opex', label: 'Biaya Ops' },
                            { id: 'investment', label: 'Investasi' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDriverKind(opt.id)}
                            className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                              driverKind === opt.id
                                ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {resolvedAssetId === 'sensitivity_matrix' && (
                      <div className="inline-flex items-center gap-1 p-1 rounded-[10px] ios-glass-nav">
                        <button
                          type="button"
                          onClick={() => setMatrixMode('revenue_vs_opex')}
                          className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                            matrixMode === 'revenue_vs_opex'
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Pendapatan × Biaya Ops
                        </button>
                        <button
                          type="button"
                          onClick={() => setMatrixMode('revenue_vs_wacc')}
                          className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                            matrixMode === 'revenue_vs_wacc'
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Pendapatan × WACC
                        </button>
                      </div>
                    )}

                    {resolvedAssetId === 'tornado_sensitivity' && (
                      <div className="inline-flex items-center gap-1 p-1 rounded-[10px] ios-glass-nav">
                        {[10, 20, 30].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setTornadoDeltaPct(pct)}
                            className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                              tornadoDeltaPct === pct
                                ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            ±{pct}%
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Preview Viewport */}
                <div
                  className="lg:flex-1 lg:min-h-[260px] lg:overflow-auto p-3.5 sm:p-6 flex bg-black/[0.04] dark:bg-black/25 backdrop-blur-sm"
                  style={checkerboardStyle}
                >
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={`Pratinjau ${renderedAsset.title}`}
                      className="m-auto w-full max-w-[820px] h-auto rounded-[16px] sm:rounded-[18px] shadow-[0_12px_36px_rgba(0,0,0,0.14)] select-none"
                    />
                  ) : (
                    <div className="m-auto text-xs text-slate-500 dark:text-slate-400 py-8">
                      Menyiapkan pratinjau vektor...
                    </div>
                  )}
                </div>

                {/* Error Notice */}
                {actionError && (
                  <div
                    role="alert"
                    className="mx-3.5 sm:mx-5 my-2.5 rounded-[12px] bg-[#FF3B30]/12 border border-[#FF3B30]/30 px-3.5 py-2 text-xs font-medium text-[#C81E1E] dark:text-[#FF6961]"
                  >
                    {actionError}
                  </div>
                )}

                {/* Desktop Bottom Action Bar */}
                <div className="hidden lg:block shrink-0">{actionButtonsBar}</div>
              </div>
            </div>

            {/* Mobile Pinned Bottom Action Bar */}
            <div className="lg:hidden shrink-0">{actionButtonsBar}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
