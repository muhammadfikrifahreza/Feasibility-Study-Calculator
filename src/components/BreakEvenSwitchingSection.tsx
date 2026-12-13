import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Image as ImageIcon, RotateCcw, Scale, ShieldCheck, SlidersHorizontal, Table as TableIcon } from 'lucide-react';
import type { CurrencyCode, FeasibilityResult, ProjectState } from '../types/feasibility';
import type { VisualAssetId } from '../utils/visualAssetSvgBuilder';
import { normalizeCurrencyCode } from '../utils/currencies';
import {
  computeBreakEvenAndSwitching,
  type SwitchingCriterionThreshold,
  type SwitchingValueItem,
} from '../utils/advancedAnalysis';
import { formatDisplayCurrency, formatPercent } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';
import { MiniSparkline } from './MiniSparkline';
import { AnimatePresence, motion } from 'motion/react';
import { AnimatedNumber, CollapsibleContent, IOS_SPRING, PROMOTION_EASE } from './MotionPrimitives';
import { ExplainSectionButton } from './ExplainSectionButton';
import {
  buildBepExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface BreakEvenSwitchingSectionProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
}

type BepViewMode = 'overview' | 'table';

function formatSwitchingValueBadge(
  key: SwitchingValueItem['key'],
  entry: Pick<SwitchingCriterionThreshold, 'status' | 'deltaPct' | 'thresholdValuePct'>,
): string {
  if (entry.status === 'not_applicable') return 'N/A';
  if (entry.status === 'never_feasible') return 'Di luar rentang';
  if (entry.status === 'always_feasible') {
    if (key === 'revenue') return '-100%';
    if (key === 'wacc') return '> 300%';
    return '> +400%';
  }
  if (key === 'wacc' && entry.thresholdValuePct !== null) {
    return `Maks ${entry.thresholdValuePct.toFixed(1).replace('.', ',')}%`;
  }
  if (entry.deltaPct !== null) {
    const formatted = Math.abs(entry.deltaPct).toFixed(1).replace('.', ',');
    return entry.deltaPct >= 0 ? `+${formatted}%` : `-${formatted}%`;
  }
  return '—';
}

export const BreakEvenSwitchingSection: React.FC<BreakEvenSwitchingSectionProps> = ({
  state,
  result,
  isDark,
  onOpenVisualAssets,
  onExplainSection,
}) => {
  const [viewMode, setViewMode] = useState<BepViewMode>('overview');
  const [showCustomTargets, setShowCustomTargets] = useState<boolean>(false);
  const [targetNpvInput, setTargetNpvInput] = useState<number>(0);

  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (amountInIdr: number, options?: { compact?: boolean }) =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const effectiveTargetNpv = Number.isFinite(targetNpvInput) ? targetNpvInput : 0;
  const isDefaultTargets = Math.abs(effectiveTargetNpv) < 1;

  const report = useMemo(
    () =>
      computeBreakEvenAndSwitching(state, result, {
        targetNpv: effectiveTargetNpv,
      }),
    [state, result, effectiveTargetNpv],
  );

  const chartData = useMemo(
    () =>
      report.yearlyRows.map((row) => ({
        name: `Thn ${row.yearIndex}`,
        'Pendapatan Rencana': Math.round(row.projectedRevenue),
        'BEP Kas (EBITDA = 0)':
          row.bepEbitdaRevenue !== null ? Math.round(row.bepEbitdaRevenue) : 0,
        'BEP Akuntansi (EBIT = 0)':
          row.bepEbitRevenue !== null ? Math.round(row.bepEbitRevenue) : 0,
      })),
    [report.yearlyRows],
  );

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#e2e8f0';
  const tooltipStyle = {
    borderRadius: '14px',
    border: isDark ? '1px solid rgba(255,255,255,0.16)' : '1px solid rgba(255,255,255,0.75)',
    backgroundColor: isDark ? 'rgba(24, 28, 42, 0.84)' : 'rgba(255, 255, 255, 0.84)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    color: isDark ? '#f8fafc' : '#0f172a',
    fontSize: '13px',
  };

  return (
    <section
      id="analisa-bep"
      data-testid="break-even-switching-section"
      className="ios-surface p-5 sm:p-6 space-y-5 transition-colors"
    >
      <div className="space-y-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Scale className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white flex items-center">
                Analisa Titik Impas (BEP) &amp; Switching Value
                <InfoTooltip
                  term="Break-Even & Switching Value (NPV)"
                  description="BEP mengukur pendapatan minimal agar operasi tidak merugi (EBITDA=0 dan EBIT=0). Switching Value mengukur batas toleransi perubahan Pendapatan, OpEx, CapEx, dan WACC hingga mencapai ambang batas NPV."
                />
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Mengukur Margin of Safety pendapatan tahunan dan batas aman kelayakan berdasarkan kriteria NPV.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {onExplainSection && (
              <ExplainSectionButton
                title="Jelaskan Analisa BEP & Switching Value ini dengan AI"
                testId="explain-bep-switching"
                onClick={() =>
                  onExplainSection(buildBepExplainRequest(state, report, effectiveTargetNpv))
                }
              />
            )}
            {onOpenVisualAssets && (
              <button
                type="button"
                onClick={() => onOpenVisualAssets('bep_analysis')}
                title="Ekspor Analisa BEP & Switching Value ke PNG atau SVG"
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
              onClick={() => setViewMode('overview')}
              className={`relative px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'overview'
                  ? 'text-[#1C1C1E] dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
              }`}
            >
              {viewMode === 'overview' && (
                <motion.span
                  layoutId="bep-view-mode-pill"
                  transition={IOS_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                />
              )}
              <span className="relative z-10">Grafik &amp; Batas Aman</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'table'
                  ? 'text-[#1C1C1E] dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
              }`}
            >
              {viewMode === 'table' && (
                <motion.span
                  layoutId="bep-view-mode-pill"
                  transition={IOS_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tabel Tahunan</span>
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Top KPI Strip: Average BEP & Margin of Safety */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl ios-glass-tile p-3.5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            Rata-rata Pendapatan / Thn
          </span>
          <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-[#1C1C1E] dark:text-white">
            <AnimatedNumber
              value={report.avgProjectedRevenue}
              format={(v) => fmtMoney(v, { compact: true })}
            />
          </span>
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
            Proyeksi Thn 1–{state.general.duration}
          </span>
        </div>

        <div className="rounded-2xl ios-glass-tile p-3.5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            BEP Kas (EBITDA = 0)
          </span>
          <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-[#007AFF] dark:text-[#64D2FF]">
            <AnimatedNumber
              value={report.avgBepEbitdaRevenue}
              format={(v) => fmtMoney(v, { compact: true })}
              fallback="—"
            />
          </span>
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
            Menutup biaya operasional / thn
          </span>
        </div>

        <div className="rounded-2xl ios-glass-tile p-3.5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            BEP Akuntansi (EBIT = 0)
          </span>
          <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-[#AF52DE] dark:text-[#BF5AF2]">
            <AnimatedNumber
              value={report.avgBepEbitRevenue}
              format={(v) => fmtMoney(v, { compact: true })}
              fallback="—"
            />
          </span>
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
            Menutup OpEx + penyusutan
          </span>
        </div>

        <div
          className={`rounded-2xl border backdrop-blur-md p-3.5 transition-colors duration-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${
            report.avgMarginOfSafetyEbitdaPct !== null && report.avgMarginOfSafetyEbitdaPct >= 20
              ? 'border-[#34C759]/35 bg-[#EFFAF3]/72 dark:border-[#30D158]/35 dark:bg-[#11281B]/68'
              : report.avgMarginOfSafetyEbitdaPct !== null && report.avgMarginOfSafetyEbitdaPct >= 0
                ? 'border-[#FF9500]/35 bg-[#FFFBEB]/72 dark:border-[#FF9F0A]/35 dark:bg-[#2B2111]/68'
                : 'border-[#FF3B30]/35 bg-[#FEF2F2]/72 dark:border-[#FF453A]/35 dark:bg-[#2B1416]/68'
          }`}
        >
          <span className="text-xs text-slate-500 dark:text-slate-400 block">
            Margin of Safety (Kas)
          </span>
          <span className="mt-1 block text-base sm:text-lg font-bold font-kpi text-[#1C1C1E] dark:text-white">
            <AnimatedNumber
              value={report.avgMarginOfSafetyEbitdaPct}
              format={(v) => formatPercent(v, 1)}
              fallback="—"
            />
          </span>
          <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">
            {report.avgMarginOfSafetyEbitdaPct !== null && report.avgMarginOfSafetyEbitdaPct >= 0
              ? 'Bantalan di atas titik impas kas'
              : 'Pendapatan di bawah biaya kas'}
          </span>
        </div>
      </div>

      {/* Optional Unit BEP Strip when Unit Pricing is active */}
      {report.unitSummary && (
        <div className="rounded-2xl border border-[#007AFF]/20 dark:border-[#0A84FF]/30 bg-[#EFF6FF]/68 dark:bg-[#112036]/68 backdrop-blur-md px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-[#1C1C1E] dark:text-white">
              Titik Impas Berbasis Unit ({report.unitSummary.itemName})
            </span>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
              Target Tahun 1:{' '}
              <strong className="tabular-nums">
                {Math.round(report.unitSummary.plannedYear1Volume).toLocaleString('id-ID')}{' '}
                {report.unitSummary.unitLabel}/{report.unitSummary.frequencyLabel}
              </strong>{' '}
              · Harga efektif{' '}
              <strong className="tabular-nums">
                {fmtMoney(report.unitSummary.effectiveUnitPriceIdr)}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 tabular-nums min-w-0 max-w-full">
            {report.unitSummary.bepEbitdaVolume !== null && (
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">BEP Kas</span>
                <strong className="text-sm text-[#007AFF] dark:text-[#64D2FF]">
                  {Math.ceil(report.unitSummary.bepEbitdaVolume).toLocaleString('id-ID')}{' '}
                  {report.unitSummary.unitLabel}/{report.unitSummary.frequencyLabel}
                </strong>
              </div>
            )}
            {report.unitSummary.bepEbitVolume !== null && (
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">BEP Laba Usaha</span>
                <strong className="text-sm text-[#AF52DE] dark:text-[#BF5AF2]">
                  {Math.ceil(report.unitSummary.bepEbitVolume).toLocaleString('id-ID')}{' '}
                  {report.unitSummary.unitLabel}/{report.unitSummary.frequencyLabel}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {viewMode === 'overview' ? (
          <motion.div
            key="bep-overview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: PROMOTION_EASE } }}
            exit={{ opacity: 0, y: -3, transition: { duration: 0.08, ease: 'easeIn' } }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch gpu-layer"
          >
          {/* Left: BEP Chart */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="mb-2">
              <h4 className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                Proyeksi Pendapatan vs Titik Impas Tahunan
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selama batang hijau melampaui target BEP, operasi menghasilkan surplus kas &amp; laba usaha.
              </p>
            </div>
            <div className="h-[310px] w-full flex-1" data-testid="chart-bep-yearly">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    width={76}
                    tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
                  />
                  <RechartsTooltip
                    formatter={(value) => fmtMoney(Number(value ?? 0))}
                    labelFormatter={(label) => `Periode ${label}`}
                    contentStyle={tooltipStyle}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="Pendapatan Rencana"
                    fill="#34C759"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="BEP Kas (EBITDA = 0)"
                    fill="#007AFF"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="BEP Akuntansi (EBIT = 0)"
                    fill="#AF52DE"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive animationDuration={340} animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right: NPV Switching Values */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div>
                <h4 className="text-sm font-semibold text-[#1C1C1E] dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#059669] dark:text-[#30D158]" aria-hidden="true" />
                  <span>Batas Aman Kelayakan (Switching Value: NPV)</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ambang batas tiap variabel sebelum kriteria kelayakan NPV tidak lagi terpenuhi.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-start">
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Target:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    NPV {fmtMoney(effectiveTargetNpv, { compact: true })}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowCustomTargets((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[9px] text-xs font-medium ios-glass-control text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors shrink-0 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Atur Target NPV</span>
                </button>
              </div>
            </div>

            <CollapsibleContent isOpen={showCustomTargets}>
              <div
                data-testid="switching-target-controls"
                className="rounded-xl ios-glass-tile p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTargetNpvInput(0)}
                      className={`px-2.5 py-1 rounded-[7px] text-xs font-medium border transition-colors cursor-pointer ${
                        isDefaultTargets
                          ? 'border-[#007AFF]/40 bg-[#EFF6FF]/80 text-[#0055B3] dark:border-[#0A84FF]/50 dark:bg-[#112036]/80 dark:text-[#64D2FF]'
                          : 'ios-glass-control text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Impas Standar (NPV = 0)
                    </button>
                  </div>
                  {!isDefaultTargets && (
                    <button
                      type="button"
                      onClick={() => setTargetNpvInput(0)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Reset Impas</span>
                    </button>
                  )}
                </div>

                <label className="block text-xs max-w-xs">
                  <span className="text-slate-600 dark:text-slate-300 block mb-1">
                    Target Min. NPV (Rp)
                  </span>
                  <input
                    type="number"
                    step={10_000_000}
                    value={targetNpvInput}
                    onChange={(e) => setTargetNpvInput(Number(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 rounded-lg ios-glass-input text-[#1C1C1E] dark:text-white tabular-nums text-xs"
                  />
                </label>
              </div>
            </CollapsibleContent>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="switching-values-grid">
              {report.switchingValues.map((item) => {
                const activeView = item.criteria.npv;
                const badgeText = formatSwitchingValueBadge(item.key, activeView);

                return (
                  <div
                    key={item.key}
                    data-testid={`switching-card-${item.key}`}
                    className={`rounded-2xl border backdrop-blur-md p-3.5 transition-colors flex flex-col justify-between ${
                      activeView.status === 'not_applicable'
                        ? 'ios-glass-tile'
                        : activeView.isSafeBuffer
                          ? 'border-[#34C759]/30 bg-[#EFFAF3]/68 dark:border-[#30D158]/30 dark:bg-[#11281B]/68'
                          : 'border-[#FF3B30]/30 bg-[#FEF2F2]/68 dark:border-[#FF453A]/30 dark:bg-[#2B1416]/68'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {item.label}
                        </span>
                        <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                          Basis {item.baselineDisplay}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-baseline justify-between gap-2">
                        <span
                          className={`text-base sm:text-lg font-bold font-kpi ${
                            activeView.status === 'not_applicable'
                              ? 'text-slate-500 dark:text-slate-400'
                              : activeView.isSafeBuffer
                                ? 'text-[#15803D] dark:text-[#30D158]'
                                : 'text-[#C81E1E] dark:text-[#FF6961]'
                          }`}
                        >
                          {badgeText}
                        </span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 text-right tabular-nums">
                          {activeView.targetDisplay}
                        </span>
                      </div>
                    </div>

                    <p className="mt-2.5 pt-2 border-t border-black/[0.05] dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                      {activeView.interpretation}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>
      ) : (
        <motion.div
          key="bep-table"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: PROMOTION_EASE } }}
          exit={{ opacity: 0, y: -3, transition: { duration: 0.08, ease: 'easeIn' } }}
          className="overflow-auto max-h-[480px] border border-black/[0.06] dark:border-white/[0.1] rounded-2xl gpu-layer"
        >
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.1] text-slate-600 dark:text-slate-300">
                <th className="sticky left-0 top-0 z-30 bg-white/82 dark:bg-[#161B28]/84 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-left font-semibold border-r border-black/[0.06] dark:border-white/[0.1]">
                  <div className="w-[74px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug">
                    Periode
                  </div>
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  Pendapatan Rencana
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  Biaya Ops Tetap
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  Penyusutan
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  BEP Kas (EBITDA=0)
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  BEP EBIT (=0)
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  MoS Kas
                </th>
                <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap">
                  MoS Laba Usaha
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {report.yearlyRows.map((row) => (
                <tr
                  key={row.yearIndex}
                  className="ios-table-row"
                >
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 font-medium text-[#1C1C1E] dark:text-white border-r border-slate-100 dark:border-white/[0.08]">
                    <div className="w-[74px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug">
                      Thn {row.yearIndex}{' '}
                      <span className="text-slate-400 font-normal">({row.calendarYear})</span>
                    </div>
                  </td>
                  <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {fmtMoney(row.projectedRevenue)}
                  </td>
                  <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {fmtMoney(row.fixedOpex)}
                  </td>
                  <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {fmtMoney(row.depreciation)}
                  </td>
                  <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold text-[#007AFF] dark:text-[#64D2FF] whitespace-nowrap">
                    {row.bepEbitdaRevenue !== null ? fmtMoney(row.bepEbitdaRevenue) : '—'}
                  </td>
                  <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold text-[#AF52DE] dark:text-[#BF5AF2] whitespace-nowrap">
                    {row.bepEbitRevenue !== null ? fmtMoney(row.bepEbitRevenue) : '—'}
                  </td>
                  <td
                    className={`py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                      row.marginOfSafetyEbitdaPct !== null && row.marginOfSafetyEbitdaPct >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {row.marginOfSafetyEbitdaPct !== null
                      ? formatPercent(row.marginOfSafetyEbitdaPct, 1)
                      : '—'}
                  </td>
                  <td
                    className={`py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                      row.marginOfSafetyEbitPct !== null && row.marginOfSafetyEbitPct >= 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {row.marginOfSafetyEbitPct !== null
                      ? formatPercent(row.marginOfSafetyEbitPct, 1)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            {report.yearlyRows.length > 1 && (
              <tfoot>
                <tr className="bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md font-bold text-[#1C1C1E] dark:text-white border-t-2 border-black/[0.08] dark:border-white/[0.12]">
                  <td className="sticky left-0 bottom-0 z-30 bg-[#EFF6FF]/90 dark:bg-[#0D223A]/90 backdrop-blur-md py-2.5 px-2.5 sm:px-3 border-r border-black/[0.06] dark:border-white/[0.12] whitespace-nowrap">
                    Ringkasan
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <MiniSparkline
                        values={report.yearlyRows.map((r) => r.projectedRevenue)}
                        width={54}
                        height={18}
                        color="#10B981"
                      />
                      <span>
                        {fmtMoney(
                          report.yearlyRows.reduce((s, r) => s + r.projectedRevenue, 0),
                          { compact: true },
                        )}
                      </span>
                    </div>
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap">
                    {fmtMoney(
                      report.yearlyRows.reduce((s, r) => s + r.fixedOpex, 0),
                      { compact: true },
                    )}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap">
                    {fmtMoney(
                      report.yearlyRows.reduce((s, r) => s + r.depreciation, 0),
                      { compact: true },
                    )}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap text-[#007AFF] dark:text-[#64D2FF]">
                    {report.avgBepEbitdaRevenue !== null
                      ? `Avg ${fmtMoney(report.avgBepEbitdaRevenue, { compact: true })}`
                      : '—'}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap text-[#AF52DE] dark:text-[#BF5AF2]">
                    {report.avgBepEbitRevenue !== null
                      ? `Avg ${fmtMoney(report.avgBepEbitRevenue, { compact: true })}`
                      : '—'}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <MiniSparkline
                        values={report.yearlyRows.map((r) => r.marginOfSafetyEbitdaPct ?? 0)}
                        width={46}
                        height={18}
                        autoTone
                        showZeroLine
                      />
                      <span>
                        {report.avgMarginOfSafetyEbitdaPct !== null
                          ? formatPercent(report.avgMarginOfSafetyEbitdaPct, 1)
                          : '—'}
                      </span>
                    </div>
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap">
                    {report.avgMarginOfSafetyEbitPct !== null
                      ? formatPercent(report.avgMarginOfSafetyEbitPct, 1)
                      : '—'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </motion.div>
      )}
      </AnimatePresence>
    </section>
  );
};
