import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  MessageSquareText,
  Presentation,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { CurrencyCode, FeasibilityResult, ProjectState } from '../types/feasibility';
import type { VisualAssetId } from '../utils/visualAssetSvgBuilder';
import { computeExecutiveMetrics } from '../utils/executiveMetrics';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
} from '../utils/currencies';
import {
  exportInfographicToPdf,
  exportNarrativeToPdf,
  exportToExcel,
  exportToPdf,
} from '../utils/exportUtils';
import { ExportReportMenu } from '../components/ExportReportMenu';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from '../utils/formatters';
import { AnimatePresence, motion } from 'motion/react';
import { AutoScrollText } from './AutoScrollText';
import { AnimatedNumber, IOS_SPRING, IOS_SPRING_SNAPPY, PROMOTION_EASE } from './MotionPrimitives';
import { ExplainSectionButton } from './ExplainSectionButton';
import {
  buildCashflowCurveExplainRequest,
  buildDriverBreakdownExplainRequest,
  buildFinancialRatiosExplainRequest,
  buildKpiOverviewExplainRequest,
  buildRevenueOpexProfitExplainRequest,
  buildScenarioComparisonExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface ExecutiveDashboardProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onNavigateStep: (step: number, sectionId?: string) => void;
  onOpenChartBuilder: () => void;
  onOpenPitchView?: () => void;
  onOpenVideoSummary?: () => void;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onOpenAiAdvisor?: () => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
  onChangeDisplayCurrency?: (currency: CurrencyCode) => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
  readOnly?: boolean;
}

type TrendChartMode = 'cashflow_curve' | 'income_vs_cost';
type DriverCategory = 'revenue' | 'opex' | 'investment';

const DRIVER_COLORS = [
  '#007AFF',
  '#34C759',
  '#FF9500',
  '#AF52DE',
  '#00C7BE',
  '#FF3B30',
];

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  state,
  result,
  isDark,
  onNavigateStep,
  onOpenChartBuilder,
  onOpenPitchView,
  onOpenVideoSummary,
  onOpenVisualAssets,
  onOpenAiAdvisor,
  onExplainSection,
  onChangeDisplayCurrency,
  onNotify,
  readOnly = false,
}) => {
  const [trendMode, setTrendMode] = useState<TrendChartMode>('cashflow_curve');
  const [driverTab, setDriverTab] = useState<DriverCategory>('revenue');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(
    state.general.displayCurrency,
  );
  const fmtMoney = (
    amountInIdr: number,
    options?: { compact?: boolean },
  ): string =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const metrics = useMemo(
    () => computeExecutiveMetrics(state, result),
    [state, result],
  );

  const cashFlowTrendData = useMemo(
    () =>
      result.cashFlows.map((cf) => ({
        name: `Thn ${cf.yearIndex}`,
        'Arus Kas Kumulatif': Math.round(cf.cumulativeCashFlow),
        'PV Kumulatif (NPV)': Math.round(cf.cumulativePv),
        'Arus Kas Bersih': Math.round(cf.netCashFlow),
      })),
    [result.cashFlows],
  );

  const incomeVsCostData = useMemo(
    () =>
      result.cashFlows
        .filter((cf) => cf.yearIndex >= 1)
        .map((cf) => ({
          name: `Thn ${cf.yearIndex}`,
          Pendapatan: Math.round(cf.totalRevenue),
          'Biaya Operasional': Math.round(cf.totalOpex),
          'Laba Bersih': Math.round(cf.netIncome),
        })),
    [result.cashFlows],
  );

  const activeDrivers = useMemo(() => {
    if (driverTab === 'revenue') return metrics.revenueDrivers;
    if (driverTab === 'opex') return metrics.opexDrivers;
    return metrics.investmentDrivers;
  }, [driverTab, metrics]);

  const activeDriverTargetStep = driverTab === 'revenue' ? 2 : driverTab === 'opex' ? 4 : 3;
  const activeDriverTotal = useMemo(
    () => activeDrivers.reduce((sum, item) => sum + item.amount, 0),
    [activeDrivers],
  );

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#E5E7EB';
  const tooltipStyle = useMemo(
    () => ({
      borderRadius: '14px',
      border: isDark ? '1px solid rgba(255,255,255,0.16)' : '1px solid rgba(255,255,255,0.75)',
      backgroundColor: isDark ? 'rgba(24, 28, 42, 0.84)' : 'rgba(255, 255, 255, 0.84)',
      backdropFilter: 'blur(16px)',
      WebkitBackdropFilter: 'blur(16px)',
      color: isDark ? '#F5F5F7' : '#1C1C1E',
      fontSize: '13px',
      boxShadow: isDark ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px rgba(15,23,42,0.10)',
    }),
    [isDark],
  );

  const simplePaybackChartLabel = useMemo(() => {
    if (!result.simplePayback.achieved || result.simplePayback.totalYears === null) {
      return null;
    }
    const nearestYear = Math.min(
      state.general.duration,
      Math.max(0, Math.ceil(result.simplePayback.totalYears)),
    );
    return `Thn ${nearestYear}`;
  }, [result.simplePayback, state.general.duration]);

  const handleDownloadExcel = async () => {
    try {
      await exportToExcel(state, result);
      const msg = 'Kertas kerja Excel (7 sheet) diunduh.';
      setExportNotice(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat file Excel. Silakan coba lagi.';
      setExportNotice(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const handleDownloadPdf = async () => {
    try {
      await exportToPdf(state, result);
      const msg = 'Laporan eksekutif PDF diunduh.';
      setExportNotice(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat file PDF. Silakan coba lagi.';
      setExportNotice(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const handleDownloadInfographicPdf = async () => {
    try {
      await exportInfographicToPdf(state, result);
      const msg = 'Infografis PDF (2 halaman visual) diunduh.';
      setExportNotice(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat Infografis PDF. Silakan coba lagi.';
      setExportNotice(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const handleDownloadNarrativePdf = async () => {
    try {
      const { usedAi } = await exportNarrativeToPdf(state, result);
      const msg = usedAi
        ? 'Laporan Narasi PDF (AI 7 bagian) berhasil diunduh.'
        : 'Laporan Narasi PDF (7 bagian) berhasil dibuat dan diunduh.';
      setExportNotice(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat Laporan Narasi PDF. Silakan coba lagi.';
      setExportNotice(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportNotice(null), 4000);
  };

  const customChartsCount = state.customCharts?.length ?? 0;

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="executive-dashboard">
      {/* Band 1: Executive Verdict Hero Banner */}
      <section className="ios-surface relative z-30 transition-colors">
        <div
          className={`group relative rounded-[22px] px-5 py-5 sm:px-7 sm:py-6 text-white backdrop-blur-2xl ring-1 ring-inset ring-white/30 transition-colors duration-200 ${
            result.overallFeasible
              ? 'bg-gradient-to-br from-[#0B7268]/78 via-[#059669]/74 to-[#0284C7]/78 shadow-[inset_0_1px_0_rgba(255,255,255,0.36),0_14px_36px_rgba(5,150,105,0.22)]'
              : 'bg-gradient-to-br from-[#BE123C]/78 via-[#E11D48]/74 to-[#EA580C]/78 shadow-[inset_0_1px_0_rgba(255,255,255,0.36),0_14px_36px_rgba(225,29,72,0.22)]'
          }`}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 overflow-hidden rounded-[22px] pointer-events-none"
          >
            <div className="ios-hero-orb-a absolute -right-16 -top-16 w-72 h-72 rounded-full" />
            <div className="ios-hero-orb-b absolute right-32 -bottom-20 w-52 h-52 rounded-full" />
            <div className="ios-hero-sheen print:hidden" />
          </div>

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0 flex-1 max-w-2xl space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-white/90 font-medium">
                <motion.span
                  key={result.overallFeasible ? 'feasible' : 'not-feasible'}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.16, ease: PROMOTION_EASE }}
                  className="inline-flex items-center gap-1.5 font-bold tracking-wide text-white"
                >
                  {result.overallFeasible ? (
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK'} (
                    {metrics.feasibleCriteriaCount}/4 Kriteria)
                  </span>
                </motion.span>
                <span aria-hidden="true">·</span>
                <span className="font-kpi tabular-nums">
                  {state.general.baseYear}–{state.general.baseYear + state.general.duration} (
                  {state.general.duration} Thn)
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-kpi tabular-nums">
                  WACC {formatPercent(state.general.discountRate, 1)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-kpi tabular-nums">
                  Modal {fmtMoney(result.totalInvestmentNominal, { compact: true })}
                </span>
              </div>

              <h1 className="text-[22px] sm:text-[28px] lg:text-[30px] leading-tight font-bold tracking-tight text-white [text-wrap:balance] break-words">
                {state.general.projectName.trim() || 'Proyek Investasi Tanpa Nama'}
              </h1>

              <p className="text-[13px] sm:text-sm text-white/90 leading-relaxed text-justify">
                {result.conclusion}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2 w-full lg:w-auto shrink-0">
              {onOpenAiAdvisor && (
                <button
                  type="button"
                  onClick={onOpenAiAdvisor}
                  className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white/16 backdrop-blur-md text-white border border-white/25 text-xs sm:text-sm font-semibold hover:bg-white/25 active:scale-[0.965] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquareText className="w-4 h-4 text-[#64D2FF]" aria-hidden="true" />
                  <span>Tanya AI</span>
                </button>
              )}
              {onOpenPitchView && (
                <button
                  type="button"
                  onClick={onOpenPitchView}
                  className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white/16 backdrop-blur-md text-white border border-white/25 text-xs sm:text-sm font-semibold hover:bg-white/25 active:scale-[0.965] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Presentation className="w-4 h-4 text-[#64D2FF]" aria-hidden="true" />
                  <span>Presentasi</span>
                </button>
              )}
              <div className="col-span-2 sm:col-span-1">
                <ExportReportMenu
                  onDownloadExcel={handleDownloadExcel}
                  onDownloadInfographicPdf={handleDownloadInfographicPdf}
                  onDownloadPdf={handleDownloadPdf}
                  onDownloadNarrativePdf={handleDownloadNarrativePdf}
                  onOpenVideoSummary={onOpenVideoSummary}
                  onOpenVisualAssets={() => onOpenVisualAssets?.('kpi_scorecard')}
                  variant="hero"
                />
              </div>
            </div>
          </div>

          {exportNotice && (
            <div
              role="status"
              className="relative z-10 mt-3 rounded-xl bg-black/25 backdrop-blur-sm px-3.5 py-1.5 text-xs text-white font-medium inline-block"
            >
              {exportNotice}
            </div>
          )}
        </div>
      </section>

      {/* Helpful Quick-Start Bar when project has no data yet */}
      {!readOnly && result.totalRevenueNominal === 0 && result.totalInvestmentNominal === 0 && (
        <div className="ios-surface px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
          <div>
            <p className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
              Proyek masih kosong — mulai isi data dalam 4 langkah mudah
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed text-justify">
              Lengkapi Info Dasar, Pendapatan, Investasi, dan Biaya Operasional untuk melihat hasil kelayakan secara otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateStep(1)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[12px] bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Mulai Langkah 1</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Dedicated Currency Utility Bar */}
      {onChangeDisplayCurrency && (
        <div className="ios-surface px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Mata Uang Tampilan Ringkasan
          </span>
          <label className="inline-flex items-center gap-1.5 rounded-[10px] ios-glass-control px-3 py-1.5 min-h-[36px] text-xs focus-within:ring-2 focus-within:ring-[#007AFF]/50">
            <span className="font-medium text-slate-500 dark:text-slate-400">
              Mata uang:
            </span>
            <select
              aria-label="Mata uang ringkasan"
              value={displayCurrency}
              onChange={(e) => onChangeDisplayCurrency(e.target.value as CurrencyCode)}
              className="bg-transparent font-semibold text-[#1C1C1E] dark:text-white focus:outline-none cursor-pointer"
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option
                  key={code}
                  value={code}
                  className="text-[#1C1C1E] bg-white dark:bg-[#1C1C1E] dark:text-white"
                >
                  {CURRENCY_META[code].shortLabel}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Band 2: 4 Balanced Executive KPI Cards */}
      <section aria-label="Indikator Utama Kelayakan Investasi" className="space-y-2.5">
        {onExplainSection && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              4 Indikator Kelayakan Utama
            </span>
            <ExplainSectionButton
              label="Jelaskan 4 KPI"
              title="Jelaskan arti angka NPV, IRR, Payback, dan PI proyek ini dengan AI"
              testId="explain-exec-kpi"
              onClick={() =>
                onExplainSection(buildKpiOverviewExplainRequest(state, result))
              }
            />
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* 1. NPV — Calm Sky Blue */}
        <motion.div
          data-testid="exec-kpi-npv"
          role="button"
          tabIndex={0}
          title="Lihat rincian tabel arus kas & PV kumulatif"
          onClick={() => onNavigateStep(5, 'section-cashflow-table')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateStep(5, 'section-cashflow-table');
            }
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
          whileTap={{ scale: 0.985, transition: IOS_SPRING_SNAPPY }}
          transition={{ duration: 0.22, delay: 0, ease: PROMOTION_EASE }}
          className="group gpu-layer relative overflow-hidden rounded-[20px] border border-white/80 dark:border-[#38BDF8]/25 bg-gradient-to-br from-[#EFF6FF]/78 via-white/62 to-[#DBEAFE]/72 dark:from-[#162742]/74 dark:via-[#142035]/62 dark:to-[#0E192B]/74 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_24px_-4px_rgba(37,99,235,0.10)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_-6px_rgba(0,0,0,0.45)] p-4 sm:p-5 flex flex-col justify-between transition-colors duration-150 hover:border-[#60A5FA]/80 dark:hover:border-[#38BDF8]/45 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF]"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#3B82F6]/75 to-[#38BDF8]/75"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              <span className="w-7 h-7 rounded-[9px] bg-[#007AFF]/14 dark:bg-[#0A84FF]/22 text-[#0066CC] dark:text-[#64D2FF] flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Net Present Value</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap px-2 py-0.5 rounded-[8px] ${
                result.isNpvFeasible
                  ? 'bg-[#34C759]/14 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                  : 'bg-[#FF3B30]/14 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
              }`}
            >
              {result.isNpvFeasible ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{result.isNpvFeasible ? 'Layak' : 'Tidak'}</span>
            </span>
          </div>
          <div className="mt-3.5 min-w-0">
            <AutoScrollText
              as="p"
              className={`text-xl sm:text-[25px] leading-tight font-extrabold font-kpi tabular-nums tracking-tight ${
                result.npv >= 0
                  ? 'text-[#0F172A] dark:text-white'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              <AnimatedNumber value={result.npv} format={(v) => fmtMoney(v)} />
            </AutoScrollText>
            <div className="mt-1 flex items-center justify-between gap-2">
              <AutoScrollText as="p" className="text-xs text-slate-600 dark:text-slate-400 font-kpi tabular-nums min-w-0 flex-1">
                PV Masuk{' '}
                <AnimatedNumber
                  value={result.pvOperatingInflow}
                  format={(v) => fmtMoney(v, { compact: true })}
                />
              </AutoScrollText>
              <ArrowUpRight
                className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[transform,color] duration-150 shrink-0"
                aria-hidden="true"
              />
            </div>
          </div>
        </motion.div>

        {/* 2. IRR — Calm Soft Lavender */}
        <motion.div
          data-testid="exec-kpi-irr"
          role="button"
          tabIndex={0}
          title="Buka simulasi sensitivitas IRR vs WACC"
          onClick={() => onNavigateStep(5, 'section-sensitivity-sim')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateStep(5, 'section-sensitivity-sim');
            }
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
          whileTap={{ scale: 0.985, transition: IOS_SPRING_SNAPPY }}
          transition={{ duration: 0.22, delay: 0.03, ease: PROMOTION_EASE }}
          className="group gpu-layer relative overflow-hidden rounded-[20px] border border-white/80 dark:border-[#A78BFA]/25 bg-gradient-to-br from-[#F5F3FF]/78 via-white/62 to-[#EDE9FE]/72 dark:from-[#211839]/74 dark:via-[#1E1731]/62 dark:to-[#161124]/74 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_24px_-4px_rgba(124,58,237,0.10)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_-6px_rgba(0,0,0,0.45)] p-4 sm:p-5 flex flex-col justify-between transition-colors duration-150 hover:border-[#A78BFA]/80 dark:hover:border-[#A78BFA]/45 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#8B5CF6]/75 to-[#A855F7]/75"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              <span className="w-7 h-7 rounded-[9px] bg-[#7C3AED]/14 dark:bg-[#8B5CF6]/24 text-[#6D28D9] dark:text-[#C4B5FD] flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>IRR</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap px-2 py-0.5 rounded-[8px] ${
                result.isIrrFeasible
                  ? 'bg-[#34C759]/14 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                  : 'bg-[#FF3B30]/14 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
              }`}
            >
              {result.isIrrFeasible ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{result.isIrrFeasible ? 'Layak' : 'Tidak'}</span>
            </span>
          </div>
          <div className="mt-3.5 min-w-0">
            <p className="text-xl sm:text-[25px] leading-tight font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white">
              <AnimatedNumber value={result.irr.value} format={(v) => formatPercent(v)} />
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <AutoScrollText as="p" className="text-xs text-slate-600 dark:text-slate-400 font-kpi tabular-nums min-w-0 flex-1">
                {metrics.irrSpreadPct !== null ? (
                  <>
                    Spread{' '}
                    <AnimatedNumber
                      value={metrics.irrSpreadPct}
                      format={(v) => `${v >= 0 ? '+' : ''}${formatPercent(v, 1)}`}
                    />{' '}
                    vs WACC
                  </>
                ) : (
                  `Batas WACC ${formatPercent(state.general.discountRate, 1)}`
                )}
              </AutoScrollText>
              <ArrowUpRight
                className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#7C3AED] dark:group-hover:text-[#C4B5FD] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[transform,color] duration-150 shrink-0"
                aria-hidden="true"
              />
            </div>
          </div>
        </motion.div>

        {/* 3. Payback Period — Calm Warm Sand */}
        <motion.div
          data-testid="exec-kpi-payback"
          role="button"
          tabIndex={0}
          title="Lihat kurva arus kas kumulatif & titik payback"
          onClick={() => onNavigateStep(5, 'section-payback-chart')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateStep(5, 'section-payback-chart');
            }
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
          whileTap={{ scale: 0.985, transition: IOS_SPRING_SNAPPY }}
          transition={{ duration: 0.22, delay: 0.06, ease: PROMOTION_EASE }}
          className="group gpu-layer relative overflow-hidden rounded-[20px] border border-white/80 dark:border-[#FBBF24]/25 bg-gradient-to-br from-[#FFFBEB]/78 via-white/62 to-[#FEF3C7]/72 dark:from-[#2B2111]/74 dark:via-[#261D11]/62 dark:to-[#1D160D]/74 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_24px_-4px_rgba(217,119,6,0.10)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_-6px_rgba(0,0,0,0.45)] p-4 sm:p-5 flex flex-col justify-between transition-colors duration-150 hover:border-[#F59E0B]/70 dark:hover:border-[#FBBF24]/45 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#F59E0B]/75 to-[#EA580C]/75"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              <span className="w-7 h-7 rounded-[9px] bg-[#F59E0B]/16 dark:bg-[#F59E0B]/22 text-[#B45309] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Payback Period</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap px-2 py-0.5 rounded-[8px] ${
                result.isPaybackFeasible
                  ? 'bg-[#34C759]/14 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                  : 'bg-[#FF9500]/16 text-[#B45309] dark:bg-[#FF9F0A]/22 dark:text-[#FBBF24]'
              }`}
            >
              {result.isPaybackFeasible ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{result.isPaybackFeasible ? 'Layak' : 'Belum'}</span>
            </span>
          </div>
          <div className="mt-3.5 space-y-1.5 min-w-0">
            <AutoScrollText as="p" className="text-xl sm:text-[25px] leading-tight font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white">
              {result.simplePayback.formatted}
            </AutoScrollText>
            {metrics.paybackHorizonRatioPct !== null && (
              <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] overflow-hidden">
                <motion.div
                  className="w-full h-full rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EA580C]"
                  style={{ transformOrigin: 'left', willChange: 'transform' }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.min(1, Math.max(0, metrics.paybackHorizonRatioPct / 100)) }}
                  transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <AutoScrollText as="p" className="text-xs text-slate-600 dark:text-slate-400 font-kpi tabular-nums min-w-0 flex-1">
                Diskonto: {result.discountedPayback.formatted}
              </AutoScrollText>
              <ArrowUpRight
                className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#D97706] dark:group-hover:text-[#FBBF24] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[transform,color] duration-150 shrink-0"
                aria-hidden="true"
              />
            </div>
          </div>
        </motion.div>

        {/* 4. Profitability Index — Calm Soft Mint */}
        <motion.div
          data-testid="exec-kpi-pi"
          role="button"
          tabIndex={0}
          title="Lihat tabel arus kas & nilai sekarang (PV)"
          onClick={() => onNavigateStep(5, 'section-cashflow-table')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateStep(5, 'section-cashflow-table');
            }
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
          whileTap={{ scale: 0.985, transition: IOS_SPRING_SNAPPY }}
          transition={{ duration: 0.22, delay: 0.09, ease: PROMOTION_EASE }}
          className="group gpu-layer relative overflow-hidden rounded-[20px] border border-white/80 dark:border-[#34D399]/25 bg-gradient-to-br from-[#ECFDF5]/78 via-white/62 to-[#D1FAE5]/72 dark:from-[#102B23]/74 dark:via-[#112620]/62 dark:to-[#0C1C17]/74 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_24px_-4px_rgba(5,150,105,0.10)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_-6px_rgba(0,0,0,0.45)] p-4 sm:p-5 flex flex-col justify-between transition-colors duration-150 hover:border-[#34D399]/80 dark:hover:border-[#34D399]/45 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#059669]"
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#10B981]/75 to-[#0D9488]/75"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              <span className="w-7 h-7 rounded-[9px] bg-[#10B981]/15 dark:bg-[#30D158]/22 text-[#047857] dark:text-[#30D158] flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Profitability Index</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap px-2 py-0.5 rounded-[8px] ${
                result.isPiFeasible
                  ? 'bg-[#34C759]/14 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                  : 'bg-[#FF3B30]/14 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
              }`}
            >
              {result.isPiFeasible ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{result.isPiFeasible ? 'Layak' : 'Tidak'}</span>
            </span>
          </div>
          <div className="mt-3.5 min-w-0">
            <p className="text-xl sm:text-[25px] leading-tight font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white">
              <AnimatedNumber value={result.pi} format={(v) => formatIndex(v)} />
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <AutoScrollText as="p" className="text-xs text-slate-600 dark:text-slate-400 font-kpi tabular-nums min-w-0 flex-1">
                {result.pi !== null ? (
                  <>
                    <AnimatedNumber value={result.pi} format={(v) => formatIndex(v)} /> per 1 unit modal
                  </>
                ) : (
                  'Ambang batas > 1,00x'
                )}
              </AutoScrollText>
              <ArrowUpRight
                className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#059669] dark:group-hover:text-[#30D158] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[transform,color] duration-150 shrink-0"
                aria-hidden="true"
              />
            </div>
          </div>
        </motion.div>
        </div>
      </section>


      {/* Band 2: Trajectory Chart + Financial Ratios Bento (Balanced 12-Col) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Trajectory Visual */}
        <div className="lg:col-span-7 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="space-y-3 mb-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                  {trendMode === 'cashflow_curve'
                    ? 'Kurva Pemulihan Modal & Arus Kas'
                    : 'Tren Pendapatan & Profitabilitas'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 font-kpi tabular-nums">
                  {trendMode === 'cashflow_curve'
                    ? `Tahun 0–${state.general.duration} · Titik Impas ${result.simplePayback.formatted}`
                    : `Total Pendapatan ${fmtMoney(result.totalRevenueNominal, { compact: true })} · Laba ${fmtMoney(result.totalNetProfitNominal, { compact: true })}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onExplainSection && (
                  <ExplainSectionButton
                    compact
                    title={
                      trendMode === 'cashflow_curve'
                        ? 'Jelaskan kurva pemulihan modal & arus kas ini dengan AI'
                        : 'Jelaskan tren pendapatan, biaya, dan laba bersih ini dengan AI'
                    }
                    testId="explain-exec-trajectory"
                    onClick={() =>
                      onExplainSection(
                        trendMode === 'cashflow_curve'
                          ? buildCashflowCurveExplainRequest(state, result)
                          : buildRevenueOpexProfitExplainRequest(state, result),
                      )
                    }
                  />
                )}
                {onOpenVisualAssets && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenVisualAssets(
                        trendMode === 'cashflow_curve' ? 'cashflow_curve' : 'revenue_opex_profit',
                      )
                    }
                    title="Ekspor grafik ini ke PNG atau SVG"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                    <span>PNG/SVG</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center">
              <div className="inline-flex items-center gap-1 p-1 rounded-[11px] ios-glass-nav max-w-full overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setTrendMode('cashflow_curve')}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    trendMode === 'cashflow_curve'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {trendMode === 'cashflow_curve' && (
                    <motion.span
                      layoutId="exec-trend-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Arus Kas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode('income_vs_cost')}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    trendMode === 'income_vs_cost'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {trendMode === 'income_vs_cost' && (
                    <motion.span
                      layoutId="exec-trend-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Laba Rugi</span>
                </button>
              </div>
            </div>
          </div>

          <div className="h-[285px] w-full" data-testid="executive-main-chart">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={trendMode}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08, ease: 'easeIn' } }}
                transition={{ duration: 0.16, ease: PROMOTION_EASE }}
                className="h-full w-full"
              >
                {trendMode === 'cashflow_curve' ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={cashFlowTrendData}
                  margin={{ top: 10, right: 12, left: 6, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="execCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34C759" stopOpacity={isDark ? 0.34 : 0.25} />
                      <stop offset="95%" stopColor="#34C759" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={gridStrokeColor}
                    vertical={false}
                  />
                  <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: axisTickColor }}
                    width={80}
                    tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
                  />
                  <RechartsTooltip
                    formatter={(value) => fmtMoney(Number(value ?? 0))}
                    labelFormatter={(label) => `Periode ${label}`}
                    contentStyle={tooltipStyle}
                  />
                  <Legend wrapperStyle={{ fontSize: '13px' }} />
                  <ReferenceLine
                    y={0}
                    stroke={isDark ? '#64748b' : '#94a3b8'}
                    strokeDasharray="4 4"
                  />
                  {simplePaybackChartLabel && (
                    <ReferenceLine
                      x={simplePaybackChartLabel}
                      stroke="#34C759"
                      strokeDasharray="3 3"
                      label={{
                        value: `Impas: ${result.simplePayback.formatted}`,
                        position: 'insideTopRight',
                        fill: isDark ? '#30D158' : '#15803D',
                        fontSize: 12,
                      }}
                    />
                  )}
                  <Bar
                    dataKey="Arus Kas Bersih"
                    fill="#007AFF"
                    fillOpacity={0.78}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Area
                    type="monotone"
                    dataKey="Arus Kas Kumulatif"
                    stroke="#34C759"
                    strokeWidth={2.5}
                    fill="url(#execCumulativeFill)"
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Line
                    type="monotone"
                    dataKey="PV Kumulatif (NPV)"
                    stroke="#AF52DE"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={{ r: 3 }}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={incomeVsCostData}
                  margin={{ top: 10, right: 12, left: 6, bottom: 2 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={gridStrokeColor}
                    vertical={false}
                  />
                  <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: axisTickColor }}
                    width={80}
                    tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
                  />
                  <RechartsTooltip
                    formatter={(value) => fmtMoney(Number(value ?? 0))}
                    labelFormatter={(label) => `Periode ${label}`}
                    contentStyle={tooltipStyle}
                  />
                  <Legend wrapperStyle={{ fontSize: '13px' }} />
                  <Bar
                    dataKey="Pendapatan"
                    fill="#34C759"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Biaya Operasional"
                    fill="#FF9500"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Laba Bersih"
                    fill="#007AFF"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Right: 2x3 Visual Financial Ratios Bento */}
        <div className="lg:col-span-5 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                Rasio Keuangan Utama
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Ringkasan efisiensi, profitabilitas &amp; imbal hasil proyek
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
              {onExplainSection && (
                <ExplainSectionButton
                  compact
                  title="Jelaskan rasio keuangan utama proyek ini dengan AI"
                  testId="explain-exec-ratios"
                  onClick={() =>
                    onExplainSection(
                      buildFinancialRatiosExplainRequest(state, result, 'margins'),
                    )
                  }
                />
              )}
              {onOpenVisualAssets && (
                <button
                  type="button"
                  onClick={() => onOpenVisualAssets('financial_ratios')}
                  title="Ekspor kartu rasio ini ke PNG atau SVG"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>PNG/SVG</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-4 flex-1">
            {/* 1. EBITDA Margin */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Margin EBITDA
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#15803D] dark:text-[#30D158]">
                  <AnimatedNumber
                    value={metrics.avgEbitdaMarginPct}
                    format={(v) => formatPercent(v, 1)}
                  />
                </span>
                <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] overflow-hidden">
                  <motion.div
                    className="w-full h-full rounded-full bg-[#34C759] dark:bg-[#30D158]"
                    style={{ transformOrigin: 'left', willChange: 'transform' }}
                    initial={{ scaleX: 0 }}
                    animate={{
                      scaleX: Math.min(1, Math.max(0, metrics.avgEbitdaMarginPct / 100)),
                    }}
                    transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Net Profit Margin */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Margin Laba Bersih
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#007AFF] dark:text-[#64D2FF]">
                  <AnimatedNumber
                    value={metrics.avgNetMarginPct}
                    format={(v) => formatPercent(v, 1)}
                  />
                </span>
                <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] overflow-hidden">
                  <motion.div
                    className="w-full h-full rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                    style={{ transformOrigin: 'left', willChange: 'transform' }}
                    initial={{ scaleX: 0 }}
                    animate={{
                      scaleX: Math.min(1, Math.max(0, metrics.avgNetMarginPct / 100)),
                    }}
                    transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                  />
                </div>
              </div>
            </div>

            {/* 3. Total ROI */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ROI Kumulatif
              </span>
              <div className="mt-2">
                <span
                  className={`block text-base sm:text-lg font-bold font-kpi tabular-nums ${
                    metrics.roiPct >= 0
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  <AnimatedNumber value={metrics.roiPct} format={(v) => formatPercent(v, 1)} />
                </span>
                <AutoScrollText className="text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums mt-0.5">
                  Laba{' '}
                  <AnimatedNumber
                    value={result.totalNetProfitNominal}
                    format={(v) => fmtMoney(v, { compact: true })}
                  />
                </AutoScrollText>
              </div>
            </div>

            {/* 4. Opex Ratio */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Opex Ratio
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#C2410C] dark:text-[#FF9F0A]">
                  <AnimatedNumber
                    value={metrics.operatingRatioPct}
                    format={(v) => formatPercent(v, 1)}
                  />
                </span>
                <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.1] overflow-hidden">
                  <motion.div
                    className="w-full h-full rounded-full bg-[#FF9500] dark:bg-[#FF9F0A]"
                    style={{ transformOrigin: 'left', willChange: 'transform' }}
                    initial={{ scaleX: 0 }}
                    animate={{
                      scaleX: Math.min(1, Math.max(0, metrics.operatingRatioPct / 100)),
                    }}
                    transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                  />
                </div>
              </div>
            </div>

            {/* 5. CAGR Pendapatan */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                CAGR Pendapatan
              </span>
              <div className="mt-2">
                <span className="block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                  <AnimatedNumber
                    value={metrics.revenueCagrPct}
                    format={(v) => `${v >= 0 ? '+' : ''}${formatPercent(v, 1)}`}
                  />
                </span>
                <AutoScrollText className="text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums mt-0.5">
                  {metrics.peakRevenueYear
                    ? `Puncak Thn ${metrics.peakRevenueYear.yearIndex}`
                    : 'Tahunan'}
                </AutoScrollText>
              </div>
            </div>

            {/* 6. Sisa Masa Produktif */}
            <div className="rounded-[16px] ios-glass-tile p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Masa Produktif
              </span>
              <div className="mt-2">
                <span className="block text-base sm:text-lg font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                  <AnimatedNumber
                    value={metrics.remainingProductiveYears}
                    format={(v) => `${v.toFixed(1).replace('.', ',')} Thn`}
                  />
                </span>
                <AutoScrollText className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pasca balik modal
                </AutoScrollText>
              </div>
            </div>
          </div>

          <div className="pt-3 mt-4 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
              Horizon {state.general.duration} tahun operasi
            </span>
            <button
              type="button"
              onClick={() => onNavigateStep(5, 'section-cashflow-table')}
              className="inline-flex items-center gap-1 font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Tabel Arus Kas</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Band 3: Concise Structure Donut + Scenario Snapshot */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Driver Ring Donut + Top Contributors */}
        <div className="lg:col-span-6 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="space-y-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                  Struktur Penggerak Utama
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 font-kpi tabular-nums">
                  Total: {fmtMoney(activeDriverTotal)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onExplainSection && activeDrivers.length > 0 && (
                  <ExplainSectionButton
                    compact
                    title="Jelaskan struktur penggerak utama ini dengan AI"
                    testId="explain-exec-drivers"
                    onClick={() =>
                      onExplainSection(
                        buildDriverBreakdownExplainRequest(state, result, driverTab),
                      )
                    }
                  />
                )}
                {onOpenVisualAssets && (
                  <button
                    type="button"
                    onClick={() => onOpenVisualAssets('driver_breakdown')}
                    title="Ekspor struktur penggerak ini ke PNG atau SVG"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                    <span>PNG/SVG</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center">
              <div className="inline-flex items-center gap-1 p-1 rounded-[12px] ios-glass-nav max-w-full overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setDriverTab('revenue')}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    driverTab === 'revenue'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {driverTab === 'revenue' && (
                    <motion.span
                      layoutId="exec-driver-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Pendapatan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDriverTab('opex')}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    driverTab === 'opex'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {driverTab === 'opex' && (
                    <motion.span
                      layoutId="exec-driver-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Biaya Ops</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDriverTab('investment')}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    driverTab === 'investment'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {driverTab === 'investment' && (
                    <motion.span
                      layoutId="exec-driver-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Modal</span>
                </button>
              </div>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={driverTab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08, ease: 'easeIn' } }}
              transition={{ duration: 0.16, ease: PROMOTION_EASE }}
            >
          {activeDrivers.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Belum ada komponen bernilai positif untuk kategori ini.
              </p>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onNavigateStep(activeDriverTargetStep)}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
                >
                  <span>Tambah Komponen</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pt-4">
              <div className="sm:col-span-5 relative h-[195px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeDrivers}
                      dataKey="amount"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius="58%"
                      outerRadius="88%"
                      paddingAngle={3}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    >
                      {activeDrivers.map((entry, idx) => (
                        <Cell
                          key={entry.id}
                          fill={DRIVER_COLORS[idx % DRIVER_COLORS.length]}
                          stroke="none"
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip
                      formatter={(value, _name, props) => {
                        const pct = Number(props?.payload?.sharePct ?? 0).toFixed(1);
                        return `${fmtMoney(Number(value ?? 0))} (${pct}%)`;
                      }}
                      contentStyle={tooltipStyle}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Total
                  </span>
                  <AutoScrollText
                    align="center"
                    className="text-xs sm:text-sm font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white max-w-[105px]"
                  >
                    <AnimatedNumber
                      value={activeDriverTotal}
                      format={(v) => fmtMoney(v, { compact: true })}
                    />
                  </AutoScrollText>
                </div>
              </div>

              <div className="sm:col-span-7 divide-y divide-black/[0.05] dark:divide-white/[0.07] min-w-0">
                {activeDrivers.slice(0, 4).map((item, idx) => {
                  const color = DRIVER_COLORS[idx % DRIVER_COLORS.length];
                  return (
                    <div
                      key={item.id}
                      className="py-2 first:pt-1.5 last:pb-1.5 px-2 -mx-2 rounded-[12px] hover:bg-[#007AFF]/[0.04] dark:hover:bg-white/[0.045] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <AutoScrollText className="font-medium text-[#1C1C1E] dark:text-slate-100">
                            {item.name}
                          </AutoScrollText>
                        </div>
                        <span className="font-kpi tabular-nums font-semibold text-[#1C1C1E] dark:text-white shrink-0">
                          {formatPercent(item.sharePct, 1)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 pl-4.5">
                        <div className="flex-1 h-1 rounded-full bg-black/[0.07] dark:bg-white/[0.10] overflow-hidden">
                          <motion.div
                            className="w-full h-full rounded-full"
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.min(1, Math.max(0, item.sharePct / 100)) }}
                            transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                            style={{
                              transformOrigin: 'left',
                              willChange: 'transform',
                              backgroundColor: color,
                            }}
                          />
                        </div>
                        <span className="text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {fmtMoney(item.amount, { compact: true })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
            </motion.div>
          </AnimatePresence>

          <div className="pt-3 mt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-slate-400">
              {activeDrivers.length} komponen tercatat
            </span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onNavigateStep(activeDriverTargetStep)}
                className="inline-flex items-center gap-1 font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Kelola Data</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Right: 3-Card Scenario Stress Snapshot + Quick Links */}
        <div className="lg:col-span-6 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                  Uji Ketahanan Skenario
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Perbandingan NPV &amp; IRR pada kondisi Pesimis, Moderat, dan Optimis
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                {onExplainSection && (
                  <ExplainSectionButton
                    compact
                    title="Jelaskan perbandingan 3 skenario ini dengan AI"
                    testId="explain-exec-scenarios"
                    onClick={() =>
                      onExplainSection(
                        buildScenarioComparisonExplainRequest(state, metrics.scenarios),
                      )
                    }
                  />
                )}
                {onOpenVisualAssets && (
                  <button
                    type="button"
                    onClick={() => onOpenVisualAssets('scenario_comparison')}
                    title="Ekspor kartu perbandingan skenario ini ke PNG atau SVG"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                    <span>PNG/SVG</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4">
              {metrics.scenarios.map(({ config, result: sRes }, idx) => {
                const isModerate = config.key === 'moderate';
                return (
                  <motion.div
                    key={config.key}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
                    transition={{ duration: 0.2, delay: idx * 0.03, ease: PROMOTION_EASE }}
                    className={`gpu-layer rounded-[16px] p-3.5 flex flex-col justify-between transition-colors ${
                      isModerate
                        ? 'bg-[#007AFF]/[0.12] dark:bg-[#0A84FF]/[0.20] backdrop-blur-md border border-[#007AFF]/25 dark:border-[#0A84FF]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'ios-glass-tile'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white">
                        {config.label}
                      </span>
                      {sRes.overallFeasible ? (
                        <CheckCircle2
                          className="w-4 h-4 text-[#34C759] dark:text-[#30D158] shrink-0"
                          aria-label="Layak"
                        />
                      ) : (
                        <AlertCircle
                          className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0"
                          aria-label="Tidak Layak"
                        />
                      )}
                    </div>

                    <div className="mt-3 space-y-1">
                      <span
                        className={`block text-base sm:text-lg font-bold font-kpi tabular-nums ${
                          sRes.npv >= 0
                            ? 'text-[#15803D] dark:text-[#30D158]'
                            : 'text-[#C81E1E] dark:text-[#FF6961]'
                        }`}
                      >
                        <AnimatedNumber
                          value={sRes.npv}
                          format={(v) => fmtMoney(v, { compact: true })}
                        />
                      </span>
                      <span className="block text-xs font-kpi tabular-nums text-slate-600 dark:text-slate-300">
                        IRR{' '}
                        <AnimatedNumber
                          value={sRes.irr.value}
                          format={(v) => formatPercent(v, 1)}
                          fallback="—"
                        />
                      </span>
                    </div>

                    <span className="mt-2.5 block text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400">
                      Rev {config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`} · Opex{' '}
                      {config.opexDeltaPct >= 0 ? `+${config.opexDeltaPct}%` : `${config.opexDeltaPct}%`}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 mt-4 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
              Risiko: {metrics.totalRisks} tercatat · {customChartsCount} grafik kustom
            </span>
            <div className="flex items-center gap-3">
              {!readOnly && (
                <button
                  type="button"
                  onClick={onOpenChartBuilder}
                  className="inline-flex items-center gap-1 font-semibold text-[#0F766E] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Buat Grafik</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateStep(5)}
                className="inline-flex items-center gap-1 font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Simulasi ±30%</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
