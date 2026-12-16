import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CurrencyCode,
  FeasibilityResult,
  GeneralParams,
  OperatingLineItem,
  ProjectState,
} from '../types/feasibility';
import {
  calculateScenarioComparison,
  computeItemDepreciation,
  getCurrencyMultiplier,
} from './feasibilityEngine';
import { buildFeasibilityExcelWorkbook } from './excelWorkbookBuilder';
import { buildInfographicPdfDocument } from './infographicPdfBuilder';
import {
  buildFallbackNarrativeMarkdown,
  buildNarrativePdfDocument,
  generateNarrativeMarkdownWithFallback,
  saveNarrativePdfFile,
} from './narrativePdfBuilder';
import {
  buildDetailedNarrativePrompt,
  buildFsAiContext,
} from './aiProjectContext';
import {
  drawPdfCorporateLogoBar,
  ensurePdfCorporateLogosLoaded,
} from './pdfCorporateLogos';
import {
  CURRENCY_META,
  FOREIGN_CURRENCIES,
  isForeignCurrency,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from './currencies';
import {
  computeBreakEvenAndSwitching,
  computeSensitivityMatrix2D,
  computeTornadoAnalysis,
  type SensitivityMatrix2D,
  type SwitchingValueItem,
  type TornadoDriverItem,
} from './advancedAnalysis';
import { computeAnnualFinancialRatios } from './financialRatios';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from './formatters';

function toCsvMoneyNumber(
  amountInIdr: number,
  displayCurrency: CurrencyCode,
  general: GeneralParams,
): number {
  if (!Number.isFinite(amountInIdr)) return 0;
  const code = normalizeCurrencyCode(displayCurrency);
  const rateToIdr = resolveCurrencyRateToIdr(code, general);
  const converted = amountInIdr / rateToIdr;
  if (code === 'IDR' || code === 'JPY') {
    return Math.round(converted);
  }
  return Number(converted.toFixed(2));
}

function buildTableRows(state: ProjectState, result: FeasibilityResult): Record<string, string | number>[] {
  const revenueNames = state.revenues.map((r) => r.name || 'Pendapatan');
  const opexNames = state.opex.map((o) => o.name || 'Biaya Operasional');
  const displayCurrency = normalizeCurrencyCode(state.general.displayCurrency);
  const toMoney = (amt: number) => toCsvMoneyNumber(amt, displayCurrency, state.general);

  return result.cashFlows.map((cf) => {
    const row: Record<string, string | number> = {
      'Tahun Ke': cf.yearIndex,
      'Tahun Kalender': cf.calendarYear,
    };

    cf.revenuesBySource.forEach((rev, idx) => {
      row[`Pendapatan - ${revenueNames[idx] ?? rev.name}`] = toMoney(rev.amount);
    });
    row['Total Pendapatan'] = toMoney(cf.totalRevenue);

    cf.opexByItem.forEach((cost, idx) => {
      row[`Biaya - ${opexNames[idx] ?? cost.name}`] = toMoney(cost.amount);
    });
    if (state.general.enableRevenueSharing) {
      row[`Biaya - Revenue Sharing (${formatPercent(state.general.revenueSharingRate ?? 0, 1)})`] =
        toMoney(cf.revenueSharing);
    }
    row['Total Biaya Operasional'] = toMoney(cf.totalOpex);
    row['EBITDA'] = toMoney(cf.ebitda);
    row['Penyusutan'] = toMoney(cf.depreciation);
    row['Laba Kena Pajak'] = toMoney(cf.taxableIncome);
    row['Pajak'] = toMoney(cf.tax);
    row['Laba Bersih'] = toMoney(cf.netIncome);
    row['Investasi'] = toMoney(cf.investmentOutflow);
    row['Nilai Sisa & Pengembalian Modal Kerja'] = toMoney(
      cf.salvageInflow + cf.workingCapitalReturnInflow,
    );
    row['Arus Kas Bersih'] = toMoney(cf.netCashFlow);
    row['Arus Kas Kumulatif'] = toMoney(cf.cumulativeCashFlow);
    row['Faktor Diskonto'] = Number(cf.discountFactor.toFixed(4));
    row['PV Arus Kas'] = toMoney(cf.pvCashFlow);
    row['PV Kumulatif'] = toMoney(cf.cumulativePv);

    return row;
  });
}

function sanitizeFileSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'studi-kelayakan';
}

export function exportToCsv(state: ProjectState, result: FeasibilityResult): void {
  const rows = buildTableRows(state, result);
  if (rows.length === 0) return;

  const displayCurrency = normalizeCurrencyCode(state.general.displayCurrency);
  const rateToIdr = resolveCurrencyRateToIdr(displayCurrency, state.general);
  const currencyDesc =
    displayCurrency === 'IDR'
      ? CURRENCY_META.IDR.shortLabel
      : `${CURRENCY_META[displayCurrency].code} (1 ${displayCurrency} = Rp ${rateToIdr.toLocaleString('id-ID')})`;

  const headers = Object.keys(rows[0]);
  const escapeCsv = (val: string | number): string => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const summaryLines = [
    ['Laporan Studi Kelayakan Bisnis', state.general.projectName],
    ['Mata Uang Tampilan', currencyDesc],
    ['Status Kelayakan', result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'],
    ['NPV', formatDisplayCurrency(result.npv, displayCurrency, state.general)],
    ['IRR', result.irr.value !== null ? formatPercent(result.irr.value) : 'Tidak ditemukan'],
    ['Discount Rate / WACC', formatPercent(state.general.discountRate)],
    ['Profitability Index (PI)', formatIndex(result.pi)],
    ['Payback Period (Sederhana)', result.simplePayback.formatted],
    ['Payback Period (Terdiskonto)', result.discountedPayback.formatted],
    [],
  ];

  const csvContent = [
    ...summaryLines.map((line) => line.map(escapeCsv).join(',')),
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFileSlug(state.general.projectName)}-arus-kas.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportToExcel(state: ProjectState, result: FeasibilityResult): Promise<void> {
  const workbook = buildFeasibilityExcelWorkbook(state, result);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFileSlug(state.general.projectName)}-kertas-kerja-kelayakan.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getLastAutoTableFinalY(doc: jsPDF, fallback: number): number {
  const internal = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof internal.lastAutoTable?.finalY === 'number'
    ? internal.lastAutoTable.finalY
    : fallback;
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

function formatPdfMoney(
  amountInIdr: number,
  general: GeneralParams,
  options?: { compact?: boolean },
): string {
  const code = normalizeCurrencyCode(general.displayCurrency);
  if (!Number.isFinite(amountInIdr)) {
    return code === 'IDR' ? 'Rp\u00A00' : `${code}\u00A00`;
  }
  const sign = amountInIdr < 0 ? '-' : '';

  if (code === 'IDR') {
    const abs = Math.abs(amountInIdr);
    if (options?.compact) {
      if (abs >= 1_000_000_000_000) {
        return `${sign}Rp\u00A0${(abs / 1_000_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })}\u00A0T`;
      }
      if (abs >= 1_000_000_000) {
        return `${sign}Rp\u00A0${(abs / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })}\u00A0M`;
      }
      if (abs >= 1_000_000) {
        return `${sign}Rp\u00A0${(abs / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })}\u00A0Jt`;
      }
      if (abs >= 1_000) {
        return `${sign}Rp\u00A0${(abs / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })}\u00A0Rb`;
      }
    }
    const formatted = Math.round(abs).toLocaleString('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    return `${sign}Rp\u00A0${formatted}`;
  }

  const rateToIdr = resolveCurrencyRateToIdr(code, general);
  const converted = amountInIdr / rateToIdr;
  const abs = Math.abs(converted);

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      return `${sign}${code}\u00A0${(abs / 1_000_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}B`;
    }
    if (abs >= 1_000_000) {
      return `${sign}${code}\u00A0${(abs / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}M`;
    }
    if (abs >= 1_000) {
      return `${sign}${code}\u00A0${(abs / 1_000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
    }
  }

  const hasFraction = Math.abs(abs - Math.round(abs)) > 1e-4;
  const useDecimals = code !== 'JPY' && hasFraction;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: useDecimals ? 2 : 0,
    maximumFractionDigits: useDecimals ? 2 : 0,
  });
  return `${sign}${code}\u00A0${formatted}`;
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

function drawChartCardFrame(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  subtitle: string,
  accentColor: [number, number, number] = [0, 122, 255],
): void {
  // Subtle elevation shadow
  doc.setFillColor(229, 234, 242);
  doc.roundedRect(x + 0.45, y + 0.55, w, h, 2.5, 2.5, 'F');

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');

  doc.setFillColor(...accentColor);
  doc.roundedRect(x + 0.4, y + 0.3, w - 0.8, 1.3, 0.65, 0.65, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(title, x + 4.2, y + 6.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, x + 4.2, y + 10.5);
}

function drawLegendItems(
  doc: jsPDF,
  rightX: number,
  y: number,
  items: { label: string; color: [number, number, number]; dashed?: boolean }[],
): void {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  let cursorX = rightX;

  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const labelW = doc.getTextWidth(item.label);
    cursorX -= labelW;
    doc.setTextColor(51, 65, 85);
    doc.text(item.label, cursorX, y);

    cursorX -= 4.2;
    if (item.dashed) {
      doc.setDrawColor(...item.color);
      doc.setLineWidth(0.6);
      doc.line(cursorX, y - 1.1, cursorX + 3.2, y - 1.1);
    } else {
      doc.setFillColor(...item.color);
      doc.roundedRect(cursorX, y - 2.2, 2.8, 2.3, 0.5, 0.5, 'F');
    }
    cursorX -= 4;
  }
}

function drawRevenueVsCostChart(
  doc: jsPDF,
  general: GeneralParams,
  result: FeasibilityResult,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const operationalFlows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);
  drawChartCardFrame(
    doc,
    x,
    y,
    w,
    h,
    'Pendapatan vs Biaya Operasional per Tahun',
    `Perbandingan pendapatan, biaya operasional, dan laba bersih (Tahun 1-${Math.max(1, operationalFlows.length)})`,
    [16, 185, 129],
  );

  drawLegendItems(doc, x + w - 4, y + 15.5, [
    { label: 'Pendapatan', color: [16, 185, 129] },
    { label: 'Biaya Ops', color: [245, 158, 11] },
    { label: 'Laba Bersih', color: [0, 122, 255] },
  ]);

  if (operationalFlows.length === 0) return;

  const allVals = operationalFlows.flatMap((cf) => [cf.totalRevenue, cf.totalOpex, cf.netIncome]);
  const scale = computeNiceAxisScale(Math.min(...allVals), Math.max(...allVals), 4);
  const valRange = scale.max - scale.min || 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  const maxTickW = Math.max(
    12,
    ...scale.ticks.map((tick) => doc.getTextWidth(formatPdfMoney(tick, general, { compact: true }))),
  );
  const leftPad = Math.min(30, Math.max(21, maxTickW + 5.2));
  const plotX = x + leftPad;
  const plotY = y + 19;
  const plotW = w - leftPad - 4;
  const plotH = h - 27;

  doc.setFillColor(250, 252, 255);
  doc.roundedRect(plotX, plotY, plotW, plotH, 1.2, 1.2, 'F');

  const valueToY = (val: number): number =>
    plotY + plotH - ((val - scale.min) / valRange) * plotH;

  // Grid & Y-axis ticks
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.35);
      doc.line(plotX, ty, plotX + plotW, ty);
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([0.9, 0.9], 0);
      doc.line(plotX, ty, plotX + plotW, ty);
      doc.setLineDashPattern([], 0);
    }
    doc.setTextColor(100, 116, 139);
    doc.text(formatPdfMoney(tick, general, { compact: true }), plotX - 1.8, ty + 1, { align: 'right' });
  }

  const zeroY = valueToY(0);
  const groupW = plotW / operationalFlows.length;
  const barGap = Math.min(1.1, groupW * 0.06);
  const barW = Math.min(6.5, Math.max(1.2, (groupW * 0.74 - barGap * 2) / 3));
  const clusterW = barW * 3 + barGap * 2;
  const labelStride = Math.max(1, Math.ceil(operationalFlows.length / 10));

  operationalFlows.forEach((cf, idx) => {
    const groupCenterX = plotX + (idx + 0.5) * groupW;
    const startX = groupCenterX - clusterW / 2;

    const series: { val: number; color: [number, number, number] }[] = [
      { val: cf.totalRevenue, color: [16, 185, 129] },
      { val: cf.totalOpex, color: [245, 158, 11] },
      { val: cf.netIncome, color: [0, 122, 255] },
    ];

    series.forEach((s, sIdx) => {
      const bx = startX + sIdx * (barW + barGap);
      const valY = valueToY(s.val);
      const rectTop = Math.min(valY, zeroY);
      const rectH = Math.max(0.4, Math.abs(zeroY - valY));
      doc.setFillColor(...s.color);
      doc.roundedRect(bx, rectTop, barW, rectH, 0.5, 0.5, 'F');
    });

    if (idx % labelStride === 0 || idx === operationalFlows.length - 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Thn ${cf.yearIndex}`, groupCenterX, plotY + plotH + 4, { align: 'center' });
    }
  });
}

function drawCumulativeCashFlowChart(
  doc: jsPDF,
  general: GeneralParams,
  result: FeasibilityResult,
  duration: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawChartCardFrame(
    doc,
    x,
    y,
    w,
    h,
    'Arus Kas Kumulatif & Titik Payback',
    `Pemulihan modal nominal & Present Value (Tahun 0-${duration})`,
    [139, 92, 246],
  );

  drawLegendItems(doc, x + w - 4, y + 15.5, [
    { label: 'Arus Kas Kumulatif', color: [16, 185, 129] },
    { label: 'PV Kumulatif', color: [139, 92, 246], dashed: true },
  ]);

  const flows = result.cashFlows;
  if (flows.length === 0) return;

  const allVals = flows.flatMap((cf) => [cf.cumulativeCashFlow, cf.cumulativePv]);
  const scale = computeNiceAxisScale(Math.min(...allVals), Math.max(...allVals), 4);
  const valRange = scale.max - scale.min || 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  const maxTickW = Math.max(
    12,
    ...scale.ticks.map((tick) => doc.getTextWidth(formatPdfMoney(tick, general, { compact: true }))),
  );
  const leftPad = Math.min(30, Math.max(21, maxTickW + 5.2));
  const plotX = x + leftPad;
  const plotY = y + 19;
  const plotW = w - leftPad - 5;
  const plotH = h - 27;

  doc.setFillColor(250, 252, 255);
  doc.roundedRect(plotX, plotY, plotW, plotH, 1.2, 1.2, 'F');

  const valueToY = (val: number): number =>
    plotY + plotH - ((val - scale.min) / valRange) * plotH;
  const indexToX = (yearIdx: number): number =>
    plotX + (duration > 0 ? (yearIdx / duration) * plotW : 0);

  // Horizontal grid & Y ticks
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.35);
      doc.line(plotX, ty, plotX + plotW, ty);
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([0.9, 0.9], 0);
      doc.line(plotX, ty, plotX + plotW, ty);
      doc.setLineDashPattern([], 0);
    }
    doc.setTextColor(100, 116, 139);
    doc.text(formatPdfMoney(tick, general, { compact: true }), plotX - 1.8, ty + 1, { align: 'right' });
  }

  // Soft shaded area above/below zero baseline
  const zeroBaseY = Math.min(plotY + plotH, Math.max(plotY, valueToY(0)));
  for (let i = 0; i < flows.length - 1; i++) {
    const x1 = indexToX(flows[i].yearIndex);
    const y1 = valueToY(flows[i].cumulativeCashFlow);
    const x2 = indexToX(flows[i + 1].yearIndex);
    const y2 = valueToY(flows[i + 1].cumulativeCashFlow);
    if (flows[i].cumulativeCashFlow >= 0 && flows[i + 1].cumulativeCashFlow >= 0) {
      doc.setFillColor(220, 252, 231);
      doc.triangle(x1, zeroBaseY, x1, y1, x2, y2, 'F');
      doc.triangle(x1, zeroBaseY, x2, y2, x2, zeroBaseY, 'F');
    } else if (flows[i].cumulativeCashFlow <= 0 && flows[i + 1].cumulativeCashFlow <= 0) {
      doc.setFillColor(255, 236, 239);
      doc.triangle(x1, zeroBaseY, x1, y1, x2, y2, 'F');
      doc.triangle(x1, zeroBaseY, x2, y2, x2, zeroBaseY, 'F');
    }
  }

  // Payback vertical dashed line & badge
  if (result.simplePayback.achieved && result.simplePayback.totalYears !== null) {
    const pbYears = Math.min(duration, Math.max(0, result.simplePayback.totalYears));
    const pbX = indexToX(pbYears);
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.35);
    doc.setLineDashPattern([1.2, 1.2], 0);
    doc.line(pbX, plotY, pbX, plotY + plotH);
    doc.setLineDashPattern([], 0);

    const badgeText = `Payback: ${result.simplePayback.formatted}`;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    const badgeW = doc.getTextWidth(badgeText) + 4;
    const badgeX = Math.min(plotX + plotW - badgeW, Math.max(plotX, pbX - badgeW / 2));
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.25);
    doc.roundedRect(badgeX, plotY + 1, badgeW, 4.8, 1, 1, 'FD');
    doc.setTextColor(6, 95, 70);
    doc.text(badgeText, badgeX + badgeW / 2, plotY + 4.3, { align: 'center' });
  }

  // PV Cumulative dashed purple line
  doc.setDrawColor(139, 92, 246);
  doc.setLineWidth(0.6);
  doc.setLineDashPattern([1.6, 1.1], 0);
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
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.85);
  for (let i = 0; i < flows.length - 1; i++) {
    doc.line(
      indexToX(flows[i].yearIndex),
      valueToY(flows[i].cumulativeCashFlow),
      indexToX(flows[i + 1].yearIndex),
      valueToY(flows[i + 1].cumulativeCashFlow),
    );
  }

  // Data points & X ticks
  const labelStride = Math.max(1, Math.ceil(flows.length / 9));
  flows.forEach((cf, idx) => {
    const px = indexToX(cf.yearIndex);
    const pyNom = valueToY(cf.cumulativeCashFlow);
    const pyPv = valueToY(cf.cumulativePv);

    doc.setFillColor(255, 255, 255);
    doc.circle(px, pyPv, 1.15, 'F');
    doc.setFillColor(139, 92, 246);
    doc.circle(px, pyPv, 0.8, 'F');

    doc.setFillColor(255, 255, 255);
    doc.circle(px, pyNom, 1.4, 'F');
    doc.setFillColor(5, 150, 105);
    doc.circle(px, pyNom, 1.0, 'F');

    if (idx % labelStride === 0 || idx === flows.length - 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Thn ${cf.yearIndex}`, px, plotY + plotH + 4, { align: 'center' });
    }
  });
}

function drawScenarioNpvChart(
  doc: jsPDF,
  general: GeneralParams,
  scenarios: ReturnType<typeof calculateScenarioComparison>,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawChartCardFrame(
    doc,
    x,
    y,
    w,
    h,
    'Perbandingan NPV Antar Skenario',
    'Net Present Value pada skenario Pesimis, Moderat (Dasar), dan Optimis',
    [0, 122, 255],
  );

  const npvs = scenarios.map((s) => s.result.npv);
  const scale = computeNiceAxisScale(Math.min(...npvs), Math.max(...npvs), 4);
  const valRange = scale.max - scale.min || 1;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  const maxTickW = Math.max(
    12,
    ...scale.ticks.map((tick) => doc.getTextWidth(formatPdfMoney(tick, general, { compact: true }))),
  );
  const leftPad = Math.min(30, Math.max(21, maxTickW + 5.2));
  const plotX = x + leftPad;
  const plotY = y + 20;
  const plotW = w - leftPad - 5;
  const plotH = h - 30;

  const valueToY = (val: number): number =>
    plotY + plotH - ((val - scale.min) / valRange) * plotH;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  for (const tick of scale.ticks) {
    const ty = valueToY(tick);
    if (tick === 0) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.35);
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
    }
    doc.line(plotX, ty, plotX + plotW, ty);
    doc.setTextColor(100, 116, 139);
    doc.text(formatPdfMoney(tick, general, { compact: true }), plotX - 1.8, ty + 1, { align: 'right' });
  }

  const zeroY = valueToY(0);
  const barColors: Record<string, [number, number, number]> = {
    pessimistic: [239, 68, 68],
    moderate: [0, 122, 255],
    optimistic: [16, 185, 129],
  };

  const slotW = plotW / Math.max(1, scenarios.length);
  const barW = Math.min(22, slotW * 0.48);

  scenarios.forEach(({ config, result: sRes }, idx) => {
    const centerX = plotX + (idx + 0.5) * slotW;
    const bx = centerX - barW / 2;
    const valY = valueToY(sRes.npv);
    const rectTop = Math.min(valY, zeroY);
    const rectH = Math.max(0.8, Math.abs(zeroY - valY));

    doc.setFillColor(...(barColors[config.key] ?? [0, 122, 255]));
    doc.roundedRect(bx, rectTop, barW, rectH, 1.2, 1.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);
    const valLabel = formatPdfMoney(sRes.npv, general, { compact: true });
    const labelY = sRes.npv >= 0 ? rectTop - 1.6 : rectTop + rectH + 3.2;
    doc.text(valLabel, centerX, labelY, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(51, 65, 85);
    doc.text(config.label, centerX, plotY + plotH + 7, { align: 'center' });
  });
}

function drawFinancialSummaryCard(
  doc: jsPDF,
  state: ProjectState,
  result: FeasibilityResult,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawChartCardFrame(
    doc,
    x,
    y,
    w,
    h,
    'Ringkasan Struktur Keuangan',
    `Akumulasi nilai nominal selama ${state.general.duration} tahun proyeksi`,
    [245, 158, 11],
  );

  const totalTax = result.cashFlows.reduce((sum, cf) => sum + cf.tax, 0);
  const items: { label: string; value: number; color: [number, number, number] }[] = [
    { label: 'Total Investasi & Modal Kerja', value: result.totalInvestmentNominal, color: [245, 158, 11] },
    { label: 'Total Pendapatan', value: result.totalRevenueNominal, color: [16, 185, 129] },
    { label: 'Total Biaya Operasional', value: result.totalOpexNominal, color: [99, 102, 241] },
    { label: `Total Pajak (${state.general.taxRate}%)`, value: totalTax, color: [100, 116, 139] },
    {
      label: 'Total Laba Bersih Kumulatif',
      value: result.totalNetProfitNominal,
      color: result.totalNetProfitNominal >= 0 ? [5, 150, 105] : [225, 29, 72],
    },
  ];

  const maxAbs = Math.max(1, ...items.map((item) => Math.abs(item.value)));
  let rowY = y + 17;
  const rowStep = (h - 21) / items.length;

  items.forEach((item) => {
    doc.setFillColor(...item.color);
    doc.circle(x + 5.5, rowY - 0.9, 1.0, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text(item.label, x + 8.0, rowY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(formatPdfMoney(item.value, state.general), x + w - 4.5, rowY, { align: 'right' });

    const trackY = rowY + 1.6;
    const trackW = w - 9;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(x + 4.5, trackY, trackW, 2.2, 0.8, 0.8, 'F');

    const fillW = Math.max(2, (Math.abs(item.value) / maxAbs) * trackW);
    doc.setFillColor(...item.color);
    doc.roundedRect(x + 4.5, trackY, fillW, 2.2, 0.8, 0.8, 'F');

    rowY += rowStep;
  });
}

function formatEscalationSummary(item: OperatingLineItem): string {
  if (item.hasManualPerYearEdits && !item.applyEscalationToManual) {
    return 'Input manual/thn';
  }
  if (item.escalationMode === 'none') {
    return 'Tanpa eskalasi';
  }
  if (item.escalationMode === 'fixed') {
    return `Tetap ${formatPercent(item.fixedEscalationRate, 1)}/thn`;
  }
  return 'Kustom per tahun';
}

function sanitizePdfAscii(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2248/g, '~')
    .replace(/\u2713/g, 'LAYAK')
    .replace(/\u00D7/g, 'x')
    .replace(/[\u00B7\u2022]/g, '|')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function addSectionHeader(
  doc: jsPDF,
  title: string,
  marginX: number,
  contentWidth: number,
  y = 16,
  accentRgb: [number, number, number] = [5, 150, 105],
): number {
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, y - 4.6, contentWidth, 7.6, 1.5, 1.5, 'F');
  doc.setFillColor(...accentRgb);
  doc.roundedRect(marginX, y - 4.6, 1.8, 7.6, 0.7, 0.7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.setTextColor(15, 23, 42);
  doc.text(title, marginX + 4.2, y + 0.5);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.32);
  doc.line(marginX, y + 3.6, marginX + contentWidth, y + 3.6);
  return y + 7.8;
}

function drawFourKpiStrip(
  doc: jsPDF,
  marginX: number,
  contentWidth: number,
  y: number,
  cards: Array<{
    title: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }>,
): number {
  const gap = 3.6;
  const cardW = (contentWidth - gap * 3) / 4;
  const prepared = cards.map((item) => {
    const innerW = cardW - 7.5;
    doc.setFont('helvetica', 'bold');
    let valFont = 10.2;
    doc.setFontSize(valFont);
    while (valFont > 7.2 && doc.getTextWidth(item.value) > innerW) {
      valFont = Number((valFont - 0.3).toFixed(2));
      doc.setFontSize(valFont);
    }
    const valLines = doc.getTextWidth(item.value) <= innerW
      ? [item.value]
      : (doc.splitTextToSize(item.value, innerW) as string[]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    const subLines = doc.splitTextToSize(item.sub, innerW) as string[];
    const neededH = Math.max(19.5, 8.8 + valLines.length * 4.0 + subLines.length * 2.9 + 2.4);
    return { item, valFont, valLines, subLines, neededH };
  });
  const cardH = Math.max(20, ...prepared.map((p) => p.neededH));

  prepared.forEach(({ item, valFont, valLines, subLines }, idx) => {
    const kx = marginX + idx * (cardW + gap);
    doc.setFillColor(229, 234, 242);
    doc.roundedRect(kx + 0.35, y + 0.45, cardW, cardH, 2.0, 2.0, 'F');
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.26);
    doc.roundedRect(kx, y, cardW, cardH, 2.0, 2.0, 'FD');

    doc.setFillColor(...item.accent);
    doc.roundedRect(kx + 0.3, y + 0.25, cardW - 0.6, 1.2, 0.55, 0.55, 'F');
    doc.circle(kx + 4.1, y + 4.8, 0.8, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(100, 116, 139);
    doc.text(item.title, kx + 6.0, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valFont);
    doc.setTextColor(15, 23, 42);
    valLines.forEach((line, lIdx) => {
      doc.text(line, kx + 3.8, y + 11.2 + lIdx * 4.0);
    });

    const subY = y + cardH - 3.0 - (subLines.length - 1) * 2.9;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    subLines.forEach((line, lIdx) => {
      doc.text(line, kx + 3.8, subY + lIdx * 2.9);
    });
  });

  return y + cardH + 4.8;
}

function formatSwitchingBadge(item: {
  key: SwitchingValueItem['key'];
  status: SwitchingValueItem['status'];
  deltaPct: number | null;
  thresholdValuePct: number | null;
}): string {
  if (item.status === 'not_applicable') return 'N/A';
  if (item.status === 'never_feasible') return 'Di luar rentang';
  if (item.status === 'always_feasible') {
    if (item.key === 'revenue') return '-100,0%';
    if (item.key === 'wacc') return '> 300,0%';
    return '> +400,0%';
  }
  if (item.key === 'wacc' && item.thresholdValuePct !== null) {
    return `Maks ${formatPercent(item.thresholdValuePct, 1)}`;
  }
  if (item.deltaPct !== null) {
    return item.deltaPct >= 0
      ? `+${formatPercent(item.deltaPct, 1)}`
      : formatPercent(item.deltaPct, 1);
  }
  return '-';
}

function drawTornadoChart(
  doc: jsPDF,
  general: GeneralParams,
  baseNpv: number,
  drivers: TornadoDriverItem[],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawChartCardFrame(
    doc,
    x,
    y,
    w,
    h,
    'Diagram Tornado Sensitivitas NPV (+-20%)',
    `Peringkat komponen paling berpengaruh terhadap NPV dasar (${formatPdfMoney(baseNpv, general)})`,
    [124, 58, 237],
  );

  drawLegendItems(doc, x + w - 4, y + 10.2, [
    { label: 'Dampak Negatif (NPV Turun)', color: [239, 68, 68] },
    { label: 'Dampak Positif (NPV Naik)', color: [16, 185, 129] },
  ]);

  const topDrivers = drivers.slice(0, 7);
  if (topDrivers.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada variasi komponen bernilai positif untuk Diagram Tornado.', x + 4.5, y + 24);
    return;
  }

  let maxAbsDelta = 1;
  for (const d of topDrivers) {
    maxAbsDelta = Math.max(maxAbsDelta, Math.abs(d.lowDelta), Math.abs(d.highDelta));
  }

  const labelW = 68;
  const valColW = 30;
  const spreadColW = 30;
  const barAreaX = x + labelW + valColW + 4;
  const barAreaW = w - labelW - valColW * 2 - spreadColW - 10;
  const centerX = barAreaX + barAreaW / 2;
  const halfBarW = barAreaW / 2 - 1;

  // Center baseline vertical guide
  const listTopY = y + 15.5;
  const rowStep = (h - 20) / topDrivers.length;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.setLineDashPattern([1.2, 1], 0);
  doc.line(centerX, listTopY, centerX, y + h - 4);
  doc.setLineDashPattern([], 0);

  topDrivers.forEach((driver, idx) => {
    const rowY = listTopY + idx * rowStep;
    const midY = rowY + rowStep * 0.48;

    // Subtle row divider
    if (idx > 0) {
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(x + 4, rowY - 0.5, x + w - 4, rowY - 0.5);
    }

    // Driver label: shrink slightly if needed or wrap across lines so full driver name is preserved
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const rawDriverName = sanitizePdfAscii(`${idx + 1}. ${driver.label}`);
    const maxLabelW = labelW - 3;
    let labelFontSize = 7.2;
    doc.setFontSize(labelFontSize);
    while (labelFontSize > 5.8 && doc.getTextWidth(rawDriverName) > maxLabelW) {
      labelFontSize = Number((labelFontSize - 0.3).toFixed(2));
      doc.setFontSize(labelFontSize);
    }
    if (doc.getTextWidth(rawDriverName) <= maxLabelW) {
      doc.text(rawDriverName, x + 4.5, midY + 1);
    } else {
      const wrapFontSize = Math.max(5.2, Math.min(6.2, rowStep * 0.62));
      doc.setFontSize(wrapFontSize);
      const wrappedLines = doc.splitTextToSize(rawDriverName, maxLabelW) as string[];
      const lineStep = Math.min(2.6, (rowStep - 1.2) / Math.max(1, wrappedLines.length));
      const blockTopY = midY - ((wrappedLines.length - 1) * lineStep) / 2 + 0.8;
      wrappedLines.forEach((line, lIdx) => {
        doc.text(line, x + 4.5, blockTopY + lIdx * lineStep);
      });
    }

    // Low NPV label
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(185, 28, 28);
    doc.text(formatPdfMoney(driver.lowNpv, general, { compact: true }), barAreaX - 2, midY + 1, {
      align: 'right',
    });

    // Track background
    const barH = Math.min(4.6, rowStep * 0.52);
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(barAreaX, midY - barH / 2, barAreaW, barH, 1, 1, 'F');

    // Left (Downside) bar
    const leftW = Math.max(0.8, Math.min(halfBarW, (Math.abs(driver.lowDelta) / maxAbsDelta) * halfBarW));
    doc.setFillColor(239, 68, 68);
    doc.roundedRect(centerX - leftW, midY - barH / 2 + 0.3, leftW, barH - 0.6, 0.5, 0.5, 'F');

    // Right (Upside) bar
    const rightW = Math.max(0.8, Math.min(halfBarW, (Math.abs(driver.highDelta) / maxAbsDelta) * halfBarW));
    doc.setFillColor(16, 185, 129);
    doc.roundedRect(centerX, midY - barH / 2 + 0.3, rightW, barH - 0.6, 0.5, 0.5, 'F');

    // High NPV label
    doc.setTextColor(21, 128, 61);
    doc.text(
      formatPdfMoney(driver.highNpv, general, { compact: true }),
      barAreaX + barAreaW + 2,
      midY + 1,
    );

    // Spread column
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Span ${formatPdfMoney(driver.spread, general, { compact: true })}`,
      x + w - 4.5,
      midY + 1,
      { align: 'right' },
    );
  });
}

function drawSensitivityMatrixCard(
  doc: jsPDF,
  general: GeneralParams,
  matrix: SensitivityMatrix2D,
  title: string,
  subtitle: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  drawChartCardFrame(doc, x, y, w, h, title, subtitle, [14, 165, 233]);

  const gridX = x + 4;
  const gridY = y + 14.5;
  const gridW = w - 8;
  const gridH = h - 19;

  const stubW = 24;
  const cellW = (gridW - stubW) / matrix.colValues.length;
  const headerH = 8.5;
  const cellH = (gridH - headerH) / Math.max(1, matrix.rowValues.length);

  // Corner cell
  doc.setFillColor(30, 41, 59);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(gridX, gridY, stubW, headerH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(255, 255, 255);
  doc.text('Rev \\ Uji', gridX + stubW / 2, gridY + 5.2, { align: 'center' });

  // Column headers
  matrix.colValues.forEach((colVal, cIdx) => {
    const cx = gridX + stubW + cIdx * cellW;
    doc.setFillColor(30, 41, 59);
    doc.rect(cx, gridY, cellW, headerH, 'FD');
    const colText =
      matrix.mode === 'revenue_vs_opex'
        ? `OpEx ${colVal > 0 ? `+${colVal}%` : `${colVal}%`}`
        : `WACC ${colVal.toFixed(1)}%`;
    doc.setTextColor(255, 255, 255);
    doc.text(colText, cx + cellW / 2, gridY + 5.2, { align: 'center' });
  });

  // Matrix rows
  matrix.cells.forEach((rowCells, rIdx) => {
    const ry = gridY + headerH + rIdx * cellH;
    const revDelta = matrix.rowValues[rIdx];

    // Row stub header
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(gridX, ry, stubW, cellH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Rev ${revDelta > 0 ? `+${revDelta}%` : `${revDelta}%`}`,
      gridX + stubW / 2,
      ry + cellH / 2 + 1,
      { align: 'center' },
    );

    rowCells.forEach((cell, cIdx) => {
      const cx = gridX + stubW + cIdx * cellW;
      let fill: [number, number, number] = [254, 242, 242];
      let textRgb: [number, number, number] = [185, 28, 28];
      let borderRgb: [number, number, number] = [226, 232, 240];
      let lineW = 0.2;

      if (cell.isBaseCase) {
        fill = [219, 234, 254];
        textRgb = [29, 78, 216];
        borderRgb = [37, 99, 235];
        lineW = 0.55;
      } else if (cell.overallFeasible) {
        fill = [236, 253, 245];
        textRgb = [21, 128, 61];
      } else if (cell.npv > 0) {
        fill = [255, 251, 235];
        textRgb = [180, 83, 9];
      }

      doc.setFillColor(...fill);
      doc.setDrawColor(...borderRgb);
      doc.setLineWidth(lineW);
      doc.rect(cx, ry, cellW, cellH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(...textRgb);
      doc.text(
        formatPdfMoney(cell.npv, general, { compact: true }),
        cx + cellW / 2,
        ry + cellH * 0.46,
        { align: 'center' },
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.4);
      doc.setTextColor(100, 116, 139);
      const subStr = cell.isBaseCase
        ? 'Basis'
        : cell.irr !== null
          ? `IRR ${formatPercent(cell.irr, 1)}`
          : 'IRR -';
      doc.text(subStr, cx + cellW / 2, ry + cellH * 0.77, { align: 'center' });
    });
  });
}

export function buildPdfDocument(state: ProjectState, result: FeasibilityResult): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 273mm on A4 landscape
  const headerRgb: [number, number, number] = result.overallFeasible
    ? [6, 78, 59]
    : [136, 19, 55];
  const headerAccent: [number, number, number] = result.overallFeasible
    ? [16, 185, 129]
    : [225, 29, 72];

  // ==========================================
  // HALAMAN 1: RINGKASAN EKSEKUTIF & SKENARIO
  // ==========================================
  drawPdfCorporateLogoBar(doc, marginX, 8, contentWidth, {
    rightBadgeText: 'LAPORAN KELAYAKAN INVESTASI',
    rightBadgeFill: headerRgb,
  });

  const g = state.general;
  const displayCurrency = normalizeCurrencyCode(g.displayCurrency);
  const rateToIdr = resolveCurrencyRateToIdr(displayCurrency, g);
  const zeroPdfMoney = formatPdfMoney(0, g);
  const fmtMoney = (amt: number, options?: { compact?: boolean }) => formatPdfMoney(amt, g, options);

  const rawTitle = sanitizePdfAscii(state.general.projectName.trim() || 'Proyek Tanpa Nama');
  const currencyMeta =
    displayCurrency === 'IDR'
      ? `Mata Uang: ${CURRENCY_META.IDR.code}`
      : `Mata Uang: ${CURRENCY_META[displayCurrency].code} (1 ${displayCurrency} = Rp ${rateToIdr.toLocaleString('id-ID')})`;
  const metaLine = sanitizePdfAscii(
    `Periode ${g.baseYear}-${g.baseYear + g.duration} (${g.duration} tahun) | WACC ${formatPercent(g.discountRate, 1)} | Pajak ${formatPercent(g.taxRate, 1)} | ${currencyMeta}`,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(rawTitle, contentWidth - 78) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const metaLines = doc.splitTextToSize(metaLine, contentWidth - 78) as string[];

  const titleLineH = 5.2;
  const metaLineH = 3.5;
  const metaTopOffset = 7.4 + titleLines.length * titleLineH + 1.4;
  const heroBannerH = Math.max(22, metaTopOffset + metaLines.length * metaLineH + 1.8);

  // Soft elevation shadow under hero banner
  doc.setFillColor(218, 224, 234);
  doc.roundedRect(marginX + 0.5, 21.1, contentWidth, heroBannerH, 3, 3, 'F');

  doc.setFillColor(...headerRgb);
  doc.roundedRect(marginX, 20.5, contentWidth, heroBannerH, 3, 3, 'F');

  // Subtle decorative geometric accent ring inside right edge
  doc.setFillColor(...headerAccent);
  doc.circle(pageWidth - marginX - 18, 20.5 + heroBannerH / 2, 10, 'F');
  doc.setFillColor(...headerRgb);
  doc.circle(pageWidth - marginX - 18, 20.5 + heroBannerH / 2, 6.5, 'F');

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.text('LAPORAN RINGKAS STUDI KELAYAKAN BISNIS', marginX + 5, 25.3);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  titleLines.forEach((line, idx) => {
    doc.text(line, marginX + 5, 31.2 + idx * titleLineH);
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(226, 232, 240);
  metaLines.forEach((line, idx) => {
    doc.text(line, marginX + 5, 20.5 + metaTopOffset + idx * metaLineH);
  });

  // Executive Status Badge Card on right side of Hero Banner
  const statusCardW = 58;
  const statusCardH = Math.min(16, heroBannerH - 4.4);
  const statusCardX = pageWidth - marginX - statusCardW - 4.5;
  const statusCardY = 20.5 + (heroBannerH - statusCardH) / 2;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(statusCardX, statusCardY, statusCardW, statusCardH, 2.2, 2.2, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(100, 116, 139);
  doc.text('KEPUTUSAN KELAYAKAN', statusCardX + statusCardW / 2, statusCardY + 4.8, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  const statusColor: [number, number, number] = result.overallFeasible ? [5, 150, 105] : [225, 29, 72];
  doc.setTextColor(...statusColor);
  doc.text(
    result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK',
    statusCardX + statusCardW / 2,
    statusCardY + statusCardH - 3.6,
    { align: 'center' },
  );

  // KPI Spotlight Cards (4 crisp cards matching Infografis visual language)
  const kpiGap = 3.6;
  const kpiCardW = (contentWidth - kpiGap * 3) / 4;
  const kpiY = 20.5 + heroBannerH + 3.2;
  const reportKpis: Array<{
    title: string;
    value: string;
    sub: string;
    status: string;
    ok: boolean;
    accent: [number, number, number];
    pillBg: [number, number, number];
    pillTxt: [number, number, number];
  }> = [
    {
      title: 'NET PRESENT VALUE (NPV)',
      value: fmtMoney(result.npv),
      sub: result.isNpvFeasible ? 'NPV > 0 (Nilai tambah positif)' : 'NPV <= 0 (Belum layak)',
      status: result.isNpvFeasible ? 'LAYAK' : 'TIDAK LAYAK',
      ok: result.isNpvFeasible,
      accent: [0, 122, 255],
      pillBg: result.isNpvFeasible ? [236, 253, 245] : [255, 241, 242],
      pillTxt: result.isNpvFeasible ? [6, 95, 70] : [159, 18, 57],
    },
    {
      title: 'INTERNAL RATE OF RETURN (IRR)',
      value: result.irr.value !== null ? formatPercent(result.irr.value) : 'Tidak ditemukan',
      sub: `Batas WACC ${formatPercent(g.discountRate, 1)}`,
      status: result.isIrrFeasible ? 'LAYAK' : 'TIDAK LAYAK',
      ok: result.isIrrFeasible,
      accent: [124, 58, 237],
      pillBg: result.isIrrFeasible ? [236, 253, 245] : [255, 241, 242],
      pillTxt: result.isIrrFeasible ? [6, 95, 70] : [159, 18, 57],
    },
    {
      title: 'PAYBACK PERIOD',
      value: sanitizePdfAscii(result.simplePayback.formatted),
      sub: `Terdiskonto: ${sanitizePdfAscii(result.discountedPayback.formatted)}`,
      status: result.isPaybackFeasible ? 'TERCAPAI' : 'MELEWATI',
      ok: result.isPaybackFeasible,
      accent: [245, 158, 11],
      pillBg: result.isPaybackFeasible ? [236, 253, 245] : [255, 241, 242],
      pillTxt: result.isPaybackFeasible ? [6, 95, 70] : [159, 18, 57],
    },
    {
      title: 'PROFITABILITY INDEX (PI)',
      value: formatIndex(result.pi),
      sub: 'Standar kelayakan > 1,00x',
      status: result.isPiFeasible ? 'LAYAK' : 'TIDAK LAYAK',
      ok: result.isPiFeasible,
      accent: [16, 185, 129],
      pillBg: result.isPiFeasible ? [236, 253, 245] : [255, 241, 242],
      pillTxt: result.isPiFeasible ? [6, 95, 70] : [159, 18, 57],
    },
  ];

  const kpiPrepared = reportKpis.map((item) => {
    const innerW = kpiCardW - 8;
    doc.setFont('helvetica', 'bold');
    let valFontSize = 10.6;
    doc.setFontSize(valFontSize);
    while (valFontSize > 7.4 && doc.getTextWidth(item.value) > innerW) {
      valFontSize = Number((valFontSize - 0.3).toFixed(2));
      doc.setFontSize(valFontSize);
    }
    const valLines = doc.getTextWidth(item.value) <= innerW
      ? [item.value]
      : (doc.splitTextToSize(item.value, innerW) as string[]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    const subLines = doc.splitTextToSize(item.sub, innerW - 18) as string[];
    const neededH = Math.max(21.5, 9.5 + valLines.length * 4.2 + subLines.length * 3.2 + 2.5);
    return { item, valFontSize, valLines, subLines, neededH };
  });
  const kpiCardH = Math.max(22, ...kpiPrepared.map((k) => k.neededH));

  kpiPrepared.forEach(({ item, valFontSize, valLines, subLines }, idx) => {
    const kx = marginX + idx * (kpiCardW + kpiGap);
    doc.setFillColor(229, 234, 242);
    doc.roundedRect(kx + 0.4, kpiY + 0.5, kpiCardW, kpiCardH, 2.2, 2.2, 'F');
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.28);
    doc.roundedRect(kx, kpiY, kpiCardW, kpiCardH, 2.2, 2.2, 'FD');

    doc.setFillColor(...item.accent);
    doc.roundedRect(kx + 0.3, kpiY + 0.25, kpiCardW - 0.6, 1.3, 0.6, 0.6, 'F');
    doc.circle(kx + 4.4, kpiY + 5.2, 0.85, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.title, kx + 6.4, kpiY + 5.9);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valFontSize);
    doc.setTextColor(15, 23, 42);
    valLines.forEach((line, lIdx) => {
      doc.text(line, kx + 4, kpiY + 11.8 + lIdx * 4.2);
    });

    const bottomRowY = kpiY + kpiCardH - 3.6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    subLines.forEach((line, lIdx) => {
      doc.text(line, kx + 4, bottomRowY - (subLines.length - 1 - lIdx) * 3.1);
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.0);
    const pillW = doc.getTextWidth(item.status) + 4.4;
    doc.setFillColor(...item.pillBg);
    doc.roundedRect(kx + kpiCardW - pillW - 3.5, bottomRowY - 3.0, pillW, 4.1, 2.0, 2.0, 'F');
    doc.setTextColor(...item.pillTxt);
    doc.text(item.status, kx + kpiCardW - 3.5 - pillW / 2, bottomRowY - 0.2, { align: 'center' });
  });

  // Conclusion Box with vertical accent bar
  let cursorY = kpiY + kpiCardH + 5.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Kesimpulan Analisis Otomatis', marginX, cursorY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(51, 65, 85);
  const conclusionLines = doc.splitTextToSize(result.conclusion, contentWidth - 10) as string[];
  const boxHeight = conclusionLines.length * 4.1 + 4.8;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cursorY + 2, contentWidth, boxHeight, 2, 2, 'FD');
  doc.setFillColor(...headerAccent);
  doc.roundedRect(marginX, cursorY + 2, 1.8, boxHeight, 0.8, 0.8, 'F');
  drawJustifiedLines(doc, conclusionLines, marginX + 5.2, cursorY + 6.2, contentWidth - 10, 4.1);

  cursorY += boxHeight + 6.0;

  // Scenario Comparison Table (explicit column widths summing to 273mm so NPV never wraps)
  const scenarios = calculateScenarioComparison(state);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Perbandingan Skenario (Pesimis, Moderat, Optimis)', marginX, cursorY);

  autoTable(doc, {
    startY: cursorY + 2.5,
    margin: { left: marginX, right: marginX },
    head: [['Skenario', 'Asumsi (Pend/Biaya)', 'NPV', 'IRR', 'Payback Sederhana', 'Payback Terdiskonto', 'PI', 'Status']],
    body: scenarios.map(({ config, result: sRes }) => [
      config.label,
      `${config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`} / ${config.opexDeltaPct >= 0 ? `+${config.opexDeltaPct}%` : `${config.opexDeltaPct}%`}`,
      fmtMoney(sRes.npv),
      sRes.irr.value !== null ? formatPercent(sRes.irr.value) : '-',
      sRes.simplePayback.formatted,
      sRes.discountedPayback.formatted,
      formatIndex(sRes.pi),
      sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK',
    ]),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, cellPadding: 2.2 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42], cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 27, halign: 'left', fontStyle: 'bold' },
      1: { cellWidth: 36, halign: 'right' },
      2: { cellWidth: 49, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 22, halign: 'right' },
      4: { cellWidth: 43, halign: 'right' },
      5: { cellWidth: 43, halign: 'right' },
      6: { cellWidth: 20, halign: 'right' },
      7: { cellWidth: 33, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if (data.column.index >= 1 && data.column.index <= 6) {
          data.cell.styles.halign = 'right';
        } else if (data.column.index === 7) {
          data.cell.styles.halign = 'center';
        }
      }
      if (data.section === 'body' && data.column.index === 7) {
        const text = String(data.cell.raw ?? '');
        data.cell.styles.textColor = text === 'LAYAK' ? [21, 128, 61] : [185, 28, 28];
      }
    },
  });

  cursorY = getLastAutoTableFinalY(doc, cursorY + 25) + 6;

  // Notes & Risks (if populated)
  const notes = state.notes;
  if (
    notes &&
    (notes.businessAssumptions.trim() || notes.targetMarket.trim() || notes.risks.length > 0)
  ) {
    if (cursorY > 168) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Catatan Asumsi Bisnis & Profil Risiko', marginX, cursorY);

    const noteRows: string[][] = [];
    if (notes.businessAssumptions.trim()) {
      noteRows.push(['Asumsi Utama Bisnis', notes.businessAssumptions.trim()]);
    }
    if (notes.targetMarket.trim()) {
      noteRows.push(['Target Pasar & Strategi', notes.targetMarket.trim()]);
    }

    if (noteRows.length > 0) {
      autoTable(doc, {
        startY: cursorY + 2.5,
        margin: { left: marginX, right: marginX },
        body: noteRows,
        theme: 'plain',
        styles: {
          lineWidth: { top: 0, bottom: 0.2, left: 0, right: 0 },
          lineColor: [226, 232, 240],
        },
        columnStyles: {
          0: { cellWidth: 48, fontStyle: 'bold', fillColor: [248, 250, 252] },
          1: { cellWidth: contentWidth - 48, halign: 'justify' },
        },
        bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59], cellPadding: 2.3 },
      });
      cursorY = getLastAutoTableFinalY(doc, cursorY + 18) + 4;
    }

    if (notes.risks.length > 0) {
      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [['Risiko Bisnis', 'Tingkat Dampak', 'Rencana Mitigasi']],
        body: notes.risks.map((r) => [r.risk || '-', r.level, r.mitigation || '-']),
        theme: 'striped',
        headStyles: { fillColor: [88, 86, 214], textColor: [255, 255, 255], fontSize: 8, cellPadding: 2.2 },
        bodyStyles: {
          fontSize: 7.8,
          textColor: [15, 23, 42],
          cellPadding: 2.1,
          lineWidth: { top: 0, bottom: 0.15, left: 0, right: 0 },
          lineColor: [226, 232, 240],
        },
        columnStyles: {
          0: { cellWidth: 78, halign: 'justify' },
          1: { cellWidth: 32, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: contentWidth - 110, halign: 'justify' },
        },
      });
    }
  }

  // ==========================================
  // HALAMAN 2: VISUALISASI GRAFIK KEUANGAN
  // ==========================================
  doc.addPage();
  addSectionHeader(doc, 'Visualisasi Grafik Keuangan & Kelayakan', marginX, contentWidth, 16);

  const topChartW = (contentWidth - 6) / 2;
  drawRevenueVsCostChart(doc, g, result, marginX, 22, topChartW, 85);
  drawCumulativeCashFlowChart(
    doc,
    g,
    result,
    state.general.duration,
    marginX + topChartW + 6,
    22,
    topChartW,
    85,
  );

  const bottomLeftW = 148;
  const bottomRightW = contentWidth - bottomLeftW - 6;
  drawScenarioNpvChart(doc, g, scenarios, marginX, 113, bottomLeftW, 75);
  drawFinancialSummaryCard(doc, state, result, marginX + bottomLeftW + 6, 113, bottomRightW, 75);

  // ==========================================
  // HALAMAN 3: RINCIAN PENDAPATAN, INVESTASI & BIAYA OPERASIONAL
  // ==========================================
  doc.addPage();
  let detailY = addSectionHeader(
    doc,
    'Rincian Struktur Pendapatan, Investasi & Biaya Operasional',
    marginX,
    contentWidth,
    16,
  );

  const opFlows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);
  const firstOpFlow = opFlows[0];
  const lastOpFlow = opFlows[opFlows.length - 1];
  const firstYrLabel = `Tahun 1 (${state.general.baseYear + 1})`;
  const lastYrLabel = `Tahun ${state.general.duration} (${state.general.baseYear + state.general.duration})`;

  // 3A. Rincian Sumber Pendapatan
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(5, 150, 105);
  doc.text(`1. Rincian Sumber Pendapatan (${state.revenues.length} sumber)`, marginX, detailY);

  const revTotalNominal = Math.max(0, result.totalRevenueNominal);
  const revDetailRows = state.revenues.map((item, idx) => {
    const y1 = firstOpFlow?.revenuesBySource[idx]?.amount ?? 0;
    const yN = lastOpFlow?.revenuesBySource[idx]?.amount ?? 0;
    const itemTotal = opFlows.reduce(
      (sum, cf) => sum + (cf.revenuesBySource[idx]?.amount ?? 0),
      0,
    );
    const sharePct = revTotalNominal > 0 ? (itemTotal / revTotalNominal) * 100 : 0;
    const revName = item.name.trim() || `Sumber Pendapatan #${idx + 1}`;
    const revNote = item.assumptionNote?.trim()
      ? `\nSumber: ${sanitizePdfAscii(item.assumptionNote.trim())}`
      : '';
    return [
      `${revName}${revNote}`,
      formatEscalationSummary(item),
      fmtMoney(y1),
      fmtMoney(yN),
      fmtMoney(itemTotal),
      formatPercent(sharePct, 1),
    ];
  });
  revDetailRows.push([
    'Total Pendapatan',
    '',
    fmtMoney(firstOpFlow?.totalRevenue ?? 0),
    fmtMoney(lastOpFlow?.totalRevenue ?? 0),
    fmtMoney(result.totalRevenueNominal),
    revTotalNominal > 0 ? '100,0%' : '0,0%',
  ]);

  autoTable(doc, {
    startY: detailY + 2,
    margin: { left: marginX, right: marginX },
    head: [['Sumber Pendapatan', 'Pola Eskalasi', firstYrLabel, lastYrLabel, `Total (${state.general.duration} Thn)`, 'Porsi']],
    body: revDetailRows,
    theme: 'striped',
    headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontSize: 7.8, cellPadding: 2.2 },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [15, 23, 42],
      cellPadding: 2.1,
      lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
      lineColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 83, halign: 'left' },
      1: { cellWidth: 40, halign: 'left' },
      2: { cellWidth: 42, halign: 'right' },
      3: { cellWidth: 42, halign: 'right' },
      4: { cellWidth: 46, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 20, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index >= 2) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.row.index === revDetailRows.length - 1) {
        data.cell.styles.fillColor = [236, 253, 245];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.lineWidth = { top: 0.35, bottom: 0.45, left: 0, right: 0 };
        data.cell.styles.lineColor = [5, 150, 105];
      }
    },
  });

  detailY = getLastAutoTableFinalY(doc, detailY + 30) + 6;
  const estInvH =
    14 +
    Math.min(
      5,
      state.investments.length + (state.general.initialWorkingCapital > 0 ? 1 : 0) + 1,
    ) *
      8.5;
  if (detailY + estInvH > pageHeight - 16) {
    doc.addPage();
    detailY = 16;
  }

  // 3B. Rincian Biaya Investasi (CapEx) & Penyusutan
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  const invCountLabel = `${state.investments.length} item${state.general.initialWorkingCapital > 0 ? ' + Modal Kerja' : ''}`;
  doc.text(`2. Rincian Biaya Investasi (CapEx) & Modal Kerja (${invCountLabel})`, marginX, detailY);

  const invSchedules = state.investments.map((item) =>
    computeItemDepreciation(
      item,
      state.general.duration,
      getCurrencyMultiplier(normalizeCurrencyCode(item.currency), state.general),
    ),
  );
  const invTotalWithWc = Math.max(0, result.totalInvestmentNominal);
  let totalDepAnnualRef = 0;
  let totalSalvage = 0;
  const invDetailRows = state.investments.map((item, idx) => {
    const sched = invSchedules[idx];
    const totalItemOutflow = sched.investmentOutflowByYear.reduce((s, v) => s + v, 0);
    const annualDep = item.isDepreciable
      ? Math.max(0, totalItemOutflow - sched.totalSalvageAtEnd) / Math.max(1, item.usefulLife)
      : 0;
    totalDepAnnualRef += annualDep;
    totalSalvage += sched.totalSalvageAtEnd;

    const lifeDesc = item.isDepreciable ? `Susut ${item.usefulLife} thn` : 'Non-susut';
    let schemeDesc = `Sekaligus (Thn 0) · ${lifeDesc}`;
    if (item.timingMode !== 'upfront') {
      const nonZeroStages = sched.investmentOutflowByYear
        .map((amt, yIdx) => ({ yIdx, amt }))
        .filter((entry) => entry.amt > 0);
      if (nonZeroStages.length > 0 && nonZeroStages.length <= 4) {
        const stageLines = nonZeroStages.map(
          (entry) => `Thn ${entry.yIdx}: ${fmtMoney(entry.amt)}`,
        );
        schemeDesc = `Bertahap · ${lifeDesc}\n${stageLines.join('\n')}`;
      } else {
        schemeDesc = `Bertahap (${nonZeroStages.length} tahap) · ${lifeDesc}`;
      }
    }
    const sharePct = invTotalWithWc > 0 ? (totalItemOutflow / invTotalWithWc) * 100 : 0;

    const invName = item.name.trim() || `Item Investasi #${idx + 1}`;
    const invNote = item.assumptionNote?.trim()
      ? `\nSumber: ${sanitizePdfAscii(item.assumptionNote.trim())}`
      : '';
    return [
      `${invName}${invNote}`,
      schemeDesc,
      fmtMoney(totalItemOutflow),
      item.isDepreciable ? fmtMoney(annualDep) : zeroPdfMoney,
      fmtMoney(sched.totalSalvageAtEnd),
      formatPercent(sharePct, 1),
    ];
  });

  if (state.general.initialWorkingCapital > 0) {
    const wcShare =
      invTotalWithWc > 0 ? (state.general.initialWorkingCapital / invTotalWithWc) * 100 : 0;
    invDetailRows.push([
      'Modal Kerja Awal',
      state.general.returnWorkingCapital ? 'Thn 0 · Kembali akhir proyek' : 'Thn 0 · Tidak dikembalikan',
      fmtMoney(state.general.initialWorkingCapital),
      zeroPdfMoney,
      state.general.returnWorkingCapital
        ? fmtMoney(state.general.initialWorkingCapital)
        : zeroPdfMoney,
      formatPercent(wcShare, 1),
    ]);
  }

  invDetailRows.push([
    'Total Investasi & Modal Kerja',
    '',
    fmtMoney(result.totalInvestmentNominal),
    fmtMoney(totalDepAnnualRef),
    fmtMoney(
      totalSalvage + (state.general.returnWorkingCapital ? state.general.initialWorkingCapital : 0),
    ),
    invTotalWithWc > 0 ? '100,0%' : '0,0%',
  ]);

  autoTable(doc, {
    startY: detailY + 2,
    margin: { left: marginX, right: marginX },
    head: [['Item Investasi', 'Skema, Umur & Jadwal', 'Total Investasi', 'Penyusutan / Thn', 'Nilai Sisa / Kembali', 'Porsi']],
    body: invDetailRows,
    theme: 'striped',
    headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255], fontSize: 7.8, cellPadding: 2.2 },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [15, 23, 42],
      cellPadding: 2.1,
      lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
      lineColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 74, halign: 'left' },
      1: { cellWidth: 53, halign: 'left' },
      2: { cellWidth: 44, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 41, halign: 'right' },
      4: { cellWidth: 41, halign: 'right' },
      5: { cellWidth: 20, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index >= 2) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.row.index === invDetailRows.length - 1) {
        data.cell.styles.fillColor = [255, 247, 237];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.lineWidth = { top: 0.35, bottom: 0.45, left: 0, right: 0 };
        data.cell.styles.lineColor = [217, 119, 6];
      }
    },
  });

  detailY = getLastAutoTableFinalY(doc, detailY + 32) + 6;
  const revSharingActive = Boolean(state.general.enableRevenueSharing);
  const revSharingRate = state.general.revenueSharingRate ?? 0;
  const opexCountDisplay = state.opex.length + (revSharingActive ? 1 : 0);
  const estOpexH = 14 + Math.min(5, opexCountDisplay + 1) * 8.2;
  if (detailY + estOpexH > pageHeight - 16) {
    doc.addPage();
    detailY = 16;
  }

  // 3C. Rincian Biaya Operasional (OpEx)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(79, 70, 229);
  doc.text(`3. Rincian Biaya Operasional (${opexCountDisplay} item)`, marginX, detailY);

  const opexTotalNominal = Math.max(0, result.totalOpexNominal);
  const opexDetailRows = state.opex.map((item, idx) => {
    const y1 = firstOpFlow?.opexByItem[idx]?.amount ?? 0;
    const yN = lastOpFlow?.opexByItem[idx]?.amount ?? 0;
    const itemTotal = opFlows.reduce(
      (sum, cf) => sum + (cf.opexByItem[idx]?.amount ?? 0),
      0,
    );
    const sharePct = opexTotalNominal > 0 ? (itemTotal / opexTotalNominal) * 100 : 0;
    const opexName = item.name.trim() || `Biaya Operasional #${idx + 1}`;
    const opexNote = item.assumptionNote?.trim()
      ? `\nSumber: ${sanitizePdfAscii(item.assumptionNote.trim())}`
      : '';
    return [
      `${opexName}${opexNote}`,
      formatEscalationSummary(item),
      fmtMoney(y1),
      fmtMoney(yN),
      fmtMoney(itemTotal),
      formatPercent(sharePct, 1),
    ];
  });
  if (revSharingActive) {
    const y1Rs = firstOpFlow?.revenueSharing ?? 0;
    const yNRs = lastOpFlow?.revenueSharing ?? 0;
    const rsShare = opexTotalNominal > 0 ? (result.totalRevenueSharingNominal / opexTotalNominal) * 100 : 0;
    opexDetailRows.push([
      `Revenue Sharing (${formatPercent(revSharingRate, 1)} Pend. Kotor)`,
      'Persentase pend. kotor',
      fmtMoney(y1Rs),
      fmtMoney(yNRs),
      fmtMoney(result.totalRevenueSharingNominal),
      formatPercent(rsShare, 1),
    ]);
  }
  opexDetailRows.push([
    'Total Biaya Operasional',
    '',
    fmtMoney(firstOpFlow?.totalOpex ?? 0),
    fmtMoney(lastOpFlow?.totalOpex ?? 0),
    fmtMoney(result.totalOpexNominal),
    opexTotalNominal > 0 ? '100,0%' : '0,0%',
  ]);

  autoTable(doc, {
    startY: detailY + 2,
    margin: { left: marginX, right: marginX },
    head: [['Item Biaya Operasional', 'Pola Eskalasi', firstYrLabel, lastYrLabel, `Total (${state.general.duration} Thn)`, 'Porsi']],
    body: opexDetailRows,
    theme: 'striped',
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontSize: 7.8, cellPadding: 2.2 },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [15, 23, 42],
      cellPadding: 2.1,
      lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
      lineColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 83, halign: 'left' },
      1: { cellWidth: 40, halign: 'left' },
      2: { cellWidth: 42, halign: 'right' },
      3: { cellWidth: 42, halign: 'right' },
      4: { cellWidth: 46, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 20, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index >= 2) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.row.index === opexDetailRows.length - 1) {
        data.cell.styles.fillColor = [238, 242, 255];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.lineWidth = { top: 0.35, bottom: 0.45, left: 0, right: 0 };
        data.cell.styles.lineColor = [79, 70, 229];
      }
    },
  });

  // ==========================================
  // HALAMAN RASIO KEUANGAN TAHUNAN
  // ==========================================
  const ratiosReport = computeAnnualFinancialRatios(state, result);
  if (ratiosReport.yearlyRatios.length > 0) {
    const ratioMetrics: {
      label: string;
      getVal: (r: (typeof ratiosReport.yearlyRatios)[number]) => number | null;
      avg: number | null;
      highlight?: boolean;
    }[] = [
      { label: 'EBITDA Margin (%)', getVal: (r) => r.ebitdaMarginPct, avg: ratiosReport.summary.avgEbitdaMarginPct, highlight: true },
      { label: 'EBIT Margin (%)', getVal: (r) => r.ebitMarginPct, avg: ratiosReport.summary.avgEbitMarginPct },
      { label: 'Net Profit Margin (%)', getVal: (r) => r.netMarginPct, avg: ratiosReport.summary.avgNetMarginPct, highlight: true },
      { label: 'Rasio Biaya Ops / BOPO (%)', getVal: (r) => r.operatingRatioPct, avg: ratiosReport.summary.avgOperatingRatioPct },
      { label: 'Return on Assets / ROA (%)', getVal: (r) => r.roaPct, avg: ratiosReport.summary.avgRoaPct },
      { label: 'ROIC (%)', getVal: (r) => r.roicPct, avg: ratiosReport.summary.avgRoicPct, highlight: true },
      { label: 'Return atas CapEx (%)', getVal: (r) => r.capexReturnPct, avg: ratiosReport.summary.avgCapexReturnPct },
      { label: 'Konversi Kas (OCF / EBITDA)', getVal: (r) => r.cashConversionPct, avg: ratiosReport.summary.avgCashConversionPct },
    ];

    const fmtRatioCell = (v: number | null) => (v === null || !Number.isFinite(v) ? '-' : formatPercent(v, 1));
    const ratioLabelW = 62;
    const ratioAvgW = 28;
    const ratioYearsAvail = contentWidth - ratioLabelW - ratioAvgW;
    const ratioYearsPerChunk = Math.max(1, Math.min(10, Math.floor(ratioYearsAvail / 20)));

    for (let startIdx = 0; startIdx < ratiosReport.yearlyRatios.length; startIdx += ratioYearsPerChunk) {
      const endIdx = Math.min(ratiosReport.yearlyRatios.length, startIdx + ratioYearsPerChunk);
      const chunkRatios = ratiosReport.yearlyRatios.slice(startIdx, endIdx);

      doc.addPage();
      let ratioY = addSectionHeader(
        doc,
        ratiosReport.yearlyRatios.length > ratioYearsPerChunk
          ? `Rasio Keuangan Tahunan (Tahun ${chunkRatios[0].yearIndex} - ${chunkRatios[chunkRatios.length - 1].yearIndex})`
          : 'Rasio Keuangan Tahunan (Profitabilitas, Efisiensi & Pengembalian Modal)',
        marginX,
        contentWidth,
        16,
        [14, 116, 144],
      );

      if (startIdx === 0) {
        const bestYrText = ratiosReport.summary.bestMarginYear
          ? `Thn ${ratiosReport.summary.bestMarginYear.yearIndex} (${fmtRatioCell(ratiosReport.summary.bestMarginYear.netMarginPct)})`
          : '-';
        const trendDelta = ratiosReport.summary.marginTrendDeltaPct;
        const trendText =
          trendDelta !== null
            ? `${trendDelta >= 0 ? '+' : ''}${formatPercent(trendDelta, 1)} poin`
            : '-';

        ratioY = drawFourKpiStrip(doc, marginX, contentWidth, ratioY, [
          {
            title: 'RATA-RATA MARGIN EBITDA',
            value: fmtRatioCell(ratiosReport.summary.avgEbitdaMarginPct),
            sub: `EBIT Margin: ${fmtRatioCell(ratiosReport.summary.avgEbitMarginPct)}`,
            accent: [16, 185, 129],
          },
          {
            title: 'RATA-RATA NET MARGIN',
            value: fmtRatioCell(ratiosReport.summary.avgNetMarginPct),
            sub: `Konversi Kas: ${fmtRatioCell(ratiosReport.summary.avgCashConversionPct)}`,
            accent: [0, 122, 255],
          },
          {
            title: 'EFISIENSI BOPO & ROIC',
            value: `${fmtRatioCell(ratiosReport.summary.avgOperatingRatioPct)} | ${fmtRatioCell(ratiosReport.summary.avgRoicPct)}`,
            sub: `ROA Rata-rata: ${fmtRatioCell(ratiosReport.summary.avgRoaPct)}`,
            accent: [124, 58, 237],
          },
          {
            title: 'MARGIN TERBAIK & TREN',
            value: bestYrText,
            sub: `Tren Net Margin: ${trendText}`,
            accent: [14, 116, 144],
          },
        ]);
      }

      const ratioColW = ratioYearsAvail / chunkRatios.length;
      const ratioColStyles: Record<number, { halign?: 'left' | 'right'; fontStyle?: 'bold' | 'normal'; cellWidth?: number }> = {
        0: { halign: 'left', fontStyle: 'bold', cellWidth: ratioLabelW },
      };
      for (let c = 1; c <= chunkRatios.length; c++) {
        ratioColStyles[c] = { halign: 'right', cellWidth: ratioColW };
      }
      ratioColStyles[chunkRatios.length + 1] = {
        halign: 'right',
        fontStyle: 'bold',
        cellWidth: ratioAvgW,
      };

      autoTable(doc, {
        startY: ratioY,
        margin: { left: marginX, right: marginX },
        head: [[
          'Indikator Rasio Keuangan',
          ...chunkRatios.map((r) => `Thn ${r.yearIndex}\n(${r.calendarYear})`),
          'Rata-rata',
        ]],
        body: ratioMetrics.map((m) => [
          m.label,
          ...chunkRatios.map((r) => fmtRatioCell(m.getVal(r))),
          fmtRatioCell(m.avg),
        ]),
        theme: 'striped',
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontSize: 7.6,
          halign: 'right',
          cellPadding: 2.3,
        },
        bodyStyles: {
          fontSize: 7.8,
          textColor: [15, 23, 42],
          cellPadding: 2.2,
          lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
          lineColor: [226, 232, 240],
        },
        columnStyles: ratioColStyles,
        didParseCell: (data) => {
          if (data.section === 'head' && data.column.index === 0) {
            data.cell.styles.halign = 'left';
          }
          if (data.section === 'body') {
            const meta = ratioMetrics[data.row.index];
            if (meta?.highlight) {
              data.cell.styles.fillColor = [240, 253, 250];
              data.cell.styles.fontStyle = 'bold';
            }
            if (data.column.index > 0) {
              const rawText = String(data.cell.raw ?? '');
              if (rawText.startsWith('-')) {
                data.cell.styles.textColor = [185, 28, 28];
              }
            }
          }
        },
      });
    }
  }

  // ==========================================
  // HALAMAN ANALISIS BEP, MARGIN OF SAFETY & SWITCHING VALUE
  // ==========================================
  const bepReport = computeBreakEvenAndSwitching(state, result);
  doc.addPage();
  let bepY = addSectionHeader(
    doc,
    'Analisis Titik Impas (BEP), Margin of Safety & Switching Value (NPV)',
    marginX,
    contentWidth,
    16,
    [14, 165, 233],
  );

  bepY = drawFourKpiStrip(doc, marginX, contentWidth, bepY, [
    {
      title: 'RATA-RATA PENDAPATAN / THN',
      value: fmtMoney(bepReport.avgProjectedRevenue),
      sub: `Horizon ${g.duration} tahun operasional`,
      accent: [16, 185, 129],
    },
    {
      title: 'BEP KAS (EBITDA = 0)',
      value: bepReport.avgBepEbitdaRevenue !== null ? fmtMoney(bepReport.avgBepEbitdaRevenue) : '-',
      sub: 'Omzet minimal penutup biaya tunai',
      accent: [14, 165, 233],
    },
    {
      title: 'BEP LABA USAHA (EBIT = 0)',
      value: bepReport.avgBepEbitRevenue !== null ? fmtMoney(bepReport.avgBepEbitRevenue) : '-',
      sub: 'Termasuk beban penyusutan aset',
      accent: [99, 102, 241],
    },
    {
      title: 'MARGIN OF SAFETY (KAS)',
      value: bepReport.avgMarginOfSafetyEbitdaPct !== null ? formatPercent(bepReport.avgMarginOfSafetyEbitdaPct, 1) : '-',
      sub: `EBIT MoS: ${bepReport.avgMarginOfSafetyEbitPct !== null ? formatPercent(bepReport.avgMarginOfSafetyEbitPct, 1) : '-'}`,
      accent: [245, 158, 11],
    },
  ]);

  if (bepReport.unitSummary) {
    const us = bepReport.unitSummary;
    const unitBannerText = sanitizePdfAscii(
      `Titik Impas Berbasis Unit (${us.itemName}): Target Thn 1 = ${Math.round(us.plannedYear1Volume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel} (Harga ${fmtMoney(us.effectiveUnitPriceIdr)}) | BEP Kas = ${
        us.bepEbitdaVolume !== null
          ? `${Math.ceil(us.bepEbitdaVolume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel}`
          : '-'
      } | BEP Laba Usaha = ${
        us.bepEbitVolume !== null
          ? `${Math.ceil(us.bepEbitVolume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel}`
          : '-'
      }`,
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    const unitBannerLines = doc.splitTextToSize(unitBannerText, contentWidth - 7) as string[];
    const unitBannerH = Math.max(8, unitBannerLines.length * 3.8 + 3.4);
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(147, 197, 253);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, bepY, contentWidth, unitBannerH, 1.5, 1.5, 'FD');
    doc.setTextColor(30, 64, 175);
    drawJustifiedLines(doc, unitBannerLines, marginX + 3.5, bepY + 4.8, contentWidth - 7, 3.8);
    bepY += unitBannerH + 3.5;
  } else {
    bepY += 2;
  }

  // Switching Values Table (NPV = 0)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Batas Aman Kelayakan (Switching Value: NPV = 0)', marginX, bepY);

  autoTable(doc, {
    startY: bepY + 2,
    margin: { left: marginX, right: marginX },
    head: [[
      'Variabel Pengujian',
      'Basis',
      'Batas Aman (NPV = 0)',
      'Status Ketahanan',
      'Interpretasi Toleransi',
    ]],
    body: bepReport.switchingValues.map((sw) => {
      const npvCrit = sw.criteria.npv;
      const statusText =
        npvCrit.status === 'not_applicable'
          ? 'TIDAK BERLAKU'
          : npvCrit.status === 'always_feasible'
            ? 'SANGAT AMAN'
            : npvCrit.isSafeBuffer
              ? 'AMAN'
              : 'RENTAN';
      return [
        sanitizePdfAscii(sw.label),
        sanitizePdfAscii(sw.baselineDisplay),
        sanitizePdfAscii(formatSwitchingBadge({ key: sw.key, ...npvCrit })),
        statusText,
        sanitizePdfAscii(npvCrit.interpretation),
      ];
    }),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 7.5, cellPadding: 2 },
    bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42], cellPadding: 2 },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold' },
      1: { cellWidth: 28, halign: 'right' },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 32, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: contentWidth - 146, halign: 'justify' },
    },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if (data.column.index === 1 || data.column.index === 2) {
          data.cell.styles.halign = 'right';
        } else if (data.column.index === 3) {
          data.cell.styles.halign = 'center';
        }
      }
      if (data.section === 'body' && (data.column.index === 2 || data.column.index === 3)) {
        const sw = bepReport.switchingValues[data.row.index];
        if (!sw) return;
        const crit = sw.criteria.npv;
        if (crit.status !== 'not_applicable') {
          data.cell.styles.textColor = crit.isSafeBuffer ? [21, 128, 61] : [185, 28, 28];
        } else {
          data.cell.styles.textColor = [100, 116, 139];
        }
      }
    },
  });

  bepY = getLastAutoTableFinalY(doc, bepY + 32) + 6;
  const estBepRowsH = 14 + Math.min(bepReport.yearlyRows.length, 4) * 7.0;
  if (bepY + estBepRowsH > pageHeight - 16) {
    doc.addPage();
    bepY = 16;
  }

  // Annual BEP & Margin of Safety Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Proyeksi Titik Impas (BEP) & Margin of Safety per Tahun', marginX, bepY);

  autoTable(doc, {
    startY: bepY + 2,
    margin: { left: marginX, right: marginX },
    showHead: 'everyPage',
    head: [[
      'Periode',
      'Pendapatan Rencana',
      'Biaya Ops Tetap',
      'BEP Kas (EBITDA=0)',
      'BEP Laba Usaha (EBIT=0)',
      'MoS Kas',
      'MoS Laba Usaha',
    ]],
    body: bepReport.yearlyRows.map((row) => [
      `Thn ${row.yearIndex} (${row.calendarYear})`,
      fmtMoney(row.projectedRevenue),
      fmtMoney(row.fixedOpex),
      row.bepEbitdaRevenue !== null ? fmtMoney(row.bepEbitdaRevenue) : '-',
      row.bepEbitRevenue !== null ? fmtMoney(row.bepEbitRevenue) : '-',
      row.marginOfSafetyEbitdaPct !== null ? formatPercent(row.marginOfSafetyEbitdaPct, 1) : '-',
      row.marginOfSafetyEbitPct !== null ? formatPercent(row.marginOfSafetyEbitPct, 1) : '-',
    ]),
    theme: 'striped',
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontSize: 7.6, cellPadding: 2.2, halign: 'right' },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [15, 23, 42],
      cellPadding: 2.0,
      halign: 'right',
      lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
      lineColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 34, halign: 'left', fontStyle: 'bold' },
      1: { cellWidth: 46 },
      2: { cellWidth: 43 },
      3: { cellWidth: 46, fontStyle: 'bold' },
      4: { cellWidth: 46 },
      5: { cellWidth: 29, fontStyle: 'bold' },
      6: { cellWidth: 29 },
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 0) {
        data.cell.styles.halign = 'left';
      }
      if (data.section === 'body' && (data.column.index === 5 || data.column.index === 6)) {
        const raw = String(data.cell.raw ?? '');
        if (raw.startsWith('-')) {
          data.cell.styles.textColor = [185, 28, 28];
        } else if (raw !== '-') {
          data.cell.styles.textColor = [21, 128, 61];
        }
      }
    },
  });

  // ==========================================
  // HALAMAN DIAGRAM TORNADO & MATRIKS SENSITIVITAS 2D
  // ==========================================
  const tornadoDrivers = computeTornadoAnalysis(state, 20, result);
  const matrixRevOpex = computeSensitivityMatrix2D(state, 'revenue_vs_opex');
  const matrixRevWacc = computeSensitivityMatrix2D(state, 'revenue_vs_wacc');

  doc.addPage();
  addSectionHeader(
    doc,
    'Analisis Sensitivitas Lanjutan: Diagram Tornado & Matriks Kelayakan 2D',
    marginX,
    contentWidth,
    16,
    [124, 58, 237],
  );

  drawTornadoChart(doc, g, result.npv, tornadoDrivers, marginX, 22, contentWidth, 73);

  const matrixW = (contentWidth - 6) / 2;
  drawSensitivityMatrixCard(
    doc,
    g,
    matrixRevOpex,
    'Matriks 2D: Pendapatan vs Biaya Operasional',
    'Hijau = Layak (4 kriteria), Kuning = NPV > 0, Merah = NPV <= 0, Biru = Basis',
    marginX,
    99,
    matrixW,
    97,
  );
  drawSensitivityMatrixCard(
    doc,
    g,
    matrixRevWacc,
    'Matriks 2D: Pendapatan vs Tingkat Diskonto (WACC)',
    'Uji ketahanan proyek terhadap perubahan omzet dan biaya modal (WACC)',
    marginX + matrixW + 6,
    99,
    matrixW,
    97,
  );

  // ==========================================
  // HALAMAN BERIKUTNYA: TABEL PROYEKSI ARUS KAS LENGKAP PER ITEM + KOLOM TOTAL/AKHIR
  // ==========================================
  const allRows: {
    label: string;
    values: string[];
    totalValue: string;
    highlight?: 'subtle' | 'strong';
    isSubItem?: boolean;
  }[] = [
    ...state.revenues.map((rev, idx) => {
      const sum = result.cashFlows.reduce((s, cf) => s + (cf.revenuesBySource[idx]?.amount ?? 0), 0);
      return {
        label: `Pendapatan: ${rev.name.trim() || `Sumber #${idx + 1}`}`,
        values: result.cashFlows.map((cf) => fmtMoney(cf.revenuesBySource[idx]?.amount ?? 0)),
        totalValue: fmtMoney(sum),
        isSubItem: true,
      };
    }),
    {
      label: 'Total Pendapatan',
      values: result.cashFlows.map((cf) => fmtMoney(cf.totalRevenue)),
      totalValue: fmtMoney(result.totalRevenueNominal),
      highlight: 'subtle',
    },
    ...state.opex.map((cost, idx) => {
      const sum = result.cashFlows.reduce((s, cf) => s + (cf.opexByItem[idx]?.amount ?? 0), 0);
      return {
        label: `Biaya: ${cost.name.trim() || `Item #${idx + 1}`}`,
        values: result.cashFlows.map((cf) => fmtMoney(cf.opexByItem[idx]?.amount ?? 0)),
        totalValue: fmtMoney(sum),
        isSubItem: true,
      };
    }),
    ...(revSharingActive
      ? [
          {
            label: `Biaya: Revenue Sharing (${formatPercent(revSharingRate, 1)})`,
            values: result.cashFlows.map((cf) => fmtMoney(cf.revenueSharing)),
            totalValue: fmtMoney(result.totalRevenueSharingNominal),
            isSubItem: true,
          },
        ]
      : []),
    {
      label: 'Total Biaya Operasional',
      values: result.cashFlows.map((cf) => fmtMoney(cf.totalOpex)),
      totalValue: fmtMoney(result.totalOpexNominal),
      highlight: 'subtle',
    },
    {
      label: 'EBITDA',
      values: result.cashFlows.map((cf) => fmtMoney(cf.ebitda)),
      totalValue: fmtMoney(result.cashFlows.reduce((s, cf) => s + cf.ebitda, 0)),
      highlight: 'subtle',
    },
    {
      label: 'Penyusutan (Garis Lurus)',
      values: result.cashFlows.map((cf) => fmtMoney(cf.depreciation)),
      totalValue: fmtMoney(result.cashFlows.reduce((s, cf) => s + cf.depreciation, 0)),
    },
    {
      label: 'Laba Kena Pajak',
      values: result.cashFlows.map((cf) => fmtMoney(cf.taxableIncome)),
      totalValue: fmtMoney(result.cashFlows.reduce((s, cf) => s + cf.taxableIncome, 0)),
    },
    {
      label: `Pajak (${state.general.taxRate}%)`,
      values: result.cashFlows.map((cf) => fmtMoney(cf.tax)),
      totalValue: fmtMoney(result.cashFlows.reduce((s, cf) => s + cf.tax, 0)),
    },
    {
      label: 'Laba Bersih',
      values: result.cashFlows.map((cf) => fmtMoney(cf.netIncome)),
      totalValue: fmtMoney(result.totalNetProfitNominal),
      highlight: 'subtle',
    },
    ...state.investments.map((item, idx) => {
      const sum = result.cashFlows.reduce(
        (s, _, yIdx) => s + (invSchedules[idx]?.investmentOutflowByYear[yIdx] ?? 0),
        0,
      );
      return {
        label: `Investasi: ${item.name.trim() || `Item #${idx + 1}`}`,
        values: result.cashFlows.map((_, yIdx) => {
          const amt = invSchedules[idx]?.investmentOutflowByYear[yIdx] ?? 0;
          return amt > 0 ? fmtMoney(-amt) : zeroPdfMoney;
        }),
        totalValue: sum > 0 ? fmtMoney(-sum) : zeroPdfMoney,
        isSubItem: true,
      };
    }),
    ...(state.general.initialWorkingCapital > 0
      ? [
          {
            label: 'Investasi: Modal Kerja Awal',
            values: result.cashFlows.map((cf) =>
              cf.yearIndex === 0
                ? fmtMoney(-state.general.initialWorkingCapital)
                : zeroPdfMoney,
            ),
            totalValue: fmtMoney(-state.general.initialWorkingCapital),
            isSubItem: true,
          },
        ]
      : []),
    {
      label: 'Total Investasi & Modal Kerja',
      values: result.cashFlows.map((cf) =>
        cf.investmentOutflow > 0 ? fmtMoney(-cf.investmentOutflow) : zeroPdfMoney,
      ),
      totalValue: result.totalInvestmentNominal > 0 ? fmtMoney(-result.totalInvestmentNominal) : zeroPdfMoney,
      highlight: 'subtle',
    },
    {
      label: 'Nilai Sisa & Pengembalian MK',
      values: result.cashFlows.map((cf) =>
        fmtMoney(cf.salvageInflow + cf.workingCapitalReturnInflow),
      ),
      totalValue: fmtMoney(
        result.cashFlows.reduce((s, cf) => s + cf.salvageInflow + cf.workingCapitalReturnInflow, 0),
      ),
    },
    {
      label: 'Arus Kas Bersih (NCF)',
      values: result.cashFlows.map((cf) => fmtMoney(cf.netCashFlow)),
      totalValue: fmtMoney(result.cashFlows.reduce((s, cf) => s + cf.netCashFlow, 0)),
      highlight: 'strong',
    },
    {
      label: 'Arus Kas Kumulatif',
      values: result.cashFlows.map((cf) => fmtMoney(cf.cumulativeCashFlow)),
      totalValue: fmtMoney(result.cashFlows[result.cashFlows.length - 1]?.cumulativeCashFlow ?? 0),
    },
    {
      label: 'Faktor Diskonto',
      values: result.cashFlows.map((cf) => cf.discountFactor.toFixed(4)),
      totalValue: '-',
    },
    {
      label: 'PV Arus Kas',
      values: result.cashFlows.map((cf) => fmtMoney(cf.pvCashFlow)),
      totalValue: fmtMoney(result.npv),
    },
    {
      label: 'PV Kumulatif (NPV)',
      values: result.cashFlows.map((cf) => fmtMoney(cf.cumulativePv)),
      totalValue: fmtMoney(result.npv),
      highlight: 'strong',
    },
  ];

  // Measure widest string so no numeric cell ever wraps onto multiple lines
  const tableFontSize = 7.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tableFontSize);

  const labelPad = 4.5;
  const maxLabelW = Math.max(
    48,
    ...allRows.map((r) => doc.getTextWidth(r.label) + labelPad),
  );
  const labelColWidth = Math.min(62, Math.ceil(maxLabelW));

  const cellPad = 4.2; // left+right cellPadding (1.8 * 2) + 0.6mm safety margin
  let maxValueW = Math.max(
    doc.getTextWidth('Thn 30 (2055)') + cellPad,
    doc.getTextWidth('Total / Akhir') + cellPad,
  );
  for (const row of allRows) {
    for (const val of [...row.values, row.totalValue]) {
      const w = doc.getTextWidth(val) + cellPad;
      if (w > maxValueW) maxValueW = w;
    }
  }
  const minDataColWidth = Math.max(30, Math.ceil(maxValueW));
  const availableForYears = contentWidth - labelColWidth;
  const maxColsTotal = Math.max(2, Math.floor(availableForYears / minDataColWidth));

  const totalYearsCount = result.cashFlows.length;
  let startIdx = 0;
  while (startIdx < totalYearsCount) {
    const remainingYears = totalYearsCount - startIdx;
    const includeTotalCol = remainingYears + 1 <= maxColsTotal;
    const chunkYearCount = includeTotalCol
      ? remainingYears
      : remainingYears === maxColsTotal
        ? Math.max(1, maxColsTotal - 1)
        : maxColsTotal;
    const endIdx = Math.min(totalYearsCount, startIdx + chunkYearCount);
    const chunkFlows = result.cashFlows.slice(startIdx, endIdx);

    doc.addPage();
    let tableY = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);

    const chunkSuffix =
      startIdx > 0 || !includeTotalCol
        ? ` (Tahun ${chunkFlows[0].yearIndex} - ${chunkFlows[chunkFlows.length - 1].yearIndex})`
        : '';
    doc.text(`Tabel Proyeksi Arus Kas per Tahun${chunkSuffix}`, marginX, tableY);
    tableY += 3.2;

    const cfHeaders = [
      'Komponen Proyeksi',
      ...chunkFlows.map((cf) => `Thn ${cf.yearIndex}\n(${cf.calendarYear})`),
      ...(includeTotalCol ? ['Total /\nAkhir'] : []),
    ];

    const cfBody = allRows.map((row) => [
      row.label,
      ...row.values.slice(startIdx, endIdx),
      ...(includeTotalCol ? [row.totalValue] : []),
    ]);

    const totalDataCols = chunkFlows.length + (includeTotalCol ? 1 : 0);
    const dataColWidth = availableForYears / totalDataCols;
    const colStyles: Record<
      number,
      { halign?: 'left' | 'right' | 'center'; fontStyle?: 'bold' | 'normal'; cellWidth?: number }
    > = {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: labelColWidth },
    };
    for (let c = 1; c < cfHeaders.length; c++) {
      const isTotalSummaryCol = includeTotalCol && c === cfHeaders.length - 1;
      colStyles[c] = {
        halign: 'right',
        fontStyle: isTotalSummaryCol ? 'bold' : 'normal',
        cellWidth: dataColWidth,
      };
    }

    autoTable(doc, {
      startY: tableY,
      margin: { left: marginX, right: marginX },
      head: [cfHeaders],
      body: cfBody,
      theme: 'striped',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontSize: tableFontSize,
        halign: 'right',
        cellPadding: 2.2,
      },
      bodyStyles: {
        fontSize: tableFontSize,
        textColor: [15, 23, 42],
        cellPadding: 1.85,
        lineWidth: { top: 0, bottom: 0.14, left: 0, right: 0 },
        lineColor: [226, 232, 240],
      },
      columnStyles: colStyles,
      didParseCell: (data) => {
        if (data.section === 'head' && data.column.index === 0) {
          data.cell.styles.halign = 'left';
        }
        if (data.section === 'body') {
          const rowMeta = allRows[data.row.index];
          const isTotalSummaryCol = includeTotalCol && data.column.index === cfHeaders.length - 1;
          if (rowMeta?.highlight === 'strong') {
            data.cell.styles.fillColor = [236, 253, 245];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.lineWidth = { top: 0.3, bottom: 0.4, left: 0, right: 0 };
            data.cell.styles.lineColor = [16, 185, 129];
          } else if (rowMeta?.highlight === 'subtle') {
            data.cell.styles.fillColor = [241, 245, 249];
            data.cell.styles.fontStyle = 'bold';
          } else if (isTotalSummaryCol) {
            data.cell.styles.fillColor = [248, 250, 252];
          } else if (rowMeta?.isSubItem && data.column.index === 0) {
            data.cell.styles.fontStyle = 'normal';
            data.cell.styles.textColor = [51, 65, 85];
          }

          if (data.column.index > 0) {
            const rawText = String(data.cell.raw ?? '');
            if (rawText.startsWith('-')) {
              data.cell.styles.textColor = [185, 28, 28];
            } else if (rowMeta?.highlight === 'strong' && rawText !== zeroPdfMoney) {
              data.cell.styles.textColor = [21, 128, 61];
            }
          }
        }
      },
    });
    startIdx = endIdx;
  }

  // ==========================================
  // HALAMAN TERAKHIR: METODOLOGI & ASUMSI KURS
  // ==========================================
  doc.addPage();
  let methY = addSectionHeader(
    doc,
    'Metodologi Perhitungan & Asumsi Kurs Valas',
    marginX,
    contentWidth,
    16,
  );

  const usedForeignCurrencies = new Set<string>();
  if (isForeignCurrency(displayCurrency)) usedForeignCurrencies.add(displayCurrency);
  state.revenues.forEach((r) => {
    if (r.currency && isForeignCurrency(r.currency)) usedForeignCurrencies.add(r.currency);
  });
  state.investments.forEach((inv) => {
    if (inv.currency && isForeignCurrency(inv.currency)) usedForeignCurrencies.add(inv.currency);
  });
  state.opex.forEach((o) => {
    if (o.currency && isForeignCurrency(o.currency)) usedForeignCurrencies.add(o.currency);
  });

  const fxSummaryLines = FOREIGN_CURRENCIES.filter((c) => usedForeignCurrencies.has(c)).map(
    (code) => `1 ${code} = Rp ${Math.round(resolveCurrencyRateToIdr(code, g)).toLocaleString('id-ID')}`,
  );
  const fxPolicyDesc =
    fxSummaryLines.length > 0
      ? `${fxSummaryLines.join(' | ')} (Sumber: ${sanitizePdfAscii(g.exchangeRatesSource || 'Kurs Referensi')})`
      : 'Seluruh pos pendapatan, investasi, dan biaya operasional dihitung dalam Rupiah (IDR).';

  const methodologyRows: string[][] = [
    [
      'Metode Evaluasi Investasi',
      `Discounted Cash Flow (DCF) selama ${g.duration} tahun (${g.baseYear}-${g.baseYear + g.duration}) pada WACC ${formatPercent(g.discountRate, 1)}. Kriteria layak: NPV > 0, IRR > WACC, PI > 1,00x, dan Payback <= ${g.duration} tahun.`,
    ],
    [
      'Penyusutan Aset Tetap (CapEx)',
      'Metode Garis Lurus (Straight-Line) atas biaya perolehan aset disusutkan dikurangi nilai sisa selama umur ekonomis aset.',
    ],
    [
      'Pajak & Kompensasi Rugi Fiskal',
      `Tarif PPh Badan ${formatPercent(g.taxRate, 1)} | Kompensasi Rugi Fiskal (Loss Carry-Forward): ${
        g.enableLossCarryForward ? 'Aktif (rugi tahun sebelumnya mengurangi laba kena pajak)' : 'Nonaktif'
      }.`,
    ],
    [
      'Modal Kerja & Skema Bagi Hasil',
      `Modal Kerja Awal: ${fmtMoney(g.initialWorkingCapital)} (${
        g.returnWorkingCapital ? 'dikembalikan penuh di akhir proyek' : 'tidak dikembalikan'
      }) | Revenue Sharing: ${
        g.enableRevenueSharing
          ? `Aktif (${formatPercent(g.revenueSharingRate ?? 0, 1)} dari pendapatan kotor)`
          : 'Tidak aktif'
      }.`,
    ],
    ['Asumsi Kurs Valuta Asing', fxPolicyDesc],
  ];

  autoTable(doc, {
    startY: methY,
    margin: { left: marginX, right: marginX },
    head: [['Aspek Metodologi & Kebijakan', 'Keterangan & Parameter Model yang Diterapkan']],
    body: methodologyRows,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8, cellPadding: 2.3 },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [30, 41, 59],
      cellPadding: 2.4,
      lineWidth: { top: 0, bottom: 0.16, left: 0, right: 0 },
      lineColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 68, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { cellWidth: contentWidth - 68, halign: 'justify' },
    },
  });

  methY = getLastAutoTableFinalY(doc, methY + 60) + 8;
  if (methY > pageHeight - 16) {
    doc.addPage();
    methY = 16;
  }

  const reportDateStr = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Tanggal Penyusunan Laporan: ${reportDateStr}`, marginX, methY);

  // Top bleed accent & running header/footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(...headerRgb);
    doc.rect(0, 0, pageWidth, 1.8, 'F');

    if (p >= 2) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(100, 116, 139);
      doc.text(sanitizePdfAscii(rawTitle), marginX, 7.2);
      doc.setFont('helvetica', 'normal');
      doc.text('Laporan Studi Kelayakan Investasi', pageWidth - marginX, 7.2, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.22);
      doc.line(marginX, 8.8, pageWidth - marginX, 8.8);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Amanah, Kompeten, Harmonis, Loyal, Adaptif, Kolaboratif',
      marginX,
      pageHeight - 5.6,
    );
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Feasibility Study Calculator | Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 5.6,
      { align: 'right' },
    );
  }

  return doc;
}

export async function exportToPdf(state: ProjectState, result: FeasibilityResult): Promise<void> {
  await ensurePdfCorporateLogosLoaded();
  const doc = buildPdfDocument(state, result);
  const filename = `${sanitizeFileSlug(state.general.projectName)}-laporan-kelayakan.pdf`;
  doc.save(filename);
}

export {
  buildInfographicPdfDocument,
  buildNarrativePdfDocument,
  buildFallbackNarrativeMarkdown,
};

export async function exportInfographicToPdf(
  state: ProjectState,
  result: FeasibilityResult,
): Promise<void> {
  await ensurePdfCorporateLogosLoaded();
  const doc = buildInfographicPdfDocument(state, result);
  const filename = `${sanitizeFileSlug(state.general.projectName)}-infografis-kelayakan.pdf`;
  doc.save(filename);
}

export async function exportNarrativeTextToPdf(
  state: ProjectState,
  result: FeasibilityResult,
  markdownContent: string,
): Promise<void> {
  await saveNarrativePdfFile(state, result, markdownContent);
}

export async function exportNarrativeToPdf(
  state: ProjectState,
  result: FeasibilityResult,
): Promise<{ usedAi: boolean }> {
  const projectContext = buildFsAiContext(state, result);
  const promptText = buildDetailedNarrativePrompt(state, result);
  const { markdown, usedAi } = await generateNarrativeMarkdownWithFallback(
    state,
    result,
    projectContext,
    promptText,
  );
  await saveNarrativePdfFile(state, result, markdown);
  return { usedAi };
}
