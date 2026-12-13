import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  Presentation,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
  RiskLevel,
} from '../types/feasibility';
import {
  computeItemDepreciation,
  getCurrencyMultiplier,
} from '../utils/feasibilityEngine';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from '../utils/currencies';
import { computeExecutiveMetrics } from '../utils/executiveMetrics';
import { exportInfographicToPdf, exportToPdf } from '../utils/exportUtils';
import {
  formatCurrency,
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
  formatRupiah,
} from '../utils/formatters';
import { AutoScrollText } from './AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING, IOS_SPRING_SHEET, PROMOTION_EASE } from './MotionPrimitives';

interface PitchViewModalProps {
  isOpen: boolean;
  isDark: boolean;
  state: ProjectState;
  result: FeasibilityResult;
  onClose: () => void;
  onOpenVideoSummary?: () => void;
}

const SLIDE_TITLES = [
  '1. Keputusan & KPI',
  '2. Kebutuhan Modal',
  '3. Profitabilitas',
  '4. Arus Kas & Skenario',
  '5. Asumsi & Risiko',
] as const;

const RISK_LEVEL_BADGE: Record<RiskLevel, string> = {
  Rendah: 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]',
  Sedang: 'bg-[#FF9500]/15 text-[#B45309] dark:bg-[#FF9F0A]/20 dark:text-[#FBBF24]',
  Tinggi: 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
};

export const PitchViewModal: React.FC<PitchViewModalProps> = ({
  isOpen,
  isDark,
  state,
  result,
  onClose,
  onOpenVideoSummary,
}) => {
  const [[slideIdx, slideDirection], setSlideState] = useState<[number, number]>([0, 1]);
  const setSlideIdx = (next: number | ((prev: number) => number)) => {
    setSlideState(([prev]) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      if (resolved === prev) return [prev, 0];
      return [resolved, resolved > prev ? 1 : -1];
    });
  };
  const [viewCurrency, setViewCurrency] = useState<CurrencyCode>(() =>
    normalizeCurrencyCode(state.general.displayCurrency),
  );

  const activeViewRate = resolveCurrencyRateToIdr(viewCurrency, state.general);

  useEffect(() => {
    if (!isOpen) return;
    setSlideState([0, 1]);
    setViewCurrency(normalizeCurrencyCode(state.general.displayCurrency));
  }, [isOpen, state.general.displayCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setSlideIdx((prev) => Math.min(SLIDE_TITLES.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const metrics = useMemo(
    () => computeExecutiveMetrics(state, result),
    [state, result],
  );

  const fmt = (amountIdr: number, compact = false) =>
    formatDisplayCurrency(amountIdr, viewCurrency, state.general, { compact });

  const scaleForChart = (amountIdr: number) =>
    viewCurrency === 'IDR' ? Math.round(amountIdr) : Math.round(amountIdr / activeViewRate);

  const incomeChartData = useMemo(
    () =>
      result.cashFlows
        .filter((cf) => cf.yearIndex >= 1)
        .map((cf) => ({
          name: `Thn ${cf.yearIndex}`,
          Pendapatan: scaleForChart(cf.totalRevenue),
          Biaya: scaleForChart(cf.totalOpex),
          'Laba Bersih': scaleForChart(cf.netIncome),
        })),
    [result.cashFlows, viewCurrency, activeViewRate],
  );

  const cashFlowChartData = useMemo(
    () =>
      result.cashFlows.map((cf) => ({
        name: `Thn ${cf.yearIndex}`,
        'Arus Kas Kumulatif': scaleForChart(cf.cumulativeCashFlow),
        'PV Kumulatif': scaleForChart(cf.cumulativePv),
      })),
    [result.cashFlows, viewCurrency, activeViewRate],
  );

  const investmentBreakdown = useMemo(() => {
    const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
    return state.investments.map((item) => {
      const itemCurrency = normalizeCurrencyCode(item.currency);
      const mult = getCurrencyMultiplier(itemCurrency, state.general);
      const sched = computeItemDepreciation(item, duration, mult);
      const totalIdr = sched.investmentOutflowByYear.reduce((s, v) => s + v, 0);
      const originalForeignAmount =
        itemCurrency !== 'IDR'
          ? item.timingMode === 'upfront'
            ? item.upfrontAmount
            : item.stagedAmounts
                .slice(0, duration + 1)
                .reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0)
          : null;
      return {
        id: item.id,
        name: item.name || 'Item Investasi',
        currency: itemCurrency,
        originalForeignAmount,
        totalIdr,
        timingLabel: item.timingMode === 'upfront' ? 'Tahun 0' : 'Bertahap',
        usefulLifeLabel: item.isDepreciable ? `${item.usefulLife} thn` : 'Non-susut',
      };
    });
  }, [state.investments, state.general, state.general.duration]);

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#E5E7EB';
  const tooltipStyle = {
    borderRadius: '14px',
    border: isDark ? '1px solid rgba(255,255,255,0.18)' : '1px solid rgba(255,255,255,0.72)',
    backgroundColor: isDark ? 'rgba(24, 28, 42, 0.84)' : 'rgba(255, 255, 255, 0.84)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    color: isDark ? '#F5F5F7' : '#1C1C1E',
    fontSize: '13px',
  };

  const formatChartTick = (val: number) =>
    formatCurrency(val, viewCurrency, { compact: true });

  const formatTooltipValue = (val: number) => formatCurrency(val, viewCurrency);

  const wcIdr = Math.max(0, state.general.initialWorkingCapital || 0);
  const capexIdr = Math.max(0, result.totalInvestmentNominal - wcIdr);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="pitch-view-overlay"
          initial={{ opacity: 0, scale: 0.988 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.99 }}
          transition={{
            opacity: { duration: 0.16, ease: PROMOTION_EASE },
            scale: IOS_SPRING_SHEET,
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Mode Presentasi Investor"
          data-testid="pitch-view-modal"
          className="fixed inset-0 z-50 isolate gpu-layer bg-[#E9F0FA] dark:bg-[#070B14] text-[#1C1C1E] dark:text-[#F5F5F7] flex flex-col transition-colors duration-200 print:hidden"
        >
          {/* Ambient luminous gradient backdrop (zero live blur for 120 Hz compositing) */}
          <div aria-hidden="true" className="ios-ambient-backdrop">
            <div className="ios-ambient-orb-sky" />
            <div className="ios-ambient-orb-indigo" />
            <div className="ios-ambient-orb-teal" />
          </div>
      {/* Top Presentation Header */}
      <header className="ios-glass-bar border-b px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-[11px] bg-gradient-to-br from-[#007AFF] to-[#5856D6] text-white flex items-center justify-center shrink-0">
            <Presentation className="w-4.5 h-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] uppercase tracking-wider">
              Mode Presentasi · Slide {slideIdx + 1} dari {SLIDE_TITLES.length}
            </p>
            <AutoScrollText
              as="h2"
              className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white"
            >
              {state.general.projectName.trim() || 'Proyek Investasi'}
            </AutoScrollText>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Currency Selector */}
          <div className="flex items-center gap-2">
            {viewCurrency !== 'IDR' && (
              <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
                1 {viewCurrency} = {formatRupiah(activeViewRate)}
              </span>
            )}
            <select
              aria-label="Mata uang tampilan presentasi"
              value={viewCurrency}
              onChange={(e) => setViewCurrency(e.target.value as CurrencyCode)}
              className="rounded-[11px] ios-glass-control px-3 py-1.5 min-h-[38px] text-xs font-bold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] cursor-pointer"
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code} className="bg-white dark:bg-[#1C1C1E]">
                  {CURRENCY_META[code].shortLabel}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              void exportInfographicToPdf(
                {
                  ...state,
                  general: { ...state.general, displayCurrency: viewCurrency },
                },
                result,
              );
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#FFFBEB]/78 dark:bg-[#451A03]/50 backdrop-blur-md border border-[#F59E0B]/25 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D] hover:bg-[#FEF3C7]/90 dark:hover:bg-[#78350F]/60 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" aria-hidden="true" />
            <span>Infografis PDF</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void exportToPdf(state, result);
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] ios-glass-control text-xs font-semibold text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[#C81E1E]" aria-hidden="true" />
            <span>Laporan PDF</span>
          </button>

          {onOpenVideoSummary && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVideoSummary();
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/20 dark:hover:bg-[#0A84FF]/30 transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Video Ringkas</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup mode presentasi"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#1C1C1E]/82 dark:bg-white/82 backdrop-blur-md text-white dark:text-[#1C1C1E] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            <span>Tutup</span>
          </button>
        </div>
      </header>

      {/* Slide Viewport */}
      <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 flex items-center justify-center">
        <div className="w-full ios-surface p-6 sm:p-8 lg:p-10 space-y-6 overflow-hidden">
          <AnimatePresence mode="wait" custom={slideDirection} initial={false}>
            <motion.div
              key={slideIdx}
              custom={slideDirection}
              initial={{ opacity: 0, x: slideDirection * 22 }}
              animate={{
                opacity: 1,
                x: 0,
                transition: { duration: 0.19, ease: PROMOTION_EASE },
              }}
              exit={{
                opacity: 0,
                x: slideDirection * -14,
                transition: { duration: 0.085, ease: 'easeIn' },
              }}
              style={{ willChange: 'transform, opacity' }}
              className="gpu-layer"
            >
          {/* SLIDE 1: Verdict & Core KPIs */}
          {slideIdx === 0 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
                    Periode {state.general.baseYear}–{state.general.baseYear + state.general.duration} ({state.general.duration} Tahun) · Target WACC {formatPercent(state.general.discountRate, 1)}
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#1C1C1E] dark:text-white mt-1">
                    {state.general.projectName.trim() || 'Proposal Kelayakan Proyek'}
                  </h1>
                </div>

                <span
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-[14px] text-sm font-bold ${
                    result.overallFeasible
                      ? 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                      : 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                  }`}
                >
                  {result.overallFeasible ? (
                    <CheckCircle2 className="w-4.5 h-4.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-4.5 h-4.5" aria-hidden="true" />
                  )}
                  <span>
                    {result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK'} ({metrics.feasibleCriteriaCount}/4)
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-[18px] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.16] backdrop-blur-md border border-white/50 dark:border-white/10 p-5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Net Present Value (NPV)
                  </span>
                  <p className="mt-2 text-xl sm:text-2xl font-bold font-kpi tabular-nums text-[#007AFF] dark:text-[#64D2FF]">
                    {fmt(result.npv)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {result.isNpvFeasible ? 'Memenuhi (> 0)' : 'Di bawah ambang'}
                  </p>
                </div>

                <div className="rounded-[18px] bg-[#AF52DE]/[0.08] dark:bg-[#BF5AF2]/[0.16] backdrop-blur-md border border-white/50 dark:border-white/10 p-5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Imbal Hasil (IRR)
                  </span>
                  <p className="mt-2 text-xl sm:text-2xl font-bold font-kpi tabular-nums text-[#7E22CE] dark:text-[#D8B4FE]">
                    {result.irr.value !== null ? formatPercent(result.irr.value) : '—'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Target WACC {formatPercent(state.general.discountRate, 1)}
                  </p>
                </div>

                <div className="rounded-[18px] bg-[#FF9500]/[0.09] dark:bg-[#FF9F0A]/[0.16] backdrop-blur-md border border-white/50 dark:border-white/10 p-5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Waktu Balik Modal
                  </span>
                  <p className="mt-2 text-xl sm:text-2xl font-bold font-kpi tabular-nums text-[#C2410C] dark:text-[#FBBF24]">
                    {result.simplePayback.formatted}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Diskonto: {result.discountedPayback.formatted}
                  </p>
                </div>

                <div className="rounded-[18px] bg-[#34C759]/[0.09] dark:bg-[#30D158]/[0.16] backdrop-blur-md border border-white/50 dark:border-white/10 p-5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Profitability Index (PI)
                  </span>
                  <p className="mt-2 text-xl sm:text-2xl font-bold font-kpi tabular-nums text-[#15803D] dark:text-[#30D158]">
                    {formatIndex(result.pi)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {result.isPiFeasible ? 'Efisien (> 1,00x)' : 'Ambang > 1,00x'}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Ringkasan Kesimpulan
                </h3>
                <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                  {result.conclusion}
                </p>
              </div>
            </div>
          )}

          {/* SLIDE 2: Capital Needs & Investment Breakdown */}
          {slideIdx === 1 && (
            <div className="space-y-6">
              <div>
                <p className="text-xs font-semibold text-[#D97706] dark:text-[#FBBF24] uppercase tracking-wider">
                  Kebutuhan Pembiayaan
                </p>
                <h2 className="text-2xl font-bold text-[#1C1C1E] dark:text-white mt-0.5">
                  Kebutuhan Modal & Rencana Investasi Aset
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-[18px] ios-glass-tile p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Total Dana Dibutuhkan
                  </span>
                  <span className="mt-1 block text-xl font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                    {fmt(result.totalInvestmentNominal)}
                  </span>
                </div>
                <div className="rounded-[18px] ios-glass-tile p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Belanja Aset (CapEx)
                  </span>
                  <span className="mt-1 block text-xl font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                    {fmt(capexIdr)}
                  </span>
                </div>
                <div className="rounded-[18px] ios-glass-tile p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Modal Kerja Awal
                  </span>
                  <span className="mt-1 block text-xl font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                    {fmt(wcIdr)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.08] rounded-2xl">
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08] text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4 text-left font-semibold">Komponen Aset</th>
                      <th className="py-3 px-4 text-left font-semibold">Jadwal</th>
                      <th className="py-3 px-4 text-left font-semibold">Penyusutan</th>
                      <th className="py-3 px-4 text-right font-semibold">Nilai ({viewCurrency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {investmentBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500 dark:text-slate-400">
                          Belum ada item investasi aset tetap tercatat.
                        </td>
                      </tr>
                    ) : (
                      investmentBreakdown.map((item) => (
                        <tr key={item.id}>
                          <td className="py-3 px-4 font-semibold text-[#1C1C1E] dark:text-white">
                            <span>{item.name}</span>
                            {item.originalForeignAmount !== null && (
                              <span className="ml-2 text-xs font-medium text-[#007AFF] dark:text-[#64D2FF]">
                                ({formatCurrency(item.originalForeignAmount, item.currency)})
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            {item.timingLabel}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            {item.usefulLifeLabel}
                          </td>
                          <td className="py-3 px-4 text-right font-kpi tabular-nums font-bold text-[#1C1C1E] dark:text-white">
                            {fmt(item.totalIdr)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SLIDE 3: Revenue & Profitability */}
          {slideIdx === 2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#15803D] dark:text-[#30D158] uppercase tracking-wider">
                    Kinerja Usaha
                  </p>
                  <h2 className="text-2xl font-bold text-[#1C1C1E] dark:text-white mt-0.5">
                    Proyeksi Pendapatan, Biaya & Laba Bersih
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
                  Margin EBITDA {formatPercent(metrics.avgEbitdaMarginPct, 1)} · ROI {formatPercent(metrics.roiPct, 1)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div className="rounded-[16px] ios-glass-tile p-3.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Total Pendapatan ({state.general.duration} Thn)
                  </span>
                  <span className="mt-1 block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#15803D] dark:text-[#30D158]">
                    {fmt(result.totalRevenueNominal, true)}
                  </span>
                </div>
                <div className="rounded-[16px] ios-glass-tile p-3.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Total Biaya Ops
                  </span>
                  <span className="mt-1 block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#C2410C] dark:text-[#FF9F0A]">
                    {fmt(result.totalOpexNominal, true)}
                  </span>
                </div>
                <div className="rounded-[16px] ios-glass-tile p-3.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Total Laba Bersih
                  </span>
                  <span className="mt-1 block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#007AFF] dark:text-[#64D2FF]">
                    {fmt(result.totalNetProfitNominal, true)}
                  </span>
                </div>
                <div className="rounded-[16px] ios-glass-tile p-3.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Margin Laba Bersih
                  </span>
                  <span className="mt-1 block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                    {formatPercent(metrics.avgNetMarginPct, 1)}
                  </span>
                </div>
              </div>

              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={incomeChartData} margin={{ top: 10, right: 12, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                    <YAxis tick={{ fontSize: 12, fill: axisTickColor }} width={80} tickFormatter={formatChartTick} />
                    <RechartsTooltip
                      formatter={(val) => formatTooltipValue(Number(val ?? 0))}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: '13px' }} />
                    <Bar dataKey="Pendapatan" fill="#34C759" radius={[5, 5, 0, 0]} isAnimationActive animationDuration={340} animationEasing="ease-out" />
                    <Bar dataKey="Biaya" fill="#FF9500" radius={[5, 5, 0, 0]} isAnimationActive animationDuration={340} animationEasing="ease-out" />
                    <Bar dataKey="Laba Bersih" fill="#007AFF" radius={[5, 5, 0, 0]} isAnimationActive animationDuration={340} animationEasing="ease-out" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* SLIDE 4: Cumulative Cash Flow & Scenarios */}
          {slideIdx === 3 && (
            <div className="space-y-6">
              <div>
                <p className="text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] uppercase tracking-wider">
                  Arus Kas & Ketahanan
                </p>
                <h2 className="text-2xl font-bold text-[#1C1C1E] dark:text-white mt-0.5">
                  Kurva Balik Modal & Simulasi 3 Skenario
                </h2>
              </div>

              <div className="h-[235px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={cashFlowChartData} margin={{ top: 10, right: 12, left: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="pitchCumFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#34C759" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#34C759" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                    <YAxis tick={{ fontSize: 12, fill: axisTickColor }} width={80} tickFormatter={formatChartTick} />
                    <RechartsTooltip
                      formatter={(val) => formatTooltipValue(Number(val ?? 0))}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: '13px' }} />
                    <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} strokeDasharray="4 4" />
                    <Area
                      type="monotone"
                      dataKey="Arus Kas Kumulatif"
                      stroke="#34C759"
                      strokeWidth={2.5}
                      fill="url(#pitchCumFill)"
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                    <Line
                      type="monotone"
                      dataKey="PV Kumulatif"
                      stroke="#AF52DE"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3 }}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {metrics.scenarios.map(({ config, result: sRes }) => (
                  <div
                    key={config.key}
                    className={`rounded-[18px] p-4 ${
                      config.key === 'moderate'
                        ? 'bg-[#007AFF]/[0.10] dark:bg-[#0A84FF]/[0.18] backdrop-blur-md border border-[#007AFF]/25'
                        : 'ios-glass-tile'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-bold text-[#1C1C1E] dark:text-white">
                        {config.label}
                      </span>
                      <span
                        className={`text-xs font-bold ${
                          sRes.overallFeasible
                            ? 'text-[#15803D] dark:text-[#30D158]'
                            : 'text-[#C81E1E] dark:text-[#FF6961]'
                        }`}
                      >
                        {sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}
                      </span>
                    </div>
                    <p className="mt-2 text-lg font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                      NPV {fmt(sRes.npv, true)}
                    </p>
                    <p className="text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      IRR {sRes.irr.value !== null ? formatPercent(sRes.irr.value, 1) : '—'} · Rev{' '}
                      {config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SLIDE 5: Assumptions & Risk Mitigation */}
          {slideIdx === 4 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#5856D6] dark:text-[#A78BFA] uppercase tracking-wider">
                    Dasar Asumsi & Pengendalian
                  </p>
                  <h2 className="text-2xl font-bold text-[#1C1C1E] dark:text-white">
                    Asumsi Bisnis, Pasar & Mitigasi Risiko
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Asumsi Operasional Utama
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                    {state.notes?.businessAssumptions.trim() ||
                      'Belum ada catatan asumsi operasional yang ditambahkan.'}
                  </p>
                </div>
                <div className="md:border-l md:border-black/[0.06] md:dark:border-white/[0.08] md:pl-5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Target Pasar & Strategi
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                    {state.notes?.targetMarket.trim() ||
                      'Belum ada catatan target pasar yang ditambahkan.'}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
                <h3 className="text-sm font-bold text-[#1C1C1E] dark:text-white mb-3">
                  Daftar Risiko & Rencana Mitigasi ({state.notes?.risks.length ?? 0})
                </h3>
                {!state.notes || state.notes.risks.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    Belum ada profil risiko yang dicatat pada Langkah 1.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.08] rounded-2xl">
                    <table className="w-full border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08] text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-4 text-left font-semibold">Risiko</th>
                          <th className="py-2.5 px-4 text-center font-semibold">Dampak</th>
                          <th className="py-2.5 px-4 text-left font-semibold">Mitigasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                        {state.notes.risks.map((risk) => (
                          <tr key={risk.id}>
                            <td className="py-2.5 px-4 font-semibold text-[#1C1C1E] dark:text-white">
                              {risk.risk || '—'}
                            </td>
                            <td className="py-2.5 px-4 text-center">
                              <span
                                className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-md ${RISK_LEVEL_BADGE[risk.level]}`}
                              >
                                {risk.level}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                              {risk.mitigation || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Bottom Slide Navigation Bar */}
      <footer className="ios-glass-bar border-t px-3 sm:px-6 py-3">
        <div className="w-full flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={() => setSlideIdx((prev) => Math.max(0, prev - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-[12px] ios-glass-control text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Slide Sebelumnya</span>
          </button>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {SLIDE_TITLES.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setSlideIdx(idx)}
                className={`relative px-3 py-1.5 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  slideIdx === idx
                    ? 'text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-white/55 dark:hover:bg-white/[0.10]'
                }`}
              >
                {slideIdx === idx && (
                  <motion.span
                    layoutId="pitch-slide-pill"
                    transition={IOS_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[10px] bg-[#007AFF]"
                  />
                )}
                <span className="relative z-10">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={slideIdx === SLIDE_TITLES.length - 1}
            onClick={() => setSlideIdx((prev) => Math.min(SLIDE_TITLES.length - 1, prev + 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-[12px] bg-[#007AFF] text-white text-xs sm:text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#0062CC] transition-colors cursor-pointer"
          >
            <span className="hidden sm:inline">Slide Berikutnya</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
