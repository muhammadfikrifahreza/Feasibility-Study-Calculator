import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Download, Image as ImageIcon, TrendingDown, TrendingUp } from 'lucide-react';
import type { FeasibilityResult, ProjectState } from '../types/feasibility';
import type { VisualAssetId } from '../utils/visualAssetSvgBuilder';
import { computeAnnualFinancialRatios } from '../utils/financialRatios';
import { formatPercent } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';
import { MiniSparkline } from './MiniSparkline';
import { AnimatePresence, motion } from 'motion/react';
import { AnimatedNumber, IOS_SPRING, PROMOTION_EASE } from './MotionPrimitives';
import { ExplainSectionButton } from './ExplainSectionButton';
import { CardExportMenu, type CardExportMenuItem } from './CardExportMenu';
import {
  buildFinancialRatiosExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface FinancialRatiosSectionProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
}

type RatioChartTab = 'margins' | 'returns';

function roundPctForChart(val: number | null): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  return Number(val.toFixed(2));
}

function fmtRatioCell(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return formatPercent(val, 1);
}

function sanitizeSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'studi-kelayakan';
}

export const FinancialRatiosSection: React.FC<FinancialRatiosSectionProps> = ({
  state,
  result,
  isDark,
  onOpenVisualAssets,
  onExplainSection,
}) => {
  const [chartTab, setChartTab] = useState<RatioChartTab>('margins');
  const [yearChunkIndex, setYearChunkIndex] = useState<number>(-1);

  const report = useMemo(
    () => computeAnnualFinancialRatios(state, result),
    [state, result],
  );

  const yearChunkSize = 5;
  const yearChunks = useMemo(() => {
    if (report.yearlyRatios.length < 8) return [];
    return Array.from(
      { length: Math.ceil(report.yearlyRatios.length / yearChunkSize) },
      (_, chunkIdx) => {
        const start = chunkIdx * yearChunkSize;
        const end = Math.min(report.yearlyRatios.length, start + yearChunkSize);
        const firstYear = report.yearlyRatios[start]?.yearIndex ?? start + 1;
        const lastYear = report.yearlyRatios[end - 1]?.yearIndex ?? end;
        return {
          index: chunkIdx,
          label: `Thn ${firstYear}–${lastYear}`,
          items: report.yearlyRatios.slice(start, end),
        };
      },
    );
  }, [report.yearlyRatios]);

  const visibleRatios =
    yearChunkIndex >= 0 && yearChunks[yearChunkIndex]
      ? yearChunks[yearChunkIndex].items
      : report.yearlyRatios;

  const chartData = useMemo(
    () =>
      report.yearlyRatios.map((row) => ({
        name: `Thn ${row.yearIndex}`,
        calendarYear: row.calendarYear,
        'EBITDA Margin (%)': roundPctForChart(row.ebitdaMarginPct),
        'EBIT Margin (%)': roundPctForChart(row.ebitMarginPct),
        'Net Margin (%)': roundPctForChart(row.netMarginPct),
        'Rasio Biaya / BOPO (%)': roundPctForChart(row.operatingRatioPct),
        'ROIC (%)': roundPctForChart(row.roicPct),
        'ROA (%)': roundPctForChart(row.roaPct),
        'Return atas CapEx (%)': roundPctForChart(row.capexReturnPct),
      })),
    [report.yearlyRatios],
  );

  const hasOperationalData = report.yearlyRatios.some(
    (r) => r.totalRevenue > 0 || r.cumulativeGrossInvestment > 0,
  );

  const handleExportRatiosCsv = () => {
    if (report.yearlyRatios.length === 0) return;
    const headers = [
      'Tahun Ke',
      'Tahun Kalender',
      'EBITDA Margin (%)',
      'EBIT Margin (%)',
      'Net Profit Margin (%)',
      'Rasio Biaya Ops / BOPO (%)',
      'ROA (%)',
      'ROIC (%)',
      'Return atas Investasi Kumulatif (%)',
      'Konversi Kas Operasional (%)',
    ];
    const fmtCsv = (v: number | null) =>
      v !== null && Number.isFinite(v) ? v.toFixed(2) : '';
    const rows = report.yearlyRatios.map((r) => [
      r.yearIndex,
      r.calendarYear,
      fmtCsv(r.ebitdaMarginPct),
      fmtCsv(r.ebitMarginPct),
      fmtCsv(r.netMarginPct),
      fmtCsv(r.operatingRatioPct),
      fmtCsv(r.roaPct),
      fmtCsv(r.roicPct),
      fmtCsv(r.capexReturnPct),
      fmtCsv(r.cashConversionPct),
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeSlug(state.general.projectName)}-rasio-keuangan.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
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

  const { summary } = report;

  return (
    <section
      data-testid="financial-ratios-section"
      className="ios-surface p-5 sm:p-6 space-y-5 transition-colors"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Activity className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white flex items-center">
              Rasio Keuangan Tahunan (Tahun 1–{state.general.duration})
              <InfoTooltip
                term="Rasio Keuangan Tahunan"
                description="Mengukur profitabilitas (EBITDA & Net Margin), efisiensi biaya operasional (BOPO), serta tingkat imbal hasil terhadap modal dan aset (ROA, ROIC) di setiap tahun operasi."
              />
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Pantau perkembangan margin laba, efisiensi biaya, dan produktivitas modal dari tahun ke tahun.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full shrink-0">
          {onExplainSection && hasOperationalData && (
            <ExplainSectionButton
              title="Jelaskan rasio keuangan tahunan ini dengan AI"
              testId="explain-financial-ratios"
              onClick={() =>
                onExplainSection(
                  buildFinancialRatiosExplainRequest(state, result, chartTab),
                )
              }
            />
          )}
          {(() => {
            const exportItems: CardExportMenuItem[] = [
              ...(onOpenVisualAssets
                ? [
                    {
                      id: 'visual-assets',
                      label: 'Kartu Gambar (PNG / SVG)',
                      description: 'Siap tempel ke presentasi & Canva',
                      icon: ImageIcon,
                      onSelect: () => onOpenVisualAssets('financial_ratios'),
                    },
                  ]
                : []),
              ...(hasOperationalData
                ? [
                    {
                      id: 'csv-ratios',
                      label: 'Ekspor CSV Rasio',
                      description: 'Data tabel rasio tahunan (.csv)',
                      icon: Download,
                      onSelect: handleExportRatiosCsv,
                    },
                  ]
                : []),
            ];

            if (exportItems.length === 0) return null;
            if (exportItems.length === 1) {
              const single = exportItems[0];
              const SingleIcon = single.icon;
              return (
                <button
                  type="button"
                  onClick={() => void single.onSelect()}
                  title={single.label}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SingleIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>{single.id === 'visual-assets' ? 'PNG/SVG' : 'Ekspor CSV'}</span>
                </button>
              );
            }

            return (
              <CardExportMenu
                items={exportItems}
                label="Ekspor"
                title="Ekspor rasio keuangan (PNG, SVG, atau CSV)"
                testId="export-financial-ratios-menu"
              />
            );
          })()}
        </div>
      </div>

      {!hasOperationalData ? (
        <div className="rounded-[16px] border border-dashed border-black/[0.12] dark:border-white/[0.14] px-4 py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Masukkan data pendapatan dan investasi terlebih dahulu untuk menampilkan tabel serta grafik rasio keuangan tahunan.
        </div>
      ) : (
        <>
          {/* 4 Summary Ratio Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[16px] ios-glass-tile p-3.5 space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Rata-Rata EBITDA Margin
              </span>
              <span
                className={`block text-lg sm:text-xl font-bold font-kpi ${
                  (summary.avgEbitdaMarginPct ?? 0) >= 0
                    ? 'text-[#15803D] dark:text-[#30D158]'
                    : 'text-[#C81E1E] dark:text-[#FF6961]'
                }`}
              >
                <AnimatedNumber value={summary.avgEbitdaMarginPct} format={(v) => formatPercent(v, 1)} />
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                EBIT Margin: {fmtRatioCell(summary.avgEbitMarginPct)}
              </span>
            </div>

            <div className="rounded-[16px] ios-glass-tile p-3.5 space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Rata-Rata Net Margin
              </span>
              <span
                className={`block text-lg sm:text-xl font-bold font-kpi ${
                  (summary.avgNetMarginPct ?? 0) >= 0
                    ? 'text-[#0055B3] dark:text-[#64D2FF]'
                    : 'text-[#C81E1E] dark:text-[#FF6961]'
                }`}
              >
                <AnimatedNumber value={summary.avgNetMarginPct} format={(v) => formatPercent(v, 1)} />
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                {summary.marginTrendDeltaPct !== null ? (
                  <>
                    {summary.marginTrendDeltaPct >= 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 text-[#15803D] dark:text-[#30D158]" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5 text-[#C81E1E] dark:text-[#FF6961]" aria-hidden="true" />
                    )}
                    <span className="tabular-nums">
                      Tren {summary.marginTrendDeltaPct >= 0 ? '+' : ''}
                      {formatPercent(summary.marginTrendDeltaPct, 1)} (Thn 1→{state.general.duration})
                    </span>
                  </>
                ) : (
                  <span>Setelah pajak & penyusutan</span>
                )}
              </span>
            </div>

            <div className="rounded-[16px] ios-glass-tile p-3.5 space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Rasio Biaya (BOPO)
              </span>
              <span
                className={`block text-lg sm:text-xl font-bold font-kpi ${
                  summary.avgOperatingRatioPct !== null && summary.avgOperatingRatioPct < 85
                    ? 'text-[#15803D] dark:text-[#30D158]'
                    : summary.avgOperatingRatioPct !== null && summary.avgOperatingRatioPct < 100
                    ? 'text-[#B45309] dark:text-[#FBBF24]'
                    : 'text-[#C81E1E] dark:text-[#FF6961]'
                }`}
              >
                <AnimatedNumber value={summary.avgOperatingRatioPct} format={(v) => formatPercent(v, 1)} />
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                OpEx / Pendapatan (lebih rendah lebih baik)
              </span>
            </div>

            <div className="rounded-[16px] ios-glass-tile p-3.5 space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Rata-Rata ROIC
              </span>
              <span
                className={`block text-lg sm:text-xl font-bold font-kpi ${
                  (summary.avgRoicPct ?? 0) >= state.general.discountRate
                    ? 'text-[#7E22CE] dark:text-[#D8B4FE]'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                <AnimatedNumber value={summary.avgRoicPct} format={(v) => formatPercent(v, 1)} />
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 block tabular-nums">
                ROA: {fmtRatioCell(summary.avgRoaPct)} · WACC {formatPercent(state.general.discountRate, 1)}
              </span>
            </div>
          </div>

          {/* Chart Switcher + Visualization */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-[12px] ios-glass-nav">
                <button
                  type="button"
                  onClick={() => setChartTab('margins')}
                  className={`relative px-3 py-1.5 rounded-[9px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    chartTab === 'margins'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {chartTab === 'margins' && (
                    <motion.span
                      layoutId="ratio-chart-tab-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Tren Margin &amp; Efisiensi (%)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChartTab('returns')}
                  className={`relative px-3 py-1.5 rounded-[9px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    chartTab === 'returns'
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {chartTab === 'returns' && (
                    <motion.span
                      layoutId="ratio-chart-tab-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Imbal Hasil Modal &amp; Aset (%)</span>
                </button>
              </div>

              {summary.bestMarginYear && (
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Puncak Net Margin: Thn {summary.bestMarginYear.yearIndex} (
                  {summary.bestMarginYear.calendarYear}) sebesar{' '}
                  <strong className="text-[#15803D] dark:text-[#30D158]">
                    {formatPercent(summary.bestMarginYear.netMarginPct, 1)}
                  </strong>
                </span>
              )}
            </div>

            <div className="h-[290px] w-full" data-testid="chart-financial-ratios">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={chartTab}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.15, ease: PROMOTION_EASE } }}
                  exit={{ opacity: 0, transition: { duration: 0.08, ease: 'easeIn' } }}
                  className="h-full w-full gpu-layer"
                >
                  <ResponsiveContainer width="100%" height="100%">
                {chartTab === 'margins' ? (
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: 4, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
                    <YAxis
                      tick={{ fontSize: 12, fill: axisTickColor }}
                      width={58}
                      tickFormatter={(val: number) => `${val}%`}
                    />
                    <RechartsTooltip
                      formatter={(value) =>
                        value !== null && value !== undefined
                          ? formatPercent(Number(value), 1)
                          : '—'
                      }
                      labelFormatter={(label, payload) => {
                        const yr = payload?.[0]?.payload?.calendarYear;
                        return yr ? `${label} (${yr})` : String(label);
                      }}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} strokeDasharray="4 4" />
                    <Line
                      type="monotone"
                      dataKey="EBITDA Margin (%)"
                      stroke="#34C759"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                    <Line
                      type="monotone"
                      dataKey="Net Margin (%)"
                      stroke="#007AFF"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                    <Line
                      type="monotone"
                      dataKey="Rasio Biaya / BOPO (%)"
                      stroke="#FF9500"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3 }}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                  </LineChart>
                ) : (
                  <BarChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: 4, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
                    <YAxis
                      tick={{ fontSize: 12, fill: axisTickColor }}
                      width={58}
                      tickFormatter={(val: number) => `${val}%`}
                    />
                    <RechartsTooltip
                      formatter={(value) =>
                        value !== null && value !== undefined
                          ? formatPercent(Number(value), 1)
                          : '—'
                      }
                      labelFormatter={(label, payload) => {
                        const yr = payload?.[0]?.payload?.calendarYear;
                        return yr ? `${label} (${yr})` : String(label);
                      }}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} strokeDasharray="4 4" />
                    <ReferenceLine
                      y={state.general.discountRate}
                      stroke="#AF52DE"
                      strokeDasharray="4 4"
                      label={{
                        value: `WACC ${formatPercent(state.general.discountRate, 1)}`,
                        position: 'insideTopRight',
                        fill: isDark ? '#D8B4FE' : '#7E22CE',
                        fontSize: 11,
                      }}
                    />
                    <Bar
                      dataKey="ROIC (%)"
                      fill="#7C3AED"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                    <Bar
                      dataKey="ROA (%)"
                      fill="#0EA5E9"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                    <Bar
                      dataKey="Return atas CapEx (%)"
                      fill="#10B981"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive animationDuration={340} animationEasing="ease-out"
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* Annual Ratios Table */}
          {yearChunks.length > 0 && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Filter Rentang Tahun Tabel Rasio:
              </span>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] ios-glass-nav">
                <button
                  type="button"
                  onClick={() => setYearChunkIndex(-1)}
                  className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                    yearChunkIndex === -1
                      ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  Semua
                </button>
                {yearChunks.map((ch) => (
                  <button
                    key={ch.index}
                    type="button"
                    onClick={() => setYearChunkIndex(ch.index)}
                    className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-colors cursor-pointer ${
                      yearChunkIndex === ch.index
                        ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-auto max-h-[520px] rounded-[16px] border border-black/[0.06] dark:border-white/[0.08]">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08]">
                  <th className="sticky left-0 top-0 z-30 bg-white/82 dark:bg-[#161B28]/84 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-left font-semibold text-slate-700 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug">
                      Indikator Rasio
                    </div>
                  </th>
                  <th className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 text-center font-semibold text-slate-700 dark:text-slate-200 min-w-[82px] border-r border-black/[0.05] dark:border-white/[0.07]">
                    Grafik
                  </th>
                  {visibleRatios.map((r) => (
                    <th
                      key={r.yearIndex}
                      className="sticky top-0 z-20 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 text-right font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap tabular-nums"
                    >
                      <div>Thn {r.yearIndex}</div>
                      <div className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        {r.calendarYear}
                      </div>
                    </th>
                  ))}
                  <th className="sticky top-0 z-20 md:right-0 md:z-30 py-2.5 px-2.5 sm:px-3 text-right font-bold text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap tabular-nums bg-[#EFF6FF]/85 dark:bg-[#0D223A]/86 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08]">
                    Rata-Rata
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                {/* EBITDA Margin */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      EBITDA Margin
                      <InfoTooltip
                        term="EBITDA Margin"
                        description="Persentase laba operasional sebelum penyusutan dan pajak terhadap total pendapatan (EBITDA ÷ Pendapatan)."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.ebitdaMarginPct ?? 0)}
                      width={66}
                      height={20}
                      autoTone
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.ebitdaMarginPct !== null && r.ebitdaMarginPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-[#15803D] dark:text-[#30D158]'
                      }`}
                    >
                      {fmtRatioCell(r.ebitdaMarginPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgEbitdaMarginPct)}
                  </td>
                </tr>

                {/* EBIT Margin */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      EBIT (Operating) Margin
                      <InfoTooltip
                        term="EBIT Margin"
                        description="Persentase laba usaha setelah penyusutan namun sebelum pajak terhadap total pendapatan ((EBITDA - Penyusutan) ÷ Pendapatan)."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.ebitMarginPct ?? 0)}
                      width={66}
                      height={20}
                      autoTone
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.ebitMarginPct !== null && r.ebitMarginPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {fmtRatioCell(r.ebitMarginPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgEbitMarginPct)}
                  </td>
                </tr>

                {/* Net Profit Margin */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-semibold text-slate-900 dark:text-white border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      Net Profit Margin
                      <InfoTooltip
                        term="Net Profit Margin"
                        description="Persentase laba bersih akhir setelah penyusutan dan pajak penghasilan terhadap total pendapatan."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.netMarginPct ?? 0)}
                      width={66}
                      height={20}
                      autoTone
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                        r.netMarginPct !== null && r.netMarginPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-[#0055B3] dark:text-[#64D2FF]'
                      }`}
                    >
                      {fmtRatioCell(r.netMarginPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-[#0055B3] dark:text-[#64D2FF]">
                    {fmtRatioCell(summary.avgNetMarginPct)}
                  </td>
                </tr>

                {/* Operating Cost Ratio (BOPO) */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      Rasio Biaya Ops (BOPO)
                      <InfoTooltip
                        term="Rasio Biaya Operasional (BOPO)"
                        description="Perbandingan total biaya operasional terhadap pendapatan. Nilai di bawah 100% menandakan operasi menghasilkan EBITDA positif; makin rendah makin efisien."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.operatingRatioPct ?? 0)}
                      width={66}
                      height={20}
                      color="#F59E0B"
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.operatingRatioPct !== null && r.operatingRatioPct >= 100
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {fmtRatioCell(r.operatingRatioPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgOperatingRatioPct)}
                  </td>
                </tr>

                {/* ROIC */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      ROIC (Return on Invested Capital)
                      <InfoTooltip
                        term="ROIC"
                        description="Imbal hasil laba operasi setelah pajak (NOPAT) dibagi rata-rata nilai buku modal & aset terinvestasi di tahun tersebut. Idealnya berada di atas WACC."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.roicPct ?? 0)}
                      width={66}
                      height={20}
                      color="#7C3AED"
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.roicPct !== null && r.roicPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : r.roicPct !== null && r.roicPct >= state.general.discountRate
                          ? 'text-[#7E22CE] dark:text-[#D8B4FE]'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {fmtRatioCell(r.roicPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgRoicPct)}
                  </td>
                </tr>

                {/* ROA */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      ROA (Return on Net Assets)
                      <InfoTooltip
                        term="ROA"
                        description="Laba bersih tahunan dibagi rata-rata nilai buku aset tetap & modal kerja yang aktif pada tahun berjalan."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.roaPct ?? 0)}
                      width={66}
                      height={20}
                      color="#0EA5E9"
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.roaPct !== null && r.roaPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {fmtRatioCell(r.roaPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgRoaPct)}
                  </td>
                </tr>

                {/* Annual Return on Gross CapEx */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      Return atas Investasi Awal
                      <InfoTooltip
                        term="Return atas Investasi Awal"
                        description="Laba bersih tahun berjalan dibagi total investasi & modal kerja bruto kumulatif hingga tahun tersebut (mengukur pengembalian atas modal awal tanpa efek penyusutan nilai buku)."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.capexReturnPct ?? 0)}
                      width={66}
                      height={20}
                      color="#10B981"
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className={`py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap ${
                        r.capexReturnPct !== null && r.capexReturnPct < 0
                          ? 'text-[#C81E1E] dark:text-[#FF6961]'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {fmtRatioCell(r.capexReturnPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgCapexReturnPct)}
                  </td>
                </tr>

                {/* Cash Conversion */}
                <tr className="ios-table-row">
                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 sm:py-2.5 px-2.5 sm:px-3 font-medium text-slate-800 dark:text-slate-200 border-r border-black/[0.06] dark:border-white/[0.08]">
                    <div className="w-[110px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug break-words">
                      Rasio Konversi Kas (OCF/EBITDA)
                      <InfoTooltip
                        term="Rasio Konversi Kas"
                        description="Persentase EBITDA yang benar-benar berubah menjadi arus kas operasional bersih setelah pajak dan arus terminal."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-2.5 text-center border-r border-black/[0.05] dark:border-white/[0.06]">
                    <MiniSparkline
                      values={report.yearlyRatios.map((r) => r.cashConversionPct ?? 0)}
                      width={66}
                      height={20}
                      autoTone
                      showZeroLine
                    />
                  </td>
                  {visibleRatios.map((r) => (
                    <td
                      key={r.yearIndex}
                      className="py-2.5 px-2.5 sm:px-3 text-right tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300"
                    >
                      {fmtRatioCell(r.cashConversionPct)}
                    </td>
                  ))}
                  <td className="md:sticky md:right-0 md:z-10 py-2.5 px-2.5 sm:px-3 text-right font-bold tabular-nums whitespace-nowrap bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md border-l border-black/[0.06] dark:border-white/[0.08] text-slate-900 dark:text-white">
                    {fmtRatioCell(summary.avgCashConversionPct)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
