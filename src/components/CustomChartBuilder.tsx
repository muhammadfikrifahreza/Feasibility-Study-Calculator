import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart2,
  Check,
  Copy,
  Download,
  FileCode2,
  Pencil,
  PieChart as PieChartIcon,
  Plus,
  Trash2,
  TrendingUp,
  Layers,
  Activity,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  CustomChartConfig,
  CustomChartPalette,
  CustomChartPreset,
  CustomChartType,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import { normalizeCurrencyCode } from '../utils/currencies';
import { AutoScrollText } from './AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { CollapsibleContent, SMOOTH_EASE } from './MotionPrimitives';
import {
  CHART_PALETTES,
  CHART_PRESET_METADATA,
  buildCustomChartDataset,
  createCustomChartFromPreset,
  exportChartSvgToPng,
  getAvailableChartMetrics,
  type ChartMetricOption,
} from '../utils/chartBuilderData';
import {
  downloadSvgAsset,
  renderVisualAssetSvg,
} from '../utils/visualAssetSvgBuilder';
import { formatDisplayCurrency } from '../utils/formatters';
import { ExplainSectionButton } from './ExplainSectionButton';
import {
  buildCustomChartExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface CustomChartBuilderProps {
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  charts: CustomChartConfig[];
  onChangeCharts: (charts: CustomChartConfig[]) => void;
  openRequestCounter?: number;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
  readOnly?: boolean;
}

const CHART_TYPE_OPTIONS: Array<{
  type: CustomChartType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: 'bar', label: 'Batang', icon: BarChart2 },
  { type: 'stacked_bar', label: 'Bertumpuk', icon: Layers },
  { type: 'line', label: 'Garis', icon: TrendingUp },
  { type: 'area', label: 'Area', icon: Activity },
  { type: 'donut', label: 'Donat', icon: PieChartIcon },
];

const CHART_TYPE_LABEL: Record<CustomChartType, string> = {
  bar: 'Grafik Batang',
  stacked_bar: 'Batang Bertumpuk',
  line: 'Grafik Garis',
  area: 'Grafik Area',
  donut: 'Grafik Donat',
};

const METRIC_GROUPS: ChartMetricOption['group'][] = [
  'Ringkasan Arus Kas',
  'Sumber Pendapatan',
  'Biaya Operasional',
  'Investasi (CapEx)',
];

interface ChartVisualRendererProps {
  config: CustomChartConfig;
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  heightClass?: string;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

const ChartVisualRenderer: React.FC<ChartVisualRendererProps> = ({
  config,
  state,
  result,
  isDark,
  heightClass = 'h-[300px]',
  containerRef,
}) => {
  const dataset = useMemo(
    () => buildCustomChartDataset(config, state, result),
    [config, state, result],
  );
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (amountInIdr: number, options?: { compact?: boolean }) =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#E5E7EB';
  const tooltipStyle = useMemo(
    () => ({
      borderRadius: '14px',
      border: isDark ? '1px solid #38383A' : '1px solid rgba(0,0,0,0.08)',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
      color: isDark ? '#F5F5F7' : '#1C1C1E',
      fontSize: '13px',
      boxShadow: isDark ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px rgba(0,0,0,0.08)',
    }),
    [isDark],
  );

  const hasNegativeValues = useMemo(() => {
    for (const row of dataset.timeSeriesData) {
      for (const s of dataset.series) {
        if (Number(row[s.key] ?? 0) < 0) return true;
      }
    }
    return false;
  }, [dataset]);

  if (dataset.series.length === 0) {
    return (
      <div
        className={`${heightClass} w-full rounded-[14px] border border-dashed border-black/10 dark:border-white/15 flex items-center justify-center p-6 text-center`}
      >
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
          Pilih minimal 1 metrik atau pos keuangan di panel kiri untuk menampilkan grafik.
        </p>
      </div>
    );
  }

  if (config.chartType === 'donut') {
    if (dataset.donutData.length === 0) {
      return (
        <div
          className={`${heightClass} w-full rounded-[14px] border border-dashed border-black/10 dark:border-white/15 flex items-center justify-center p-6 text-center`}
        >
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
            Belum ada nilai positif pada seri yang dipilih untuk proporsi donat. Coba aktifkan opsi &ldquo;Sertakan Tahun 0&rdquo; atau pilih seri lain.
          </p>
        </div>
      );
    }

    const totalDonut = dataset.donutData.reduce((acc, item) => acc + item.value, 0);

    return (
      <div ref={containerRef} className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={dataset.donutData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="48%"
              innerRadius="50%"
              outerRadius="80%"
              paddingAngle={3}
              isAnimationActive={false}
            >
              {dataset.donutData.map((entry) => (
                <Cell key={entry.name} fill={entry.color} stroke="none" />
              ))}
            </Pie>
            <RechartsTooltip
              formatter={(value) => {
                const num = Number(value ?? 0);
                const pct = totalDonut > 0 ? ((num / totalDonut) * 100).toFixed(1) : '0.0';
                return `${fmtMoney(num)} (${pct}%)`;
              }}
              contentStyle={tooltipStyle}
            />
            {config.showLegend && (
              <Legend
                wrapperStyle={{ fontSize: '13px', paddingTop: '6px' }}
                iconType="circle"
              />
            )}
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (config.chartType === 'line') {
    return (
      <div ref={containerRef} className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={dataset.timeSeriesData}
            margin={{ top: 10, right: 14, left: 10, bottom: 5 }}
          >
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
            )}
            <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
            <YAxis
              tick={{ fontSize: 12, fill: axisTickColor }}
              width={82}
              tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
            />
            <RechartsTooltip
              formatter={(value) => fmtMoney(Number(value ?? 0))}
              labelFormatter={(label) => `Periode ${label}`}
              contentStyle={tooltipStyle}
            />
            {config.showLegend && <Legend wrapperStyle={{ fontSize: '13px' }} />}
            {hasNegativeValues && (
              <ReferenceLine
                y={0}
                stroke={isDark ? '#64748b' : '#94a3b8'}
                strokeDasharray="4 4"
              />
            )}
            {dataset.series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2.5}
                dot={{ r: 3.5 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (config.chartType === 'area') {
    return (
      <div ref={containerRef} className={`${heightClass} w-full`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={dataset.timeSeriesData}
            margin={{ top: 10, right: 14, left: 10, bottom: 5 }}
          >
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
            )}
            <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
            <YAxis
              tick={{ fontSize: 12, fill: axisTickColor }}
              width={82}
              tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
            />
            <RechartsTooltip
              formatter={(value) => fmtMoney(Number(value ?? 0))}
              labelFormatter={(label) => `Periode ${label}`}
              contentStyle={tooltipStyle}
            />
            {config.showLegend && <Legend wrapperStyle={{ fontSize: '13px' }} />}
            {hasNegativeValues && (
              <ReferenceLine
                y={0}
                stroke={isDark ? '#64748b' : '#94a3b8'}
                strokeDasharray="4 4"
              />
            )}
            {dataset.series.map((s) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                fill={s.color}
                fillOpacity={isDark ? 0.24 : 0.16}
                strokeWidth={2.25}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const isStacked = config.chartType === 'stacked_bar';
  return (
    <div ref={containerRef} className={`${heightClass} w-full`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={dataset.timeSeriesData}
          margin={{ top: 10, right: 14, left: 10, bottom: 5 }}
        >
          {config.showGrid && (
            <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
          )}
          <XAxis dataKey="name" tick={{ fontSize: 13, fill: axisTickColor }} />
          <YAxis
            tick={{ fontSize: 12, fill: axisTickColor }}
            width={82}
            tickFormatter={(val: number) => fmtMoney(val, { compact: true })}
          />
          <RechartsTooltip
            formatter={(value) => fmtMoney(Number(value ?? 0))}
            labelFormatter={(label) => `Periode ${label}`}
            contentStyle={tooltipStyle}
          />
          {config.showLegend && <Legend wrapperStyle={{ fontSize: '13px' }} />}
          {hasNegativeValues && (
            <ReferenceLine
              y={0}
              stroke={isDark ? '#64748b' : '#94a3b8'}
              strokeDasharray="4 4"
            />
          )}
          {dataset.series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color}
              stackId={isStacked ? 'stack' : undefined}
              radius={isStacked ? [2, 2, 0, 0] : [5, 5, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

interface SavedChartCardProps {
  chart: CustomChartConfig;
  state: ProjectState;
  result: FeasibilityResult;
  isDark: boolean;
  onEdit: (chart: CustomChartConfig) => void;
  onDuplicate: (chart: CustomChartConfig) => void;
  onDelete: (id: string) => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
  readOnly?: boolean;
}

const SavedChartCard: React.FC<SavedChartCardProps> = ({
  chart,
  state,
  result,
  isDark,
  onEdit,
  onDuplicate,
  onDelete,
  onNotify,
  onExplainSection,
  readOnly = false,
}) => {
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const handleDownloadPng = async () => {
    const ok = await exportChartSvgToPng(chartWrapRef.current, chart.title, isDark);
    if (ok) {
      setDownloaded(true);
      onNotify?.(`Grafik "${chart.title || 'Grafik Kustom'}" diunduh sebagai PNG`);
      window.setTimeout(() => setDownloaded(false), 2200);
    }
  };

  const handleDownloadSvg = () => {
    const asset = renderVisualAssetSvg(`custom:${chart.id}`, state, result, {
      isDark,
      transparentBg: false,
      currency: normalizeCurrencyCode(state.general.displayCurrency),
      showProjectHeader: true,
    });
    downloadSvgAsset(asset, state.general.projectName || 'studi-kelayakan');
    onNotify?.(`Grafik "${chart.title || 'Grafik Kustom'}" diunduh sebagai SVG vektor`);
  };

  return (
    <div
      data-testid={`saved-custom-chart-${chart.id}`}
      className="rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] bg-[#F9F9FB] dark:bg-[#2C2C2E]/55 p-4 flex flex-col gap-3 transition-colors"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-[200px] flex-1">
          <AutoScrollText
            as="h4"
            className="text-sm sm:text-base font-semibold text-[#1C1C1E] dark:text-white"
          >
            {chart.title.trim() || 'Grafik Kustom'}
          </AutoScrollText>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {CHART_TYPE_LABEL[chart.chartType]} · {chart.seriesKeys.length} seri
            {chart.includeYearZero ? ' · Termasuk Thn 0' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 shrink-0">
          {onExplainSection && chart.seriesKeys.length > 0 && (
            <ExplainSectionButton
              compact
              title={`Jelaskan grafik "${chart.title || 'Grafik Kustom'}" dengan AI`}
              testId={`explain-custom-chart-${chart.id}`}
              onClick={() =>
                onExplainSection(buildCustomChartExplainRequest(chart, state, result))
              }
            />
          )}
          <button
            type="button"
            onClick={handleDownloadPng}
            title="Unduh gambar PNG"
            aria-label={`Unduh PNG ${chart.title}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs font-medium text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#F2F2F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {downloaded ? (
              <Check className="w-3.5 h-3.5 text-[#34C759]" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{downloaded ? 'Tersimpan' : 'PNG'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            title="Unduh vektor SVG"
            aria-label={`Unduh SVG ${chart.title}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs font-medium text-[#7E22CE] dark:text-[#C084FC] hover:bg-[#F2F2F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>SVG</span>
          </button>

          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => onEdit(chart)}
                title="Edit grafik"
                aria-label={`Edit ${chart.title}`}
                className="p-1.5 rounded-[10px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-[#007AFF] dark:hover:text-[#64D2FF] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onDuplicate(chart)}
                title="Duplikat grafik"
                aria-label={`Duplikat ${chart.title}`}
                className="p-1.5 rounded-[10px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-[#5856D6] dark:hover:text-[#A78BFA] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onDelete(chart.id)}
                title="Hapus grafik"
                aria-label={`Hapus ${chart.title}`}
                className="p-1.5 rounded-[10px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-[#FF3B30] dark:hover:text-[#FF453A] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      <ChartVisualRenderer
        config={chart}
        state={state}
        result={result}
        isDark={isDark}
        heightClass="h-[260px]"
        containerRef={chartWrapRef}
      />
    </div>
  );
};

export const CustomChartBuilder: React.FC<CustomChartBuilderProps> = ({
  state,
  result,
  isDark,
  charts,
  onChangeCharts,
  openRequestCounter = 0,
  onNotify,
  onExplainSection,
  readOnly = false,
}) => {
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [editingChartId, setEditingChartId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomChartConfig>(() =>
    createCustomChartFromPreset('cashflow_overview', state),
  );
  const [previewDownloaded, setPreviewDownloaded] = useState(false);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const lastSignalRef = useRef<number>(openRequestCounter);

  const availableMetrics = useMemo(() => getAvailableChartMetrics(state), [state]);

  useEffect(() => {
    if (!readOnly && openRequestCounter > 0 && openRequestCounter !== lastSignalRef.current) {
      lastSignalRef.current = openRequestCounter;
      setEditingChartId(null);
      setDraft(createCustomChartFromPreset('cashflow_overview', state));
      setIsEditorOpen(true);
    }
  }, [openRequestCounter, state, readOnly]);

  const handleOpenNew = (preset: CustomChartPreset = 'cashflow_overview') => {
    setEditingChartId(null);
    setDraft(createCustomChartFromPreset(preset, state));
    setIsEditorOpen(true);
  };

  const handleEditExisting = (chart: CustomChartConfig) => {
    setEditingChartId(chart.id);
    setDraft({ ...chart, seriesKeys: [...chart.seriesKeys] });
    setIsEditorOpen(true);
  };

  const handleApplyPreset = (preset: CustomChartPreset) => {
    const fresh = createCustomChartFromPreset(preset, state);
    setDraft((prev) => ({
      ...fresh,
      id: prev.id,
      palette: prev.palette,
    }));
  };

  const handleToggleSeries = (key: string) => {
    setDraft((prev) => {
      const exists = prev.seriesKeys.includes(key);
      return {
        ...prev,
        preset: 'custom',
        seriesKeys: exists
          ? prev.seriesKeys.filter((item) => item !== key)
          : [...prev.seriesKeys, key],
      };
    });
  };

  const handleSaveDraft = () => {
    const cleanTitle = draft.title.trim() || 'Grafik Kustom';
    const nextChart: CustomChartConfig = {
      ...draft,
      title: cleanTitle,
    };

    if (editingChartId) {
      onChangeCharts(charts.map((c) => (c.id === editingChartId ? nextChart : c)));
      onNotify?.(`Grafik "${cleanTitle}" diperbarui`);
    } else {
      onChangeCharts([nextChart, ...charts]);
      onNotify?.(`Grafik "${cleanTitle}" berhasil disimpan`);
    }
    setIsEditorOpen(false);
    setEditingChartId(null);
  };

  const handleDuplicate = (chart: CustomChartConfig) => {
    const copy: CustomChartConfig = {
      ...chart,
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${chart.title} (Salinan)`,
      seriesKeys: [...chart.seriesKeys],
    };
    onChangeCharts([copy, ...charts]);
    onNotify?.(`Grafik "${chart.title}" diduplikasi`);
  };

  const handleDelete = (id: string) => {
    onChangeCharts(charts.filter((c) => c.id !== id));
    if (editingChartId === id) {
      setIsEditorOpen(false);
      setEditingChartId(null);
    }
    onNotify?.('Grafik kustom dihapus', 'info');
  };

  const handleDownloadPreviewPng = async () => {
    const ok = await exportChartSvgToPng(previewWrapRef.current, draft.title, isDark);
    if (ok) {
      setPreviewDownloaded(true);
      onNotify?.(`Pratinjau "${draft.title || 'Grafik Kustom'}" diunduh sebagai PNG`);
      window.setTimeout(() => setPreviewDownloaded(false), 2200);
    }
  };

  return (
    <section
      id="custom-chart-builder"
      data-testid="custom-chart-builder"
      className="ios-surface p-5 sm:p-6 space-y-5 transition-colors scroll-mt-24"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#007AFF] to-[#00C7BE] text-white flex items-center justify-center shrink-0 shadow-xs">
            <BarChart2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-[#1C1C1E] dark:text-white">
              Pembuat Grafik Kustom
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Rancang grafik batang, bertumpuk, garis, area, atau donat dari pos pendapatan, biaya, investasi, dan arus kas Anda, lalu unduh sebagai PNG.
            </p>
          </div>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={() => (isEditorOpen ? setIsEditorOpen(false) : handleOpenNew('cashflow_overview'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] shadow-[0_2px_8px_rgba(0,122,255,0.2)] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isEditorOpen ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tutup Studio</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Buat Grafik Baru</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Live Chart Studio */}
      <CollapsibleContent isOpen={isEditorOpen}>
        <div className="rounded-[20px] border border-black/[0.06] dark:border-white/[0.09] bg-[#F5F5F7]/75 dark:bg-[#2C2C2E]/45 p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Controls */}
            <div className="lg:col-span-5 space-y-4">
              {/* Preset Templates */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  Template Cepat
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(CHART_PRESET_METADATA) as CustomChartPreset[]).map((presetKey) => {
                    const meta = CHART_PRESET_METADATA[presetKey];
                    const active = draft.preset === presetKey;
                    return (
                      <button
                        key={presetKey}
                        type="button"
                        onClick={() => handleApplyPreset(presetKey)}
                        className={`text-left px-2.5 py-2 rounded-[11px] border text-xs transition-all min-w-0 cursor-pointer ${
                          active
                            ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 border-[#007AFF]/40 dark:border-[#0A84FF]/50 text-[#0062CC] dark:text-[#64D2FF] font-semibold'
                            : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E]'
                        }`}
                      >
                        <AutoScrollText>{meta.label}</AutoScrollText>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chart Title */}
              <div>
                <label
                  htmlFor="custom-chart-title"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  Judul Grafik
                </label>
                <input
                  id="custom-chart-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Komposisi Pendapatan per Tahun"
                  className="w-full rounded-[12px] border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] px-3 py-2 text-sm text-[#1C1C1E] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35"
                />
              </div>

              {/* Chart Type */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Jenis Grafik
                </span>
                <div className="grid grid-cols-5 gap-1 bg-white dark:bg-[#1C1C1E] p-1 rounded-[12px] border border-black/[0.06] dark:border-white/[0.08]">
                  {CHART_TYPE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = draft.chartType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, chartType: opt.type }))}
                        className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[9px] text-xs font-medium transition-all min-w-0 cursor-pointer ${
                          active
                            ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <AutoScrollText align="center" className="w-full">
                          {opt.label}
                        </AutoScrollText>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Palette */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Palet Warna
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(CHART_PALETTES) as CustomChartPalette[]).map((paletteKey) => {
                    const palette = CHART_PALETTES[paletteKey];
                    const active = draft.palette === paletteKey;
                    return (
                      <button
                        key={paletteKey}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, palette: paletteKey }))}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-[11px] border text-xs transition-all min-w-0 cursor-pointer ${
                          active
                            ? 'bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 border-[#007AFF]/45 text-[#0062CC] dark:text-[#64D2FF] font-semibold'
                            : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E]'
                        }`}
                      >
                        <AutoScrollText className="flex-1">{palette.label}</AutoScrollText>
                        <span className="flex items-center gap-0.5 shrink-0">
                          {palette.colors.slice(0, 4).map((hex) => (
                            <span
                              key={hex}
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Metric / Series Picker */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Data yang Ditampilkan ({draft.seriesKeys.length} dipilih)
                  </span>
                  {draft.seriesKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, seriesKeys: [] }))}
                      className="text-xs font-medium text-slate-500 hover:text-[#FF3B30] dark:text-slate-400 dark:hover:text-[#FF453A] cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto rounded-[12px] border border-black/[0.07] dark:border-white/[0.09] bg-white dark:bg-[#1C1C1E] p-2.5 space-y-3">
                  {METRIC_GROUPS.map((groupName) => {
                    const groupItems = availableMetrics.filter((m) => m.group === groupName);
                    if (groupItems.length === 0) return null;
                    return (
                      <div key={groupName}>
                        <span className="block text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                          {groupName}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {groupItems.map((metric) => {
                            const selected = draft.seriesKeys.includes(metric.key);
                            return (
                              <button
                                key={metric.key}
                                type="button"
                                onClick={() => handleToggleSeries(metric.key)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] text-xs font-medium border transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[#007AFF] dark:bg-[#0A84FF] border-[#007AFF] dark:border-[#0A84FF] text-white'
                                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-transparent text-slate-700 dark:text-slate-200 hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C]'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                                <span>{metric.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Display Options */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs text-slate-700 dark:text-slate-200">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.includeYearZero}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, includeYearZero: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-[#007AFF] focus:ring-[#007AFF]"
                  />
                  <span>Sertakan Tahun 0</span>
                </label>

                {draft.chartType !== 'donut' && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showGrid}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, showGrid: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-[#007AFF] focus:ring-[#007AFF]"
                    />
                    <span>Garis Bantu (Grid)</span>
                  </label>
                )}

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.showLegend}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, showLegend: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-[#007AFF] focus:ring-[#007AFF]"
                  />
                  <span>Tampilkan Legenda</span>
                </label>
              </div>
            </div>

            {/* Right Live Preview */}
            <div className="lg:col-span-7 space-y-3">
              <div className="rounded-[18px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#007AFF] dark:text-[#64D2FF] block">
                      Pratinjau Langsung
                    </span>
                    <AutoScrollText
                      as="h4"
                      className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white"
                    >
                      {draft.title.trim() || 'Grafik Kustom'}
                    </AutoScrollText>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {CHART_TYPE_LABEL[draft.chartType]} · {draft.seriesKeys.length} seri
                      {draft.includeYearZero ? ' · Tahun 0–' : ' · Tahun 1–'}
                      {state.general.duration}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadPreviewPng}
                    disabled={draft.seriesKeys.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {previewDownloaded ? (
                      <Check className="w-3.5 h-3.5 text-[#34C759]" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{previewDownloaded ? 'PNG Tersimpan' : 'Unduh PNG'}</span>
                  </button>
                </div>

                <ChartVisualRenderer
                  config={draft}
                  state={state}
                  result={result}
                  isDark={isDark}
                  heightClass="h-[320px]"
                  containerRef={previewWrapRef}
                />
              </div>

              {/* Save / Cancel Footer */}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditorOpen(false);
                    setEditingChartId(null);
                  }}
                  className="px-4 py-2 min-h-[40px] rounded-[12px] bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={draft.seriesKeys.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[12px] bg-[#34C759] dark:bg-[#30D158] text-white dark:text-[#0B2212] text-xs font-semibold hover:bg-[#28A745] disabled:opacity-45 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>{editingChartId ? 'Perbarui Grafik' : 'Simpan ke Proyek'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </CollapsibleContent>

      {/* Saved Charts Gallery or Quick Preset Starter */}
      {charts.length === 0 && !isEditorOpen ? (
        readOnly ? (
          <div className="rounded-[18px] border border-dashed border-black/10 dark:border-white/15 bg-[#F9F9FB] dark:bg-[#2C2C2E]/35 p-5">
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Belum ada grafik kustom yang dibuat pada proyek ini.
            </p>
          </div>
        ) : (
        <div className="rounded-[18px] border border-dashed border-black/10 dark:border-white/15 bg-[#F9F9FB] dark:bg-[#2C2C2E]/35 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                Belum ada grafik kustom tersimpan di proyek ini
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Klik salah satu template di bawah untuk langsung membuka pratinjau dan menyimpannya:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(Object.keys(CHART_PRESET_METADATA) as CustomChartPreset[]).map((presetKey) => {
              const meta = CHART_PRESET_METADATA[presetKey];
              return (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => handleOpenNew(presetKey)}
                  className="text-left rounded-[14px] bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 hover:border-[#007AFF]/40 dark:hover:border-[#0A84FF]/50 transition-all group cursor-pointer"
                >
                  <span className="block text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF]">
                    {meta.label}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                    {meta.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        )
      ) : (
        charts.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <AnimatePresence initial={false}>
              {charts.map((chart) => (
                <motion.div
                  key={chart.id}
                  layout="position"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                >
                  <SavedChartCard
                    chart={chart}
                    state={state}
                    result={result}
                    isDark={isDark}
                    readOnly={readOnly}
                    onEdit={handleEditExisting}
                    onDuplicate={handleDuplicate}
                    onDelete={handleDelete}
                    onNotify={onNotify}
                    onExplainSection={onExplainSection}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )
      )}
    </section>
  );
};
