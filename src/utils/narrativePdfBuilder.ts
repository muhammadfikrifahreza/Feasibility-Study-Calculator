import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CurrencyCode,
  FeasibilityResult,
  GeneralParams,
  ProjectState,
} from '../types/feasibility';
import {
  computeBreakEvenAndSwitching,
  computeTornadoAnalysis,
} from './advancedAnalysis';
import {
  CURRENCY_META,
  FOREIGN_CURRENCIES,
  isForeignCurrency,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from './currencies';
import { computeExecutiveMetrics } from './executiveMetrics';
import { computeEscalatedSeries, getCurrencyMultiplier } from './feasibilityEngine';
import { computeAnnualFinancialRatios } from './financialRatios';
import { formatIndex, formatPercent } from './formatters';
import {
  drawPdfCorporateLogoBar,
  ensurePdfCorporateLogosLoaded,
} from './pdfCorporateLogos';

type Rgb = [number, number, number];

const PAGE_W = 210; // A4 Portrait
const PAGE_H = 297;
const MARGIN_X = 14;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 182mm
const BOTTOM_LIMIT_Y = PAGE_H - 18; // Leave room for footer
const TOP_CONTINUATION_Y = 17.5;

const COLORS = {
  ink: [15, 23, 42] as Rgb,
  inkSub: [51, 65, 85] as Rgb,
  inkMuted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  surface: [248, 250, 252] as Rgb,
  shadow: [230, 235, 243] as Rgb,
  emerald: [5, 150, 105] as Rgb,
  deepEmerald: [6, 78, 59] as Rgb,
  emeraldLight: [236, 253, 245] as Rgb,
  rose: [225, 29, 72] as Rgb,
  deepRose: [136, 19, 55] as Rgb,
  roseLight: [255, 241, 242] as Rgb,
  blue: [37, 99, 235] as Rgb,
  blueLight: [239, 246, 255] as Rgb,
  purple: [124, 58, 237] as Rgb,
  amber: [217, 119, 6] as Rgb,
  amberLight: [254, 243, 199] as Rgb,
  slateDark: [15, 23, 42] as Rgb,
};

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
    .replace(/[ \t]+/g, ' ');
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

interface InlineRun {
  text: string;
  bold: boolean;
}

function parseInlineRuns(raw: string): InlineRun[] {
  const cleaned = sanitizePdfAscii(raw.replace(/`([^`]+)`/g, '$1'));
  const parts = cleaned.split(/(\*\*[^*]+\*\*)/g);
  const runs: InlineRun[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), bold: true });
    } else {
      // Strip stray single-asterisk italic markers cleanly
      runs.push({ text: part.replace(/(^|\s)\*([^\s*][^*]*)\*(?=\s|[.,;:!?)]|$)/g, '$1$2'), bold: false });
    }
  }
  return runs;
}

interface StyledWord {
  text: string;
  bold: boolean;
  width: number;
}

function wrapRunsToLines(
  doc: jsPDF,
  runs: InlineRun[],
  maxWidth: number,
  fontSize: number,
): StyledWord[][] {
  doc.setFontSize(fontSize);
  const words: StyledWord[] = [];

  for (const run of runs) {
    doc.setFont('helvetica', run.bold ? 'bold' : 'normal');
    // Preserve spaces attached to tokens so inline spacing stays accurate
    const tokens = run.text.split(/(\s+)/);
    for (const tok of tokens) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) {
        words.push({
          text: ' ',
          bold: run.bold,
          width: doc.getTextWidth(' '),
        });
        continue;
      }
      const w = doc.getTextWidth(tok);
      if (w <= maxWidth) {
        words.push({ text: tok, bold: run.bold, width: w });
      } else {
        // Hard-split oversized tokens (e.g., long URLs or uninterrupted numbers)
        let chunk = '';
        for (const ch of tok) {
          const nextChunk = chunk + ch;
          if (doc.getTextWidth(nextChunk) > maxWidth && chunk.length > 0) {
            words.push({
              text: chunk,
              bold: run.bold,
              width: doc.getTextWidth(chunk),
            });
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        if (chunk) {
          words.push({
            text: chunk,
            bold: run.bold,
            width: doc.getTextWidth(chunk),
          });
        }
      }
    }
  }

  const lines: StyledWord[][] = [];
  let currentLine: StyledWord[] = [];
  let currentWidth = 0;

  for (const word of words) {
    if (word.text === ' ' && currentLine.length === 0) {
      continue;
    }
    if (currentWidth + word.width > maxWidth && currentLine.length > 0) {
      // Trim trailing space on wrapped line
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].text === ' ') {
        currentLine.pop();
      }
      if (currentLine.length > 0) {
        lines.push(currentLine);
      }
      currentLine = word.text === ' ' ? [] : [word];
      currentWidth = word.text === ' ' ? 0 : word.width;
    } else {
      currentLine.push(word);
      currentWidth += word.width;
    }
  }

  while (currentLine.length > 0 && currentLine[currentLine.length - 1].text === ' ') {
    currentLine.pop();
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines;
}

type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] };

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => sanitizePdfAscii(cell.replace(/\*\*/g, '').replace(/`/g, '').trim()));
}

function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || /^---+$/.test(trimmed)) {
      i += 1;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparator(lines[i])) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      if (headers.length > 0) {
        blocks.push({ type: 'table', headers, rows });
      }
      continue;
    }

    // Blockquote callout (> ...)
    if (/^>\s*/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s*/.test(lines[i].trim())) {
        const cleanedQuote = lines[i].trim().replace(/^>\s*/, '').trim();
        if (cleanedQuote) quoteLines.push(cleanedQuote);
        i += 1;
      }
      if (quoteLines.length > 0) {
        blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        text: headingMatch[2].replace(/\*\*/g, '').trim(),
      });
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^>\s*/.test(lines[i].trim()) &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim())
    ) {
      if (
        lines[i].trim().includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        break;
      }
      paraLines.push(lines[i].trim());
      i += 1;
    }

    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function getLastAutoTableFinalY(doc: jsPDF, fallback: number): number {
  const internal = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof internal.lastAutoTable?.finalY === 'number'
    ? internal.lastAutoTable.finalY
    : fallback;
}

export function buildFallbackNarrativeMarkdown(
  state: ProjectState,
  result: FeasibilityResult,
): string {
  const g = state.general;
  const projectName = g.projectName.trim() || 'Proyek Tanpa Nama';
  const duration = Math.max(1, Math.min(30, Math.round(g.duration || 1)));
  const displayCurrency = normalizeCurrencyCode(g.displayCurrency);
  const fmtMoney = (amt: number): string => formatPdfMoney(amt, g);

  const metrics = computeExecutiveMetrics(state, result);
  const ratioReport = computeAnnualFinancialRatios(state, result);
  const bepReport = computeBreakEvenAndSwitching(state, result);
  const tornadoDrivers = computeTornadoAnalysis(state, 20, result).slice(0, 5);

  const currencyLabel =
    displayCurrency === 'IDR'
      ? CURRENCY_META.IDR.name
      : `${CURRENCY_META[displayCurrency].name} (${displayCurrency}, 1 ${displayCurrency} = Rp ${Math.round(resolveCurrencyRateToIdr(displayCurrency, g)).toLocaleString('id-ID')})`;

  const lines: string[] = [];

  lines.push('## 1. Pendahuluan, Profil Proyek & Asumsi Dasar');
  lines.push(
    `Laporan ini menyajikan evaluasi kelayakan finansial komprehensif untuk proyek **${projectName}** dengan horizon analisis selama **${duration} tahun operasional** (${g.baseYear} hingga ${g.baseYear + duration}). Perhitungan arus kas terdiskonto (Discounted Cash Flow) menggunakan tingkat diskonto (WACC) sebesar **${formatPercent(g.discountRate, 2)}**, tarif pajak penghasilan badan sebesar **${formatPercent(g.taxRate, 2)}**, dan mata uang pelaporan **${currencyLabel}**.`,
  );
  lines.push(
    `- **Kebijakan Pajak & Modal Kerja:** Kompensasi rugi fiskal (loss carry-forward) berstatus **${g.enableLossCarryForward ? 'Aktif' : 'Nonaktif'}**. Modal kerja awal yang dialokasikan pada Tahun ke-0 sebesar **${fmtMoney(g.initialWorkingCapital)}** (${g.returnWorkingCapital ? 'dikembalikan penuh pada akhir periode proyek' : 'tidak dikembalikan di akhir proyek'}).`,
  );
  if (g.enableRevenueSharing) {
    lines.push(
      `- **Skema Bagi Hasil (Revenue Sharing):** Aktif sebesar **${formatPercent(g.revenueSharingRate ?? 0, 2)}** dari pendapatan kotor tahunan.`,
    );
  }
  if (state.notes?.businessAssumptions?.trim()) {
    lines.push(`- **Asumsi Bisnis Utama:** ${state.notes.businessAssumptions.trim()}`);
  }
  if (state.notes?.targetMarket?.trim()) {
    lines.push(`- **Target Pasar & Strategi:** ${state.notes.targetMarket.trim()}`);
  }

  lines.push('');
  lines.push('## 2. Kebutuhan Investasi & Struktur Permodalan');
  if (state.investments.length === 0 && g.initialWorkingCapital <= 0) {
    lines.push(
      'Belum terdapat pos belanja modal (CapEx) atau modal kerja awal yang diinputkan dalam model proyek ini.',
    );
  } else {
    lines.push(
      `Total kebutuhan dana investasi nominal proyek mencapai **${fmtMoney(result.totalInvestmentNominal)}** (termasuk belanja modal aset tetap dan modal kerja awal), dengan nilai kini (Present Value) investasi sebesar **${fmtMoney(result.pvInvestment)}**.`,
    );
    state.investments.forEach((item, idx) => {
      const mult = getCurrencyMultiplier(item.currency, g);
      const nom =
        item.timingMode === 'upfront'
          ? (item.upfrontAmount ?? 0) * mult
          : Array.from({ length: duration + 1 }, (_, y) => (item.stagedAmounts[y] ?? 0) * mult).reduce(
              (a, b) => a + b,
              0,
            );
      const scheme = item.timingMode === 'upfront' ? 'Sekaligus di Tahun 0' : 'Bertahap per tahun';
      const depDesc = item.isDepreciable
        ? `disusutkan garis lurus ${item.usefulLife} tahun (nilai sisa ${fmtMoney((item.salvageValue ?? 0) * mult)})`
        : 'aset tidak disusutkan';
      lines.push(
        `- **${item.name.trim() || `Investasi #${idx + 1}`}:** **${fmtMoney(nom)}** (${scheme}, ${depDesc}).`,
      );
    });
  }

  lines.push('');
  lines.push('## 3. Proyeksi Pendapatan, Biaya Operasional & Arus Kas');
  lines.push(
    `Selama **${duration} tahun**, proyek diproyeksikan membukukan total pendapatan nominal sebesar **${fmtMoney(result.totalRevenueNominal)}** dan total biaya operasional nominal sebesar **${fmtMoney(result.totalOpexNominal)}**${result.totalRevenueSharingNominal > 0 ? ` (termasuk beban bagi hasil sebesar **${fmtMoney(result.totalRevenueSharingNominal)}**)` : ''}. Secara kumulatif, laba bersih nominal mencapai **${fmtMoney(result.totalNetProfitNominal)}**.`,
  );
  if (state.revenues.length > 0) {
    lines.push('- **Kontributor Pendapatan Utama:**');
    state.revenues.forEach((item, idx) => {
      const series = computeEscalatedSeries(
        item,
        duration,
        1,
        getCurrencyMultiplier(item.currency, g),
      );
      const total = series.reduce((s, v) => s + v, 0);
      const share = result.totalRevenueNominal > 0 ? (total / result.totalRevenueNominal) * 100 : 0;
      lines.push(
        `  - ${item.name.trim() || `Pendapatan #${idx + 1}`}: **${fmtMoney(total)}** (${formatPercent(share, 1)} dari total pendapatan; Tahun 1 ${fmtMoney(series[0] ?? 0)} -> Tahun ${duration} ${fmtMoney(series[duration - 1] ?? 0)}).`,
      );
    });
  }
  if (state.opex.length > 0) {
    lines.push('- **Struktur Biaya Operasional Utama:**');
    state.opex.forEach((item, idx) => {
      const series = computeEscalatedSeries(
        item,
        duration,
        1,
        getCurrencyMultiplier(item.currency, g),
      );
      const total = series.reduce((s, v) => s + v, 0);
      const share = result.totalOpexNominal > 0 ? (total / result.totalOpexNominal) * 100 : 0;
      lines.push(
        `  - ${item.name.trim() || `OpEx #${idx + 1}`}: **${fmtMoney(total)}** (${formatPercent(share, 1)} dari total biaya operasional).`,
      );
    });
  }
  if (metrics.peakRevenueYear || metrics.peakNetCashFlowYear) {
    const peakParts: string[] = [];
    if (metrics.peakRevenueYear) {
      peakParts.push(
        `puncak pendapatan terjadi pada **Tahun ${metrics.peakRevenueYear.yearIndex} (${metrics.peakRevenueYear.calendarYear})** sebesar **${fmtMoney(metrics.peakRevenueYear.amount)}**`,
      );
    }
    if (metrics.peakNetCashFlowYear) {
      peakParts.push(
        `puncak arus kas bersih operasional terjadi pada **Tahun ${metrics.peakNetCashFlowYear.yearIndex} (${metrics.peakNetCashFlowYear.calendarYear})** sebesar **${fmtMoney(metrics.peakNetCashFlowYear.amount)}**`,
      );
    }
    lines.push(`Dari sisi dinamika tahunan, ${peakParts.join(' dan ')}.`);
  }

  lines.push('');
  lines.push('## 4. Evaluasi Kelayakan Finansial (NPV, IRR, Payback, PI)');
  lines.push(
    `Berdasarkan empat kriteria kelayakan utama, proyek ini dinyatakan **${result.overallFeasible ? 'LAYAK' : 'BELUM LAYAK'}** (${metrics.feasibleCriteriaCount} dari 4 kriteria terpenuhi):`,
  );
  lines.push(
    `- **Net Present Value (NPV):** **${fmtMoney(result.npv)}** (${result.isNpvFeasible ? 'Memenuhi syarat > 0; menghasilkan nilai tambah bersih di atas biaya modal' : 'Belum memenuhi syarat > 0'}). PV arus kas masuk operasional tercatat **${fmtMoney(result.pvOperatingInflow)}** dibanding PV investasi **${fmtMoney(result.pvInvestment)}**.`,
  );
  lines.push(
    `- **Internal Rate of Return (IRR):** **${result.irr.value !== null ? formatPercent(result.irr.value, 2) : 'Tidak ditemukan'}** dibanding batas WACC **${formatPercent(g.discountRate, 2)}**${metrics.irrSpreadPct !== null ? ` (selisih **${metrics.irrSpreadPct >= 0 ? '+' : ''}${formatPercent(metrics.irrSpreadPct, 2)}**)` : ''} -> **${result.isIrrFeasible ? 'Layak' : 'Belum Layak'}**.`,
  );
  lines.push(
    `- **Payback Period:** Pemulihan modal nominal tercapai dalam **${result.simplePayback.formatted}**, sedangkan pemulihan modal terdiskonto (Discounted Payback) tercatat **${result.discountedPayback.formatted}** -> **${result.isPaybackFeasible ? 'Layak (kembali dalam masa proyek)' : 'Belum tercapai dalam masa proyek'}**.`,
  );
  lines.push(
    `- **Profitability Index (PI):** **${formatIndex(result.pi)}** (${result.isPiFeasible ? 'Layak > 1,00x' : 'Belum memenuhi batas > 1,00x'}).`,
  );
  lines.push(
    `> **Sorotan Efisiensi Modal:** Setiap satuan investasi yang ditanamkan berpotensi menghasilkan nilai kini arus kas masuk sebesar **${formatIndex(result.pi)}**, dengan cakupan pengembalian modal nominal pada **${result.simplePayback.formatted}** dibanding horizon proyek **${duration} tahun**.`,
  );

  lines.push('');
  lines.push('## 5. Kinerja Rasio Keuangan & Titik Impas (BEP)');
  lines.push(
    `Rata-rata efisiensi operasional selama masa proyek menunjukkan **Margin EBITDA ${ratioReport.summary.avgEbitdaMarginPct !== null ? formatPercent(ratioReport.summary.avgEbitdaMarginPct, 1) : 'N/A'}**, **Margin EBIT ${ratioReport.summary.avgEbitMarginPct !== null ? formatPercent(ratioReport.summary.avgEbitMarginPct, 1) : 'N/A'}**, **Margin Laba Bersih ${ratioReport.summary.avgNetMarginPct !== null ? formatPercent(ratioReport.summary.avgNetMarginPct, 1) : 'N/A'}**, dan **Operating Ratio ${ratioReport.summary.avgOperatingRatioPct !== null ? formatPercent(ratioReport.summary.avgOperatingRatioPct, 1) : 'N/A'}**. Dari sisi imbal hasil aset dan modal, rata-rata **ROA sebesar ${ratioReport.summary.avgRoaPct !== null ? formatPercent(ratioReport.summary.avgRoaPct, 1) : 'N/A'}** dan **ROIC sebesar ${ratioReport.summary.avgRoicPct !== null ? formatPercent(ratioReport.summary.avgRoicPct, 1) : 'N/A'}**, dengan ROI kumulatif sederhana **${formatPercent(metrics.roiPct, 1)}**.`,
  );
  lines.push(
    `Pada analisis titik impas tahunan, rata-rata pendapatan proyeksi sebesar **${fmtMoney(bepReport.avgProjectedRevenue)}/tahun** dibandingkan titik impas kas (BEP EBITDA = 0) sebesar **${bepReport.avgBepEbitdaRevenue !== null ? fmtMoney(bepReport.avgBepEbitdaRevenue) : 'N/A'}/tahun** (Margin of Safety Kas **${bepReport.avgMarginOfSafetyEbitdaPct !== null ? formatPercent(bepReport.avgMarginOfSafetyEbitdaPct, 1) : 'N/A'}**) dan BEP Laba Usaha (EBIT = 0) sebesar **${bepReport.avgBepEbitRevenue !== null ? fmtMoney(bepReport.avgBepEbitRevenue) : 'N/A'}/tahun**.`,
  );

  lines.push('');
  lines.push('## 6. Analisis Sensitivitas, Skenario & Batas Aman');
  lines.push(
    'Pengujian ketahanan proyek pada tiga skenario strategis menghasilkan profil berikut:',
  );
  metrics.scenarios.forEach((sc) => {
    lines.push(
      `- **Skenario ${sc.config.label}** (Pendapatan ${sc.config.revenueDeltaPct >= 0 ? `+${sc.config.revenueDeltaPct}%` : `${sc.config.revenueDeltaPct}%`}, OpEx ${sc.config.opexDeltaPct >= 0 ? `+${sc.config.opexDeltaPct}%` : `${sc.config.opexDeltaPct}%`}): NPV **${fmtMoney(sc.result.npv)}**, IRR **${sc.result.irr.value !== null ? formatPercent(sc.result.irr.value, 2) : '-'}**, Payback **${sc.result.simplePayback.formatted}**, Status **${sc.result.overallFeasible ? 'Layak' : 'Tidak Layak'}**.`,
    );
  });
  if (tornadoDrivers.length > 0) {
    lines.push(
      `Berdasarkan Diagram Tornado (+-20%), variabel paling sensitif yang paling memengaruhi NPV berturut-turut adalah ${tornadoDrivers
        .slice(0, 3)
        .map((d) => `**${d.label}** (rentang dampak ${fmtMoney(d.spread)})`)
        .join(', ')}.`,
    );
  }
  bepReport.switchingValues.forEach((sw) => {
    lines.push(`- **Batas Aman ${sw.label}:** ${sw.interpretation}`);
  });
  const pessScenario = metrics.scenarios.find((s) => s.config.key === 'pessimistic');
  if (pessScenario) {
    lines.push(
      `> **Catatan Ketahanan Skenario:** Pada kondisi tekanan skenario **${pessScenario.config.label}**, NPV tercatat **${fmtMoney(pessScenario.result.npv)}** (${pessScenario.result.overallFeasible ? 'tetap mempertahankan kelayakan finansial' : 'menunjukkan area sensitivitas yang perlu dimitigasi'}) dengan IRR **${pessScenario.result.irr.value !== null ? formatPercent(pessScenario.result.irr.value, 2) : 'N/A'}**.`,
    );
  }

  lines.push('');
  lines.push('## 7. Risiko Utama, Mitigasi & Kesimpulan Rekomendasi');
  if (state.notes?.risks && state.notes.risks.length > 0) {
    state.notes.risks.forEach((r, idx) => {
      lines.push(
        `${idx + 1}. **[Dampak ${r.level}] ${r.risk || 'Risiko Proyek'}:** ${r.mitigation || 'Belum ada rencana mitigasi spesifik tercatat.'}`,
      );
    });
  } else {
    lines.push(
      '- Belum ada daftar risiko kualitatif yang dicatat secara khusus; tetap disarankan mengawal sensitivitas target pendapatan, disiplin biaya operasional, serta jadwal realisasi belanja modal.',
    );
  }
  lines.push('');
  lines.push(
    `**Kesimpulan & Rekomendasi Akhir:** ${result.conclusion} ${
      result.overallFeasible
        ? 'Manajemen dapat melanjutkan ke tahap eksekusi dan persetujuan pendanaan dengan tetap memantau komponen biaya dan target pendapatan paling sensitif secara berkala.'
        : 'Disarankan melakukan peninjauan ulang struktur investasi awal, efisiensi biaya operasional, atau skema peningkatan pendapatan hingga indikator NPV, IRR, Payback, dan PI memenuhi ambang kelayakan.'
    }`,
  );

  return lines.join('\n');
}

export function buildNarrativePdfDocument(
  state: ProjectState,
  result: FeasibilityResult,
  markdownContent: string,
  options?: { title?: string; subtitle?: string },
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const g = state.general;
  const projectName = g.projectName.trim() || 'Proyek Tanpa Nama';
  const displayCurrency = normalizeCurrencyCode(g.displayCurrency);
  const rateToIdr = resolveCurrencyRateToIdr(displayCurrency, g);
  const headerRgb: Rgb = result.overallFeasible ? COLORS.emerald : COLORS.rose;
  const heroDeepRgb: Rgb = result.overallFeasible ? COLORS.deepEmerald : COLORS.deepRose;
  const heroRingOuterRgb: Rgb = result.overallFeasible ? [16, 104, 80] : [165, 32, 72];
  const heroRingInnerRgb: Rgb = result.overallFeasible ? [22, 124, 96] : [188, 44, 88];
  const heroDividerRgb: Rgb = result.overallFeasible ? [52, 158, 125] : [214, 72, 112];

  // ==========================================
  // PAGE 1 HEADER: CORPORATE LOGO BAR + HERO + KPI STRIP
  // ==========================================
  const logoBarH = drawPdfCorporateLogoBar(doc, MARGIN_X, 9, CONTENT_W, {
    rightBadgeText: 'LAPORAN NARASI KELAYAKAN',
    rightBadgeFill: headerRgb,
  });

  const bannerY = 9 + logoBarH + 3.2;
  const rawHeroTitle = sanitizePdfAscii(options?.title || projectName);
  const subtitleText = sanitizePdfAscii(options?.subtitle || 'RINGKASAN NARATIF STUDI KELAYAKAN BISNIS');

  const currencyMeta =
    displayCurrency === 'IDR'
      ? `Mata Uang: ${CURRENCY_META.IDR.code}`
      : `Mata Uang: ${CURRENCY_META[displayCurrency].code} (1 ${displayCurrency} = Rp ${Math.round(rateToIdr).toLocaleString('id-ID')})`;
  const metaLine = sanitizePdfAscii(
    `Periode ${g.baseYear}-${g.baseYear + g.duration} (${g.duration} Thn) | WACC ${formatPercent(g.discountRate, 1)} | Pajak ${formatPercent(g.taxRate, 1)} | ${currencyMeta}`,
  );

  const badgeW = 48;
  const textMaxW = CONTENT_W - badgeW - 14;

  doc.setFont('helvetica', 'bold');
  const titleFontSize = 12.6;
  doc.setFontSize(titleFontSize);
  const titleLines = doc.splitTextToSize(rawHeroTitle, textMaxW) as string[];

  doc.setFont('helvetica', 'normal');
  const metaFontSize = 7.2;
  doc.setFontSize(metaFontSize);
  const metaLines = doc.splitTextToSize(metaLine, textMaxW) as string[];

  const titleLineH = 5.0;
  const metaLineH = 3.5;
  const dividerOffset = 8.4 + titleLines.length * titleLineH + 1.2;
  const metaStartYOffset = dividerOffset + 3.8;
  const bannerH = Math.max(25, metaStartYOffset + metaLines.length * metaLineH + 2.2);

  // Soft elevation shadow + deep corporate hero banner
  doc.setFillColor(...COLORS.shadow);
  doc.roundedRect(MARGIN_X + 0.6, bannerY + 0.8, CONTENT_W, bannerH, 3.0, 3.0, 'F');
  doc.setFillColor(...heroDeepRgb);
  doc.roundedRect(MARGIN_X, bannerY, CONTENT_W, bannerH, 3.0, 3.0, 'F');

  // Subtle concentric geometric rings inside right half of banner
  const ringCx = PAGE_W - MARGIN_X - badgeW * 0.65;
  const ringCy = bannerY + bannerH * 0.5;
  const maxRingR = Math.min(10.5, bannerH * 0.42);
  doc.setDrawColor(...heroRingOuterRgb);
  doc.setLineWidth(0.5);
  doc.circle(ringCx, ringCy, maxRingR, 'S');
  doc.setDrawColor(...heroRingInnerRgb);
  doc.setLineWidth(0.35);
  doc.circle(ringCx, ringCy, maxRingR * 0.64, 'S');

  doc.setTextColor(226, 242, 236);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text(subtitleText.toUpperCase(), MARGIN_X + 5.2, bannerY + 5.6);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleFontSize);
  titleLines.forEach((line, idx) => {
    doc.text(line, MARGIN_X + 5.2, bannerY + 11.2 + idx * titleLineH);
  });

  doc.setDrawColor(...heroDividerRgb);
  doc.setLineWidth(0.3);
  doc.line(MARGIN_X + 5.2, bannerY + dividerOffset, MARGIN_X + 5.2 + textMaxW, bannerY + dividerOffset);

  doc.setTextColor(232, 240, 246);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaFontSize);
  metaLines.forEach((line, idx) => {
    doc.text(line, MARGIN_X + 5.2, bannerY + metaStartYOffset + idx * metaLineH);
  });

  // Crisp white KEPUTUSAN KELAYAKAN badge card on the right
  const badgeH = Math.min(16.5, bannerH - 6.5);
  const badgeX = PAGE_W - MARGIN_X - badgeW - 4.2;
  const badgeY = bannerY + (bannerH - badgeH) / 2;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.2, 2.2, 'F');
  doc.setFillColor(...headerRgb);
  doc.roundedRect(badgeX, badgeY, badgeW, 1.3, 0.8, 0.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(...COLORS.inkMuted);
  doc.text('KEPUTUSAN KELAYAKAN', badgeX + badgeW / 2, badgeY + 4.8, { align: 'center' });
  doc.setFontSize(9.2);
  doc.setTextColor(...headerRgb);
  doc.text(
    result.overallFeasible ? 'LAYAK' : 'BELUM LAYAK',
    badgeX + badgeW / 2,
    badgeY + 10.6,
    { align: 'center' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(...COLORS.inkSub);
  doc.text(
    result.overallFeasible ? 'Kriteria NPV, IRR & PI Terpenuhi' : 'Perlu Evaluasi Ulang Asumsi',
    badgeX + badgeW / 2,
    badgeY + 14.3,
    { align: 'center' },
  );

  // Elevated 4-column KPI Spotlight Cards right below banner
  const kpiY = bannerY + bannerH + 3.6;
  const kpiGap = 2.6;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpis = [
    {
      label: 'Net Present Value',
      value: formatPdfMoney(result.npv, g, { compact: true }),
      sub: result.isNpvFeasible ? 'LAYAK (> 0)' : 'BELUM (> 0)',
      accent: COLORS.blue,
      ok: result.isNpvFeasible,
    },
    {
      label: 'IRR vs WACC',
      value: result.irr.value !== null ? formatPercent(result.irr.value, 2) : 'N/A',
      sub: `WACC ${formatPercent(g.discountRate, 1)}`,
      accent: COLORS.purple,
      ok: result.isIrrFeasible,
    },
    {
      label: 'Payback Period',
      value: sanitizePdfAscii(result.simplePayback.formatted),
      sub: `Diskonto: ${sanitizePdfAscii(result.discountedPayback.formatted)}`,
      accent: COLORS.amber,
      ok: result.isPaybackFeasible,
    },
    {
      label: 'Profitability Index',
      value: formatIndex(result.pi),
      sub: result.isPiFeasible ? 'LAYAK (> 1,00x)' : 'BELUM (> 1,00x)',
      accent: headerRgb,
      ok: result.isPiFeasible,
    },
  ];

  const kpiInnerW = kpiW - 5.6;
  const kpiPrepared = kpis.map((kpi) => {
    doc.setFont('helvetica', 'bold');
    let valFontSize = 9.2;
    doc.setFontSize(valFontSize);
    while (valFontSize > 6.8 && doc.getTextWidth(kpi.value) > kpiInnerW) {
      valFontSize = Number((valFontSize - 0.3).toFixed(2));
      doc.setFontSize(valFontSize);
    }
    const valLines = (
      doc.getTextWidth(kpi.value) <= kpiInnerW
        ? [kpi.value]
        : (doc.splitTextToSize(kpi.value, kpiInnerW) as string[])
    );

    doc.setFont('helvetica', 'bold');
    let subFontSize = 6.0;
    doc.setFontSize(subFontSize);
    while (subFontSize > 5.2 && doc.getTextWidth(kpi.sub) > kpiInnerW - 2) {
      subFontSize = Number((subFontSize - 0.2).toFixed(2));
      doc.setFontSize(subFontSize);
    }
    const subLines = (
      doc.getTextWidth(kpi.sub) <= kpiInnerW - 2
        ? [kpi.sub]
        : (doc.splitTextToSize(kpi.sub, kpiInnerW - 2) as string[])
    );

    return { kpi, valFontSize, valLines, subFontSize, subLines };
  });

  const valLineH = 3.8;
  const subLineH = 2.8;
  const maxKpiH = Math.max(
    17.5,
    ...kpiPrepared.map(
      (item) => 7.2 + item.valLines.length * valLineH + 1.4 + item.subLines.length * subLineH + 2.2,
    ),
  );
  const kpiH = maxKpiH;

  kpiPrepared.forEach(({ kpi, valFontSize, valLines, subFontSize, subLines }, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    // Soft elevation shadow
    doc.setFillColor(...COLORS.shadow);
    doc.roundedRect(kx + 0.45, kpiY + 0.55, kpiW, kpiH, 2.2, 2.2, 'F');

    // Crisp white card with border + top accent bar
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(kx, kpiY, kpiW, kpiH, 2.2, 2.2, 'FD');

    doc.setFillColor(...kpi.accent);
    doc.roundedRect(kx, kpiY, kpiW, 1.3, 0.9, 0.9, 'F');

    // Colored dot + label
    doc.setFillColor(...kpi.accent);
    doc.circle(kx + 3.4, kpiY + 4.3, 0.75, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(kpi.label.toUpperCase(), kx + 5.2, kpiY + 5.0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valFontSize);
    doc.setTextColor(...COLORS.ink);
    valLines.forEach((line, lIdx) => {
      doc.text(line, kx + 2.8, kpiY + 9.8 + lIdx * valLineH);
    });

    const subBaseY = kpiY + 9.8 + (valLines.length - 1) * valLineH + 3.5;
    const subPillBg: Rgb = kpi.ok ? COLORS.emeraldLight : COLORS.roseLight;
    const subPillText: Rgb = kpi.ok ? COLORS.emerald : COLORS.rose;
    const pillH = Math.max(3.9, subLines.length * subLineH + 1.2);
    doc.setFillColor(...subPillBg);
    doc.roundedRect(kx + 2.6, subBaseY - 2.6, kpiW - 5.2, pillH, 1.1, 1.1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(subFontSize);
    doc.setTextColor(...subPillText);
    subLines.forEach((line, lIdx) => {
      doc.text(line, kx + 3.8, subBaseY + lIdx * subLineH);
    });
  });

  // ==========================================
  // STREAM MARKDOWN BLOCKS INTO PORTRAIT FLOW
  // ==========================================
  let cursorY = kpiY + kpiH + 7.2;

  const execMetrics = computeExecutiveMetrics(state, result);

  const ensureSpace = (neededHeight: number) => {
    if (cursorY + neededHeight > BOTTOM_LIMIT_Y) {
      doc.addPage();
      cursorY = TOP_CONTINUATION_Y;
    }
  };

  const drawNarrativeVisualSnapshotCard = () => {
    const cardH = 44;
    ensureSpace(cardH + 5);
    const cardY = cursorY;

    // Elevation shadow + outer container
    doc.setFillColor(...COLORS.shadow);
    doc.roundedRect(MARGIN_X + 0.5, cardY + 0.6, CONTENT_W, cardH, 2.4, 2.4, 'F');
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(MARGIN_X, cardY, CONTENT_W, cardH, 2.4, 2.4, 'FD');

    // Top accent strip
    doc.setFillColor(...COLORS.blue);
    doc.roundedRect(MARGIN_X, cardY, CONTENT_W, 1.2, 0.8, 0.8, 'F');

    const panelGap = 5.0;
    const panelW = (CONTENT_W - 10 - panelGap) / 2;
    const leftX = MARGIN_X + 5;
    const rightX = leftX + panelW + panelGap;

    // Vertical divider
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.line(leftX + panelW + panelGap / 2, cardY + 4.5, leftX + panelW + panelGap / 2, cardY + cardH - 3.5);

    // --- LEFT PANEL: 3-SCENARIO NPV HORIZONTAL COMPARISON ---
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.ink);
    doc.text('SNAPSHOT KETAHANAN 3 SKENARIO (NPV)', leftX, cardY + 6.2);

    const scens = execMetrics.scenarios;
    const maxAbsNpv = Math.max(1, ...scens.map((s) => Math.abs(s.result.npv)));
    const rowStartY = cardY + 11.0;
    const rowStep = 9.8;
    const labelColW = 19;
    const valColW = 24;
    const barTrackX = leftX + labelColW;
    const barTrackW = panelW - labelColW - valColW - 2;

    scens.forEach((sc, idx) => {
      const ry = rowStartY + idx * rowStep;
      const isPos = sc.result.npv >= 0;
      const barColor: Rgb = isPos ? COLORS.emerald : COLORS.rose;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...COLORS.inkSub);
      doc.text(sanitizePdfAscii(sc.config.label), leftX, ry + 3.1);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(...COLORS.inkMuted);
      const revSign = sc.config.revenueDeltaPct >= 0 ? `+${sc.config.revenueDeltaPct}%` : `${sc.config.revenueDeltaPct}%`;
      doc.text(`Rev ${revSign}`, leftX, ry + 6.3);

      // Bar track
      doc.setFillColor(...COLORS.surface);
      doc.roundedRect(barTrackX, ry + 0.8, barTrackW, 4.4, 1.0, 1.0, 'F');
      const fillW = Math.max(2.2, (Math.abs(sc.result.npv) / maxAbsNpv) * barTrackW);
      doc.setFillColor(...barColor);
      doc.roundedRect(barTrackX, ry + 0.8, fillW, 4.4, 1.0, 1.0, 'F');

      // Compact NPV label + status
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.7);
      doc.setTextColor(...barColor);
      doc.text(
        formatPdfMoney(sc.result.npv, g, { compact: true }),
        barTrackX + barTrackW + 2.2,
        ry + 3.2,
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.4);
      doc.setTextColor(...COLORS.inkMuted);
      doc.text(sc.result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK', barTrackX + barTrackW + 2.2, ry + 6.2);
    });

    // --- RIGHT PANEL: CUMULATIVE CASH FLOW RECOVERY CURVE ---
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.ink);
    doc.text('KURVA PEMULIHAN ARUS KAS KUMULATIF', rightX, cardY + 6.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(...(result.simplePayback.achieved ? COLORS.emerald : COLORS.rose));
    doc.text(
      sanitizePdfAscii(`Impas: ${result.simplePayback.formatted}`),
      rightX + panelW,
      cardY + 6.2,
      { align: 'right' },
    );

    const cfs = result.cashFlows;
    const cumValues = cfs.map((cf) => cf.cumulativeCashFlow);
    const minCum = Math.min(0, ...cumValues);
    const maxCum = Math.max(1, ...cumValues);
    const span = Math.max(1, maxCum - minCum);

    const maxTickText = formatPdfMoney(maxCum, g, { compact: true });
    const minTickText = formatPdfMoney(minCum, g, { compact: true });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.4);
    const maxTickW = Math.max(doc.getTextWidth(maxTickText), doc.getTextWidth(minTickText), doc.getTextWidth('0'));
    const leftPad = Math.min(24, Math.max(14, maxTickW + 2.5));
    const plotX = rightX + leftPad;
    const plotW = panelW - leftPad - 2;
    const plotY = cardY + 10.2;
    const plotH = 26.5;
    const zeroY = plotY + (maxCum / span) * plotH;

    // Horizontal guides
    doc.setDrawColor(236, 241, 247);
    doc.setLineWidth(0.2);
    doc.line(plotX, plotY, plotX + plotW, plotY);
    doc.line(plotX, plotY + plotH, plotX + plotW, plotY + plotH);

    // Zero baseline
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.32);
    doc.line(plotX, zeroY, plotX + plotW, zeroY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.4);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(maxTickText, plotX - 1.5, plotY + 2.0, { align: 'right' });
    doc.text(minTickText, plotX - 1.5, plotY + plotH, { align: 'right' });

    const pts = cfs.map((cf, i) => ({
      x: plotX + (cfs.length > 1 ? (i / (cfs.length - 1)) * plotW : plotW / 2),
      y: plotY + ((maxCum - cf.cumulativeCashFlow) / span) * plotH,
      val: cf.cumulativeCashFlow,
      yr: cf.yearIndex,
    }));

    // Plot curve segments
    doc.setDrawColor(...COLORS.blue);
    doc.setLineWidth(0.65);
    for (let i = 1; i < pts.length; i++) {
      doc.line(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    }

    // Plot nodes & sparse X-axis labels
    const labelStep = pts.length > 10 ? 2 : 1;
    pts.forEach((pt, idx) => {
      doc.setFillColor(...(pt.val >= 0 ? COLORS.emerald : COLORS.rose));
      doc.circle(pt.x, pt.y, 0.9, 'F');
      if (idx === 0 || idx === pts.length - 1 || idx % labelStep === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.3);
        doc.setTextColor(...COLORS.inkMuted);
        doc.text(`T${pt.yr}`, pt.x, plotY + plotH + 4.2, { align: 'center' });
      }
    });

    cursorY = cardY + cardH + 5.2;
  };

  const renderStyledLine = (
    words: StyledWord[],
    startX: number,
    y: number,
    fontSize: number,
    color: Rgb,
    justifyWidth?: number,
  ) => {
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);

    let extraPerSpace = 0;
    if (justifyWidth && justifyWidth > 0) {
      const spaceCount = words.filter((w) => w.text === ' ').length;
      const lineWidth = words.reduce((s, w) => s + w.width, 0);
      const nonSpaceWidth = words
        .filter((w) => w.text !== ' ')
        .reduce((s, w) => s + w.width, 0);
      doc.setFont('helvetica', 'normal');
      const normalSpaceW = Math.max(0.8, doc.getTextWidth(' '));
      const deficit = justifyWidth - lineWidth;
      if (
        spaceCount > 0 &&
        deficit > 0.2 &&
        nonSpaceWidth >= justifyWidth * 0.62 &&
        deficit / spaceCount <= Math.min(justifyWidth * 0.085, normalSpaceW * 3.8)
      ) {
        extraPerSpace = deficit / spaceCount;
      }
    }

    let x = startX;
    for (const word of words) {
      if (word.text === ' ') {
        x += word.width + extraPerSpace;
        continue;
      }
      doc.setFont('helvetica', word.bold ? 'bold' : 'normal');
      doc.text(word.text, x, y);
      x += word.width;
    }
  };

  const blocks = parseMarkdownBlocks(markdownContent);
  let hasRenderedVisualSnapshot = false;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];

    if (
      !hasRenderedVisualSnapshot &&
      block.type === 'heading' &&
      block.level <= 2 &&
      /^(?:5|6)\b|rasio|titik\s*impas|sensitivitas|skenario/i.test(block.text)
    ) {
      drawNarrativeVisualSnapshotCard();
      hasRenderedVisualSnapshot = true;
    }

    if (block.type === 'heading') {
      const isMajor = block.level <= 2;
      const fontSize = block.level === 1 ? 11.6 : block.level === 2 ? 10.2 : 9.4;
      const lineHeight = block.level === 1 ? 5.2 : 4.8;
      const titleClean = sanitizePdfAscii(block.text);
      const wrapWidth = isMajor ? CONTENT_W - 7.5 : CONTENT_W - 4.0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      const wrapped = doc.splitTextToSize(titleClean, wrapWidth) as string[];
      const bandH = isMajor ? wrapped.length * lineHeight + 3.4 : wrapped.length * lineHeight + 1.5;

      // Keep heading attached to at least ~15mm of following content
      ensureSpace(bandH + 15);

      if (bIdx > 0 && cursorY > TOP_CONTINUATION_Y + 2) {
        cursorY += isMajor ? 2.6 : 1.6;
      }

      if (isMajor) {
        const bandTopY = cursorY - 4.0;
        const bandColor: Rgb = block.level === 1 ? headerRgb : COLORS.blue;
        doc.setFillColor(...COLORS.surface);
        doc.roundedRect(MARGIN_X, bandTopY, CONTENT_W, bandH, 1.6, 1.6, 'F');
        doc.setFillColor(...bandColor);
        doc.roundedRect(MARGIN_X, bandTopY, 1.8, bandH, 0.8, 0.8, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fontSize);
        doc.setTextColor(...COLORS.ink);
        wrapped.forEach((line, lIdx) => {
          doc.text(line, MARGIN_X + 4.4, cursorY + 0.3 + lIdx * lineHeight);
        });

        doc.setDrawColor(...COLORS.border);
        doc.setLineWidth(0.28);
        doc.line(MARGIN_X, bandTopY + bandH, MARGIN_X + CONTENT_W, bandTopY + bandH);
        cursorY = bandTopY + bandH + 4.6;
      } else {
        doc.setFillColor(...COLORS.blue);
        doc.roundedRect(MARGIN_X, cursorY - 2.9, 1.3, 3.4, 0.5, 0.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fontSize);
        doc.setTextColor(...COLORS.slateDark);
        wrapped.forEach((line, lIdx) => {
          doc.text(line, MARGIN_X + 3.2, cursorY + lIdx * lineHeight);
        });
        cursorY += wrapped.length * lineHeight + 1.6;
      }
      continue;
    }

    if (block.type === 'blockquote') {
      const fontSize = 8.9;
      const lineHeight = 4.45;
      const padX = 5.0;
      const quoteW = CONTENT_W - padX - 4.0;
      const runs = parseInlineRuns(block.text);
      const wrappedLines = wrapRunsToLines(doc, runs, quoteW, fontSize);
      const cardH = Math.max(10.5, wrappedLines.length * lineHeight + 5.0);

      ensureSpace(cardH + 2);

      const cardTopY = cursorY - 3.2;
      doc.setFillColor(...COLORS.blueLight);
      doc.setDrawColor(191, 219, 254);
      doc.setLineWidth(0.28);
      doc.roundedRect(MARGIN_X, cardTopY, CONTENT_W, cardH, 2.0, 2.0, 'FD');
      doc.setFillColor(...COLORS.blue);
      doc.roundedRect(MARGIN_X, cardTopY, 1.7, cardH, 0.8, 0.8, 'F');

      wrappedLines.forEach((lineWords, lIdx) => {
        const isLast = lIdx === wrappedLines.length - 1;
        renderStyledLine(
          lineWords,
          MARGIN_X + padX,
          cardTopY + 4.7 + lIdx * lineHeight,
          fontSize,
          COLORS.ink,
          isLast ? undefined : quoteW,
        );
      });
      cursorY = cardTopY + cardH + 4.2;
      continue;
    }

    if (block.type === 'paragraph') {
      const isConclusionCallout = /kesimpulan\s*&\s*rekomendasi\s*akhir\s*:/i.test(block.text);
      if (isConclusionCallout) {
        const fontSize = 9.1;
        const lineHeight = 4.6;
        const calloutPadX = 5.2;
        const calloutW = CONTENT_W - calloutPadX - 4.0;
        const runs = parseInlineRuns(block.text);
        const wrappedLines = wrapRunsToLines(doc, runs, calloutW, fontSize);
        const cardH = Math.max(12, wrappedLines.length * lineHeight + 5.6);

        ensureSpace(cardH + 2);

        const cardTopY = cursorY - 3.6;
        const cardBg: Rgb = result.overallFeasible ? COLORS.emeraldLight : COLORS.roseLight;
        const cardBorder: Rgb = result.overallFeasible ? [167, 243, 208] : [254, 205, 211];
        doc.setFillColor(...cardBg);
        doc.setDrawColor(...cardBorder);
        doc.setLineWidth(0.32);
        doc.roundedRect(MARGIN_X, cardTopY, CONTENT_W, cardH, 2.2, 2.2, 'FD');
        doc.setFillColor(...headerRgb);
        doc.roundedRect(MARGIN_X, cardTopY, 1.8, cardH, 0.9, 0.9, 'F');

        wrappedLines.forEach((lineWords, lIdx) => {
          const isLast = lIdx === wrappedLines.length - 1;
          renderStyledLine(
            lineWords,
            MARGIN_X + calloutPadX,
            cardTopY + 5.0 + lIdx * lineHeight,
            fontSize,
            COLORS.ink,
            isLast ? undefined : calloutW,
          );
        });
        cursorY = cardTopY + cardH + 4.8;
        continue;
      }

      const fontSize = 9.2;
      const lineHeight = 4.6;
      const runs = parseInlineRuns(block.text);
      const wrappedLines = wrapRunsToLines(doc, runs, CONTENT_W, fontSize);

      for (let lIdx = 0; lIdx < wrappedLines.length; lIdx++) {
        ensureSpace(lineHeight + 1);
        const isLast = lIdx === wrappedLines.length - 1;
        renderStyledLine(
          wrappedLines[lIdx],
          MARGIN_X,
          cursorY,
          fontSize,
          COLORS.inkSub,
          isLast ? undefined : CONTENT_W,
        );
        cursorY += lineHeight;
      }
      cursorY += 2.5;
      continue;
    }

    if (block.type === 'ul' || block.type === 'ol') {
      const fontSize = 9.1;
      const lineHeight = 4.55;
      const textIndent = block.type === 'ol' ? 7.6 : 6.4;
      const textMaxW = CONTENT_W - textIndent;

      block.items.forEach((itemText, itemIdx) => {
        const runs = parseInlineRuns(itemText);
        const wrappedLines = wrapRunsToLines(doc, runs, textMaxW, fontSize);
        if (wrappedLines.length === 0) return;

        ensureSpace(lineHeight * Math.min(2, wrappedLines.length) + 1.5);
        if (block.type === 'ol') {
          doc.setFillColor(...COLORS.blueLight);
          doc.roundedRect(MARGIN_X + 0.6, cursorY - 3.0, 5.2, 3.8, 0.9, 0.9, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.2);
          doc.setTextColor(...COLORS.blue);
          doc.text(String(itemIdx + 1), MARGIN_X + 3.2, cursorY - 0.3, { align: 'center' });
        } else {
          doc.setFillColor(...COLORS.blue);
          doc.circle(MARGIN_X + 2.6, cursorY - 1.0, 0.78, 'F');
        }

        wrappedLines.forEach((lineWords, lIdx) => {
          if (lIdx > 0) {
            ensureSpace(lineHeight + 1);
          }
          const isLast = lIdx === wrappedLines.length - 1;
          renderStyledLine(
            lineWords,
            MARGIN_X + textIndent,
            cursorY,
            fontSize,
            COLORS.inkSub,
            isLast ? undefined : textMaxW,
          );
          cursorY += lineHeight;
        });
        cursorY += 1.15;
      });
      cursorY += 1.9;
      continue;
    }

    if (block.type === 'table') {
      ensureSpace(22);
      const columnStyles: Record<number, { halign: 'left' | 'right' }> = {};
      block.headers.forEach((_h, cIdx) => {
        const values = block.rows
          .map((row) => (row[cIdx] ?? '').trim())
          .filter((val) => val.length > 0);
        const numericCount = values.filter(
          (val) =>
            /^[-+(]?\s*(?:Rp|USD|EUR|SGD|JPY|GBP|AUD|[0-9])/i.test(val) ||
            /[%x]$/i.test(val),
        ).length;
        const isNumericCol = values.length > 0 && numericCount >= Math.ceil(values.length * 0.6);
        columnStyles[cIdx] = { halign: isNumericCol ? 'right' : 'left' };
      });

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X, top: TOP_CONTINUATION_Y, bottom: 18 },
        head: [block.headers],
        body: block.rows,
        theme: 'striped',
        columnStyles,
        headStyles: {
          fillColor: COLORS.slateDark,
          textColor: [255, 255, 255],
          fontSize: 8,
          cellPadding: 2.4,
          fontStyle: 'bold',
        },
        bodyStyles: {
          fontSize: 8,
          textColor: COLORS.ink,
          cellPadding: 2.2,
          lineColor: COLORS.border,
          lineWidth: { top: 0, right: 0, bottom: 0.22, left: 0 },
        },
        alternateRowStyles: {
          fillColor: COLORS.surface,
        },
      });
      cursorY = getLastAutoTableFinalY(doc, cursorY + 18) + 4.8;
    }
  }

  if (!hasRenderedVisualSnapshot) {
    drawNarrativeVisualSnapshotCard();
  }

  // Note on foreign currencies if any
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
  if (usedForeignCurrencies.size > 0) {
    const fxNote = FOREIGN_CURRENCIES.filter((c) => usedForeignCurrencies.has(c))
      .map((code) => `1 ${code} = Rp ${Math.round(resolveCurrencyRateToIdr(code, g)).toLocaleString('id-ID')}`)
      .join(' | ');
    const fxText = sanitizePdfAscii(`Catatan Kurs Valas: ${fxNote} (${g.exchangeRatesSource || 'Kurs Referensi'})`);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.inkMuted);
    const fxLines = doc.splitTextToSize(fxText, CONTENT_W) as string[];
    const fxHeight = fxLines.length * 3.6 + 4;
    ensureSpace(fxHeight);
    fxLines.forEach((line, idx) => {
      doc.text(line, MARGIN_X, cursorY + 2 + idx * 3.6);
    });
    cursorY += fxHeight;
  }

  // Top bleed strip, continuation running headers & page footer numbering across every page
  const reportDateStr = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const totalPages = doc.getNumberOfPages();
  const safeRunningProject = sanitizePdfAscii(projectName);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    // Top institutional bleed strip across all pages
    doc.setFillColor(...headerRgb);
    doc.rect(0, 0, PAGE_W, 1.8, 'F');

    if (p >= 2) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(...COLORS.inkSub);
      const runningLeft = (doc.splitTextToSize(safeRunningProject, 110) as string[])[0] || safeRunningProject;
      doc.text(runningLeft, MARGIN_X, 9.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.inkMuted);
      doc.text('Laporan Narasi Studi Kelayakan', PAGE_W - MARGIN_X, 9.2, { align: 'right' });

      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.25);
      doc.line(MARGIN_X, 11.4, PAGE_W - MARGIN_X, 11.4);
    }

    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.line(MARGIN_X, PAGE_H - 12.2, PAGE_W - MARGIN_X, PAGE_H - 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(
      'Amanah, Kompeten, Harmonis, Loyal, Adaptif, Kolaboratif',
      MARGIN_X,
      PAGE_H - 7.5,
    );
    doc.text(
      `Laporan Narasi FS (${reportDateStr}) | Hal ${p} dari ${totalPages}`,
      PAGE_W - MARGIN_X,
      PAGE_H - 7.5,
      { align: 'right' },
    );
  }

  return doc;
}

const narrativeCache = new Map<string, { markdown: string; usedAi: boolean }>();

export function isCompleteDetailedNarrative(markdown: string): boolean {
  const trimmed = markdown.trim();
  if (trimmed.length < 900) return false;
  const headingMatches = trimmed.match(/^#{1,3}\s+.+$/gm) ?? [];
  if (headingMatches.length < 5) return false;
  const hasClosingSection =
    /(?:^|\n)#{1,3}\s*7\b/m.test(trimmed) ||
    /kesimpulan|rekomendasi\s+akhir/i.test(trimmed);
  if (!hasClosingSection) return false;
  if (!/[.!?*)"'|\]:]$/.test(trimmed)) return false;
  return true;
}

export function setCachedDetailedNarrative(
  projectContext: string,
  markdown: string,
  usedAi = true,
): void {
  if (!projectContext.trim() || !isCompleteDetailedNarrative(markdown)) return;
  if (narrativeCache.size > 8) {
    const firstKey = narrativeCache.keys().next().value;
    if (firstKey) narrativeCache.delete(firstKey);
  }
  narrativeCache.set(projectContext, { markdown: markdown.trim(), usedAi });
}

export function getCachedDetailedNarrative(
  projectContext: string,
): { markdown: string; usedAi: boolean } | null {
  const cached = narrativeCache.get(projectContext) ?? null;
  if (cached && !isCompleteDetailedNarrative(cached.markdown)) {
    narrativeCache.delete(projectContext);
    return null;
  }
  return cached;
}

export async function generateNarrativeMarkdownWithFallback(
  state: ProjectState,
  result: FeasibilityResult,
  projectContext: string,
  promptText: string,
): Promise<{ markdown: string; usedAi: boolean }> {
  const cached = getCachedDetailedNarrative(projectContext);
  if (cached) {
    return cached;
  }

  if (typeof fetch !== 'undefined') {
    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch('/api/fs-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          projectContext,
          mode: 'detailed_narrative',
          messages: [{ role: 'user', text: promptText }],
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let receivedDone = false;

        const processSseEvent = (evt: string) => {
          for (const line of evt.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            const rawJson = line.slice(6).trim();
            if (!rawJson) continue;
            let payload: { delta?: string; done?: boolean; error?: string };
            try {
              payload = JSON.parse(rawJson) as {
                delta?: string;
                done?: boolean;
                error?: string;
              };
            } catch {
              continue;
            }
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              accumulated += payload.delta;
            }
            if (payload.done) {
              receivedDone = true;
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer = `${buffer}${decoder.decode(value, { stream: true })}`.replace(/\r\n/g, '\n');
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const evt of events) {
            processSseEvent(evt);
          }
        }

        const trailing = `${buffer}${decoder.decode()}`.trim();
        if (trailing) {
          processSseEvent(trailing);
        }

        const cleanedAccum = accumulated.trim();
        if (receivedDone && isCompleteDetailedNarrative(cleanedAccum)) {
          setCachedDetailedNarrative(projectContext, cleanedAccum, true);
          return { markdown: cleanedAccum, usedAi: true };
        }
      }
    } catch {
      // Fall through cleanly to deterministic narrative builder
    } finally {
      globalThis.clearTimeout(timeoutId);
    }
  }

  const fallback = buildFallbackNarrativeMarkdown(state, result);
  return { markdown: fallback, usedAi: false };
}

export async function saveNarrativePdfFile(
  state: ProjectState,
  result: FeasibilityResult,
  markdownContent: string,
  options?: { title?: string; subtitle?: string; filenameSuffix?: string },
): Promise<void> {
  await ensurePdfCorporateLogosLoaded();
  const doc = buildNarrativePdfDocument(state, result, markdownContent, options);
  const cleanedSlug =
    state.general.projectName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'studi-kelayakan';
  const suffix = options?.filenameSuffix || 'laporan-narasi-fs';
  doc.save(`${cleanedSlug}-${suffix}.pdf`);
}
