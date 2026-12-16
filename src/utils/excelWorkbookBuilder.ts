import ExcelJS from 'exceljs';
import type {
  FeasibilityResult,
  InvestmentItem,
  OperatingLineItem,
  ProjectState,
} from '../types/feasibility.ts';
import {
  calculateScenarioComparison,
  calculateSensitivityResult,
  computeEscalatedSeries,
  computeItemDepreciation,
  resizeNumberArray,
} from './feasibilityEngine.ts';
import {
  CURRENCY_META,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from './currencies.ts';
import { computeAnnualFinancialRatios } from './financialRatios.ts';
import {
  computeBreakEvenAndSwitching,
  computeSensitivityMatrix2D,
  computeTornadoAnalysis,
  type SwitchingValueItem,
} from './advancedAnalysis.ts';
import {
  getFrequencyMultiplier,
  getFrequencyShortLabel,
} from './unitPricing.ts';

const SHEET_SUMMARY = '1. Ringkasan Eksekutif';
const SHEET_REVENUE = '2. Rincian Pendapatan';
const SHEET_INVESTMENT = '3. Investasi & Penyusutan';
const SHEET_OPEX = '4. Biaya Operasional';
const SHEET_CASHFLOW = '5. Proyeksi Arus Kas';
const SHEET_SCENARIO = '6. Skenario & Sensitivitas';
const SHEET_RATIOS = '7. Rasio Keuangan Tahunan';

const FMT_IDR = '"Rp "#,##0;[Red]("Rp "#,##0);"-"';
const FMT_NUM = '#,##0;-#,##0;"0"';
const FMT_QTY = '#,##0.##;-#,##0.##;"0"';
const FMT_PCT = '0.00%';
const FMT_IDX = '0.00"x"';
const FMT_DF = '0.0000';

const FONT_NAME = 'Calibri';

interface SheetTheme {
  tabArgb: string;
  bannerBg: string;
  subBannerBg: string;
  accent: string;
  sectionBg: string;
  tableHeaderBg: string;
  totalBg: string;
  subtotalBg: string;
}

const THEMES: Record<
  'summary' | 'revenue' | 'investment' | 'opex' | 'cashflow' | 'scenario' | 'ratios',
  SheetTheme
> = {
  summary: {
    tabArgb: 'FF0F172A',
    bannerBg: 'FF0F172A',
    subBannerBg: 'FFF1F5F9',
    accent: 'FF0284C7',
    sectionBg: 'FFE0F2FE',
    tableHeaderBg: 'FF1E293B',
    totalBg: 'FFCCFBF1',
    subtotalBg: 'FFF1F5F9',
  },
  revenue: {
    tabArgb: 'FF059669',
    bannerBg: 'FF064E3B',
    subBannerBg: 'FFECFDF5',
    accent: 'FF059669',
    sectionBg: 'FFD1FAE5',
    tableHeaderBg: 'FF065F46',
    totalBg: 'FFD1FAE5',
    subtotalBg: 'FFECFDF5',
  },
  investment: {
    tabArgb: 'FFD97706',
    bannerBg: 'FF78350F',
    subBannerBg: 'FFFFFBEB',
    accent: 'FFD97706',
    sectionBg: 'FFFDE68A',
    tableHeaderBg: 'FF92400E',
    totalBg: 'FFFDE68A',
    subtotalBg: 'FFFEF3C7',
  },
  opex: {
    tabArgb: 'FF4F46E5',
    bannerBg: 'FF312E81',
    subBannerBg: 'FFEEF2FF',
    accent: 'FF4F46E5',
    sectionBg: 'FFE0E7FF',
    tableHeaderBg: 'FF3730A3',
    totalBg: 'FFE0E7FF',
    subtotalBg: 'FFEEF2FF',
  },
  cashflow: {
    tabArgb: 'FF0D9488',
    bannerBg: 'FF134E4A',
    subBannerBg: 'FFF0FDFA',
    accent: 'FF0D9488',
    sectionBg: 'FFCCFBF1',
    tableHeaderBg: 'FF0F172A',
    totalBg: 'FFCCFBF1',
    subtotalBg: 'FFF1F5F9',
  },
  scenario: {
    tabArgb: 'FF7C3AED',
    bannerBg: 'FF4C1D95',
    subBannerBg: 'FFF5F3FF',
    accent: 'FF7C3AED',
    sectionBg: 'FFEDE9FE',
    tableHeaderBg: 'FF5B21B6',
    totalBg: 'FFEDE9FE',
    subtotalBg: 'FFF5F3FF',
  },
  ratios: {
    tabArgb: 'FF0E7490',
    bannerBg: 'FF164E63',
    subBannerBg: 'FFECFEFF',
    accent: 'FF0891B2',
    sectionBg: 'FFCFFAFE',
    tableHeaderBg: 'FF155E75',
    totalBg: 'FFCFFAFE',
    subtotalBg: 'FFECFEFF',
  },
};

type CellAlign = 'left' | 'center' | 'right';
type CellRole =
  | 'plain'
  | 'data'
  | 'input'
  | 'muted'
  | 'ref'
  | 'subtotal'
  | 'total'
  | 'hero'
  | 'inflow'
  | 'badgeGood'
  | 'badgeBad'
  | 'badgeWarn'
  | 'badgeNeutral'
  | 'paramLabel'
  | 'paramInput';

interface StyledCellSpec {
  kind: 'num' | 'fml' | 'strFml' | 'str' | 'bool';
  v: number | string | boolean;
  f?: string;
  z?: string;
  role?: CellRole;
  align?: CellAlign;
  bold?: boolean;
  italic?: boolean;
  wrap?: boolean;
  indent?: number;
  fontSize?: number;
  fillArgb?: string;
  fontArgb?: string;
  borderArgb?: string;
  borderMedium?: boolean;
}

type CellInput = string | number | boolean | null | undefined | StyledCellSpec;

function encodeCol(c: number): string {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function encodeCell(r: number, c: number): string {
  return `${encodeCol(c)}${r + 1}`;
}

function qSheet(sheetName: string): string {
  return `'${sheetName.replace(/'/g, "''")}'`;
}

function ref(r: number, c: number, sheetName?: string): string {
  const addr = encodeCell(r, c);
  return sheetName ? `${qSheet(sheetName)}!${addr}` : addr;
}

function range(r1: number, c1: number, r2: number, c2: number, sheetName?: string): string {
  const start = encodeCell(r1, c1);
  const end = encodeCell(r2, c2);
  return sheetName ? `${qSheet(sheetName)}!${start}:${end}` : `${start}:${end}`;
}

function numCell(
  v: number,
  z = FMT_IDR,
  opts?: Partial<StyledCellSpec>,
): StyledCellSpec {
  const safe = Number.isFinite(v) ? v : 0;
  return { kind: 'num', v: safe, z, ...opts };
}

function fmlCell(
  f: string,
  v: number,
  z = FMT_IDR,
  opts?: Partial<StyledCellSpec>,
): StyledCellSpec {
  const safe = Number.isFinite(v) ? v : 0;
  return {
    kind: 'fml',
    f: f.startsWith('=') ? f.slice(1) : f,
    v: safe,
    z,
    ...opts,
  };
}

function strFmlCell(
  f: string,
  v: string,
  opts?: Partial<StyledCellSpec>,
): StyledCellSpec {
  return {
    kind: 'strFml',
    f: f.startsWith('=') ? f.slice(1) : f,
    v,
    ...opts,
  };
}

function pctCell(pctValue: number, opts?: Partial<StyledCellSpec>): StyledCellSpec {
  const safe = Number.isFinite(pctValue) ? pctValue / 100 : 0;
  return { kind: 'num', v: safe, z: FMT_PCT, ...opts };
}

function styledStr(v: string, opts?: Partial<StyledCellSpec>): StyledCellSpec {
  return { kind: 'str', v, ...opts };
}

function sumRangeFormula(
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  sheetName?: string,
): string {
  return `SUM(${range(r1, c1, r2, c2, sheetName)})`;
}

function sumCellListFormula(refs: string[]): string {
  if (refs.length === 0) return '0';
  if (refs.length === 1) return refs[0];
  return `SUM(${refs.join(',')})`;
}

function estimateWrappedHeight(text: string, approxCharsPerLine: number, minPt = 22): number {
  const lines = text
    .split(/\r?\n/)
    .reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.length / Math.max(12, approxCharsPerLine))), 0);
  return Math.max(minPt, lines * 15 + 10);
}

function thinBorder(argb = 'FFCBD5E1'): Partial<ExcelJS.Border> {
  return { style: 'thin', color: { argb } };
}

function mediumBorder(argb = 'FF64748B'): Partial<ExcelJS.Border> {
  return { style: 'medium', color: { argb } };
}

function doubleBorder(argb = 'FF0F172A'): Partial<ExcelJS.Border> {
  return { style: 'double', color: { argb } };
}

function solidFill(argb: string): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb },
  };
}

interface RowApplyOptions {
  rowRole?:
    | 'tableHeader'
    | 'data'
    | 'helper'
    | 'itemHeader'
    | 'subtotal'
    | 'total'
    | 'hero'
    | 'inflow'
    | 'paramBar'
    | 'plain';
  zebraIndex?: number;
  heightPt?: number;
  defaultAlignFromCol?: number;
}

class StyledSheetBuilder {
  private ws: ExcelJS.Worksheet;
  private theme: SheetTheme;
  private currentRow = 0;
  private maxCol = 0;
  private colMeasuredWidths: number[] = [];

  constructor(wb: ExcelJS.Workbook, sheetName: string, theme: SheetTheme) {
    this.theme = theme;
    const sheetOptions: Partial<ExcelJS.AddWorksheetOptions> = {
      properties: {
        tabColor: { argb: theme.tabArgb },
      },
      views: [{ showGridLines: false }],
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.35,
          right: 0.35,
          top: 0.45,
          bottom: 0.45,
          header: 0.25,
          footer: 0.25,
        },
      },
    };
    const existing = wb.getWorksheet(sheetName);
    const headerFooter: Partial<ExcelJS.HeaderFooter> = {
      oddHeader:
        '&L&"Calibri,Bold"&K475569Danantara Indonesia | PTPN III | PTPN I&R&"Calibri,Regular"&K64748BStudi Kelayakan Bisnis',
      oddFooter: `&L&"Calibri,Italic"&K64748B${sheetName}&R&"Calibri,Regular"&K64748BHalaman &P dari &N`,
    };
    if (existing) {
      this.ws = existing;
      this.ws.properties.tabColor = { argb: theme.tabArgb };
      this.ws.views = [{ showGridLines: false }];
      this.ws.pageSetup = sheetOptions.pageSetup!;
      this.ws.headerFooter = headerFooter;
    } else {
      this.ws = wb.addWorksheet(sheetName, sheetOptions);
      this.ws.headerFooter = headerFooter;
    }
  }

  get nextRow(): number {
    return this.currentRow;
  }

  private trackWidth(c: number, spec: StyledCellSpec): void {
    let est = 8;
    if (spec.kind === 'str' || spec.kind === 'strFml') {
      const text = String(spec.v ?? '');
      const firstLine = text.split('\n').reduce((m, line) => Math.max(m, line.length), 0);
      est = spec.wrap ? Math.min(48, firstLine + 3) : firstLine + 3;
    } else if (spec.kind === 'num' || spec.kind === 'fml') {
      const n = Number(spec.v ?? 0);
      if (spec.z === FMT_IDR) {
        const formattedLen = `Rp ${Math.round(Math.abs(n)).toLocaleString('id-ID')}`.length + (n < 0 ? 2 : 0);
        est = formattedLen + 3;
      } else if (spec.z === FMT_PCT) {
        est = 10;
      } else if (spec.z === FMT_IDX || spec.z === FMT_DF) {
        est = 11;
      } else {
        est = String(Math.round(n)).length + 4;
      }
    }
    if ((this.colMeasuredWidths[c] ?? 0) < est) {
      this.colMeasuredWidths[c] = est;
    }
  }

  private toSpec(input: CellInput): StyledCellSpec | null {
    if (input === null || input === undefined) return null;
    if (typeof input === 'object' && 'kind' in input) return input;
    if (typeof input === 'number') return numCell(input, FMT_NUM);
    if (typeof input === 'boolean') return { kind: 'bool', v: input };
    return { kind: 'str', v: String(input) };
  }

  private applyCellStyle(
    cell: ExcelJS.Cell,
    c: number,
    spec: StyledCellSpec,
    rowOpts?: RowApplyOptions,
  ): void {
    const role = spec.role ?? (rowOpts?.rowRole === 'helper' ? 'muted' : 'data');
    const rowRole = rowOpts?.rowRole ?? 'data';
    const isNumeric = spec.kind === 'num' || spec.kind === 'fml';
    const defaultAlign: CellAlign =
      spec.align ??
      (isNumeric
        ? 'right'
        : rowOpts?.defaultAlignFromCol !== undefined && c >= rowOpts.defaultAlignFromCol
          ? 'right'
          : 'left');

    if (rowRole === 'tableHeader') {
      cell.fill = solidFill(spec.fillArgb ?? this.theme.tableHeaderBg);
      cell.font = {
        name: FONT_NAME,
        size: 10,
        bold: true,
        color: { argb: spec.fontArgb ?? 'FFFFFFFF' },
      };
      cell.alignment = {
        horizontal: spec.align ?? (c >= (rowOpts?.defaultAlignFromCol ?? 99) ? 'right' : 'left'),
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = {
        top: mediumBorder(this.theme.tableHeaderBg),
        bottom: mediumBorder(this.theme.accent),
        left: thinBorder('FF475569'),
        right: thinBorder('FF475569'),
      };
      return;
    }

    if (rowRole === 'paramBar') {
      const isParamInput = role === 'paramInput';
      cell.fill = solidFill(isParamInput ? 'FFEFF6FF' : 'FFF8FAFC');
      cell.font = {
        name: FONT_NAME,
        size: 10,
        bold: isParamInput || role === 'paramLabel',
        color: { argb: isParamInput ? 'FF1D4ED8' : 'FF0F172A' },
      };
      cell.alignment = {
        horizontal: spec.align ?? (isNumeric ? 'right' : 'left'),
        vertical: 'middle',
      };
      cell.border = {
        top: thinBorder(isParamInput ? 'FF93C5FD' : 'FFCBD5E1'),
        bottom: thinBorder(isParamInput ? 'FF93C5FD' : 'FFCBD5E1'),
        left: thinBorder(isParamInput ? 'FF93C5FD' : 'FFCBD5E1'),
        right: thinBorder(isParamInput ? 'FF93C5FD' : 'FFCBD5E1'),
      };
      return;
    }

    // Default row fill
    const isEven = (rowOpts?.zebraIndex ?? 0) % 2 === 0;
    let fillArgb = isEven ? 'FFFFFFFF' : 'FFF8FAFC';
    let fontArgb = 'FF0F172A';
    let bold = spec.bold ?? false;
    let italic = spec.italic ?? false;
    let fontSize = 10;
    let border: Partial<ExcelJS.Borders> = {
      top: thinBorder('FFE2E8F0'),
      bottom: thinBorder('FFE2E8F0'),
      left: thinBorder('FFE2E8F0'),
      right: thinBorder('FFE2E8F0'),
    };

    if (rowRole === 'helper') {
      fillArgb = 'FFFAFAFA';
      fontArgb = 'FF64748B';
      italic = true;
      fontSize = 9.5;
    } else if (rowRole === 'itemHeader') {
      fillArgb = 'FFF8FAFC';
      bold = c === 0 ? true : bold;
      border = {
        top: mediumBorder('FF94A3B8'),
        bottom: thinBorder('FFE2E8F0'),
        left: thinBorder('FFE2E8F0'),
        right: thinBorder('FFE2E8F0'),
      };
    } else if (rowRole === 'subtotal') {
      fillArgb = this.theme.subtotalBg;
      bold = true;
      border = {
        top: thinBorder('FF64748B'),
        bottom: thinBorder('FF64748B'),
        left: thinBorder('FFCBD5E1'),
        right: thinBorder('FFCBD5E1'),
      };
    } else if (rowRole === 'total') {
      fillArgb = this.theme.totalBg;
      bold = true;
      fontSize = 10.5;
      border = {
        top: thinBorder('FF0F172A'),
        bottom: doubleBorder('FF0F172A'),
        left: thinBorder('FFCBD5E1'),
        right: thinBorder('FFCBD5E1'),
      };
    } else if (rowRole === 'hero') {
      fillArgb = 'FFD1FAE5';
      fontArgb = 'FF064E3B';
      bold = true;
      fontSize = 10.5;
      border = {
        top: mediumBorder('FF059669'),
        bottom: doubleBorder('FF065F46'),
        left: thinBorder('FFA7F3D0'),
        right: thinBorder('FFA7F3D0'),
      };
    } else if (rowRole === 'inflow') {
      fillArgb = 'FFECFDF5';
      fontArgb = 'FF065F46';
    }

    // Cell-level role overrides
    if (role === 'input') {
      fillArgb = 'FFEFF6FF';
      fontArgb = 'FF1D4ED8';
      border = {
        top: thinBorder('FFBFDBFE'),
        bottom: thinBorder('FFBFDBFE'),
        left: thinBorder('FFBFDBFE'),
        right: thinBorder('FFBFDBFE'),
      };
    } else if (role === 'ref') {
      fontArgb = 'FF64748B';
      italic = true;
      fontSize = 9.5;
    } else if (role === 'muted') {
      fontArgb = 'FF64748B';
      italic = true;
    } else if (role === 'badgeGood') {
      fillArgb = 'FFDCFCE7';
      fontArgb = 'FF15803D';
      bold = true;
      border = {
        top: thinBorder('FF86EFAC'),
        bottom: thinBorder('FF86EFAC'),
        left: thinBorder('FF86EFAC'),
        right: thinBorder('FF86EFAC'),
      };
    } else if (role === 'badgeBad') {
      fillArgb = 'FFFEE2E2';
      fontArgb = 'FFB91C1C';
      bold = true;
      border = {
        top: thinBorder('FFFCA5A5'),
        bottom: thinBorder('FFFCA5A5'),
        left: thinBorder('FFFCA5A5'),
        right: thinBorder('FFFCA5A5'),
      };
    } else if (role === 'badgeWarn') {
      fillArgb = 'FFFEF3C7';
      fontArgb = 'FFB45309';
      bold = true;
      border = {
        top: thinBorder('FFFCD34D'),
        bottom: thinBorder('FFFCD34D'),
        left: thinBorder('FFFCD34D'),
        right: thinBorder('FFFCD34D'),
      };
    } else if (role === 'badgeNeutral') {
      fillArgb = 'FFF1F5F9';
      fontArgb = 'FF475569';
      bold = true;
      border = {
        top: thinBorder('FFCBD5E1'),
        bottom: thinBorder('FFCBD5E1'),
        left: thinBorder('FFCBD5E1'),
        right: thinBorder('FFCBD5E1'),
      };
    }

    if (spec.fillArgb) fillArgb = spec.fillArgb;
    if (spec.fontArgb) fontArgb = spec.fontArgb;
    if (spec.borderArgb) {
      const b = spec.borderMedium ? mediumBorder(spec.borderArgb) : thinBorder(spec.borderArgb);
      border = { top: b, bottom: b, left: b, right: b };
    }

    if (spec.fontSize) fontSize = spec.fontSize;

    cell.fill = solidFill(fillArgb);
    cell.font = {
      name: FONT_NAME,
      size: fontSize,
      bold,
      italic,
      color: { argb: fontArgb },
    };
    cell.alignment = {
      horizontal: defaultAlign,
      vertical: 'middle',
      wrapText: spec.wrap ?? false,
      indent: spec.indent ?? 0,
    };
    cell.border = border;
  }

  setCell(
    r: number,
    c: number,
    input: CellInput,
    rowOpts?: RowApplyOptions,
  ): void {
    const spec = this.toSpec(input);
    if (!spec) return;
    const cell = this.ws.getCell(r + 1, c + 1);
    if (spec.kind === 'fml') {
      cell.value = {
        formula: spec.f ?? '0',
        result: typeof spec.v === 'number' && Number.isFinite(spec.v) ? spec.v : 0,
      };
      if (spec.z) cell.numFmt = spec.z;
    } else if (spec.kind === 'strFml') {
      cell.value = {
        formula: spec.f ?? '""',
        result: String(spec.v ?? ''),
      };
    } else if (spec.kind === 'num') {
      cell.value = typeof spec.v === 'number' && Number.isFinite(spec.v) ? spec.v : 0;
      if (spec.z) cell.numFmt = spec.z;
    } else if (spec.kind === 'bool') {
      cell.value = Boolean(spec.v);
    } else {
      cell.value = String(spec.v ?? '');
    }

    if (rowOpts?.rowRole !== 'plain') {
      this.applyCellStyle(cell, c, spec, rowOpts);
    }
    this.trackWidth(c, spec);

    if (c > this.maxCol) this.maxCol = c;
    if (r >= this.currentRow) this.currentRow = r + 1;
  }

  addRow(cells: CellInput[], opts?: RowApplyOptions | number): number {
    const rowOpts: RowApplyOptions =
      typeof opts === 'number' ? { heightPt: opts } : opts ?? {};
    const r = this.currentRow;
    cells.forEach((cell, c) => {
      if (cell !== null && cell !== undefined) {
        this.setCell(r, c, cell, rowOpts);
      }
    });
    const height = rowOpts.heightPt ?? (rowOpts.rowRole === 'tableHeader' ? 28 : 21);
    this.ws.getRow(r + 1).height = height;
    this.currentRow = r + 1;
    return r;
  }

  addBlankRow(heightPt = 10): number {
    const r = this.currentRow;
    this.ws.getRow(r + 1).height = heightPt;
    this.currentRow = r + 1;
    return r;
  }

  merge(r1: number, c1: number, r2: number, c2: number): void {
    this.ws.mergeCells(r1 + 1, c1 + 1, r2 + 1, c2 + 1);
    if (c2 > this.maxCol) this.maxCol = c2;
  }

  addBanner(title: string, subtitle: string, colSpan: number): void {
    const span = Math.max(1, colSpan);
    const r1 = this.currentRow;
    for (let c = 0; c < span; c++) {
      const cell = this.ws.getCell(r1 + 1, c + 1);
      if (c === 0) cell.value = title;
      cell.fill = solidFill(this.theme.bannerBg);
      cell.font = {
        name: FONT_NAME,
        size: 14.5,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: true };
      cell.border = {
        top: mediumBorder(this.theme.accent),
      };
    }
    if (span > 1) this.merge(r1, 0, r1, span - 1);
    this.ws.getRow(r1 + 1).height = title.length > 75 ? 40 : 34;
    this.currentRow = r1 + 1;

    const r2 = this.currentRow;
    for (let c = 0; c < span; c++) {
      const cell = this.ws.getCell(r2 + 1, c + 1);
      if (c === 0) cell.value = subtitle;
      cell.fill = solidFill(this.theme.subBannerBg);
      cell.font = {
        name: FONT_NAME,
        size: 9.5,
        italic: true,
        color: { argb: 'FF334155' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: true };
      cell.border = {
        bottom: mediumBorder(this.theme.accent),
      };
    }
    if (span > 1) this.merge(r2, 0, r2, span - 1);
    this.ws.getRow(r2 + 1).height = subtitle.length > 130 ? 30 : 23;
    this.currentRow = r2 + 1;

    this.addBlankRow(10);
  }

  addSectionTitle(title: string, colSpan: number): number {
    const span = Math.max(1, colSpan);
    const r = this.currentRow;
    for (let c = 0; c < span; c++) {
      const cell = this.ws.getCell(r + 1, c + 1);
      if (c === 0) cell.value = title;
      cell.fill = solidFill(this.theme.sectionBg);
      cell.font = {
        name: FONT_NAME,
        size: 10.5,
        bold: true,
        color: { argb: 'FF0F172A' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
      cell.border = {
        top: thinBorder(this.theme.accent),
        bottom: mediumBorder(this.theme.accent),
        left: c === 0 ? mediumBorder(this.theme.accent) : undefined,
        right: c === span - 1 ? thinBorder(this.theme.accent) : undefined,
      };
    }
    if (span > 1) this.merge(r, 0, r, span - 1);
    this.ws.getRow(r + 1).height = 24;
    this.currentRow = r + 1;
    return r;
  }

  applyOuterBoxBorder(r1: number, c1: number, r2: number, c2: number, argb = 'FF94A3B8'): void {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = this.ws.getCell(r + 1, c + 1);
        const existing = cell.border ?? {};
        cell.border = {
          ...existing,
          ...(r === r1 ? { top: existing.top ?? thinBorder(argb) } : {}),
          ...(r === r2 ? { bottom: existing.bottom ?? thinBorder(argb) } : {}),
          ...(c === c1 ? { left: thinBorder(argb) } : {}),
          ...(c === c2 ? { right: thinBorder(argb) } : {}),
        };
      }
    }
  }

  addDataBar(r1: number, c1: number, r2: number, c2: number): void {
    if (r2 < r1 || c2 < c1) return;
    this.ws.addConditionalFormatting({
      ref: range(r1, c1, r2, c2),
      rules: [
        {
          type: 'dataBar',
          priority: 1,
          cfvo: [{ type: 'min' }, { type: 'max' }],
          gradient: true,
          border: false,
          showValue: true,
        },
      ],
    });
  }

  finalize(
    minColWidths: number[],
    freeze?: { xSplit?: number; ySplit?: number },
    autoFit = true,
    printTitles?: { printTitlesRow?: string; printTitlesColumn?: string },
  ): ExcelJS.Worksheet {
    const totalCols = Math.max(this.maxCol + 1, minColWidths.length);
    for (let c = 0; c < totalCols; c++) {
      const minW = minColWidths[c] ?? 16;
      const measured = this.colMeasuredWidths[c] ?? minW;
      const finalW = autoFit ? Math.max(minW, Math.min(48, measured)) : minW;
      this.ws.getColumn(c + 1).width = finalW;
    }
    if (printTitles?.printTitlesRow) {
      this.ws.pageSetup.printTitlesRow = printTitles.printTitlesRow;
    }
    if (printTitles?.printTitlesColumn) {
      this.ws.pageSetup.printTitlesColumn = printTitles.printTitlesColumn;
    }
    if (freeze && ((freeze.xSplit ?? 0) > 0 || (freeze.ySplit ?? 0) > 0)) {
      this.ws.views = [
        {
          state: 'frozen',
          xSplit: freeze.xSplit ?? 0,
          ySplit: freeze.ySplit ?? 0,
          showGridLines: false,
        },
      ];
    } else {
      this.ws.views = [{ showGridLines: false }];
    }
    return this.ws;
  }
}

function describeEscalationMode(item: OperatingLineItem): string {
  if (item.escalationMode === 'fixed') return 'Tetap / Tahun (%)';
  if (item.escalationMode === 'custom') return 'Berbeda Tiap Tahun';
  return 'Tanpa Eskalasi';
}

function describeFrequency(item: OperatingLineItem): string {
  if (item.unitFrequency === 'monthly') return 'Per Bulan (×12)';
  if (item.unitFrequency === 'daily') return 'Per Hari (×365)';
  return 'Per Tahun (×1)';
}

function isOperatingUnitSynced(item: OperatingLineItem, duration: number): boolean {
  if (item.inputMode !== 'unit_price') return false;
  const unitPrice = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice ?? 0) : 0;
  const mult = getFrequencyMultiplier(item.unitFrequency);
  const volumes = resizeNumberArray(
    item.yearlyVolumes ?? [],
    duration,
    item.yearlyVolumes?.[0] ?? 0,
  );
  for (let i = 0; i < duration; i++) {
    const vol = Number.isFinite(volumes[i]) ? Math.max(0, volumes[i]) : 0;
    const expected = Math.round(vol * mult * unitPrice);
    const actual = Number.isFinite(item.yearlyValues[i]) ? Math.max(0, item.yearlyValues[i]) : 0;
    if (Math.abs(expected - actual) > 1e-6) return false;
  }
  return true;
}

function isInvestmentUnitSynced(item: InvestmentItem, duration: number): boolean {
  if (item.inputMode !== 'unit_price') return false;
  const unitPrice = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice ?? 0) : 0;
  if (item.timingMode === 'upfront') {
    const qty = Number.isFinite(item.upfrontQuantity) ? Math.max(0, item.upfrontQuantity ?? 0) : 0;
    const actual = Number.isFinite(item.upfrontAmount) ? Math.max(0, item.upfrontAmount) : 0;
    return Math.abs(Math.round(qty * unitPrice) - actual) <= 1e-6;
  }
  for (let t = 0; t <= duration; t++) {
    const rawQty = item.stagedQuantities?.[t];
    const qty = Number.isFinite(rawQty) ? Math.max(0, rawQty ?? 0) : 0;
    const rawAmt = item.stagedAmounts[t];
    const actual = Number.isFinite(rawAmt) ? Math.max(0, rawAmt) : 0;
    if (Math.abs(Math.round(qty * unitPrice) - actual) > 1e-6) return false;
  }
  return true;
}

function buildOperatingScheduleSheet(params: {
  wb: ExcelJS.Workbook;
  sheetName: string;
  theme: SheetTheme;
  bannerTitle: string;
  bannerSubtitle: string;
  sectionATitle: string;
  sectionBTitle: string;
  itemNoun: string;
  unitPriceHeader: string;
  totalLabel: string;
  items: OperatingLineItem[];
  duration: number;
  baseYear: number;
  revenueTotalRow?: { sheetName: string; row: number; startCol: number };
  revenueSharing?: { enabled: boolean; ratePct: number; yearlyAmounts: number[] };
}): {
  ws: ExcelJS.Worksheet;
  itemEffectiveRows: number[];
  revenueSharingRow: number | null;
  totalRow: number;
  yearStartCol: number;
  totalCol: number;
} {
  const {
    wb,
    sheetName,
    theme,
    bannerTitle,
    bannerSubtitle,
    sectionATitle,
    sectionBTitle,
    itemNoun,
    unitPriceHeader,
    totalLabel,
    items,
    duration,
    baseYear,
    revenueTotalRow,
    revenueSharing,
  } = params;

  const sb = new StyledSheetBuilder(wb, sheetName, theme);
  const yearStartCol = 2; // C = Thn 1
  const totalCol = yearStartCol + duration;
  const secACols = 10; // A..J
  const maxCols = Math.max(secACols, totalCol + 1);

  sb.addBanner(bannerTitle, bannerSubtitle, maxCols);

  // Section A: Parameter & Asumsi per Item (10 cols A..J — No. merged into Item Name so Col A matches Section B)
  sb.addSectionTitle(sectionATitle, secACols);
  const secAHeaderRow = sb.addRow(
    [
      `Nama ${itemNoun}`,
      'Metode Input',
      'Satuan',
      unitPriceHeader,
      'Periode Volume',
      'Faktor Periode',
      'Mode Eskalasi',
      'Eskalasi Tetap (%)',
      `Akumulasi ${duration} Thn (Rp)`,
      'Sumber / Catatan Asumsi',
    ],
    { rowRole: 'tableHeader', defaultAlignFromCol: 3 },
  );
  // Center Satuan & Faktor Periode header
  sb.setCell(secAHeaderRow, 2, styledStr('Satuan', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secAHeaderRow, 5, styledStr('Faktor Periode', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secAHeaderRow, 9, styledStr('Sumber / Catatan Asumsi', { align: 'left' }), {
    rowRole: 'tableHeader',
  });

  const paramRowIndices: number[] = [];
  const UNIT_PRICE_COL = 3; // D
  const FREQ_MULT_COL = 5; // F
  const ESC_RATE_COL = 7; // H
  const ACCUM_COL = 8; // I

  if (items.length === 0) {
    sb.addRow(
      [`Belum ada item ${itemNoun.toLowerCase()}`, '-', '-', 0, '-', 1, '-', 0, 0, '-'],
      { rowRole: 'data', zebraIndex: 0 },
    );
  } else {
    items.forEach((item, idx) => {
      const isUnit = isOperatingUnitSynced(item, duration);
      const mult = getFrequencyMultiplier(item.unitFrequency);
      const displayName = `${idx + 1}. ${item.name || `${itemNoun} #${idx + 1}`}`;
      const noteText = item.assumptionNote?.trim() || '-';
      const rowHeight = Math.max(
        estimateWrappedHeight(displayName, 28, 22),
        estimateWrappedHeight(noteText, 30, 22),
      );
      const r = sb.addRow(
        [
          styledStr(displayName, { bold: true, wrap: true }),
          isUnit ? 'Volume × Harga Satuan' : 'Nominal Langsung (Rp)',
          styledStr(isUnit ? item.unitLabel?.trim() || 'unit' : '-', { align: 'center' }),
          isUnit
            ? numCell(item.unitPrice ?? 0, FMT_IDR, { role: 'input' })
            : numCell(0, FMT_IDR, { role: 'muted' }),
          isUnit ? describeFrequency(item) : '-',
          isUnit
            ? numCell(mult, FMT_NUM, { align: 'center' })
            : numCell(1, FMT_NUM, { align: 'center', role: 'muted' }),
          describeEscalationMode(item),
          item.escalationMode === 'fixed'
            ? pctCell(item.fixedEscalationRate, { role: 'input' })
            : pctCell(0, { role: 'muted' }),
          numCell(0, FMT_IDR, { bold: true }),
          styledStr(noteText, {
            align: 'left',
            wrap: true,
            role: item.assumptionNote?.trim() ? 'data' : 'muted',
          }),
        ],
        { rowRole: 'data', zebraIndex: idx, heightPt: rowHeight },
      );
      paramRowIndices.push(r);
    });
  }

  let rsParamRow: number | null = null;
  const clampedRsRatePct = revenueSharing
    ? Math.max(0, Math.min(100, revenueSharing.ratePct))
    : 0;
  if (revenueSharing?.enabled) {
    rsParamRow = sb.addRow(
      [
        styledStr(`${items.length + 1}. Biaya Revenue Sharing (% Pend. Kotor)`, { bold: true }),
        'Persentase Omzet',
        styledStr('% Pend.', { align: 'center' }),
        styledStr('-', { align: 'center', role: 'muted' }),
        'Tahunan',
        numCell(1, FMT_NUM, { align: 'center' }),
        'Otomatis dari Omzet',
        pctCell(clampedRsRatePct, { role: 'input' }),
        numCell(0, FMT_IDR, { bold: true }),
        styledStr('Persentase otomatis dari total pendapatan kotor', { role: 'muted' }),
      ],
      { rowRole: 'data', zebraIndex: items.length },
    );
  }

  // Section A Total Row
  const secATotalRow = sb.nextRow;
  const secAParamAllRows = [...paramRowIndices, ...(rsParamRow !== null ? [rsParamRow] : [])];
  const secAFml =
    secAParamAllRows.length > 0
      ? sumRangeFormula(secAParamAllRows[0], ACCUM_COL, secAParamAllRows[secAParamAllRows.length - 1], ACCUM_COL)
      : '0';
  sb.addRow(
    [
      `TOTAL AKUMULASI ${itemNoun.toUpperCase()} (${duration} TAHUN)`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      fmlCell(secAFml, 0, FMT_IDR),
      '',
    ],
    { rowRole: 'total', heightPt: 23 },
  );
  sb.merge(secATotalRow, 0, secATotalRow, 7);
  sb.applyOuterBoxBorder(secAHeaderRow, 0, secATotalRow, secACols - 1, theme.accent);
  if (secAParamAllRows.length > 0) {
    sb.addDataBar(
      secAParamAllRows[0],
      ACCUM_COL,
      secAParamAllRows[secAParamAllRows.length - 1],
      ACCUM_COL,
    );
  }

  sb.addBlankRow(14);

  // Section B: Per-Year Schedule
  sb.addSectionTitle(sectionBTitle, totalCol + 1);
  const yearHeaders: CellInput[] = ['Komponen / Item', 'Keterangan'];
  for (let t = 1; t <= duration; t++) {
    yearHeaders.push(`Thn ${t}\n(${baseYear + t})`);
  }
  yearHeaders.push(`Total ${duration} Thn`);
  const secBHeaderRow = sb.addRow(yearHeaders, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 2,
    heightPt: 30,
  });

  const itemEffectiveRows: number[] = [];

  if (items.length === 0) {
    const emptyCells: CellInput[] = [`Belum ada ${itemNoun.toLowerCase()}`, '-'];
    for (let t = 1; t <= duration; t++) emptyCells.push(numCell(0, FMT_IDR));
    emptyCells.push(
      fmlCell(sumRangeFormula(sb.nextRow, yearStartCol, sb.nextRow, yearStartCol + duration - 1), 0, FMT_IDR),
    );
    const rEmpty = sb.addRow(emptyCells, { rowRole: 'data', zebraIndex: 0 });
    itemEffectiveRows.push(rEmpty);
  } else {
    items.forEach((item, idx) => {
      const paramRow = paramRowIndices[idx];
      const isUnit = isOperatingUnitSynced(item, duration);
      const shouldEscalate =
        item.escalationMode !== 'none' &&
        (!item.hasManualPerYearEdits || item.applyEscalationToManual);
      const effectiveSeries = computeEscalatedSeries(item, duration);

      let baseRow: number;

      if (isUnit) {
        const volumes = resizeNumberArray(
          item.yearlyVolumes ?? [],
          duration,
          item.yearlyVolumes?.[0] ?? 0,
        );
        const unitLabel = item.unitLabel?.trim() || 'unit';
        const freqLabel = getFrequencyShortLabel(item.unitFrequency);
        const volCells: CellInput[] = [
          styledStr(`${idx + 1}. ${item.name || itemNoun}`, { bold: true }),
          `Volume (${unitLabel}/${freqLabel})`,
        ];
        volumes.forEach((vol) => volCells.push(numCell(vol, FMT_QTY, { role: 'input' })));
        const volRow = sb.nextRow;
        const volTotal = volumes.reduce((s, v) => s + v, 0);
        volCells.push(
          fmlCell(
            sumRangeFormula(volRow, yearStartCol, volRow, yearStartCol + duration - 1),
            volTotal,
            FMT_QTY,
            { bold: true },
          ),
        );
        sb.addRow(volCells, { rowRole: 'itemHeader' });

        const baseCells: CellInput[] = [
          styledStr('   Nilai Dasar', { indent: 1, role: 'muted' }),
          'Volume × Faktor × Harga Satuan',
        ];
        baseRow = sb.nextRow;
        let baseSum = 0;
        for (let i = 0; i < duration; i++) {
          const c = yearStartCol + i;
          const val = Math.round(
            (volumes[i] ?? 0) *
              getFrequencyMultiplier(item.unitFrequency) *
              (item.unitPrice ?? 0),
          );
          baseSum += val;
          baseCells.push(
            fmlCell(
              `ROUND(${ref(volRow, c)}*${ref(paramRow, FREQ_MULT_COL)}*${ref(paramRow, UNIT_PRICE_COL)},0)`,
              val,
              FMT_IDR,
            ),
          );
        }
        baseCells.push(
          fmlCell(
            sumRangeFormula(baseRow, yearStartCol, baseRow, yearStartCol + duration - 1),
            baseSum,
            FMT_IDR,
          ),
        );
        sb.addRow(baseCells, { rowRole: 'data', zebraIndex: 0 });
      } else {
        const baseCells: CellInput[] = [
          styledStr(`${idx + 1}. ${item.name || itemNoun}`, { bold: true }),
          'Nilai Dasar Input (Rp)',
        ];
        baseRow = sb.nextRow;
        let baseSum = 0;
        for (let i = 0; i < duration; i++) {
          const val = Number.isFinite(item.yearlyValues[i])
            ? Math.max(0, item.yearlyValues[i])
            : 0;
          baseSum += val;
          baseCells.push(numCell(val, FMT_IDR, { role: 'input' }));
        }
        baseCells.push(
          fmlCell(
            sumRangeFormula(baseRow, yearStartCol, baseRow, yearStartCol + duration - 1),
            baseSum,
            FMT_IDR,
            { bold: true },
          ),
        );
        sb.addRow(baseCells, { rowRole: 'itemHeader' });
      }

      // Escalation Rate & Cumulative Factor helper rows
      const escRateCells: CellInput[] = [
        styledStr('   Tingkat Eskalasi', { indent: 1 }),
        shouldEscalate ? 'Kenaikan per tahun (%)' : 'Eskalasi tidak diterapkan',
      ];
      const escRateRow = sb.nextRow;
      const escRates: number[] = [];
      for (let i = 0; i < duration; i++) {
        let rate = 0;
        if (i >= 1 && shouldEscalate) {
          rate =
            item.escalationMode === 'fixed'
              ? item.fixedEscalationRate
              : item.customEscalationRates[i] ?? 0;
        }
        escRates.push(rate);
        if (i >= 1 && shouldEscalate && item.escalationMode === 'fixed') {
          escRateCells.push(fmlCell(ref(paramRow, ESC_RATE_COL), rate / 100, FMT_PCT));
        } else {
          escRateCells.push(
            pctCell(
              rate,
              i >= 1 && shouldEscalate && item.escalationMode === 'custom'
                ? { role: 'input' }
                : undefined,
            ),
          );
        }
      }
      escRateCells.push(styledStr('-', { align: 'center' }));
      sb.addRow(escRateCells, { rowRole: 'helper' });

      const factorCells: CellInput[] = [
        styledStr('   Faktor Kumulatif', { indent: 1 }),
        'Pengali indeks eskalasi',
      ];
      const factorRow = sb.nextRow;
      let runningFactor = 1;
      for (let i = 0; i < duration; i++) {
        const c = yearStartCol + i;
        if (i === 0) {
          factorCells.push(numCell(1, FMT_DF));
        } else {
          runningFactor *= Math.max(0, 1 + (escRates[i] ?? 0) / 100);
          factorCells.push(
            fmlCell(`${ref(factorRow, c - 1)}*MAX(0,1+${ref(escRateRow, c)})`, runningFactor, FMT_DF),
          );
        }
      }
      factorCells.push(styledStr('-', { align: 'center' }));
      sb.addRow(factorCells, { rowRole: 'helper' });

      // Effective Value Row (Subtotal for item)
      const effRow = sb.nextRow;
      const effCells: CellInput[] = [
        styledStr(`Subtotal: ${item.name || itemNoun}`, { bold: true }),
        'Nilai Efektif Setelah Eskalasi',
      ];
      let effTotal = 0;
      for (let i = 0; i < duration; i++) {
        const c = yearStartCol + i;
        const val = effectiveSeries[i] ?? 0;
        effTotal += val;
        effCells.push(fmlCell(`${ref(baseRow, c)}*${ref(factorRow, c)}`, val, FMT_IDR));
      }
      effCells.push(
        fmlCell(
          sumRangeFormula(effRow, yearStartCol, effRow, yearStartCol + duration - 1),
          effTotal,
          FMT_IDR,
        ),
      );
      sb.addRow(effCells, { rowRole: 'subtotal', heightPt: 22 });
      itemEffectiveRows.push(effRow);

      // Patch Section A accumulation cell to point to effRow total
      sb.setCell(paramRow, ACCUM_COL, fmlCell(ref(effRow, totalCol), effTotal, FMT_IDR, { bold: true }), {
        rowRole: 'data',
        zebraIndex: idx,
      });

      sb.addBlankRow(6);
    });
  }

  let revenueSharingRow: number | null = null;
  let rsSum = 0;
  if (revenueSharing?.enabled && rsParamRow !== null && revenueTotalRow) {
    revenueSharingRow = sb.nextRow;
    const rsCells: CellInput[] = [
      styledStr('Biaya Revenue Sharing', { bold: true }),
      `${clampedRsRatePct.toFixed(2)}% × Total Pendapatan Kotor`,
    ];
    for (let i = 0; i < duration; i++) {
      const revCol = revenueTotalRow.startCol + i;
      const val = revenueSharing.yearlyAmounts[i] ?? 0;
      rsSum += val;
      rsCells.push(
        fmlCell(
          `${ref(revenueTotalRow.row, revCol, revenueTotalRow.sheetName)}*${ref(rsParamRow, ESC_RATE_COL)}`,
          val,
          FMT_IDR,
        ),
      );
    }
    rsCells.push(
      fmlCell(
        sumRangeFormula(revenueSharingRow, yearStartCol, revenueSharingRow, yearStartCol + duration - 1),
        rsSum,
        FMT_IDR,
      ),
    );
    sb.addRow(rsCells, { rowRole: 'subtotal', heightPt: 22 });
    sb.setCell(rsParamRow, ACCUM_COL, fmlCell(ref(revenueSharingRow, totalCol), rsSum, FMT_IDR, { bold: true }), {
      rowRole: 'data',
      zebraIndex: items.length,
    });
    sb.addBlankRow(6);
  }

  // Grand Total Row
  const totalRow = sb.nextRow;
  const totalCells: CellInput[] = [totalLabel, 'Akumulasi Seluruh Item'];
  let grandSum = 0;
  for (let i = 0; i < duration; i++) {
    const c = yearStartCol + i;
    const refs = itemEffectiveRows.map((r) => ref(r, c));
    if (revenueSharingRow !== null) refs.push(ref(revenueSharingRow, c));

    const colSum =
      items.reduce(
        (acc, item) => acc + (computeEscalatedSeries(item, duration)[i] ?? 0),
        0,
      ) + (revenueSharing?.enabled ? revenueSharing.yearlyAmounts[i] ?? 0 : 0);
    grandSum += colSum;
    totalCells.push(fmlCell(sumCellListFormula(refs), colSum, FMT_IDR));
  }
  totalCells.push(
    fmlCell(
      sumRangeFormula(totalRow, yearStartCol, totalRow, yearStartCol + duration - 1),
      grandSum,
      FMT_IDR,
    ),
  );
  sb.addRow(totalCells, { rowRole: 'total', heightPt: 25 });

  // Patch Section A Total cached result
  sb.setCell(secATotalRow, ACCUM_COL, fmlCell(secAFml, grandSum, FMT_IDR), {
    rowRole: 'total',
    heightPt: 23,
  });

  sb.applyOuterBoxBorder(secBHeaderRow, 0, totalRow, totalCol, theme.accent);

  const minColWidths: number[] = [32, 28];
  for (let i = 0; i < duration; i++) minColWidths.push(19);
  minColWidths.push(22);
  while (minColWidths.length < secACols) {
    minColWidths.push(minColWidths.length === 9 ? 34 : 20);
  }
  minColWidths[9] = Math.max(minColWidths[9] ?? 0, 34);

  const ws = sb.finalize(
    minColWidths,
    { xSplit: 2 },
    true,
    { printTitlesRow: '1:2', printTitlesColumn: 'A:B' },
  );
  return {
    ws,
    itemEffectiveRows,
    revenueSharingRow,
    totalRow,
    yearStartCol,
    totalCol,
  };
}

function buildInvestmentSheet(
  wb: ExcelJS.Workbook,
  state: ProjectState,
  result: FeasibilityResult,
): {
  ws: ExcelJS.Worksheet;
  capexTotalRow: number;
  wcOutflowRow: number;
  salvageInflowRow: number;
  wcReturnInflowRow: number;
  depTotalRow: number;
  yearStartCol: number;
  totalCol: number;
} {
  const theme = THEMES.investment;
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const investments: InvestmentItem[] = state.investments;

  const sb = new StyledSheetBuilder(wb, SHEET_INVESTMENT, theme);
  const yearStartCol = 2; // C = Thn 0
  const totalCol = yearStartCol + duration + 1;
  const secACols = 11; // A..K
  const maxCols = Math.max(secACols, totalCol + 1);

  sb.addBanner(
    'KERTAS KERJA INVESTASI (CAPEX) & PENYUSUTAN ASET',
    `Proyek: ${state.general.projectName || 'Tanpa Nama'} · Horizon Tahun 0 s.d. Tahun ${duration} (${baseYear}–${baseYear + duration})`,
    maxCols,
  );

  // Bagian A: Daftar Aset & Kebijakan Penyusutan (11 cols A..K)
  sb.addSectionTitle('A. Daftar Item Investasi & Kebijakan Penyusutan Garis Lurus', secACols);
  const secAHeaderRow = sb.addRow(
    [
      'Nama Aset / Investasi',
      'Metode Input',
      'Satuan',
      'Harga Satuan (Rp)',
      'Pola Pengeluaran',
      'Disusutkan?',
      'Umur Ekonomis (Thn)',
      'Nilai Sisa (Rp)',
      'Total Investasi (Rp)',
      'Penyusutan Thn 1 (Rp)',
      'Sumber / Catatan Asumsi',
    ],
    { rowRole: 'tableHeader', defaultAlignFromCol: 3 },
  );
  sb.setCell(secAHeaderRow, 2, styledStr('Satuan', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secAHeaderRow, 5, styledStr('Disusutkan?', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secAHeaderRow, 10, styledStr('Sumber / Catatan Asumsi', { align: 'left' }), {
    rowRole: 'tableHeader',
  });

  const UNIT_PRICE_COL = 3; // D
  const DEP_FLAG_COL = 5; // F
  const LIFE_COL = 6; // G
  const SALVAGE_COL = 7; // H
  const TOTAL_COST_COL = 8; // I
  const DEP_Y1_COL = 9; // J

  const assetParamRows: number[] = [];
  const schedules = investments.map((item) => computeItemDepreciation(item, duration));

  if (investments.length === 0) {
    sb.addRow(['Belum ada item investasi', '-', '-', 0, '-', '-', 0, 0, 0, 0, '-'], {
      rowRole: 'data',
      zebraIndex: 0,
    });
  } else {
    investments.forEach((item, idx) => {
      const isUnit = isInvestmentUnitSynced(item, duration);
      const displayName = `${idx + 1}. ${item.name || `Investasi #${idx + 1}`}`;
      const noteText = item.assumptionNote?.trim() || '-';
      const rowHeight = Math.max(
        estimateWrappedHeight(displayName, 28, 22),
        estimateWrappedHeight(noteText, 30, 22),
      );
      const r = sb.addRow(
        [
          styledStr(displayName, { bold: true, wrap: true }),
          isUnit ? 'Jumlah Unit × Harga Satuan' : 'Nominal Langsung (Rp)',
          styledStr(isUnit ? item.unitLabel?.trim() || 'unit' : '-', { align: 'center' }),
          isUnit
            ? numCell(item.unitPrice ?? 0, FMT_IDR, { role: 'input' })
            : numCell(0, FMT_IDR, { role: 'muted' }),
          item.timingMode === 'staged' ? 'Bertahap per Tahun' : 'Sekaligus Awal (Thn 0)',
          styledStr(item.isDepreciable ? 'Ya' : 'Tidak', {
            align: 'center',
            role: item.isDepreciable ? 'badgeGood' : 'badgeNeutral',
          }),
          item.isDepreciable
            ? numCell(item.usefulLife, FMT_NUM, { role: 'input' })
            : numCell(0, FMT_NUM, { role: 'muted' }),
          numCell(item.salvageValue, FMT_IDR, { role: 'input' }),
          numCell(0, FMT_IDR, { bold: true }),
          numCell(0, FMT_IDR),
          styledStr(noteText, {
            align: 'left',
            wrap: true,
            role: item.assumptionNote?.trim() ? 'data' : 'muted',
          }),
        ],
        { rowRole: 'data', zebraIndex: idx, heightPt: rowHeight },
      );
      assetParamRows.push(r);
    });
  }

  // Section A Total Row
  const secATotalRow = sb.nextRow;
  const secASalvSum = investments.reduce((s, it) => s + Math.max(0, it.salvageValue || 0), 0);
  const secACostSum = schedules.reduce(
    (s, sc) => s + sc.investmentOutflowByYear.reduce((a, b) => a + b, 0),
    0,
  );
  const secADepY1Sum = result.cashFlows[1]?.depreciation ?? 0;

  const hasAssets = assetParamRows.length > 0;
  const rStart = hasAssets ? assetParamRows[0] : secATotalRow;
  const rEnd = hasAssets ? assetParamRows[assetParamRows.length - 1] : secATotalRow;

  sb.addRow(
    [
      'TOTAL INVESTASI ASET TETAP (CAPEX)',
      '',
      '',
      '',
      '',
      '',
      '',
      fmlCell(hasAssets ? sumRangeFormula(rStart, SALVAGE_COL, rEnd, SALVAGE_COL) : '0', secASalvSum, FMT_IDR),
      fmlCell(hasAssets ? sumRangeFormula(rStart, TOTAL_COST_COL, rEnd, TOTAL_COST_COL) : '0', secACostSum, FMT_IDR),
      fmlCell(hasAssets ? sumRangeFormula(rStart, DEP_Y1_COL, rEnd, DEP_Y1_COL) : '0', secADepY1Sum, FMT_IDR),
      '',
    ],
    { rowRole: 'total', heightPt: 23 },
  );
  sb.merge(secATotalRow, 0, secATotalRow, 6);
  sb.applyOuterBoxBorder(secAHeaderRow, 0, secATotalRow, secACols - 1, theme.accent);
  if (assetParamRows.length > 0) {
    sb.addDataBar(
      assetParamRows[0],
      TOTAL_COST_COL,
      assetParamRows[assetParamRows.length - 1],
      TOTAL_COST_COL,
    );
  }

  sb.addBlankRow(14);

  // Bagian B: Jadwal Pengeluaran Investasi & Modal Kerja (Thn 0 .. Thn N)
  sb.addSectionTitle('B. Jadwal Arus Keluar Investasi, Modal Kerja & Nilai Residu', totalCol + 1);
  const yearHeaders: CellInput[] = ['Item Investasi / Pos', 'Keterangan'];
  for (let t = 0; t <= duration; t++) {
    yearHeaders.push(`Thn ${t}\n(${baseYear + t})`);
  }
  yearHeaders.push('Total');
  const secBHeaderRow = sb.addRow(yearHeaders, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 2,
    heightPt: 30,
  });

  const assetOutflowRows: number[] = [];

  if (investments.length === 0) {
    const rowCells: CellInput[] = ['Belum ada item investasi', '-'];
    for (let t = 0; t <= duration; t++) rowCells.push(numCell(0, FMT_IDR));
    const r0 = sb.nextRow;
    rowCells.push(fmlCell(sumRangeFormula(r0, yearStartCol, r0, yearStartCol + duration), 0, FMT_IDR));
    sb.addRow(rowCells, { rowRole: 'data', zebraIndex: 0 });
    assetOutflowRows.push(r0);
  } else {
    investments.forEach((item, idx) => {
      const paramRow = assetParamRows[idx];
      const sched = schedules[idx];
      const isUnit = isInvestmentUnitSynced(item, duration);

      if (isUnit) {
        const unitLabel = item.unitLabel?.trim() || 'unit';
        const qtyRow = sb.nextRow;
        const qtyCells: CellInput[] = [
          styledStr(`${idx + 1}. ${item.name || 'Investasi'}`, { bold: true }),
          `Jumlah (${unitLabel})`,
        ];
        let qtySum = 0;
        for (let t = 0; t <= duration; t++) {
          const qty =
            item.timingMode === 'upfront'
              ? t === 0
                ? item.upfrontQuantity ?? 0
                : 0
              : item.stagedQuantities?.[t] ?? 0;
          qtySum += qty;
          qtyCells.push(numCell(qty, FMT_QTY, { role: 'input' }));
        }
        qtyCells.push(
          fmlCell(sumRangeFormula(qtyRow, yearStartCol, qtyRow, yearStartCol + duration), qtySum, FMT_QTY, {
            bold: true,
          }),
        );
        sb.addRow(qtyCells, { rowRole: 'itemHeader' });

        const amtRow = sb.nextRow;
        const amtCells: CellInput[] = [
          styledStr('   Nominal Investasi', { indent: 1, role: 'muted' }),
          'Unit × Harga Satuan',
        ];
        let amtSum = 0;
        for (let t = 0; t <= duration; t++) {
          const c = yearStartCol + t;
          const val = sched.investmentOutflowByYear[t] ?? 0;
          amtSum += val;
          amtCells.push(
            fmlCell(`ROUND(${ref(qtyRow, c)}*${ref(paramRow, UNIT_PRICE_COL)},0)`, val, FMT_IDR),
          );
        }
        amtCells.push(
          fmlCell(sumRangeFormula(amtRow, yearStartCol, amtRow, yearStartCol + duration), amtSum, FMT_IDR, {
            bold: true,
          }),
        );
        sb.addRow(amtCells, { rowRole: 'data', zebraIndex: 0 });
        assetOutflowRows.push(amtRow);
        sb.setCell(paramRow, TOTAL_COST_COL, fmlCell(ref(amtRow, totalCol), amtSum, FMT_IDR, { bold: true }), {
          rowRole: 'data',
          zebraIndex: idx,
        });
      } else {
        const amtRow = sb.nextRow;
        const amtCells: CellInput[] = [
          styledStr(`${idx + 1}. ${item.name || 'Investasi'}`, { bold: true }),
          item.timingMode === 'staged' ? 'Investasi Bertahap (Rp)' : 'Investasi Awal Thn 0 (Rp)',
        ];
        let amtSum = 0;
        for (let t = 0; t <= duration; t++) {
          const val = sched.investmentOutflowByYear[t] ?? 0;
          amtSum += val;
          amtCells.push(numCell(val, FMT_IDR, { role: 'input' }));
        }
        amtCells.push(
          fmlCell(sumRangeFormula(amtRow, yearStartCol, amtRow, yearStartCol + duration), amtSum, FMT_IDR, {
            bold: true,
          }),
        );
        sb.addRow(amtCells, { rowRole: 'data', zebraIndex: idx });
        assetOutflowRows.push(amtRow);
        sb.setCell(paramRow, TOTAL_COST_COL, fmlCell(ref(amtRow, totalCol), amtSum, FMT_IDR, { bold: true }), {
          rowRole: 'data',
          zebraIndex: idx,
        });
      }
    });
  }

  // CapEx Subtotal Row
  const capexTotalRow = sb.nextRow;
  const capexCells: CellInput[] = ['TOTAL BELANJA MODAL (CAPEX)', 'Jumlah seluruh aset tetap'];
  let capexGrandTotal = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const refs = assetOutflowRows.map((r) => ref(r, c));
    const colVal = schedules.reduce((s, sc) => s + (sc.investmentOutflowByYear[t] ?? 0), 0);
    capexGrandTotal += colVal;
    capexCells.push(fmlCell(sumCellListFormula(refs), colVal, FMT_IDR));
  }
  capexCells.push(
    fmlCell(sumRangeFormula(capexTotalRow, yearStartCol, capexTotalRow, yearStartCol + duration), capexGrandTotal, FMT_IDR),
  );
  sb.addRow(capexCells, { rowRole: 'subtotal', heightPt: 23 });

  // Modal Kerja Awal Row
  const wcOutflowRow = sb.nextRow;
  const wcCells: CellInput[] = ['Modal Kerja Awal (Tahun 0)', 'Kebutuhan kas operasional awal'];
  const wcInitial = Math.max(0, state.general.initialWorkingCapital || 0);
  for (let t = 0; t <= duration; t++) {
    wcCells.push(numCell(t === 0 ? wcInitial : 0, FMT_IDR, t === 0 ? { role: 'input' } : undefined));
  }
  wcCells.push(
    fmlCell(sumRangeFormula(wcOutflowRow, yearStartCol, wcOutflowRow, yearStartCol + duration), wcInitial, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(wcCells, { rowRole: 'data', zebraIndex: 1 });

  // Total CapEx + WC Row
  const totalInvNeedRow = sb.nextRow;
  const totalInvCells: CellInput[] = ['TOTAL KEBUTUHAN INVESTASI + MODAL KERJA', 'Total arus kas keluar investasi'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val =
      schedules.reduce((s, sc) => s + (sc.investmentOutflowByYear[t] ?? 0), 0) +
      (t === 0 ? wcInitial : 0);
    totalInvCells.push(
      fmlCell(`${ref(capexTotalRow, c)}+${ref(wcOutflowRow, c)}`, val, FMT_IDR),
    );
  }
  totalInvCells.push(
    fmlCell(
      sumRangeFormula(totalInvNeedRow, yearStartCol, totalInvNeedRow, yearStartCol + duration),
      capexGrandTotal + wcInitial,
      FMT_IDR,
    ),
  );
  sb.addRow(totalInvCells, { rowRole: 'total', heightPt: 24 });

  // Terminal Inflows: Salvage Value & Working Capital Return
  const salvageInflowRow = sb.nextRow;
  const totalSalvage = schedules.reduce((s, sc) => s + sc.totalSalvageAtEnd, 0);
  const salvageCells: CellInput[] = ['(+) Nilai Sisa Aset di Akhir Proyek', `Arus masuk kas di Tahun ${duration}`];
  const salvageTerms = assetParamRows.map(
    (pr) => `MAX(0,MIN(${ref(pr, TOTAL_COST_COL)},${ref(pr, SALVAGE_COL)}))`,
  );
  for (let t = 0; t <= duration; t++) {
    if (t === duration && salvageTerms.length > 0) {
      salvageCells.push(fmlCell(sumCellListFormula(salvageTerms), totalSalvage, FMT_IDR, { bold: true }));
    } else {
      salvageCells.push(numCell(0, FMT_IDR));
    }
  }
  salvageCells.push(
    fmlCell(sumRangeFormula(salvageInflowRow, yearStartCol, salvageInflowRow, yearStartCol + duration), totalSalvage, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(salvageCells, { rowRole: 'inflow' });

  const wcReturnInflowRow = sb.nextRow;
  const wcReturnAmt = state.general.returnWorkingCapital ? wcInitial : 0;
  const wcRetCells: CellInput[] = [
    '(+) Pengembalian Modal Kerja',
    state.general.returnWorkingCapital ? `Dikembalikan di Tahun ${duration}` : 'Tidak dikembalikan',
  ];
  for (let t = 0; t <= duration; t++) {
    if (t === duration && state.general.returnWorkingCapital) {
      wcRetCells.push(fmlCell(ref(wcOutflowRow, yearStartCol), wcReturnAmt, FMT_IDR, { bold: true }));
    } else {
      wcRetCells.push(numCell(0, FMT_IDR));
    }
  }
  wcRetCells.push(
    fmlCell(sumRangeFormula(wcReturnInflowRow, yearStartCol, wcReturnInflowRow, yearStartCol + duration), wcReturnAmt, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(wcRetCells, { rowRole: 'inflow' });
  sb.applyOuterBoxBorder(secBHeaderRow, 0, wcReturnInflowRow, totalCol, theme.accent);

  sb.addBlankRow(14);

  // Bagian C: Jadwal Penyusutan Garis Lurus per Aset
  sb.addSectionTitle('C. Jadwal Penyusutan Garis Lurus per Aset (Pengurang Pajak)', totalCol + 1);
  const secCHeaderRow = sb.addRow(yearHeaders, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 2,
    heightPt: 30,
  });

  const depAssetRows: number[] = [];
  if (investments.length === 0) {
    const r0 = sb.nextRow;
    const cells: CellInput[] = ['Tidak ada penyusutan', '-'];
    for (let t = 0; t <= duration; t++) cells.push(numCell(0, FMT_IDR));
    cells.push(fmlCell(sumRangeFormula(r0, yearStartCol, r0, yearStartCol + duration), 0, FMT_IDR));
    sb.addRow(cells, { rowRole: 'data', zebraIndex: 0 });
    depAssetRows.push(r0);
  } else {
    investments.forEach((item, idx) => {
      const sched = schedules[idx];
      const paramRow = assetParamRows[idx];
      const amtRow = assetOutflowRows[idx];
      const isDepCell = ref(paramRow, DEP_FLAG_COL);
      const lifeCell = ref(paramRow, LIFE_COL);
      const salvCell = ref(paramRow, SALVAGE_COL);
      const totalCostCell = ref(paramRow, TOTAL_COST_COL);

      const depRow = sb.nextRow;
      const cells: CellInput[] = [
        styledStr(`${idx + 1}. ${item.name || 'Aset'}`, { bold: true }),
        item.isDepreciable ? `Garis Lurus (${item.usefulLife} thn)` : 'Tidak disusutkan',
      ];
      let depSum = 0;
      for (let t = 0; t <= duration; t++) {
        const d = sched.depreciationByYear[t] ?? 0;
        depSum += d;
        if (t === 0) {
          cells.push(numCell(0, FMT_IDR));
        } else {
          const trancheTerms: string[] = [];
          for (let k = 0; k < t; k++) {
            const trancheRef = ref(amtRow, yearStartCol + k);
            if (k === 0) {
              trancheTerms.push(`IF(${t}<=${lifeCell},${trancheRef},0)`);
            } else {
              trancheTerms.push(`IF(${t}<=${k}+${lifeCell},${trancheRef},0)`);
            }
          }
          const depFormula = `IF(OR(${isDepCell}<>"Ya",${totalCostCell}<=${salvCell},${lifeCell}<=0),0,((${totalCostCell}-MIN(${totalCostCell},${salvCell}))/IF(${totalCostCell}>0,${totalCostCell},1)/IF(${lifeCell}>0,${lifeCell},1))*(${trancheTerms.join('+')}))`;
          cells.push(fmlCell(depFormula, d, FMT_IDR));
        }
      }
      cells.push(
        fmlCell(sumRangeFormula(depRow, yearStartCol, depRow, yearStartCol + duration), depSum, FMT_IDR, {
          bold: true,
        }),
      );
      sb.addRow(cells, {
        rowRole: item.isDepreciable ? 'data' : 'helper',
        zebraIndex: idx,
      });
      depAssetRows.push(depRow);

      // Patch Section A "Penyusutan Thn 1" cell
      sb.setCell(
        assetParamRows[idx],
        DEP_Y1_COL,
        fmlCell(ref(depRow, yearStartCol + 1), sched.depreciationByYear[1] ?? 0, FMT_IDR),
        { rowRole: 'data', zebraIndex: idx },
      );
    });
  }

  const depTotalRow = sb.nextRow;
  const depTotalCells: CellInput[] = ['TOTAL PENYUSUTAN PER TAHUN', 'Akumulasi penyusutan aset'];
  let depGrandTotal = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const refs = depAssetRows.map((r) => ref(r, c));
    const colDep = result.cashFlows[t]?.depreciation ?? 0;
    depGrandTotal += colDep;
    depTotalCells.push(fmlCell(sumCellListFormula(refs), colDep, FMT_IDR));
  }
  depTotalCells.push(
    fmlCell(sumRangeFormula(depTotalRow, yearStartCol, depTotalRow, yearStartCol + duration), depGrandTotal, FMT_IDR),
  );
  sb.addRow(depTotalCells, { rowRole: 'total', heightPt: 24 });
  sb.applyOuterBoxBorder(secCHeaderRow, 0, depTotalRow, totalCol, theme.accent);

  const minColWidths: number[] = [34, 28];
  for (let t = 0; t <= duration; t++) minColWidths.push(19);
  minColWidths.push(22);
  while (minColWidths.length < secACols) {
    minColWidths.push(minColWidths.length === 10 ? 34 : 20);
  }
  minColWidths[10] = Math.max(minColWidths[10] ?? 0, 34);

  return {
    ws: sb.finalize(minColWidths, { xSplit: 2 }, true, {
      printTitlesRow: '1:2',
      printTitlesColumn: 'A:B',
    }),
    capexTotalRow,
    wcOutflowRow,
    salvageInflowRow,
    wcReturnInflowRow,
    depTotalRow,
    yearStartCol,
    totalCol,
  };
}

function buildPaybackYearsFormula(
  cumRow: number,
  yearStartCol: number,
  duration: number,
): string {
  let fallback = '-1';
  for (let t = duration; t >= 1; t--) {
    const prevRef = ref(cumRow, yearStartCol + t - 1);
    const currRef = ref(cumRow, yearStartCol + t);
    const interp = `${t - 1}+ABS(${prevRef})/(${currRef}-${prevRef})`;
    fallback = `IF(AND(${prevRef}<0,${currRef}>=0),${interp},${fallback})`;
  }
  const allRange = range(cumRow, yearStartCol, cumRow, yearStartCol + duration);
  return `IF(MIN(${allRange})>=0,0,${fallback})`;
}

function buildCashFlowSheet(params: {
  wb: ExcelJS.Workbook;
  state: ProjectState;
  result: FeasibilityResult;
  revMeta: ReturnType<typeof buildOperatingScheduleSheet>;
  opexMeta: ReturnType<typeof buildOperatingScheduleSheet>;
  invMeta: ReturnType<typeof buildInvestmentSheet>;
}): {
  ws: ExcelJS.Worksheet;
  yearStartCol: number;
  totalCol: number;
  waccParamCell: string;
  taxRateParamCell: string;
  totalRevenueRow: number;
  totalOpexRow: number;
  ebitdaRow: number;
  depreciationRow: number;
  netIncomeRow: number;
  capexOutflowRow: number;
  wcOutflowRow: number;
  totalInvOutflowRow: number;
  operatingCfRow: number;
  netCashFlowRow: number;
  cumCashFlowRow: number;
  pvOperatingCfRow: number;
  pvInvestmentOutflowRow: number;
  pvCashFlowRow: number;
  cumPvRow: number;
  revShareRow: number | null;
  salvageRow: number;
  wcRetRow: number;
  simplePaybackYearsCell: string;
  discountedPaybackYearsCell: string;
} {
  const { wb, state, result, revMeta, opexMeta, invMeta } = params;
  const theme = THEMES.cashflow;
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const discountRate = state.general.discountRate / 100;

  const sb = new StyledSheetBuilder(wb, SHEET_CASHFLOW, theme);
  const yearStartCol = 2; // C = Thn 0
  const totalCol = yearStartCol + duration + 1;

  sb.addBanner(
    'KERTAS KERJA PROYEKSI ARUS KAS & VALUASI (CASH FLOW MODEL)',
    `Proyek: ${state.general.projectName || 'Tanpa Nama'} · Seluruh subtotal, pajak, arus kas bersih, dan Present Value terhubung dengan rumus dinamis`,
    totalCol + 1,
  );

  // Top Parameter Reference Strip (Row idx 3 = Excel Row 4 -> C4 = WACC, E4 = Tax Rate)
  const paramRow = sb.addRow(
    [
      styledStr('Parameter Model:', { role: 'paramLabel' }),
      styledStr('WACC / Discount Rate', { role: 'paramLabel', align: 'right' }),
      pctCell(state.general.discountRate, { role: 'paramInput', align: 'center' }),
      styledStr('Tarif Pajak', { role: 'paramLabel', align: 'right' }),
      pctCell(state.general.taxRate, { role: 'paramInput', align: 'center' }),
      styledStr('Kompensasi Rugi Fiskal:', { role: 'paramLabel', align: 'right' }),
      styledStr(state.general.enableLossCarryForward ? 'Aktif' : 'Nonaktif', {
        role: state.general.enableLossCarryForward ? 'badgeGood' : 'badgeNeutral',
        align: 'center',
      }),
    ],
    { rowRole: 'paramBar', heightPt: 23 },
  );
  const waccParamCell = ref(paramRow, 2); // C4
  const taxRateParamCell = ref(paramRow, 4); // E4
  sb.addBlankRow(10);

  // Table Headers (Row idx 5 = Excel Row 6 -> freeze ySplit: 6, xSplit: 2)
  const headers: CellInput[] = ['Komponen Keuangan', 'Catatan / Referensi'];
  for (let t = 0; t <= duration; t++) {
    headers.push(`Thn ${t}\n(${baseYear + t})`);
  }
  headers.push(`Total ${duration} Thn`);
  const tableHeaderRow = sb.addRow(headers, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 2,
    heightPt: 30,
  });

  // A. Rincian Pendapatan
  sb.addSectionTitle('A. ARUS MASUK PENDAPATAN', totalCol + 1);
  const cfRevRows: number[] = [];
  if (state.revenues.length === 0) {
    const r = sb.nextRow;
    const cells: CellInput[] = ['Pendapatan Operasional', styledStr('Tidak ada item', { role: 'ref' })];
    for (let t = 0; t <= duration; t++) cells.push(numCell(0, FMT_IDR));
    cells.push(fmlCell(sumRangeFormula(r, yearStartCol, r, yearStartCol + duration), 0, FMT_IDR, { bold: true }));
    sb.addRow(cells, { rowRole: 'data', zebraIndex: 0 });
    cfRevRows.push(r);
  } else {
    state.revenues.forEach((rev, idx) => {
      const r = sb.nextRow;
      const srcRow = revMeta.itemEffectiveRows[idx];
      const cells: CellInput[] = [
        `Pendapatan: ${rev.name || `Sumber #${idx + 1}`}`,
        styledStr(`Ref: ${SHEET_REVENUE}`, { role: 'ref' }),
      ];
      let sum = 0;
      for (let t = 0; t <= duration; t++) {
        const val = result.cashFlows[t]?.revenuesBySource[idx]?.amount ?? 0;
        sum += val;
        if (t === 0) {
          cells.push(numCell(0, FMT_IDR));
        } else {
          const srcCol = revMeta.yearStartCol + (t - 1);
          cells.push(fmlCell(ref(srcRow, srcCol, SHEET_REVENUE), val, FMT_IDR));
        }
      }
      cells.push(fmlCell(sumRangeFormula(r, yearStartCol, r, yearStartCol + duration), sum, FMT_IDR, { bold: true }));
      sb.addRow(cells, { rowRole: 'data', zebraIndex: idx });
      cfRevRows.push(r);
    });
  }

  const totalRevenueRow = sb.nextRow;
  const totRevCells: CellInput[] = ['TOTAL PENDAPATAN KOTOR', 'Jumlah seluruh sumber pendapatan'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    totRevCells.push(
      fmlCell(
        sumCellListFormula(cfRevRows.map((r) => ref(r, c))),
        result.cashFlows[t]?.totalRevenue ?? 0,
        FMT_IDR,
      ),
    );
  }
  totRevCells.push(
    fmlCell(
      sumRangeFormula(totalRevenueRow, yearStartCol, totalRevenueRow, yearStartCol + duration),
      result.totalRevenueNominal,
      FMT_IDR,
    ),
  );
  sb.addRow(totRevCells, { rowRole: 'subtotal', heightPt: 22 });

  sb.addBlankRow(8);

  // B. Rincian Biaya Operasional
  sb.addSectionTitle('B. BIAYA OPERASIONAL (OPEX)', totalCol + 1);
  const cfOpexRows: number[] = [];
  let revShareRow: number | null = null;
  if (state.opex.length === 0 && !state.general.enableRevenueSharing) {
    const r = sb.nextRow;
    const cells: CellInput[] = ['Biaya Operasional', styledStr('Tidak ada item', { role: 'ref' })];
    for (let t = 0; t <= duration; t++) cells.push(numCell(0, FMT_IDR));
    cells.push(fmlCell(sumRangeFormula(r, yearStartCol, r, yearStartCol + duration), 0, FMT_IDR, { bold: true }));
    sb.addRow(cells, { rowRole: 'data', zebraIndex: 0 });
    cfOpexRows.push(r);
  } else {
    state.opex.forEach((cost, idx) => {
      const r = sb.nextRow;
      const srcRow = opexMeta.itemEffectiveRows[idx];
      const cells: CellInput[] = [
        `Biaya: ${cost.name || `Item #${idx + 1}`}`,
        styledStr(`Ref: ${SHEET_OPEX}`, { role: 'ref' }),
      ];
      let sum = 0;
      for (let t = 0; t <= duration; t++) {
        const val = result.cashFlows[t]?.opexByItem[idx]?.amount ?? 0;
        sum += val;
        if (t === 0) {
          cells.push(numCell(0, FMT_IDR));
        } else {
          const srcCol = opexMeta.yearStartCol + (t - 1);
          cells.push(fmlCell(ref(srcRow, srcCol, SHEET_OPEX), val, FMT_IDR));
        }
      }
      cells.push(fmlCell(sumRangeFormula(r, yearStartCol, r, yearStartCol + duration), sum, FMT_IDR, { bold: true }));
      sb.addRow(cells, { rowRole: 'data', zebraIndex: idx });
      cfOpexRows.push(r);
    });

    if (state.general.enableRevenueSharing && opexMeta.revenueSharingRow !== null) {
      const r = sb.nextRow;
      revShareRow = r;
      const srcRow = opexMeta.revenueSharingRow;
      const cells: CellInput[] = [
        `Biaya: Revenue Sharing (${(state.general.revenueSharingRate ?? 0).toFixed(1)}%)`,
        styledStr(`Ref: ${SHEET_OPEX}`, { role: 'ref' }),
      ];
      let sum = 0;
      for (let t = 0; t <= duration; t++) {
        const val = result.cashFlows[t]?.revenueSharing ?? 0;
        sum += val;
        if (t === 0) {
          cells.push(numCell(0, FMT_IDR));
        } else {
          const srcCol = opexMeta.yearStartCol + (t - 1);
          cells.push(fmlCell(ref(srcRow, srcCol, SHEET_OPEX), val, FMT_IDR));
        }
      }
      cells.push(fmlCell(sumRangeFormula(r, yearStartCol, r, yearStartCol + duration), sum, FMT_IDR, { bold: true }));
      sb.addRow(cells, { rowRole: 'data', zebraIndex: state.opex.length });
      cfOpexRows.push(r);
    }
  }

  const totalOpexRow = sb.nextRow;
  const totOpexCells: CellInput[] = ['TOTAL BIAYA OPERASIONAL', 'Jumlah seluruh biaya operasional'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    totOpexCells.push(
      fmlCell(
        sumCellListFormula(cfOpexRows.map((r) => ref(r, c))),
        result.cashFlows[t]?.totalOpex ?? 0,
        FMT_IDR,
      ),
    );
  }
  totOpexCells.push(
    fmlCell(
      sumRangeFormula(totalOpexRow, yearStartCol, totalOpexRow, yearStartCol + duration),
      result.totalOpexNominal,
      FMT_IDR,
    ),
  );
  sb.addRow(totOpexCells, { rowRole: 'subtotal', heightPt: 22 });

  sb.addBlankRow(8);

  // C. Laba Rugi & Pajak
  sb.addSectionTitle('C. LAPORAN LABA RUGI & PERHITUNGAN PAJAK', totalCol + 1);

  const ebitdaRow = sb.nextRow;
  const ebitdaCells: CellInput[] = ['EBITDA', 'Pendapatan Kotor − Total Biaya Ops'];
  let ebitdaSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.ebitda ?? 0;
    ebitdaSum += val;
    ebitdaCells.push(
      fmlCell(`${ref(totalRevenueRow, c)}-${ref(totalOpexRow, c)}`, val, FMT_IDR),
    );
  }
  ebitdaCells.push(
    fmlCell(sumRangeFormula(ebitdaRow, yearStartCol, ebitdaRow, yearStartCol + duration), ebitdaSum, FMT_IDR),
  );
  sb.addRow(ebitdaCells, { rowRole: 'subtotal', heightPt: 22 });

  const depreciationRow = sb.nextRow;
  const depCells: CellInput[] = ['(-) Penyusutan Aset', styledStr(`Ref: ${SHEET_INVESTMENT}`, { role: 'ref' })];
  let depSum = 0;
  for (let t = 0; t <= duration; t++) {
    const invCol = invMeta.yearStartCol + t;
    const val = result.cashFlows[t]?.depreciation ?? 0;
    depSum += val;
    depCells.push(fmlCell(ref(invMeta.depTotalRow, invCol, SHEET_INVESTMENT), val, FMT_IDR));
  }
  depCells.push(
    fmlCell(sumRangeFormula(depreciationRow, yearStartCol, depreciationRow, yearStartCol + duration), depSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(depCells, { rowRole: 'data', zebraIndex: 0 });

  const ebtRow = sb.nextRow;
  const ebtCells: CellInput[] = ['Laba Sebelum Pajak (EBT)', 'EBITDA − Penyusutan'];
  let ebtSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.ebtBeforeCarry ?? 0;
    ebtSum += val;
    ebtCells.push(
      t === 0 ? numCell(0, FMT_IDR) : fmlCell(`${ref(ebitdaRow, c)}-${ref(depreciationRow, c)}`, val, FMT_IDR),
    );
  }
  ebtCells.push(
    fmlCell(sumRangeFormula(ebtRow, yearStartCol, ebtRow, yearStartCol + duration), ebtSum, FMT_IDR, { bold: true }),
  );
  sb.addRow(ebtCells, { rowRole: 'data', zebraIndex: 1 });

  let lossAppliedRow: number | null = null;
  if (state.general.enableLossCarryForward) {
    lossAppliedRow = sb.nextRow;
    const lossBalanceRow = lossAppliedRow + 1;
    const lossCells: CellInput[] = ['(-) Kompensasi Kerugian Fiskal', 'Pengurang laba kena pajak'];
    const balCells: CellInput[] = ['Saldo Kerugian Fiskal (Akhir Thn)', 'Akumulasi rugi belum terkompensasi'];

    let lossSum = 0;
    let runningLossBal = 0;
    for (let t = 0; t <= duration; t++) {
      const c = yearStartCol + t;
      const ebtVal = result.cashFlows[t]?.ebtBeforeCarry ?? 0;
      const appliedVal = result.cashFlows[t]?.lossCarriedApplied ?? 0;
      lossSum += appliedVal;

      if (t === 0) {
        lossCells.push(numCell(0, FMT_IDR));
        balCells.push(numCell(0, FMT_IDR));
      } else {
        runningLossBal = Math.max(0, runningLossBal - ebtVal);
        if (t === 1) {
          lossCells.push(numCell(0, FMT_IDR));
        } else {
          lossCells.push(
            fmlCell(`MIN(MAX(0,${ref(ebtRow, c)}),${ref(lossBalanceRow, c - 1)})`, appliedVal, FMT_IDR),
          );
        }
        balCells.push(
          fmlCell(`MAX(0,${ref(lossBalanceRow, c - 1)}-${ref(ebtRow, c)})`, runningLossBal, FMT_IDR),
        );
      }
    }
    lossCells.push(
      fmlCell(sumRangeFormula(lossAppliedRow, yearStartCol, lossAppliedRow, yearStartCol + duration), lossSum, FMT_IDR),
    );
    balCells.push(fmlCell(ref(lossBalanceRow, yearStartCol + duration), runningLossBal, FMT_IDR));
    sb.addRow(lossCells, { rowRole: 'helper' });
    sb.addRow(balCells, { rowRole: 'helper' });
  }

  const taxableRow = sb.nextRow;
  const taxableCells: CellInput[] = ['Laba Kena Pajak (Taxable Income)', 'Dasar pengenaan pajak'];
  let taxableSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.taxableIncome ?? 0;
    taxableSum += val;
    if (t === 0) {
      taxableCells.push(numCell(0, FMT_IDR));
    } else if (lossAppliedRow !== null) {
      taxableCells.push(fmlCell(`${ref(ebtRow, c)}-${ref(lossAppliedRow, c)}`, val, FMT_IDR));
    } else {
      taxableCells.push(fmlCell(ref(ebtRow, c), val, FMT_IDR));
    }
  }
  taxableCells.push(
    fmlCell(sumRangeFormula(taxableRow, yearStartCol, taxableRow, yearStartCol + duration), taxableSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(taxableCells, { rowRole: 'data', zebraIndex: 0 });

  const taxRow = sb.nextRow;
  const taxCells: CellInput[] = [
    `(-) Pajak Penghasilan (${state.general.taxRate}%)`,
    'MAX(0, Laba Kena Pajak × Tarif Pajak)',
  ];
  let taxSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.tax ?? 0;
    taxSum += val;
    taxCells.push(
      t === 0
        ? numCell(0, FMT_IDR)
        : fmlCell(`MAX(0,${ref(taxableRow, c)}*${taxRateParamCell})`, val, FMT_IDR),
    );
  }
  taxCells.push(
    fmlCell(sumRangeFormula(taxRow, yearStartCol, taxRow, yearStartCol + duration), taxSum, FMT_IDR, { bold: true }),
  );
  sb.addRow(taxCells, { rowRole: 'data', zebraIndex: 1 });

  const netIncomeRow = sb.nextRow;
  const niCells: CellInput[] = ['LABA BERSIH (NET INCOME)', 'EBT − Pajak Penghasilan'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.netIncome ?? 0;
    niCells.push(
      t === 0 ? numCell(0, FMT_IDR) : fmlCell(`${ref(ebtRow, c)}-${ref(taxRow, c)}`, val, FMT_IDR),
    );
  }
  niCells.push(
    fmlCell(
      sumRangeFormula(netIncomeRow, yearStartCol, netIncomeRow, yearStartCol + duration),
      result.totalNetProfitNominal,
      FMT_IDR,
    ),
  );
  sb.addRow(niCells, { rowRole: 'subtotal', heightPt: 23 });

  sb.addBlankRow(8);

  // D. Rekonsiliasi Arus Kas Investasi & Terminal
  sb.addSectionTitle('D. ARUS KAS OPERASIONAL, INVESTASI & TERMINAL', totalCol + 1);

  const salvageRow = sb.nextRow;
  const salvageCells: CellInput[] = [
    '(+) Nilai Sisa Aset (Salvage)',
    styledStr(`Ref: ${SHEET_INVESTMENT}`, { role: 'ref' }),
  ];
  let salvageSum = 0;
  for (let t = 0; t <= duration; t++) {
    const invCol = invMeta.yearStartCol + t;
    const val = result.cashFlows[t]?.salvageInflow ?? 0;
    salvageSum += val;
    salvageCells.push(fmlCell(ref(invMeta.salvageInflowRow, invCol, SHEET_INVESTMENT), val, FMT_IDR));
  }
  salvageCells.push(
    fmlCell(sumRangeFormula(salvageRow, yearStartCol, salvageRow, yearStartCol + duration), salvageSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(salvageCells, { rowRole: 'data', zebraIndex: 0 });

  const wcRetRow = sb.nextRow;
  const wcRetCells: CellInput[] = [
    '(+) Pengembalian Modal Kerja',
    styledStr(`Ref: ${SHEET_INVESTMENT}`, { role: 'ref' }),
  ];
  let wcRetSum = 0;
  for (let t = 0; t <= duration; t++) {
    const invCol = invMeta.yearStartCol + t;
    const val = result.cashFlows[t]?.workingCapitalReturnInflow ?? 0;
    wcRetSum += val;
    wcRetCells.push(fmlCell(ref(invMeta.wcReturnInflowRow, invCol, SHEET_INVESTMENT), val, FMT_IDR));
  }
  wcRetCells.push(
    fmlCell(sumRangeFormula(wcRetRow, yearStartCol, wcRetRow, yearStartCol + duration), wcRetSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(wcRetCells, { rowRole: 'data', zebraIndex: 1 });

  const operatingCfRow = sb.nextRow;
  const ocfCells: CellInput[] = [
    'ARUS KAS OPERASIONAL (OCF)',
    'Laba Bersih + Penyusutan + Nilai Sisa + Modal Kerja',
  ];
  let ocfSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.operatingCashFlow ?? 0;
    ocfSum += val;
    ocfCells.push(
      t === 0
        ? numCell(0, FMT_IDR)
        : fmlCell(
            `${ref(netIncomeRow, c)}+${ref(depreciationRow, c)}+${ref(salvageRow, c)}+${ref(wcRetRow, c)}`,
            val,
            FMT_IDR,
          ),
    );
  }
  ocfCells.push(
    fmlCell(sumRangeFormula(operatingCfRow, yearStartCol, operatingCfRow, yearStartCol + duration), ocfSum, FMT_IDR),
  );
  sb.addRow(ocfCells, { rowRole: 'subtotal', heightPt: 22 });

  const capexOutflowRow = sb.nextRow;
  const capexCells: CellInput[] = [
    '(-) Pengeluaran CapEx Aset',
    styledStr(`Ref: ${SHEET_INVESTMENT}`, { role: 'ref' }),
  ];
  let capexSum = 0;
  for (let t = 0; t <= duration; t++) {
    const invCol = invMeta.yearStartCol + t;
    const val = result.cashFlows[t]?.investmentOutflow ?? 0;
    const capexOnly = t === 0 ? Math.max(0, val - state.general.initialWorkingCapital) : val;
    capexSum += capexOnly;
    capexCells.push(fmlCell(ref(invMeta.capexTotalRow, invCol, SHEET_INVESTMENT), capexOnly, FMT_IDR));
  }
  capexCells.push(
    fmlCell(sumRangeFormula(capexOutflowRow, yearStartCol, capexOutflowRow, yearStartCol + duration), capexSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(capexCells, { rowRole: 'data', zebraIndex: 0 });

  const wcOutflowRow = sb.nextRow;
  const wcOutCells: CellInput[] = [
    '(-) Modal Kerja Awal',
    styledStr(`Ref: ${SHEET_INVESTMENT}`, { role: 'ref' }),
  ];
  const wcInitial = Math.max(0, state.general.initialWorkingCapital || 0);
  for (let t = 0; t <= duration; t++) {
    const invCol = invMeta.yearStartCol + t;
    wcOutCells.push(
      fmlCell(ref(invMeta.wcOutflowRow, invCol, SHEET_INVESTMENT), t === 0 ? wcInitial : 0, FMT_IDR),
    );
  }
  wcOutCells.push(
    fmlCell(sumRangeFormula(wcOutflowRow, yearStartCol, wcOutflowRow, yearStartCol + duration), wcInitial, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(wcOutCells, { rowRole: 'data', zebraIndex: 1 });

  const totalInvOutflowRow = sb.nextRow;
  const totInvOutCells: CellInput[] = ['TOTAL PENGELUARAN INVESTASI', 'CapEx + Modal Kerja Awal'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.investmentOutflow ?? 0;
    totInvOutCells.push(
      fmlCell(`${ref(capexOutflowRow, c)}+${ref(wcOutflowRow, c)}`, val, FMT_IDR),
    );
  }
  totInvOutCells.push(
    fmlCell(
      sumRangeFormula(totalInvOutflowRow, yearStartCol, totalInvOutflowRow, yearStartCol + duration),
      result.totalInvestmentNominal,
      FMT_IDR,
    ),
  );
  sb.addRow(totInvOutCells, { rowRole: 'subtotal', heightPt: 22 });

  sb.addBlankRow(8);

  // E. Ringkasan Arus Kas Bersih & Present Value
  sb.addSectionTitle('E. ARUS KAS BERSIH & NILAI SEKARANG (DISCOUNTED CASH FLOW)', totalCol + 1);

  const netCashFlowRow = sb.nextRow;
  const ncfCells: CellInput[] = ['ARUS KAS BERSIH (NET CASH FLOW)', 'OCF − Total Pengeluaran Investasi'];
  let ncfSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.netCashFlow ?? 0;
    ncfSum += val;
    ncfCells.push(
      fmlCell(`${ref(operatingCfRow, c)}-${ref(totalInvOutflowRow, c)}`, val, FMT_IDR),
    );
  }
  ncfCells.push(
    fmlCell(sumRangeFormula(netCashFlowRow, yearStartCol, netCashFlowRow, yearStartCol + duration), ncfSum, FMT_IDR),
  );
  sb.addRow(ncfCells, { rowRole: 'hero', heightPt: 24 });

  const cumCashFlowRow = sb.nextRow;
  const cumCfCells: CellInput[] = ['Arus Kas Kumulatif', 'Saldo kas kumulatif proyek'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.cumulativeCashFlow ?? 0;
    cumCfCells.push(
      t === 0
        ? fmlCell(ref(netCashFlowRow, c), val, FMT_IDR)
        : fmlCell(`${ref(cumCashFlowRow, c - 1)}+${ref(netCashFlowRow, c)}`, val, FMT_IDR),
    );
  }
  cumCfCells.push(
    fmlCell(ref(cumCashFlowRow, yearStartCol + duration), result.cashFlows[duration]?.cumulativeCashFlow ?? 0, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(cumCfCells, { rowRole: 'data', zebraIndex: 0 });

  const dfRow = sb.nextRow;
  const dfCells: CellInput[] = [`Faktor Diskonto (WACC ${state.general.discountRate}%)`, '1 / (1 + WACC)^t'];
  for (let t = 0; t <= duration; t++) {
    const val = discountRate > -1 ? 1 / Math.pow(1 + discountRate, t) : 0;
    dfCells.push(fmlCell(`1/((1+${waccParamCell})^${t})`, val, FMT_DF));
  }
  dfCells.push(styledStr('-', { align: 'center' }));
  sb.addRow(dfCells, { rowRole: 'helper' });

  const pvOperatingCfRow = sb.nextRow;
  const pvOcfCells: CellInput[] = ['PV Arus Kas Operasional', 'OCF × Faktor Diskonto (Untuk PI)'];
  let pvOcfSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const cf = result.cashFlows[t];
    const val = (cf?.operatingCashFlow ?? 0) * (cf?.discountFactor ?? 0);
    pvOcfSum += val;
    pvOcfCells.push(fmlCell(`${ref(operatingCfRow, c)}*${ref(dfRow, c)}`, val, FMT_IDR));
  }
  pvOcfCells.push(
    fmlCell(sumRangeFormula(pvOperatingCfRow, yearStartCol, pvOperatingCfRow, yearStartCol + duration), pvOcfSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(pvOcfCells, { rowRole: 'data', zebraIndex: 0 });

  const pvInvestmentOutflowRow = sb.nextRow;
  const pvInvCells: CellInput[] = ['PV Pengeluaran Investasi', 'Investasi × Faktor Diskonto (Untuk PI)'];
  let pvInvSum = 0;
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const cf = result.cashFlows[t];
    const val = (cf?.investmentOutflow ?? 0) * (cf?.discountFactor ?? 0);
    pvInvSum += val;
    pvInvCells.push(fmlCell(`${ref(totalInvOutflowRow, c)}*${ref(dfRow, c)}`, val, FMT_IDR));
  }
  pvInvCells.push(
    fmlCell(sumRangeFormula(pvInvestmentOutflowRow, yearStartCol, pvInvestmentOutflowRow, yearStartCol + duration), pvInvSum, FMT_IDR, {
      bold: true,
    }),
  );
  sb.addRow(pvInvCells, { rowRole: 'data', zebraIndex: 1 });

  const pvCashFlowRow = sb.nextRow;
  const pvCells: CellInput[] = ['PRESENT VALUE (PV) ARUS KAS BERSIH', 'NCF × Faktor Diskonto'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.pvCashFlow ?? 0;
    pvCells.push(fmlCell(`${ref(netCashFlowRow, c)}*${ref(dfRow, c)}`, val, FMT_IDR));
  }
  pvCells.push(
    fmlCell(sumRangeFormula(pvCashFlowRow, yearStartCol, pvCashFlowRow, yearStartCol + duration), result.npv, FMT_IDR),
  );
  sb.addRow(pvCells, { rowRole: 'subtotal', heightPt: 23 });

  const cumPvRow = sb.nextRow;
  const cumPvCells: CellInput[] = ['PV ARUS KAS KUMULATIF', 'Saldo PV kumulatif (= NPV di akhir)'];
  for (let t = 0; t <= duration; t++) {
    const c = yearStartCol + t;
    const val = result.cashFlows[t]?.cumulativePv ?? 0;
    cumPvCells.push(
      t === 0
        ? fmlCell(ref(pvCashFlowRow, c), val, FMT_IDR)
        : fmlCell(`${ref(cumPvRow, c - 1)}+${ref(pvCashFlowRow, c)}`, val, FMT_IDR),
    );
  }
  cumPvCells.push(fmlCell(ref(cumPvRow, yearStartCol + duration), result.npv, FMT_IDR));
  sb.addRow(cumPvCells, { rowRole: 'total', heightPt: 25 });
  sb.applyOuterBoxBorder(tableHeaderRow, 0, cumPvRow, totalCol, theme.accent);
  sb.addDataBar(netCashFlowRow, yearStartCol, netCashFlowRow, yearStartCol + duration);
  sb.addDataBar(ebitdaRow, yearStartCol + 1, ebitdaRow, yearStartCol + duration);

  sb.addBlankRow(10);

  // Payback helper box
  sb.addSectionTitle('F. PERHITUNGAN INTERPOLASI PAYBACK PERIOD', 4);
  const simplePbRow = sb.nextRow;
  const simplePbNum = result.simplePayback.achieved && result.simplePayback.totalYears !== null
    ? result.simplePayback.totalYears
    : -1;
  sb.addRow(
    [
      styledStr('Payback Period Sederhana (Tahun)', { bold: true }),
      'Interpolasi arus kas kumulatif (-1 = belum tercapai)',
      fmlCell(buildPaybackYearsFormula(cumCashFlowRow, yearStartCol, duration), simplePbNum, '0.0000', {
        bold: true,
      }),
      styledStr(result.simplePayback.formatted, {
        role: result.isPaybackFeasible ? 'badgeGood' : 'badgeWarn',
        align: 'center',
      }),
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  const simplePaybackYearsCell = ref(simplePbRow, yearStartCol);

  const discPbRow = sb.nextRow;
  const discPbNum = result.discountedPayback.achieved && result.discountedPayback.totalYears !== null
    ? result.discountedPayback.totalYears
    : -1;
  sb.addRow(
    [
      styledStr('Payback Period Terdiskonto (Tahun)', { bold: true }),
      'Interpolasi PV kumulatif (-1 = belum tercapai)',
      fmlCell(buildPaybackYearsFormula(cumPvRow, yearStartCol, duration), discPbNum, '0.0000', {
        bold: true,
      }),
      styledStr(result.discountedPayback.formatted, {
        role: result.discountedPayback.achieved ? 'badgeGood' : 'badgeWarn',
        align: 'center',
      }),
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  const discountedPaybackYearsCell = ref(discPbRow, yearStartCol);
  sb.applyOuterBoxBorder(simplePbRow, 0, discPbRow, 3, theme.accent);

  const minColWidths: number[] = [38, 34];
  for (let t = 0; t <= duration; t++) minColWidths.push(19);
  minColWidths.push(22);

  return {
    ws: sb.finalize(minColWidths, { xSplit: 2, ySplit: 6 }, true, {
      printTitlesRow: '1:6',
      printTitlesColumn: 'A:B',
    }),
    yearStartCol,
    totalCol,
    waccParamCell,
    taxRateParamCell,
    totalRevenueRow,
    totalOpexRow,
    ebitdaRow,
    depreciationRow,
    netIncomeRow,
    capexOutflowRow,
    wcOutflowRow,
    totalInvOutflowRow,
    operatingCfRow,
    netCashFlowRow,
    cumCashFlowRow,
    pvOperatingCfRow,
    pvInvestmentOutflowRow,
    pvCashFlowRow,
    cumPvRow,
    revShareRow,
    salvageRow,
    wcRetRow,
    simplePaybackYearsCell,
    discountedPaybackYearsCell,
  };
}

function buildSummarySheet(params: {
  wb: ExcelJS.Workbook;
  state: ProjectState;
  result: FeasibilityResult;
  cfMeta: ReturnType<typeof buildCashFlowSheet>;
  invMeta: ReturnType<typeof buildInvestmentSheet>;
}): ExcelJS.Worksheet {
  const { wb, state, result, cfMeta, invMeta } = params;
  const theme = THEMES.summary;
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const sb = new StyledSheetBuilder(wb, SHEET_SUMMARY, theme);

  const exportedAt = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  // Rows 0..1: Banner (expanded across A..G to frame Executive KPI Scorecard on F..G)
  sb.addBanner(
    'KERTAS KERJA STUDI KELAYAKAN BISNIS & PROYEK',
    `Nama Proyek: ${state.general.projectName || 'Tanpa Nama'} · Tanggal Ekspor: ${exportedAt} · Horizon ${duration} Tahun`,
    7,
  );

  // Row 3: Bagian A Header (keep exact row positions so B9 = WACC & B10 = Tax Rate)
  sb.addSectionTitle('A. PARAMETER UMUM & ASUMSI MODEL', 4);
  const secAHeader = sb.addRow(['Parameter', 'Nilai', 'Satuan / Ketentuan', 'Keterangan'], {
    rowRole: 'tableHeader',
  });
  sb.setCell(secAHeader, 1, styledStr('Nilai', { align: 'right' }), { rowRole: 'tableHeader' });

  const projectTitleText = state.general.projectName || '-';
  sb.addRow(
    [
      styledStr('Nama Proyek / Bisnis', { bold: true }),
      styledStr(projectTitleText, { align: 'right', bold: true, wrap: true }),
      'Identitas Proyek',
      'Nama unit usaha / investasi yang dievaluasi',
    ],
    {
      rowRole: 'data',
      zebraIndex: 0,
      heightPt: estimateWrappedHeight(projectTitleText, 24, 26),
    },
  );
  sb.addRow(
    [
      'Tahun Dasar (Tahun ke-0)',
      numCell(baseYear, '0', { role: 'input' }),
      'Tahun Kalender',
      'Awal periode investasi',
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  const durationRow = sb.addRow(
    [
      'Horizon Analisis',
      numCell(duration, '0', { role: 'input' }),
      'Tahun',
      `Periode ${baseYear} – ${baseYear + duration}`,
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  // Row 8 (Excel Row 9): B9 MUST be '5. Proyeksi Arus Kas'!C4
  const waccRow = sb.addRow(
    [
      styledStr('Discount Rate / WACC', { bold: true }),
      fmlCell(`${qSheet(SHEET_CASHFLOW)}!${cfMeta.waccParamCell}`, state.general.discountRate / 100, FMT_PCT, {
        role: 'input',
        bold: true,
      }),
      'Per Tahun',
      'Biaya modal / tingkat pengembalian minimum',
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  // Row 9 (Excel Row 10): B10 MUST be '5. Proyeksi Arus Kas'!E4
  sb.addRow(
    [
      styledStr('Tarif Pajak Penghasilan', { bold: true }),
      fmlCell(`${qSheet(SHEET_CASHFLOW)}!${cfMeta.taxRateParamCell}`, Math.max(0, state.general.taxRate) / 100, FMT_PCT, {
        role: 'input',
        bold: true,
      }),
      'Dari Laba Kena Pajak',
      state.general.enableLossCarryForward
        ? 'Dengan kompensasi kerugian fiskal'
        : 'Tanpa kompensasi kerugian fiskal',
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  sb.addRow(
    [
      'Modal Kerja Awal',
      fmlCell(
        ref(cfMeta.wcOutflowRow, cfMeta.yearStartCol, SHEET_CASHFLOW),
        state.general.initialWorkingCapital,
        FMT_IDR,
        { bold: true },
      ),
      'Rupiah (Thn 0)',
      state.general.returnWorkingCapital
        ? `Dikembalikan di Tahun ${duration}`
        : 'Tidak dikembalikan di akhir proyek',
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  const revShareRow = sb.addRow(
    [
      'Skema Revenue Sharing',
      state.general.enableRevenueSharing
        ? pctCell(state.general.revenueSharingRate ?? 0, { bold: true })
        : styledStr('Tidak Aktif', { align: 'right', role: 'muted' }),
      '% Pendapatan Kotor',
      state.general.enableRevenueSharing
        ? `Total ${duration} Thn: Rp ${Math.round(result.totalRevenueSharingNominal).toLocaleString('id-ID')}`
        : 'Komisi/bagi hasil tidak diaktifkan',
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  const displayCurrency = normalizeCurrencyCode(state.general.displayCurrency);
  const displayRateToIdr = resolveCurrencyRateToIdr(displayCurrency, state.general);
  const displayCurrRow = sb.addRow(
    [
      'Mata Uang Tampilan (UI/PDF)',
      styledStr(
        displayCurrency === 'IDR'
          ? CURRENCY_META.IDR.shortLabel
          : `${displayCurrency} (1 ${displayCurrency} = Rp ${displayRateToIdr.toLocaleString('id-ID')})`,
        { align: 'right', bold: true },
      ),
      'Basis Kertas Kerja: IDR',
      'Seluruh rumus akuntansi kertas kerja dihitung konsisten dalam Rupiah (IDR)',
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  sb.applyOuterBoxBorder(secAHeader, 0, displayCurrRow, 3, theme.accent);

  sb.addBlankRow(14);

  // Bagian B: Ringkasan Keuangan Proyek
  sb.addSectionTitle('B. RINGKASAN KINERJA KEUANGAN (AKUMULASI SELAMA PROYEK)', 4);
  const secBHeader = sb.addRow(['Pos Keuangan', 'Nilai Akumulasi (Rp)', 'Sumber Sheet', 'Catatan'], {
    rowRole: 'tableHeader',
  });
  sb.setCell(secBHeader, 1, styledStr('Nilai Akumulasi (Rp)', { align: 'right' }), {
    rowRole: 'tableHeader',
  });

  const totalCapexNominal =
    result.totalInvestmentNominal - Math.max(0, state.general.initialWorkingCapital || 0);
  sb.addRow(
    [
      'Total Belanja Modal Aset (CapEx)',
      fmlCell(ref(cfMeta.capexOutflowRow, cfMeta.totalCol, SHEET_CASHFLOW), totalCapexNominal, FMT_IDR),
      styledStr(SHEET_INVESTMENT, { role: 'ref' }),
      `${state.investments.length} item investasi`,
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  const totInvSummaryRow = sb.addRow(
    [
      styledStr('Total Investasi + Modal Kerja', { bold: true }),
      fmlCell(ref(cfMeta.totalInvOutflowRow, cfMeta.totalCol, SHEET_CASHFLOW), result.totalInvestmentNominal, FMT_IDR, {
        bold: true,
      }),
      styledStr(SHEET_CASHFLOW, { role: 'ref' }),
      'Total arus kas keluar investasi',
    ],
    { rowRole: 'subtotal', heightPt: 22 },
  );
  const totRevSummaryRow = sb.addRow(
    [
      'Total Pendapatan Kotor',
      fmlCell(ref(cfMeta.totalRevenueRow, cfMeta.totalCol, SHEET_CASHFLOW), result.totalRevenueNominal, FMT_IDR),
      styledStr(SHEET_REVENUE, { role: 'ref' }),
      `${state.revenues.length} sumber pendapatan`,
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  const totOpexSummaryRow = sb.addRow(
    [
      'Total Biaya Operasional',
      fmlCell(ref(cfMeta.totalOpexRow, cfMeta.totalCol, SHEET_CASHFLOW), result.totalOpexNominal, FMT_IDR),
      styledStr(SHEET_OPEX, { role: 'ref' }),
      `${state.opex.length} item biaya operasional`,
    ],
    { rowRole: 'data', zebraIndex: 1 },
  );
  const ebitdaSummaryRow = sb.addRow(
    [
      styledStr('Total EBITDA', { bold: true }),
      fmlCell(
        ref(cfMeta.ebitdaRow, cfMeta.totalCol, SHEET_CASHFLOW),
        result.totalRevenueNominal - result.totalOpexNominal,
        FMT_IDR,
        { bold: true },
      ),
      styledStr(SHEET_CASHFLOW, { role: 'ref' }),
      'Laba sebelum penyusutan & pajak',
    ],
    { rowRole: 'subtotal', heightPt: 22 },
  );
  sb.addRow(
    [
      'Total Penyusutan Aset',
      fmlCell(
        ref(cfMeta.depreciationRow, cfMeta.totalCol, SHEET_CASHFLOW),
        result.cashFlows.reduce((s, c) => s + c.depreciation, 0),
        FMT_IDR,
      ),
      styledStr(SHEET_INVESTMENT, { role: 'ref' }),
      'Beban non-kas pengurang pajak',
    ],
    { rowRole: 'data', zebraIndex: 0 },
  );
  const netIncomeSummaryRow = sb.addRow(
    [
      styledStr('Total Laba Bersih (Net Income)', { bold: true }),
      fmlCell(ref(cfMeta.netIncomeRow, cfMeta.totalCol, SHEET_CASHFLOW), result.totalNetProfitNominal, FMT_IDR, {
        bold: true,
      }),
      styledStr(SHEET_CASHFLOW, { role: 'ref' }),
      'Akumulasi laba bersih setelah pajak',
    ],
    { rowRole: 'subtotal', heightPt: 22 },
  );
  const lastFinRow = sb.addRow(
    [
      styledStr('Saldo Arus Kas Kumulatif Akhir', { bold: true }),
      fmlCell(
        ref(cfMeta.cumCashFlowRow, cfMeta.totalCol, SHEET_CASHFLOW),
        result.cashFlows[duration]?.cumulativeCashFlow ?? 0,
        FMT_IDR,
      ),
      styledStr(SHEET_CASHFLOW, { role: 'ref' }),
      'Posisi kas bersih akhir proyek (tanpa diskonto)',
    ],
    { rowRole: 'total', heightPt: 24 },
  );
  sb.applyOuterBoxBorder(secBHeader, 0, lastFinRow, 3, theme.accent);

  sb.addBlankRow(14);

  // Bagian C: Indikator Kelayakan Investasi
  sb.addSectionTitle('C. INDIKATOR KELAYAKAN INVESTASI & KEPUTUSAN', 4);
  const secCHeader = sb.addRow(['Indikator Kelayakan', 'Hasil Hitungan', 'Kriteria Layak', 'Status'], {
    rowRole: 'tableHeader',
  });
  sb.setCell(secCHeader, 1, styledStr('Hasil Hitungan', { align: 'right' }), { rowRole: 'tableHeader' });
  sb.setCell(secCHeader, 2, styledStr('Kriteria Layak', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secCHeader, 3, styledStr('Status', { align: 'center' }), { rowRole: 'tableHeader' });

  const ncfStartCol = cfMeta.yearStartCol;
  const ncfYear1Col = cfMeta.yearStartCol + 1;
  const ncfEndCol = cfMeta.yearStartCol + duration;

  const npvRow = sb.nextRow;
  sb.addRow(
    [
      styledStr('Net Present Value (NPV)', { bold: true }),
      fmlCell(
        `NPV(${ref(waccRow, 1)},${range(cfMeta.netCashFlowRow, ncfYear1Col, cfMeta.netCashFlowRow, ncfEndCol, SHEET_CASHFLOW)})+${ref(cfMeta.netCashFlowRow, ncfStartCol, SHEET_CASHFLOW)}`,
        result.npv,
        FMT_IDR,
        { bold: true },
      ),
      styledStr('> Rp 0', { align: 'center' }),
      strFmlCell(
        `IF(${ref(npvRow, 1)}>0,"LAYAK","TIDAK LAYAK")`,
        result.isNpvFeasible ? 'LAYAK' : 'TIDAK LAYAK',
        { role: result.isNpvFeasible ? 'badgeGood' : 'badgeBad', align: 'center' },
      ),
    ],
    { rowRole: 'data', zebraIndex: 0, heightPt: 22 },
  );

  let irrRow: number | null = null;
  if (result.irr.value !== null) {
    irrRow = sb.nextRow;
    const irrRange = range(cfMeta.netCashFlowRow, ncfStartCol, cfMeta.netCashFlowRow, ncfEndCol, SHEET_CASHFLOW);
    const irrHintDecimal = Math.max(
      -0.95,
      Math.min(5, Number((result.irr.value / 100).toFixed(4))),
    );
    sb.addRow(
      [
        styledStr('Internal Rate of Return (IRR)', { bold: true }),
        fmlCell(
          `IFERROR(IRR(${irrRange},${ref(waccRow, 1)}),IFERROR(IRR(${irrRange},0.25),IFERROR(IRR(${irrRange},-0.2),IRR(${irrRange},${irrHintDecimal}))))`,
          result.irr.value / 100,
          FMT_PCT,
          { bold: true },
        ),
        styledStr(`> WACC (${state.general.discountRate}%)`, { align: 'center' }),
        strFmlCell(
          `IF(${ref(irrRow, 1)}>${ref(waccRow, 1)},"LAYAK","TIDAK LAYAK")`,
          result.isIrrFeasible ? 'LAYAK' : 'TIDAK LAYAK',
          { role: result.isIrrFeasible ? 'badgeGood' : 'badgeBad', align: 'center' },
        ),
      ],
      { rowRole: 'data', zebraIndex: 1, heightPt: 22 },
    );
  } else {
    sb.addRow(
      [
        styledStr('Internal Rate of Return (IRR)', { bold: true }),
        styledStr(result.irr.message, { align: 'right', role: 'muted' }),
        styledStr(`> WACC (${state.general.discountRate}%)`, { align: 'center' }),
        styledStr('TIDAK LAYAK', { role: 'badgeBad', align: 'center' }),
      ],
      { rowRole: 'data', zebraIndex: 1, heightPt: 22 },
    );
  }

  let piRow: number | null = null;
  if (result.pi !== null) {
    piRow = sb.nextRow;
    const pvOcfTotalRef = ref(cfMeta.pvOperatingCfRow, cfMeta.totalCol, SHEET_CASHFLOW);
    const pvInvTotalRef = ref(cfMeta.pvInvestmentOutflowRow, cfMeta.totalCol, SHEET_CASHFLOW);
    sb.addRow(
      [
        styledStr('Profitability Index (PI)', { bold: true }),
        fmlCell(
          `IF(${pvInvTotalRef}>0.000001,${pvOcfTotalRef}/${pvInvTotalRef},0)`,
          result.pi,
          FMT_IDX,
          { bold: true },
        ),
        styledStr('> 1,00x', { align: 'center' }),
        strFmlCell(
          `IF(${ref(piRow, 1)}>1,"LAYAK","TIDAK LAYAK")`,
          result.isPiFeasible ? 'LAYAK' : 'TIDAK LAYAK',
          { role: result.isPiFeasible ? 'badgeGood' : 'badgeBad', align: 'center' },
        ),
      ],
      { rowRole: 'data', zebraIndex: 0, heightPt: 22 },
    );
  } else {
    sb.addRow(
      [
        styledStr('Profitability Index (PI)', { bold: true }),
        styledStr('N/A', { align: 'right', role: 'muted' }),
        styledStr('> 1,00x', { align: 'center' }),
        styledStr(result.isPiFeasible ? 'LAYAK' : 'TIDAK LAYAK', {
          role: result.isPiFeasible ? 'badgeGood' : 'badgeBad',
          align: 'center',
        }),
      ],
      { rowRole: 'data', zebraIndex: 0, heightPt: 22 },
    );
  }

  const durCellRef = ref(durationRow, 1);
  const simplePbRef = `${qSheet(SHEET_CASHFLOW)}!${cfMeta.simplePaybackYearsCell}`;
  const simplePbYrs = `(INT(${simplePbRef})+IF(ROUND((${simplePbRef}-INT(${simplePbRef}))*12,0)>=12,1,0))`;
  const simplePbMths = `IF(ROUND((${simplePbRef}-INT(${simplePbRef}))*12,0)>=12,0,ROUND((${simplePbRef}-INT(${simplePbRef}))*12,0))`;
  const simplePbSummaryRow = sb.addRow(
    [
      'Payback Period (Sederhana)',
      strFmlCell(
        `IF(${simplePbRef}<0,"Tidak tercapai (> "&${durCellRef}&" thn)",${simplePbYrs}&" tahun "&${simplePbMths}&" bulan")`,
        result.simplePayback.formatted,
        { align: 'right', bold: true },
      ),
      styledStr(`<= ${duration} tahun`, { align: 'center' }),
      strFmlCell(
        `IF(AND(${simplePbRef}>=0,${simplePbRef}<=${durCellRef}),"TERCAPAI","MELEBIHI PERIODE")`,
        result.isPaybackFeasible ? 'TERCAPAI' : 'MELEBIHI PERIODE',
        { role: result.isPaybackFeasible ? 'badgeGood' : 'badgeWarn', align: 'center' },
      ),
    ],
    { rowRole: 'data', zebraIndex: 1, heightPt: 22 },
  );

  const discPbRef = `${qSheet(SHEET_CASHFLOW)}!${cfMeta.discountedPaybackYearsCell}`;
  const discPbYrs = `(INT(${discPbRef})+IF(ROUND((${discPbRef}-INT(${discPbRef}))*12,0)>=12,1,0))`;
  const discPbMths = `IF(ROUND((${discPbRef}-INT(${discPbRef}))*12,0)>=12,0,ROUND((${discPbRef}-INT(${discPbRef}))*12,0))`;
  const discPbSummaryRow = sb.addRow(
    [
      'Payback Period (Terdiskonto)',
      strFmlCell(
        `IF(${discPbRef}<0,"Tidak tercapai (> "&${durCellRef}&" thn)",${discPbYrs}&" tahun "&${discPbMths}&" bulan")`,
        result.discountedPayback.formatted,
        { align: 'right', bold: true },
      ),
      styledStr(`<= ${duration} tahun`, { align: 'center' }),
      strFmlCell(
        `IF(${discPbRef}>=0,"TERCAPAI","MELEBIHI PERIODE")`,
        result.discountedPayback.achieved ? 'TERCAPAI' : 'MELEBIHI PERIODE',
        { role: result.discountedPayback.achieved ? 'badgeGood' : 'badgeWarn', align: 'center' },
      ),
    ],
    { rowRole: 'data', zebraIndex: 0, heightPt: 22 },
  );

  const verdictChecks: string[] = [`${ref(npvRow, 3)}="LAYAK"`];
  if (irrRow !== null) verdictChecks.push(`${ref(irrRow, 3)}="LAYAK"`);
  if (piRow !== null) verdictChecks.push(`${ref(piRow, 3)}="LAYAK"`);

  const verdictRow = sb.addRow(
    [
      styledStr('STATUS KELAYAKAN KESELURUHAN', { bold: true }),
      strFmlCell(
        `IF(AND(${verdictChecks.join(',')}),"LAYAK DIJALANKAN","TIDAK LAYAK")`,
        result.overallFeasible ? 'LAYAK DIJALANKAN' : 'TIDAK LAYAK',
        { role: result.overallFeasible ? 'badgeGood' : 'badgeBad', align: 'center' },
      ),
      styledStr('NPV > 0, IRR > WACC, PI > 1', { align: 'center', bold: true }),
      styledStr(
        result.overallFeasible
          ? 'Seluruh kriteria investasi terpenuhi'
          : 'Salah satu atau lebih kriteria belum terpenuhi',
        { align: 'center', bold: true },
      ),
    ],
    { rowRole: 'total', heightPt: 26 },
  );
  let lastSecCRow = verdictRow;
  if (displayCurrency !== 'IDR') {
    const fmtDisplayCurr =
      displayCurrency === 'JPY'
        ? `"${displayCurrency} "#,##0;[Red]("${displayCurrency} "#,##0);"-"'`
        : `"${displayCurrency} "#,##0.00;[Red]("${displayCurrency} "#,##0.00);"-"`;
    lastSecCRow = sb.addRow(
      [
        styledStr(`Ekuivalen NPV (${displayCurrency})`, { bold: true }),
        fmlCell(
          `${ref(npvRow, 1)}/${displayRateToIdr}`,
          result.npv / displayRateToIdr,
          fmtDisplayCurr,
          { bold: true },
        ),
        styledStr(`Kurs 1 ${displayCurrency} = Rp ${displayRateToIdr.toLocaleString('id-ID')}`, {
          align: 'center',
        }),
        styledStr('Konversi NPV sesuai mata uang tampilan', { align: 'center', role: 'muted' }),
      ],
      { rowRole: 'data', zebraIndex: 1, heightPt: 22 },
    );
  }
  sb.applyOuterBoxBorder(secCHeader, 0, lastSecCRow, 3, theme.accent);

  sb.addBlankRow(14);

  // Bagian D: Kesimpulan Analisis Otomatis & Panduan Kertas Kerja
  sb.addSectionTitle('D. KESIMPULAN ANALISIS & PANDUAN KERTAS KERJA', 4);
  const conclusionRow = sb.addRow(
    [
      styledStr('Kesimpulan Analisis Otomatis', { bold: true }),
      styledStr(result.conclusion, { wrap: true, align: 'left' }),
      '',
      '',
    ],
    {
      rowRole: 'data',
      zebraIndex: 0,
      heightPt: estimateWrappedHeight(result.conclusion, 92, 34),
    },
  );
  sb.merge(conclusionRow, 1, conclusionRow, 3);
  sb.applyOuterBoxBorder(conclusionRow, 0, conclusionRow, 3, theme.accent);

  sb.addBlankRow(8);

  const guideHeader = sb.addRow(
    ['Sheet / Tab', 'Fokus Kertas Kerja', 'Legenda Warna Model', 'Keterangan Penggunaan'],
    { rowRole: 'tableHeader' },
  );
  const sheetGuides: [string, string, string, string, CellRole][] = [
    [
      SHEET_SUMMARY,
      'Ringkasan Parameter, KPI & Keputusan',
      'Sel Biru = Input Asumsi',
      'Dashboard utama indikator kelayakan NPV, IRR, PI, dan Payback',
      'input',
    ],
    [
      SHEET_REVENUE,
      'Rincian Sumber Pendapatan & Eskalasi',
      'Teks Hitam = Rumus Otomatis',
      'Volume, harga satuan, dan proyeksi kenaikan pendapatan tahunan',
      'data',
    ],
    [
      SHEET_INVESTMENT,
      'Belanja Modal (CapEx) & Penyusutan',
      'Baris Hijau = Arus Kas / Layak',
      'Jadwal investasi awal/bertahap, nilai sisa, modal kerja, & penyusutan',
      'badgeGood',
    ],
    [
      SHEET_OPEX,
      'Biaya Operasional & Revenue Sharing',
      'Baris Merah = Tidak Layak / Rugi',
      'Proyeksi biaya operasional tetap/variabel per tahun',
      'badgeBad',
    ],
    [
      SHEET_CASHFLOW,
      'Model Arus Kas & Discounted Cash Flow',
      'Teks Abu Miring = Referensi Sheet',
      'Integrasi Laba Rugi, Pajak, OCF, Net Cash Flow, dan Present Value',
      'ref',
    ],
    [
      SHEET_SCENARIO,
      'Skenario, Matriks Sensitivitas & Risiko',
      'Garis Ganda = Total Akuntansi',
      'Uji Pesimis/Moderat/Optimis, matriks NPV 2D, dan mitigasi risiko',
      'subtotal',
    ],
    [
      SHEET_RATIOS,
      'Rasio Profitabilitas, BOPO, ROA & ROIC',
      'Persen (%) = Rasio Kinerja',
      'Evaluasi margin EBITDA/Net, efisiensi biaya operasional, ROIC, & konversi kas tahunan',
      'badgeGood',
    ],
  ];
  let lastGuideRow = guideHeader;
  sheetGuides.forEach(([tabName, focus, legend, desc, legendRole], idx) => {
    lastGuideRow = sb.addRow(
      [
        styledStr(tabName, { bold: true, wrap: true }),
        styledStr(focus, { wrap: true }),
        styledStr(legend, { role: legendRole, align: 'center', wrap: true }),
        styledStr(desc, { wrap: true }),
      ],
      { rowRole: 'data', zebraIndex: idx, heightPt: estimateWrappedHeight(desc, 44, 22) },
    );
  });
  sb.applyOuterBoxBorder(guideHeader, 0, lastGuideRow, 3, theme.accent);

  sb.addBlankRow(14);

  // Bagian E: Audit Konsistensi & Integritas Model (Live Excel Checks)
  sb.addSectionTitle('E. AUDIT KONSISTENSI & INTEGRITAS MODEL (MODEL CHECKS)', 4);
  const auditHeader = sb.addRow(
    ['Pos Pemeriksaan Integritas Model', 'Selisih / Deviasi (Rp)', 'Acuan & Toleransi', 'Status Audit'],
    { rowRole: 'tableHeader' },
  );
  sb.setCell(auditHeader, 1, styledStr('Selisih / Deviasi (Rp)', { align: 'right' }), { rowRole: 'tableHeader' });
  sb.setCell(auditHeader, 2, styledStr('Acuan & Toleransi', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(auditHeader, 3, styledStr('Status Audit', { align: 'center' }), { rowRole: 'tableHeader' });

  const expectedWcRetFormula = state.general.returnWorkingCapital
    ? ref(cfMeta.wcOutflowRow, cfMeta.yearStartCol, SHEET_CASHFLOW)
    : '0';

  const auditSpecs: Array<{
    label: string;
    diffFormula: string;
    tolerance: string;
  }> = [
    {
      label: '1. Rekonsiliasi Kas Kumulatif Akhir vs Total NCF',
      diffFormula: `ABS(${ref(cfMeta.cumCashFlowRow, cfMeta.yearStartCol + duration, SHEET_CASHFLOW)}-${sumRangeFormula(cfMeta.netCashFlowRow, cfMeta.yearStartCol, cfMeta.netCashFlowRow, cfMeta.yearStartCol + duration, SHEET_CASHFLOW)})`,
      tolerance: 'Toleransi <= Rp 1',
    },
    {
      label: '2. Rekonsiliasi NPV vs Jumlah PV Arus Kas Bersih',
      diffFormula: `ABS(${ref(npvRow, 1)}-${sumRangeFormula(cfMeta.pvCashFlowRow, cfMeta.yearStartCol, cfMeta.pvCashFlowRow, cfMeta.yearStartCol + duration, SHEET_CASHFLOW)})`,
      tolerance: 'Toleransi <= Rp 1',
    },
    {
      label: '3. Konsistensi Total Investasi (Arus Kas vs Jadwal CapEx)',
      diffFormula: `ABS(${ref(cfMeta.totalInvOutflowRow, cfMeta.totalCol, SHEET_CASHFLOW)}-(${ref(invMeta.capexTotalRow, invMeta.totalCol, SHEET_INVESTMENT)}+${ref(invMeta.wcOutflowRow, invMeta.totalCol, SHEET_INVESTMENT)}))`,
      tolerance: 'Toleransi <= Rp 1',
    },
    {
      label: '4. Kewajaran Akumulasi Penyusutan <= Total CapEx',
      diffFormula: `MAX(0,${ref(cfMeta.depreciationRow, cfMeta.totalCol, SHEET_CASHFLOW)}-${ref(invMeta.capexTotalRow, invMeta.totalCol, SHEET_INVESTMENT)})`,
      tolerance: 'Penyusutan <= CapEx (+Rp 1)',
    },
    {
      label: '5. Kebijakan Pengembalian Modal Kerja Akhir Proyek',
      diffFormula: `ABS(${ref(cfMeta.wcRetRow, cfMeta.totalCol, SHEET_CASHFLOW)}-${expectedWcRetFormula})`,
      tolerance: state.general.returnWorkingCapital
        ? `Harus kembali 100% di Thn ${duration}`
        : 'Harus Rp 0 (tidak kembali)',
    },
  ];

  const auditRows: number[] = [];
  auditSpecs.forEach((spec, idx) => {
    const r = sb.nextRow;
    sb.addRow(
      [
        styledStr(spec.label, { bold: true }),
        fmlCell(spec.diffFormula, 0, FMT_IDR),
        styledStr(spec.tolerance, { align: 'center', role: 'muted' }),
        strFmlCell(`IF(${ref(r, 1)}<=1,"OK","CEK")`, 'OK', {
          role: 'badgeGood',
          align: 'center',
        }),
      ],
      { rowRole: 'data', zebraIndex: idx, heightPt: 21 },
    );
    auditRows.push(r);
  });

  const firstAuditRow = auditRows[0];
  const lastAuditItemRow = auditRows[auditRows.length - 1];
  const auditTotalRow = sb.addRow(
    [
      styledStr('STATUS AUDIT MODEL KESELURUHAN', { bold: true }),
      fmlCell(sumRangeFormula(firstAuditRow, 1, lastAuditItemRow, 1), 0, FMT_IDR, { bold: true }),
      styledStr(`${auditRows.length} Pemeriksaan Silang Otomatis`, { align: 'center', bold: true }),
      strFmlCell(
        `IF(AND(${auditRows.map((ar) => `${ref(ar, 3)}="OK"`).join(',')}),"SEMUA LULUS (${auditRows.length}/${auditRows.length} OK)","PERLU CEK")`,
        `SEMUA LULUS (${auditRows.length}/${auditRows.length} OK)`,
        { role: 'badgeGood', align: 'center' },
      ),
    ],
    { rowRole: 'total', heightPt: 24 },
  );
  sb.applyOuterBoxBorder(auditHeader, 0, auditTotalRow, 3, theme.accent);

  // Executive KPI Scorecard Panel in Columns F..G (col indices 5 & 6, preserving A..D rows 1..10 untouched)
  const setMergedCardBanner = (
    rowIdx: number,
    text: string,
    fillArgb: string,
    fontArgb: string,
    fontSize = 10.5,
  ) => {
    const styleSpec = styledStr(text, {
      align: 'center',
      bold: true,
      fillArgb,
      fontArgb,
      fontSize,
    });
    sb.setCell(rowIdx, 5, styleSpec, { rowRole: 'data' });
    sb.setCell(rowIdx, 6, styledStr('', { fillArgb, fontArgb }), { rowRole: 'data' });
    sb.merge(rowIdx, 5, rowIdx, 6);
  };

  setMergedCardBanner(3, 'EXECUTIVE KPI SCORECARD', theme.bannerBg, 'FFFFFFFF', 10.5);
  setMergedCardBanner(4, 'KEPUTUSAN KELAYAKAN INVESTASI', theme.sectionBg, 'FF0F172A', 9.5);

  const verdictCardFill = result.overallFeasible ? 'FF064E3B' : 'FF881337';
  const verdictFml = strFmlCell(
    ref(verdictRow, 1),
    result.overallFeasible ? 'LAYAK DIJALANKAN' : 'TIDAK LAYAK',
    {
      align: 'center',
      bold: true,
      fillArgb: verdictCardFill,
      fontArgb: 'FFFFFFFF',
      fontSize: 12,
    },
  );
  sb.setCell(5, 5, verdictFml, { rowRole: 'data' });
  sb.setCell(5, 6, styledStr('', { fillArgb: verdictCardFill }), { rowRole: 'data' });
  sb.merge(5, 5, 5, 6);

  sb.setCell(6, 5, styledStr('Indikator Kelayakan', { align: 'left' }), { rowRole: 'tableHeader' });
  sb.setCell(6, 6, styledStr('Hasil Utama', { align: 'right' }), { rowRole: 'tableHeader' });

  sb.setCell(7, 5, styledStr('Net Present Value (NPV)', { bold: true }), { rowRole: 'data', zebraIndex: 0 });
  sb.setCell(
    7,
    6,
    fmlCell(ref(npvRow, 1), result.npv, FMT_IDR, {
      bold: true,
      fontArgb: result.isNpvFeasible ? 'FF15803D' : 'FFB91C1C',
    }),
    { rowRole: 'data', zebraIndex: 0 },
  );

  sb.setCell(8, 5, styledStr('Internal Rate of Return (IRR)', { bold: true }), {
    rowRole: 'data',
    zebraIndex: 1,
  });
  sb.setCell(
    8,
    6,
    irrRow !== null
      ? fmlCell(ref(irrRow, 1), (result.irr.value ?? 0) / 100, FMT_PCT, {
          bold: true,
          fontArgb: result.isIrrFeasible ? 'FF15803D' : 'FFB91C1C',
        })
      : styledStr(result.irr.message, { align: 'right', role: 'muted' }),
    { rowRole: 'data', zebraIndex: 1 },
  );

  sb.setCell(9, 5, styledStr('Profitability Index (PI)', { bold: true }), { rowRole: 'data', zebraIndex: 0 });
  sb.setCell(
    9,
    6,
    piRow !== null
      ? fmlCell(ref(piRow, 1), result.pi ?? 0, FMT_IDX, {
          bold: true,
          fontArgb: result.isPiFeasible ? 'FF15803D' : 'FFB91C1C',
        })
      : styledStr('N/A', { align: 'right', role: 'muted' }),
    { rowRole: 'data', zebraIndex: 0 },
  );

  sb.setCell(10, 5, styledStr('Payback Period (Sederhana)', { bold: true }), {
    rowRole: 'data',
    zebraIndex: 1,
  });
  sb.setCell(
    10,
    6,
    strFmlCell(ref(simplePbSummaryRow, 1), result.simplePayback.formatted, { align: 'right', bold: true }),
    { rowRole: 'data', zebraIndex: 1 },
  );

  sb.setCell(11, 5, styledStr('Payback Period (Terdiskonto)', { bold: true }), {
    rowRole: 'data',
    zebraIndex: 0,
  });
  sb.setCell(
    11,
    6,
    strFmlCell(ref(discPbSummaryRow, 1), result.discountedPayback.formatted, { align: 'right', bold: true }),
    { rowRole: 'data', zebraIndex: 0 },
  );

  sb.setCell(12, 5, styledStr('Audit Konsistensi Model', { bold: true }), { rowRole: 'data', zebraIndex: 1 });
  sb.setCell(
    12,
    6,
    strFmlCell(ref(auditTotalRow, 3), `SEMUA LULUS (${auditRows.length}/${auditRows.length} OK)`, {
      role: 'badgeGood',
      align: 'center',
    }),
    { rowRole: 'data', zebraIndex: 1 },
  );
  sb.applyOuterBoxBorder(3, 5, 12, 6, theme.accent);

  // Card 2: Financial Proportions & Margins (Rows 14..23)
  setMergedCardBanner(14, 'PROPORSI KEUANGAN & MARGIN PROYEK', theme.bannerBg, 'FFFFFFFF', 10);
  sb.setCell(15, 5, styledStr('Pos Ringkasan Keuangan', { align: 'left' }), { rowRole: 'tableHeader' });
  sb.setCell(15, 6, styledStr('Nilai / Rasio', { align: 'right' }), { rowRole: 'tableHeader' });

  sb.setCell(16, 5, styledStr('Total Investasi + Modal Kerja', { bold: true }), {
    rowRole: 'data',
    zebraIndex: 0,
  });
  sb.setCell(16, 6, fmlCell(ref(totInvSummaryRow, 1), result.totalInvestmentNominal, FMT_IDR, { bold: true }), {
    rowRole: 'data',
    zebraIndex: 0,
  });

  sb.setCell(17, 5, styledStr('Total Pendapatan Kotor', { bold: true }), { rowRole: 'data', zebraIndex: 1 });
  sb.setCell(17, 6, fmlCell(ref(totRevSummaryRow, 1), result.totalRevenueNominal, FMT_IDR, { bold: true }), {
    rowRole: 'data',
    zebraIndex: 1,
  });

  sb.setCell(18, 5, styledStr('Total Biaya Operasional', { bold: true }), { rowRole: 'data', zebraIndex: 0 });
  sb.setCell(18, 6, fmlCell(ref(totOpexSummaryRow, 1), result.totalOpexNominal, FMT_IDR), {
    rowRole: 'data',
    zebraIndex: 0,
  });

  const ebitdaTotalVal = result.totalRevenueNominal - result.totalOpexNominal;
  sb.setCell(19, 5, styledStr('Total EBITDA', { bold: true }), { rowRole: 'subtotal' });
  sb.setCell(19, 6, fmlCell(ref(ebitdaSummaryRow, 1), ebitdaTotalVal, FMT_IDR, { bold: true }), {
    rowRole: 'subtotal',
  });

  const avgEbitdaMarginVal = result.totalRevenueNominal > 0 ? ebitdaTotalVal / result.totalRevenueNominal : 0;
  sb.setCell(20, 5, styledStr('Margin EBITDA Rata-rata', { bold: true }), { rowRole: 'data', zebraIndex: 0 });
  sb.setCell(
    20,
    6,
    fmlCell(
      `IF(${ref(totRevSummaryRow, 1)}>0,${ref(ebitdaSummaryRow, 1)}/${ref(totRevSummaryRow, 1)},0)`,
      avgEbitdaMarginVal,
      FMT_PCT,
      { bold: true },
    ),
    { rowRole: 'data', zebraIndex: 0 },
  );

  sb.setCell(21, 5, styledStr('Total Laba Bersih', { bold: true }), { rowRole: 'subtotal' });
  sb.setCell(21, 6, fmlCell(ref(netIncomeSummaryRow, 1), result.totalNetProfitNominal, FMT_IDR, { bold: true }), {
    rowRole: 'subtotal',
  });

  const avgNetMarginVal =
    result.totalRevenueNominal > 0 ? result.totalNetProfitNominal / result.totalRevenueNominal : 0;
  sb.setCell(22, 5, styledStr('Margin Laba Bersih', { bold: true }), { rowRole: 'data', zebraIndex: 0 });
  sb.setCell(
    22,
    6,
    fmlCell(
      `IF(${ref(totRevSummaryRow, 1)}>0,${ref(netIncomeSummaryRow, 1)}/${ref(totRevSummaryRow, 1)},0)`,
      avgNetMarginVal,
      FMT_PCT,
      { bold: true },
    ),
    { rowRole: 'data', zebraIndex: 0 },
  );

  sb.setCell(23, 5, styledStr('Saldo Kas Kumulatif Akhir', { bold: true }), { rowRole: 'total' });
  sb.setCell(
    23,
    6,
    fmlCell(ref(lastFinRow, 1), result.cashFlows[duration]?.cumulativeCashFlow ?? 0, FMT_IDR, { bold: true }),
    { rowRole: 'total' },
  );
  sb.applyOuterBoxBorder(14, 5, 23, 6, theme.accent);

  // Card 3: Annual Net Cash Flow Strip with visual DataBars (Rows 25..)
  let cardCursor = 25;
  setMergedCardBanner(cardCursor, 'ARUS KAS BERSIH TAHUNAN (NCF)', theme.bannerBg, 'FFFFFFFF', 10);
  cardCursor += 1;
  sb.setCell(cardCursor, 5, styledStr('Periode Tahun', { align: 'left' }), { rowRole: 'tableHeader' });
  sb.setCell(cardCursor, 6, styledStr('Net Cash Flow (Rp)', { align: 'right' }), { rowRole: 'tableHeader' });
  const card3HeaderRow = cardCursor - 1;
  cardCursor += 1;

  const ncfStripStart = cardCursor;
  for (let t = 0; t <= duration; t++) {
    const cfCol = cfMeta.yearStartCol + t;
    const val = result.cashFlows[t]?.netCashFlow ?? 0;
    sb.setCell(
      cardCursor,
      5,
      styledStr(`Thn ${t} (${baseYear + t})`, { bold: t === 0 }),
      { rowRole: 'data', zebraIndex: t },
    );
    sb.setCell(
      cardCursor,
      6,
      fmlCell(ref(cfMeta.netCashFlowRow, cfCol, SHEET_CASHFLOW), val, FMT_IDR, {
        bold: true,
        fontArgb: val >= 0 ? 'FF15803D' : 'FFB91C1C',
      }),
      { rowRole: 'data', zebraIndex: t },
    );
    cardCursor += 1;
  }
  const ncfStripEnd = cardCursor - 1;
  sb.setCell(cardCursor, 5, styledStr('Total Akumulasi NCF', { bold: true }), { rowRole: 'total' });
  sb.setCell(
    cardCursor,
    6,
    fmlCell(sumRangeFormula(ncfStripStart, 6, ncfStripEnd, 6), result.cashFlows[duration]?.cumulativeCashFlow ?? 0, FMT_IDR, {
      bold: true,
    }),
    { rowRole: 'total' },
  );
  sb.applyOuterBoxBorder(card3HeaderRow, 5, cardCursor, 6, theme.accent);
  sb.addDataBar(ncfStripStart, 6, ncfStripEnd, 6);

  if (displayCurrency !== 'IDR') {
    cardCursor += 2;
    const card4Start = cardCursor;
    const fmtDisplayCurr =
      displayCurrency === 'JPY'
        ? `"${displayCurrency} "#,##0;[Red]("${displayCurrency} "#,##0);"-"`
        : `"${displayCurrency} "#,##0.00;[Red]("${displayCurrency} "#,##0.00);"-"`;
    setMergedCardBanner(
      cardCursor,
      `EKUIVALEN MATA UANG TAMPILAN (${displayCurrency})`,
      theme.bannerBg,
      'FFFFFFFF',
      10,
    );
    cardCursor += 1;
    sb.setCell(cardCursor, 5, styledStr('Indikator Utama', { align: 'left' }), { rowRole: 'tableHeader' });
    sb.setCell(cardCursor, 6, styledStr(`Nilai (${displayCurrency})`, { align: 'right' }), {
      rowRole: 'tableHeader',
    });
    cardCursor += 1;

    const fxRows: Array<[string, number, number]> = [
      ['Net Present Value (NPV)', npvRow, result.npv / displayRateToIdr],
      ['Total Investasi + Modal Kerja', totInvSummaryRow, result.totalInvestmentNominal / displayRateToIdr],
      ['Total Pendapatan Kotor', totRevSummaryRow, result.totalRevenueNominal / displayRateToIdr],
      ['Total EBITDA', ebitdaSummaryRow, ebitdaTotalVal / displayRateToIdr],
      ['Total Laba Bersih', netIncomeSummaryRow, result.totalNetProfitNominal / displayRateToIdr],
    ];
    fxRows.forEach(([label, srcRow, val], fxIdx) => {
      sb.setCell(cardCursor, 5, styledStr(label, { bold: fxIdx === 0 }), {
        rowRole: fxIdx === 0 ? 'subtotal' : 'data',
        zebraIndex: fxIdx,
      });
      sb.setCell(
        cardCursor,
        6,
        fmlCell(`${ref(srcRow, 1)}/${displayRateToIdr}`, val, fmtDisplayCurr, { bold: fxIdx === 0 }),
        {
          rowRole: fxIdx === 0 ? 'subtotal' : 'data',
          zebraIndex: fxIdx,
        },
      );
      cardCursor += 1;
    });
    sb.applyOuterBoxBorder(card4Start, 5, cardCursor - 1, 6, theme.accent);
  }

  return sb.finalize([38, 30, 28, 52, 3, 28, 28], undefined, false, {
    printTitlesRow: '1:2',
  });
}

function formatExcelSwitchingThreshold(item: {
  key: SwitchingValueItem['key'];
  status: SwitchingValueItem['status'];
  deltaPct: number | null;
  thresholdValuePct: number | null;
}): string {
  if (item.status === 'not_applicable') return 'N/A';
  if (item.status === 'never_feasible') return 'Di luar rentang uji';
  if (item.status === 'always_feasible') {
    if (item.key === 'revenue') return '-100,0% (Selalu layak)';
    if (item.key === 'wacc') return '> 300,0%';
    return '> +400,0%';
  }
  if (item.key === 'wacc' && item.thresholdValuePct !== null) {
    return `Maks ${item.thresholdValuePct.toFixed(1).replace('.', ',')}%`;
  }
  if (item.deltaPct !== null) {
    const sign = item.deltaPct >= 0 ? '+' : '';
    return `${sign}${item.deltaPct.toFixed(1).replace('.', ',')}%`;
  }
  return '-';
}

function buildScenarioAndSensitivitySheet(params: {
  wb: ExcelJS.Workbook;
  origState: ProjectState;
  idrState: ProjectState;
  result: FeasibilityResult;
  cfMeta: ReturnType<typeof buildCashFlowSheet>;
}): ExcelJS.Worksheet {
  const { wb, origState, idrState, result, cfMeta } = params;
  const theme = THEMES.scenario;
  const sb = new StyledSheetBuilder(wb, SHEET_SCENARIO, theme);
  const scenarios = calculateScenarioComparison(idrState);
  const bepReport = computeBreakEvenAndSwitching(origState, result);
  const waccMatrix = computeSensitivityMatrix2D(origState, 'revenue_vs_wacc');
  const tornadoDrivers = computeTornadoAnalysis(origState, 20, result);
  const duration = Math.max(1, Math.min(30, Math.round(idrState.general.duration || 1)));
  const baseYear = Math.round(idrState.general.baseYear || new Date().getFullYear());

  sb.addBanner(
    'ANALISIS SKENARIO, BEP, SWITCHING VALUE, TORNADO & MATRIKS SENSITIVITAS',
    `Proyek: ${idrState.general.projectName || 'Tanpa Nama'} · Uji skenario, titik impas (BEP), batas aman (NPV = 0), peringkat Tornado (±20%), & matriks 2D`,
    10,
  );

  // Bagian A: Perbandingan Skenario
  sb.addSectionTitle('A. Perbandingan Skenario (Pesimis, Moderat/Dasar, Optimis)', 10);
  const secAHeader = sb.addRow(
    [
      'Skenario',
      'Perubahan Pendapatan',
      'Perubahan Biaya Ops',
      'Total Pendapatan (Rp)',
      'Total Biaya Ops (Rp)',
      'NPV (Rp)',
      'IRR (%)',
      'PI (x)',
      'Payback Sederhana',
      'Status Kelayakan',
    ],
    { rowRole: 'tableHeader', defaultAlignFromCol: 1, heightPt: 30 },
  );
  sb.setCell(secAHeader, 8, styledStr('Payback Sederhana', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(secAHeader, 9, styledStr('Status Kelayakan', { align: 'center' }), { rowRole: 'tableHeader' });

  let lastSecARow = secAHeader;
  scenarios.forEach(({ config, result: res }, idx) => {
    const rowFill =
      config.key === 'pessimistic'
        ? 'FFFFF1F2'
        : config.key === 'moderate'
          ? 'FFEFF6FF'
          : 'FFECFDF5';

    lastSecARow = sb.addRow(
      [
        styledStr(config.label, { bold: true, fillArgb: rowFill }),
        pctCell(config.revenueDeltaPct, { fillArgb: rowFill }),
        pctCell(config.opexDeltaPct, { fillArgb: rowFill }),
        numCell(res.totalRevenueNominal, FMT_IDR, { fillArgb: rowFill }),
        numCell(res.totalOpexNominal, FMT_IDR, { fillArgb: rowFill }),
        numCell(res.npv, FMT_IDR, { bold: true, fillArgb: rowFill }),
        res.irr.value !== null
          ? pctCell(res.irr.value, { fillArgb: rowFill })
          : styledStr(res.irr.message, { align: 'right', role: 'muted', fillArgb: rowFill }),
        res.pi !== null
          ? numCell(res.pi, FMT_IDX, { fillArgb: rowFill })
          : styledStr('N/A', { align: 'right', role: 'muted', fillArgb: rowFill }),
        styledStr(res.simplePayback.formatted, { align: 'center', fillArgb: rowFill }),
        styledStr(res.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK', {
          role: res.overallFeasible ? 'badgeGood' : 'badgeBad',
          align: 'center',
        }),
      ],
      { rowRole: 'data', zebraIndex: idx, heightPt: 23 },
    );
  });
  sb.applyOuterBoxBorder(secAHeader, 0, lastSecARow, 9, theme.accent);
  if (lastSecARow > secAHeader) {
    sb.addDataBar(secAHeader + 1, 5, lastSecARow, 5);
  }

  sb.addBlankRow(14);

  // Bagian B: Matriks Sensitivitas NPV 2D (Pendapatan vs Biaya Operasional)
  const revDeltas = [-20, -10, 0, 10, 20];
  const opexDeltas = [-20, -10, 0, 10, 20];

  sb.addSectionTitle('B. Matriks Sensitivitas NPV 2D (Perubahan Pendapatan vs Perubahan Biaya Operasional)', 6);
  const matrixHeader: CellInput[] = ['Pendapatan \\ Biaya Ops'];
  opexDeltas.forEach((opexPct) => {
    matrixHeader.push(`OpEx ${opexPct > 0 ? `+${opexPct}%` : `${opexPct}%`}`);
  });
  const secBHeader = sb.addRow(matrixHeader, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 1,
    heightPt: 26,
  });

  let lastMatrixRow = secBHeader;
  revDeltas.forEach((revPct, rIdx) => {
    const rowCells: CellInput[] = [
      styledStr(`Pendapatan ${revPct > 0 ? `+${revPct}%` : `${revPct}%`}`, {
        bold: true,
        fillArgb: revPct === 0 ? 'FFE0E7FF' : 'FFF1F5F9',
      }),
    ];
    opexDeltas.forEach((opexPct) => {
      const sens = calculateSensitivityResult(idrState, revPct, opexPct);
      const isBase = revPct === 0 && opexPct === 0;
      const isPositive = sens.npv > 0;
      rowCells.push(
        numCell(sens.npv, FMT_IDR, {
          bold: isBase,
          fillArgb: isBase
            ? isPositive
              ? 'FFBBF7D0'
              : 'FFFECACA'
            : isPositive
              ? 'FFECFDF5'
              : 'FFFFF1F2',
          fontArgb: isPositive ? 'FF15803D' : 'FFB91C1C',
          borderArgb: isBase ? 'FF0F172A' : 'FFCBD5E1',
          borderMedium: isBase,
        }),
      );
    });
    lastMatrixRow = sb.addRow(rowCells, { rowRole: 'data', zebraIndex: rIdx, heightPt: 23 });
  });
  sb.applyOuterBoxBorder(secBHeader, 0, lastMatrixRow, 5, theme.accent);

  sb.addBlankRow(14);

  // Bagian C: Matriks Sensitivitas NPV 2D (Pendapatan vs Tingkat Diskonto / WACC)
  sb.addSectionTitle('C. Matriks Sensitivitas NPV 2D (Perubahan Pendapatan vs Tingkat Diskonto / WACC)', 6);
  const waccHeader: CellInput[] = ['Pendapatan \\ WACC'];
  waccMatrix.colValues.forEach((waccVal) => {
    waccHeader.push(`WACC ${waccVal.toFixed(1).replace('.', ',')}%`);
  });
  const secCHeader = sb.addRow(waccHeader, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 1,
    heightPt: 26,
  });

  let lastWaccMatrixRow = secCHeader;
  waccMatrix.cells.forEach((rowCellsData, rIdx) => {
    const revPct = waccMatrix.rowValues[rIdx];
    const rowCells: CellInput[] = [
      styledStr(`Pendapatan ${revPct > 0 ? `+${revPct}%` : `${revPct}%`}`, {
        bold: true,
        fillArgb: revPct === 0 ? 'FFE0E7FF' : 'FFF1F5F9',
      }),
    ];
    rowCellsData.forEach((cell) => {
      const isBase = cell.isBaseCase;
      const isPositive = cell.npv > 0;
      rowCells.push(
        numCell(cell.npv, FMT_IDR, {
          bold: isBase,
          fillArgb: isBase
            ? isPositive
              ? 'FFBBF7D0'
              : 'FFFECACA'
            : isPositive
              ? 'FFECFDF5'
              : 'FFFFF1F2',
          fontArgb: isPositive ? 'FF15803D' : 'FFB91C1C',
          borderArgb: isBase ? 'FF0F172A' : 'FFCBD5E1',
          borderMedium: isBase,
        }),
      );
    });
    lastWaccMatrixRow = sb.addRow(rowCells, { rowRole: 'data', zebraIndex: rIdx, heightPt: 23 });
  });
  sb.applyOuterBoxBorder(secCHeader, 0, lastWaccMatrixRow, 5, theme.accent);

  sb.addBlankRow(14);

  // Bagian D: Analisis Titik Impas (BEP) & Margin of Safety (Rumus Live Referensi ke Sheet 5)
  const revSharePct = origState.general.enableRevenueSharing
    ? Math.max(0, Math.min(100, origState.general.revenueSharingRate ?? 0))
    : 0;
  const cmRatio = 1 - revSharePct / 100;

  sb.addSectionTitle('D. Analisis Titik Impas (BEP) & Margin of Safety Tahunan (Referensi Arus Kas)', 9);
  const bepHeader = sb.addRow(
    [
      'Periode',
      'Pendapatan Rencana (Rp)',
      'Biaya Ops Tetap (Rp)',
      'Penyusutan (Rp)',
      'BEP Kas / EBITDA=0 (Rp)',
      'BEP Laba Usaha / EBIT=0 (Rp)',
      'Margin of Safety Kas (%)',
      'Margin of Safety EBIT (%)',
      'Status BEP Kas',
    ],
    { rowRole: 'tableHeader', defaultAlignFromCol: 1, heightPt: 30 },
  );
  sb.setCell(bepHeader, 8, styledStr('Status BEP Kas', { align: 'center' }), { rowRole: 'tableHeader' });

  const bepYearlyStartRow = sb.nextRow;
  let lastBepRow = bepHeader;
  bepReport.yearlyRows.forEach((bepRow, idx) => {
    const r = sb.nextRow;
    const cfCol = cfMeta.yearStartCol + bepRow.yearIndex;
    const revRef = ref(cfMeta.totalRevenueRow, cfCol, SHEET_CASHFLOW);
    const fixedOpexFormula =
      cfMeta.revShareRow !== null
        ? `MAX(0,${ref(cfMeta.totalOpexRow, cfCol, SHEET_CASHFLOW)}-${ref(cfMeta.revShareRow, cfCol, SHEET_CASHFLOW)})`
        : ref(cfMeta.totalOpexRow, cfCol, SHEET_CASHFLOW);
    const depRef = ref(cfMeta.depreciationRow, cfCol, SHEET_CASHFLOW);

    const bepEbitdaCell: CellInput =
      cmRatio > 1e-6 && bepRow.bepEbitdaRevenue !== null
        ? fmlCell(`${ref(r, 2)}/${cmRatio}`, bepRow.bepEbitdaRevenue, FMT_IDR, { bold: true })
        : styledStr('-', { align: 'right', role: 'muted' });
    const bepEbitCell: CellInput =
      cmRatio > 1e-6 && bepRow.bepEbitRevenue !== null
        ? fmlCell(`(${ref(r, 2)}+${ref(r, 3)})/${cmRatio}`, bepRow.bepEbitRevenue, FMT_IDR)
        : styledStr('-', { align: 'right', role: 'muted' });

    const mosEbitdaCell: CellInput =
      cmRatio > 1e-6 && bepRow.marginOfSafetyEbitdaPct !== null
        ? fmlCell(
            `IF(${ref(r, 1)}>0.000001,(${ref(r, 1)}-${ref(r, 4)})/${ref(r, 1)},"-")`,
            bepRow.marginOfSafetyEbitdaPct / 100,
            FMT_PCT,
            { bold: true },
          )
        : strFmlCell(
            cmRatio > 1e-6
              ? `IF(${ref(r, 1)}>0.000001,(${ref(r, 1)}-${ref(r, 4)})/${ref(r, 1)},"-")`
              : '"-"',
            '-',
            { align: 'right', role: 'muted' },
          );

    const mosEbitCell: CellInput =
      cmRatio > 1e-6 && bepRow.marginOfSafetyEbitPct !== null
        ? fmlCell(
            `IF(${ref(r, 1)}>0.000001,(${ref(r, 1)}-${ref(r, 5)})/${ref(r, 1)},"-")`,
            bepRow.marginOfSafetyEbitPct / 100,
            FMT_PCT,
          )
        : strFmlCell(
            cmRatio > 1e-6
              ? `IF(${ref(r, 1)}>0.000001,(${ref(r, 1)}-${ref(r, 5)})/${ref(r, 1)},"-")`
              : '"-"',
            '-',
            { align: 'right', role: 'muted' },
          );

    const statusOk =
      bepRow.bepEbitdaRevenue !== null && bepRow.projectedRevenue >= bepRow.bepEbitdaRevenue;
    const statusCell: CellInput =
      cmRatio > 1e-6
        ? strFmlCell(
            `IF(${ref(r, 1)}>=${ref(r, 4)},"DI ATAS BEP","DI BAWAH BEP")`,
            statusOk ? 'DI ATAS BEP' : 'DI BAWAH BEP',
            { role: statusOk ? 'badgeGood' : 'badgeBad', align: 'center' },
          )
        : styledStr('N/A', { role: 'badgeNeutral', align: 'center' });

    lastBepRow = sb.addRow(
      [
        styledStr(`Thn ${bepRow.yearIndex} (${baseYear + bepRow.yearIndex})`, { bold: true }),
        fmlCell(revRef, bepRow.projectedRevenue, FMT_IDR),
        fmlCell(fixedOpexFormula, bepRow.fixedOpex, FMT_IDR),
        fmlCell(depRef, bepRow.depreciation, FMT_IDR),
        bepEbitdaCell,
        bepEbitCell,
        mosEbitdaCell,
        mosEbitCell,
        statusCell,
      ],
      { rowRole: 'data', zebraIndex: idx, heightPt: 22 },
    );
  });

  // Average / Summary BEP Row
  const bepAvgRow = sb.nextRow;
  const bepYearlyEndRow = lastBepRow;
  const yrSpan = Math.max(1, duration);
  const avgFormulaForCol = (col: number) =>
    `(${sumRangeFormula(bepYearlyStartRow, col, bepYearlyEndRow, col)})/${yrSpan}`;
  const avgFixedOpex =
    bepReport.yearlyRows.reduce((s, r) => s + r.fixedOpex, 0) / yrSpan;
  const avgDep =
    bepReport.yearlyRows.reduce((s, r) => s + r.depreciation, 0) / yrSpan;

  const avgMosEbitdaCell: CellInput =
    cmRatio > 1e-6 && bepReport.avgMarginOfSafetyEbitdaPct !== null
      ? fmlCell(
          `IF(${ref(bepAvgRow, 1)}>0.000001,(${ref(bepAvgRow, 1)}-${ref(bepAvgRow, 4)})/${ref(bepAvgRow, 1)},"-")`,
          bepReport.avgMarginOfSafetyEbitdaPct / 100,
          FMT_PCT,
          { bold: true },
        )
      : strFmlCell(
          cmRatio > 1e-6
            ? `IF(${ref(bepAvgRow, 1)}>0.000001,(${ref(bepAvgRow, 1)}-${ref(bepAvgRow, 4)})/${ref(bepAvgRow, 1)},"-")`
            : '"-"',
          '-',
          { align: 'right', role: 'muted' },
        );
  const avgMosEbitCell: CellInput =
    cmRatio > 1e-6 && bepReport.avgMarginOfSafetyEbitPct !== null
      ? fmlCell(
          `IF(${ref(bepAvgRow, 1)}>0.000001,(${ref(bepAvgRow, 1)}-${ref(bepAvgRow, 5)})/${ref(bepAvgRow, 1)},"-")`,
          bepReport.avgMarginOfSafetyEbitPct / 100,
          FMT_PCT,
          { bold: true },
        )
      : strFmlCell(
          cmRatio > 1e-6
            ? `IF(${ref(bepAvgRow, 1)}>0.000001,(${ref(bepAvgRow, 1)}-${ref(bepAvgRow, 5)})/${ref(bepAvgRow, 1)},"-")`
            : '"-"',
          '-',
          { align: 'right', role: 'muted' },
        );

  const avgOk =
    bepReport.avgBepEbitdaRevenue !== null &&
    bepReport.avgProjectedRevenue >= bepReport.avgBepEbitdaRevenue;

  lastBepRow = sb.addRow(
    [
      styledStr(`RATA-RATA (${duration} THN)`, { bold: true }),
      fmlCell(avgFormulaForCol(1), bepReport.avgProjectedRevenue, FMT_IDR, { bold: true }),
      fmlCell(avgFormulaForCol(2), avgFixedOpex, FMT_IDR, { bold: true }),
      fmlCell(avgFormulaForCol(3), avgDep, FMT_IDR, { bold: true }),
      cmRatio > 1e-6 && bepReport.avgBepEbitdaRevenue !== null
        ? fmlCell(avgFormulaForCol(4), bepReport.avgBepEbitdaRevenue, FMT_IDR, { bold: true })
        : styledStr('-', { align: 'right', role: 'muted' }),
      cmRatio > 1e-6 && bepReport.avgBepEbitRevenue !== null
        ? fmlCell(avgFormulaForCol(5), bepReport.avgBepEbitRevenue, FMT_IDR, { bold: true })
        : styledStr('-', { align: 'right', role: 'muted' }),
      avgMosEbitdaCell,
      avgMosEbitCell,
      cmRatio > 1e-6
        ? strFmlCell(
            `IF(${ref(bepAvgRow, 1)}>=${ref(bepAvgRow, 4)},"AMAN (DI ATAS BEP)","DEFISIT BEP")`,
            avgOk ? 'AMAN (DI ATAS BEP)' : 'DEFISIT BEP',
            { role: avgOk ? 'badgeGood' : 'badgeBad', align: 'center' },
          )
        : styledStr('N/A', { role: 'badgeNeutral', align: 'center' }),
    ],
    { rowRole: 'total', heightPt: 24 },
  );
  sb.applyOuterBoxBorder(bepHeader, 0, lastBepRow, 8, theme.accent);

  if (bepReport.unitSummary) {
    const us = bepReport.unitSummary;
    sb.addBlankRow(6);
    const unitInfoRow = sb.addRow(
      [
        styledStr(`Titik Impas Unit (${us.itemName})`, { bold: true, fillArgb: 'FFEFF6FF' }),
        styledStr(
          `Rencana Thn 1: ${Math.round(us.plannedYear1Volume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel} (Harga ${Math.round(us.effectiveUnitPriceIdr).toLocaleString('id-ID')}) | BEP Kas: ${
            us.bepEbitdaVolume !== null
              ? `${Math.ceil(us.bepEbitdaVolume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel}`
              : '-'
          } | BEP Laba Usaha (EBIT): ${
            us.bepEbitVolume !== null
              ? `${Math.ceil(us.bepEbitVolume).toLocaleString('id-ID')} ${us.unitLabel}/${us.frequencyLabel}`
              : '-'
          }`,
          { fillArgb: 'FFEFF6FF', fontArgb: 'FF1E3A8A', bold: true },
        ),
      ],
      { rowRole: 'data', heightPt: 23 },
    );
    sb.merge(unitInfoRow, 1, unitInfoRow, 8);
    sb.applyOuterBoxBorder(unitInfoRow, 0, unitInfoRow, 8, 'FF93C5FD');
  }

  sb.addBlankRow(14);

  // Bagian E: Batas Aman Kelayakan (Switching Value: NPV = 0)
  sb.addSectionTitle('E. Batas Aman Kelayakan (Switching Value: NPV = 0)', 10);
  const swHeader = sb.addRow(
    [
      'Variabel Pengujian',
      'Basis Saat Ini',
      'Batas Aman (NPV = 0)',
      'Status Ketahanan',
      'Interpretasi Toleransi',
      '',
      '',
      '',
      '',
      '',
    ],
    { rowRole: 'tableHeader', heightPt: 28 },
  );
  sb.setCell(swHeader, 1, styledStr('Basis Saat Ini', { align: 'right' }), { rowRole: 'tableHeader' });
  sb.setCell(swHeader, 2, styledStr('Batas Aman (NPV = 0)', { align: 'right' }), { rowRole: 'tableHeader' });
  sb.setCell(swHeader, 3, styledStr('Status Ketahanan', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.merge(swHeader, 4, swHeader, 9);

  let lastSwRow = swHeader;
  bepReport.switchingValues.forEach((sw, idx) => {
    const npvCrit = sw.criteria.npv;
    const isSafe = npvCrit.status === 'always_feasible' || npvCrit.isSafeBuffer;
    const statusRole: CellRole =
      npvCrit.status === 'not_applicable'
        ? 'badgeNeutral'
        : isSafe
          ? 'badgeGood'
          : 'badgeBad';
    const statusText =
      npvCrit.status === 'not_applicable'
        ? 'TIDAK BERLAKU'
        : npvCrit.status === 'always_feasible'
          ? 'SANGAT AMAN'
          : npvCrit.status === 'never_feasible'
            ? 'RENTAN'
            : isSafe
              ? 'PUNYA BUFFER'
              : 'PERLU PERBAIKAN';

    const colorForNpv =
      npvCrit.status === 'not_applicable'
        ? 'FF64748B'
        : npvCrit.isSafeBuffer
          ? 'FF15803D'
          : 'FFB91C1C';

    lastSwRow = sb.addRow(
      [
        styledStr(sw.label, { bold: true }),
        styledStr(sw.baselineDisplay, { align: 'right' }),
        styledStr(formatExcelSwitchingThreshold({ key: sw.key, ...npvCrit }), {
          align: 'right',
          bold: true,
          fontArgb: colorForNpv,
        }),
        styledStr(statusText, { role: statusRole, align: 'center' }),
        styledStr(npvCrit.interpretation, { wrap: true }),
        '',
        '',
        '',
        '',
        '',
      ],
      { rowRole: 'data', zebraIndex: idx, heightPt: estimateWrappedHeight(npvCrit.interpretation, 90, 24) },
    );
    sb.merge(lastSwRow, 4, lastSwRow, 9);
  });
  sb.applyOuterBoxBorder(swHeader, 0, lastSwRow, 9, theme.accent);

  sb.addBlankRow(14);

  // Bagian F: Peringkat Driver Sensitivitas (Tornado ±20%)
  sb.addSectionTitle('F. Peringkat Driver Sensitivitas NPV (Diagram Tornado ±20%)', 10);
  const tornHeader = sb.addRow(
    [
      'Peringkat',
      'Komponen / Driver Model',
      'Kategori',
      'NPV Dasar (Rp)',
      'NPV Saat -20% (Rp)',
      'NPV Saat +20% (Rp)',
      'NPV Terendah (Rp)',
      'NPV Tertinggi (Rp)',
      'Rentang Dampak / Spread (Rp)',
      'Porsi Pengaruh',
    ],
    { rowRole: 'tableHeader', defaultAlignFromCol: 3, heightPt: 30 },
  );
  sb.setCell(tornHeader, 0, styledStr('Peringkat', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.setCell(tornHeader, 2, styledStr('Kategori', { align: 'center' }), { rowRole: 'tableHeader' });

  let lastTornRow = tornHeader;
  const catLabelMap: Record<string, string> = {
    revenue: 'Pendapatan',
    opex: 'Biaya Ops',
    capex: 'Investasi CapEx',
    wacc: 'Diskonto / WACC',
  };

  if (tornadoDrivers.length === 0) {
    lastTornRow = sb.addRow(
      [
        styledStr('-', { align: 'center', role: 'muted' }),
        styledStr('Belum ada komponen dengan dampak sensitivitas positif terhadap NPV.', { role: 'muted' }),
        styledStr('-', { align: 'center', role: 'muted' }),
        numCell(result.npv, FMT_IDR),
        numCell(result.npv, FMT_IDR),
        numCell(result.npv, FMT_IDR),
        numCell(result.npv, FMT_IDR),
        numCell(result.npv, FMT_IDR),
        numCell(0, FMT_IDR),
        pctCell(0),
      ],
      { rowRole: 'data', zebraIndex: 0 },
    );
  } else {
    const firstTornRow = sb.nextRow;
    const totalSpread = tornadoDrivers.reduce((s, d) => s + d.spread, 0);
    const totalSpreadRef = sumRangeFormula(
      firstTornRow,
      8,
      firstTornRow + tornadoDrivers.length - 1,
      8,
    );

    tornadoDrivers.forEach((driver, idx) => {
      const r = sb.nextRow;
      const share = totalSpread > 1e-6 ? driver.spread / totalSpread : 0;
      lastTornRow = sb.addRow(
        [
          numCell(idx + 1, '0', { align: 'center', bold: true }),
          styledStr(driver.label, { bold: true }),
          styledStr(catLabelMap[driver.category] ?? driver.category, { align: 'center' }),
          numCell(driver.baseNpv, FMT_IDR),
          numCell(driver.npvAtMinus, FMT_IDR),
          numCell(driver.npvAtPlus, FMT_IDR),
          fmlCell(`MIN(${ref(r, 4)},${ref(r, 5)})`, driver.lowNpv, FMT_IDR),
          fmlCell(`MAX(${ref(r, 4)},${ref(r, 5)})`, driver.highNpv, FMT_IDR),
          fmlCell(`${ref(r, 7)}-${ref(r, 6)}`, driver.spread, FMT_IDR, { bold: true }),
          fmlCell(
            `IF(${totalSpreadRef}>0.000001,${ref(r, 8)}/${totalSpreadRef},0)`,
            share,
            FMT_PCT,
            { bold: true },
          ),
        ],
        { rowRole: 'data', zebraIndex: idx, heightPt: 22 },
      );
    });
  }
  sb.applyOuterBoxBorder(tornHeader, 0, lastTornRow, 9, theme.accent);
  if (tornadoDrivers.length > 0) {
    sb.addDataBar(tornHeader + 1, 8, lastTornRow, 8);
  }

  sb.addBlankRow(14);

  // Bagian G: Catatan Asumsi, Target Pasar & Risiko
  sb.addSectionTitle('G. Catatan Asumsi Bisnis, Target Pasar & Profil Risiko', 10);
  const notes = idrState.notes;
  const assumpText = notes?.businessAssumptions.trim() || 'Belum diisi.';
  const marketText = notes?.targetMarket.trim() || 'Belum diisi.';

  const rAssump = sb.addRow(
    [
      styledStr('Asumsi Utama Bisnis', { bold: true, fillArgb: 'FFF8FAFC' }),
      styledStr(assumpText, { wrap: true, align: 'left' }),
    ],
    { rowRole: 'data', zebraIndex: 0, heightPt: estimateWrappedHeight(assumpText, 120, 26) },
  );
  sb.merge(rAssump, 1, rAssump, 9);

  const rMarket = sb.addRow(
    [
      styledStr('Target Pasar & Strategi', { bold: true, fillArgb: 'FFF8FAFC' }),
      styledStr(marketText, { wrap: true, align: 'left' }),
    ],
    { rowRole: 'data', zebraIndex: 1, heightPt: estimateWrappedHeight(marketText, 120, 26) },
  );
  sb.merge(rMarket, 1, rMarket, 9);
  sb.applyOuterBoxBorder(rAssump, 0, rMarket, 9, theme.accent);

  sb.addBlankRow(10);

  const riskHeader = sb.addRow(
    ['Risiko Bisnis', '', '', '', 'Tingkat Dampak', 'Rencana Mitigasi', '', '', '', ''],
    { rowRole: 'tableHeader', heightPt: 26 },
  );
  sb.merge(riskHeader, 0, riskHeader, 3);
  sb.setCell(riskHeader, 4, styledStr('Tingkat Dampak', { align: 'center' }), { rowRole: 'tableHeader' });
  sb.merge(riskHeader, 5, riskHeader, 9);

  let lastRiskRow = riskHeader;
  if (!notes || notes.risks.length === 0) {
    lastRiskRow = sb.addRow(
      [
        styledStr('Belum ada daftar risiko yang dicatat.', { role: 'muted' }),
        '',
        '',
        '',
        styledStr('-', { align: 'center', role: 'muted' }),
        styledStr('-', { role: 'muted' }),
        '',
        '',
        '',
        '',
      ],
      { rowRole: 'data', zebraIndex: 0 },
    );
    sb.merge(lastRiskRow, 0, lastRiskRow, 3);
    sb.merge(lastRiskRow, 5, lastRiskRow, 9);
  } else {
    notes.risks.forEach((riskItem, idx) => {
      const riskText = `${idx + 1}. ${riskItem.risk || '-'}`;
      const mitText = riskItem.mitigation || '-';
      const levelRole: CellRole =
        riskItem.level === 'Tinggi'
          ? 'badgeBad'
          : riskItem.level === 'Sedang'
            ? 'badgeWarn'
            : 'badgeGood';

      const rH = Math.max(
        estimateWrappedHeight(riskText, 55, 24),
        estimateWrappedHeight(mitText, 65, 24),
      );
      lastRiskRow = sb.addRow(
        [
          styledStr(riskText, { wrap: true, bold: true }),
          '',
          '',
          '',
          styledStr(riskItem.level, { role: levelRole, align: 'center' }),
          styledStr(mitText, { wrap: true }),
          '',
          '',
          '',
          '',
        ],
        { rowRole: 'data', zebraIndex: idx, heightPt: rH },
      );
      sb.merge(lastRiskRow, 0, lastRiskRow, 3);
      sb.merge(lastRiskRow, 5, lastRiskRow, 9);
    });
  }
  sb.applyOuterBoxBorder(riskHeader, 0, lastRiskRow, 9, theme.accent);

  return sb.finalize([30, 24, 22, 22, 22, 22, 20, 20, 22, 20], undefined, false, {
    printTitlesRow: '1:2',
  });
}

function buildFinancialRatiosSheet(params: {
  wb: ExcelJS.Workbook;
  state: ProjectState;
  result: FeasibilityResult;
  cfMeta: ReturnType<typeof buildCashFlowSheet>;
}): ExcelJS.Worksheet {
  const { wb, state, result, cfMeta } = params;
  const theme = THEMES.ratios;
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const ratiosReport = computeAnnualFinancialRatios(state, result);
  const sb = new StyledSheetBuilder(wb, SHEET_RATIOS, theme);

  const fmtPctOrDash = (v: number | null) =>
    v !== null && Number.isFinite(v)
      ? pctCell(v, { bold: true })
      : styledStr('-', { align: 'right', role: 'muted' });

  sb.addBanner(
    'ANALISIS RASIO KEUANGAN TAHUNAN (PROFITABILITAS & PENGEMBALIAN)',
    `Proyek: ${state.general.projectName || 'Tanpa Nama'} · Tahun Operasional 1 s.d. ${duration} (${baseYear + 1}–${baseYear + duration}) · Basis Perhitungan IDR`,
    duration + 3,
  );

  // Bagian A: Ringkasan Rata-rata & Tren Rasio Keuangan
  sb.addSectionTitle('A. RINGKASAN RATA-RATA & TREN RASIO KEUANGAN OPERASIONAL', 4);
  const secAHeader = sb.addRow(
    ['Indikator Rasio', 'Rata-Rata / Nilai', 'Konteks / Basis', 'Interpretasi'],
    { rowRole: 'tableHeader', heightPt: 26 },
  );
  sb.setCell(secAHeader, 1, styledStr('Rata-Rata / Nilai', { align: 'right' }), {
    rowRole: 'tableHeader',
  });

  const bestMarginStr = ratiosReport.summary.bestMarginYear
    ? `Thn ${ratiosReport.summary.bestMarginYear.yearIndex} (${ratiosReport.summary.bestMarginYear.calendarYear}): ${ratiosReport.summary.bestMarginYear.netMarginPct.toFixed(1).replace('.', ',')}%`
    : 'Belum tersedia';
  const trendVal = ratiosReport.summary.marginTrendDeltaPct;
  const trendStr =
    trendVal !== null
      ? `${trendVal >= 0 ? '+' : ''}${trendVal.toFixed(1).replace('.', ',')} poin (Thn 1 → ${duration})`
      : '-';

  const secARows: [string, StyledCellSpec, string, string][] = [
    [
      'Rata-rata EBITDA Margin',
      fmtPctOrDash(ratiosReport.summary.avgEbitdaMarginPct),
      'EBITDA / Total Pendapatan',
      'Mengukur marjin kas operasional sebelum penyusutan & pajak',
    ],
    [
      'Rata-rata EBIT Margin',
      fmtPctOrDash(ratiosReport.summary.avgEbitMarginPct),
      'EBIT / Total Pendapatan',
      'Mengukur profitabilitas operasi setelah beban penyusutan',
    ],
    [
      'Rata-rata Net Profit Margin',
      fmtPctOrDash(ratiosReport.summary.avgNetMarginPct),
      bestMarginStr,
      `Tren Net Margin: ${trendStr}`,
    ],
    [
      'Rata-rata Rasio Biaya Ops (BOPO)',
      fmtPctOrDash(ratiosReport.summary.avgOperatingRatioPct),
      'Total Biaya Ops / Pendapatan',
      'Semakin rendah menandakan efisiensi biaya operasional lebih baik',
    ],
    [
      'Rata-rata Return on Assets (ROA)',
      fmtPctOrDash(ratiosReport.summary.avgRoaPct),
      'Laba Bersih / Aset Bersih Rata-rata',
      'Efektivitas aset investasi menghasilkan laba bersih tahunan',
    ],
    [
      'Rata-rata ROIC',
      fmtPctOrDash(ratiosReport.summary.avgRoicPct),
      'NOPAT / Modal Terinvestasi Rata-rata',
      'Bandingkan dengan WACC untuk mengukur penciptaan nilai modal',
    ],
    [
      'Rata-rata Konversi Kas (OCF / EBITDA)',
      fmtPctOrDash(ratiosReport.summary.avgCashConversionPct),
      'Arus Kas Operasional / EBITDA',
      'Proporsi laba operasional yang terealisasi menjadi kas masuk',
    ],
  ];

  let lastSecARow = secAHeader;
  secARows.forEach(([label, valCell, ctx, desc], idx) => {
    lastSecARow = sb.addRow([styledStr(label, { bold: true }), valCell, ctx, desc], {
      rowRole: 'data',
      zebraIndex: idx,
      heightPt: 22,
    });
  });
  sb.applyOuterBoxBorder(secAHeader, 0, lastSecARow, 3, theme.accent);

  sb.addBlankRow(14);

  // Bagian B: Rincian Rasio Keuangan per Tahun (Live Formula Referensi ke Sheet 5)
  const totalCol = 2 + duration;
  sb.addSectionTitle('B. RINCIAN RASIO KEUANGAN PER TAHUN (REFERENSI LANGSUNG KE PROYEKSI ARUS KAS)', totalCol + 1);

  const tableHeader: CellInput[] = ['Komponen Basis & Rasio Keuangan', 'Rumus / Referensi Sheet'];
  for (let t = 1; t <= duration; t++) {
    tableHeader.push(`Thn ${t}\n(${baseYear + t})`);
  }
  tableHeader.push('Rata-Rata');
  const secBHeader = sb.addRow(tableHeader, {
    rowRole: 'tableHeader',
    defaultAlignFromCol: 2,
    heightPt: 30,
  });

  const yearStartCol = 2;
  const yearCols: number[] = [];
  for (let t = 1; t <= duration; t++) {
    yearCols.push(yearStartCol + (t - 1));
  }

  const addRefBaseRow = (
    label: string,
    formulaDesc: string,
    getCfRef: (t: number, localCol: number) => string,
    getVal: (r: (typeof ratiosReport.yearlyRatios)[number]) => number,
    zebraIndex: number,
    isBold = false,
  ): number => {
    const rowIdx = sb.nextRow;
    const cells: CellInput[] = [
      styledStr(label, { bold: isBold }),
      styledStr(formulaDesc, { role: 'ref' }),
    ];
    let sumVal = 0;
    ratiosReport.yearlyRatios.forEach((r, i) => {
      const c = yearStartCol + i;
      const val = getVal(r);
      sumVal += val;
      cells.push(fmlCell(getCfRef(r.yearIndex, c), val, FMT_IDR, { bold: isBold }));
    });
    const avgVal = ratiosReport.yearlyRatios.length > 0 ? sumVal / ratiosReport.yearlyRatios.length : 0;
    cells.push(
      fmlCell(
        `(${sumRangeFormula(rowIdx, yearStartCol, rowIdx, yearStartCol + duration - 1)})/${Math.max(1, duration)}`,
        avgVal,
        FMT_IDR,
        { bold: true },
      ),
    );
    return sb.addRow(cells, { rowRole: 'data', zebraIndex });
  };

  const revLocalRow = addRefBaseRow(
    'Pendapatan Kotor (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t) => ref(cfMeta.totalRevenueRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW),
    (r) => r.totalRevenue,
    0,
  );
  const opexLocalRow = addRefBaseRow(
    'Total Biaya Operasional (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t) => ref(cfMeta.totalOpexRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW),
    (r) => r.totalOpex,
    1,
  );
  const ebitdaLocalRow = addRefBaseRow(
    'EBITDA (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t) => ref(cfMeta.ebitdaRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW),
    (r) => r.ebitda,
    0,
    true,
  );
  const ebitLocalRow = addRefBaseRow(
    'EBIT (EBITDA − Penyusutan) (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t, c) =>
      `${ref(ebitdaLocalRow, c)}-${ref(cfMeta.depreciationRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW)}`,
    (r) => r.ebit,
    1,
  );
  const niLocalRow = addRefBaseRow(
    'Laba Bersih / Net Income (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t) => ref(cfMeta.netIncomeRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW),
    (r) => r.netIncome,
    0,
    true,
  );
  const ocfLocalRow = addRefBaseRow(
    'Arus Kas Operasional / OCF (Rp)',
    `Ref: ${SHEET_CASHFLOW}`,
    (t) => ref(cfMeta.operatingCfRow, cfMeta.yearStartCol + t, SHEET_CASHFLOW),
    (r) => r.operatingCashFlow,
    1,
  );

  // Basis Investasi Bruto Akumulasi (live formula)
  const cumGrossInvLocalRow = sb.nextRow;
  const cumGrossCells: CellInput[] = [
    'Akumulasi Investasi Bruto (Rp)',
    'Thn 0 + akumulasi CapEx s.d. tahun berjalan',
  ];
  let cumGrossSum = 0;
  ratiosReport.yearlyRatios.forEach((r, i) => {
    const c = yearStartCol + i;
    const cfCol = cfMeta.yearStartCol + r.yearIndex;
    const formula =
      i === 0
        ? `${ref(cfMeta.totalInvOutflowRow, cfMeta.yearStartCol, SHEET_CASHFLOW)}+${ref(cfMeta.totalInvOutflowRow, cfCol, SHEET_CASHFLOW)}`
        : `${ref(cumGrossInvLocalRow, c - 1)}+${ref(cfMeta.totalInvOutflowRow, cfCol, SHEET_CASHFLOW)}`;
    cumGrossSum += r.cumulativeGrossInvestment;
    cumGrossCells.push(fmlCell(formula, r.cumulativeGrossInvestment, FMT_IDR));
  });
  cumGrossCells.push(
    fmlCell(
      `(${sumRangeFormula(cumGrossInvLocalRow, yearStartCol, cumGrossInvLocalRow, yearStartCol + duration - 1)})/${Math.max(1, duration)}`,
      ratiosReport.yearlyRatios.length > 0 ? cumGrossSum / ratiosReport.yearlyRatios.length : 0,
      FMT_IDR,
      { bold: true },
    ),
  );
  sb.addRow(cumGrossCells, { rowRole: 'helper' });

  // Basis Modal Rata-rata (Net Capital Base untuk ROA & ROIC)
  const effCapLocalRow = sb.nextRow;
  const effCapCells: CellInput[] = [
    'Basis Modal Rata-rata / Net Capital Base (Rp)',
    'Rata-rata nilai buku investasi awal & akhir tahun',
  ];
  let effCapSum = 0;
  ratiosReport.yearlyRatios.forEach((r) => {
    effCapSum += r.avgNetCapitalBase;
    effCapCells.push(numCell(r.avgNetCapitalBase, FMT_IDR));
  });
  effCapCells.push(
    fmlCell(
      `(${sumRangeFormula(effCapLocalRow, yearStartCol, effCapLocalRow, yearStartCol + duration - 1)})/${Math.max(1, duration)}`,
      ratiosReport.yearlyRatios.length > 0 ? effCapSum / ratiosReport.yearlyRatios.length : 0,
      FMT_IDR,
      { bold: true },
    ),
  );
  sb.addRow(effCapCells, { rowRole: 'helper' });

  const taxRateRef = `${qSheet(SHEET_CASHFLOW)}!${cfMeta.taxRateParamCell}`;

  const addRatioFormulaRow = (
    label: string,
    formulaLabel: string,
    buildYearFormula: (c: number) => string,
    getVal: (r: (typeof ratiosReport.yearlyRatios)[number]) => number | null,
    avgVal: number | null,
    rowRole: RowApplyOptions['rowRole'],
    zebraIndex: number,
  ): number => {
    const rowIdx = sb.nextRow;
    const cells: CellInput[] = [
      styledStr(label, { bold: rowRole === 'subtotal' || rowRole === 'hero' }),
      styledStr(formulaLabel, { role: 'muted' }),
    ];
    ratiosReport.yearlyRatios.forEach((r, i) => {
      const c = yearStartCol + i;
      const val = getVal(r);
      const formula = buildYearFormula(c);
      if (val !== null && Number.isFinite(val)) {
        cells.push(fmlCell(formula, val / 100, FMT_PCT, { bold: rowRole === 'subtotal' || rowRole === 'hero' }));
      } else {
        cells.push(strFmlCell(formula, '-', { align: 'right', role: 'muted' }));
      }
    });
    const countExpr = `SUM(${yearCols.map((c) => `IF(${ref(rowIdx, c)}="-",0,1)`).join(',')})`;
    const sumExpr = `SUM(${yearCols.map((c) => `IF(${ref(rowIdx, c)}="-",0,${ref(rowIdx, c)})`).join(',')})`;
    const avgFormula = `IF(${countExpr}>0,(${sumExpr})/${countExpr},"-")`;
    if (avgVal !== null && Number.isFinite(avgVal)) {
      cells.push(fmlCell(avgFormula, avgVal / 100, FMT_PCT, { bold: true }));
    } else {
      cells.push(strFmlCell(avgFormula, '-', { align: 'right', role: 'muted' }));
    }
    return sb.addRow(cells, { rowRole, zebraIndex, heightPt: 22 });
  };

  const ebitdaMarginRow = addRatioFormulaRow(
    'EBITDA Margin (%)',
    'EBITDA / Total Pendapatan',
    (c) => `IF(${ref(revLocalRow, c)}>0.000001,${ref(ebitdaLocalRow, c)}/${ref(revLocalRow, c)},"-")`,
    (r) => r.ebitdaMarginPct,
    ratiosReport.summary.avgEbitdaMarginPct,
    'subtotal',
    0,
  );
  addRatioFormulaRow(
    'EBIT Margin (%)',
    'EBIT / Total Pendapatan',
    (c) => `IF(${ref(revLocalRow, c)}>0.000001,${ref(ebitLocalRow, c)}/${ref(revLocalRow, c)},"-")`,
    (r) => r.ebitMarginPct,
    ratiosReport.summary.avgEbitMarginPct,
    'data',
    1,
  );
  const netMarginRow = addRatioFormulaRow(
    'Net Profit Margin (%)',
    'Laba Bersih / Total Pendapatan',
    (c) => `IF(${ref(revLocalRow, c)}>0.000001,${ref(niLocalRow, c)}/${ref(revLocalRow, c)},"-")`,
    (r) => r.netMarginPct,
    ratiosReport.summary.avgNetMarginPct,
    'subtotal',
    0,
  );
  addRatioFormulaRow(
    'Rasio Biaya Operasional (BOPO)',
    'Total Biaya Ops / Total Pendapatan',
    (c) => `IF(${ref(revLocalRow, c)}>0.000001,${ref(opexLocalRow, c)}/${ref(revLocalRow, c)},"-")`,
    (r) => r.operatingRatioPct,
    ratiosReport.summary.avgOperatingRatioPct,
    'data',
    1,
  );
  addRatioFormulaRow(
    'Return on Assets / ROA (%)',
    'Laba Bersih / Net Capital Base',
    (c) => `IF(${ref(effCapLocalRow, c)}>0.000001,${ref(niLocalRow, c)}/${ref(effCapLocalRow, c)},"-")`,
    (r) => r.roaPct,
    ratiosReport.summary.avgRoaPct,
    'data',
    0,
  );
  addRatioFormulaRow(
    'Return on Invested Capital / ROIC (%)',
    'EBIT×(1 − Pajak) / Net Capital Base',
    (c) =>
      `IF(${ref(effCapLocalRow, c)}>0.000001,(${ref(ebitLocalRow, c)}*(1-${taxRateRef}))/${ref(effCapLocalRow, c)},"-")`,
    (r) => r.roicPct,
    ratiosReport.summary.avgRoicPct,
    'subtotal',
    1,
  );
  addRatioFormulaRow(
    'Return atas CapEx (%)',
    'Laba Bersih / Investasi Bruto Akumulasi',
    (c) =>
      `IF(${ref(cumGrossInvLocalRow, c)}>0.000001,${ref(niLocalRow, c)}/${ref(cumGrossInvLocalRow, c)},"-")`,
    (r) => r.capexReturnPct,
    ratiosReport.summary.avgCapexReturnPct,
    'data',
    0,
  );
  const lastRatioRow = addRatioFormulaRow(
    'Konversi Kas / Cash Conversion (%)',
    'OCF / EBITDA (jika EBITDA > 0)',
    (c) =>
      `IF(${ref(ebitdaLocalRow, c)}>0.000001,${ref(ocfLocalRow, c)}/${ref(ebitdaLocalRow, c)},"-")`,
    (r) => r.cashConversionPct,
    ratiosReport.summary.avgCashConversionPct,
    'hero',
    1,
  );

  sb.applyOuterBoxBorder(secBHeader, 0, lastRatioRow, totalCol, theme.accent);
  sb.addDataBar(ebitdaMarginRow, yearStartCol, ebitdaMarginRow, yearStartCol + duration - 1);
  sb.addDataBar(netMarginRow, yearStartCol, netMarginRow, yearStartCol + duration - 1);

  const minColWidths: number[] = [38, 36];
  for (let t = 1; t <= duration; t++) minColWidths.push(18);
  minColWidths.push(20);

  return sb.finalize(minColWidths, { xSplit: 2, ySplit: 0 }, true, {
    printTitlesRow: '1:2',
    printTitlesColumn: 'A:B',
  });
}

function toIdrOperatingItem(
  item: OperatingLineItem,
  general: ProjectState['general'],
): OperatingLineItem {
  const code = normalizeCurrencyCode(item.currency);
  if (code === 'IDR') return item;
  const mult = resolveCurrencyRateToIdr(code, general);
  return {
    ...item,
    currency: 'IDR',
    name: `${item.name || 'Item'} (${code} @ Rp ${mult.toLocaleString('id-ID')})`,
    unitPrice: item.unitPrice !== undefined ? Math.round(item.unitPrice * mult) : undefined,
    yearlyValues: item.yearlyValues.map((v) => (Number.isFinite(v) ? v * mult : 0)),
  };
}

function toIdrInvestmentItem(
  item: InvestmentItem,
  general: ProjectState['general'],
): InvestmentItem {
  const code = normalizeCurrencyCode(item.currency);
  if (code === 'IDR') return item;
  const mult = resolveCurrencyRateToIdr(code, general);
  return {
    ...item,
    currency: 'IDR',
    name: `${item.name || 'Investasi'} (${code} @ Rp ${mult.toLocaleString('id-ID')})`,
    unitPrice: item.unitPrice !== undefined ? Math.round(item.unitPrice * mult) : undefined,
    upfrontAmount: item.upfrontAmount * mult,
    stagedAmounts: item.stagedAmounts.map((v) => (Number.isFinite(v) ? v * mult : 0)),
    salvageValue: item.salvageValue * mult,
  };
}

export function buildFeasibilityExcelWorkbook(
  state: ProjectState,
  result: FeasibilityResult,
): ExcelJS.Workbook {
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const idrState: ProjectState = {
    ...state,
    revenues: state.revenues.map((r) => toIdrOperatingItem(r, state.general)),
    investments: state.investments.map((inv) => toIdrInvestmentItem(inv, state.general)),
    opex: state.opex.map((o) => toIdrOperatingItem(o, state.general)),
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Feasibility Study Calculator';
  wb.created = new Date();
  wb.modified = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  // Pre-create worksheets in exact reading order 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7
  wb.addWorksheet(SHEET_SUMMARY);
  wb.addWorksheet(SHEET_REVENUE);
  wb.addWorksheet(SHEET_INVESTMENT);
  wb.addWorksheet(SHEET_OPEX);
  wb.addWorksheet(SHEET_CASHFLOW);
  wb.addWorksheet(SHEET_SCENARIO);
  wb.addWorksheet(SHEET_RATIOS);

  const revMeta = buildOperatingScheduleSheet({
    wb,
    sheetName: SHEET_REVENUE,
    theme: THEMES.revenue,
    bannerTitle: 'KERTAS KERJA RINCIAN PENDAPATAN PROYEK',
    bannerSubtitle: `Proyek: ${idrState.general.projectName || 'Tanpa Nama'} · Proyeksi Pendapatan Tahun 1 s.d. Tahun ${duration} (${baseYear + 1}–${baseYear + duration})`,
    sectionATitle: 'A. Daftar Sumber Pendapatan, Harga Satuan & Mode Eskalasi',
    sectionBTitle: 'B. Kertas Kerja Proyeksi Pendapatan per Tahun (Dengan Rumus Eskalasi)',
    itemNoun: 'Sumber Pendapatan',
    unitPriceHeader: 'Harga Jual Satuan (Rp)',
    totalLabel: 'TOTAL PENDAPATAN KOTOR PER TAHUN',
    items: idrState.revenues,
    duration,
    baseYear,
  });

  const invMeta = buildInvestmentSheet(wb, idrState, result);

  const opexMeta = buildOperatingScheduleSheet({
    wb,
    sheetName: SHEET_OPEX,
    theme: THEMES.opex,
    bannerTitle: 'KERTAS KERJA RINCIAN BIAYA OPERASIONAL (OPEX)',
    bannerSubtitle: `Proyek: ${idrState.general.projectName || 'Tanpa Nama'} · Proyeksi Biaya Operasional Tahun 1 s.d. Tahun ${duration} (${baseYear + 1}–${baseYear + duration})`,
    sectionATitle: 'A. Daftar Biaya Operasional, Biaya Satuan & Mode Eskalasi',
    sectionBTitle: 'B. Kertas Kerja Proyeksi Biaya Operasional per Tahun',
    itemNoun: 'Biaya Operasional',
    unitPriceHeader: 'Biaya Satuan (Rp)',
    totalLabel: 'TOTAL BIAYA OPERASIONAL PER TAHUN',
    items: idrState.opex,
    duration,
    baseYear,
    revenueTotalRow: {
      sheetName: SHEET_REVENUE,
      row: revMeta.totalRow,
      startCol: revMeta.yearStartCol,
    },
    revenueSharing: {
      enabled: Boolean(idrState.general.enableRevenueSharing),
      ratePct: idrState.general.revenueSharingRate ?? 0,
      yearlyAmounts: result.cashFlows.slice(1).map((cf) => cf.revenueSharing),
    },
  });

  const cfMeta = buildCashFlowSheet({
    wb,
    state: idrState,
    result,
    revMeta,
    opexMeta,
    invMeta,
  });

  buildSummarySheet({
    wb,
    state: idrState,
    result,
    cfMeta,
    invMeta,
  });

  buildScenarioAndSensitivitySheet({
    wb,
    origState: state,
    idrState,
    result,
    cfMeta,
  });

  buildFinancialRatiosSheet({
    wb,
    state: idrState,
    result,
    cfMeta,
  });

  return wb;
}
