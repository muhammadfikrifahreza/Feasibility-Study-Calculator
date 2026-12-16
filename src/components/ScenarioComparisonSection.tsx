import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { CheckCircle2, AlertCircle, RotateCcw, GitCompare, Image as ImageIcon } from 'lucide-react';
import type { CurrencyCode, ProjectState, ScenarioConfig } from '../types/feasibility';
import type { VisualAssetId } from '../utils/visualAssetSvgBuilder';
import { normalizeCurrencyCode } from '../utils/currencies';
import {
  calculateScenarioComparison,
  DEFAULT_SCENARIOS,
} from '../utils/feasibilityEngine';
import { formatDisplayCurrency, formatIndex, formatPercent } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';
import { AutoScrollText } from './AutoScrollText';
import { AnimatedNumber } from './MotionPrimitives';
import { ExplainSectionButton } from './ExplainSectionButton';
import {
  buildScenarioComparisonExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface ScenarioComparisonSectionProps {
  state: ProjectState;
  isDark: boolean;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
}

const SCENARIO_STYLE: Record<
  ScenarioConfig['key'],
  {
    accentText: string;
    cardTint: string;
    barColor: string;
    badgeBg: string;
  }
> = {
  pessimistic: {
    accentText: 'text-[#C81E1E] dark:text-[#FF6961]',
    cardTint:
      'border-[#FF3B30]/30 bg-[#FEF2F2]/72 dark:border-[#FF453A]/35 dark:bg-[#2B1416]/68 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]',
    barColor: '#FF453A',
    badgeBg: 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
  },
  moderate: {
    accentText: 'text-[#007AFF] dark:text-[#64D2FF]',
    cardTint:
      'border-[#007AFF]/35 bg-[#EFF6FF]/72 dark:border-[#0A84FF]/40 dark:bg-[#112036]/68 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]',
    barColor: '#007AFF',
    badgeBg: 'bg-[#007AFF]/15 text-[#005BBF] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]',
  },
  optimistic: {
    accentText: 'text-[#15803D] dark:text-[#30D158]',
    cardTint:
      'border-[#34C759]/35 bg-[#EFFAF3]/72 dark:border-[#30D158]/35 dark:bg-[#11281B]/68 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]',
    barColor: '#34C759',
    badgeBg: 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]',
  },
};

export const ScenarioComparisonSection: React.FC<ScenarioComparisonSectionProps> = ({
  state,
  isDark,
  onOpenVisualAssets,
  onExplainSection,
}) => {
  const [scenarios, setScenarios] = useState<ScenarioConfig[]>(DEFAULT_SCENARIOS);
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (amountInIdr: number, options?: { compact?: boolean }) =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const comparisons = useMemo(
    () => calculateScenarioComparison(state, scenarios),
    [state, scenarios],
  );

  const chartData = useMemo(
    () =>
      comparisons.map((item) => ({
        name: item.config.label,
        key: item.config.key,
        NPV: Math.round(item.result.npv),
      })),
    [comparisons],
  );

  const isCustomized = useMemo(
    () =>
      scenarios.some(
        (s, i) =>
          s.revenueDeltaPct !== DEFAULT_SCENARIOS[i].revenueDeltaPct ||
          s.opexDeltaPct !== DEFAULT_SCENARIOS[i].opexDeltaPct,
      ),
    [scenarios],
  );

  const updateScenarioDelta = (
    key: ScenarioConfig['key'],
    field: 'revenueDeltaPct' | 'opexDeltaPct',
    rawValue: string,
  ) => {
    const parsed = rawValue === '' || rawValue === '-' ? 0 : Number(rawValue);
    const clamped = Number.isFinite(parsed) ? Math.max(-80, Math.min(200, parsed)) : 0;
    setScenarios((prev) =>
      prev.map((item) => (item.key === key ? { ...item, [field]: clamped } : item)),
    );
  };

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
    <div
      data-testid="scenario-comparison-section"
      className="ios-surface p-5 sm:p-6 space-y-5 transition-colors"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#007AFF] to-[#00C7BE] text-white flex items-center justify-center shrink-0 shadow-xs">
            <GitCompare className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white flex items-center">
              Perbandingan Skenario (Pesimis · Moderat · Optimis)
              <InfoTooltip
                term="Analisis Tiga Skenario"
                description="Membandingkan ketahanan finansial proyek sekaligus pada kondisi konservatif (Pesimis), dasar (Moderat), dan ekspansif (Optimis)."
              />
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Bandingkan NPV, IRR, Payback Period, dan Profitability Index dalam tiga skenario bisnis sekaligus. Persentase perubahan bisa disesuaikan.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full shrink-0">
          {onExplainSection && (
            <ExplainSectionButton
              title="Jelaskan perbandingan 3 skenario ini dengan AI"
              testId="explain-scenario-comparison"
              onClick={() =>
                onExplainSection(
                  buildScenarioComparisonExplainRequest(state, comparisons),
                )
              }
            />
          )}
          {onOpenVisualAssets && (
            <button
              type="button"
              onClick={() => onOpenVisualAssets('scenario_comparison')}
              title="Ekspor perbandingan skenario ini ke PNG atau SVG"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
              <span>PNG/SVG</span>
            </button>
          )}
          {isCustomized && (
            <button
              type="button"
              onClick={() => setScenarios(DEFAULT_SCENARIOS)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Skenario Default</span>
            </button>
          )}
        </div>
      </div>

      {/* 3 Scenario Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {comparisons.map(({ config, result: sRes }) => {
          const style = SCENARIO_STYLE[config.key];
          const isModerate = config.key === 'moderate';
          return (
            <div
              key={config.key}
              data-testid={`scenario-card-${config.key}`}
              className={`rounded-[18px] border p-4 space-y-3 transition-colors ${style.cardTint}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-sm sm:text-base font-bold ${style.accentText}`}>
                  {config.label}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                    sRes.overallFeasible
                      ? 'text-[#15803D] dark:text-[#30D158]'
                      : 'text-[#C81E1E] dark:text-[#FF6961]'
                  }`}
                >
                  {sRes.overallFeasible ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</span>
                </span>
              </div>

              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  Net Present Value (NPV)
                </span>
                <span className="text-lg sm:text-xl font-bold font-kpi text-slate-900 dark:text-white">
                  <AnimatedNumber value={sRes.npv} format={(v) => fmtMoney(v)} />
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] text-xs sm:text-sm">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">IRR</span>
                  <span className="font-kpi font-semibold text-slate-900 dark:text-white">
                    <AnimatedNumber value={sRes.irr.value} format={(v) => formatPercent(v, 1)} />
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">PI</span>
                  <span className="font-kpi font-semibold text-slate-900 dark:text-white">
                    <AnimatedNumber value={sRes.pi} format={(v) => formatIndex(v)} />
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Payback</span>
                  <AutoScrollText className="font-kpi font-semibold text-slate-900 dark:text-white">
                    {sRes.simplePayback.achieved
                      ? `${sRes.simplePayback.years}t ${sRes.simplePayback.months}b`
                      : 'Tidak'}
                  </AutoScrollText>
                </div>
              </div>

              {/* Editable assumptions for Pesimis & Optimis */}
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`scen-rev-${config.key}`}
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Pendapatan (%)
                  </label>
                  <input
                    id={`scen-rev-${config.key}`}
                    type="number"
                    disabled={isModerate}
                    value={config.revenueDeltaPct}
                    onChange={(e) =>
                      updateScenarioDelta(config.key, 'revenueDeltaPct', e.target.value)
                    }
                    className="w-full rounded-lg ios-glass-input px-2.5 py-1.5 text-xs sm:text-sm font-kpi text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`scen-opex-${config.key}`}
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Biaya Ops (%)
                  </label>
                  <input
                    id={`scen-opex-${config.key}`}
                    type="number"
                    disabled={isModerate}
                    value={config.opexDeltaPct}
                    onChange={(e) =>
                      updateScenarioDelta(config.key, 'opexDeltaPct', e.target.value)
                    }
                    className="w-full rounded-lg ios-glass-input px-2.5 py-1.5 text-xs sm:text-sm font-kpi text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Comparison Table + Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-7 overflow-x-auto border border-black/[0.06] dark:border-white/[0.1] rounded-2xl">
          <table className="w-full border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.1] text-slate-600 dark:text-slate-300">
                <th className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-left font-semibold border-r border-black/[0.06] dark:border-white/[0.1]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug">
                    Indikator
                  </div>
                </th>
                {comparisons.map(({ config }) => (
                  <th
                    key={config.key}
                    className="py-2.5 px-2.5 sm:px-3 text-right font-semibold whitespace-nowrap"
                  >
                    {config.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 text-slate-600 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Asumsi Pendapatan / Biaya
                  </div>
                </td>
                {comparisons.map(({ config }) => (
                  <td
                    key={config.key}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                  >
                    {config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`}{' '}
                    /{' '}
                    {config.opexDeltaPct >= 0 ? `+${config.opexDeltaPct}%` : `${config.opexDeltaPct}%`}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 font-semibold text-slate-900 dark:text-white border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Net Present Value (NPV)
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td
                    key={config.key}
                    className={`py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                      sRes.npv > 0
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : 'text-[#C81E1E] dark:text-[#FF6961]'
                    }`}
                  >
                    {fmtMoney(sRes.npv)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    IRR
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td
                    key={config.key}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {sRes.irr.value !== null ? formatPercent(sRes.irr.value) : 'Tidak ditemukan'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Payback Sederhana
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td
                    key={config.key}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {sRes.simplePayback.formatted}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Payback Terdiskonto
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td
                    key={config.key}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {sRes.discountedPayback.formatted}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-2.5 sm:px-3 text-slate-700 dark:text-slate-300 border-r border-slate-100 dark:border-white/[0.08]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Profitability Index (PI)
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td
                    key={config.key}
                    className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    {formatIndex(sRes.pi)}
                  </td>
                ))}
              </tr>
              <tr className="bg-white/55 dark:bg-white/[0.05]">
                <td className="sticky left-0 z-10 bg-white/85 dark:bg-[#1B2233]/88 backdrop-blur-md py-2.5 px-2.5 sm:px-3 font-semibold text-slate-900 dark:text-white border-r border-black/[0.06] dark:border-white/[0.1]">
                  <div className="w-[104px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                    Status Kelayakan
                  </div>
                </td>
                {comparisons.map(({ config, result: sRes }) => (
                  <td key={config.key} className="py-2.5 px-2.5 sm:px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-block text-xs font-bold px-2 py-0.5 rounded-md ${
                        sRes.overallFeasible
                          ? 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                          : 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                      }`}
                    >
                      {sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-5">
          <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 mb-2">
            Grafik Perbandingan NPV Antar Skenario
          </p>
          <div className="h-[240px] w-full" data-testid="chart-scenario-npv">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 12, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
                <YAxis
                  tick={{ fontSize: 12, fill: axisTickColor }}
                  width={82}
                  tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
                />
                <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} />
                <RechartsTooltip
                  formatter={(value) => fmtMoney(Number(value ?? 0))}
                  contentStyle={tooltipStyle}
                />
                <Bar dataKey="NPV" radius={[6, 6, 0, 0]} isAnimationActive animationDuration={340} animationEasing="ease-out">
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={SCENARIO_STYLE[entry.key as ScenarioConfig['key']].barColor}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
