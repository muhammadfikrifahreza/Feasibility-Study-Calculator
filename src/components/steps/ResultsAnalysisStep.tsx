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
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  ChevronRight,
  SlidersHorizontal,
  TrendingUp,
  Layers,
  Receipt,
  ShieldAlert,
  Pencil,
  Presentation,
  Sparkles,
} from 'lucide-react';
import type {
  CustomChartConfig,
  FeasibilityResult,
  ProjectState,
  RiskLevel,
} from '../../types/feasibility';
import { calculateSensitivityResult } from '../../utils/feasibilityEngine';
import {
  exportInfographicToPdf,
  exportToCsv,
  exportToExcel,
  exportToPdf,
} from '../../utils/exportUtils';
import { formatIndex, formatPercent, formatRupiah } from '../../utils/formatters';
import { InfoTooltip } from '../InfoTooltip';
import { ScenarioComparisonSection } from '../ScenarioComparisonSection';
import { CustomChartBuilder } from '../CustomChartBuilder';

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
}

export const ResultsAnalysisStep: React.FC<ResultsAnalysisStepProps> = ({
  state,
  result,
  isDark,
  onNavigateStep,
  onChangeCustomCharts,
  chartBuilderOpenSignal = 0,
  onOpenPitchView,
}) => {
  const [revenueDeltaPct, setRevenueDeltaPct] = useState<number>(0);
  const [opexDeltaPct, setOpexDeltaPct] = useState<number>(0);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const handleDownloadExcel = async () => {
    try {
      await exportToExcel(state, result);
      setExportMessage('Kertas kerja Excel lengkap (6 sheet) berhasil dibuat dan diunduh.');
    } catch {
      setExportMessage('Gagal membuat file Excel. Silakan coba lagi.');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleDownloadPdf = async () => {
    try {
      await exportToPdf(state, result);
      setExportMessage('Laporan PDF berhasil dibuat dan diunduh.');
    } catch {
      setExportMessage('Gagal membuat file PDF. Silakan coba lagi.');
    }
    window.setTimeout(() => setExportMessage(null), 4000);
  };

  const handleDownloadInfographicPdf = async () => {
    try {
      await exportInfographicToPdf(state, result);
      setExportMessage('Infografis PDF visual (2 halaman) berhasil dibuat dan diunduh.');
    } catch {
      setExportMessage('Gagal membuat Infografis PDF. Silakan coba lagi.');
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

  const pillarCards = [
    {
      step: 1,
      title: 'Parameter Umum',
      metric: `${state.general.duration} Thn — WACC ${formatPercent(state.general.discountRate, 1)}`,
      icon: SlidersHorizontal,
      iconBg: 'bg-white/85 text-[#1D4ED8] border border-[#BFDBFE]/70 dark:bg-[#1D4ED8]/25 dark:text-[#93C5FD] dark:border-[#3B82F6]/30',
      tint: 'bg-gradient-to-b from-[#EFF6FF] to-[#E6F0FE]/85 dark:from-[#13203A] dark:to-[#10192E] border-[#BFDBFE]/80 dark:border-[#3B82F6]/25 hover:border-[#1D4ED8]/50 dark:hover:border-[#60A5FA]/50',
    },
    {
      step: 2,
      title: 'Total Pendapatan',
      metric: formatRupiah(result.totalRevenueNominal, { compact: true }),
      icon: TrendingUp,
      iconBg: 'bg-white/85 text-[#047857] border border-[#A7F3D0]/80 dark:bg-[#059669]/25 dark:text-[#6EE7B7] dark:border-[#10B981]/30',
      tint: 'bg-gradient-to-b from-[#ECFDF5] to-[#DCFCE7]/75 dark:from-[#0E261F] dark:to-[#0B1D18] border-[#A7F3D0]/85 dark:border-[#10B981]/25 hover:border-[#059669]/50 dark:hover:border-[#34D399]/50',
    },
    {
      step: 3,
      title: 'Total Investasi',
      metric: formatRupiah(result.totalInvestmentNominal, { compact: true }),
      icon: Layers,
      iconBg: 'bg-white/85 text-[#B45309] border border-[#FDE68A]/80 dark:bg-[#D97706]/25 dark:text-[#FCD34D] dark:border-[#F59E0B]/30',
      tint: 'bg-gradient-to-b from-[#FFFBEB] to-[#FEF3C7]/65 dark:from-[#261E11] dark:to-[#1C160D] border-[#FDE68A]/85 dark:border-[#F59E0B]/25 hover:border-[#D97706]/50 dark:hover:border-[#FBBF24]/50',
    },
    {
      step: 4,
      title: 'Biaya Operasional',
      metric: formatRupiah(result.totalOpexNominal, { compact: true }),
      icon: Receipt,
      iconBg: 'bg-white/85 text-[#4338CA] border border-[#C7D2FE]/70 dark:bg-[#4F46E5]/25 dark:text-[#A5B4FC] dark:border-[#818CF8]/30',
      tint: 'bg-gradient-to-b from-[#EEF2FF] to-[#E6EBFE]/85 dark:from-[#191C3B] dark:to-[#13162F] border-[#C7D2FE]/80 dark:border-[#818CF8]/25 hover:border-[#4338CA]/50 dark:hover:border-[#818CF8]/50',
    },
  ];

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0';
  const tooltipStyle = {
    borderRadius: '12px',
    border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(15,23,42,0.09)',
    backgroundColor: isDark ? '#171E2E' : '#ffffff',
    color: isDark ? '#f1f5f9' : '#0f172a',
    fontSize: '13px',
  };

  return (
    <div className="space-y-5">
      {/* Architectural Executive Report Header */}
      <div className="ios-surface overflow-hidden transition-colors">
        <div className="bg-[#0F172A] dark:bg-[#141B2D] text-white">
          <div
            aria-hidden="true"
            className={`h-1 w-full ${
              result.overallFeasible ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
            }`}
          />
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300 font-kpi tabular-nums">
                Laporan Studi Kelayakan ({state.general.baseYear}–{state.general.baseYear + state.general.duration})
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-md ${
                  result.overallFeasible
                    ? 'bg-[#10B981]/18 text-[#6EE7B7] ring-1 ring-inset ring-[#10B981]/35'
                    : 'bg-[#F43F5E]/18 text-[#FDA4AF] ring-1 ring-inset ring-[#F43F5E]/35'
                }`}
              >
                {result.overallFeasible ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{result.overallFeasible ? 'Proyek Layak' : 'Tidak Layak'}</span>
              </span>
            </div>

            <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-xl sm:text-3xl leading-tight font-extrabold text-white truncate">
                  {state.general.projectName.trim() || 'Laporan Kelayakan Proyek'}
                </h1>
                <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-200 font-mono tabular-nums">
                  <span className="px-2 py-0.5 rounded bg-white/[0.07]">
                    NPV {formatRupiah(result.npv)}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/[0.07]">
                    IRR {result.irr.value !== null ? formatPercent(result.irr.value) : '—'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/[0.07]">
                    Payback {result.simplePayback.formatted}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-[10px] bg-white text-[#0F172A] text-xs sm:text-sm font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#047857]" aria-hidden="true" />
                  <span>Kertas Kerja Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportToCsv(state, result)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] border border-white/[0.14] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <Download className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
                  <span>Ekspor CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadInfographicPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] border border-white/[0.14] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <Sparkles className="w-4 h-4 text-[#FCD34D]" aria-hidden="true" />
                  <span>Infografis PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] border border-white/[0.14] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <FileText className="w-4 h-4 text-[#FDA4AF]" aria-hidden="true" />
                  <span>Laporan PDF</span>
                </button>
                {onOpenPitchView && (
                  <button
                    type="button"
                    onClick={onOpenPitchView}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] border border-white/[0.14] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                  >
                    <Presentation className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
                    <span>Presentasi</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleBrowserPrint}
                  aria-label="Cetak halaman via dialog browser"
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] border border-white/[0.14] text-white text-xs sm:text-sm font-medium hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>Cetak</span>
                </button>
              </div>
            </div>

            {exportMessage && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg bg-white/[0.1] border border-white/[0.14] px-3.5 py-2 text-xs text-slate-100 font-medium inline-block"
              >
                {exportMessage}
              </div>
            )}
          </div>
        </div>

        {/* Automatic Conclusion Paragraph & Aggregates */}
        <div className="p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
              Kesimpulan Analisis Otomatis
            </h3>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {result.conclusion}
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-white/[0.08] grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Total Investasi Nominal</span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatRupiah(result.totalInvestmentNominal)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Pendapatan ({state.general.duration} Thn)
              </span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatRupiah(result.totalRevenueNominal)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Biaya Operasional ({state.general.duration} Thn)
              </span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatRupiah(result.totalOpexNominal)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">
                Total Laba Bersih Kumulatif
              </span>
              <span
                className={`text-sm font-bold font-mono tabular-nums ${
                  result.totalNetProfitNominal >= 0
                    ? 'text-[#15803D] dark:text-[#30D158]'
                    : 'text-[#C81E1E] dark:text-[#FF6961]'
                }`}
              >
                {formatRupiah(result.totalNetProfitNominal)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4-Pillar Quick Jump Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {pillarCards.map((pillar) => {
          const IconComponent = pillar.icon;
          return (
            <button
              key={pillar.step}
              type="button"
              onClick={() => onNavigateStep(pillar.step)}
              className={`group text-left rounded-[16px] border shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:shadow-none p-3.5 sm:p-4 flex items-center gap-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA] ${pillar.tint}`}
            >
              <div
                className={`w-10 h-10 rounded-[10px] ${pillar.iconBg} flex items-center justify-center shrink-0`}
              >
                <IconComponent className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {pillar.title}
                </span>
                <span className="block text-sm sm:text-base font-bold font-kpi tabular-nums text-[#0F172A] dark:text-white truncate mt-0.5">
                  {pillar.metric}
                </span>
              </div>
              <ChevronRight
                className="w-4 h-4 text-slate-400 group-hover:text-[#1D4ED8] dark:group-hover:text-[#60A5FA] shrink-0 transition-colors"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Chart (a): Pendapatan vs Biaya per Tahun */}
        <div className="ios-surface p-5 sm:p-6 transition-colors">
          <div className="mb-4">
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
              Pendapatan vs Biaya Operasional per Tahun
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan arus pendapatan tahunan, biaya operasional, dan laba bersih (Tahun 1–
              {state.general.duration}).
            </p>
          </div>
          <div className="h-[300px] w-full" data-testid="chart-revenue-cost">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueVsCostData} margin={{ top: 10, right: 12, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                <YAxis
                  tick={{ fontSize: 12, fill: axisTickColor }}
                  width={80}
                  tickFormatter={(val: number) => formatRupiah(val, { compact: true })}
                />
                <RechartsTooltip
                  formatter={(value) => formatRupiah(Number(value ?? 0))}
                  labelFormatter={(label) => `Periode ${label}`}
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: '13px' }} />
                <Bar
                  dataKey="Pendapatan"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="Biaya Operasional"
                  fill="#D97706"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="Laba Bersih"
                  fill="#1D4ED8"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart (b): Arus Kas Kumulatif + Payback Marker */}
        <div className="ios-surface p-5 sm:p-6 transition-colors">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                Arus Kas Kumulatif & Titik Payback
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Kurva pemulihan modal nominal dan terdiskonto (Present Value) dari Tahun 0 hingga Tahun{' '}
                {state.general.duration}.
              </p>
            </div>
            {result.simplePayback.achieved && (
              <span className="text-xs sm:text-sm font-semibold text-[#15803D] dark:text-[#30D158] font-mono tabular-nums">
                Titik impas: {result.simplePayback.formatted}
              </span>
            )}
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
                  tickFormatter={(val: number) => formatRupiah(val, { compact: true })}
                />
                <RechartsTooltip
                  formatter={(value) => formatRupiah(Number(value ?? 0))}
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
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3.5 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="PV Kumulatif"
                  stroke="#6366F1"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Pembuat Grafik Kustom Interaktif */}
      <CustomChartBuilder
        state={state}
        result={result}
        isDark={isDark}
        charts={state.customCharts ?? []}
        onChangeCharts={onChangeCustomCharts}
        openRequestCounter={chartBuilderOpenSignal}
      />

      {/* Analisis Sensitivitas */}
      <div className="ios-surface p-5 sm:p-6 transition-colors">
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div>
              <div className="flex items-center justify-between text-sm mb-2">
                <label htmlFor="sens-revenue" className="font-semibold text-[#1C1C1E] dark:text-slate-100">
                  Perubahan Pendapatan
                </label>
                <span className="font-mono tabular-nums font-bold text-[#15803D] dark:text-[#30D158]">
                  {revenueDeltaPct > 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`}
                </span>
              </div>
              <input
                id="sens-revenue"
                type="range"
                min={-30}
                max={30}
                step={1}
                value={revenueDeltaPct}
                onChange={(e) => setRevenueDeltaPct(Number(e.target.value))}
                className="w-full ios-slider accent-[#34C759]"
              />
              <div className="flex items-center justify-between gap-1.5 mt-2">
                {[-20, -10, 0, 10, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRevenueDeltaPct(preset)}
                    className={`flex-1 py-1 rounded-[9px] text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                      revenueDeltaPct === preset
                        ? 'bg-[#34C759]/18 text-[#15803D] dark:bg-[#30D158]/25 dark:text-[#30D158]'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300 hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C]'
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
                <span className="font-mono tabular-nums font-bold text-[#D97706] dark:text-[#FBBF24]">
                  {opexDeltaPct > 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`}
                </span>
              </div>
              <input
                id="sens-opex"
                type="range"
                min={-30}
                max={30}
                step={1}
                value={opexDeltaPct}
                onChange={(e) => setOpexDeltaPct(Number(e.target.value))}
                className="w-full ios-slider accent-[#FF9500]"
              />
              <div className="flex items-center justify-between gap-1.5 mt-2">
                {[-20, -10, 0, 10, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOpexDeltaPct(preset)}
                    className={`flex-1 py-1 rounded-[9px] text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                      opexDeltaPct === preset
                        ? 'bg-[#FF9500]/18 text-[#B45309] dark:bg-[#FF9F0A]/25 dark:text-[#FBBF24]'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300 hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C]'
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
              className={`rounded-2xl border p-3.5 ${
                sensitivity.npv > 0
                  ? 'border-[#34C759]/35 bg-[#EFFAF3] dark:border-[#30D158]/35 dark:bg-[#11281B]'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2] dark:border-[#FF453A]/35 dark:bg-[#2B1416]'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">NPV Skenario</span>
              <span className="mt-1 block text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatRupiah(sensitivity.npv)}
              </span>
              <span className="mt-1 block text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                Selisih: {npvDelta >= 0 ? '+' : ''}
                {formatRupiah(npvDelta)}
              </span>
            </div>

            <div
              data-testid="sensitivity-irr"
              className={`rounded-2xl border p-3.5 ${
                sensitivity.irr.value !== null &&
                sensitivity.irr.value > state.general.discountRate
                  ? 'border-[#34C759]/35 bg-[#EFFAF3] dark:border-[#30D158]/35 dark:bg-[#11281B]'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2] dark:border-[#FF453A]/35 dark:bg-[#2B1416]'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">IRR Skenario</span>
              <span className="mt-1 block text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {sensitivity.irr.value !== null
                  ? formatPercent(sensitivity.irr.value)
                  : 'Tidak ditemukan'}
              </span>
              <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">
                WACC: {formatPercent(state.general.discountRate, 1)}
              </span>
            </div>

            <div
              className={`rounded-2xl border p-3.5 ${
                sensitivity.overallFeasible
                  ? 'border-[#34C759]/35 bg-[#EFFAF3] dark:border-[#30D158]/35 dark:bg-[#11281B]'
                  : 'border-[#FF3B30]/35 bg-[#FEF2F2] dark:border-[#FF453A]/35 dark:bg-[#2B1416]'
              }`}
            >
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Status Skenario</span>
              <span
                className={`mt-1 inline-flex items-center gap-1 text-sm font-bold ${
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
              </span>
              <span className="mt-1 block text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                PI: {formatIndex(sensitivity.pi)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Perbandingan Skenario (Pesimis, Moderat, Optimis) */}
      <ScenarioComparisonSection state={state} isDark={isDark} />

      {/* Ringkasan Catatan Asumsi & Profil Risiko */}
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

          <button
            type="button"
            onClick={() => onNavigateStep(1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-medium text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ubah Asumsi & Risiko</span>
          </button>
        </div>

        {!state.notes ||
        (!state.notes.businessAssumptions.trim() &&
          !state.notes.targetMarket.trim() &&
          state.notes.risks.length === 0) ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Belum ada catatan asumsi atau profil risiko yang diisi. Klik &ldquo;Ubah Asumsi & Risiko&rdquo; untuk melengkapi proposal PDF Anda.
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
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {state.notes.businessAssumptions}
                    </p>
                  </div>
                )}
                {state.notes.targetMarket.trim() && (
                  <div className="md:border-l md:border-black/[0.06] md:dark:border-white/[0.08] md:pl-5">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                      Target Pasar & Strategi
                    </span>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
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
                      <th className="py-2 px-3 text-left font-semibold">Risiko Bisnis</th>
                      <th className="py-2 px-3 text-center font-semibold w-28">Dampak</th>
                      <th className="py-2 px-3 text-left font-semibold">Rencana Mitigasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {state.notes.risks.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-3 text-slate-800 dark:text-slate-200 font-medium">
                          {item.risk || '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-md ${RISK_LEVEL_BADGE[item.level]}`}
                          >
                            {item.level}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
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

      {/* Tabel Proyeksi Arus Kas Lengkap */}
      <div className="ios-surface p-5 sm:p-6 transition-colors">
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
              Tabel Proyeksi Arus Kas per Tahun
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Rincian lengkap pendapatan per sumber, biaya per item, EBITDA, pajak, investasi, arus kas bersih, dan nilai sekarang (PV). Geser ke samping pada layar kecil.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-900/[0.08] dark:border-white/[0.1] rounded-[14px]">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#171E2E] border-b border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300">
                <th className="sticky left-0 z-10 bg-slate-50 dark:bg-[#171E2E] py-2.5 px-3.5 text-left font-semibold whitespace-nowrap min-w-[230px] border-r border-slate-200 dark:border-white/[0.1] shadow-[2px_0_6px_rgba(15,23,42,0.04)]">
                  Komponen Proyeksi
                </th>
                {result.cashFlows.map((cf) => (
                  <th
                    key={cf.yearIndex}
                    className="py-2.5 px-3 text-right font-semibold whitespace-nowrap min-w-[135px]"
                  >
                    <div>Thn {cf.yearIndex}</div>
                    <div className="text-xs font-normal text-slate-400 dark:text-slate-500">
                      {cf.calendarYear}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {revenueItemNames.map((name, idx) => (
                <tr key={`rev-row-${idx}`} className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                  <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                    Pendapatan: {name}
                  </td>
                  {result.cashFlows.map((cf) => (
                    <td
                      key={cf.yearIndex}
                      className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      {formatRupiah(cf.revenuesBySource[idx]?.amount ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-200 dark:border-white/[0.1]">
                  Total Pendapatan
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {formatRupiah(cf.totalRevenue)}
                  </td>
                ))}
              </tr>

              {opexItemNames.map((name, idx) => (
                <tr key={`opex-row-${idx}`} className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                  <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                    Biaya: {name}
                  </td>
                  {result.cashFlows.map((cf) => (
                    <td
                      key={cf.yearIndex}
                      className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      {formatRupiah(cf.opexByItem[idx]?.amount ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
              {state.general.enableRevenueSharing && (
                <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                  <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-[#7E22CE] dark:text-[#D8B4FE] whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                    Biaya: Revenue Sharing ({formatPercent(state.general.revenueSharingRate ?? 0, 1)} Pend. Kotor)
                  </td>
                  {result.cashFlows.map((cf) => (
                    <td
                      key={cf.yearIndex}
                      className="py-2 px-3 text-right font-mono tabular-nums text-[#7E22CE] dark:text-[#D8B4FE] whitespace-nowrap"
                    >
                      {formatRupiah(cf.revenueSharing)}
                    </td>
                  ))}
                </tr>
              )}
              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-200 dark:border-white/[0.1]">
                  Total Biaya Operasional
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {formatRupiah(cf.totalOpex)}
                  </td>
                ))}
              </tr>

              <tr className="font-semibold hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  <span className="inline-flex items-center">
                    EBITDA
                    <InfoTooltip
                      term="EBITDA"
                      description="Laba sebelum bunga, pajak, dan penyusutan (Total Pendapatan dikurangi Total Biaya Operasional)."
                    />
                  </span>
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {formatRupiah(cf.ebitda)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Penyusutan (Garis Lurus)
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                  >
                    {formatRupiah(cf.depreciation)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Laba Kena Pajak
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.taxableIncome < 0
                        ? 'text-[#C81E1E] dark:text-[#FF6961]'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {formatRupiah(cf.taxableIncome)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Pajak Penghasilan ({state.general.taxRate}%)
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                  >
                    {formatRupiah(cf.tax)}
                  </td>
                ))}
              </tr>

              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/70 font-semibold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-200 dark:border-white/[0.1]">
                  Laba Bersih
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.netIncome < 0
                        ? 'text-[#C81E1E] dark:text-[#FF6961]'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatRupiah(cf.netIncome)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Investasi & Modal Kerja (Keluar)
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-[#C81E1E] dark:text-[#FF6961] whitespace-nowrap"
                  >
                    {cf.investmentOutflow > 0 ? `-${formatRupiah(cf.investmentOutflow)}` : 'Rp 0'}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Nilai Sisa & Pengembalian Modal Kerja
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-[#15803D] dark:text-[#30D158] whitespace-nowrap"
                  >
                    {formatRupiah(cf.salvageInflow + cf.workingCapitalReturnInflow)}
                  </td>
                ))}
              </tr>

              <tr className="bg-[#EFFAF3] dark:bg-[#11281B] font-bold">
                <td className="sticky left-0 z-10 bg-[#EFFAF3] dark:bg-[#11281B] py-2.5 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-[#34C759]/20 dark:border-[#30D158]/25">
                  Arus Kas Bersih (Net Cash Flow)
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.netCashFlow >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {formatRupiah(cf.netCashFlow)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50 font-medium">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-800 dark:text-slate-200 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Arus Kas Kumulatif
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.cumulativeCashFlow >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {formatRupiah(cf.cumulativeCashFlow)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  Faktor Diskonto (r = {formatPercent(state.general.discountRate, 1)})
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap"
                  >
                    {cf.discountFactor.toFixed(4)}
                  </td>
                ))}
              </tr>

              <tr className="hover:bg-[#F9F9FB] dark:hover:bg-[#2C2C2E]/50">
                <td className="sticky left-0 z-10 bg-white dark:bg-[#1C1C1E] py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-white/[0.08]">
                  PV Arus Kas
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.pvCashFlow >= 0
                        ? 'text-slate-800 dark:text-slate-200'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {formatRupiah(cf.pvCashFlow)}
                  </td>
                ))}
              </tr>

              <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/80 font-bold">
                <td className="sticky left-0 z-10 bg-[#F9F9FB] dark:bg-[#2C2C2E] py-2.5 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-200 dark:border-white/[0.1]">
                  PV Kumulatif (NPV Berjalan)
                </td>
                {result.cashFlows.map((cf) => (
                  <td
                    key={cf.yearIndex}
                    className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      cf.cumulativePv >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {formatRupiah(cf.cumulativePv)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
