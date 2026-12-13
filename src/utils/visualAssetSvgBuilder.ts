import type {
  CurrencyCode,
  CustomChartConfig,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import {
  computeBreakEvenAndSwitching,
  computeSensitivityMatrix2D,
  computeTornadoAnalysis,
  type MatrixMode,
} from './advancedAnalysis';
import { buildCustomChartDataset, CHART_PALETTES } from './chartBuilderData';
import { computeExecutiveMetrics } from './executiveMetrics';
import {
  calculateScenarioComparison,
  DEFAULT_SCENARIOS,
} from './feasibilityEngine';
import { computeAnnualFinancialRatios } from './financialRatios';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from './formatters';

export type VisualAssetId =
  | 'kpi_scorecard'
  | 'financial_summary'
  | 'cashflow_curve'
  | 'revenue_opex_profit'
  | 'tornado_sensitivity'
  | 'sensitivity_matrix'
  | 'scenario_comparison'
  | 'financial_ratios'
  | 'bep_analysis'
  | 'driver_breakdown'
  | `custom:${string}`;

export type VisualAssetCategory = 'all' | 'kpi' | 'charts' | 'risk';

export type VisualDriverKind = 'revenue' | 'opex' | 'investment';

export interface VisualAssetRenderOptions {
  isDark: boolean;
  transparentBg: boolean;
  currency: CurrencyCode;
  showProjectHeader: boolean;
  driverKind?: VisualDriverKind;
  matrixMode?: MatrixMode;
  tornadoDeltaPct?: number;
}

export interface VisualAssetCatalogItem {
  id: VisualAssetId;
  title: string;
  subtitle: string;
  category: Exclude<VisualAssetCategory, 'all'>;
  width: number;
  height: number;
}

export interface RenderedVisualAsset {
  id: VisualAssetId;
  title: string;
  width: number;
  height: number;
  svg: string;
}

const FONT_SANS =
  '"DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const FONT_DISPLAY =
  '"Manrope", "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO =
  '"JetBrains Mono", "DM Sans", ui-monospace, SFMono-Regular, monospace';

export const STATIC_VISUAL_CATALOG: VisualAssetCatalogItem[] = [
  {
    id: 'kpi_scorecard',
    title: 'Kartu KPI Eksekutif (4 Pilar)',
    subtitle: 'Status kelayakan, NPV, IRR, Payback Period & Profitability Index',
    category: 'kpi',
    width: 1200,
    height: 640,
  },
  {
    id: 'financial_summary',
    title: 'Ringkasan Agregat & Rasio Utama',
    subtitle: 'Total Investasi, Pendapatan, OpEx, Laba Bersih & 6 rasio efisiensi',
    category: 'kpi',
    width: 1200,
    height: 640,
  },
  {
    id: 'cashflow_curve',
    title: 'Grafik Arus Kas Kumulatif & Payback',
    subtitle: 'Arus kas tahunan, kurva kumulatif nominal, PV kumulatif & titik impas',
    category: 'charts',
    width: 1200,
    height: 680,
  },
  {
    id: 'revenue_opex_profit',
    title: 'Grafik Pendapatan, Biaya Ops & Laba',
    subtitle: 'Perbandingan kinerja operasional tahunan (Tahun 1–N)',
    category: 'charts',
    width: 1200,
    height: 680,
  },
  {
    id: 'tornado_sensitivity',
    title: 'Diagram Tornado Sensitivitas NPV',
    subtitle: 'Peringkat faktor penggerak paling sensitif terhadap perubahan asumsi',
    category: 'risk',
    width: 1200,
    height: 680,
  },
  {
    id: 'sensitivity_matrix',
    title: 'Peta Zona Kelayakan (Matriks 2D)',
    subtitle: 'Matriks kombinasi skenario 5×5 untuk memetakan batas aman NPV & IRR',
    category: 'risk',
    width: 1200,
    height: 700,
  },
  {
    id: 'scenario_comparison',
    title: 'Perbandingan 3 Skenario Bisnis',
    subtitle: 'Pesimis, Moderat & Optimis lengkap dengan grafik perbandingan NPV',
    category: 'risk',
    width: 1200,
    height: 680,
  },
  {
    id: 'financial_ratios',
    title: 'Grafik Tren Rasio Keuangan (%)',
    subtitle: 'Tren EBITDA Margin, Net Margin, BOPO, dan ROIC terhadap WACC',
    category: 'charts',
    width: 1200,
    height: 680,
  },
  {
    id: 'bep_analysis',
    title: 'Grafik Titik Impas (BEP) & Margin of Safety',
    subtitle: 'Pendapatan rencana vs BEP Kas (EBITDA=0) & BEP Akuntansi (EBIT=0)',
    category: 'charts',
    width: 1200,
    height: 680,
  },
  {
    id: 'driver_breakdown',
    title: 'Struktur Penggerak Utama (Donat)',
    subtitle: 'Proporsi sumber pendapatan, biaya operasional, atau alokasi investasi',
    category: 'charts',
    width: 1200,
    height: 660,
  },
];

export function buildVisualAssetCatalog(
  state: ProjectState,
): VisualAssetCatalogItem[] {
  const customItems: VisualAssetCatalogItem[] = (state.customCharts ?? []).map(
    (chart) => ({
      id: `custom:${chart.id}`,
      title: chart.title.trim() || 'Grafik Kustom',
      subtitle: `Grafik kustom (${chart.chartType.replace('_', ' ')}) · ${chart.seriesKeys.length} seri`,
      category: 'charts',
      width: 1200,
      height: 680,
    }),
  );
  return [...STATIC_VISUAL_CATALOG, ...customItems];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function wrapTextLines(
  text: string,
  maxCharsPerLine: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(truncateText(word, maxCharsPerLine));
        current = '';
      }
      if (lines.length >= maxLines) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current && lines.length === maxLines) {
    lines[maxLines - 1] = truncateText(
      `${lines[maxLines - 1]} ${current}`,
      maxCharsPerLine,
    );
  }

  return lines.slice(0, maxLines).map((l) => truncateText(l, maxCharsPerLine));
}

interface ThemePalette {
  canvasBg: string;
  cardBg: string;
  subCardBg: string;
  border: string;
  grid: string;
  zeroLine: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentBlue: string;
  accentGreen: string;
  accentAmber: string;
  accentPurple: string;
  accentRed: string;
  accentTeal: string;
}

function getThemePalette(isDark: boolean): ThemePalette {
  if (isDark) {
    return {
      canvasBg: '#0B0F17',
      cardBg: '#161B26',
      subCardBg: '#1E2534',
      border: '#2D3748',
      grid: '#283244',
      zeroLine: '#64748B',
      textPrimary: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      accentBlue: '#3B82F6',
      accentGreen: '#22C55E',
      accentAmber: '#F59E0B',
      accentPurple: '#A855F7',
      accentRed: '#F87171',
      accentTeal: '#2DD4BF',
    };
  }
  return {
    canvasBg: '#F4F6FA',
    cardBg: '#FFFFFF',
    subCardBg: '#F8FAFC',
    border: '#E2E8F0',
    grid: '#E2E8F0',
    zeroLine: '#94A3B8',
    textPrimary: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    accentBlue: '#007AFF',
    accentGreen: '#16A34A',
    accentAmber: '#D97706',
    accentPurple: '#7C3AED',
    accentRed: '#DC2626',
    accentTeal: '#0D9488',
  };
}

function niceStep(range: number, targetTicks: number): number {
  const safeRange = Math.max(1e-6, range);
  const rough = safeRange / Math.max(1, targetTicks - 1);
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow10;
  let niceFrac = 1;
  if (frac <= 1) niceFrac = 1;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 2.5) niceFrac = 2.5;
  else if (frac <= 5) niceFrac = 5;
  else niceFrac = 10;
  return niceFrac * pow10;
}

interface AxisScale {
  min: number;
  max: number;
  ticks: number[];
}

function computeNiceAxis(
  values: number[],
  includeZero = true,
  desiredTicks = 5,
): AxisScale {
  const finite = values.filter((v) => Number.isFinite(v));
  let rawMin = finite.length > 0 ? Math.min(...finite) : 0;
  let rawMax = finite.length > 0 ? Math.max(...finite) : 100;

  if (includeZero) {
    rawMin = Math.min(0, rawMin);
    rawMax = Math.max(0, rawMax);
  }

  if (Math.abs(rawMax - rawMin) < 1e-6) {
    if (rawMax === 0) {
      rawMax = 100;
    } else {
      rawMin = rawMin < 0 ? rawMin * 1.2 : 0;
      rawMax = rawMax > 0 ? rawMax * 1.2 : 0;
    }
  }

  const step = niceStep(rawMax - rawMin, desiredTicks);
  const min = Math.floor(rawMin / step) * step;
  const max = Math.ceil(rawMax / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  }
  return { min, max, ticks };
}

function wrapSvgShell(params: {
  width: number;
  height: number;
  theme: ThemePalette;
  transparentBg: boolean;
  defs?: string;
  body: string;
}): string {
  const { width, height, theme, transparentBg, defs = '', body } = params;
  const outerPad = 24;
  const cardW = width - outerPad * 2;
  const cardH = height - outerPad * 2;

  const bgRect = transparentBg
    ? ''
    : `<rect x="0" y="0" width="${width}" height="${height}" fill="${theme.canvasBg}" />`;

  const cardSurface = transparentBg
    ? `<rect x="${outerPad}" y="${outerPad}" width="${cardW}" height="${cardH}" rx="24" fill="${theme.cardBg}" fill-opacity="0.94" stroke="${theme.border}" stroke-width="1.5" />`
    : `<rect x="${outerPad}" y="${outerPad}" width="${cardW}" height="${cardH}" rx="24" fill="${theme.cardBg}" stroke="${theme.border}" stroke-width="1.25" />`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<defs>`,
    `<style>`,
    `  text { font-family: ${FONT_SANS}; }`,
    `  .title { font-family: ${FONT_DISPLAY}; font-weight: 800; }`,
    `  .kpi { font-family: ${FONT_DISPLAY}; font-weight: 800; font-variant-numeric: tabular-nums; }`,
    `  .mono { font-family: ${FONT_MONO}; font-variant-numeric: tabular-nums; }`,
    `  .num { font-variant-numeric: tabular-nums; }`,
    `</style>`,
    defs,
    `</defs>`,
    bgRect,
    cardSurface,
    body,
    `</svg>`,
  ].join('\n');
}

function renderCardHeader(params: {
  width: number;
  title: string;
  subtitle: string;
  projectName: string;
  showProjectHeader: boolean;
  badgeText?: string;
  badgeColor?: string;
  badgeTextColor?: string;
  theme: ThemePalette;
}): { svg: string; contentTop: number } {
  const {
    width,
    title,
    subtitle,
    projectName,
    showProjectHeader,
    badgeText,
    badgeColor,
    badgeTextColor,
    theme,
  } = params;

  const leftX = 56;
  const rightX = width - 56;
  const kicker = showProjectHeader
    ? `<text x="${leftX}" y="68" font-size="13" font-weight="600" fill="${theme.accentBlue}">${escapeXml(truncateText(projectName || 'Proyek Investasi', 72))}</text>`
    : '';
  const titleY = showProjectHeader ? 98 : 78;
  const subtitleY = showProjectHeader ? 122 : 102;
  const dividerY = showProjectHeader ? 142 : 122;

  let badgeSvg = '';
  if (badgeText) {
    const bw = Math.max(132, badgeText.length * 8.4 + 28);
    const bx = rightX - bw;
    const by = showProjectHeader ? 54 : 50;
    badgeSvg = [
      `<rect x="${bx}" y="${by}" width="${bw}" height="34" rx="10" fill="${badgeColor ?? theme.accentGreen}" fill-opacity="0.14" stroke="${badgeColor ?? theme.accentGreen}" stroke-opacity="0.35" stroke-width="1" />`,
      `<text x="${bx + bw / 2}" y="${by + 21.5}" text-anchor="middle" font-size="13" font-weight="700" fill="${badgeTextColor ?? badgeColor ?? theme.accentGreen}">${escapeXml(badgeText)}</text>`,
    ].join('\n');
  }

  const svg = [
    kicker,
    `<text x="${leftX}" y="${titleY}" class="title" font-size="25" fill="${theme.textPrimary}">${escapeXml(truncateText(title, 58))}</text>`,
    `<text x="${leftX}" y="${subtitleY}" font-size="14" fill="${theme.textMuted}">${escapeXml(truncateText(subtitle, 96))}</text>`,
    badgeSvg,
    `<line x1="${leftX}" y1="${dividerY}" x2="${rightX}" y2="${dividerY}" stroke="${theme.border}" stroke-width="1" />`,
  ].join('\n');

  return { svg, contentTop: dividerY + 22 };
}

function renderKpiScorecardSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 640;
  const theme = getThemePalette(options.isDark);
  const metrics = computeExecutiveMetrics(state, result);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const projectName =
    state.general.projectName.trim() || 'Studi Kelayakan Proyek';
  const horizonText = `Periode ${state.general.baseYear}–${state.general.baseYear + state.general.duration} (${state.general.duration} Tahun) · WACC ${formatPercent(state.general.discountRate, 1)} · Mata Uang ${options.currency}`;

  const verdictBgStart = result.overallFeasible ? '#0B7268' : '#BE123C';
  const verdictBgEnd = result.overallFeasible ? '#0284C7' : '#EA580C';
  const defs = [
    `<linearGradient id="heroGrad" x1="0" y1="0" x2="1" y2="1">`,
    `  <stop offset="0%" stop-color="${verdictBgStart}" />`,
    `  <stop offset="100%" stop-color="${verdictBgEnd}" />`,
    `</linearGradient>`,
    `<linearGradient id="kpiBlue" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0066FF"/><stop offset="100%" stop-color="#1D4ED8"/></linearGradient>`,
    `<linearGradient id="kpiPurple" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#9333EA"/><stop offset="100%" stop-color="#6D28D9"/></linearGradient>`,
    `<linearGradient id="kpiAmber" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EA580C"/><stop offset="100%" stop-color="#B45309"/></linearGradient>`,
    `<linearGradient id="kpiGreen" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#059669"/><stop offset="100%" stop-color="#047857"/></linearGradient>`,
  ].join('\n');

  const padX = 52;
  const innerW = width - padX * 2;
  const heroH = 148;
  const heroY = 48;

  const badgeText = `${result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK'} · ${metrics.feasibleCriteriaCount}/4 Kriteria`;
  const badgeW = Math.max(210, badgeText.length * 8.2 + 32);

  const heroSection = [
    `<rect x="${padX}" y="${heroY}" width="${innerW}" height="${heroH}" rx="20" fill="url(#heroGrad)" />`,
    `<circle cx="${padX + innerW - 32}" cy="${heroY + 26}" r="76" fill="#FFFFFF" fill-opacity="0.09" />`,
    `<circle cx="${padX + innerW - 140}" cy="${heroY + heroH + 10}" r="56" fill="#FFFFFF" fill-opacity="0.08" />`,
    `<text x="${padX + 28}" y="${heroY + 38}" font-size="13" font-weight="600" fill="#FFFFFF" fill-opacity="0.88">${escapeXml(horizonText)}</text>`,
    `<text x="${padX + 28}" y="${heroY + 78}" class="title" font-size="28" fill="#FFFFFF">${escapeXml(options.showProjectHeader ? truncateText(projectName, 44) : 'Ringkasan Kelayakan Investasi')}</text>`,
    `<text x="${padX + 28}" y="${heroY + 114}" font-size="14" fill="#FFFFFF" fill-opacity="0.92">${escapeXml(truncateText(result.conclusion, 98))}</text>`,
    `<rect x="${padX + innerW - badgeW - 24}" y="${heroY + 22}" width="${badgeW}" height="34" rx="10" fill="#FFFFFF" fill-opacity="0.22" />`,
    `<text x="${padX + innerW - badgeW / 2 - 24}" y="${heroY + 44}" text-anchor="middle" font-size="13" font-weight="800" fill="#FFFFFF">${escapeXml(badgeText)}</text>`,
  ].join('\n');

  const cardsY = heroY + heroH + 24;
  const gap = 18;
  const cardW = (innerW - gap * 3) / 4;
  const cardH = 238;

  const cards = [
    {
      label: 'Net Present Value',
      status: result.isNpvFeasible ? 'Layak' : 'Tidak',
      value: fmt(result.npv),
      sub: `PV Masuk ${fmt(result.pvOperatingInflow, true)}`,
      grad: 'url(#kpiBlue)',
    },
    {
      label: 'Internal Rate of Return',
      status: result.isIrrFeasible ? 'Layak' : 'Tidak',
      value: formatPercent(result.irr.value),
      sub:
        metrics.irrSpreadPct !== null
          ? `Spread ${metrics.irrSpreadPct >= 0 ? '+' : ''}${formatPercent(metrics.irrSpreadPct, 1)} vs WACC`
          : `Batas WACC ${formatPercent(state.general.discountRate, 1)}`,
      grad: 'url(#kpiPurple)',
    },
    {
      label: 'Payback Period',
      status: result.isPaybackFeasible ? 'Layak' : 'Belum',
      value: result.simplePayback.formatted,
      sub: `Diskonto: ${result.discountedPayback.formatted}`,
      grad: 'url(#kpiAmber)',
    },
    {
      label: 'Profitability Index',
      status: result.isPiFeasible ? 'Layak' : 'Tidak',
      value: formatIndex(result.pi),
      sub:
        result.pi !== null
          ? `${formatIndex(result.pi)} per 1 unit modal`
          : 'Ambang batas > 1,00x',
      grad: 'url(#kpiGreen)',
    },
  ];

  const kpiCardsSvg = cards
    .map((c, idx) => {
      const cx = padX + idx * (cardW + gap);
      const valFontSize = c.value.length > 15 ? 21 : c.value.length > 11 ? 24 : 28;
      return [
        `<rect x="${cx}" y="${cardsY}" width="${cardW}" height="${cardH}" rx="18" fill="${c.grad}" />`,
        `<circle cx="${cx + cardW - 22}" cy="${cardsY + 24}" r="42" fill="#FFFFFF" fill-opacity="0.11" />`,
        `<text x="${cx + 20}" y="${cardsY + 34}" font-size="13.5" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">${escapeXml(c.label)}</text>`,
        `<rect x="${cx + cardW - 74}" y="${cardsY + 17}" width="54" height="24" rx="7" fill="#FFFFFF" fill-opacity="0.22" />`,
        `<text x="${cx + cardW - 47}" y="${cardsY + 33}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#FFFFFF">${escapeXml(c.status)}</text>`,
        `<text x="${cx + 20}" y="${cardsY + 132}" class="kpi" font-size="${valFontSize}" fill="#FFFFFF">${escapeXml(truncateText(c.value, 22))}</text>`,
        `<line x1="${cx + 20}" y1="${cardsY + 176}" x2="${cx + cardW - 20}" y2="${cardsY + 176}" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="1" />`,
        `<text x="${cx + 20}" y="${cardsY + 204}" font-size="12.5" font-weight="500" fill="#FFFFFF" fill-opacity="0.9">${escapeXml(truncateText(c.sub, 30))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const footerY = cardsY + cardH + 22;
  const footerH = 112;
  const footerItems = [
    { label: 'Total Investasi Nominal', val: fmt(result.totalInvestmentNominal) },
    { label: `Total Pendapatan (${state.general.duration} Thn)`, val: fmt(result.totalRevenueNominal) },
    { label: `Total Biaya Ops (${state.general.duration} Thn)`, val: fmt(result.totalOpexNominal) },
    { label: 'Total Laba Bersih Kumulatif', val: fmt(result.totalNetProfitNominal) },
  ];
  const fColW = innerW / 4;
  const footerSvg = [
    `<rect x="${padX}" y="${footerY}" width="${innerW}" height="${footerH}" rx="16" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
    ...footerItems.map((item, idx) => {
      const fx = padX + idx * fColW + 20;
      const divider =
        idx > 0
          ? `<line x1="${padX + idx * fColW}" y1="${footerY + 20}" x2="${padX + idx * fColW}" y2="${footerY + footerH - 20}" stroke="${theme.border}" stroke-width="1" />`
          : '';
      const valColor =
        idx === 3
          ? result.totalNetProfitNominal >= 0
            ? theme.accentGreen
            : theme.accentRed
          : theme.textPrimary;
      const valFont = item.val.length > 16 ? 17 : 20;
      return [
        divider,
        `<text x="${fx}" y="${footerY + 40}" font-size="12.5" font-weight="600" fill="${theme.textMuted}">${escapeXml(item.label)}</text>`,
        `<text x="${fx}" y="${footerY + 76}" class="kpi" font-size="${valFont}" fill="${valColor}">${escapeXml(truncateText(item.val, 22))}</text>`,
      ].join('\n');
    }),
  ].join('\n');

  return {
    id: 'kpi_scorecard',
    title: 'Kartu KPI Eksekutif',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      defs,
      body: `${heroSection}\n${kpiCardsSvg}\n${footerSvg}`,
    }),
  };
}

function renderFinancialSummarySvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 640;
  const theme = getThemePalette(options.isDark);
  const metrics = computeExecutiveMetrics(state, result);
  const ratios = computeAnnualFinancialRatios(state, result);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Ringkasan Agregat & Rasio Keuangan Utama',
    subtitle: `Kumulatif ${state.general.duration} Tahun Operasi · Rata-rata Margin, Efisiensi Biaya & Imbal Hasil`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText: `NPV ${fmt(result.npv, true)}`,
    badgeColor: result.overallFeasible ? theme.accentGreen : theme.accentRed,
    theme,
  });

  const padX = 56;
  const innerW = width - padX * 2;
  const topY = header.contentTop;

  const aggregates = [
    {
      label: 'Total Investasi (CapEx + MK)',
      value: fmt(result.totalInvestmentNominal),
      accent: theme.accentAmber,
    },
    {
      label: 'Total Pendapatan',
      value: fmt(result.totalRevenueNominal),
      accent: theme.accentGreen,
    },
    {
      label: 'Total Biaya Operasional',
      value: fmt(result.totalOpexNominal),
      accent: theme.accentPurple,
    },
    {
      label: 'Laba Bersih Kumulatif',
      value: fmt(result.totalNetProfitNominal),
      accent:
        result.totalNetProfitNominal >= 0 ? theme.accentBlue : theme.accentRed,
    },
  ];

  const aggGap = 16;
  const aggW = (innerW - aggGap * 3) / 4;
  const aggH = 112;
  const aggSvg = aggregates
    .map((agg, idx) => {
      const x = padX + idx * (aggW + aggGap);
      const valFont = agg.value.length > 16 ? 18 : 21;
      return [
        `<rect x="${x}" y="${topY}" width="${aggW}" height="${aggH}" rx="16" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
        `<text x="${x + 18}" y="${topY + 34}" font-size="12.5" font-weight="600" fill="${theme.textMuted}">${escapeXml(agg.label)}</text>`,
        `<text x="${x + 18}" y="${topY + 74}" class="kpi" font-size="${valFont}" fill="${agg.accent}">${escapeXml(truncateText(agg.value, 22))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const ratioGridY = topY + aggH + 22;
  const ratioCards = [
    {
      title: 'Margin EBITDA Rata-rata',
      value: formatPercent(metrics.avgEbitdaMarginPct, 1),
      sub: `EBIT Margin: ${ratios.summary.avgEbitMarginPct !== null ? formatPercent(ratios.summary.avgEbitMarginPct, 1) : '—'}`,
      pctBar: Math.min(100, Math.max(0, metrics.avgEbitdaMarginPct)),
      color: theme.accentGreen,
    },
    {
      title: 'Margin Laba Bersih',
      value: formatPercent(metrics.avgNetMarginPct, 1),
      sub: 'Laba bersih dibagi pendapatan',
      pctBar: Math.min(100, Math.max(0, metrics.avgNetMarginPct)),
      color: theme.accentBlue,
    },
    {
      title: 'Rasio Biaya (BOPO)',
      value: formatPercent(metrics.operatingRatioPct, 1),
      sub: 'OpEx / Pendapatan (lebih rendah lebih baik)',
      pctBar: Math.min(100, Math.max(0, metrics.operatingRatioPct)),
      color: theme.accentAmber,
    },
    {
      title: 'ROI Kumulatif',
      value: formatPercent(metrics.roiPct, 1),
      sub: `Laba bersih atas modal ${fmt(result.totalInvestmentNominal, true)}`,
      pctBar: null,
      color: metrics.roiPct >= 0 ? theme.accentTeal : theme.accentRed,
    },
    {
      title: 'Rata-rata ROIC',
      value:
        ratios.summary.avgRoicPct !== null
          ? formatPercent(ratios.summary.avgRoicPct, 1)
          : '—',
      sub: `ROA: ${ratios.summary.avgRoaPct !== null ? formatPercent(ratios.summary.avgRoaPct, 1) : '—'} · WACC ${formatPercent(state.general.discountRate, 1)}`,
      pctBar: null,
      color: theme.accentPurple,
    },
    {
      title: 'CAGR Pendapatan & Produktif',
      value:
        metrics.revenueCagrPct !== null
          ? `${metrics.revenueCagrPct >= 0 ? '+' : ''}${formatPercent(metrics.revenueCagrPct, 1)}`
          : '—',
      sub:
        metrics.remainingProductiveYears !== null
          ? `Masa produktif pasca impas: ${metrics.remainingProductiveYears.toFixed(1).replace('.', ',')} Thn`
          : 'Masa produktif pasca balik modal: —',
      pctBar: null,
      color: theme.textPrimary,
    },
  ];

  const colGap = 16;
  const rowGap = 16;
  const rW = (innerW - colGap * 2) / 3;
  const rH = 148;

  const ratioSvg = ratioCards
    .map((card, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const rx = padX + col * (rW + colGap);
      const ry = ratioGridY + row * (rH + rowGap);
      const barSvg =
        card.pctBar !== null
          ? [
              `<rect x="${rx + 20}" y="${ry + 98}" width="${rW - 40}" height="7" rx="3.5" fill="${theme.grid}" />`,
              `<rect x="${rx + 20}" y="${ry + 98}" width="${Math.max(4, ((rW - 40) * card.pctBar) / 100)}" height="7" rx="3.5" fill="${card.color}" />`,
            ].join('\n')
          : '';
      return [
        `<rect x="${rx}" y="${ry}" width="${rW}" height="${rH}" rx="16" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
        `<text x="${rx + 20}" y="${ry + 32}" font-size="13" font-weight="600" fill="${theme.textMuted}">${escapeXml(card.title)}</text>`,
        `<text x="${rx + 20}" y="${ry + 78}" class="kpi" font-size="28" fill="${card.color}">${escapeXml(card.value)}</text>`,
        barSvg,
        `<text x="${rx + 20}" y="${ry + 128}" font-size="12" fill="${theme.textMuted}">${escapeXml(truncateText(card.sub, 44))}</text>`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'financial_summary',
    title: 'Ringkasan Agregat & Rasio Utama',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${aggSvg}\n${ratioSvg}`,
    }),
  };
}

function renderCashFlowCurveSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Kurva Pemulihan Modal & Arus Kas Kumulatif',
    subtitle: `Tahun 0–${state.general.duration} · Titik Impas Sederhana: ${result.simplePayback.formatted} · Diskonto: ${result.discountedPayback.formatted}`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText: `NPV ${fmt(result.npv, true)}`,
    badgeColor: result.isNpvFeasible ? theme.accentGreen : theme.accentRed,
    theme,
  });

  const rows = result.cashFlows;
  const allVals: number[] = [];
  for (const r of rows) {
    allVals.push(r.netCashFlow, r.cumulativeCashFlow, r.cumulativePv);
  }
  const axis = computeNiceAxis(allVals, true, 6);

  const plotL = 134;
  const plotR = width - 64;
  const plotT = header.contentTop + 34;
  const plotB = height - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;
  const zeroY = yOf(0);

  const count = Math.max(1, rows.length);
  const slotW = plotW / count;
  const barW = Math.min(36, Math.max(12, slotW * 0.42));
  const xOf = (idx: number) => plotL + slotW * (idx + 0.5);

  const legendItems = [
    { label: 'Arus Kas Bersih (Tahunan)', color: theme.accentBlue, type: 'bar' },
    { label: 'Arus Kas Kumulatif', color: theme.accentGreen, type: 'line' },
    { label: 'PV Kumulatif (NPV Berjalan)', color: theme.accentPurple, type: 'dash' },
  ];
  const legendSvg = legendItems
    .map((item, idx) => {
      const lx = 56 + idx * 240;
      const ly = header.contentTop + 10;
      const mark =
        item.type === 'bar'
          ? `<rect x="${lx}" y="${ly - 10}" width="14" height="12" rx="3" fill="${item.color}" fill-opacity="0.78" />`
          : item.type === 'line'
            ? `<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${item.color}" stroke-width="3" stroke-linecap="round" />`
            : `<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${item.color}" stroke-width="2.5" stroke-dasharray="4 3" />`;
      return `${mark}<text x="${lx + 24}" y="${ly}" font-size="13" font-weight="600" fill="${theme.textSecondary}">${escapeXml(item.label)}</text>`;
    })
    .join('\n');

  const gridSvg = axis.ticks
    .map((tick) => {
      const ty = yOf(tick);
      const isZero = Math.abs(tick) < 1e-6;
      return [
        `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${isZero ? theme.zeroLine : theme.grid}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? '5 4' : '3 3'}" />`,
        `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const barsSvg = rows
    .map((r, idx) => {
      const cx = xOf(idx);
      const valY = yOf(r.netCashFlow);
      const top = Math.min(valY, zeroY);
      const h = Math.max(2, Math.abs(valY - zeroY));
      const xLabel = `Thn ${r.yearIndex}`;
      return [
        `<rect x="${cx - barW / 2}" y="${top}" width="${barW}" height="${h}" rx="4" fill="${theme.accentBlue}" fill-opacity="0.75" />`,
        `<text x="${cx}" y="${plotB + 22}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">${escapeXml(xLabel)}</text>`,
        `<text x="${cx}" y="${plotB + 39}" text-anchor="middle" class="num" font-size="11" fill="${theme.textMuted}">${r.calendarYear}</text>`,
      ].join('\n');
    })
    .join('\n');

  const cumPts = rows.map((r, idx) => `${xOf(idx)},${yOf(r.cumulativeCashFlow)}`);
  const pvPts = rows.map((r, idx) => `${xOf(idx)},${yOf(r.cumulativePv)}`);

  const areaPath =
    rows.length > 0
      ? `M ${xOf(0)},${zeroY} L ${cumPts.join(' L ')} L ${xOf(rows.length - 1)},${zeroY} Z`
      : '';
  const cumLinePath = rows.length > 0 ? `M ${cumPts.join(' L ')}` : '';
  const pvLinePath = rows.length > 0 ? `M ${pvPts.join(' L ')}` : '';

  const dotsSvg = rows
    .map((r, idx) => {
      const cx = xOf(idx);
      return [
        `<circle cx="${cx}" cy="${yOf(r.cumulativeCashFlow)}" r="4.5" fill="${theme.accentGreen}" stroke="${theme.cardBg}" stroke-width="1.5" />`,
        `<circle cx="${cx}" cy="${yOf(r.cumulativePv)}" r="4" fill="${theme.accentPurple}" stroke="${theme.cardBg}" stroke-width="1.5" />`,
      ].join('\n');
    })
    .join('\n');

  let paybackMarker = '';
  if (result.simplePayback.achieved && result.simplePayback.totalYears !== null) {
    const exactIdx = Math.min(rows.length - 1, Math.max(0, result.simplePayback.totalYears));
    const px = plotL + slotW * (exactIdx + 0.5);
    const labelStr = `Impas: ${result.simplePayback.formatted}`;
    const pillW = Math.max(140, labelStr.length * 7.2 + 20);
    const pillX = Math.min(plotR - pillW - 4, Math.max(plotL + 4, px - pillW / 2));
    paybackMarker = [
      `<line x1="${px}" y1="${plotT}" x2="${px}" y2="${plotB}" stroke="${theme.accentGreen}" stroke-width="1.8" stroke-dasharray="4 3" />`,
      `<rect x="${pillX}" y="${plotT + 6}" width="${pillW}" height="26" rx="8" fill="${theme.accentGreen}" />`,
      `<text x="${pillX + pillW / 2}" y="${plotT + 23}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#FFFFFF">${escapeXml(labelStr)}</text>`,
    ].join('\n');
  }

  const defs = [
    `<linearGradient id="cfAreaGrad" x1="0" y1="0" x2="0" y2="1">`,
    `  <stop offset="0%" stop-color="${theme.accentGreen}" stop-opacity="0.28" />`,
    `  <stop offset="100%" stop-color="${theme.accentGreen}" stop-opacity="0.02" />`,
    `</linearGradient>`,
  ].join('\n');

  const body = [
    header.svg,
    legendSvg,
    gridSvg,
    barsSvg,
    areaPath ? `<path d="${areaPath}" fill="url(#cfAreaGrad)" />` : '',
    cumLinePath
      ? `<path d="${cumLinePath}" fill="none" stroke="${theme.accentGreen}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`
      : '',
    pvLinePath
      ? `<path d="${pvLinePath}" fill="none" stroke="${theme.accentPurple}" stroke-width="2.5" stroke-dasharray="6 4" stroke-linecap="round" />`
      : '',
    dotsSvg,
    paybackMarker,
  ].join('\n');

  return {
    id: 'cashflow_curve',
    title: 'Kurva Pemulihan Modal & Arus Kas',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      defs,
      body,
    }),
  };
}

function renderRevenueOpexProfitSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Pendapatan vs Biaya Operasional & Laba Bersih',
    subtitle: `Tahun 1–${state.general.duration} · Total Pendapatan ${fmt(result.totalRevenueNominal, true)} · Laba Bersih ${fmt(result.totalNetProfitNominal, true)}`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText: `Laba ${fmt(result.totalNetProfitNominal, true)}`,
    badgeColor:
      result.totalNetProfitNominal >= 0 ? theme.accentBlue : theme.accentRed,
    theme,
  });

  const rows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);
  const vals: number[] = [];
  for (const r of rows) {
    vals.push(r.totalRevenue, r.totalOpex, r.netIncome);
  }
  const axis = computeNiceAxis(vals, true, 6);

  const plotL = 134;
  const plotR = width - 64;
  const plotT = header.contentTop + 34;
  const plotB = height - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;
  const zeroY = yOf(0);

  const legendItems = [
    { label: 'Pendapatan', color: theme.accentGreen },
    { label: 'Biaya Operasional', color: theme.accentAmber },
    { label: 'Laba Bersih', color: theme.accentBlue },
  ];
  const legendSvg = legendItems
    .map((item, idx) => {
      const lx = 56 + idx * 195;
      const ly = header.contentTop + 10;
      return `<rect x="${lx}" y="${ly - 10}" width="14" height="12" rx="3" fill="${item.color}" /><text x="${lx + 22}" y="${ly}" font-size="13" font-weight="600" fill="${theme.textSecondary}">${escapeXml(item.label)}</text>`;
    })
    .join('\n');

  const gridSvg = axis.ticks
    .map((tick) => {
      const ty = yOf(tick);
      const isZero = Math.abs(tick) < 1e-6;
      return [
        `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${isZero ? theme.zeroLine : theme.grid}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? '5 4' : '3 3'}" />`,
        `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const count = Math.max(1, rows.length);
  const slotW = plotW / count;
  const groupW = Math.min(72, slotW * 0.72);
  const subBarW = Math.max(6, (groupW - 8) / 3);

  const barsSvg = rows
    .map((r, idx) => {
      const centerX = plotL + slotW * (idx + 0.5);
      const startX = centerX - groupW / 2;
      const series = [
        { val: r.totalRevenue, color: theme.accentGreen },
        { val: r.totalOpex, color: theme.accentAmber },
        { val: r.netIncome, color: theme.accentBlue },
      ];
      const rects = series
        .map((s, sIdx) => {
          const bx = startX + sIdx * (subBarW + 4);
          const vy = yOf(s.val);
          const top = Math.min(vy, zeroY);
          const h = Math.max(2, Math.abs(vy - zeroY));
          return `<rect x="${bx}" y="${top}" width="${subBarW}" height="${h}" rx="4" fill="${s.color}" />`;
        })
        .join('\n');

      return [
        rects,
        `<text x="${centerX}" y="${plotB + 22}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">Thn ${r.yearIndex}</text>`,
        `<text x="${centerX}" y="${plotB + 39}" text-anchor="middle" class="num" font-size="11" fill="${theme.textMuted}">${r.calendarYear}</text>`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'revenue_opex_profit',
    title: 'Pendapatan vs Biaya Ops & Laba Bersih',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${legendSvg}\n${gridSvg}\n${barsSvg}`,
    }),
  };
}

function renderTornadoSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const deltaPct = options.tornadoDeltaPct ?? 20;
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const drivers = computeTornadoAnalysis(state, deltaPct, result).slice(0, 8);
  const header = renderCardHeader({
    width,
    title: `Diagram Tornado Sensitivitas NPV (±${deltaPct}%)`,
    subtitle: `Peringkat faktor yang paling memengaruhi NPV Dasar (${fmt(result.npv)})`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText: `NPV Basis ${fmt(result.npv, true)}`,
    badgeColor: theme.accentAmber,
    theme,
  });

  if (drivers.length === 0) {
    const emptyBody = [
      header.svg,
      `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="16" fill="${theme.textMuted}">Belum ada komponen aktif untuk menampilkan Diagram Tornado.</text>`,
    ].join('\n');
    return {
      id: 'tornado_sensitivity',
      title: 'Diagram Tornado Sensitivitas',
      width,
      height,
      svg: wrapSvgShell({
        width,
        height,
        theme,
        transparentBg: options.transparentBg,
        body: emptyBody,
      }),
    };
  }

  let maxAbsDelta = 1;
  for (const d of drivers) {
    maxAbsDelta = Math.max(maxAbsDelta, Math.abs(d.lowDelta), Math.abs(d.highDelta));
  }

  const legendY = header.contentTop + 10;
  const legendSvg = [
    `<rect x="56" y="${legendY - 10}" width="14" height="12" rx="3" fill="${theme.accentRed}" />`,
    `<text x="78" y="${legendY}" font-size="13" font-weight="600" fill="${theme.textSecondary}">Dampak Negatif (NPV Turun)</text>`,
    `<rect x="296" y="${legendY - 10}" width="14" height="12" rx="3" fill="${theme.accentGreen}" />`,
    `<text x="318" y="${legendY}" font-size="13" font-weight="600" fill="${theme.textSecondary}">Dampak Positif (NPV Naik)</text>`,
    `<text x="${width - 56}" y="${legendY}" text-anchor="end" class="num" font-size="12.5" fill="${theme.textMuted}">Garis Tengah = NPV Basis (${escapeXml(fmt(result.npv, true))})</text>`,
  ].join('\n');

  const labelLeft = 56;
  const lowValRight = 492;
  const barTrackLeft = 508;
  const barTrackRight = width - 178;
  const barTrackW = barTrackRight - barTrackLeft;
  const centerX = barTrackLeft + barTrackW / 2;
  const halfTrackW = barTrackW / 2 - 6;

  const startY = header.contentTop + 42;
  const rowH = Math.min(56, (height - 52 - startY) / drivers.length);

  const centerLine = `<line x1="${centerX}" y1="${startY - 6}" x2="${centerX}" y2="${startY + rowH * drivers.length - 8}" stroke="${theme.zeroLine}" stroke-width="1.5" />`;

  const rowsSvg = drivers
    .map((d, idx) => {
      const ry = startY + idx * rowH;
      const barY = ry + (rowH - 26) / 2;
      const leftW = Math.min(halfTrackW, (Math.abs(d.lowDelta) / maxAbsDelta) * halfTrackW);
      const rightW = Math.min(halfTrackW, (Math.abs(d.highDelta) / maxAbsDelta) * halfTrackW);
      const rowBg = `<rect x="${barTrackLeft}" y="${barY - 2}" width="${barTrackW}" height="30" rx="8" fill="${theme.subCardBg}" />`;

      return [
        idx > 0
          ? `<line x1="${labelLeft}" y1="${ry - 2}" x2="${width - 56}" y2="${ry - 2}" stroke="${theme.grid}" stroke-width="1" />`
          : '',
        rowBg,
        `<text x="${labelLeft}" y="${ry + rowH / 2 - 2}" font-size="13.5" font-weight="600" fill="${theme.textPrimary}">${idx + 1}. ${escapeXml(truncateText(d.label, 34))}</text>`,
        `<text x="${labelLeft + 18}" y="${ry + rowH / 2 + 15}" class="num" font-size="11.5" fill="${theme.textMuted}">Rentang ${escapeXml(fmt(d.spread, true))}</text>`,
        `<text x="${lowValRight}" y="${ry + rowH / 2 + 4}" text-anchor="end" class="num" font-size="12.5" font-weight="700" fill="${theme.accentRed}">${escapeXml(fmt(d.lowNpv, true))}</text>`,
        `<rect x="${centerX - leftW}" y="${barY + 2}" width="${Math.max(2, leftW)}" height="22" rx="4" fill="${theme.accentRed}" fill-opacity="0.88" />`,
        `<rect x="${centerX}" y="${barY + 2}" width="${Math.max(2, rightW)}" height="22" rx="4" fill="${theme.accentGreen}" fill-opacity="0.88" />`,
        `<text x="${barTrackRight + 14}" y="${ry + rowH / 2 + 4}" class="num" font-size="12.5" font-weight="700" fill="${theme.accentGreen}">${escapeXml(fmt(d.highNpv, true))}</text>`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'tornado_sensitivity',
    title: 'Diagram Tornado Sensitivitas',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${legendSvg}\n${rowsSvg}\n${centerLine}`,
    }),
  };
}

function renderSensitivityMatrixSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 700;
  const theme = getThemePalette(options.isDark);
  const mode: MatrixMode = options.matrixMode ?? 'revenue_vs_opex';
  const matrix = computeSensitivityMatrix2D(state, mode);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Matriks Sensitivitas 2D (Peta Zona Kelayakan)',
    subtitle: `${matrix.rowLabel} vs ${matrix.colLabel} · Sel berbingkai biru adalah asumsi dasar proyek`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText:
      mode === 'revenue_vs_opex' ? 'Pendapatan × Biaya Ops' : 'Pendapatan × WACC',
    badgeColor: theme.accentBlue,
    theme,
  });

  const padX = 56;
  const tableW = width - padX * 2;
  const topY = header.contentTop + 4;
  const firstColW = 190;
  const colW = (tableW - firstColW) / 5;
  const headerH = 54;
  const rowH = 74;

  const colHeadersSvg = matrix.colValues
    .map((val, cIdx) => {
      const x = padX + firstColW + cIdx * colW;
      const text =
        mode === 'revenue_vs_opex'
          ? `OpEx ${val > 0 ? `+${val}%` : `${val}%`}`
          : `WACC ${val.toFixed(1)}%`;
      return [
        `<rect x="${x}" y="${topY}" width="${colW}" height="${headerH}" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
        `<text x="${x + colW / 2}" y="${topY + 32}" text-anchor="middle" class="num" font-size="13.5" font-weight="700" fill="${theme.textPrimary}">${escapeXml(text)}</text>`,
      ].join('\n');
    })
    .join('\n');

  const cornerHeader = [
    `<rect x="${padX}" y="${topY}" width="${firstColW}" height="${headerH}" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
    `<text x="${padX + 16}" y="${topY + 24}" font-size="12" font-weight="700" fill="${theme.textSecondary}">${escapeXml(matrix.rowLabel)} ↓</text>`,
    `<text x="${padX + 16}" y="${topY + 42}" font-size="12" font-weight="600" fill="${theme.textMuted}">${escapeXml(matrix.colLabel)} →</text>`,
  ].join('\n');

  const cellsSvg = matrix.cells
    .map((rowCells, rIdx) => {
      const ry = topY + headerH + rIdx * rowH;
      const revDelta = matrix.rowValues[rIdx];
      const rowLabel = `Rev ${revDelta > 0 ? `+${revDelta}%` : `${revDelta}%`}`;
      const rowHeader = [
        `<rect x="${padX}" y="${ry}" width="${firstColW}" height="${rowH}" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
        `<text x="${padX + 18}" y="${ry + rowH / 2 + 5}" class="num" font-size="14" font-weight="700" fill="${theme.textPrimary}">${escapeXml(rowLabel)}</text>`,
      ].join('\n');

      const cellsRow = rowCells
        .map((cell, cIdx) => {
          const cx = padX + firstColW + cIdx * colW;
          const fillHex = cell.isBaseCase
            ? theme.accentBlue
            : cell.overallFeasible
              ? theme.accentGreen
              : cell.npv > 0
                ? theme.accentAmber
                : theme.accentRed;
          const fillOpacity = cell.isBaseCase ? 0.16 : options.isDark ? 0.18 : 0.12;
          const textColor = cell.overallFeasible
            ? theme.accentGreen
            : cell.npv > 0
              ? theme.accentAmber
              : theme.accentRed;
          const statusPrefix = cell.overallFeasible ? '✓ ' : '× ';
          const subText = cell.isBaseCase
            ? 'Asumsi Dasar'
            : cell.irr !== null
              ? `IRR ${formatPercent(cell.irr, 1)}`
              : 'IRR —';

          const strokeColor = cell.isBaseCase ? theme.accentBlue : theme.border;
          const strokeW = cell.isBaseCase ? 2.5 : 1;

          return [
            `<rect x="${cx}" y="${ry}" width="${colW}" height="${rowH}" fill="${fillHex}" fill-opacity="${fillOpacity}" stroke="${strokeColor}" stroke-width="${strokeW}" />`,
            `<text x="${cx + colW / 2}" y="${ry + 33}" text-anchor="middle" class="kpi" font-size="15.5" fill="${textColor}">${escapeXml(statusPrefix + fmt(cell.npv, true))}</text>`,
            `<text x="${cx + colW / 2}" y="${ry + 55}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">${escapeXml(subText)}</text>`,
          ].join('\n');
        })
        .join('\n');

      return `${rowHeader}\n${cellsRow}`;
    })
    .join('\n');

  const legendY = topY + headerH + 5 * rowH + 30;
  const legendSvg = [
    `<rect x="${padX}" y="${legendY - 12}" width="14" height="14" rx="4" fill="${theme.accentGreen}" fill-opacity="0.25" stroke="${theme.accentGreen}" />`,
    `<text x="${padX + 22}" y="${legendY}" font-size="12.5" font-weight="600" fill="${theme.textSecondary}">Zona Layak (Semua Kriteria)</text>`,
    `<rect x="${padX + 240}" y="${legendY - 12}" width="14" height="14" rx="4" fill="${theme.accentAmber}" fill-opacity="0.25" stroke="${theme.accentAmber}" />`,
    `<text x="${padX + 262}" y="${legendY}" font-size="12.5" font-weight="600" fill="${theme.textSecondary}">NPV &gt; 0 (Sebagian Terpenuhi)</text>`,
    `<rect x="${padX + 490}" y="${legendY - 12}" width="14" height="14" rx="4" fill="${theme.accentRed}" fill-opacity="0.25" stroke="${theme.accentRed}" />`,
    `<text x="${padX + 512}" y="${legendY}" font-size="12.5" font-weight="600" fill="${theme.textSecondary}">Zona Tidak Layak (NPV &lt; 0)</text>`,
    `<rect x="${padX + 740}" y="${legendY - 12}" width="14" height="14" rx="4" fill="${theme.accentBlue}" fill-opacity="0.18" stroke="${theme.accentBlue}" stroke-width="2" />`,
    `<text x="${padX + 762}" y="${legendY}" font-size="12.5" font-weight="600" fill="${theme.textSecondary}">Asumsi Dasar (${escapeXml(fmt(result.npv, true))})</text>`,
  ].join('\n');

  return {
    id: 'sensitivity_matrix',
    title: 'Peta Zona Kelayakan 2D',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${cornerHeader}\n${colHeadersSvg}\n${cellsSvg}\n${legendSvg}`,
    }),
  };
}

function renderScenarioComparisonSvg(
  state: ProjectState,
  _result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const comparisons = calculateScenarioComparison(state, DEFAULT_SCENARIOS);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Perbandingan Tiga Skenario (Pesimis · Moderat · Optimis)',
    subtitle: 'Simulasi ketahanan NPV, IRR, Profitability Index, dan Payback Period di 3 kondisi pasar',
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    theme,
  });

  const padX = 56;
  const innerW = width - padX * 2;
  const cardGap = 18;
  const cardW = (innerW - cardGap * 2) / 3;
  const cardsY = header.contentTop;
  const cardH = 216;

  const colors = [theme.accentRed, theme.accentBlue, theme.accentGreen];

  const cardsSvg = comparisons
    .map((item, idx) => {
      const cx = padX + idx * (cardW + cardGap);
      const c = colors[idx] ?? theme.accentBlue;
      const res = item.result;
      const statusColor = res.overallFeasible ? theme.accentGreen : theme.accentRed;
      const paybackStr = res.simplePayback.achieved
        ? `${res.simplePayback.years}t ${res.simplePayback.months}b`
        : 'Tidak';
      const deltaSub =
        item.config.revenueDeltaPct === 0 && item.config.opexDeltaPct === 0
          ? 'Basis Asumsi Proyek'
          : `Rev ${item.config.revenueDeltaPct >= 0 ? '+' : ''}${item.config.revenueDeltaPct}% · OpEx ${item.config.opexDeltaPct >= 0 ? '+' : ''}${item.config.opexDeltaPct}%`;

      return [
        `<rect x="${cx}" y="${cardsY}" width="${cardW}" height="${cardH}" rx="18" fill="${c}" fill-opacity="${options.isDark ? 0.14 : 0.08}" stroke="${c}" stroke-opacity="0.35" stroke-width="1.5" />`,
        `<text x="${cx + 22}" y="${cardsY + 34}" class="title" font-size="18" fill="${c}">${escapeXml(item.config.label)}</text>`,
        `<text x="${cx + 22}" y="${cardsY + 54}" font-size="12" font-weight="600" fill="${theme.textMuted}">${escapeXml(deltaSub)}</text>`,
        `<rect x="${cx + cardW - 108}" y="${cardsY + 20}" width="86" height="26" rx="8" fill="${statusColor}" fill-opacity="0.16" />`,
        `<text x="${cx + cardW - 65}" y="${cardsY + 37}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${statusColor}">${res.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</text>`,
        `<text x="${cx + 22}" y="${cardsY + 90}" font-size="12" font-weight="600" fill="${theme.textMuted}">Net Present Value (NPV)</text>`,
        `<text x="${cx + 22}" y="${cardsY + 124}" class="kpi" font-size="23" fill="${theme.textPrimary}">${escapeXml(truncateText(fmt(res.npv), 22))}</text>`,
        `<line x1="${cx + 22}" y1="${cardsY + 148}" x2="${cx + cardW - 22}" y2="${cardsY + 148}" stroke="${theme.border}" stroke-width="1" />`,
        `<text x="${cx + 22}" y="${cardsY + 172}" font-size="11.5" fill="${theme.textMuted}">IRR</text>`,
        `<text x="${cx + 22}" y="${cardsY + 194}" class="kpi" font-size="15" fill="${theme.textPrimary}">${escapeXml(formatPercent(res.irr.value, 1))}</text>`,
        `<text x="${cx + 135}" y="${cardsY + 172}" font-size="11.5" fill="${theme.textMuted}">PI</text>`,
        `<text x="${cx + 135}" y="${cardsY + 194}" class="kpi" font-size="15" fill="${theme.textPrimary}">${escapeXml(formatIndex(res.pi))}</text>`,
        `<text x="${cx + 235}" y="${cardsY + 172}" font-size="11.5" fill="${theme.textMuted}">Payback</text>`,
        `<text x="${cx + 235}" y="${cardsY + 194}" class="kpi" font-size="15" fill="${theme.textPrimary}">${escapeXml(paybackStr)}</text>`,
      ].join('\n');
    })
    .join('\n');

  // Bottom bar chart comparing NPV across scenarios
  const axis = computeNiceAxis(
    comparisons.map((c) => c.result.npv),
    true,
    5,
  );
  const plotL = 136;
  const plotR = width - 64;
  const plotT = cardsY + cardH + 38;
  const plotB = height - 66;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;
  const zeroY = yOf(0);

  const gridSvg = axis.ticks
    .map((tick) => {
      const ty = yOf(tick);
      const isZero = Math.abs(tick) < 1e-6;
      return [
        `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${isZero ? theme.zeroLine : theme.grid}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? '5 4' : '3 3'}" />`,
        `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const slotW = plotW / 3;
  const barW = 108;
  const barsSvg = comparisons
    .map((item, idx) => {
      const cx = plotL + slotW * (idx + 0.5);
      const val = item.result.npv;
      const vy = yOf(val);
      const top = Math.min(vy, zeroY);
      const h = Math.max(4, Math.abs(vy - zeroY));
      const c = colors[idx] ?? theme.accentBlue;
      const valLabelY = val >= 0 ? top - 8 : top + h + 16;
      return [
        `<rect x="${cx - barW / 2}" y="${top}" width="${barW}" height="${h}" rx="8" fill="${c}" />`,
        `<text x="${cx}" y="${valLabelY}" text-anchor="middle" class="kpi" font-size="13" fill="${theme.textPrimary}">${escapeXml(fmt(val, true))}</text>`,
        `<text x="${cx}" y="${plotB + 22}" text-anchor="middle" font-size="13.5" font-weight="700" fill="${theme.textSecondary}">${escapeXml(item.config.label)}</text>`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'scenario_comparison',
    title: 'Perbandingan 3 Skenario Bisnis',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${cardsSvg}\n${gridSvg}\n${barsSvg}`,
    }),
  };
}

function renderFinancialRatiosSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const report = computeAnnualFinancialRatios(state, result);

  const header = renderCardHeader({
    width,
    title: `Tren Rasio Keuangan Tahunan (Tahun 1–${state.general.duration})`,
    subtitle: 'Perkembangan EBITDA Margin, Net Profit Margin, BOPO, dan ROIC terhadap WACC proyek',
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText:
      report.summary.avgNetMarginPct !== null
        ? `Avg Net Margin ${formatPercent(report.summary.avgNetMarginPct, 1)}`
        : undefined,
    badgeColor: theme.accentBlue,
    theme,
  });

  const rows = report.yearlyRatios;
  const allVals: number[] = [state.general.discountRate];
  for (const r of rows) {
    if (r.ebitdaMarginPct !== null) allVals.push(r.ebitdaMarginPct);
    if (r.netMarginPct !== null) allVals.push(r.netMarginPct);
    if (r.operatingRatioPct !== null) allVals.push(r.operatingRatioPct);
    if (r.roicPct !== null) allVals.push(r.roicPct);
  }
  const axis = computeNiceAxis(allVals, true, 6);

  const plotL = 96;
  const plotR = width - 64;
  const plotT = header.contentTop + 36;
  const plotB = height - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;

  const seriesMeta = [
    {
      label: 'EBITDA Margin (%)',
      color: theme.accentGreen,
      dash: '',
      get: (r: (typeof rows)[number]) => r.ebitdaMarginPct,
    },
    {
      label: 'Net Margin (%)',
      color: theme.accentBlue,
      dash: '',
      get: (r: (typeof rows)[number]) => r.netMarginPct,
    },
    {
      label: 'BOPO / Rasio Biaya (%)',
      color: theme.accentAmber,
      dash: '6 4',
      get: (r: (typeof rows)[number]) => r.operatingRatioPct,
    },
    {
      label: 'ROIC (%)',
      color: theme.accentPurple,
      dash: '',
      get: (r: (typeof rows)[number]) => r.roicPct,
    },
  ];

  const legendSvg = seriesMeta
    .map((s, idx) => {
      const lx = 56 + idx * 215;
      const ly = header.contentTop + 10;
      return `<line x1="${lx}" y1="${ly - 4}" x2="${lx + 20}" y2="${ly - 4}" stroke="${s.color}" stroke-width="3" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linecap="round" /><text x="${lx + 28}" y="${ly}" font-size="13" font-weight="600" fill="${theme.textSecondary}">${escapeXml(s.label)}</text>`;
    })
    .join('\n');

  const gridSvg = axis.ticks
    .map((tick) => {
      const ty = yOf(tick);
      const isZero = Math.abs(tick) < 1e-6;
      return [
        `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${isZero ? theme.zeroLine : theme.grid}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? '5 4' : '3 3'}" />`,
        `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${tick.toFixed(0)}%</text>`,
      ].join('\n');
    })
    .join('\n');

  const count = Math.max(1, rows.length);
  const slotW = plotW / count;
  const xOf = (idx: number) => plotL + slotW * (idx + 0.5);

  const xLabelsSvg = rows
    .map((r, idx) => {
      const cx = xOf(idx);
      return [
        `<text x="${cx}" y="${plotB + 22}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">Thn ${r.yearIndex}</text>`,
        `<text x="${cx}" y="${plotB + 39}" text-anchor="middle" class="num" font-size="11" fill="${theme.textMuted}">${r.calendarYear}</text>`,
      ].join('\n');
    })
    .join('\n');

  const waccY = yOf(state.general.discountRate);
  const waccLine = `<line x1="${plotL}" y1="${waccY}" x2="${plotR}" y2="${waccY}" stroke="${theme.accentPurple}" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="4 4" /><text x="${plotR - 6}" y="${waccY - 6}" text-anchor="end" class="num" font-size="11.5" font-weight="700" fill="${theme.accentPurple}">WACC ${escapeXml(formatPercent(state.general.discountRate, 1))}</text>`;

  const linesSvg = seriesMeta
    .map((s) => {
      const pts: Array<{ x: number; y: number }> = [];
      rows.forEach((r, idx) => {
        const val = s.get(r);
        if (val !== null && Number.isFinite(val)) {
          pts.push({ x: xOf(idx), y: yOf(val) });
        }
      });
      if (pts.length === 0) return '';
      const path = `M ${pts.map((p) => `${p.x},${p.y}`).join(' L ')}`;
      const dots = pts
        .map(
          (p) =>
            `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${s.color}" stroke="${theme.cardBg}" stroke-width="1.5" />`,
        )
        .join('\n');
      return `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2.75" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" />\n${dots}`;
    })
    .join('\n');

  return {
    id: 'financial_ratios',
    title: 'Tren Rasio Keuangan Tahunan',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${legendSvg}\n${gridSvg}\n${waccLine}\n${xLabelsSvg}\n${linesSvg}`,
    }),
  };
}

function renderBepAnalysisSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const report = computeBreakEvenAndSwitching(state, result);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: 'Analisa Titik Impas (BEP) vs Pendapatan Rencana',
    subtitle: `Rata-rata BEP Kas: ${report.avgBepEbitdaRevenue !== null ? fmt(report.avgBepEbitdaRevenue, true) : '—'} · BEP Akuntansi: ${report.avgBepEbitRevenue !== null ? fmt(report.avgBepEbitRevenue, true) : '—'}`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText:
      report.avgMarginOfSafetyEbitdaPct !== null
        ? `MoS Kas ${formatPercent(report.avgMarginOfSafetyEbitdaPct, 1)}`
        : undefined,
    badgeColor:
      (report.avgMarginOfSafetyEbitdaPct ?? 0) >= 0
        ? theme.accentGreen
        : theme.accentRed,
    theme,
  });

  const rows = report.yearlyRows;
  const vals: number[] = [];
  for (const r of rows) {
    vals.push(
      r.projectedRevenue,
      r.bepEbitdaRevenue ?? 0,
      r.bepEbitRevenue ?? 0,
    );
  }
  const axis = computeNiceAxis(vals, true, 6);

  const plotL = 134;
  const plotR = width - 64;
  const plotT = header.contentTop + 34;
  const plotB = height - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;

  const legendItems = [
    { label: 'Pendapatan Rencana', color: theme.accentGreen },
    { label: 'BEP Kas (EBITDA = 0)', color: theme.accentBlue },
    { label: 'BEP Akuntansi (EBIT = 0)', color: theme.accentPurple },
  ];
  const legendSvg = legendItems
    .map((item, idx) => {
      const lx = 56 + idx * 240;
      const ly = header.contentTop + 10;
      return `<rect x="${lx}" y="${ly - 10}" width="14" height="12" rx="3" fill="${item.color}" /><text x="${lx + 22}" y="${ly}" font-size="13" font-weight="600" fill="${theme.textSecondary}">${escapeXml(item.label)}</text>`;
    })
    .join('\n');

  const gridSvg = axis.ticks
    .map((tick) => {
      const ty = yOf(tick);
      return [
        `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${theme.grid}" stroke-width="1" stroke-dasharray="3 3" />`,
        `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
      ].join('\n');
    })
    .join('\n');

  const count = Math.max(1, rows.length);
  const slotW = plotW / count;
  const groupW = Math.min(72, slotW * 0.72);
  const subBarW = Math.max(6, (groupW - 8) / 3);

  const barsSvg = rows
    .map((r, idx) => {
      const centerX = plotL + slotW * (idx + 0.5);
      const startX = centerX - groupW / 2;
      const items = [
        { val: r.projectedRevenue, color: theme.accentGreen },
        { val: r.bepEbitdaRevenue ?? 0, color: theme.accentBlue },
        { val: r.bepEbitRevenue ?? 0, color: theme.accentPurple },
      ];
      const rects = items
        .map((s, sIdx) => {
          const bx = startX + sIdx * (subBarW + 4);
          const vy = yOf(Math.max(0, s.val));
          const h = Math.max(2, plotB - vy);
          return `<rect x="${bx}" y="${vy}" width="${subBarW}" height="${h}" rx="4" fill="${s.color}" />`;
        })
        .join('\n');

      return [
        rects,
        `<text x="${centerX}" y="${plotB + 22}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">Thn ${r.yearIndex}</text>`,
        `<text x="${centerX}" y="${plotB + 39}" text-anchor="middle" class="num" font-size="11" fill="${theme.textMuted}">${r.calendarYear}</text>`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'bep_analysis',
    title: 'Analisa Titik Impas (BEP)',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${legendSvg}\n${gridSvg}\n${barsSvg}`,
    }),
  };
}

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleInDegrees: number,
): { x: number; y: number } {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const clampedEnd = Math.min(endAngle, startAngle + 359.85);
  const startOuter = polarToCartesian(cx, cy, outerR, clampedEnd);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, clampedEnd);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArcFlag = clampedEnd - startAngle <= 180 ? '0' : '1';
  return [
    'M', startOuter.x, startOuter.y,
    'A', outerR, outerR, 0, largeArcFlag, 0, endOuter.x, endOuter.y,
    'L', endInner.x, endInner.y,
    'A', innerR, innerR, 0, largeArcFlag, 1, startInner.x, startInner.y,
    'Z',
  ].join(' ');
}

function renderDriverBreakdownSvg(
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 660;
  const theme = getThemePalette(options.isDark);
  const metrics = computeExecutiveMetrics(state, result);
  const kind: VisualDriverKind = options.driverKind ?? 'revenue';
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const kindLabel =
    kind === 'revenue'
      ? 'Sumber Pendapatan'
      : kind === 'opex'
        ? 'Biaya Operasional'
        : 'Alokasi Investasi (CapEx)';

  const drivers =
    kind === 'revenue'
      ? metrics.revenueDrivers
      : kind === 'opex'
        ? metrics.opexDrivers
        : metrics.investmentDrivers;

  const totalAmount = drivers.reduce((sum, d) => sum + d.amount, 0);

  const header = renderCardHeader({
    width,
    title: `Struktur Penggerak Utama — ${kindLabel}`,
    subtitle: `Komposisi pos penyumbang terbesar terhadap total ${kindLabel.toLowerCase()}`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    badgeText: `Total ${fmt(totalAmount, true)}`,
    badgeColor:
      kind === 'revenue'
        ? theme.accentGreen
        : kind === 'opex'
          ? theme.accentPurple
          : theme.accentAmber,
    theme,
  });

  if (drivers.length === 0 || totalAmount <= 0) {
    const emptyBody = [
      header.svg,
      `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="16" fill="${theme.textMuted}">Belum ada data positif pada kategori ${escapeXml(kindLabel)}.</text>`,
    ].join('\n');
    return {
      id: 'driver_breakdown',
      title: `Struktur ${kindLabel}`,
      width,
      height,
      svg: wrapSvgShell({
        width,
        height,
        theme,
        transparentBg: options.transparentBg,
        body: emptyBody,
      }),
    };
  }

  const palette = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#00C7BE', '#FF3B30'];
  const cx = 290;
  const cy = header.contentTop + (height - 44 - header.contentTop) / 2;
  const outerR = 165;
  const innerR = 96;

  let currentAngle = 0;
  const slices = drivers.slice(0, 6).map((item, idx) => {
    const share = item.amount / totalAmount;
    const sweep = Math.max(2, share * 360);
    const start = currentAngle;
    const end = currentAngle + sweep;
    currentAngle = end;
    return {
      ...item,
      color: palette[idx % palette.length],
      path: describeDonutArc(cx, cy, outerR, innerR, start + 1, end - 1),
    };
  });

  const donutSvg = [
    ...slices.map((s) => `<path d="${s.path}" fill="${s.color}" />`),
    `<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="13" font-weight="600" fill="${theme.textMuted}">Total ${escapeXml(kindLabel)}</text>`,
    `<text x="${cx}" y="${cy + 22}" text-anchor="middle" class="kpi" font-size="22" fill="${theme.textPrimary}">${escapeXml(fmt(totalAmount, true))}</text>`,
  ].join('\n');

  const listX = 530;
  const listW = width - 56 - listX;
  const startY = header.contentTop + 18;
  const itemH = 72;

  const listSvg = slices
    .map((s, idx) => {
      const y = startY + idx * itemH;
      const barW = listW - 36;
      const fillW = Math.max(4, (barW * Math.min(100, s.sharePct)) / 100);
      return [
        `<rect x="${listX}" y="${y}" width="${listW}" height="60" rx="14" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
        `<circle cx="${listX + 20}" cy="${y + 24}" r="6" fill="${s.color}" />`,
        `<text x="${listX + 34}" y="${y + 28}" font-size="14" font-weight="700" fill="${theme.textPrimary}">${escapeXml(truncateText(s.name, 34))}</text>`,
        `<text x="${listX + listW - 18}" y="${y + 28}" text-anchor="end" class="kpi" font-size="14" fill="${theme.textPrimary}">${escapeXml(fmt(s.amount, true))} (${s.sharePct.toFixed(1).replace('.', ',')}%)</text>`,
        `<rect x="${listX + 18}" y="${y + 42}" width="${barW}" height="6" rx="3" fill="${theme.grid}" />`,
        `<rect x="${listX + 18}" y="${y + 42}" width="${fillW}" height="6" rx="3" fill="${s.color}" />`,
      ].join('\n');
    })
    .join('\n');

  return {
    id: 'driver_breakdown',
    title: `Struktur ${kindLabel}`,
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${donutSvg}\n${listSvg}`,
    }),
  };
}

function renderCustomChartSvg(
  chart: CustomChartConfig,
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  const width = 1200;
  const height = 680;
  const theme = getThemePalette(options.isDark);
  const dataset = buildCustomChartDataset(chart, state, result);
  const fmt = (val: number, compact = false) =>
    formatDisplayCurrency(val, options.currency, state.general, { compact });

  const header = renderCardHeader({
    width,
    title: chart.title.trim() || 'Grafik Kustom',
    subtitle: `${dataset.series.length} seri aktif · ${chart.includeYearZero ? 'Tahun 0' : 'Tahun 1'}–${state.general.duration}`,
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    showProjectHeader: options.showProjectHeader,
    theme,
  });

  if (dataset.series.length === 0) {
    return {
      id: `custom:${chart.id}`,
      title: chart.title.trim() || 'Grafik Kustom',
      width,
      height,
      svg: wrapSvgShell({
        width,
        height,
        theme,
        transparentBg: options.transparentBg,
        body: `${header.svg}\n<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="16" fill="${theme.textMuted}">Grafik kustom ini belum memiliki seri data terpilih.</text>`,
      }),
    };
  }

  if (chart.chartType === 'donut') {
    const total = dataset.donutData.reduce((acc, d) => acc + d.value, 0);
    if (dataset.donutData.length === 0 || total <= 0) {
      return {
        id: `custom:${chart.id}`,
        title: chart.title.trim() || 'Grafik Kustom',
        width,
        height,
        svg: wrapSvgShell({
          width,
          height,
          theme,
          transparentBg: options.transparentBg,
          body: `${header.svg}\n<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="16" fill="${theme.textMuted}">Belum ada nilai positif untuk tampilan donat.</text>`,
        }),
      };
    }

    const cx = 300;
    const cy = header.contentTop + (height - 44 - header.contentTop) / 2;
    const outerR = 165;
    const innerR = 94;
    let angle = 0;
    const arcs = dataset.donutData.map((d) => {
      const sweep = Math.max(2, (d.value / total) * 360);
      const path = describeDonutArc(cx, cy, outerR, innerR, angle + 1, angle + sweep - 1);
      angle += sweep;
      return { ...d, path, pct: (d.value / total) * 100 };
    });

    const donutSvg = [
      ...arcs.map((a) => `<path d="${a.path}" fill="${a.color}" />`),
      `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="13" font-weight="600" fill="${theme.textMuted}">Total Agregat</text>`,
      `<text x="${cx}" y="${cy + 24}" text-anchor="middle" class="kpi" font-size="22" fill="${theme.textPrimary}">${escapeXml(fmt(total, true))}</text>`,
    ].join('\n');

    const listX = 540;
    const listW = width - 56 - listX;
    const startY = header.contentTop + 18;
    const rowsSvg = arcs
      .slice(0, 7)
      .map((a, idx) => {
        const y = startY + idx * 62;
        return [
          `<rect x="${listX}" y="${y}" width="${listW}" height="50" rx="12" fill="${theme.subCardBg}" stroke="${theme.border}" stroke-width="1" />`,
          `<circle cx="${listX + 20}" cy="${y + 25}" r="6" fill="${a.color}" />`,
          `<text x="${listX + 36}" y="${y + 30}" font-size="13.5" font-weight="600" fill="${theme.textPrimary}">${escapeXml(truncateText(a.name, 34))}</text>`,
          `<text x="${listX + listW - 18}" y="${y + 30}" text-anchor="end" class="kpi" font-size="13.5" fill="${theme.textPrimary}">${escapeXml(fmt(a.value, true))} (${a.pct.toFixed(1).replace('.', ',')}%)</text>`,
        ].join('\n');
      })
      .join('\n');

    return {
      id: `custom:${chart.id}`,
      title: chart.title.trim() || 'Grafik Kustom',
      width,
      height,
      svg: wrapSvgShell({
        width,
        height,
        theme,
        transparentBg: options.transparentBg,
        body: `${header.svg}\n${donutSvg}\n${rowsSvg}`,
      }),
    };
  }

  // Time series: bar, stacked_bar, line, area
  const rows = dataset.timeSeriesData;
  const allVals: number[] = [];
  for (const row of rows) {
    if (chart.chartType === 'stacked_bar') {
      let posSum = 0;
      let negSum = 0;
      for (const s of dataset.series) {
        const v = Number(row[s.key] ?? 0);
        if (v >= 0) posSum += v;
        else negSum += v;
      }
      allVals.push(posSum, negSum);
    } else {
      for (const s of dataset.series) {
        allVals.push(Number(row[s.key] ?? 0));
      }
    }
  }
  const axis = computeNiceAxis(allVals, true, 6);

  const plotL = 134;
  const plotR = width - 64;
  const plotT = header.contentTop + 36;
  const plotB = height - 86;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const ySpan = axis.max - axis.min || 1;
  const yOf = (val: number) => plotB - ((val - axis.min) / ySpan) * plotH;
  const zeroY = yOf(0);

  const legendSvg = chart.showLegend
    ? dataset.series
        .slice(0, 5)
        .map((s, idx) => {
          const lx = 56 + idx * 215;
          const ly = header.contentTop + 10;
          return `<rect x="${lx}" y="${ly - 10}" width="12" height="12" rx="3" fill="${s.color}" /><text x="${lx + 18}" y="${ly}" font-size="12.5" font-weight="600" fill="${theme.textSecondary}">${escapeXml(truncateText(s.label, 22))}</text>`;
        })
        .join('\n')
    : '';

  const gridSvg = chart.showGrid
    ? axis.ticks
        .map((tick) => {
          const ty = yOf(tick);
          const isZero = Math.abs(tick) < 1e-6;
          return [
            `<line x1="${plotL}" y1="${ty}" x2="${plotR}" y2="${ty}" stroke="${isZero ? theme.zeroLine : theme.grid}" stroke-width="${isZero ? 1.5 : 1}" stroke-dasharray="${isZero ? '5 4' : '3 3'}" />`,
            `<text x="${plotL - 12}" y="${ty + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
          ].join('\n');
        })
        .join('\n')
    : axis.ticks
        .map(
          (tick) =>
            `<text x="${plotL - 12}" y="${yOf(tick) + 4}" text-anchor="end" class="num" font-size="12" fill="${theme.textMuted}">${escapeXml(fmt(tick, true))}</text>`,
        )
        .join('\n');

  const count = Math.max(1, rows.length);
  const slotW = plotW / count;
  const xOf = (idx: number) => plotL + slotW * (idx + 0.5);

  const xLabelsSvg = rows
    .map((r, idx) => {
      const cx = xOf(idx);
      return [
        `<text x="${cx}" y="${plotB + 22}" text-anchor="middle" class="num" font-size="12" font-weight="600" fill="${theme.textMuted}">${escapeXml(String(r.name))}</text>`,
        `<text x="${cx}" y="${plotB + 39}" text-anchor="middle" class="num" font-size="11" fill="${theme.textMuted}">${escapeXml(String(r.calendarYear ?? ''))}</text>`,
      ].join('\n');
    })
    .join('\n');

  let chartMarks = '';
  if (chart.chartType === 'line' || chart.chartType === 'area') {
    chartMarks = dataset.series
      .map((s) => {
        const pts = rows.map((row, idx) => ({
          x: xOf(idx),
          y: yOf(Number(row[s.key] ?? 0)),
        }));
        if (pts.length === 0) return '';
        const linePath = `M ${pts.map((p) => `${p.x},${p.y}`).join(' L ')}`;
        const areaPath =
          chart.chartType === 'area'
            ? `<path d="M ${pts[0].x},${zeroY} L ${pts.map((p) => `${p.x},${p.y}`).join(' L ')} L ${pts[pts.length - 1].x},${zeroY} Z" fill="${s.color}" fill-opacity="0.16" />`
            : '';
        const dots = pts
          .map(
            (p) =>
              `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${s.color}" stroke="${theme.cardBg}" stroke-width="1.5" />`,
          )
          .join('\n');
        return `${areaPath}<path d="${linePath}" fill="none" stroke="${s.color}" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />${dots}`;
      })
      .join('\n');
  } else if (chart.chartType === 'stacked_bar') {
    const barW = Math.min(46, Math.max(14, slotW * 0.52));
    chartMarks = rows
      .map((row, idx) => {
        const bx = xOf(idx) - barW / 2;
        let posAcc = 0;
        let negAcc = 0;
        return dataset.series
          .map((s) => {
            const val = Number(row[s.key] ?? 0);
            if (Math.abs(val) < 1e-6) return '';
            const start = val >= 0 ? posAcc : negAcc;
            const end = start + val;
            if (val >= 0) posAcc = end;
            else negAcc = end;
            const y1 = yOf(start);
            const y2 = yOf(end);
            const top = Math.min(y1, y2);
            const h = Math.max(2, Math.abs(y2 - y1));
            return `<rect x="${bx}" y="${top}" width="${barW}" height="${h}" rx="3" fill="${s.color}" />`;
          })
          .join('\n');
      })
      .join('\n');
  } else {
    // grouped bar
    const sCount = Math.max(1, dataset.series.length);
    const groupW = Math.min(76, slotW * 0.74);
    const subW = Math.max(4, (groupW - (sCount - 1) * 3) / sCount);
    chartMarks = rows
      .map((row, idx) => {
        const startX = xOf(idx) - groupW / 2;
        return dataset.series
          .map((s, sIdx) => {
            const val = Number(row[s.key] ?? 0);
            const bx = startX + sIdx * (subW + 3);
            const vy = yOf(val);
            const top = Math.min(vy, zeroY);
            const h = Math.max(2, Math.abs(vy - zeroY));
            return `<rect x="${bx}" y="${top}" width="${subW}" height="${h}" rx="3" fill="${s.color}" />`;
          })
          .join('\n');
      })
      .join('\n');
  }

  return {
    id: `custom:${chart.id}`,
    title: chart.title.trim() || 'Grafik Kustom',
    width,
    height,
    svg: wrapSvgShell({
      width,
      height,
      theme,
      transparentBg: options.transparentBg,
      body: `${header.svg}\n${legendSvg}\n${gridSvg}\n${xLabelsSvg}\n${chartMarks}`,
    }),
  };
}

export function renderVisualAssetSvg(
  assetId: VisualAssetId,
  state: ProjectState,
  result: FeasibilityResult,
  options: VisualAssetRenderOptions,
): RenderedVisualAsset {
  if (assetId.startsWith('custom:')) {
    const customId = assetId.slice(7);
    const chart = (state.customCharts ?? []).find((c) => c.id === customId);
    if (chart) {
      return renderCustomChartSvg(chart, state, result, options);
    }
  }

  switch (assetId) {
    case 'kpi_scorecard':
      return renderKpiScorecardSvg(state, result, options);
    case 'financial_summary':
      return renderFinancialSummarySvg(state, result, options);
    case 'cashflow_curve':
      return renderCashFlowCurveSvg(state, result, options);
    case 'revenue_opex_profit':
      return renderRevenueOpexProfitSvg(state, result, options);
    case 'tornado_sensitivity':
      return renderTornadoSvg(state, result, options);
    case 'sensitivity_matrix':
      return renderSensitivityMatrixSvg(state, result, options);
    case 'scenario_comparison':
      return renderScenarioComparisonSvg(state, result, options);
    case 'financial_ratios':
      return renderFinancialRatiosSvg(state, result, options);
    case 'bep_analysis':
      return renderBepAnalysisSvg(state, result, options);
    case 'driver_breakdown':
      return renderDriverBreakdownSvg(state, result, options);
    default:
      return renderKpiScorecardSvg(state, result, options);
  }
}

export function sanitizeAssetFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'aset-fs';
}

export function downloadSvgAsset(asset: RenderedVisualAsset, projectName: string): void {
  const blob = new Blob([asset.svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeAssetFilename(projectName)}-${sanitizeAssetFilename(asset.title)}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function rasterizeSvgToPngBlob(
  asset: RenderedVisualAsset,
  scale: 1 | 2 | 3 = 2,
): Promise<Blob> {
  const svgBlob = new Blob([asset.svg], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal merender SVG ke PNG.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = asset.width * scale;
    canvas.height = asset.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Konteks Canvas 2D tidak tersedia.');
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Gagal membuat berkas PNG.'));
        },
        'image/png',
      );
    });
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadPngAsset(
  asset: RenderedVisualAsset,
  projectName: string,
  scale: 1 | 2 | 3 = 2,
): Promise<void> {
  const blob = await rasterizeSvgToPngBlob(asset, scale);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeAssetFilename(projectName)}-${sanitizeAssetFilename(asset.title)}-${scale}x.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function copyPngAssetToClipboard(
  asset: RenderedVisualAsset,
  scale: 1 | 2 | 3 = 2,
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  const blob = await rasterizeSvgToPngBlob(asset, scale);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}

// Keep unused CHART_PALETTES import check clean if referenced externally
export { CHART_PALETTES };
