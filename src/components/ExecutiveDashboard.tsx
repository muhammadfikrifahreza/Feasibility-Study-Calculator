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
  FileSpreadsheet,
  FileText,
  Pencil,
  Presentation,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { CurrencyCode, FeasibilityResult, ProjectState } from '../types/feasibility';
import { computeExecutiveMetrics } from '../utils/executiveMetrics';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
} from '../utils/currencies';
import { exportInfographicToPdf, exportToExcel, exportToPdf } from '../utils/exportUtils';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from '../utils/formatters';

interface ExecutiveDashboardProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onNavigateStep: (step: number) => void;
  onOpenChartBuilder: () => void;
  onOpenPitchView?: () => void;
  onChangeDisplayCurrency?: (currency: CurrencyCode) => void;
}

type TrendChartMode = 'cashflow_curve' | 'income_vs_cost';
type DriverCategory = 'revenue' | 'opex' | 'investment';

const DRIVER_COLORS = [
  '#1D4ED8',
  '#059669',
  '#D97706',
  '#6366F1',
  '#0D9488',
  '#E11D48',
];

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  state,
  result,
  isDark,
  onNavigateStep,
  onOpenChartBuilder,
  onOpenPitchView,
  onChangeDisplayCurrency,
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
  const gridStrokeColor = isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0';
  const tooltipStyle = useMemo(
    () => ({
      borderRadius: '12px',
      border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(15,23,42,0.09)',
      backgroundColor: isDark ? '#171E2E' : '#FFFFFF',
      color: isDark ? '#F1F5F9' : '#0F172A',
      fontSize: '13px',
      boxShadow: isDark ? '0 10px 28px rgba(0,0,0,0.45)' : '0 8px 24px rgba(15,23,42,0.08)',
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
      setExportNotice('Kertas kerja Excel (6 sheet) diunduh.');
    } catch {
      setExportNotice('Gagal membuat file Excel. Silakan coba lagi.');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const handleDownloadPdf = async () => {
    try {
      await exportToPdf(state, result);
      setExportNotice('Laporan eksekutif PDF diunduh.');
    } catch {
      setExportNotice('Gagal membuat file PDF. Silakan coba lagi.');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const handleDownloadInfographicPdf = async () => {
    try {
      await exportInfographicToPdf(state, result);
      setExportNotice('Infografis PDF (2 halaman visual) diunduh.');
    } catch {
      setExportNotice('Gagal membuat Infografis PDF. Silakan coba lagi.');
    }
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const customChartsCount = state.customCharts?.length ?? 0;

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="executive-dashboard">
      {/* Band 1: Architectural Executive Verdict Header (Single Boldness Anchor) */}
      <section className="rounded-[18px] overflow-hidden border border-slate-900/15 dark:border-white/[0.1] bg-[#0F172A] dark:bg-[#141B2D] text-white shadow-[0_12px_32px_rgba(15,23,42,0.14)] dark:shadow-none transition-colors">
        <div
          aria-hidden="true"
          className={`h-1 w-full ${
            result.overallFeasible ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
          }`}
        />
        <div className="px-5 py-5 sm:px-7 sm:py-6">
          <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-5">
            <div className="min-w-0 max-w-[68ch] space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold ${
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
                  <span>
                    {result.overallFeasible ? 'Proyek Layak' : 'Tidak Layak'} ({metrics.feasibleCriteriaCount}/4 Kriteria)
                  </span>
                </span>
                <span className="px-2.5 py-1 rounded-md bg-white/[0.07] text-slate-200 font-kpi tabular-nums">
                  {state.general.baseYear}–{state.general.baseYear + state.general.duration} ({state.general.duration} Thn)
                </span>
                <span className="px-2.5 py-1 rounded-md bg-white/[0.07] text-slate-200 font-kpi tabular-nums">
                  WACC {formatPercent(state.general.discountRate, 1)}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-white/[0.07] text-slate-200 font-kpi tabular-nums">
                  Modal {fmtMoney(result.totalInvestmentNominal, { compact: true })}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white truncate">
                {state.general.projectName.trim() || 'Proyek Investasi Tanpa Nama'}
              </h1>

              <p className="text-sm text-slate-300 leading-relaxed line-clamp-2">
                {result.conclusion}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onChangeDisplayCurrency && (
                <select
                  aria-label="Mata uang ringkasan"
                  value={displayCurrency}
                  onChange={(e) => onChangeDisplayCurrency(e.target.value as CurrencyCode)}
                  className="px-3 py-2 min-h-[38px] rounded-[10px] bg-white/[0.08] text-white text-xs sm:text-sm font-semibold border border-white/[0.14] hover:bg-white/[0.13] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] transition-colors cursor-pointer"
                >
                  {SUPPORTED_CURRENCIES.map((code) => (
                    <option
                      key={code}
                      value={code}
                      className="text-[#0F172A] bg-white dark:bg-[#121722] dark:text-white"
                    >
                      {CURRENCY_META[code].shortLabel}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-[10px] bg-white text-[#0F172A] text-xs sm:text-sm font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#047857]" aria-hidden="true" />
                <span>Unduh Excel</span>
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
                onClick={() => onNavigateStep(1)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold hover:bg-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit Input</span>
              </button>
            </div>
          </div>

          {exportNotice && (
            <div
              role="status"
              aria-live="polite"
              className="mt-3.5 rounded-lg bg-white/[0.1] border border-white/[0.14] px-3.5 py-1.5 text-xs text-slate-100 font-medium inline-block"
            >
              {exportNotice}
            </div>
          )}
        </div>
      </section>

      {/* Helpful Quick-Start Bar when project has no data yet */}
      {result.totalRevenueNominal === 0 && result.totalInvestmentNominal === 0 && (
        <div className="ios-surface px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
          <div>
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Proyek masih kosong — mulai isi data dalam 4 langkah mudah
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Lengkapi Info Dasar, Pendapatan, Investasi, dan Biaya Operasional untuk melihat hasil kelayakan secara otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateStep(1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[10px] bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
          >
            <span>Mulai Langkah 1</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Band 2: 4 Soft-Tinted Institutional KPI Cards */}
      <section
        aria-label="Indikator Utama Kelayakan Investasi"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4"
      >
        {/* 1. NPV — Soft Cobalt Tint */}
        <div
          data-testid="exec-kpi-npv"
          className="relative overflow-hidden rounded-[16px] bg-gradient-to-b from-[#EFF6FF] to-[#E6F0FE] dark:from-[#13203A] dark:to-[#10192E] border border-[#BFDBFE]/85 dark:border-[#3B82F6]/25 shadow-[0_2px_10px_rgba(29,78,216,0.06)] dark:shadow-none p-4 sm:p-5 flex flex-col justify-between transition-colors"
        >
          <div
            aria-hidden="true"
            className={`absolute top-0 inset-x-0 h-[3px] ${
              result.isNpvFeasible ? 'bg-[#1D4ED8] dark:bg-[#60A5FA]' : 'bg-[#BE123C] dark:bg-[#FB7185]'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#1E3A8A] dark:text-[#BFDBFE]">
              <span className="w-7 h-7 rounded-[8px] bg-white/85 dark:bg-[#1D4ED8]/25 text-[#1D4ED8] dark:text-[#93C5FD] border border-[#BFDBFE]/70 dark:border-[#3B82F6]/30 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Net Present Value</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                result.isNpvFeasible
                  ? 'bg-white/85 text-[#047857] dark:bg-[#059669]/25 dark:text-[#34D399]'
                  : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FB7185]'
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
          <div className="mt-4">
            <p className="text-xl sm:text-2xl font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white truncate">
              {fmtMoney(result.npv)}
            </p>
            <p className="text-xs text-[#3B5998] dark:text-slate-300 mt-1 font-kpi tabular-nums truncate">
              PV Masuk {fmtMoney(result.pvOperatingInflow, { compact: true })}
            </p>
          </div>
        </div>

        {/* 2. IRR — Soft Indigo Mist */}
        <div
          data-testid="exec-kpi-irr"
          className="relative overflow-hidden rounded-[16px] bg-gradient-to-b from-[#EEF2FF] to-[#E6EBFE] dark:from-[#191C3B] dark:to-[#13162F] border border-[#C7D2FE]/85 dark:border-[#818CF8]/25 shadow-[0_2px_10px_rgba(67,56,202,0.06)] dark:shadow-none p-4 sm:p-5 flex flex-col justify-between transition-colors"
        >
          <div
            aria-hidden="true"
            className={`absolute top-0 inset-x-0 h-[3px] ${
              result.isIrrFeasible ? 'bg-[#4338CA] dark:bg-[#818CF8]' : 'bg-[#BE123C] dark:bg-[#FB7185]'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#312E81] dark:text-[#C7D2FE]">
              <span className="w-7 h-7 rounded-[8px] bg-white/85 dark:bg-[#4F46E5]/25 text-[#4338CA] dark:text-[#A5B4FC] border border-[#C7D2FE]/70 dark:border-[#818CF8]/30 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>IRR</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                result.isIrrFeasible
                  ? 'bg-white/85 text-[#047857] dark:bg-[#059669]/25 dark:text-[#34D399]'
                  : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FB7185]'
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
          <div className="mt-4">
            <p className="text-xl sm:text-2xl font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white">
              {result.irr.value !== null ? formatPercent(result.irr.value) : '—'}
            </p>
            <p className="text-xs text-[#4338CA]/85 dark:text-slate-300 mt-1 font-kpi tabular-nums truncate">
              {metrics.irrSpreadPct !== null
                ? `Spread ${metrics.irrSpreadPct >= 0 ? '+' : ''}${formatPercent(metrics.irrSpreadPct, 1)} vs WACC`
                : `Batas WACC ${formatPercent(state.general.discountRate, 1)}`}
            </p>
          </div>
        </div>

        {/* 3. Payback Period — Soft Warm Sand */}
        <div
          data-testid="exec-kpi-payback"
          className="relative overflow-hidden rounded-[16px] bg-gradient-to-b from-[#FFFBEB] to-[#FEF3C7]/65 dark:from-[#261E11] dark:to-[#1C160D] border border-[#FDE68A]/90 dark:border-[#F59E0B]/25 shadow-[0_2px_10px_rgba(180,83,9,0.06)] dark:shadow-none p-4 sm:p-5 flex flex-col justify-between transition-colors"
        >
          <div
            aria-hidden="true"
            className={`absolute top-0 inset-x-0 h-[3px] ${
              result.isPaybackFeasible ? 'bg-[#D97706] dark:bg-[#FBBF24]' : 'bg-[#BE123C] dark:bg-[#FB7185]'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#78350F] dark:text-[#FDE68A]">
              <span className="w-7 h-7 rounded-[8px] bg-white/85 dark:bg-[#D97706]/25 text-[#B45309] dark:text-[#FCD34D] border border-[#FDE68A]/80 dark:border-[#F59E0B]/30 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Payback Period</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                result.isPaybackFeasible
                  ? 'bg-white/85 text-[#047857] dark:bg-[#059669]/25 dark:text-[#34D399]'
                  : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FB7185]'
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
          <div className="mt-4 space-y-1.5">
            <p className="text-xl sm:text-2xl font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white truncate">
              {result.simplePayback.formatted}
            </p>
            {metrics.paybackHorizonRatioPct !== null && (
              <div className="w-full h-1.5 rounded-full bg-[#B45309]/15 dark:bg-white/[0.12] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#D97706] dark:bg-[#FBBF24]"
                  style={{ width: `${metrics.paybackHorizonRatioPct}%` }}
                />
              </div>
            )}
            <p className="text-xs text-[#92400E]/85 dark:text-slate-300 font-kpi tabular-nums truncate">
              Diskonto: {result.discountedPayback.formatted}
            </p>
          </div>
        </div>

        {/* 4. Profitability Index — Soft Sage Mint */}
        <div
          data-testid="exec-kpi-pi"
          className="relative overflow-hidden rounded-[16px] bg-gradient-to-b from-[#ECFDF5] to-[#DCFCE7]/75 dark:from-[#0E261F] dark:to-[#0B1D18] border border-[#A7F3D0]/90 dark:border-[#10B981]/25 shadow-[0_2px_10px_rgba(4,120,87,0.06)] dark:shadow-none p-4 sm:p-5 flex flex-col justify-between transition-colors"
        >
          <div
            aria-hidden="true"
            className={`absolute top-0 inset-x-0 h-[3px] ${
              result.isPiFeasible ? 'bg-[#059669] dark:bg-[#34D399]' : 'bg-[#BE123C] dark:bg-[#FB7185]'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#065F46] dark:text-[#A7F3D0]">
              <span className="w-7 h-7 rounded-[8px] bg-white/85 dark:bg-[#059669]/25 text-[#047857] dark:text-[#6EE7B7] border border-[#A7F3D0]/80 dark:border-[#10B981]/30 flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" aria-hidden="true" />
              </span>
              <span>Profitability Index</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                result.isPiFeasible
                  ? 'bg-white/85 text-[#047857] dark:bg-[#059669]/25 dark:text-[#34D399]'
                  : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#E11D48]/25 dark:text-[#FB7185]'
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
          <div className="mt-4">
            <p className="text-xl sm:text-2xl font-extrabold font-kpi tabular-nums tracking-tight text-[#0F172A] dark:text-white">
              {formatIndex(result.pi)}
            </p>
            <p className="text-xs text-[#047857]/85 dark:text-slate-300 mt-1 font-kpi tabular-nums truncate">
              {result.pi !== null
                ? `${formatIndex(result.pi)} per 1 unit modal`
                : 'Ambang batas > 1,00x'}
            </p>
          </div>
        </div>
      </section>


      {/* Band 2: Trajectory Chart + Financial Ratios Bento (Balanced 12-Col) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Trajectory Visual */}
        <div className="lg:col-span-7 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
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

            <div className="flex items-center gap-1 p-1 rounded-[10px] bg-slate-100 dark:bg-white/[0.06] shrink-0">
              <button
                type="button"
                onClick={() => setTrendMode('cashflow_curve')}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  trendMode === 'cashflow_curve'
                    ? 'bg-white dark:bg-[#1D4ED8] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Arus Kas
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('income_vs_cost')}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  trendMode === 'income_vs_cost'
                    ? 'bg-white dark:bg-[#1D4ED8] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Laba Rugi
              </button>
            </div>
          </div>

          <div className="h-[285px] w-full" data-testid="executive-main-chart">
            {trendMode === 'cashflow_curve' ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={cashFlowTrendData}
                  margin={{ top: 10, right: 12, left: 6, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="execCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={isDark ? 0.3 : 0.2} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={gridStrokeColor}
                    vertical={false}
                  />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <ReferenceLine
                    y={0}
                    stroke={isDark ? '#64748b' : '#94a3b8'}
                    strokeDasharray="4 4"
                  />
                  {simplePaybackChartLabel && (
                    <ReferenceLine
                      x={simplePaybackChartLabel}
                      stroke="#059669"
                      strokeDasharray="3 3"
                      label={{
                        value: `Impas: ${result.simplePayback.formatted}`,
                        position: 'insideTopRight',
                        fill: isDark ? '#34D399' : '#047857',
                        fontSize: 12,
                      }}
                    />
                  )}
                  <Bar
                    dataKey="Arus Kas Bersih"
                    fill="#1D4ED8"
                    fillOpacity={0.82}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="Arus Kas Kumulatif"
                    stroke="#059669"
                    strokeWidth={2.5}
                    fill="url(#execCumulativeFill)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="PV Kumulatif (NPV)"
                    stroke="#6366F1"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={{ r: 3 }}
                    isAnimationActive={false}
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
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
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
            )}
          </div>
        </div>

        {/* Right: 2x3 Visual Financial Ratios Bento */}
        <div className="lg:col-span-5 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                Rasio Keuangan Utama
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Ringkasan efisiensi, profitabilitas & imbal hasil proyek
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateStep(5)}
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Tabel Arus Kas</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-4 flex-1">
            {/* 1. EBITDA Margin */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Margin EBITDA
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-xl font-bold font-kpi tabular-nums text-[#047857] dark:text-[#34D399]">
                  {formatPercent(metrics.avgEbitdaMarginPct, 1)}
                </span>
                <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#059669] dark:bg-[#34D399]"
                    style={{
                      width: `${Math.min(100, Math.max(0, metrics.avgEbitdaMarginPct))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Net Profit Margin */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Margin Laba Bersih
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-xl font-bold font-kpi tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
                  {formatPercent(metrics.avgNetMarginPct, 1)}
                </span>
                <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1D4ED8] dark:bg-[#3B82F6]"
                    style={{
                      width: `${Math.min(100, Math.max(0, metrics.avgNetMarginPct))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 3. Total ROI */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ROI Kumulatif
              </span>
              <div className="mt-2">
                <span
                  className={`block text-xl font-bold font-kpi tabular-nums ${
                    metrics.roiPct >= 0
                      ? 'text-[#0F172A] dark:text-white'
                      : 'text-[#BE123C] dark:text-[#FB7185]'
                  }`}
                >
                  {formatPercent(metrics.roiPct, 1)}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums mt-0.5 truncate">
                  Laba {fmtMoney(result.totalNetProfitNominal, { compact: true })}
                </span>
              </div>
            </div>

            {/* 4. Opex Ratio */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Opex Ratio
              </span>
              <div className="mt-2 space-y-1.5">
                <span className="block text-xl font-bold font-kpi tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                  {formatPercent(metrics.operatingRatioPct, 1)}
                </span>
                <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#D97706] dark:bg-[#F59E0B]"
                    style={{
                      width: `${Math.min(100, Math.max(0, metrics.operatingRatioPct))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 5. CAGR Pendapatan */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                CAGR Pendapatan
              </span>
              <div className="mt-2">
                <span className="block text-xl font-bold font-kpi tabular-nums text-[#0F172A] dark:text-white">
                  {metrics.revenueCagrPct !== null
                    ? `${metrics.revenueCagrPct >= 0 ? '+' : ''}${formatPercent(metrics.revenueCagrPct, 1)}`
                    : '—'}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums mt-0.5 truncate">
                  {metrics.peakRevenueYear
                    ? `Puncak Thn ${metrics.peakRevenueYear.yearIndex}`
                    : 'Tahunan'}
                </span>
              </div>
            </div>

            {/* 6. Sisa Masa Produktif */}
            <div className="rounded-[12px] border border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03] p-3.5 flex flex-col justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Masa Produktif
              </span>
              <div className="mt-2">
                <span className="block text-xl font-bold font-kpi tabular-nums text-[#0F172A] dark:text-white">
                  {metrics.remainingProductiveYears !== null
                    ? `${metrics.remainingProductiveYears.toFixed(1).replace('.', ',')} Thn`
                    : '—'}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Pasca balik modal
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Band 3: Concise Structure Donut + Scenario Snapshot */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Driver Ring Donut + Top Contributors */}
        <div className="lg:col-span-6 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                Struktur Penggerak Utama
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 font-kpi tabular-nums">
                Total: {fmtMoney(activeDriverTotal)}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-[10px] bg-slate-100 dark:bg-white/[0.06] shrink-0">
              <button
                type="button"
                onClick={() => setDriverTab('revenue')}
                className={`px-2.5 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  driverTab === 'revenue'
                    ? 'bg-white dark:bg-[#1D4ED8] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Pendapatan
              </button>
              <button
                type="button"
                onClick={() => setDriverTab('opex')}
                className={`px-2.5 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  driverTab === 'opex'
                    ? 'bg-white dark:bg-[#1D4ED8] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Biaya Ops
              </button>
              <button
                type="button"
                onClick={() => setDriverTab('investment')}
                className={`px-2.5 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  driverTab === 'investment'
                    ? 'bg-white dark:bg-[#1D4ED8] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Modal
              </button>
            </div>
          </div>

          {activeDrivers.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Belum ada komponen bernilai positif untuk kategori ini.
              </p>
              <button
                type="button"
                onClick={() => onNavigateStep(activeDriverTargetStep)}
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
              >
                <span>Tambah Komponen</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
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
                      isAnimationActive={false}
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
                  <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                    Total
                  </span>
                  <span className="text-xs sm:text-sm font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white truncate max-w-[105px]">
                    {fmtMoney(activeDriverTotal, { compact: true })}
                  </span>
                </div>
              </div>

              <div className="sm:col-span-7 divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                {activeDrivers.slice(0, 4).map((item, idx) => {
                  const color = DRIVER_COLORS[idx % DRIVER_COLORS.length];
                  return (
                    <div key={item.id} className="py-2 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span className="font-medium text-[#1C1C1E] dark:text-slate-100 truncate">
                            {item.name}
                          </span>
                        </div>
                        <span className="font-kpi tabular-nums font-semibold text-[#1C1C1E] dark:text-white shrink-0">
                          {formatPercent(item.sharePct, 1)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 pl-4.5">
                        <div className="flex-1 h-1 rounded-full bg-[#E5E5EA] dark:bg-[#2C2C2E] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, item.sharePct)}%`,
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

          <div className="pt-3 mt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-slate-400">
              {activeDrivers.length} komponen tercatat
            </span>
            <button
              type="button"
              onClick={() => onNavigateStep(activeDriverTargetStep)}
              className="inline-flex items-center gap-1 font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Kelola Data</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Right: 3-Card Scenario Stress Snapshot + Quick Links */}
        <div className="lg:col-span-6 ios-surface p-5 flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
                  Uji Ketahanan Skenario
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Perbandingan NPV & IRR pada kondisi Pesimis, Moderat, dan Optimis
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateStep(5)}
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Simulasi ±30%</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4">
              {metrics.scenarios.map(({ config, result: sRes }) => {
                const isModerate = config.key === 'moderate';
                return (
                  <div
                    key={config.key}
                    className={`rounded-[12px] border p-3.5 flex flex-col justify-between transition-colors ${
                      isModerate
                        ? 'border-[#1D4ED8]/25 bg-[#EFF6FF]/75 dark:border-[#3B82F6]/30 dark:bg-[#1D4ED8]/[0.14]'
                        : 'border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/90 dark:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-white">
                        {config.label}
                      </span>
                      {sRes.overallFeasible ? (
                        <CheckCircle2
                          className="w-4 h-4 text-[#059669] dark:text-[#34D399] shrink-0"
                          aria-label="Layak"
                        />
                      ) : (
                        <AlertCircle
                          className="w-4 h-4 text-[#BE123C] dark:text-[#FB7185] shrink-0"
                          aria-label="Tidak Layak"
                        />
                      )}
                    </div>

                    <div className="mt-3 space-y-1">
                      <span
                        className={`block text-base sm:text-lg font-bold font-kpi tabular-nums ${
                          sRes.npv >= 0
                            ? 'text-[#047857] dark:text-[#34D399]'
                            : 'text-[#BE123C] dark:text-[#FB7185]'
                        }`}
                      >
                        {fmtMoney(sRes.npv, { compact: true })}
                      </span>
                      <span className="block text-xs font-kpi tabular-nums text-slate-600 dark:text-slate-300">
                        IRR {sRes.irr.value !== null ? formatPercent(sRes.irr.value, 1) : '—'}
                      </span>
                    </div>

                    <span className="mt-2.5 block text-[11px] font-kpi tabular-nums text-slate-500 dark:text-slate-400">
                      Rev {config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`} / Opex{' '}
                      {config.opexDeltaPct >= 0 ? `+${config.opexDeltaPct}%` : `${config.opexDeltaPct}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 mt-4 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
              Risiko: {metrics.totalRisks} tercatat · {customChartsCount} grafik kustom
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenChartBuilder}
                className="inline-flex items-center gap-1 font-semibold text-[#0F766E] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Buat Grafik</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateStep(5)}
                className="inline-flex items-center gap-1 font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Detail Lengkap</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
