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
const TOP_CONTINUATION_Y = 16;

const COLORS = {
  ink: [15, 23, 42] as Rgb,
  inkSub: [51, 65, 85] as Rgb,
  inkMuted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  surface: [248, 250, 252] as Rgb,
  emerald: [5, 150, 105] as Rgb,
  emeraldLight: [236, 253, 245] as Rgb,
  rose: [225, 29, 72] as Rgb,
  roseLight: [255, 241, 242] as Rgb,
  blue: [0, 122, 255] as Rgb,
  slateDark: [30, 41, 59] as Rgb,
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

  // ==========================================
  // PAGE 1 HEADER: CORPORATE LOGO BAR + HERO + KPI STRIP
  // ==========================================
  const logoBarH = drawPdfCorporateLogoBar(doc, MARGIN_X, 9, CONTENT_W, {
    rightBadgeText: 'LAPORAN NARASI KELAYAKAN',
    rightBadgeFill: headerRgb,
  });

  const bannerY = 9 + logoBarH + 3;
  const rawHeroTitle = sanitizePdfAscii(options?.title || projectName);
  const subtitleText = sanitizePdfAscii(options?.subtitle || 'RINGKASAN NARATIF STUDI KELAYAKAN BISNIS');

  const currencyMeta =
    displayCurrency === 'IDR'
      ? `Mata Uang: ${CURRENCY_META.IDR.code}`
      : `Mata Uang: ${CURRENCY_META[displayCurrency].code} (1 ${displayCurrency} = Rp ${Math.round(rateToIdr).toLocaleString('id-ID')})`;
  const metaLine = sanitizePdfAscii(
    `Periode ${g.baseYear}-${g.baseYear + g.duration} (${g.duration} Thn) | WACC ${formatPercent(g.discountRate, 1)} | Pajak ${formatPercent(g.taxRate, 1)} | ${currencyMeta}`,
  );

  doc.setFont('helvetica', 'bold');
  const titleFontSize = 12.2;
  doc.setFontSize(titleFontSize);
  const titleLines = doc.splitTextToSize(rawHeroTitle, CONTENT_W - 52) as string[];

  doc.setFont('helvetica', 'normal');
  const metaFontSize = 7.2;
  doc.setFontSize(metaFontSize);
  const metaLines = doc.splitTextToSize(metaLine, CONTENT_W - 9) as string[];

  const titleLineH = 4.9;
  const metaLineH = 3.4;
  const metaStartYOffset = 7.4 + titleLines.length * titleLineH + 1.2;
  const bannerH = Math.max(22, metaStartYOffset + metaLines.length * metaLineH + 1.8);

  doc.setFillColor(...headerRgb);
  doc.roundedRect(MARGIN_X, bannerY, CONTENT_W, bannerH, 2.8, 2.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(subtitleText, MARGIN_X + 4.5, bannerY + 5.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleFontSize);
  titleLines.forEach((line, idx) => {
    doc.text(line, MARGIN_X + 4.5, bannerY + 10.6 + idx * titleLineH);
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaFontSize);
  metaLines.forEach((line, idx) => {
    doc.text(line, MARGIN_X + 4.5, bannerY + metaStartYOffset + idx * metaLineH);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text(
    result.overallFeasible ? 'STATUS: LAYAK' : 'STATUS: BELUM LAYAK',
    PAGE_W - MARGIN_X - 4.5,
    bannerY + 10.6,
    { align: 'right' },
  );

  // Compact 4-column KPI strip right below banner
  const kpiY = bannerY + bannerH + 3.2;
  const kpiGap = 2.6;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpis = [
    {
      label: 'NPV',
      value: formatPdfMoney(result.npv, g, { compact: true }),
      sub: result.isNpvFeasible ? 'Layak (> 0)' : 'Belum Layak',
      ok: result.isNpvFeasible,
    },
    {
      label: 'IRR vs WACC',
      value: result.irr.value !== null ? formatPercent(result.irr.value, 2) : 'N/A',
      sub: `WACC ${formatPercent(g.discountRate, 1)}`,
      ok: result.isIrrFeasible,
    },
    {
      label: 'Payback Period',
      value: sanitizePdfAscii(result.simplePayback.formatted),
      sub: `Diskonto: ${sanitizePdfAscii(result.discountedPayback.formatted)}`,
      ok: result.isPaybackFeasible,
    },
    {
      label: 'Profitability Index',
      value: formatIndex(result.pi),
      sub: result.isPiFeasible ? 'Layak (> 1,00x)' : 'Belum (> 1,00x)',
      ok: result.isPiFeasible,
    },
  ];

  const kpiInnerW = kpiW - 5.4;
  const kpiPrepared = kpis.map((kpi) => {
    doc.setFont('helvetica', 'bold');
    let valFontSize = 8.8;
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
    let subFontSize = 6.2;
    doc.setFontSize(subFontSize);
    while (subFontSize > 5.4 && doc.getTextWidth(kpi.sub) > kpiInnerW) {
      subFontSize = Number((subFontSize - 0.2).toFixed(2));
      doc.setFontSize(subFontSize);
    }
    const subLines = (
      doc.getTextWidth(kpi.sub) <= kpiInnerW
        ? [kpi.sub]
        : (doc.splitTextToSize(kpi.sub, kpiInnerW) as string[])
    );

    return { kpi, valFontSize, valLines, subFontSize, subLines };
  });

  const valLineH = 3.6;
  const subLineH = 2.8;
  const maxKpiH = Math.max(
    14.5,
    ...kpiPrepared.map(
      (item) => 5.6 + item.valLines.length * valLineH + 0.8 + item.subLines.length * subLineH + 1.4,
    ),
  );
  const kpiH = maxKpiH;

  kpiPrepared.forEach(({ kpi, valFontSize, valLines, subFontSize, subLines }, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    doc.setFillColor(...COLORS.surface);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(kx, kpiY, kpiW, kpiH, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(kpi.label, kx + 2.8, kpiY + 4.1);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valFontSize);
    doc.setTextColor(...COLORS.ink);
    valLines.forEach((line, lIdx) => {
      doc.text(line, kx + 2.8, kpiY + 8.6 + lIdx * valLineH);
    });

    const subBaseY = kpiY + 8.6 + (valLines.length - 1) * valLineH + 3.6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(subFontSize);
    doc.setTextColor(...(kpi.ok ? COLORS.emerald : COLORS.rose));
    subLines.forEach((line, lIdx) => {
      doc.text(line, kx + 2.8, subBaseY + lIdx * subLineH);
    });
  });

  // ==========================================
  // STREAM MARKDOWN BLOCKS INTO PORTRAIT FLOW
  // ==========================================
  let cursorY = kpiY + kpiH + 6.5;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY + neededHeight > BOTTOM_LIMIT_Y) {
      doc.addPage();
      cursorY = TOP_CONTINUATION_Y;
    }
  };

  const renderStyledLine = (words: StyledWord[], startX: number, y: number, fontSize: number, color: Rgb) => {
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    let x = startX;
    for (const word of words) {
      doc.setFont('helvetica', word.bold ? 'bold' : 'normal');
      doc.text(word.text, x, y);
      x += word.width;
    }
  };

  const blocks = parseMarkdownBlocks(markdownContent);

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];

    if (block.type === 'heading') {
      const fontSize = block.level === 1 ? 12 : block.level === 2 ? 10.6 : 9.6;
      const lineHeight = block.level === 1 ? 5.6 : 5.0;
      const titleClean = sanitizePdfAscii(block.text);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      const wrapped = doc.splitTextToSize(titleClean, CONTENT_W) as string[];
      const blockHeight = wrapped.length * lineHeight + (block.level <= 2 ? 4.5 : 2.5);

      // Keep heading attached to at least ~14mm of following content
      ensureSpace(blockHeight + 14);

      if (bIdx > 0 && cursorY > TOP_CONTINUATION_Y + 2) {
        cursorY += block.level <= 2 ? 2.5 : 1.5;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      doc.setTextColor(...(block.level === 2 ? COLORS.ink : COLORS.slateDark));
      wrapped.forEach((line, lIdx) => {
        doc.text(line, MARGIN_X, cursorY + lIdx * lineHeight);
      });
      cursorY += wrapped.length * lineHeight;

      if (block.level <= 2) {
        doc.setDrawColor(...COLORS.border);
        doc.setLineWidth(0.32);
        doc.line(MARGIN_X, cursorY - 2.2, MARGIN_X + CONTENT_W, cursorY - 2.2);
        cursorY += 2.2;
      } else {
        cursorY += 1.0;
      }
      continue;
    }

    if (block.type === 'paragraph') {
      const fontSize = 9.2;
      const lineHeight = 4.6;
      const runs = parseInlineRuns(block.text);
      const wrappedLines = wrapRunsToLines(doc, runs, CONTENT_W, fontSize);

      for (let lIdx = 0; lIdx < wrappedLines.length; lIdx++) {
        ensureSpace(lineHeight + 1);
        renderStyledLine(wrappedLines[lIdx], MARGIN_X, cursorY, fontSize, COLORS.inkSub);
        cursorY += lineHeight;
      }
      cursorY += 2.4;
      continue;
    }

    if (block.type === 'ul' || block.type === 'ol') {
      const fontSize = 9.1;
      const lineHeight = 4.5;
      const markerIndent = 2.0;
      const textIndent = 6.8;
      const textMaxW = CONTENT_W - textIndent;

      block.items.forEach((itemText, itemIdx) => {
        const runs = parseInlineRuns(itemText);
        const wrappedLines = wrapRunsToLines(doc, runs, textMaxW, fontSize);
        if (wrappedLines.length === 0) return;

        ensureSpace(lineHeight * Math.min(2, wrappedLines.length) + 1.5);
        const marker = block.type === 'ol' ? `${itemIdx + 1}.` : '-';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fontSize);
        doc.setTextColor(...COLORS.blue);
        doc.text(marker, MARGIN_X + markerIndent, cursorY);

        wrappedLines.forEach((lineWords, lIdx) => {
          if (lIdx > 0) {
            ensureSpace(lineHeight + 1);
          }
          renderStyledLine(lineWords, MARGIN_X + textIndent, cursorY, fontSize, COLORS.inkSub);
          cursorY += lineHeight;
        });
        cursorY += 1.1;
      });
      cursorY += 1.8;
      continue;
    }

    if (block.type === 'table') {
      ensureSpace(22);
      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X, top: TOP_CONTINUATION_Y, bottom: 18 },
        head: [block.headers],
        body: block.rows,
        theme: 'grid',
        headStyles: {
          fillColor: COLORS.slateDark,
          textColor: [255, 255, 255],
          fontSize: 8,
          cellPadding: 2.2,
          fontStyle: 'bold',
        },
        bodyStyles: {
          fontSize: 8,
          textColor: COLORS.ink,
          cellPadding: 2,
        },
      });
      cursorY = getLastAutoTableFinalY(doc, cursorY + 18) + 4.5;
    }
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

  // Page footer numbering across every page
  const reportDateStr = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_H - 12, PAGE_W - MARGIN_X, PAGE_H - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.inkMuted);
    doc.text(
      'Danantara Indonesia | PT Perkebunan Nusantara III | PTPN I',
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

export function setCachedDetailedNarrative(
  projectContext: string,
  markdown: string,
  usedAi = true,
): void {
  if (!projectContext.trim() || !markdown.trim()) return;
  if (narrativeCache.size > 8) {
    const firstKey = narrativeCache.keys().next().value;
    if (firstKey) narrativeCache.delete(firstKey);
  }
  narrativeCache.set(projectContext, { markdown, usedAi });
}

export function getCachedDetailedNarrative(
  projectContext: string,
): { markdown: string; usedAi: boolean } | null {
  return narrativeCache.get(projectContext) ?? null;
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
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 30_000);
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

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const evt of events) {
            for (const line of evt.split('\n')) {
              if (!line.startsWith('data: ')) continue;
              const rawJson = line.slice(6).trim();
              if (!rawJson) continue;
              try {
                const payload = JSON.parse(rawJson) as { delta?: string; error?: string };
                if (payload.error) {
                  throw new Error(payload.error);
                }
                if (payload.delta) {
                  accumulated += payload.delta;
                }
              } catch {
                // Ignore malformed SSE fragment
              }
            }
          }
        }

        if (accumulated.trim().length >= 300) {
          setCachedDetailedNarrative(projectContext, accumulated.trim(), true);
          return { markdown: accumulated.trim(), usedAi: true };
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
