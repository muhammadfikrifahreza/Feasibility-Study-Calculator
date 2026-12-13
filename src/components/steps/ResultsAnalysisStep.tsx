import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import {
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  ChevronRight,
  SlidersHorizontal,
  TrendingUp,
  Layers,
  Receipt,
  ShieldAlert,
  Pencil,
  Presentation,
  MessageSquareText,
  Image as ImageIcon,
} from 'lucide-react';
import type {
  CurrencyCode,
  CustomChartConfig,
  FeasibilityResult,
  ProjectState,
  RiskLevel,
} from '../../types/feasibility';
import type { VisualAssetId } from '../../utils/visualAssetSvgBuilder';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
} from '../../utils/currencies';
import { calculateSensitivityResult } from '../../utils/feasibilityEngine';
import {
  exportInfographicToPdf,
  exportNarrativeToPdf,
  exportToCsv,
  exportToExcel,
  exportToPdf,
} from '../../utils/exportUtils';
import { ExportReportMenu } from '../ExportReportMenu';
import { formatDisplayCurrency, formatIndex, formatPercent } from '../../utils/formatters';
import { InfoTooltip } from '../InfoTooltip';
import { ScenarioComparisonSection } from '../ScenarioComparisonSection';
import { CustomChartBuilder } from '../CustomChartBuilder';
import { FinancialRatiosSection } from '../FinancialRatiosSection';
import { BreakEvenSwitchingSection } from '../BreakEvenSwitchingSection';
import { TornadoAndMatrixSection } from '../TornadoAndMatrixSection';
import { AnimatePresence, motion } from 'motion/react';
import { AutoScrollText } from '../AutoScrollText';
import { MiniSparkline } from '../MiniSparkline';
import { AnimatedNumber, RevealSection, SMOOTH_EASE } from '../MotionPrimitives';
import { ExplainSectionButton } from '../ExplainSectionButton';
import {
  buildCashflowCurveExplainRequest,
  buildCashflowTableExplainRequest,
  buildOverallConclusionExplainRequest,
  buildRevenueOpexProfitExplainRequest,
  buildSensitivitySimExplainRequest,
  type AiSectionExplainRequest,
} from '../../utils/aiSectionExplain';

const RISK_LEVEL_BADGE: Record<RiskLevel, string> = {
  Rendah: 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]',
  Sedang: 'bg-[#FF9500]/15 text-[#B45309] dark:bg-[#FF9F0A]/20 dark:text-[#FBBF24]',
  Tinggi: 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
};

interface ResultsAnalysisStepProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onNavigateStep: (step: number) => void;
  onChangeCustomCharts: (charts: CustomChartConfig[]) => void;
  chartBuilderOpenSignal?: number;
  onOpenPitchView?: () => void;
  onOpenVideoSummary?: () => void;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onOpenAiAdvisor?: () => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
  onChangeDisplayCurrency?: (currency: CurrencyCode) => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
  readOnly?: boolean;
}

export const ResultsAnalysisStep: React.FC<ResultsAnalysisStepProps> = ({
  state,
  result,
  isDark,
  onNavigateStep,
  onChangeCustomCharts,
  chartBuilderOpenSignal = 0,
  onOpenPitchView,
  onOpenVideoSummary,
  onOpenVisualAssets,
  onOpenAiAdvisor,
  onExplainSection,
  onChangeDisplayCurrency,
  onNotify,
  readOnly = false,
}) => {
  const [revenueDeltaPct, setRevenueDeltaPct] = useState<number>(0);
  const [opexDeltaPct, setOpexDeltaPct] = useState<number>(0);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [cashFlowRowMode, setCashFlowRowMode] = useState<'all' | 'summary'>('all');
  const [cashFlowChunkIndex, setCashFlowChunkIndex] = useState<number>(-1);
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (
    amountInIdr: number,
    options?: { compact?: boolean },
  ): string => formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const handleDownloadExcel = async () => {
    try {
      await exportToExcel(state, result);
      const msg = 'Kertas kerja Excel lengkap (7 sheet) berhasil dibuat dan diunduh.';
      setExportMessage(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat file Excel. Silakan coba lagi.';
      setExportMessage(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleDownloadPdf = async () => {
    try {
      await exportToPdf(state, result);
      const msg = 'Laporan PDF berhasil dibuat dan diunduh.';
      setExportMessage(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat file PDF. Silakan coba lagi.';
      setExportMessage(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleDownloadInfographicPdf = async () => {
    try {
      await exportInfographicToPdf(state, result);
      const msg = 'Infografis PDF visual (2 halaman) berhasil dibuat dan diunduh.';
      setExportMessage(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat Infografis PDF. Silakan coba lagi.';
      setExportMessage(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleDownloadNarrativePdf = async () => {
    try {
      const { usedAi } = await exportNarrativeToPdf(state, result);
      const msg = usedAi
        ? 'Laporan Narasi PDF (AI 7 bagian) berhasil dibuat dan diunduh.'
        : 'Laporan Narasi PDF (7 bagian) berhasil dibuat dan diunduh.';
      setExportMessage(msg);
      onNotify?.(msg, 'success');
    } catch {
      const msg = 'Gagal membuat Laporan Narasi PDF. Silakan coba lagi.';
      setExportMessage(msg);
      onNotify?.(msg, 'info');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleBrowserPrint = () => {
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    try {
      window.print();
      if (inIframe) {
        setExportMessage(
          'Jika dialog cetak tidak muncul di pratinjau, gunakan tombol "Infografis PDF" atau "Laporan PDF" di samping.',
        );
        window.setTimeout(() => setExportMessage(null), 5000);
      }
    } catch {
      setExportMessage(
        'Browser membatasi cetak langsung; gunakan tombol "Infografis PDF" atau "Laporan PDF" untuk menyimpan laporan.',
      );
      window.setTimeout(() => setExportMessage(null), 5000);
    }
  };

  const sensitivity = useMemo(
    () => calculateSensitivityResult(state, revenueDeltaPct, opexDeltaPct),
    [state, revenueDeltaPct, opexDeltaPct],
  );

  const npvDelta = sensitivity.npv - result.npv;

  // Chart 1: Pendapatan vs Biaya Operasional per Tahun (Years 1..N)
  const revenueVsCostData = useMemo(
    () =>
      result.cashFlows
        .filter((cf) => cf.yearIndex >= 1)
        .map((cf) => ({
          name: `Thn ${cf.yearIndex}`,
          calendarYear: cf.calendarYear,
          Pendapatan: Math.round(cf.totalRevenue),
          'Biaya Operasional': Math.round(cf.totalOpex),
          'Laba Bersih': Math.round(cf.netIncome),
        })),
    [result.cashFlows],
  );

  // Chart 2: Arus Kas Kumulatif (Years 0..N)
  const cumulativeCashFlowData = useMemo(
    () =>
      result.cashFlows.map((cf) => ({
        name: `Thn ${cf.yearIndex}`,
        yearIndex: cf.yearIndex,
        'Arus Kas Kumulatif': Math.round(cf.cumulativeCashFlow),
        'PV Kumulatif': Math.round(cf.cumulativePv),
      })),
    [result.cashFlows],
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

  const revenueItemNames = state.revenues.map((r) => r.name || 'Sumber Pendapatan');
  const opexItemNames = state.opex.map((o) => o.name || 'Biaya Operasional');

  const cashFlowChunkSize = 6;
  const cashFlowChunks = useMemo(() => {
    if (result.cashFlows.length <= 8) return [];
    return Array.from(
      { length: Math.ceil(result.cashFlows.length / cashFlowChunkSize) },
      (_, chunkIdx) => {
        const start = chunkIdx * cashFlowChunkSize;
        const end = Math.min(result.cashFlows.length, start + cashFlowChunkSize);
        const firstYear = result.cashFlows[start]?.yearIndex ?? start;
        const lastYear = result.cashFlows[end - 1]?.yearIndex ?? end - 1;
        return {
          index: chunkIdx,
          label: `Thn ${firstYear}–${lastYear}`,
          items: result.cashFlows.slice(start, end),
        };
      },
    );
  }, [result.cashFlows]);

  const visibleCashFlows =
    cashFlowChunkIndex >= 0 && cashFlowChunks[cashFlowChunkIndex]
      ? cashFlowChunks[cashFlowChunkIndex].items
      : result.cashFlows;
  const showDetailCashFlowRows = cashFlowRowMode === 'all';

  const pillarCards: Array<{
    step: number;
    title: string;
    metric: string;
    metricNumeric?: number;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    tint: string;
  }> = [
    {
      step: 1,
      title: 'Parameter Umum',
      metric: `${state.general.duration} Thn · WACC ${formatPercent(state.general.discountRate, 1)}`,
      icon: SlidersHorizontal,
      iconBg: 'bg-gradient-to-br from-[#007AFF] to-[#5856D6]',
      tint: 'hover:border-[#007AFF]/50 dark:hover:border-[#0A84FF]/50',
    },
    {
      step: 2,
      title: 'Total Pendapatan',
      metric: fmtMoney(result.totalRevenueNominal, { compact: true }),
      metricNumeric: result.totalRevenueNominal,
      icon: TrendingUp,
      iconBg: 'bg-gradient-to-br from-[#10B981] to-[#0D9488]',
      tint: 'hover:border-[#10B981]/50 dark:hover:border-[#34D399]/50',
    },
    {
      step: 3,
      title: 'Total Investasi',
      metric: fmtMoney(result.totalInvestmentNominal, { compact: true }),
      metricNumeric: result.totalInvestmentNominal,
      icon: Layers,
      iconBg: 'bg-gradient-to-br from-[#F59E0B] to-[#EA580C]',
      tint: 'hover:border-[#F59E0B]/50 dark:hover:border-[#FBBF24]/50',
    },
    {
      step: 4,
      title: 'Biaya Operasional',
      metric: fmtMoney(result.totalOpexNominal, { compact: true }),
      metricNumeric: result.totalOpexNominal,
      icon: Receipt,
      iconBg: 'bg-gradient-to-br from-[#8B5CF6] to-[#EC4899]',
      tint: 'hover:border-[#8B5CF6]/50 dark:hover:border-[#A78BFA]/50',
    },
  ];

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#e2e8f0';
  const tooltipStyle = {
    borderRadius: '12px',
    border: isDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid rgba(0,0,0,0.08)',
    backgroundColor: isDark ? '#1C1C1E' : '#ffffff',
    color: isDark ? '#f8fafc' : '#0f172a',
    fontSize: '13px',
  };

  return (
    <div className="space-y-5">
      {/* Colorful Executive Verdict Card (No Photos) */}
      <div className="ios-surface relative z-30 transition-colors">
        <div
          className={`relative rounded-t-[22px] p-5 sm:p-6 text-white backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition-colors duration-300 ${
            result.overallFeasible
              ? 'bg-gradient-to-br from-[#0B7268]/92 via-[#059669]/88 to-[#0284C7]/90'
              : 'bg-gradient-to-br from-[#BE123C]/92 via-[#E11D48]/88 to-[#EA580C]/90'
          }`}
        >
          {/* Decorative geometric gradient orbs */}
          <div
            aria-hidden="true"
            className="absolute inset-0 overflow-hidden rounded-t-[22px] pointer-events-none"
          >
            <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/15 blur-xl" />
            <div className="absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-white/15 blur-lg" />
          </div>

          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-white/90">
                Laporan Studi Kelayakan · {state.general.baseYear}–
                {state.general.baseYear + state.general.duration}
              </span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={result.overallFeasible ? 'feasible' : 'not-feasible'}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-[10px] bg-white/22 backdrop-blur-md border border-white/25 text-white tracking-wide"
                >
                  {result.overallFeasible ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK'}</span>
                </motion.span>
              </AnimatePresence>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-[22px] sm:text-[28px] leading-tight font-bold text-white break-words">
                  {state.general.projectName.trim() || 'Laporan Kelayakan Proyek'}
                </h2>
                <p className="text-xs sm:text-sm text-white/90 mt-1.5 tabular-nums">
                  NPV {fmtMoney(result.npv)} · IRR{' '}
                  {result.irr.value !== null ? formatPercent(result.irr.value) : '—'} · Payback{' '}
                  {result.simplePayback.formatted}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2 w-full lg:w-auto shrink-0">
                {onOpenAiAdvisor && (
                  <button
                    type="button"
                    onClick={onOpenAiAdvisor}
                    className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white/16 backdrop-blur-md text-white border border-white/25 text-xs sm:text-sm font-semibold hover:bg-white/25 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MessageSquareText className="w-4 h-4 text-white" aria-hidden="true" />
                    <span>Tanya AI</span>
                  </button>
                )}
                {onOpenPitchView && (
                  <button
                    type="button"
                    onClick={onOpenPitchView}
                    className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-white/16 backdrop-blur-md text-white border border-white/25 text-xs sm:text-sm font-semibold hover:bg-white/25 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Presentation className="w-4 h-4 text-white" aria-hidden="true" />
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
                    onDownloadCsv={() => {
                      exportToCsv(state, result);
                      onNotify?.('File CSV arus kas berhasil diunduh.', 'success');
                    }}
                    onPrint={handleBrowserPrint}
                    variant="hero"
                  />
                </div>
              </div>
            </div>

            {exportMessage && (
              <div
                role="status"
                className="rounded-xl bg-black/25 backdrop-blur-sm px-3.5 py-2 text-xs text-white font-medium"
              >
                {exportMessage}
              </div>
            )}
          </div>
        </div>

        {/* Automatic Conclusion Paragraph & Aggregates */}
        <div className="p-5 sm:p-6 space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Kesimpulan Analisis Otomatis
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {onChangeDisplayCurrency && (
                  <label className="inline-flex items-center gap-1.5 rounded-[10px] ios-glass-control px-2.5 py-1.5 text-xs focus-within:ring-2 focus-within:ring-[#007AFF]/50">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Mata uang:
                    </span>
                    <select
                      aria-label="Mata uang tampilan hasil"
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
                )}
                {onExplainSection && (
                  <ExplainSectionButton
                    label="Jelaskan Kesimpulan"
                    title="Jelaskan kesimpulan kelayakan proyek ini dengan AI"
                    testId="explain-overall-conclusion"
                    onClick={() =>
                      onExplainSection(buildOverallConclusionExplainRequest(state, result))
                    }
                  />
                )}
              </div>
            </div>
            <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed text-justify">
              {result.conclusion}
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-white/[0.08] grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Total Investasi Nominal</span>
              <span className="mt-0.5 block text-base sm:text-lg font-bold font-kpi text-slate-900 dark:text-white">
                <AnimatedNumber value={result.totalInvestmentNominal} format={(v) => fmtMoney(v)} />
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Pendapatan ({state.general.duration} Thn)
              </span>
              <span className="mt-0.5 block text-base sm:text-lg font-bold font-kpi text-slate-900 dark:text-white">
                <AnimatedNumber value={result.totalRevenueNominal} format={(v) => fmtMoney(v)} />
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Biaya Operasional ({state.general.duration} Thn)
              </span>
              <span className="mt-0.5 block text-base sm:text-lg font-bold font-kpi text-slate-900 dark:text-white">
                <AnimatedNumber value={result.totalOpexNominal} format={(v) => fmtMoney(v)} />
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Laba Bersih Kumulatif
              </span>
              <span
                className={`mt-0.5 block text-base sm:text-lg font-bold font-kpi ${
                  result.totalNetProfitNominal >= 0
                    ? 'text-[#15803D] dark:text-[#30D158]'
                    : 'text-[#C81E1E] dark:text-[#FF6961]'
                }`}
              >
                <AnimatedNumber value={result.totalNetProfitNominal} format={(v) => fmtMoney(v)} />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Colorful Interactive 4-Pillar Quick Jump Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {pillarCards.map((pillar, idx) => {
          const IconComponent = pillar.icon;
          const cardBody = (
            <>
              <div
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-[12px] ${pillar.iconBg} text-white flex items-center justify-center shrink-0 shadow-sm`}
              >
                <IconComponent className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <AutoScrollText className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {pillar.title}
                </AutoScrollText>
                <AutoScrollText className="text-sm sm:text-base font-bold font-kpi text-[#1C1C1E] dark:text-white mt-0.5">
                  {typeof pillar.metricNumeric === 'number' ? (
                    <AnimatedNumber
                      value={pillar.metricNumeric}
                      format={(v) => fmtMoney(v, { compact: true })}
                    />
                  ) : (
                    pillar.metric
                  )}
                </AutoScrollText>
              </div>
              {!readOnly && (
                <ChevronRight
                  className="w-4 h-4 text-slate-400 group-hover:text-[#007AFF] dark:group-hover:text-[#0A84FF] group-hover:translate-x-0.5 shrink-0 transition-all"
                  aria-hidden="true"
                />
              )}
            </>
          );

          if (readOnly) {
            return (
              <motion.div
                key={pillar.step}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: idx * 0.045, ease: SMOOTH_EASE }}
                className="text-left ios-surface p-3.5 sm:p-4 flex items-center gap-3"
              >
                {cardBody}
              </motion.div>
            );
          }

          return (
            <motion.button
              key={pillar.step}
              type="button"
              onClick={() => onNavigateStep(pillar.step)}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.24, delay: idx * 0.045, ease: SMOOTH_EASE }}
              className={`group text-left ios-surface p-3.5 sm:p-4 flex items-center gap-3 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${pillar.tint}`}
            >
              {cardBody}
            </motion.button>
          );
        })}
      </div>

      {/* Charts Grid */}
      <RevealSection>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Chart (a): Pendapatan vs Biaya per Tahun */}
        <div className="ios-surface p-5 sm:p-6 transition-colors">
          <div className="flex flex-wrap items-start justify-between gap-2.5 mb-4">
            <div className="min-w-[210px] flex-1">
              <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                Pendapatan vs Biaya Operasional per Tahun
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Perbandingan arus pendapatan tahunan, biaya operasional, dan laba bersih (Tahun 1–
                {state.general.duration}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onExplainSection && (
                <ExplainSectionButton
                  title="Jelaskan grafik Pendapatan vs Biaya Operasional ini dengan AI"
                  testId="explain-revenue-opex"
                  onClick={() =>
                    onExplainSection(buildRevenueOpexProfitExplainRequest(state, result))
                  }
                />
              )}
              {onOpenVisualAssets && (
                <button
                  type="button"
                  onClick={() => onOpenVisualAssets('revenue_opex_profit')}
                  title="Ekspor grafik ini ke PNG atau SVG"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>PNG/SVG</span>
                </button>
              )}
            </div>
          </div>
          <div className="h-[300px] w-full" data-testid="chart-revenue-cost">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueVsCostData} margin={{ top: 10, right: 12, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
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
                  isAnimationActive animationDuration={520} animationEasing="ease-out"
                />
                <Bar
                  dataKey="Biaya Operasional"
                  fill="#FF9500"
                  radius={[5, 5, 0, 0]}
                  isAnimationActive animationDuration={520} animationEasing="ease-out"
                />
                <Bar
                  dataKey="Laba Bersih"
                  fill="#007AFF"
                  radius={[5, 5, 0, 0]}
                  isAnimationActive animationDuration={520} animationEasing="ease-out"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart (b): Arus Kas Kumulatif + Payback Marker */}
        <div id="section-payback-chart" className="scroll-mt-24 ios-surface p-5 sm:p-6 transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 mb-4">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                Arus Kas Kumulatif & Titik Payback
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Kurva pemulihan modal nominal dan terdiskonto (Present Value) dari Tahun 0 hingga Tahun{' '}
                {state.general.duration}.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
              {result.simplePayback.achieved && (
                <span className="text-xs sm:text-sm font-semibold text-[#15803D] dark:text-[#30D158] tabular-nums">
                  Titik impas: {result.simplePayback.formatted}
                </span>
              )}
              {onExplainSection && (
                <ExplainSectionButton
                  title="Jelaskan kurva arus kas kumulatif & titik payback ini dengan AI"
                  testId="explain-cashflow-curve"
                  onClick={() =>
                    onExplainSection(buildCashflowCurveExplainRequest(state, result))
                  }
                />
              )}
              {onOpenVisualAssets && (
                <button
                  type="button"
                  onClick={() => onOpenVisualAssets('cashflow_curve')}
                  title="Ekspor grafik ini ke PNG atau SVG"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>PNG/SVG</span>
                </button>
              )}
            </div>
          </div>
          <div className="h-[300px] w-full" data-testid="chart-cumulative-cf">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={cumulativeCashFlowData}
                margin={{ top: 10, right: 16, left: 10, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                <YAxis
                  tick={{ fontSize: 12, fill: axisTickColor }}
                  width={80}
                  tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
                />
                <RechartsTooltip
                  formatter={(value) => fmtMoney(Number(value ?? 0))}
                  labelFormatter={(label) => `Akhir ${label}`}
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: '13px' }} />
                <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} strokeDasharray="4 4" />
                {simplePaybackChartLabel && (
                  <ReferenceLine
                    x={simplePaybackChartLabel}
                    stroke="#34C759"
                    strokeDasharray="3 3"
                    label={{
                      value: `Payback: ${result.simplePayback.formatted}`,
                      position: 'insideTopRight',
                      fill: isDark ? '#30D158' : '#15803D',
                      fontSize: 12,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="Arus Kas Kumulatif"
                  stroke="#34C759"
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                  isAnimationActive animationDuration={520} animationEasing="ease-out"
                />
                <Line
                  type="monotone"
                  dataKey="PV Kumulatif"
                  stroke="#AF52DE"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 3 }}
                  isAnimationActive animationDuration={520} animationEasing="ease-out"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      </RevealSection>

      {/* Tabel & Grafik Rasio Keuangan Tahunan */}
      <RevealSection>
        <FinancialRatiosSection
          state={state}
          result={result}
          isDark={isDark}
          onOpenVisualAssets={onOpenVisualAssets}
          onExplainSection={onExplainSection}
        />
      </RevealSection>

      {/* Pembuat Grafik Kustom Interaktif */}
      <RevealSection>
        <CustomChartBuilder
          state={state}
          result={result}
          isDark={isDark}
          charts={state.customCharts ?? []}
          onChangeCharts={onChangeCustomCharts}
          openRequestCounter={chartBuilderOpenSignal}
          onNotify={onNotify}
          onExplainSection={onExplainSection}
          readOnly={readOnly}
        />
      </RevealSection>

      {/* Analisis Sensitivitas */}
      <RevealSection>
      <div id="section-sensitivity-sim" className="scroll-mt-24 ios-surface p-5 sm:p-6 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4 mb-5">
          <div>
            <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white flex items-center">
              Analisis Sensitivitas (Simulasi ±30%)
              <InfoTooltip
                term="Analisis Sensitivitas"
                description="Menguji ketahanan kelayakan proyek jika realisasi pendapatan lebih rendah/tinggi atau biaya operasional membengkak/hemat hingga ±30%."
              />
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Geser slider atau pilih preset cepat untuk melihat dampak perubahan pendapatan dan biaya operasional terhadap NPV dan IRR.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onExplainSection && (
              <ExplainSectionButton
                title="Jelaskan hasil simulasi sensitivitas saat ini dengan AI"
                testId="explain-sensitivity-sim"
                onClick={() =>
                  onExplainSection(
                    buildSensitivitySimExplainRequest(
                      state,
                      result,
                      revenueDeltaPct,
                      opexDeltaPct,
                      sensitivity,
                    ),
                  )
                }
              />
            )}
            {(revenueDeltaPct !== 0 || opexDeltaPct !== 0) && (
              <button
                type="button"
                onClick={() => {
                  setRevenueDeltaPct(0);
                  setOpexDeltaPct(0);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kembalikan ke 0%</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div>
              <div className="flex items-center justify-between text-sm mb-2">
                <label htmlFor="sens-revenue" className="font-semibold text-[#1C1C1E] dark:text-slate-100">
                  Perubahan Pendapatan
                </label>
                <motion.span
                  key={`rev-badge-${revenueDeltaPct}`}
                  initial={{ scale: 0.9, opacity: 0.8 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                  className={`inline-flex items-center px-2 py-0.5 rounded-[8px] tabular-nums font-bold text-xs sm:text-sm ${
                    revenueDeltaPct < 0
                      ? 'bg-[#FF3B30]/12 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                      : 'bg-[#34C759]/12 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                  }`}
                >
                  {revenueDeltaPct > 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`}
                </motion.span>
              </div>
              <input
                id="sens-revenue"
                type="range"
                min={-30}
                max={30}
                step={1}
                value={revenueDeltaPct}
                onChange={(e) => setRevenueDeltaPct(Number(e.target.value))}
                style={{
                  background: (() => {
                    const pct = Math.max(0, Math.min(100, ((revenueDeltaPct + 30) / 60) * 100));
                    const neutral = 'rgba(120, 120, 128, 0.24)';
                    if (revenueDeltaPct >= 0) {
                      return `linear-gradient(to right, ${neutral} 0%, ${neutral} 50%, #34C759 50%, #34C759 ${pct}%, ${neutral} ${pct}%, ${neutral} 100%)`;
                    }
                    return `linear-gradient(to right, ${neutral} 0%, ${neutral} ${pct}%, #FF3B30 ${pct}%, #FF3B30 50%, ${neutral} 50%, ${neutral} 100%)`;
                  })(),
                }}
                className="w-full ios-slider accent-[#34C759] cursor-pointer"
              />
              <div className="flex items-center justify-between gap-1.5 mt-2">
                {[-20, -10, 0, 10, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRevenueDeltaPct(preset)}
                    className={`flex-1 py-1 rounded-[9px] text-xs tabular-nums font-semibold active:scale-[0.96] transition-all cursor-pointer ${
                      revenueDeltaPct === preset
                        ? 'bg-[#34C759]/20 text-[#15803D] dark:bg-[#30D158]/25 dark:text-[#30D158] border border-[#34C759]/35'
                        : 'ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/85 dark:hover:bg-white/[0.14]'
                    }`}
                  >
                    {preset > 0 ? `+${preset}%` : `${preset}%`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-sm mb-2">
                <label htmlFor="sens-opex" className="font-semibold text-[#1C1C1E] dark:text-slate-100">
                  Perubahan Biaya Operasional
                </label>
                <motion.span
                  key={`opex-badge-${opexDeltaPct}`}
                  initial={{ scale: 0.9, opacity: 0.8 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                  className={`inline-flex items-center px-2 py-0.5 rounded-[8px] tabular-nums font-bold text-xs sm:text-sm ${
                    opexDeltaPct < 0
                      ? 'bg-[#34C759]/12 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                      : 'bg-[#FF9500]/12 text-[#D97706] dark:bg-[#FF9F0A]/20 dark:text-[#FBBF24]'
                  }`}
                >
                  {opexDeltaPct > 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`}
                </motion.span>
              </div>
              <input
                id="sens-opex"
                type="range"
                min={-30}
                max={30}
                step={1}
                value={opexDeltaPct}
                onChange={(e) => setOpexDeltaPct(Number(e.target.value))}
                style={{
                  background: (() => {
                    const pct = Math.max(0, Math.min(100, ((opexDeltaPct + 30) / 60) * 100));
                    const neutral = 'rgba(120, 120, 128, 0.24)';
                    if (opexDeltaPct >= 0) {
                      return `linear-gradient(to right, ${neutral} 0%, ${neutral} 50%, #FF9500 50%, #FF9500 ${pct}%, ${neutral} ${pct}%, ${neutral} 100%)`;
                    }
                    return `linear-gradient(to right, ${neutral} 0%, ${neutral} ${pct}%, #34C759 ${pct}%, #34C759 50%, ${neutral} 50%, ${neutral} 100%)`;
                  })(),
                }}
                className="w-full ios-slider accent-[#FF9500] cursor-pointer"
              />
              <div className="flex items-center justify-between gap-1.5 mt-2">
                {[-20, -10, 0, 10, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOpexDeltaPct(preset)}
                    className={`flex-1 py-1 rounded-[9px] text-xs tabular-nums font-semibold active:scale-[0.96] transition-all cursor-pointer ${
                      opexDeltaPct === preset
                        ? 'bg-[#FF9500]/20 text-[#B45309] dark:bg-[#FF9F0A]/25 dark:text-[#FBBF24] border border-[#FF9500]/35'
                        : 'ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/85 dark:hover:bg-white/[0.14]'
                    }`}
                  >
                    {preset > 0 ? `+${preset}%` : `${preset}%`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div
              data-testid="sensitivity-npv"
              className={`rounded-2xl border backdrop-blur-md p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${
                sensitivity.npv > 0
                  ? 'border-[#34C759]/35 bg-[#EFFAF3]/75 dark:border-[#30D158]/35 dark:bg-[#11281B]/65'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2]/75 dark:border-[#FF453A]/35 dark:bg-[#2B1416]/65'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">NPV Skenario</span>
              <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-slate-900 dark:text-white">
                <AnimatedNumber value={sensitivity.npv} format={(v) => fmtMoney(v)} />
              </span>
              <span className="mt-1 block text-xs font-kpi text-slate-600 dark:text-slate-300">
                Selisih:{' '}
                <AnimatedNumber
                  value={npvDelta}
                  format={(v) => `${v >= 0 ? '+' : ''}${fmtMoney(v)}`}
                />
              </span>
            </div>

            <div
              data-testid="sensitivity-irr"
              className={`rounded-2xl border backdrop-blur-md p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${
                sensitivity.irr.value !== null &&
                sensitivity.irr.value > state.general.discountRate
                  ? 'border-[#34C759]/35 bg-[#EFFAF3]/75 dark:border-[#30D158]/35 dark:bg-[#11281B]/65'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2]/75 dark:border-[#FF453A]/35 dark:bg-[#2B1416]/65'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">IRR Skenario</span>
              <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-slate-900 dark:text-white">
                <AnimatedNumber
                  value={sensitivity.irr.value}
                  format={(v) => formatPercent(v)}
                  fallback="Tidak ditemukan"
                />
              </span>
              <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">
                WACC: {formatPercent(state.general.discountRate, 1)}
              </span>
            </div>

            <div
              className={`rounded-2xl border backdrop-blur-md p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-colors duration-200 ${
                sensitivity.overallFeasible
                  ? 'border-[#34C759]/35 bg-[#EFFAF3]/75 dark:border-[#30D158]/35 dark:bg-[#11281B]/65'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2]/75 dark:border-[#FF453A]/35 dark:bg-[#2B1416]/65'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Status Skenario</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={sensitivity.overallFeasible ? 'sens-ok' : 'sens-no'}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                  className={`mt-1 inline-flex items-center gap-1 text-base font-bold ${
                    sensitivity.overallFeasible
                      ? 'text-[#15803D] dark:text-[#30D158]'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  {sensitivity.overallFeasible ? (
                    <CheckCircle2 className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" aria-hidden="true" />
                  )}
                  <span>{sensitivity.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</span>
                </motion.span>
              </AnimatePresence>
              <span className="mt-1 block text-xs font-kpi text-slate-600 dark:text-slate-300">
                PI: <AnimatedNumber value={sensitivity.pi} format={(v) => formatIndex(v)} />
              </span>
            </div>
          </div>
        </div>
      </div>
      </RevealSection>

      {/* Perbandingan Skenario (Pesimis, Moderat, Optimis) */}
      <RevealSection>
        <ScenarioComparisonSection
          state={state}
          isDark={isDark}
          onOpenVisualAssets={onOpenVisualAssets}
          onExplainSection={onExplainSection}
        />
      </RevealSection>

      {/* Diagram Tornado & Matriks Sensitivitas 2D */}
      <RevealSection>
        <TornadoAndMatrixSection
          state={state}
          result={result}
          onOpenVisualAssets={onOpenVisualAssets}
          onExplainSection={onExplainSection}
        />
      </RevealSection>

      {/* Analisa Titik Impas (BEP) & Batas Aman (Switching Value) */}
      <RevealSection>
        <BreakEvenSwitchingSection
          state={state}
          result={result}
          isDark={isDark}
          onOpenVisualAssets={onOpenVisualAssets}
          onExplainSection={onExplainSection}
        />
      </RevealSection>

      {/* Ringkasan Catatan Asumsi & Profil Risiko */}
      <RevealSection>
      <div
        data-testid="results-notes-card"
        className="ios-surface p-5 sm:p-6 space-y-4 transition-colors"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#5856D6] to-[#AF52DE] text-white flex items-center justify-center shrink-0 shadow-xs">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white">
                Catatan Asumsi Bisnis & Profil Risiko
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Otomatis disertakan saat mengekspor ke Excel dan mencetak laporan PDF.
              </p>
            </div>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={() => onNavigateStep(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl ios-glass-control text-xs font-medium text-[#007AFF] dark:text-[#64D2FF] hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ubah Asumsi & Risiko</span>
            </button>
          )}
        </div>

        {!state.notes ||
        (!state.notes.businessAssumptions.trim() &&
          !state.notes.targetMarket.trim() &&
          state.notes.risks.length === 0) ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed text-justify">
            {readOnly
              ? 'Belum ada catatan asumsi atau profil risiko pada proyek ini.'
              : 'Belum ada catatan asumsi atau profil risiko yang diisi. Klik “Ubah Asumsi & Risiko” untuk melengkapi proposal PDF Anda.'}
          </p>
        ) : (
          <div className="space-y-4">
            {(state.notes.businessAssumptions.trim() || state.notes.targetMarket.trim()) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
                {state.notes.businessAssumptions.trim() && (
                  <div>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                      Asumsi Utama Bisnis
                    </span>
                    <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                      {state.notes.businessAssumptions}
                    </p>
                  </div>
                )}
                {state.notes.targetMarket.trim() && (
                  <div className="md:border-l md:border-black/[0.06] md:dark:border-white/[0.08] md:pl-5">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                      Target Pasar & Strategi
                    </span>
                    <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                      {state.notes.targetMarket}
                    </p>
                  </div>
                )}
              </div>
            )}

            {state.notes.risks.length > 0 && (
              <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.1] rounded-2xl">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E] border-b border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300">
                      <th className="py-2 px-2.5 sm:px-3 text-left font-semibold">
                        <div className="w-[112px] sm:w-auto">Risiko Bisnis</div>
                      </th>
                      <th className="py-2 px-2 sm:px-3 text-center font-semibold w-20 sm:w-28">Dampak</th>
                      <th className="py-2 px-2.5 sm:px-3 text-left font-semibold min-w-[140px]">Rencana Mitigasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {state.notes.risks.map((item) => (
                      <tr key={item.id} className="ios-table-row">
                        <td className="py-2 px-2.5 sm:px-3 text-slate-800 dark:text-slate-200 font-medium">
                          <div className="w-[112px] sm:w-auto break-words leading-snug">
                            {item.risk || '—'}
                          </div>
                        </td>
                        <td className="py-2 px-2 sm:px-3 text-center">
                          <span
                            className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-md ${RISK_LEVEL_BADGE[item.level]}`}
                          >
                            {item.level}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                          {item.mitigation || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
      </RevealSection>

      {/* Tabel Proyeksi Arus Kas Lengkap */}
      <RevealSection>
      <div id="section-cashflow-table" className="scroll-mt-24 ios-surface p-5 sm:p-6 transition-colors">
        <div className="mb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
              Tabel Proyeksi Arus Kas per Tahun
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Dilengkapi grafik ringkas per baris, kolom total akhir menempel di kanan, serta filter ringkasan untuk pembacaan cepat.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onExplainSection && (
              <ExplainSectionButton
                title="Jelaskan tabel proyeksi arus kas lengkap ini dengan AI"
                testId="explain-cashflow-table"
                onClick={() =>
                  onExplainSection(buildCashflowTableExplainRequest(state, result))
                }
              />
            )}
            {/* Row Density Toggle */}
            <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#F2F2F7] dark:bg-[#2C2C2E]">
              <button
                type="button"
                onClick={() => setCashFlowRowMode('all')}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                  cashFlowRowMode === 'all'
                    ? 'bg-white dark:bg-[#1C1C1E] text-[#1C1C1E] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                }`}
              >
                Semua Baris
              </button>
              <button
                type="button"
                onClick={() => setCashFlowRowMode('summary')}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                  cashFlowRowMode === 'summary'
                    ? 'bg-white dark:bg-[#1C1C1E] text-[#1C1C1E] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                }`}
              >
                Ringkasan Kunci
              </button>
            </div>

            {/* Year Range Filter for Long Projects */}
            {cashFlowChunks.length > 0 && (
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                <button
                  type="button"
                  onClick={() => setCashFlowChunkIndex(-1)}
                  className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                    cashFlowChunkIndex === -1
                      ? 'bg-white dark:bg-[#1C1C1E] text-[#1C1C1E] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  Semua
                </button>
                {cashFlowChunks.map((ch) => (
                  <button
                    key={ch.index}
                    type="button"
                    onClick={() => setCashFlowChunkIndex(ch.index)}
                    className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                      cashFlowChunkIndex === ch.index
                        ? 'bg-white dark:bg-[#1C1C1E] text-[#1C1C1E] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="overflow-auto max-h-[620px] border border-black/[0.06] dark:border-white/[0.1] rounded-2xl">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E] border-b border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300">
                <th className="sticky left-0 top-0 z-30 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2.5 px-2.5 sm:px-3 text-left font-semibold border-r border-slate-200 dark:border-white/[0.1]">
                  <div className="w-[112px] sm:w-auto sm:min-w-[210px] whitespace-normal sm:whitespace-nowrap leading-snug">
                    Komponen Proyeksi
                  </div>
                </th>
                <th className="sticky top-0 z-20 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2.5 px-2.5 text-center font-semibold min-w-[82px] border-r border-slate-200/70 dark:border-white/[0.08]">
                  Grafik
                </th>
                {visibleCashFlows.map((cf) => (
                  <th
                    key={cf.yearIndex}
                    className="sticky top-0 z-20 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap min-w-[108px] sm:min-w-[135px]"
                  >
                    <div>Thn {cf.yearIndex}</div>
                    <div className="text-xs font-normal text-slate-400 dark:text-slate-500">
                      {cf.calendarYear}
                    </div>
                  </th>
                ))}
                <th className="sticky top-0 z-20 md:right-0 md:z-30 bg-[#EFF6FF] dark:bg-[#102033] py-2.5 px-2.5 sm:px-3 text-right font-bold text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap min-w-[115px] sm:min-w-[145px] border-l border-slate-200 dark:border-white/[0.12]">
                  Total / Akhir
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {showDetailCashFlowRows &&
                revenueItemNames.map((name, idx) => {
                  const series = result.cashFlows.map((cf) => cf.revenuesBySource[idx]?.amount ?? 0);
                  const rowTotal = series.reduce((sum, v) => sum + v, 0);
                  return (
                    <tr key={`rev-row-${idx}`} className="ios-table-row">
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                        <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                          Pendapatan: {name}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                        <MiniSparkline values={series} width={68} height={20} color="#10B981" />
                      </td>
                      {visibleCashFlows.map((cf) => (
                        <td
                          key={cf.yearIndex}
                          className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                        >
                          {fmtMoney(cf.revenuesBySource[idx]?.amount ?? 0)}
                        </td>
                      ))}
                      <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                        {fmtMoney(rowTotal, { compact: true })}
                      </td>
                    </tr>
                  );
                })}
              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-slate-200 dark:border-white/[0.1]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Total Pendapatan
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-200/70 dark:border-white/[0.08]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.totalRevenue)}
                    width={68}
                    height={20}
                    color="#059669"
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {fmtMoney(cf.totalRevenue)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#EFF6FF] dark:bg-[#102033] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(result.totalRevenueNominal, { compact: true })}
                </td>
              </tr>

              {showDetailCashFlowRows &&
                opexItemNames.map((name, idx) => {
                  const series = result.cashFlows.map((cf) => cf.opexByItem[idx]?.amount ?? 0);
                  const rowTotal = series.reduce((sum, v) => sum + v, 0);
                  return (
                    <tr key={`opex-row-${idx}`} className="ios-table-row">
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                        <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                          Biaya: {name}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                        <MiniSparkline values={series} width={68} height={20} color="#8B5CF6" />
                      </td>
                      {visibleCashFlows.map((cf) => (
                        <td
                          key={cf.yearIndex}
                          className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                        >
                          {fmtMoney(cf.opexByItem[idx]?.amount ?? 0)}
                        </td>
                      ))}
                      <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                        {fmtMoney(rowTotal, { compact: true })}
                      </td>
                    </tr>
                  );
                })}
              {showDetailCashFlowRows && state.general.enableRevenueSharing && (
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-[#7E22CE] dark:text-[#D8B4FE] border-r border-slate-100 dark:border-white/[0.08]">
                    <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      Biaya: Revenue Sharing ({formatPercent(state.general.revenueSharingRate ?? 0, 1)} Pend. Kotor)
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                    <MiniSparkline
                      values={result.cashFlows.map((cf) => cf.revenueSharing)}
                      width={68}
                      height={20}
                      color="#AF52DE"
                    />
                  </td>
                  {visibleCashFlows.map((cf) => (
                    <td
                      key={cf.yearIndex}
                      className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-[#7E22CE] dark:text-[#D8B4FE] whitespace-nowrap"
                    >
                      {fmtMoney(cf.revenueSharing)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-[#7E22CE] dark:text-[#D8B4FE] whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                    {fmtMoney(
                      result.cashFlows.reduce((sum, cf) => sum + cf.revenueSharing, 0),
                      { compact: true },
                    )}
                  </td>
                </tr>
              )}
              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-slate-200 dark:border-white/[0.1]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Total Biaya Operasional
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-200/70 dark:border-white/[0.08]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.totalOpex)}
                    width={68}
                    height={20}
                    color="#7C3AED"
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {fmtMoney(cf.totalOpex)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#EFF6FF] dark:bg-[#102033] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(result.totalOpexNominal, { compact: true })}
                </td>
              </tr>

              <tr className="font-semibold ios-table-row">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    EBITDA
                    <InfoTooltip
                      term="EBITDA"
                      description="Laba sebelum bunga, pajak, dan penyusutan (Total Pendapatan dikurangi Total Biaya Operasional)."
                    />
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.ebitda)}
                    width={68}
                    height={20}
                    autoTone
                    showZeroLine
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {fmtMoney(cf.ebitda)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(
                    result.cashFlows.reduce((sum, cf) => sum + cf.ebitda, 0),
                    { compact: true },
                  )}
                </td>
              </tr>

              {showDetailCashFlowRows && (
                <>
                  <tr className="ios-table-row">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                      <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                        Penyusutan (Garis Lurus)
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                      <MiniSparkline
                        values={result.cashFlows.map((cf) => cf.depreciation)}
                        width={68}
                        height={20}
                        color="#64748B"
                      />
                    </td>
                    {visibleCashFlows.map((cf) => (
                      <td
                        key={cf.yearIndex}
                        className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                      >
                        {fmtMoney(cf.depreciation)}
                      </td>
                    ))}
                    <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                      {fmtMoney(
                        result.cashFlows.reduce((sum, cf) => sum + cf.depreciation, 0),
                        { compact: true },
                      )}
                    </td>
                  </tr>

                  <tr className="ios-table-row">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-200 border-r border-slate-100 dark:border-white/[0.08]">
                      <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                        Laba Kena Pajak
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                      <MiniSparkline
                        values={result.cashFlows.map((cf) => cf.taxableIncome)}
                        width={68}
                        height={20}
                        autoTone
                        showZeroLine
                      />
                    </td>
                    {visibleCashFlows.map((cf) => (
                      <td
                        key={cf.yearIndex}
                        className={`py-2 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                          cf.taxableIncome < 0
                            ? 'text-[#C81E1E] dark:text-[#FF6961]'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {fmtMoney(cf.taxableIncome)}
                      </td>
                    ))}
                    <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                      {fmtMoney(
                        result.cashFlows.reduce((sum, cf) => sum + cf.taxableIncome, 0),
                        { compact: true },
                      )}
                    </td>
                  </tr>
                </>
              )}

              <tr className="ios-table-row">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Pajak Penghasilan ({state.general.taxRate}%)
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.tax)}
                    width={68}
                    height={20}
                    color="#F59E0B"
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                  >
                    {fmtMoney(cf.tax)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(
                    result.cashFlows.reduce((sum, cf) => sum + cf.tax, 0),
                    { compact: true },
                  )}
                </td>
              </tr>

              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-slate-200 dark:border-white/[0.1]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Laba Bersih
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-200/70 dark:border-white/[0.08]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.netIncome)}
                    width={68}
                    height={20}
                    autoTone
                    showZeroLine
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                      cf.netIncome < 0
                        ? 'text-[#C81E1E] dark:text-[#FF6961]'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {fmtMoney(cf.netIncome)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#EFF6FF] dark:bg-[#102033] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(
                    result.cashFlows.reduce((sum, cf) => sum + cf.netIncome, 0),
                    { compact: true },
                  )}
                </td>
              </tr>

              <tr className="ios-table-row">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Investasi & Modal Kerja (Keluar)
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.investmentOutflow)}
                    width={68}
                    height={20}
                    color="#EF4444"
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-[#C81E1E] dark:text-[#FF6961] whitespace-nowrap"
                  >
                    {cf.investmentOutflow > 0 ? `-${fmtMoney(cf.investmentOutflow)}` : fmtMoney(0)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-[#C81E1E] dark:text-[#FF6961] whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {result.totalInvestmentNominal > 0
                    ? `-${fmtMoney(result.totalInvestmentNominal, { compact: true })}`
                    : fmtMoney(0)}
                </td>
              </tr>

              <tr className="ios-table-row">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Nilai Sisa & Pengembalian Modal Kerja
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                  <MiniSparkline
                    values={result.cashFlows.map(
                      (cf) => cf.salvageInflow + cf.workingCapitalReturnInflow,
                    )}
                    width={68}
                    height={20}
                    color="#10B981"
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-[#15803D] dark:text-[#30D158] whitespace-nowrap"
                  >
                    {fmtMoney(cf.salvageInflow + cf.workingCapitalReturnInflow)}
                  </td>
                ))}
                <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-semibold tabular-nums text-[#15803D] dark:text-[#30D158] whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                  {fmtMoney(
                    result.cashFlows.reduce(
                      (sum, cf) => sum + cf.salvageInflow + cf.workingCapitalReturnInflow,
                      0,
                    ),
                    { compact: true },
                  )}
                </td>
              </tr>

              <tr className="bg-[#EFFAF3] dark:bg-[#11281B] font-bold">
                <td className="sticky left-0 z-10 bg-[#EFFAF3] dark:bg-[#11281B] py-2.5 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-[#34C759]/20 dark:border-[#30D158]/25">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Arus Kas Bersih (Net Cash Flow)
                  </div>
                </td>
                <td className="py-2.5 px-2.5 text-center border-r border-[#34C759]/15 dark:border-[#30D158]/20">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.netCashFlow)}
                    width={68}
                    height={22}
                    autoTone
                    showZeroLine
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                      cf.netCashFlow >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {fmtMoney(cf.netCashFlow)}
                  </td>
                ))}
                <td
                  className={`md:sticky md:right-0 md:z-10 bg-[#DCFCE7] dark:bg-[#163826] py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap border-l border-[#34C759]/25 dark:border-[#30D158]/30 ${
                    result.cashFlows.reduce((sum, cf) => sum + cf.netCashFlow, 0) >= 0
                      ? 'text-[#15803D] dark:text-[#30D158]'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  {fmtMoney(
                    result.cashFlows.reduce((sum, cf) => sum + cf.netCashFlow, 0),
                    { compact: true },
                  )}
                </td>
              </tr>

              <tr className="ios-table-row font-medium">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-800 dark:text-slate-200 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Arus Kas Kumulatif
                  </div>
                </td>
                <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.cumulativeCashFlow)}
                    width={68}
                    height={20}
                    autoTone
                    showZeroLine
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                      cf.cumulativeCashFlow >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {fmtMoney(cf.cumulativeCashFlow)}
                  </td>
                ))}
                <td
                  className={`md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1] ${
                    (result.cashFlows[result.cashFlows.length - 1]?.cumulativeCashFlow ?? 0) >= 0
                      ? 'text-[#15803D] dark:text-[#30D158]'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  {fmtMoney(
                    result.cashFlows[result.cashFlows.length - 1]?.cumulativeCashFlow ?? 0,
                    { compact: true },
                  )}
                </td>
              </tr>

              {showDetailCashFlowRows && (
                <>
                  <tr className="ios-table-row">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-400 border-r border-slate-100 dark:border-white/[0.08]">
                      <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                        Faktor Diskonto (r = {formatPercent(state.general.discountRate, 1)})
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                      <MiniSparkline
                        values={result.cashFlows.map((cf) => cf.discountFactor)}
                        width={68}
                        height={20}
                        color="#94A3B8"
                      />
                    </td>
                    {visibleCashFlows.map((cf) => (
                      <td
                        key={cf.yearIndex}
                        className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap"
                      >
                        {cf.discountFactor.toFixed(4)}
                      </td>
                    ))}
                    <td className="md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-400 whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1]">
                      —
                    </td>
                  </tr>

                  <tr className="ios-table-row">
                    <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                      <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                        PV Arus Kas
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-white/[0.06]">
                      <MiniSparkline
                        values={result.cashFlows.map((cf) => cf.pvCashFlow)}
                        width={68}
                        height={20}
                        autoTone
                        showZeroLine
                      />
                    </td>
                    {visibleCashFlows.map((cf) => (
                      <td
                        key={cf.yearIndex}
                        className={`py-2 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                          cf.pvCashFlow >= 0
                            ? 'text-slate-800 dark:text-slate-200'
                            : 'text-[#C81E1E] dark:text-[#FF6961]'
                        }`}
                      >
                        {fmtMoney(cf.pvCashFlow)}
                      </td>
                    ))}
                    <td
                      className={`md:sticky md:right-0 md:z-10 bg-[#F8FAFC] dark:bg-[#192330] py-2 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1] ${
                        result.npv >= 0
                          ? 'text-[#15803D] dark:text-[#30D158]'
                          : 'text-[#C81E1E] dark:text-[#FF6961]'
                      }`}
                    >
                      {fmtMoney(result.npv, { compact: true })}
                    </td>
                  </tr>
                </>
              )}

              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/80 font-bold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2.5 px-2.5 sm:px-3 text-slate-900 dark:text-white border-r border-slate-200 dark:border-white/[0.1]">
                  <div className="w-[112px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    PV Kumulatif (NPV Berjalan)
                  </div>
                </td>
                <td className="py-2.5 px-2.5 text-center border-r border-slate-200/70 dark:border-white/[0.08]">
                  <MiniSparkline
                    values={result.cashFlows.map((cf) => cf.cumulativePv)}
                    width={68}
                    height={22}
                    autoTone
                    showZeroLine
                  />
                </td>
                {visibleCashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                      cf.cumulativePv >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {fmtMoney(cf.cumulativePv)}
                  </td>
                ))}
                <td
                  className={`md:sticky md:right-0 md:z-10 bg-[#EFF6FF] dark:bg-[#102033] py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap border-l border-slate-200 dark:border-white/[0.1] ${
                    result.npv >= 0
                      ? 'text-[#15803D] dark:text-[#30D158]'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  {fmtMoney(result.npv, { compact: true })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      </RevealSection>
    </div>
  );
};
