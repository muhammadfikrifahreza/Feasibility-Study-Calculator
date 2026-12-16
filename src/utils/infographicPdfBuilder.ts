import { jsPDF } from 'jspdf';
import type {
  CurrencyCode,
  FeasibilityResult,
  GeneralParams,
  ProjectState,
  RiskLevel,
  RiskNote,
} from '../types/feasibility';
import { CURRENCY_META, normalizeCurrencyCode, resolveCurrencyRateToIdr } from './currencies';
import { computeExecutiveMetrics, type DriverShareItem } from './executiveMetrics';
import { computeAnnualFinancialRatios } from './financialRatios';
import {
  computeBreakEvenAndSwitching,
  type BreakEvenAndSwitchingReport,
  type SwitchingValueItem,
} from './advancedAnalysis';
import { formatIndex, formatPercent } from './formatters';
import { drawPdfCorporateLogoBar } from './pdfCorporateLogos';

type Rgb = [number, number, number];

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 11;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 188mm

const COLORS = {
  bgCanvas: [248, 250, 252] as Rgb,
  white: [255, 255, 255] as Rgb,
  border: [226, 232, 240] as Rgb,
  borderSoft: [241, 245, 249] as Rgb,
  ink: [15, 23, 42] as Rgb,
  inkSub: [51, 65, 85] as Rgb,
  inkMuted: [100, 116, 139] as Rgb,
  track: [241, 245, 249] as Rgb,

  emerald: [5, 150, 105] as Rgb,
  emeraldDark: [6, 95, 70] as Rgb,
  emeraldLight: [236, 253, 245] as Rgb,
  emeraldBright: [16, 185, 129] as Rgb,

  rose: [225, 29, 72] as Rgb,
  roseDark: [159, 18, 57] as Rgb,
  roseLight: [255, 241, 242] as Rgb,

  blue: [0, 122, 255] as Rgb,
  blueLight: [239, 246, 255] as Rgb,

  purple: [124, 58, 237] as Rgb,
  purpleLight: [245, 243, 255] as Rgb,

  amber: [217, 119, 6] as Rgb,
  amberBright: [245, 158, 11] as Rgb,
  amberLight: [255, 251, 235] as Rgb,

  cyan: [14, 165, 233] as Rgb,
  slateDark: [30, 41, 59] as Rgb,
};

const SLICE_PALETTE: Rgb[] = [
  [0, 122, 255],
  [16, 185, 129],
  [245, 158, 11],
  [124, 58, 237],
  [236, 72, 153],
  [100, 116, 139],
];

function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2248/g, '~')
    .replace(/[\u00B7\u2022]/g, '|')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatPdfMoney(
  amountInIdr: number,
  general: GeneralParams,
  options?: { compact?: boolean },
): string {
  const code: CurrencyCode = normalizeCurrencyCode(general.displayCurrency);
  if (!Number.isFinite(amountInIdr)) {
    return code === 'IDR' ? 'Rp 0' : `${code} 0`;
  }
  const sign = amountInIdr < 0 ? '-' : '';

  if (code === 'IDR') {
    const abs = Math.abs(amountInIdr);
    if (options?.compact) {
      if (abs >= 1_000_000_000_000) {
        return `${sign}Rp ${(abs / 1_000_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} T`;
      }
      if (abs >= 1_000_000_000) {
        return `${sign}Rp ${(abs / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} M`;
      }
      if (abs >= 1_000_000) {
        return `${sign}Rp ${(abs / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} Jt`;
      }
      if (abs >= 1_000) {
        return `${sign}Rp ${(abs / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} Rb`;
      }
    }
    const formatted = Math.round(abs).toLocaleString('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    return `${sign}Rp ${formatted}`;
  }

  const rateToIdr = resolveCurrencyRateToIdr(code, general);
  const converted = amountInIdr / rateToIdr;
  const abs = Math.abs(converted);

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      return `${sign}${code} ${(abs / 1_000_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}B`;
    }
    if (abs >= 1_000_000) {
      return `${sign}${code} ${(abs / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}M`;
    }
    if (abs >= 1_000) {
      return `${sign}${code} ${(abs / 1_000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
    }
  }

  const hasFraction = Math.abs(abs - Math.round(abs)) > 1e-4;
  const useDecimals = code !== 'JPY' && hasFraction;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: useDecimals ? 2 : 0,
    maximumFractionDigits: useDecimals ? 2 : 0,
  });
  return `${sign}${code} ${formatted}`;
}

function formatPdfPercent(val: number | null, decimals = 1): string {
  if (val === null || !Number.isFinite(val)) return '-';
  return sanitizePdfText(formatPercent(val, decimals));
}

function formatPdfIndex(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return 'N/A';
  return sanitizePdfText(formatIndex(val, decimals));
}

function wrapFullLines(doc: jsPDF, text: string, maxWidth: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return ['-'];
  const lines = doc.splitTextToSize(clean, Math.max(8, maxWidth)) as string[];
  return lines.length > 0 ? lines : ['-'];
}

function drawJustifiedLines(
  doc: jsPDF,
  lines: string[],
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  lines.forEach((rawLine, idx) => {
    const lineY = y + idx * lineHeight;
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    const isLastLine = idx === lines.length - 1;
    if (isLastLine) {
      doc.text(trimmed, x, lineY);
      return;
    }
    const words = trimmed.split(/\s+/);
    if (words.length < 2) {
      doc.text(trimmed, x, lineY);
      return;
    }
    const wordsWidth = words.reduce((sum, w) => sum + doc.getTextWidth(w), 0);
    const gapTotal = maxWidth - wordsWidth;
    const spaceGap = gapTotal / (words.length - 1);
    const normalSpaceW = Math.max(0.7, doc.getTextWidth(' '));
    if (
      gapTotal <= 0 ||
      wordsWidth < maxWidth * 0.62 ||
      spaceGap > Math.min(maxWidth * 0.085, normalSpaceW * 3.8)
    ) {
      doc.text(trimmed, x, lineY);
      return;
    }
    let cx = x;
    words.forEach((word) => {
      doc.text(word, cx, lineY);
      cx += doc.getTextWidth(word) + spaceGap;
    });
  });
}

function fitOrWrapText(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  baseFontSize: number,
  minFontSize = baseFontSize,
): { lines: string[]; fontSize: number } {
  const clean = sanitizePdfText(text) || '-';
  let fontSize = baseFontSize;
  doc.setFontSize(fontSize);
  while (fontSize > minFontSize && doc.getTextWidth(clean) > maxWidth) {
    fontSize = Number(Math.max(minFontSize, fontSize - 0.25).toFixed(2));
    doc.setFontSize(fontSize);
  }
  if (doc.getTextWidth(clean) <= maxWidth) {
    return { lines: [clean], fontSize };
  }
  return {
    lines: wrapFullLines(doc, clean, maxWidth),
    fontSize,
  };
}

interface AxisScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

function computeNiceAxisScale(rawMin: number, rawMax: number, targetSegments = 4): AxisScale {
  let minVal = Math.min(0, rawMin);
  let maxVal = Math.max(0, rawMax);

  if (maxVal - minVal < 1) {
    maxVal = minVal === 0 ? 100 : Math.abs(minVal);
    minVal = Math.min(0, minVal);
  }

  const span = maxVal - minVal;
  const roughStep = span / targetSegments;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / magnitude;

  let niceFraction = 10;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;

  const step = niceFraction * magnitude;
  const niceMin = Math.floor(minVal / step) * step;
  const niceMax = Math.ceil(maxVal / step) * step;

  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  }
  if (!ticks.some((t) => t === 0) && niceMin < 0 && niceMax > 0) {
    ticks.push(0);
    ticks.sort((a, b) => a - b);
  }

  return { min: niceMin, max: niceMax, step, ticks };
}

function drawCheckIcon(doc: jsPDF, cx: number, cy: number, r: number, bgRgb: Rgb): void {
  doc.setFillColor(...bgRgb);
  doc.circle(cx, cy, r, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(r * 0.24);
  doc.line(cx - r * 0.42, cy + r * 0.04, cx - r * 0.1, cy + r * 0.36);
  doc.line(cx - r * 0.1, cy + r * 0.36, cx + r * 0.45, cy - r * 0.32);
}

function drawAlertIcon(doc: jsPDF, cx: number, cy: number, r: number, bgRgb: Rgb): void {
  doc.setFillColor(...bgRgb);
  doc.circle(cx, cy, r, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(r * 0.24);
  doc.line(cx, cy - r * 0.42, cx, cy + r * 0.12);
  doc.setFillColor(255, 255, 255);
  doc.circle(cx, cy + r * 0.4, r * 0.12, 'F');
}

function drawCard(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  options?: { fill?: Rgb; border?: Rgb; radius?: number; topAccent?: Rgb },
): void {
  const radius = options?.radius ?? 3;
  // Subtle crisp elevation shadow (no offset shift to card bounds)
  doc.setFillColor(229, 234, 242);
  doc.roundedRect(x + 0.45, y + 0.55, w, h, radius, radius, 'F');

  doc.setFillColor(...(options?.fill ?? COLORS.white));
  doc.setDrawColor(...(options?.border ?? COLORS.border));
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, radius, radius, 'FD');

  if (options?.topAccent) {
    doc.setFillColor(...options.topAccent);
    doc.roundedRect(x + 0.4, y + 0.3, w - 0.8, 1.5, 0.75, 0.75, 'F');
  }
}

function drawPill(
  doc: jsPDF,
  x: number,
  y: number,
  text: string,
  fillRgb: Rgb,
  textRgb: Rgb,
  options?: { fontSize?: number; padX?: number; h?: number },
): number {
  const fontSize = options?.fontSize ?? 6.5;
  const padX = options?.padX ?? 2.6;
  const h = options?.h ?? 4.6;
  const clean = sanitizePdfText(text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);
  const w = doc.getTextWidth(clean) + padX * 2;
  doc.setFillColor(...fillRgb);
  doc.roundedRect(x, y, w, h, h / 2, h / 2, 'F');
  doc.setTextColor(...textRgb);
  doc.text(clean, x + w / 2, y + h * 0.68, { align: 'center' });
  return w;
}

function drawCanvasBackground(doc: jsPDF, accentTop: Rgb = COLORS.slateDark): void {
  doc.setFillColor(...COLORS.bgCanvas);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');
  // Subtle top institutional bleed accent bar
  doc.setFillColor(...accentTop);
  doc.rect(0, 0, PAGE_W, 2.2, 'F');
}

function drawFooter(
  doc: jsPDF,
  state: ProjectState,
  pageNumber: number,
  totalPages: number,
): void {
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, PAGE_H - 11.5, PAGE_W - MARGIN_X, PAGE_H - 11.5);

  const code = normalizeCurrencyCode(state.general.displayCurrency);
  const fxNote =
    code === 'IDR'
      ? 'Mata uang tampilan: IDR'
      : `Tampilan: ${code} (1 ${code} = Rp ${Math.round(resolveCurrencyRateToIdr(code, state.general)).toLocaleString('id-ID')})`;

  const dateText = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(
    sanitizePdfText(`Amanah, Kompeten, Harmonis, Loyal, Adaptif, Kolaboratif | ${fxNote} | ${dateText}`),
    MARGIN_X,
    PAGE_H - 6.5,
  );
  doc.setFont('helvetica', 'bold');
  doc.text(`Halaman ${pageNumber} dari ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 6.5, {
    align: 'right',
  });
}

function drawRevenueVsCostChart(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawCard(doc, x, y, w, h, { radius: 3 });

  const operationalFlows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.ink);
  doc.text('Pendapatan vs Biaya & Laba', x + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(`Kinerja operasional per tahun (Thn 1-${Math.max(1, operationalFlows.length)})`, x + 4, y + 10);

  // Compact Legend
  const legendItems: Array<{ label: string; color: Rgb }> = [
    { label: 'Pendapatan', color: COLORS.emeraldBright },
    { label: 'Biaya Ops', color: COLORS.amberBright },
    { label: 'Laba Bersih', color: COLORS.blue },
  ];
  let lx = x + 4;
  legendItems.forEach((item) => {
    doc.setFillColor(...item.color);
    doc.roundedRect(lx, y + 12.6, 2.5, 2, 0.4, 0.4, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.inkSub);
    doc.text(item.label, lx + 3.4, y + 14.3);
    lx += doc.getTextWidth(item.label) + 7.5;
  });

  if (operationalFlows.length === 0) return;

  const allVals = operationalFlows.flatMap((cf) => [cf.totalRevenue, cf.totalOpex, cf.netIncome]);
  const scale = computeNiceAxisScale(Math.min(...allVals), Math.max(...allVals), 4);
  const valRange = scale.max - scale.min || 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  const maxTickW = Math.max(
    10,
    ...scale.ticks.map((tick) => doc.getTextWidth(formatPdfMoney(tick, state.general, { compact: true }))),
  );
  const leftPad = Math.min(26, Math.max(17.5, maxTickW + 4.2));
  const plotX = x + leftPad;
  const plotY = y + 18;
  const plotW = w - leftPad - 3.5;
  const plotH = h - 25.5;
  const valueToY = (val: number): number =>
    plotY + plotH - ((val - scale.min) / valRange) * plotH;

  // Subtle chart plot backdrop
  doc.setFillColor(250, 252, 255);
  doc.roundedRect(plotX, plotY, plotW, plotH, 1.2, 1.2, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.32);
      doc.line(plotX, ty, plotX + plotW, ty);
    } else {
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.18);
      doc.setLineDashPattern([0.8, 0.8], 0);
      doc.line(plotX, ty, plotX + plotW, ty);
      doc.setLineDashPattern([], 0);
    }
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(formatPdfMoney(tick, state.general, { compact: true }), plotX - 1.5, ty + 0.9, {
      align: 'right',
    });
  }

  const zeroY = valueToY(0);
  const groupW = plotW / operationalFlows.length;
  const barGap = Math.min(0.9, groupW * 0.06);
  const barW = Math.min(4.8, Math.max(0.9, (groupW * 0.72 - barGap * 2) / 3));
  const clusterW = barW * 3 + barGap * 2;
  const labelStride = Math.max(1, Math.ceil(operationalFlows.length / 7));

  operationalFlows.forEach((cf, idx) => {
    const groupCenterX = plotX + (idx + 0.5) * groupW;
    const startX = groupCenterX - clusterW / 2;
    const series: Array<{ val: number; color: Rgb }> = [
      { val: cf.totalRevenue, color: COLORS.emeraldBright },
      { val: cf.totalOpex, color: COLORS.amberBright },
      { val: cf.netIncome, color: COLORS.blue },
    ];
    series.forEach((s, sIdx) => {
      const bx = startX + sIdx * (barW + barGap);
      const valY = valueToY(s.val);
      const top = Math.min(valY, zeroY);
      const barH = Math.max(0.4, Math.abs(zeroY - valY));
      doc.setFillColor(...s.color);
      doc.roundedRect(bx, top, barW, barH, 0.45, 0.45, 'F');
    });

    if (idx % labelStride === 0 || idx === operationalFlows.length - 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(...COLORS.inkSub);
      doc.text(`T${cf.yearIndex}`, groupCenterX, plotY + plotH + 3.8, { align: 'center' });
    }
  });
}

function drawCumulativeCurveChart(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawCard(doc, x, y, w, h, { radius: 3 });

  const duration = state.general.duration;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.ink);
  doc.text('Kurva Pemulihan Modal (Kumulatif)', x + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(`Arus kas nominal vs Present Value (Thn 0-${duration})`, x + 4, y + 10);

  // Legend
  doc.setFillColor(...COLORS.emeraldBright);
  doc.roundedRect(x + 4, y + 12.6, 2.5, 2, 0.4, 0.4, 'F');
  doc.setFontSize(6.2);
  doc.setTextColor(...COLORS.inkSub);
  doc.text('Kumulatif Nominal', x + 7.4, y + 14.3);

  doc.setDrawColor(...COLORS.purple);
  doc.setLineWidth(0.55);
  doc.line(x + 33, y + 13.6, x + 36.2, y + 13.6);
  doc.text('PV Kumulatif (Diskonto)', x + 37.2, y + 14.3);

  const flows = result.cashFlows;
  if (flows.length === 0) return;

  const allVals = flows.flatMap((cf) => [cf.cumulativeCashFlow, cf.cumulativePv]);
  const scale = computeNiceAxisScale(Math.min(...allVals), Math.max(...allVals), 4);
  const valRange = scale.max - scale.min || 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  const maxTickW = Math.max(
    10,
    ...scale.ticks.map((tick) => doc.getTextWidth(formatPdfMoney(tick, state.general, { compact: true }))),
  );
  const leftPad = Math.min(26, Math.max(17.5, maxTickW + 4.2));
  const plotX = x + leftPad;
  const plotY = y + 18;
  const plotW = w - leftPad - 4.0;
  const plotH = h - 25.5;

  const valueToY = (val: number): number =>
    plotY + plotH - ((val - scale.min) / valRange) * plotH;
  const indexToX = (yearIdx: number): number =>
    plotX + (duration > 0 ? (yearIdx / duration) * plotW : 0);

  // Subtle chart plot backdrop
  doc.setFillColor(250, 252, 255);
  doc.roundedRect(plotX, plotY, plotW, plotH, 1.2, 1.2, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.35);
      doc.line(plotX, ty, plotX + plotW, ty);
    } else {
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.18);
      doc.setLineDashPattern([0.8, 0.8], 0);
      doc.line(plotX, ty, plotX + plotW, ty);
      doc.setLineDashPattern([], 0);
    }
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(formatPdfMoney(tick, state.general, { compact: true }), plotX - 1.5, ty + 0.9, {
      align: 'right',
    });
  }

  // Soft shaded area under cumulative nominal curve relative to zero baseline
  const zeroBaseY = Math.min(plotY + plotH, Math.max(plotY, valueToY(0)));
  for (let i = 0; i < flows.length - 1; i++) {
    const x1 = indexToX(flows[i].yearIndex);
    const y1 = valueToY(flows[i].cumulativeCashFlow);
    const x2 = indexToX(flows[i + 1].yearIndex);
    const y2 = valueToY(flows[i + 1].cumulativeCashFlow);
    const isPositiveSeg = flows[i].cumulativeCashFlow >= 0 && flows[i + 1].cumulativeCashFlow >= 0;
    const isNegativeSeg = flows[i].cumulativeCashFlow <= 0 && flows[i + 1].cumulativeCashFlow <= 0;
    if (isPositiveSeg) {
      doc.setFillColor(220, 252, 231);
      doc.triangle(x1, zeroBaseY, x1, y1, x2, y2, 'F');
      doc.triangle(x1, zeroBaseY, x2, y2, x2, zeroBaseY, 'F');
    } else if (isNegativeSeg) {
      doc.setFillColor(255, 236, 239);
      doc.triangle(x1, zeroBaseY, x1, y1, x2, y2, 'F');
      doc.triangle(x1, zeroBaseY, x2, y2, x2, zeroBaseY, 'F');
    }
  }

  // Payback vertical dashed guide & label pill
  if (result.simplePayback.achieved && result.simplePayback.totalYears !== null) {
    const pbYears = Math.min(duration, Math.max(0, result.simplePayback.totalYears));
    const pbX = indexToX(pbYears);
    doc.setDrawColor(...COLORS.emerald);
    doc.setLineWidth(0.32);
    doc.setLineDashPattern([1.1, 1.1], 0);
    doc.line(pbX, plotY, pbX, plotY + plotH);
    doc.setLineDashPattern([], 0);

    const badgeText = sanitizePdfText(`BEP: ${result.simplePayback.formatted}`);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    const badgeW = doc.getTextWidth(badgeText) + 3.5;
    const badgeX = Math.min(plotX + plotW - badgeW, Math.max(plotX, pbX - badgeW / 2));
    doc.setFillColor(...COLORS.emeraldLight);
    doc.setDrawColor(...COLORS.emeraldBright);
    doc.setLineWidth(0.22);
    doc.roundedRect(badgeX, plotY + 0.6, badgeW, 4.3, 1, 1, 'FD');
    doc.setTextColor(...COLORS.emeraldDark);
    doc.text(badgeText, badgeX + badgeW / 2, plotY + 3.5, { align: 'center' });
  }

  // PV Cumulative dashed purple line
  doc.setDrawColor(...COLORS.purple);
  doc.setLineWidth(0.58);
  doc.setLineDashPattern([1.4, 1], 0);
  for (let i = 0; i < flows.length - 1; i++) {
    doc.line(
      indexToX(flows[i].yearIndex),
      valueToY(flows[i].cumulativePv),
      indexToX(flows[i + 1].yearIndex),
      valueToY(flows[i + 1].cumulativePv),
    );
  }
  doc.setLineDashPattern([], 0);

  // Cumulative Cash Flow solid emerald line
  doc.setDrawColor(...COLORS.emerald);
  doc.setLineWidth(0.85);
  for (let i = 0; i < flows.length - 1; i++) {
    doc.line(
      indexToX(flows[i].yearIndex),
      valueToY(flows[i].cumulativeCashFlow),
      indexToX(flows[i + 1].yearIndex),
      valueToY(flows[i + 1].cumulativeCashFlow),
    );
  }

  const labelStride = Math.max(1, Math.ceil(flows.length / 7));
  flows.forEach((cf, idx) => {
    const px = indexToX(cf.yearIndex);
    const pyPv = valueToY(cf.cumulativePv);
    const pyNom = valueToY(cf.cumulativeCashFlow);

    doc.setFillColor(...COLORS.white);
    doc.circle(px, pyPv, 1.05, 'F');
    doc.setFillColor(...COLORS.purple);
    doc.circle(px, pyPv, 0.72, 'F');

    doc.setFillColor(...COLORS.white);
    doc.circle(px, pyNom, 1.3, 'F');
    doc.setFillColor(...COLORS.emerald);
    doc.circle(px, pyNom, 0.92, 'F');

    if (idx % labelStride === 0 || idx === flows.length - 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(...COLORS.inkSub);
      doc.text(`T${cf.yearIndex}`, px, plotY + plotH + 3.8, { align: 'center' });
    }
  });
}

function drawPaybackTimelineCard(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  paybackRatioPct: number | null,
  remainingYears: number | null,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawCard(doc, x, y, w, h, { radius: 3 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.setTextColor(...COLORS.ink);
  doc.text('Jalur Balik Modal vs Horizon', x + 4, y + 5.8);

  const duration = Math.max(1, state.general.duration);
  const rightPillText =
    result.simplePayback.achieved && remainingYears !== null
      ? `Sisa ${remainingYears.toFixed(1).replace('.', ',')} thn profit`
      : `Lewat ${duration} thn`;
  const pillFill = result.simplePayback.achieved ? COLORS.emeraldLight : COLORS.roseLight;
  const pillTextRgb = result.simplePayback.achieved ? COLORS.emeraldDark : COLORS.roseDark;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  const pillW = doc.getTextWidth(rightPillText) + 4.4;
  drawPill(doc, x + w - 4 - pillW, y + 2.4, rightPillText, pillFill, pillTextRgb, {
    fontSize: 5.8,
    padX: 2.2,
    h: 4.4,
  });

  const trackX = x + 5;
  const trackW = w - 10;
  const trackY = y + 13.4;
  const trackH = 3.8;

  // Base full track (Profit Zone)
  doc.setFillColor(...(result.simplePayback.achieved ? COLORS.emeraldLight : COLORS.track));
  doc.roundedRect(trackX, trackY, trackW, trackH, 1.9, 1.9, 'F');

  // Payback fill bar
  const ratio = paybackRatioPct !== null ? Math.min(100, Math.max(4, paybackRatioPct)) : 100;
  const fillW = (ratio / 100) * trackW;
  doc.setFillColor(...(result.simplePayback.achieved ? COLORS.amberBright : COLORS.rose));
  doc.roundedRect(trackX, trackY, fillW, trackH, 1.9, 1.9, 'F');

  // Milestone marker at payback end
  if (result.simplePayback.achieved) {
    const pinX = trackX + fillW;
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.emerald);
    doc.setLineWidth(0.5);
    doc.circle(pinX, trackY + trackH / 2, 2.3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    doc.setTextColor(...COLORS.emeraldDark);
    const label = sanitizePdfText(`Balik Modal (${result.simplePayback.formatted})`);
    const lx = Math.min(trackX + trackW - 22, Math.max(trackX + 20, pinX));
    doc.text(label, lx, trackY - 1.5, { align: 'center' });
  }

  // Year markers beneath track
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.6);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(`Thn 0 (${state.general.baseYear})`, trackX, y + 22);
  const midYear = Math.round(duration / 2);
  if (duration >= 3) {
    doc.text(
      `Thn ${midYear} (${state.general.baseYear + midYear})`,
      trackX + (midYear / duration) * trackW,
      y + 22,
      { align: 'center' },
    );
  }
  doc.text(
    `Thn ${duration} (${state.general.baseYear + duration})`,
    trackX + trackW,
    y + 22,
    { align: 'right' },
  );
}

function prepareOperationalBepLayout(
  doc: jsPDF,
  state: ProjectState,
  bepReport: BreakEvenAndSwitchingReport,
  w: number,
) {
  const g = state.general;
  const bepKasStr =
    bepReport.avgBepEbitdaRevenue !== null
      ? `${formatPdfMoney(bepReport.avgBepEbitdaRevenue, g, { compact: true })}/thn`
      : '-';
  const bepEbitStr =
    bepReport.avgBepEbitRevenue !== null
      ? `${formatPdfMoney(bepReport.avgBepEbitRevenue, g, { compact: true })}/thn`
      : '-';

  const valMaxW = Math.max(30, w - 34);
  doc.setFont('helvetica', 'bold');
  const kasFitted = fitOrWrapText(doc, bepKasStr, valMaxW, 7, 5.2);
  const ebitFitted = fitOrWrapText(doc, bepEbitStr, valMaxW, 7, 5.2);

  const us = bepReport.unitSummary;
  const bottomStripText =
    us && us.bepEbitdaVolume !== null
      ? `Target Unit: ${Math.ceil(us.bepEbitdaVolume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel} (Rencana ${Math.round(us.plannedYear1Volume).toLocaleString('id-ID')})`
      : `Rencana Omzet: ${formatPdfMoney(bepReport.avgProjectedRevenue, g, { compact: true })}/thn`;

  doc.setFont('helvetica', 'bold');
  const stripFitted = fitOrWrapText(doc, bottomStripText, w - 10.5, 5.6, 5.0);
  const stripLineH = 2.4;
  const stripH = Math.max(5.1, stripFitted.lines.length * stripLineH + 2.3);
  const kasExtraH = Math.max(0, (kasFitted.lines.length - 1) * 2.6);
  const ebitExtraH = Math.max(0, (ebitFitted.lines.length - 1) * 2.6);
  const minHeight = Math.max(25.5, 18.4 + kasExtraH + ebitExtraH + stripH + 2.0);

  return {
    kasFitted,
    ebitFitted,
    stripFitted,
    stripLineH,
    stripH,
    kasExtraH,
    ebitExtraH,
    minHeight,
  };
}

function drawOperationalBepCard(
  doc: jsPDF,
  state: ProjectState,
  bepReport: BreakEvenAndSwitchingReport,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const layout = prepareOperationalBepLayout(doc, state, bepReport, w);
  drawCard(doc, x, y, w, h, { radius: 3, topAccent: COLORS.cyan });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLORS.ink);
  doc.text('Target BEP Operasional', x + 3.5, y + 6);

  const mosPct = bepReport.avgMarginOfSafetyEbitdaPct;
  const mosPositive = mosPct !== null && mosPct >= 0;
  const mosBadge = mosPct !== null ? `MoS ${formatPdfPercent(mosPct, 1)}` : 'MoS -';
  const mosPillBg =
    mosPct === null ? COLORS.track : mosPositive ? COLORS.emeraldLight : COLORS.roseLight;
  const mosPillTxt =
    mosPct === null ? COLORS.inkMuted : mosPositive ? COLORS.emeraldDark : COLORS.roseDark;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.4);
  const pillW = doc.getTextWidth(mosBadge) + 3.6;
  drawPill(doc, x + w - 3.5 - pillW, y + 2.8, mosBadge, mosPillBg, mosPillTxt, {
    fontSize: 5.4,
    padX: 1.8,
    h: 4.1,
  });

  // Row 1: BEP Kas (EBITDA = 0)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.1);
  doc.setTextColor(...COLORS.inkSub);
  doc.text('BEP Kas (EBITDA=0)', x + 3.5, y + 11.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(layout.kasFitted.fontSize);
  doc.setTextColor(...COLORS.emeraldDark);
  layout.kasFitted.lines.forEach((line, idx) => {
    doc.text(line, x + w - 3.5, y + 11.2 + idx * 2.6, { align: 'right' });
  });

  const dividerY = y + 12.8 + layout.kasExtraH;
  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.2);
  doc.line(x + 3.5, dividerY, x + w - 3.5, dividerY);

  // Row 2: BEP Laba Usaha (EBIT = 0)
  const row2Y = y + 16.0 + layout.kasExtraH;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.1);
  doc.setTextColor(...COLORS.inkSub);
  doc.text('BEP Laba (EBIT=0)', x + 3.5, row2Y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(layout.ebitFitted.fontSize);
  doc.setTextColor(...COLORS.ink);
  layout.ebitFitted.lines.forEach((line, idx) => {
    doc.text(line, x + w - 3.5, row2Y + idx * 2.6, { align: 'right' });
  });

  // Bottom highlight strip (Unit BEP if unit_price mode, else Average Planned Revenue)
  const stripY = y + h - layout.stripH - 2.0;
  doc.setFillColor(...COLORS.blueLight);
  doc.roundedRect(x + 3.5, stripY, w - 7, layout.stripH, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(layout.stripFitted.fontSize);
  doc.setTextColor(...COLORS.blue);
  layout.stripFitted.lines.forEach((line, idx) => {
    doc.text(line, x + 5.2, stripY + 3.2 + idx * layout.stripLineH);
  });
}

function drawDonutChartVector(
  doc: jsPDF,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  slices: Array<{ sharePct: number; color: Rgb }>,
  centerTop: string,
  centerBottom: string,
): void {
  if (slices.length === 0) {
    doc.setFillColor(...COLORS.track);
    doc.circle(cx, cy, outerR, 'F');
    doc.setFillColor(...COLORS.white);
    doc.circle(cx, cy, innerR, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text('Belum ada', cx, cy + 1, { align: 'center' });
    return;
  }

  const totalPct = slices.reduce((s, item) => s + Math.max(0, item.sharePct), 0) || 100;
  let currentAngle = -Math.PI / 2; // Start at 12 o'clock

  slices.forEach((slice) => {
    const sweep = (Math.max(0, slice.sharePct) / totalPct) * Math.PI * 2;
    if (sweep <= 0.001) return;

    const steps = Math.max(2, Math.ceil((sweep / (Math.PI * 2)) * 90));
    doc.setFillColor(...slice.color);
    for (let i = 0; i < steps; i++) {
      const a1 = currentAngle + (sweep * i) / steps;
      const a2 = currentAngle + (sweep * (i + 1)) / steps;
      const x1 = cx + Math.cos(a1) * outerR;
      const y1 = cy + Math.sin(a1) * outerR;
      const x2 = cx + Math.cos(a2) * outerR;
      const y2 = cy + Math.sin(a2) * outerR;
      doc.triangle(cx, cy, x1, y1, x2, y2, 'F');
    }
    currentAngle += sweep;
  });

  // White separators between slices
  if (slices.length > 1) {
    currentAngle = -Math.PI / 2;
    doc.setDrawColor(...COLORS.white);
    doc.setLineWidth(0.5);
    slices.forEach((slice) => {
      const sweep = (Math.max(0, slice.sharePct) / totalPct) * Math.PI * 2;
      if (sweep <= 0.001) return;
      doc.line(
        cx + Math.cos(currentAngle) * innerR,
        cy + Math.sin(currentAngle) * innerR,
        cx + Math.cos(currentAngle) * outerR,
        cy + Math.sin(currentAngle) * outerR,
      );
      currentAngle += sweep;
    });
  }

  // Subtle outer halo & crisp inner hole ring
  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, outerR + 0.5, 'S');

  // Hollow inner circle
  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.35);
  doc.circle(cx, cy, innerR, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(sanitizePdfText(centerTop), cx, cy - 0.3, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(sanitizePdfText(centerBottom), cx, cy + 3.2, { align: 'center' });
}

function prepareDriverDonutCardLayout(
  doc: jsPDF,
  drivers: DriverShareItem[],
  w: number,
  compact = false,
) {
  const top = drivers.slice(0, 3);
  const rest = drivers.slice(3);
  const grouped: Array<{ name: string; amount: number; sharePct: number; color: Rgb; nameLines: string[] }> = top.map(
    (d, i) => ({
      name: d.name,
      amount: d.amount,
      sharePct: d.sharePct,
      color: SLICE_PALETTE[i % SLICE_PALETTE.length],
      nameLines: [],
    }),
  );
  if (rest.length > 0) {
    grouped.push({
      name: `Lainnya (${rest.length})`,
      amount: rest.reduce((s, r) => s + r.amount, 0),
      sharePct: rest.reduce((s, r) => s + r.sharePct, 0),
      color: SLICE_PALETTE[5],
      nameLines: [],
    });
  }

  doc.setFont('helvetica', 'normal');
  const fontSize = compact ? 5.3 : 5.7;
  const lineH = compact ? 2.1 : 2.35;
  const itemExtra = compact ? 2.8 : 3.2;
  doc.setFontSize(fontSize);
  const labelMaxW = Math.max(20, w - 17);
  let totalLegendH = 0;
  grouped.forEach((item) => {
    item.nameLines = wrapFullLines(doc, item.name, labelMaxW);
    totalLegendH += item.nameLines.length * lineH + itemExtra;
  });

  const legendStartOffset = compact ? 28.2 : 33.0;
  const baseMinH = compact ? 50 : 57;
  const minHeight = grouped.length === 0 ? baseMinH : Math.max(baseMinH, legendStartOffset + totalLegendH + 1.2);
  return { grouped, minHeight, fontSize, lineH, itemExtra, legendStartOffset };
}

function drawDriverDonutCard(
  doc: jsPDF,
  title: string,
  subtitle: string,
  drivers: DriverShareItem[],
  general: GeneralParams,
  accentColor: Rgb,
  x: number,
  y: number,
  w: number,
  h: number,
  compact = false,
): void {
  const { grouped, fontSize, lineH, itemExtra, legendStartOffset } = prepareDriverDonutCardLayout(
    doc,
    drivers,
    w,
    compact,
  );
  drawCard(doc, x, y, w, h, { radius: 3, topAccent: accentColor });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 7.9 : 8.2);
  doc.setTextColor(...COLORS.ink);
  doc.text(title, x + 4, y + (compact ? 5.8 : 6.3));

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compact ? 5.8 : 6.1);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(subtitle, x + 4, y + (compact ? 9.1 : 9.9));

  const totalAmount = drivers.reduce((s, d) => s + d.amount, 0);
  const cx = x + w / 2;
  const cy = y + (compact ? 17.5 : 19.8);
  drawDonutChartVector(
    doc,
    cx,
    cy,
    compact ? 7.6 : 9.2,
    compact ? 4.3 : 5.2,
    grouped.map((g) => ({ sharePct: g.sharePct, color: g.color })),
    drivers.length > 0 ? `${drivers.length} Item` : '0',
    drivers.length > 0 ? formatPdfMoney(totalAmount, general, { compact: true }) : 'Kosong',
  );

  // Legend rows at bottom half
  let rowY = y + legendStartOffset - 0.4;
  if (grouped.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text('Belum ada komponen tercatat.', x + w / 2, y + (compact ? 38 : 43), { align: 'center' });
    return;
  }

  grouped.forEach((item) => {
    doc.setFillColor(...item.color);
    doc.roundedRect(x + 4, rowY - 2.0, 2.1, 2.1, 0.5, 0.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 5.5 : 5.9);
    doc.setTextColor(...COLORS.ink);
    const pctText = `${item.sharePct.toFixed(0)}%`;
    doc.text(pctText, x + w - 4, rowY, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(...COLORS.inkSub);
    item.nameLines.forEach((line, lIdx) => {
      doc.text(line, x + 7.2, rowY + lIdx * lineH);
    });

    const amountY = rowY + (item.nameLines.length - 1) * lineH + (compact ? 2.1 : 2.4);
    doc.setFontSize(compact ? 5.0 : 5.3);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(formatPdfMoney(item.amount, general, { compact: true }), x + 7.2, amountY);

    rowY += item.nameLines.length * lineH + itemExtra;
  });
}

function drawScenarioNpvMiniChart(
  doc: jsPDF,
  state: ProjectState,
  scenarios: ReturnType<typeof computeExecutiveMetrics>['scenarios'],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  doc.setFillColor(...COLORS.bgCanvas);
  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, w, h, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...COLORS.ink);
  doc.text('Grafik Sensitivitas NPV', x + 3.5, y + 5);

  const npvs = scenarios.map((s) => s.result.npv);
  const scale = computeNiceAxisScale(Math.min(...npvs), Math.max(...npvs), 3);
  const valRange = scale.max - scale.min || 1;

  const plotX = x + 16.5;
  const plotY = y + 9.2;
  const plotW = w - 20;
  const plotH = h - 16.5;
  const valueToY = (v: number): number => plotY + plotH - ((v - scale.min) / valRange) * plotH;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.4);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.32);
    } else {
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.18);
    }
    doc.line(plotX, ty, plotX + plotW, ty);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(formatPdfMoney(tick, state.general, { compact: true }), plotX - 1.2, ty + 0.8, {
      align: 'right',
    });
  }

  const zeroY = valueToY(0);
  const barColors: Record<string, Rgb> = {
    pessimistic: COLORS.rose,
    moderate: COLORS.blue,
    optimistic: COLORS.emeraldBright,
  };
  const slotW = plotW / Math.max(1, scenarios.length);
  const barW = Math.min(11, slotW * 0.56);

  scenarios.forEach(({ config, result: sRes }, idx) => {
    const cx = plotX + (idx + 0.5) * slotW;
    const bx = cx - barW / 2;
    const valY = valueToY(sRes.npv);
    const rectTop = Math.min(valY, zeroY);
    const rectH = Math.max(0.8, Math.abs(zeroY - valY));

    doc.setFillColor(...(barColors[config.key] ?? COLORS.blue));
    doc.roundedRect(bx, rectTop, barW, rectH, 1, 1, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(...COLORS.ink);
    const valStr = formatPdfMoney(sRes.npv, state.general, { compact: true });
    const ly = sRes.npv >= 0 ? Math.max(plotY - 1, rectTop - 1.2) : Math.min(plotY + plotH + 2.4, rectTop + rectH + 2.6);
    doc.text(valStr, cx, ly, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.9);
    doc.setTextColor(...COLORS.inkSub);
    doc.text(config.label, cx, y + h - 2.2, { align: 'center' });
  });
}

function buildAutoWatchpoints(
  state: ProjectState,
  result: FeasibilityResult,
  operatingRatioPct: number,
  irrSpreadPct: number | null,
): Array<{ level: RiskLevel; title: string; mitigation: string }> {
  const list: Array<{ level: RiskLevel; title: string; mitigation: string }> = [];

  if (!result.overallFeasible) {
    list.push({
      level: 'Tinggi',
      title: 'Kriteria Kelayakan Belum Terpenuhi',
      mitigation: 'Evaluasi efisiensi CapEx awal, naikkan harga/volume penjualan, atau tunda investasi bertahap.',
    });
  }
  if (operatingRatioPct > 75) {
    list.push({
      level: 'Tinggi',
      title: `Rasio Biaya Ops Tinggi (${operatingRatioPct.toFixed(0)}%)`,
      mitigation: 'Kunci kontrak pemasok jangka panjang dan otomatisasi proses untuk menjaga margin laba.',
    });
  } else {
    list.push({
      level: 'Sedang',
      title: 'Fluktuasi Pendapatan & Permintaan Pasar',
      mitigation: 'Diversifikasi kanal penjualan dan siapkan cadangan kas operasional minimal 3-6 bulan.',
    });
  }
  if (irrSpreadPct !== null && irrSpreadPct < 5) {
    list.push({
      level: 'Sedang',
      title: 'Margin IRR Tipis di Atas WACC',
      mitigation: 'Amankan pendanaan berbunga tetap agar kenaikan suku bunga tidak menekan kelayakan.',
    });
  } else {
    list.push({
      level: 'Rendah',
      title: 'Disiplin Jadwal Proyek & Pengendalian Biaya',
      mitigation: 'Lakukan tinjauan realisasi anggaran vs proyeksi secara kuartalan.',
    });
  }
  return list;
}

function formatSwitchingHeadline(
  sw: Pick<SwitchingValueItem, 'key' | 'status' | 'deltaPct' | 'thresholdValuePct'> | undefined,
): string {
  if (!sw || sw.status === 'not_applicable') return 'N/A';
  if (sw.status === 'never_feasible') return 'Di luar uji';
  if (sw.status === 'always_feasible') {
    if (sw.key === 'revenue') return '-100,0%';
    if (sw.key === 'wacc') return '> 300,0%';
    return '> +400,0%';
  }
  if (sw.key === 'wacc' && sw.thresholdValuePct !== null) {
    return formatPdfPercent(sw.thresholdValuePct, 1);
  }
  if (sw.deltaPct !== null) {
    return `${sw.deltaPct >= 0 ? '+' : ''}${formatPdfPercent(sw.deltaPct, 1)}`;
  }
  return '-';
}

function isSwitchingSafe(sw: SwitchingValueItem | undefined): boolean {
  const npvCrit = sw?.criteria.npv;
  if (!npvCrit || npvCrit.status === 'not_applicable') return false;
  if (npvCrit.status === 'always_feasible') return true;
  return npvCrit.isSafeBuffer;
}

function prepareSafetyThresholdLayout(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  bepReport: BreakEvenAndSwitchingReport,
  w: number,
) {
  const g = state.general;
  const swRev = bepReport.switchingValues.find((s) => s.key === 'revenue');
  const swWacc = bepReport.switchingValues.find((s) => s.key === 'wacc');
  const swOpex = bepReport.switchingValues.find((s) => s.key === 'opex');
  const swCapex = bepReport.switchingValues.find((s) => s.key === 'capex');

  const npvRev = swRev ? { key: swRev.key, ...swRev.criteria.npv } : undefined;
  const npvWacc = swWacc ? { key: swWacc.key, ...swWacc.criteria.npv } : undefined;
  const npvOpex = swOpex ? { key: swOpex.key, ...swOpex.criteria.npv } : undefined;
  const npvCapex = swCapex ? { key: swCapex.key, ...swCapex.criteria.npv } : undefined;

  const revSafe = isSwitchingSafe(swRev);
  const waccSafe = isSwitchingSafe(swWacc);
  const useCapexMain = npvOpex?.status === 'not_applicable' && swCapex && npvCapex?.status !== 'not_applicable';
  const costMain = useCapexMain ? swCapex : swOpex;
  const costNpv = useCapexMain ? npvCapex : npvOpex;
  const costSafe = isSwitchingSafe(costMain);

  const mosKas = bepReport.avgMarginOfSafetyEbitdaPct;
  const mosKasSafe = mosKas !== null && mosKas >= 0;

  const waccSub =
    npvWacc?.status === 'found' && npvWacc.deltaPct !== null
      ? npvWacc.deltaPct >= 0
        ? `Ruang aman +${npvWacc.deltaPct.toFixed(1).replace('.', ',')}% vs ${formatPdfPercent(g.discountRate, 1)}`
        : `Perlu WACC <= ${formatPdfPercent(npvWacc.thresholdValuePct, 1)}`
      : `Basis WACC saat ini ${formatPdfPercent(g.discountRate, 1)}`;

  const costSub = useCapexMain
    ? 'Tidak ada OpEx tetap'
    : swCapex && npvCapex?.status !== 'not_applicable'
      ? `Batas CapEx: ${formatSwitchingHeadline(npvCapex)}`
      : 'Ambang batas NPV = 0';

  const rawBoxes = [
    {
      label: 'Toleransi Pendapatan',
      val: formatSwitchingHeadline(npvRev),
      mid: 'Kriteria batas: NPV = 0',
      sub:
        npvRev?.status === 'found' && npvRev.deltaPct !== null && npvRev.deltaPct < 0
          ? `Aman turun s.d. ${Math.abs(npvRev.deltaPct).toFixed(1).replace('.', ',')}%`
          : npvRev?.status === 'always_feasible'
            ? 'Tetap layak walau omzet -100%'
            : 'Perlu kenaikan pendapatan',
      accent: revSafe ? COLORS.emeraldDark : COLORS.roseDark,
      bg: revSafe ? COLORS.emeraldLight : COLORS.roseLight,
    },
    {
      label: 'Batas Maksimal WACC',
      val: formatSwitchingHeadline(npvWacc),
      mid: `Basis WACC: ${formatPdfPercent(g.discountRate, 1)}`,
      sub: waccSub,
      accent: waccSafe ? COLORS.blue : COLORS.roseDark,
      bg: waccSafe ? COLORS.blueLight : COLORS.roseLight,
    },
    {
      label: useCapexMain ? 'Batas Kenaikan CapEx' : 'Batas Kenaikan Biaya Ops',
      val: formatSwitchingHeadline(costNpv),
      mid: 'Kriteria batas: NPV = 0',
      sub: costSub,
      accent: costSafe ? COLORS.amber : COLORS.roseDark,
      bg: costSafe ? COLORS.amberLight : COLORS.roseLight,
    },
    {
      label: 'Margin of Safety (Kas)',
      val: formatPdfPercent(mosKas, 1),
      mid: `MoS Laba (EBIT): ${formatPdfPercent(bepReport.avgMarginOfSafetyEbitPct, 1)}`,
      sub: mosKasSafe ? 'Bantalan di atas BEP kas' : 'Pendapatan di bawah BEP kas',
      accent: mosKasSafe ? COLORS.purple : COLORS.roseDark,
      bg: mosKasSafe ? COLORS.purpleLight : COLORS.roseLight,
    },
  ];

  const gap = 2.4;
  const boxW = (w - 9 - gap * 3) / 4;

  const boxes = rawBoxes.map((b) => {
    doc.setFont('helvetica', 'bold');
    const labelFitted = fitOrWrapText(doc, b.label, boxW - 5, 5.1, 4.4);
    const valFitted = fitOrWrapText(doc, b.val, boxW - 4, 8.6, 6.4);
    const midFitted = fitOrWrapText(doc, b.mid, boxW - 3.5, 4.5, 4.2);
    doc.setFont('helvetica', 'normal');
    const subFitted = fitOrWrapText(doc, b.sub, boxW - 4, 4.7, 4.3);

    const pillH = Math.max(3.4, labelFitted.lines.length * 2.1 + 1.3);
    const neededBoxH =
      1.5 +
      pillH +
      1.6 +
      valFitted.lines.length * 3.1 +
      0.8 +
      midFitted.lines.length * 2.1 +
      0.6 +
      subFitted.lines.length * 2.1 +
      1.2;

    return { ...b, labelFitted, valFitted, midFitted, subFitted, pillH, neededBoxH };
  });

  const boxH = Math.max(17, ...boxes.map((b) => b.neededBoxH));
  const minHeight = Math.max(26.5, boxH + 9.4);

  return { boxes, boxW, boxH, gap, minHeight };
}

function drawSafetyThresholdCard(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  bepReport: BreakEvenAndSwitchingReport,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const layout = prepareSafetyThresholdLayout(doc, state, result, bepReport, w);
  drawCard(doc, x, y, w, h, {
    radius: 2.8,
    topAccent: result.overallFeasible ? COLORS.emeraldBright : COLORS.amberBright,
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.ink);
  doc.text('Batas Aman Proyek (Switching Value NPV & MoS)', x + 4.5, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text('Toleransi deviasi hingga ambang batas NPV = 0', x + w - 4.5, y + 5.2, {
    align: 'right',
  });

  const boxY = y + 7.4;
  const boxH = h - 9.2;

  layout.boxes.forEach((b, idx) => {
    const bx = x + 4.5 + idx * (layout.boxW + layout.gap);
    drawCard(doc, bx, boxY, layout.boxW, boxH, { radius: 2, border: COLORS.borderSoft });

    doc.setFillColor(...b.bg);
    doc.roundedRect(bx + 2, boxY + 1.5, layout.boxW - 4, b.pillH, 0.8, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(b.labelFitted.fontSize);
    doc.setTextColor(...b.accent);
    b.labelFitted.lines.forEach((line, lIdx) => {
      doc.text(line, bx + layout.boxW / 2, boxY + 3.8 + lIdx * 2.1, { align: 'center' });
    });

    const valY = boxY + 1.5 + b.pillH + 3.4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(b.valFitted.fontSize);
    doc.setTextColor(...COLORS.ink);
    b.valFitted.lines.forEach((line, lIdx) => {
      doc.text(line, bx + layout.boxW / 2, valY + lIdx * 3.1, { align: 'center' });
    });

    const midY = valY + (b.valFitted.lines.length - 1) * 3.1 + 3.3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(b.midFitted.fontSize);
    doc.setTextColor(...COLORS.inkSub);
    b.midFitted.lines.forEach((line, lIdx) => {
      doc.text(line, bx + layout.boxW / 2, midY + lIdx * 2.1, { align: 'center' });
    });

    const subY = midY + (b.midFitted.lines.length - 1) * 2.1 + 2.8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(b.subFitted.fontSize);
    doc.setTextColor(...COLORS.inkMuted);
    b.subFitted.lines.forEach((line, lIdx) => {
      doc.text(line, bx + layout.boxW / 2, subY + lIdx * 2.1, { align: 'center' });
    });
  });
}

export function buildInfographicPdfDocument(
  state: ProjectState,
  result: FeasibilityResult,
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const metrics = computeExecutiveMetrics(state, result);
  const ratiosReport = computeAnnualFinancialRatios(state, result);
  const bepReport = computeBreakEvenAndSwitching(state, result);
  const g = state.general;
  const projectTitle = sanitizePdfText(g.projectName.trim() || 'Proyek Investasi Tanpa Nama');
  const displayCurrency = normalizeCurrencyCode(g.displayCurrency);
  const unitModalLabel = displayCurrency === 'IDR' ? 'Rp 1' : `1 ${displayCurrency}`;
  const heroBg: Rgb = result.overallFeasible ? [6, 78, 59] : [136, 19, 55];
  const heroAccent: Rgb = result.overallFeasible ? COLORS.emeraldBright : COLORS.rose;

  // ============================================================================
  // HALAMAN 1: INFOGRAFIS RINGKASAN EKSEKUTIF & KINERJA KEUANGAN
  // ============================================================================
  drawCanvasBackground(doc, heroBg);

  // 0. CORPORATE PARTNER LOGO STRIP (y = 7.5..18)
  drawPdfCorporateLogoBar(doc, MARGIN_X, 7.5, CONTENT_W, {
    rightBadgeText: 'INFOGRAFIS KELAYAKAN',
    rightBadgeFill: heroBg,
  });

  // 1. HERO BANNER (dynamic height based on wrapped title/period)
  const heroX = MARGIN_X;
  const heroY = 20.5;
  const heroW = CONTENT_W;
  const verdictBoxW = 54;
  const verdictBoxH = 20;
  const verdictBoxX = heroX + heroW - verdictBoxW - 5;
  const heroLeftMaxW = verdictBoxX - heroX - 9;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  const heroPillLabel = 'INFOGRAFIS STUDI KELAYAKAN';
  const heroPillWEst = doc.getTextWidth(heroPillLabel) + 5;
  const periodStr = sanitizePdfText(
    `Periode ${g.baseYear}-${g.baseYear + g.duration} (${g.duration} Thn) | Mata Uang: ${CURRENCY_META[displayCurrency].code}`,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  const besidePillMaxW = heroLeftMaxW - heroPillWEst - 4;
  const periodFitsBeside = doc.getTextWidth(periodStr) <= besidePillMaxW;
  const periodLines = periodFitsBeside ? [periodStr] : wrapFullLines(doc, periodStr, heroLeftMaxW);

  doc.setFont('helvetica', 'bold');
  let titleFontSize = 14.5;
  doc.setFontSize(titleFontSize);
  let titleLines = wrapFullLines(doc, projectTitle, heroLeftMaxW);
  if (titleLines.length > 2) {
    titleFontSize = 12.2;
    doc.setFontSize(titleFontSize);
    titleLines = wrapFullLines(doc, projectTitle, heroLeftMaxW);
  }
  const titleLineH = titleFontSize >= 14 ? 5.6 : 4.8;
  const titleStartOffset = periodFitsBeside ? 14.2 : 11.2 + periodLines.length * 3.0 + 1.8;
  const heroTopH = Math.max(23.6, titleStartOffset + titleLines.length * titleLineH + 1.2);
  const heroH = heroTopH + 13.0;

  // Soft elevation shadow under hero banner
  doc.setFillColor(218, 224, 234);
  doc.roundedRect(heroX + 0.5, heroY + 0.7, heroW, heroH, 3.8, 3.8, 'F');

  doc.setFillColor(...heroBg);
  doc.roundedRect(heroX, heroY, heroW, heroH, 3.8, 3.8, 'F');

  // Subtle decorative concentric geometric rings & horizontal hairline divider
  doc.setFillColor(...heroAccent);
  doc.circle(heroX + heroW - 18, heroY + 12, 11.5, 'F');
  doc.setFillColor(...heroBg);
  doc.circle(heroX + heroW - 18, heroY + 12, 8.2, 'F');
  doc.setFillColor(...heroAccent);
  doc.circle(heroX + heroW - 18, heroY + 12, 4.8, 'F');
  doc.setFillColor(...heroBg);
  doc.circle(heroX + heroW - 18, heroY + 12, 2.5, 'F');
  doc.setDrawColor(...heroAccent);
  doc.setLineWidth(0.28);
  doc.line(heroX + 5, heroY + heroTopH + 0.5, heroX + heroW - 5, heroY + heroTopH + 0.5);

  // Top Pill & Period
  const heroPillW = drawPill(
    doc,
    heroX + 5,
    heroY + 3.8,
    heroPillLabel,
    heroAccent,
    COLORS.white,
    { fontSize: 6.2, padX: 2.5, h: 4.3 },
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(226, 232, 240);
  if (periodFitsBeside) {
    doc.text(periodStr, heroX + 5 + heroPillW + 3, heroY + 6.9);
  } else {
    periodLines.forEach((line, idx) => {
      doc.text(line, heroX + 5, heroY + 11.0 + idx * 3.0);
    });
  }

  // Project Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleFontSize);
  doc.setTextColor(...COLORS.white);
  titleLines.forEach((line, idx) => {
    doc.text(line, heroX + 5, heroY + titleStartOffset + idx * titleLineH);
  });

  // Verdict Pill Box on Right Side of Hero
  const verdictBoxY = heroY + 3.8;
  doc.setFillColor(...COLORS.white);
  doc.roundedRect(verdictBoxX, verdictBoxY, verdictBoxW, verdictBoxH, 2.8, 2.8, 'F');

  if (result.overallFeasible) {
    drawCheckIcon(doc, verdictBoxX + 7.5, verdictBoxY + 7.2, 3.8, COLORS.emerald);
  } else {
    drawAlertIcon(doc, verdictBoxX + 7.5, verdictBoxY + 7.2, 3.8, COLORS.rose);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...(result.overallFeasible ? COLORS.emeraldDark : COLORS.roseDark));
  doc.text(
    result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK',
    verdictBoxX + 14,
    verdictBoxY + 7.2,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.setTextColor(...COLORS.inkSub);
  doc.text(
    `${metrics.feasibleCriteriaCount}/4 Kriteria Terpenuhi`,
    verdictBoxX + 14,
    verdictBoxY + 11.4,
  );

  // 4 mini criteria status chips inside verdict box
  const criteriaDots = [
    { label: 'NPV', ok: result.isNpvFeasible },
    { label: 'IRR', ok: result.isIrrFeasible },
    { label: 'PB', ok: result.isPaybackFeasible },
    { label: 'PI', ok: result.isPiFeasible },
  ];
  criteriaDots.forEach((c, idx) => {
    const cx = verdictBoxX + 4 + idx * 12;
    const cy = verdictBoxY + 14.3;
    doc.setFillColor(...(c.ok ? COLORS.emeraldLight : COLORS.roseLight));
    doc.roundedRect(cx, cy, 10.6, 4.1, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(...(c.ok ? COLORS.emeraldDark : COLORS.roseDark));
    doc.text(c.label, cx + 5.3, cy + 2.8, { align: 'center' });
  });

  // Hero Bottom Strip (4 Key Parameter Chips with subtle colored left accent)
  const heroChips: Array<{ label: string; val: string; accent: Rgb }> = [
    { label: 'Total Investasi', val: formatPdfMoney(result.totalInvestmentNominal, g, { compact: true }), accent: COLORS.amberBright },
    { label: 'WACC / Diskonto', val: formatPdfPercent(g.discountRate, 1), accent: COLORS.blue },
    { label: 'Tarif Pajak', val: formatPdfPercent(g.taxRate, 1), accent: COLORS.purple },
    { label: 'Total Pendapatan', val: formatPdfMoney(result.totalRevenueNominal, g, { compact: true }), accent: COLORS.emeraldBright },
  ];
  const chipW = (heroW - 10 - 9) / 4;
  heroChips.forEach((chip, idx) => {
    const cx = heroX + 5 + idx * (chipW + 3);
    const cy = heroY + heroTopH + 2.0;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(cx, cy, chipW, 8.9, 1.8, 1.8, 'F');
    doc.setFillColor(...chip.accent);
    doc.roundedRect(cx + 0.9, cy + 1.6, 1.0, 5.7, 0.5, 0.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.7);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(chip.label, cx + 3.4, cy + 3.4);
    doc.setFont('helvetica', 'bold');
    const chipValFitted = fitOrWrapText(doc, chip.val, chipW - 5.8, 7.6, 5.4);
    doc.setFontSize(chipValFitted.fontSize);
    doc.setTextColor(...COLORS.ink);
    doc.text(chipValFitted.lines[0], cx + 3.4, cy + 7.2);
  });

  // 2. FOUR KPI SPOTLIGHT CARDS
  let page1CursorY = heroY + heroH + 2.4;
  const kpiGap = 3;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;

  const kpiCards = [
    {
      title: 'NET PRESENT VALUE',
      value: formatPdfMoney(result.npv, g, { compact: true }),
      fullVal: formatPdfMoney(result.npv, g),
      sub: 'Nilai tambah bersih saat ini',
      ok: result.isNpvFeasible,
      badge: result.isNpvFeasible ? 'NPV > 0 (LAYAK)' : 'NPV <= 0 (RUGI)',
      accent: COLORS.blue,
      pillFill: result.isNpvFeasible ? COLORS.blueLight : COLORS.roseLight,
      pillText: result.isNpvFeasible ? COLORS.blue : COLORS.roseDark,
    },
    {
      title: 'INTERNAL RATE (IRR)',
      value: formatPdfPercent(result.irr.value, 1),
      fullVal:
        metrics.irrSpreadPct !== null
          ? `${metrics.irrSpreadPct >= 0 ? '+' : ''}${metrics.irrSpreadPct.toFixed(1).replace('.', ',')}% vs WACC`
          : 'Tidak konvergen',
      sub: `Batas minimum WACC ${formatPdfPercent(g.discountRate, 1)}`,
      ok: result.isIrrFeasible,
      badge: result.isIrrFeasible ? 'DI ATAS WACC' : 'DI BAWAH WACC',
      accent: COLORS.purple,
      pillFill: result.isIrrFeasible ? COLORS.purpleLight : COLORS.roseLight,
      pillText: result.isIrrFeasible ? COLORS.purple : COLORS.roseDark,
    },
    {
      title: 'PAYBACK PERIOD',
      value: sanitizePdfText(result.simplePayback.formatted),
      fullVal: `Terdiskonto: ${sanitizePdfText(result.discountedPayback.formatted)}`,
      sub: `Horizon proyek ${g.duration} tahun`,
      ok: result.isPaybackFeasible,
      badge: result.isPaybackFeasible ? 'TERCAPAI' : 'MELEWATI',
      accent: COLORS.amberBright,
      pillFill: result.isPaybackFeasible ? COLORS.amberLight : COLORS.roseLight,
      pillText: result.isPaybackFeasible ? COLORS.amber : COLORS.roseDark,
    },
    {
      title: 'PROFITABILITY INDEX',
      value: formatPdfIndex(result.pi, 2),
      fullVal:
        result.pi !== null
          ? `${unitModalLabel} modal -> ${displayCurrency === 'IDR' ? 'Rp ' : `${displayCurrency} `}${result.pi.toFixed(2).replace('.', ',')} PV`
          : 'N/A',
      sub: 'Rasio nilai kini arus kas',
      ok: result.isPiFeasible,
      badge: result.isPiFeasible ? 'PI > 1,00x' : 'PI <= 1,00x',
      accent: COLORS.emeraldBright,
      pillFill: result.isPiFeasible ? COLORS.emeraldLight : COLORS.roseLight,
      pillText: result.isPiFeasible ? COLORS.emeraldDark : COLORS.roseDark,
    },
  ];

  const kpiInnerW = kpiW - 6.8;
  const preparedKpis = kpiCards.map((card) => {
    doc.setFont('helvetica', 'bold');
    const valFitted = fitOrWrapText(doc, card.value, kpiInnerW, 13.0, 8.2);
    const fullFitted = fitOrWrapText(doc, card.fullVal, kpiInnerW, 6.0, 5.1);
    doc.setFont('helvetica', 'normal');
    const subFitted = fitOrWrapText(doc, card.sub, kpiInnerW, 5.5, 4.9);

    const valH = valFitted.lines.length * 4.7;
    const fullH = fullFitted.lines.length * 2.6;
    const subH = subFitted.lines.length * 2.4;
    const neededH = 9.0 + valH + 1.2 + fullH + 0.8 + subH + 7.2;

    return { card, valFitted, fullFitted, subFitted, neededH };
  });

  const kpiH = Math.max(31.0, ...preparedKpis.map((k) => k.neededH));
  const kpiY = page1CursorY;

  preparedKpis.forEach(({ card, valFitted, fullFitted, subFitted }, idx) => {
    const cx = MARGIN_X + idx * (kpiW + kpiGap);
    drawCard(doc, cx, kpiY, kpiW, kpiH, { radius: 2.8, topAccent: card.accent });

    doc.setFillColor(...card.accent);
    doc.circle(cx + 4.3, kpiY + 5.5, 0.85, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(card.title, cx + 6.2, kpiY + 6.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valFitted.fontSize);
    doc.setTextColor(...COLORS.ink);
    valFitted.lines.forEach((line, lIdx) => {
      doc.text(line, cx + 3.5, kpiY + 13.4 + lIdx * 4.7);
    });

    const fullY = kpiY + 13.4 + (valFitted.lines.length - 1) * 4.7 + 4.4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fullFitted.fontSize);
    doc.setTextColor(...COLORS.inkSub);
    fullFitted.lines.forEach((line, lIdx) => {
      doc.text(line, cx + 3.5, fullY + lIdx * 2.6);
    });

    const subY = fullY + (fullFitted.lines.length - 1) * 2.6 + 3.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(subFitted.fontSize);
    doc.setTextColor(...COLORS.inkMuted);
    subFitted.lines.forEach((line, lIdx) => {
      doc.text(line, cx + 3.5, subY + lIdx * 2.4);
    });

    drawPill(doc, cx + 3.5, kpiY + kpiH - 6.4, card.badge, card.pillFill, card.pillText, {
      fontSize: 5.6,
      padX: 2.2,
      h: 4.2,
    });
  });

  // 3. KESIMPULAN EKSEKUTIF & 4 PULSE RATIOS
  page1CursorY = kpiY + kpiH + 2.4;
  const conclY = page1CursorY;
  const conclLeftW = 113;
  const conclRightW = CONTENT_W - conclLeftW - 3;

  doc.setFont('helvetica', 'normal');
  let conclFontSize = 6.8;
  let conclLineH = 2.85;
  let conclLines = wrapFullLines(doc, result.conclusion, conclLeftW - 8);
  for (const candidateSize of [6.8, 6.2, 5.7, 5.2]) {
    doc.setFontSize(candidateSize);
    const wrapped = wrapFullLines(doc, result.conclusion, conclLeftW - 8);
    conclFontSize = candidateSize;
    conclLineH = Number((candidateSize * 0.42).toFixed(2));
    conclLines = wrapped;
    if (wrapped.length <= 6) break;
  }

  const peakRevText = metrics.peakRevenueYear
    ? `Puncak Pendapatan: Thn ${metrics.peakRevenueYear.yearIndex} (${formatPdfMoney(metrics.peakRevenueYear.amount, g, { compact: true })})`
    : 'Puncak Pendapatan: -';
  const peakCfText = metrics.peakNetCashFlowYear
    ? `Arus Kas Tertinggi: Thn ${metrics.peakNetCashFlowYear.yearIndex} (${formatPdfMoney(metrics.peakNetCashFlowYear.amount, g, { compact: true })})`
    : '';
  const peakCombined = `${peakRevText}${peakCfText ? `  |  ${peakCfText}` : ''}`;

  doc.setFont('helvetica', 'bold');
  const peakFitted = fitOrWrapText(doc, peakCombined, conclLeftW - 11, 6.0, 5.1);
  const peakBoxH = Math.max(5.4, peakFitted.lines.length * 2.4 + 2.6);
  const conclH = Math.max(29.5, 10.4 + conclLines.length * conclLineH + 1.8 + peakBoxH + 2.2);

  drawCard(doc, MARGIN_X, conclY, conclLeftW, conclH, { radius: 2.8 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.ink);
  doc.text('Kesimpulan Analisis Otomatis', MARGIN_X + 4, conclY + 5.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(conclFontSize);
  doc.setTextColor(...COLORS.inkSub);
  drawJustifiedLines(doc, conclLines, MARGIN_X + 4, conclY + 10.3, conclLeftW - 8, conclLineH);

  // Peak highlight chip inside bottom of conclusion card
  const peakBoxY = conclY + conclH - peakBoxH - 2.1;
  doc.setFillColor(...COLORS.bgCanvas);
  doc.roundedRect(MARGIN_X + 4, peakBoxY, conclLeftW - 8, peakBoxH, 1.4, 1.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(peakFitted.fontSize);
  doc.setTextColor(...COLORS.emeraldDark);
  peakFitted.lines.forEach((line, lIdx) => {
    doc.text(line, MARGIN_X + 6.0, peakBoxY + 3.4 + lIdx * 2.4);
  });

  // Right 2x2 Health Pulse Grid
  const pulseX = MARGIN_X + conclLeftW + 3;
  const pulseCellW = (conclRightW - 2.5) / 2;
  const pulseCellH = (conclH - 2.5) / 2;
  const pulseItems = [
    {
      label: 'Margin EBITDA',
      val: formatPdfPercent(metrics.avgEbitdaMarginPct, 1),
      color: COLORS.emerald,
      bg: COLORS.emeraldLight,
    },
    {
      label: 'Margin Laba Bersih',
      val: formatPdfPercent(metrics.avgNetMarginPct, 1),
      color: metrics.avgNetMarginPct >= 0 ? COLORS.blue : COLORS.roseDark,
      bg: metrics.avgNetMarginPct >= 0 ? COLORS.blueLight : COLORS.roseLight,
    },
    {
      label: 'ROI Kumulatif',
      val: formatPdfPercent(metrics.roiPct, 1),
      color: metrics.roiPct >= 0 ? COLORS.purple : COLORS.roseDark,
      bg: metrics.roiPct >= 0 ? COLORS.purpleLight : COLORS.roseLight,
    },
    {
      label: 'CAGR Pendapatan',
      val:
        metrics.revenueCagrPct !== null
          ? `${metrics.revenueCagrPct >= 0 ? '+' : ''}${formatPdfPercent(metrics.revenueCagrPct, 1)}`
          : '-',
      color: COLORS.amber,
      bg: COLORS.amberLight,
    },
  ];
  pulseItems.forEach((p, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const px = pulseX + col * (pulseCellW + 2.5);
    const py = conclY + row * (pulseCellH + 2.5);
    drawCard(doc, px, py, pulseCellW, pulseCellH, { radius: 2.2 });
    doc.setFillColor(...p.bg);
    doc.roundedRect(px + 2.5, py + 2.3, pulseCellW - 5, 4, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.6);
    doc.setTextColor(...p.color);
    doc.text(p.label, px + pulseCellW / 2, py + 5.1, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(...COLORS.ink);
    doc.text(p.val, px + pulseCellW / 2, py + Math.max(11.3, pulseCellH * 0.72), { align: 'center' });
  });

  // 4. PAYBACK TIMELINE METER & TARGET BEP OPERASIONAL
  page1CursorY = conclY + conclH + 2.4;
  const bepLayout = prepareOperationalBepLayout(doc, state, bepReport, conclRightW);
  const row4H = Math.max(25.5, bepLayout.minHeight);
  drawPaybackTimelineCard(
    doc,
    state,
    result,
    metrics.paybackHorizonRatioPct,
    metrics.remainingProductiveYears,
    MARGIN_X,
    page1CursorY,
    conclLeftW,
    row4H,
  );
  drawOperationalBepCard(
    doc,
    state,
    bepReport,
    MARGIN_X + conclLeftW + 3,
    page1CursorY,
    conclRightW,
    row4H,
  );

  // 5 & 6. TWO VECTOR CHARTS & AKUMULASI NOMINAL (always fit strictly on Page 1)
  page1CursorY += row4H + 2.2;
  const page1BottomLimit = PAGE_H - 14.5;
  const remainingPage1H = Math.max(82, page1BottomLimit - page1CursorY);

  const chartsY = page1CursorY;
  let summaryH = 53.5;
  let chartH = 64;

  if (remainingPage1H >= 117.5) {
    summaryH = 53.5;
    chartH = Math.min(64, remainingPage1H - summaryH - 2.5);
  } else {
    summaryH = Math.max(40, Math.round(remainingPage1H * 0.46));
    chartH = Math.max(40, remainingPage1H - summaryH - 2.2);
  }
  const summaryY = chartsY + chartH + (remainingPage1H >= 117.5 ? 2.5 : 2.2);

  const chartW = (CONTENT_W - 3) / 2;
  drawRevenueVsCostChart(doc, state, result, MARGIN_X, chartsY, chartW, chartH);
  drawCumulativeCurveChart(doc, state, result, MARGIN_X + chartW + 3, chartsY, chartW, chartH);

  // 6. AKUMULASI NOMINAL & PROPORSI KEUANGAN
  drawCard(doc, MARGIN_X, summaryY, CONTENT_W, summaryH, { radius: 3 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(`Rekap Nilai Nominal Selama ${g.duration} Tahun Proyeksi`, MARGIN_X + 4.5, summaryY + 5.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(
    'Perbandingan skala nominal antara modal awal, pendapatan kotor, beban operasional, pajak, dan keuntungan bersih',
    MARGIN_X + 4.5,
    summaryY + 9.8,
  );

  const totalTax = result.cashFlows.reduce((s, cf) => s + cf.tax, 0);
  const endingCumCf = result.cashFlows[result.cashFlows.length - 1]?.cumulativeCashFlow ?? 0;
  const revBase = Math.max(1, result.totalRevenueNominal);
  const summaryRows: Array<{ label: string; value: number; ratioLabel: string; color: Rgb }> = [
    {
      label: 'Total Investasi & Modal Kerja',
      value: result.totalInvestmentNominal,
      ratioLabel: `${((result.totalInvestmentNominal / revBase) * 100).toFixed(1).replace('.', ',')}% dari rev`,
      color: COLORS.amberBright,
    },
    {
      label: 'Total Pendapatan Kotor',
      value: result.totalRevenueNominal,
      ratioLabel: '100,0% basis',
      color: COLORS.emeraldBright,
    },
    {
      label: 'Total Biaya Operasional',
      value: result.totalOpexNominal,
      ratioLabel: `${metrics.operatingRatioPct.toFixed(1).replace('.', ',')}% rasio beban`,
      color: COLORS.purple,
    },
    {
      label: `Total Pajak Penghasilan (${formatPdfPercent(g.taxRate, 1)})`,
      value: totalTax,
      ratioLabel: `${((totalTax / revBase) * 100).toFixed(1).replace('.', ',')}% dari rev`,
      color: COLORS.inkMuted,
    },
    {
      label: 'Total Laba Bersih Kumulatif',
      value: result.totalNetProfitNominal,
      ratioLabel: `Arus Kas Akhir: ${formatPdfMoney(endingCumCf, g, { compact: true })}`,
      color: result.totalNetProfitNominal >= 0 ? COLORS.blue : COLORS.rose,
    },
  ];

  const maxRowAbs = Math.max(1, ...summaryRows.map((r) => Math.abs(r.value)));
  const rowStepSummary = (summaryH - 17) / summaryRows.length;
  let barRowY = summaryY + 15.2;
  summaryRows.forEach((row) => {
    doc.setFillColor(...row.color);
    doc.circle(MARGIN_X + 5.4, barRowY - 0.8, 0.9, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...COLORS.ink);
    doc.text(row.label, MARGIN_X + 7.4, barRowY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(row.ratioLabel, MARGIN_X + 128, barRowY, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...(row.value < 0 ? COLORS.roseDark : COLORS.ink));
    doc.text(formatPdfMoney(row.value, g), PAGE_W - MARGIN_X - 4.5, barRowY, { align: 'right' });

    const trackX = MARGIN_X + 4.5;
    const trackW = CONTENT_W - 9;
    doc.setFillColor(...COLORS.track);
    doc.roundedRect(trackX, barRowY + 1.3, trackW, 2.1, 0.9, 0.9, 'F');
    const fillW = Math.max(2, (Math.abs(row.value) / maxRowAbs) * trackW);
    doc.setFillColor(...row.color);
    doc.roundedRect(trackX, barRowY + 1.3, fillW, 2.1, 0.9, 0.9, 'F');

    barRowY += rowStepSummary;
  });

  // ============================================================================
  // HALAMAN 2: STRUKTUR KOMPONEN (DONUT), SKENARIO & MATRIKS RISIKO
  // ============================================================================
  doc.addPage();
  drawCanvasBackground(doc, COLORS.slateDark);

  // 0. CORPORATE PARTNER LOGO STRIP (y = 7.5..18)
  drawPdfCorporateLogoBar(doc, MARGIN_X, 7.5, CONTENT_W, {
    rightBadgeText: 'HALAMAN 2 | STRUKTUR & RISIKO',
    rightBadgeFill: COLORS.slateDark,
  });

  // 1. SLIM SECTION BANNER (dynamic height if projectTitle wraps)
  doc.setFont('helvetica', 'bold');
  let p2TitleFontSize = 10.5;
  doc.setFontSize(p2TitleFontSize);
  let p2TitleLines = wrapFullLines(doc, projectTitle, CONTENT_W - 52);
  if (p2TitleLines.length > 2) {
    p2TitleFontSize = 9.0;
    doc.setFontSize(p2TitleFontSize);
    p2TitleLines = wrapFullLines(doc, projectTitle, CONTENT_W - 52);
  }
  const p2BannerH = Math.max(12.5, 7.2 + p2TitleLines.length * 4.0 + 1.6);

  doc.setFillColor(...COLORS.slateDark);
  doc.roundedRect(MARGIN_X, 20, CONTENT_W, p2BannerH, 3, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(...COLORS.cyan);
  doc.text('BEDAH KOMPONEN, SKENARIO, RASIO TAHUNAN & PETA RISIKO', MARGIN_X + 5, 24.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(p2TitleFontSize);
  doc.setTextColor(...COLORS.white);
  p2TitleLines.forEach((line, idx) => {
    doc.text(line, MARGIN_X + 5, 29.7 + idx * 4.0);
  });

  drawPill(
    doc,
    PAGE_W - MARGIN_X - 38,
    23.8,
    result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK',
    result.overallFeasible ? COLORS.emerald : COLORS.rose,
    COLORS.white,
    { fontSize: 6.4, padX: 3.5, h: 4.8 },
  );

  // Prepare bottom-section content BEFORE drawing Page 2 cards so we know whether Page 2 top cards need compact spacing
  const lcfLabel = g.enableLossCarryForward ? 'Aktif (Kompensasi Rugi Fiskal)' : 'Nonaktif';
  const wcLabel = g.returnWorkingCapital ? 'Dikembalikan di akhir proyek' : 'Tidak dikembalikan';
  const revShareLabel = g.enableRevenueSharing
    ? `${formatPdfPercent(g.revenueSharingRate ?? 0, 1)} dari pendapatan`
    : 'Tidak ada';

  const noteSections: Array<{ label: string; body: string }> = [
    {
      label: 'Asumsi Bisnis & Ruang Lingkup',
      body:
        state.notes?.businessAssumptions?.trim() ||
        `Proyek ${projectTitle} dirancang dengan durasi ${g.duration} tahun, total belanja modal ${formatPdfMoney(result.totalInvestmentNominal, g, { compact: true })}, dan estimasi pendapatan ${formatPdfMoney(result.totalRevenueNominal, g, { compact: true })}.`,
    },
    {
      label: 'Target Pasar & Posisi Bisnis',
      body:
        state.notes?.targetMarket?.trim() ||
        'Segmen pasar utama sesuai lini pendapatan dan kapasitas operasional yang direncanakan.',
    },
    {
      label: 'Parameter Finansial & Pajak',
      body: `WACC ${formatPdfPercent(g.discountRate, 1)}, Pajak ${formatPdfPercent(g.taxRate, 1)}, Tax LCF: ${lcfLabel}, Modal Kerja: ${wcLabel}, Bagi Hasil: ${revShareLabel}.`,
    },
    {
      label: 'Rekomendasi Eksekutif',
      body: result.conclusion,
    },
  ];

  const userRisks = state.notes?.risks ?? [];
  const severityOrder: Record<RiskLevel, number> = { Tinggi: 0, Sedang: 1, Rendah: 2 };
  const sortedRisks: Array<{ level: RiskLevel; title: string; mitigation: string }> =
    userRisks.length > 0
      ? [...userRisks]
          .sort((a: RiskNote, b: RiskNote) => severityOrder[a.level] - severityOrder[b.level])
          .map((r) => ({
            level: r.level,
            title: (r.risk ?? '').trim() || 'Risiko Proyek',
            mitigation: (r.mitigation ?? '').trim() || 'Pantau berkala & siapkan rencana kontinjensi.',
          }))
      : buildAutoWatchpoints(state, result, metrics.operatingRatioPct, metrics.irrSpreadPct);

  const countHigh =
    userRisks.length > 0
      ? metrics.riskCounts.Tinggi
      : sortedRisks.filter((r) => r.level === 'Tinggi').length;
  const countMed =
    userRisks.length > 0
      ? metrics.riskCounts.Sedang
      : sortedRisks.filter((r) => r.level === 'Sedang').length;
  const countLow =
    userRisks.length > 0
      ? metrics.riskCounts.Rendah
      : sortedRisks.filter((r) => r.level === 'Rendah').length;

  interface SolvedBottomLayout {
    leftNoteW: number;
    rightRiskW: number;
    noteFont: number;
    noteLabelFont: number;
    noteLineH: number;
    noteGap: number;
    noteTitleGap: number;
    noteBlocks: Array<{ label: string; lines: string[]; boxH: number; height: number }>;
    riskCols: 1 | 2;
    riskTitleFont: number;
    riskMitFont: number;
    riskTitleLineH: number;
    riskMitLineH: number;
    riskCards: Array<{ level: RiskLevel; titleLines: string[]; mitLines: string[]; cardH: number }>;
    riskColW: number;
    riskRowGap: number;
    fits: boolean;
    scale: number;
  }

  const solveBottomSection = (availH: number): SolvedBottomLayout => {
    const candidateWidths = [86, 78, 94, 70, 102];
    const candidateScales = [1.0, 0.92, 0.85, 0.78, 0.72, 0.66, 0.60, 0.54, 0.48, 0.42, 0.36];
    let bestFallback: SolvedBottomLayout | null = null;
    let bestFallbackMaxH = Number.POSITIVE_INFINITY;

    for (const scale of candidateScales) {
      for (const leftNoteW of candidateWidths) {
        const rightRiskW = CONTENT_W - leftNoteW - 3;

        // Measure notes at this width + scale
        const noteFont = Number((5.7 * scale).toFixed(2));
        const noteLabelFont = Number((6.0 * Math.max(0.68, scale)).toFixed(2));
        const noteLineH = Number((2.35 * scale).toFixed(2));
        const noteGap = Number((1.35 * Math.max(0.55, scale)).toFixed(2));
        const noteTitleGap = Number((2.95 * Math.max(0.68, scale)).toFixed(2));
        const notePadTop = Number((2.5 * Math.max(0.65, scale)).toFixed(2));
        const notePadBot = Number((1.0 * Math.max(0.55, scale)).toFixed(2));

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(noteFont);
        const noteBlocks = noteSections.map((sec) => {
          const lines = wrapFullLines(doc, sec.body, leftNoteW - 11.5);
          const boxH = notePadTop + noteTitleGap + (lines.length - 1) * noteLineH + notePadBot + 1.1;
          return {
            label: sec.label,
            lines,
            boxH,
            height: boxH + noteGap,
          };
        });
        const notesTotalH = 9.0 + noteBlocks.reduce((s, b) => s + b.height, 0) + 1.0;
        const notesFit = notesTotalH <= availH - 1.2;

        // Try 1 column of risk cards first, then 2 sub-columns if needed (allow 2 cols from 3+ risks)
        const colOptions: Array<1 | 2> = sortedRisks.length >= 3 ? [1, 2] : [1];
        for (const riskCols of colOptions) {
          const colGap = 2.0;
          const riskInnerW = rightRiskW - 9;
          const riskColW = riskCols === 1 ? riskInnerW : (riskInnerW - colGap) / 2;
          const badgeReserve = riskCols === 1 ? 24 : 17;
          const riskTitleFont = Number((6.2 * scale).toFixed(2));
          const riskMitFont = Number((5.5 * scale).toFixed(2));
          const riskTitleLineH = Number((2.5 * scale).toFixed(2));
          const riskMitLineH = Number((2.25 * scale).toFixed(2));
          const riskRowGap = Number((1.05 * Math.max(0.55, scale)).toFixed(2));
          const cardPadTop = Number((3.7 * Math.max(0.65, scale)).toFixed(2));
          const cardPadMid = Number((2.9 * Math.max(0.65, scale)).toFixed(2));
          const cardPadBot = Number((1.5 * Math.max(0.55, scale)).toFixed(2));
          const minCardH = Number((7.8 * Math.max(0.65, scale)).toFixed(2));

          const riskCards = sortedRisks.map((risk) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(riskTitleFont);
            const titleLines = wrapFullLines(doc, risk.title, Math.max(20, riskColW - badgeReserve));
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(riskMitFont);
            const mitLines = wrapFullLines(doc, `Mitigasi: ${risk.mitigation}`, Math.max(20, riskColW - 6));
            const titleH = (titleLines.length - 1) * riskTitleLineH;
            const mitH = mitLines.length * riskMitLineH;
            const cardH = Math.max(minCardH, cardPadTop + titleH + cardPadMid + mitH + cardPadBot);
            return { level: risk.level, titleLines, mitLines, cardH };
          });

          let risksGridH = 0;
          if (riskCols === 1) {
            risksGridH = riskCards.reduce((s, c) => s + c.cardH + riskRowGap, 0);
          } else {
            for (let i = 0; i < riskCards.length; i += 2) {
              const rowH = Math.max(riskCards[i].cardH, riskCards[i + 1]?.cardH ?? 0);
              risksGridH += rowH + riskRowGap;
            }
          }
          const risksTotalH = 13.0 + risksGridH + 0.8;
          const risksFit = risksTotalH <= availH - 1.2;

          const candidate: SolvedBottomLayout = {
            leftNoteW,
            rightRiskW,
            noteFont,
            noteLabelFont,
            noteLineH,
            noteGap,
            noteTitleGap,
            noteBlocks,
            riskCols,
            riskTitleFont,
            riskMitFont,
            riskTitleLineH,
            riskMitLineH,
            riskCards,
            riskColW,
            riskRowGap,
            fits: notesFit && risksFit,
            scale,
          };

          if (candidate.fits) {
            return candidate;
          }
          const candidateMaxH = Math.max(notesTotalH, risksTotalH);
          if (!bestFallback || candidateMaxH < bestFallbackMaxH) {
            bestFallback = candidate;
            bestFallbackMaxH = candidateMaxH;
          }
        }
      }
    }

    return bestFallback!;
  };

  // Measure Page 2 top stack (both standard and compact modes) so everything stays within Page 2
  const measurePage2Top = (compact: boolean) => {
    const gap = compact ? 1.25 : 1.75;
    const dGap = 3;
    const dW = (CONTENT_W - dGap * 2) / 3;
    const rDL = prepareDriverDonutCardLayout(doc, metrics.revenueDrivers, dW, compact);
    const oDL = prepareDriverDonutCardLayout(doc, metrics.opexDrivers, dW, compact);
    const iDL = prepareDriverDonutCardLayout(doc, metrics.investmentDrivers, dW, compact);
    const dH = Math.max(compact ? 47.5 : 55.5, rDL.minHeight, oDL.minHeight, iDL.minHeight);

    const scW = (CONTENT_W - 75.5 - 4) / 3;
    const scPrepared = metrics.scenarios.map(({ config, result: sRes }) => {
      const rawRows: Array<{ k: string; v: string }> = [
        { k: 'NPV', v: formatPdfMoney(sRes.npv, g, { compact: true }) },
        { k: 'IRR', v: formatPdfPercent(sRes.irr.value, 1) },
        { k: 'Payback', v: sanitizePdfText(sRes.simplePayback.formatted) },
        { k: 'PI', v: formatPdfIndex(sRes.pi, 2) },
      ];
      const rowItems = rawRows.map((r) => {
        doc.setFont('helvetica', 'bold');
        const fitted = fitOrWrapText(doc, r.v, scW - 15.5, compact ? 5.7 : 6.0, 4.5);
        return { ...r, fitted };
      });
      const rowsTotalH = rowItems.reduce(
        (sum, item) => sum + (compact ? 2.2 : 2.65) + item.fitted.lines.length * 2.1,
        0,
      );
      const neededCardH = Math.max(compact ? 31.8 : 36, (compact ? 15.4 : 17.2) + rowsTotalH);
      return { config, sRes, rowItems, neededCardH };
    });
    const scCardH = Math.max(compact ? 31.8 : 36, ...scPrepared.map((s) => s.neededCardH));
    const scH = scCardH + (compact ? 10.6 : 12.2);

    const bestYrLabel = ratiosReport.summary.bestMarginYear
      ? `Margin Terbaik: Thn ${ratiosReport.summary.bestMarginYear.yearIndex} (${formatPdfPercent(ratiosReport.summary.bestMarginYear.netMarginPct, 1)})`
      : 'Margin Terbaik: -';
    const trendVal = ratiosReport.summary.marginTrendDeltaPct;
    const trendLabel =
      trendVal !== null
        ? `Tren Net Margin: ${trendVal >= 0 ? '+' : ''}${formatPdfPercent(trendVal, 1)}`
        : '';
    const ratioHeaderNote = trendLabel ? `${bestYrLabel}  |  ${trendLabel}` : bestYrLabel;

    doc.setFont('helvetica', 'normal');
    const ratioNoteFitted = fitOrWrapText(doc, ratioHeaderNote, 94, 5.7, 4.9);

    const ratioBoxesRaw = [
      {
        label: 'EBITDA Margin',
        val: formatPdfPercent(ratiosReport.summary.avgEbitdaMarginPct, 1),
        sub: `EBIT Avg: ${formatPdfPercent(ratiosReport.summary.avgEbitMarginPct, 1)}`,
        accent: COLORS.emerald,
        bg: COLORS.emeraldLight,
      },
      {
        label: 'Net Profit Margin',
        val: formatPdfPercent(ratiosReport.summary.avgNetMarginPct, 1),
        sub:
          trendVal !== null
            ? `Tren: ${trendVal >= 0 ? '+' : ''}${formatPdfPercent(trendVal, 1)}`
            : 'Laba bersih / rev',
        accent:
          (ratiosReport.summary.avgNetMarginPct ?? 0) >= 0 ? COLORS.blue : COLORS.roseDark,
        bg: (ratiosReport.summary.avgNetMarginPct ?? 0) >= 0 ? COLORS.blueLight : COLORS.roseLight,
      },
      {
        label: 'Rasio BOPO',
        val: formatPdfPercent(ratiosReport.summary.avgOperatingRatioPct, 1),
        sub: 'Beban ops / pendapatan',
        accent: COLORS.amber,
        bg: COLORS.amberLight,
      },
      {
        label: 'ROIC Rata-rata',
        val: formatPdfPercent(ratiosReport.summary.avgRoicPct, 1),
        sub: `ROA Avg: ${formatPdfPercent(ratiosReport.summary.avgRoaPct, 1)}`,
        accent: COLORS.purple,
        bg: COLORS.purpleLight,
      },
      {
        label: 'Konversi Kas',
        val: formatPdfPercent(ratiosReport.summary.avgCashConversionPct, 1),
        sub: `CapEx Ret: ${formatPdfPercent(ratiosReport.summary.avgCapexReturnPct, 1)}`,
        accent: COLORS.cyan,
        bg: COLORS.bgCanvas,
      },
    ];
    const rBoxGap = 2.4;
    const rBoxW = (CONTENT_W - 9 - rBoxGap * 4) / 5;
    const preparedRatioBoxes = ratioBoxesRaw.map((rb) => {
      doc.setFont('helvetica', 'normal');
      const subFitted = fitOrWrapText(doc, rb.sub, rBoxW - 3.6, 5.1, 4.4);
      const valFitted = fitOrWrapText(doc, rb.val, rBoxW - 3.6, compact ? 9.0 : 9.5, 6.8);
      const neededBoxH = Math.max(compact ? 15.0 : 16.8, (compact ? 12.2 : 13.4) + subFitted.lines.length * 2.1 + 1.0);
      return { ...rb, subFitted, valFitted, neededBoxH };
    });

    const rBoxH = Math.max(compact ? 15.0 : 16.8, ...preparedRatioBoxes.map((r) => r.neededBoxH));
    const rBoxOffset = Math.max(compact ? 7.0 : 7.8, 5.0 + ratioNoteFitted.lines.length * 2.2 + 0.5);
    const ratioH = rBoxOffset + rBoxH + (compact ? 1.6 : 2.1);

    const safetyLayout = prepareSafetyThresholdLayout(doc, state, result, bepReport, CONTENT_W);
    const safetyH = compact ? Math.max(23.8, safetyLayout.minHeight - 1.8) : safetyLayout.minHeight;

    const totalTopH = gap + dH + gap + scH + gap + ratioH + gap + safetyH + gap;
    return {
      gap,
      donutW: dW,
      donutGap: dGap,
      donutH: dH,
      scenCardW: scW,
      preparedScenarios: scPrepared,
      scenCardH: scCardH,
      scenH: scH,
      ratioNoteFitted,
      rBoxGap,
      rBoxW,
      preparedRatioBoxes,
      rBoxH,
      rBoxOffset,
      ratioH,
      safetyH,
      totalTopH,
    };
  };

  const p2BannerEndY = 20 + p2BannerH;
  const page2BottomLimit = PAGE_H - 14.2;

  const stdLayout = measurePage2Top(false);
  const stdBottomAvail = page2BottomLimit - (p2BannerEndY + stdLayout.totalTopH);
  const stdBottomSolved = solveBottomSection(stdBottomAvail);

  const useCompactPage2 = !stdBottomSolved.fits || stdBottomSolved.scale < 0.85;
  const topLayout = useCompactPage2 ? measurePage2Top(true) : stdLayout;
  const bottomY = p2BannerEndY + topLayout.totalTopH;
  const bottomH = Math.max(40, page2BottomLimit - bottomY);
  const bottomSolved = useCompactPage2 ? solveBottomSection(bottomH) : stdBottomSolved;

  // 2. THREE VECTOR DONUT CARDS
  let page2CursorY = p2BannerEndY + topLayout.gap;
  drawDriverDonutCard(
    doc,
    'Sumber Pendapatan',
    'Kontribusi tiap lini usaha',
    metrics.revenueDrivers,
    g,
    COLORS.emeraldBright,
    MARGIN_X,
    page2CursorY,
    topLayout.donutW,
    topLayout.donutH,
    useCompactPage2,
  );
  drawDriverDonutCard(
    doc,
    'Struktur Biaya Ops',
    'Porsi pengeluaran operasional',
    metrics.opexDrivers,
    g,
    COLORS.amberBright,
    MARGIN_X + topLayout.donutW + topLayout.donutGap,
    page2CursorY,
    topLayout.donutW,
    topLayout.donutH,
    useCompactPage2,
  );
  drawDriverDonutCard(
    doc,
    'Alokasi Investasi',
    'Sebaran CapEx & modal kerja',
    metrics.investmentDrivers,
    g,
    COLORS.blue,
    MARGIN_X + (topLayout.donutW + topLayout.donutGap) * 2,
    page2CursorY,
    topLayout.donutW,
    topLayout.donutH,
    useCompactPage2,
  );

  // 3. ANALISA 3 SKENARIO
  page2CursorY += topLayout.donutH + topLayout.gap;
  const scenY = page2CursorY;
  const scenCardsX = MARGIN_X + 71;
  drawCard(doc, MARGIN_X, scenY, CONTENT_W, topLayout.scenH, { radius: 3 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.setTextColor(...COLORS.ink);
  doc.text('Simulasi 3 Skenario (Uji Ketahanan Bisnis)', MARGIN_X + 4.5, scenY + (useCompactPage2 ? 4.6 : 5.0));

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.0);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text(
    'Dampak perubahan pendapatan & biaya terhadap kelayakan finansial proyek',
    MARGIN_X + 4.5,
    scenY + (useCompactPage2 ? 7.9 : 8.5),
  );

  const scenCardTop = scenY + (useCompactPage2 ? 9.6 : 10.6);
  drawScenarioNpvMiniChart(
    doc,
    state,
    metrics.scenarios,
    MARGIN_X + 4.5,
    scenCardTop,
    63,
    topLayout.scenCardH,
  );

  topLayout.preparedScenarios.forEach(({ config, sRes, rowItems }, idx) => {
    const sx = scenCardsX + idx * (topLayout.scenCardW + 2);
    const accent: Rgb =
      config.key === 'pessimistic'
        ? COLORS.rose
        : config.key === 'optimistic'
          ? COLORS.emeraldBright
          : COLORS.blue;
    drawCard(doc, sx, scenCardTop, topLayout.scenCardW, topLayout.scenCardH, {
      radius: 2.4,
      topAccent: accent,
      fill: config.key === 'moderate' ? COLORS.blueLight : COLORS.white,
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.ink);
    doc.text(config.label, sx + 3, scenCardTop + (useCompactPage2 ? 4.9 : 5.4));

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.1);
    doc.setTextColor(...COLORS.inkMuted);
    const revSign = config.revenueDeltaPct >= 0 ? '+' : '';
    const opSign = config.opexDeltaPct >= 0 ? '+' : '';
    doc.text(
      `Rev ${revSign}${config.revenueDeltaPct}% | Cost ${opSign}${config.opexDeltaPct}%`,
      sx + 3,
      scenCardTop + (useCompactPage2 ? 8.0 : 8.7),
    );

    drawPill(
      doc,
      sx + 3,
      scenCardTop + (useCompactPage2 ? 9.6 : 10.5),
      sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK',
      sRes.overallFeasible ? COLORS.emeraldLight : COLORS.roseLight,
      sRes.overallFeasible ? COLORS.emeraldDark : COLORS.roseDark,
      { fontSize: 5.0, padX: 1.9, h: 3.3 },
    );

    let ry = scenCardTop + (useCompactPage2 ? 16.4 : 17.8);
    rowItems.forEach((r) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.6);
      doc.setTextColor(...COLORS.inkMuted);
      doc.text(r.k, sx + 3, ry);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(r.fitted.fontSize);
      doc.setTextColor(...COLORS.ink);
      r.fitted.lines.forEach((line, lIdx) => {
        doc.text(line, sx + topLayout.scenCardW - 3, ry + lIdx * 2.1, { align: 'right' });
      });

      const lineSepY = ry + (r.fitted.lines.length - 1) * 2.1 + 1.3;
      doc.setDrawColor(...COLORS.borderSoft);
      doc.setLineWidth(0.2);
      doc.line(sx + 3, lineSepY, sx + topLayout.scenCardW - 3, lineSepY);
      ry = lineSepY + (useCompactPage2 ? 2.9 : 3.4);
    });
  });

  // 3.5 RINGKASAN RASIO KEUANGAN TAHUNAN
  page2CursorY = scenY + topLayout.scenH + topLayout.gap;
  const ratioY = page2CursorY;

  drawCard(doc, MARGIN_X, ratioY, CONTENT_W, topLayout.ratioH, {
    radius: 2.8,
    topAccent: COLORS.cyan,
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.ink);
  doc.text('Rasio Keuangan Tahunan (Rata-rata Operasional)', MARGIN_X + 4.5, ratioY + 5.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(topLayout.ratioNoteFitted.fontSize);
  doc.setTextColor(...COLORS.inkMuted);
  topLayout.ratioNoteFitted.lines.forEach((line, lIdx) => {
    doc.text(line, MARGIN_X + CONTENT_W - 4.5, ratioY + 5.0 + lIdx * 2.2, { align: 'right' });
  });

  const rBoxY = ratioY + topLayout.rBoxOffset;
  topLayout.preparedRatioBoxes.forEach((rb, idx) => {
    const bx = MARGIN_X + 4.5 + idx * (topLayout.rBoxW + topLayout.rBoxGap);
    drawCard(doc, bx, rBoxY, topLayout.rBoxW, topLayout.rBoxH, { radius: 2, border: COLORS.borderSoft });

    doc.setFillColor(...rb.bg);
    doc.roundedRect(bx + 2, rBoxY + 1.6, topLayout.rBoxW - 4, 3.5, 0.8, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(...rb.accent);
    doc.text(rb.label, bx + topLayout.rBoxW / 2, rBoxY + 4.2, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rb.valFitted.fontSize);
    doc.setTextColor(...COLORS.ink);
    doc.text(rb.valFitted.lines[0], bx + topLayout.rBoxW / 2, rBoxY + (useCompactPage2 ? 9.8 : 10.5), {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(rb.subFitted.fontSize);
    doc.setTextColor(...COLORS.inkMuted);
    rb.subFitted.lines.forEach((line, lIdx) => {
      doc.text(
        line,
        bx + topLayout.rBoxW / 2,
        rBoxY + (useCompactPage2 ? 13.5 : 14.6) + lIdx * 2.1,
        { align: 'center' },
      );
    });
  });

  // 3.75 KARTU BATAS AMAN PROYEK: SWITCHING VALUE & MARGIN OF SAFETY
  page2CursorY = ratioY + topLayout.ratioH + topLayout.gap;
  drawSafetyThresholdCard(doc, state, result, bepReport, MARGIN_X, page2CursorY, CONTENT_W, topLayout.safetyH);

  // 4. PROFIL BISNIS & MATRIKS RISIKO (always fits completely on Page 2, zero overflow page, zero '...')
  drawCard(doc, MARGIN_X, bottomY, bottomSolved.leftNoteW, bottomH, {
    radius: 3,
    topAccent: COLORS.blue,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.ink);
  doc.text('Profil Bisnis & Asumsi Kunci', MARGIN_X + 4.5, bottomY + 5.6);

  let ny = bottomY + 8.6;
  const noteAccents: Rgb[] = [COLORS.blue, COLORS.emerald, COLORS.purple, COLORS.amber];
  bottomSolved.noteBlocks.forEach((sec, secIdx) => {
    const acc = noteAccents[secIdx % noteAccents.length];
    const boxX = MARGIN_X + 4.0;
    const boxW = bottomSolved.leftNoteW - 8.0;
    doc.setFillColor(...COLORS.bgCanvas);
    doc.roundedRect(boxX, ny, boxW, sec.boxH, 1.5, 1.5, 'F');
    doc.setFillColor(...acc);
    doc.roundedRect(boxX, ny + 0.4, 1.15, Math.max(1.5, sec.boxH - 0.8), 0.5, 0.5, 'F');

    const padTop = Number((2.5 * Math.max(0.65, bottomSolved.scale)).toFixed(2));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bottomSolved.noteLabelFont);
    doc.setTextColor(...acc);
    doc.text(sec.label, boxX + 2.4, ny + padTop);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bottomSolved.noteFont);
    doc.setTextColor(...COLORS.inkSub);
    drawJustifiedLines(
      doc,
      sec.lines,
      boxX + 2.4,
      ny + padTop + bottomSolved.noteTitleGap,
      boxW - 3.6,
      bottomSolved.noteLineH,
    );
    ny += sec.height;
  });

  const rx = MARGIN_X + bottomSolved.leftNoteW + 3;
  drawCard(doc, rx, bottomY, bottomSolved.rightRiskW, bottomH, {
    radius: 3,
    topAccent: COLORS.rose,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.ink);
  doc.text('Peta Risiko & Strategi Mitigasi', rx + 4.5, bottomY + 5.6);

  let rpx = rx + 4.5;
  rpx +=
    drawPill(doc, rpx, bottomY + 7.6, `Tinggi: ${countHigh}`, COLORS.roseLight, COLORS.roseDark, {
      fontSize: 5.5,
      padX: 2.1,
      h: 3.8,
    }) + 2;
  rpx +=
    drawPill(doc, rpx, bottomY + 7.6, `Sedang: ${countMed}`, COLORS.amberLight, COLORS.amber, {
      fontSize: 5.5,
      padX: 2.1,
      h: 3.8,
    }) + 2;
  drawPill(doc, rpx, bottomY + 7.6, `Rendah: ${countLow}`, COLORS.emeraldLight, COLORS.emeraldDark, {
    fontSize: 5.5,
    padX: 2.1,
    h: 3.8,
  });

  if (userRisks.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(5.3);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text('(Sorotan otomatis sensitivitas model)', rx + bottomSolved.rightRiskW - 4.5, bottomY + 10.3, {
      align: 'right',
    });
  }

  const colGap = 2.0;
  let rCardY = bottomY + 13.0;
  const drawSingleRiskCard = (
    risk: { level: RiskLevel; titleLines: string[]; mitLines: string[]; cardH: number },
    cardX: number,
    cardY: number,
    cardW: number,
    cardH: number,
  ) => {
    const levelBg: Rgb =
      risk.level === 'Tinggi'
        ? COLORS.roseLight
        : risk.level === 'Sedang'
          ? COLORS.amberLight
          : COLORS.emeraldLight;
    const levelTxt: Rgb =
      risk.level === 'Tinggi'
        ? COLORS.roseDark
        : risk.level === 'Sedang'
          ? COLORS.amber
          : COLORS.emeraldDark;
    const stripe: Rgb =
      risk.level === 'Tinggi'
        ? COLORS.rose
        : risk.level === 'Sedang'
          ? COLORS.amberBright
          : COLORS.emeraldBright;

    doc.setFillColor(...COLORS.bgCanvas);
    doc.setDrawColor(...COLORS.borderSoft);
    doc.setLineWidth(0.25);
    doc.roundedRect(cardX, cardY, cardW, cardH, 1.6, 1.6, 'FD');

    doc.setFillColor(...stripe);
    doc.roundedRect(cardX, cardY, 1.5, cardH, 0.7, 0.7, 'F');

    const titleTop = Number((3.7 * Math.max(0.65, bottomSolved.scale)).toFixed(2));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bottomSolved.riskTitleFont);
    doc.setTextColor(...COLORS.ink);
    risk.titleLines.forEach((line, lIdx) => {
      doc.text(line, cardX + 3.4, cardY + titleTop + lIdx * bottomSolved.riskTitleLineH);
    });

    const badgeFont = Number((4.8 * Math.max(0.72, bottomSolved.scale)).toFixed(2));
    const badgePadX = bottomSolved.riskCols === 1 ? 1.8 : 1.2;
    const levelText = risk.level.toUpperCase();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(badgeFont);
    const badgeW = doc.getTextWidth(levelText) + badgePadX * 2;
    drawPill(
      doc,
      cardX + cardW - badgeW - 1.5,
      cardY + 1.1,
      levelText,
      levelBg,
      levelTxt,
      {
        fontSize: badgeFont,
        padX: badgePadX,
        h: Number((3.3 * Math.max(0.72, bottomSolved.scale)).toFixed(2)),
      },
    );

    const mitTopGap = Number((2.9 * Math.max(0.65, bottomSolved.scale)).toFixed(2));
    const mitStartY = cardY + titleTop + (risk.titleLines.length - 1) * bottomSolved.riskTitleLineH + mitTopGap;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bottomSolved.riskMitFont);
    doc.setTextColor(...COLORS.inkSub);
    drawJustifiedLines(
      doc,
      risk.mitLines,
      cardX + 3.4,
      mitStartY,
      Math.max(20, bottomSolved.riskColW - 6),
      bottomSolved.riskMitLineH,
    );
  };

  if (bottomSolved.riskCols === 1) {
    bottomSolved.riskCards.forEach((risk) => {
      drawSingleRiskCard(risk, rx + 4.5, rCardY, bottomSolved.riskColW, risk.cardH);
      rCardY += risk.cardH + bottomSolved.riskRowGap;
    });
  } else {
    for (let i = 0; i < bottomSolved.riskCards.length; i += 2) {
      const leftRisk = bottomSolved.riskCards[i];
      const rightRisk = bottomSolved.riskCards[i + 1];
      const rowH = Math.max(leftRisk.cardH, rightRisk?.cardH ?? 0);
      drawSingleRiskCard(leftRisk, rx + 4.5, rCardY, bottomSolved.riskColW, rowH);
      if (rightRisk) {
        drawSingleRiskCard(
          rightRisk,
          rx + 4.5 + bottomSolved.riskColW + colGap,
          rCardY,
          bottomSolved.riskColW,
          rowH,
        );
      }
      rCardY += rowH + bottomSolved.riskRowGap;
    }
  }

  doc.setPage(1);
  drawFooter(doc, state, 1, 2);
  doc.setPage(2);
  drawFooter(doc, state, 2, 2);

  return doc;
}
