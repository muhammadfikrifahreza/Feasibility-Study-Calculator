import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFeasibility,
  calculateSensitivityResult,
  computeEscalatedSeries,
  computeIrr,
  computeItemDepreciation,
  computePaybackPeriod,
  validateProjectState,
} from './feasibilityEngine';
import { createSampleProjectState } from './sampleData';
import {
  computeBreakEvenAndSwitching,
  computeSensitivityMatrix2D,
  computeTornadoAnalysis,
} from './advancedAnalysis';
import type { OperatingLineItem, ProjectState } from '../types/feasibility';

test('computeEscalatedSeries handles fixed, custom, none, and avoids double escalation', () => {
  const baseItem: OperatingLineItem = {
    id: 'r1',
    name: 'Test',
    yearlyValues: [100, 100, 100],
    hasManualPerYearEdits: false,
    applyEscalationToManual: false,
    escalationMode: 'fixed',
    fixedEscalationRate: 10,
    customEscalationRates: [0, 10, 20],
  };

  assert.deepEqual(
    computeEscalatedSeries(baseItem, 3).map((n) => Number(n.toFixed(4))),
    [100, 110, 121],
  );

  assert.deepEqual(
    computeEscalatedSeries({ ...baseItem, escalationMode: 'custom' }, 3).map((n) =>
      Number(n.toFixed(4)),
    ),
    [100, 110, 132],
  );

  assert.deepEqual(
    computeEscalatedSeries({ ...baseItem, escalationMode: 'none' }, 3),
    [100, 100, 100],
  );

  // Manual edits with applyEscalationToManual = false must NOT double-escalate
  const manualNoDouble: OperatingLineItem = {
    ...baseItem,
    yearlyValues: [100, 130, 160],
    hasManualPerYearEdits: true,
    applyEscalationToManual: false,
  };
  assert.deepEqual(computeEscalatedSeries(manualNoDouble, 3), [100, 130, 160]);

  // Manual edits with applyEscalationToManual = true applies escalation factor
  const manualWithEsc: OperatingLineItem = {
    ...manualNoDouble,
    applyEscalationToManual: true,
  };
  assert.deepEqual(
    computeEscalatedSeries(manualWithEsc, 3).map((n) => Number(n.toFixed(4))),
    [100, 143, 193.6],
  );
});

test('computeItemDepreciation computes straight-line upfront and staged depreciation accurately', () => {
  const upfront = computeItemDepreciation(
    {
      id: 'i1',
      name: 'Mesin',
      timingMode: 'upfront',
      upfrontAmount: 500,
      stagedAmounts: [500, 0, 0, 0],
      isDepreciable: true,
      usefulLife: 3,
      salvageValue: 50,
    },
    3,
  );
  assert.deepEqual(upfront.investmentOutflowByYear, [500, 0, 0, 0]);
  assert.deepEqual(upfront.depreciationByYear, [0, 150, 150, 150]);
  assert.equal(upfront.totalSalvageAtEnd, 50);

  const staged = computeItemDepreciation(
    {
      id: 'i2',
      name: 'Bangunan',
      timingMode: 'staged',
      upfrontAmount: 0,
      stagedAmounts: [200, 100, 0, 0],
      isDepreciable: true,
      usefulLife: 2,
      salvageValue: 0,
    },
    3,
  );
  assert.deepEqual(staged.investmentOutflowByYear, [200, 100, 0, 0]);
  // Year 0 tranche (200) depreciates Year 1 & 2 (100/yr). Year 1 tranche (100) depreciates Year 2 & 3 (50/yr).
  assert.deepEqual(staged.depreciationByYear, [0, 100, 150, 50]);
});

test('computeIrr handles standard cash flows, all-positive, and all-negative edge cases', () => {
  // CF = [-1000, 500, 500, 500] -> IRR ~ 23.375%
  const irr1 = computeIrr([-1000, 500, 500, 500], 10);
  assert.equal(irr1.status, 'found');
  assert.ok(irr1.value !== null && Math.abs(irr1.value - 23.375) < 0.05);

  const allPos = computeIrr([100, 200, 300], 10);
  assert.equal(allPos.value, null);
  assert.equal(allPos.status, 'no_sign_change');

  const allNeg = computeIrr([-100, -200, -300], 10);
  assert.equal(allNeg.value, null);
  assert.equal(allNeg.status, 'no_sign_change');
});

test('computePaybackPeriod interpolates years and months accurately', () => {
  // Year 0: -100, Year 1: -60, Year 2: +20 => crosses 0 in Year 2 at 60/80 = 0.75 => 1 tahun 9 bulan
  const pb = computePaybackPeriod([-100, -60, 20, 100], 3);
  assert.equal(pb.achieved, true);
  assert.equal(pb.years, 1);
  assert.equal(pb.months, 9);
  assert.equal(pb.formatted, '1 tahun 9 bulan');

  const never = computePaybackPeriod([-100, -80, -50], 2);
  assert.equal(never.achieved, false);
});

test('calculateFeasibility evaluates tax, loss carry-forward, terminal inflows, NPV, and PI', () => {
  const base: ProjectState = {
    general: {
      projectName: 'Uji Pajak & Modal Kerja',
      duration: 2,
      baseYear: 2026,
      discountRate: 10,
      taxRate: 20,
      enableLossCarryForward: true,
      initialWorkingCapital: 100,
      returnWorkingCapital: true,
    },
    revenues: [
      {
        id: 'r1',
        name: 'Sales',
        yearlyValues: [100, 300],
        hasManualPerYearEdits: true,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0],
      },
    ],
    investments: [
      {
        id: 'i1',
        name: 'Asset',
        timingMode: 'upfront',
        upfrontAmount: 200,
        stagedAmounts: [200, 0, 0],
        isDepreciable: true,
        usefulLife: 2,
        salvageValue: 20,
      },
    ],
    opex: [
      {
        id: 'o1',
        name: 'Opex',
        yearlyValues: [60, 60],
        hasManualPerYearEdits: true,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0],
      },
    ],
  };

  // Dep = (200 - 20) / 2 = 90/yr
  // Year 0: inv = 200 + 100 = 300 -> CF0 = -300
  // Year 1: Rev=100, Opex=60, EBITDA=40, Dep=90, EBT=-50 -> Tax=0, carriedLoss=50 -> CF1 = 100-60-0 = 40
  // Year 2: Rev=300, Opex=60, EBITDA=240, Dep=90, EBT=150 -> Taxable = 150-50 = 100 -> Tax=20
  //         Terminal = 20 (salvage) + 100 (WC return) = 120 -> CF2 = 300-60-20+120 = 340
  const withCarry = calculateFeasibility(base);
  assert.equal(withCarry.cashFlows[0].netCashFlow, -300);
  assert.equal(withCarry.cashFlows[1].tax, 0);
  assert.equal(withCarry.cashFlows[1].netCashFlow, 40);
  assert.equal(withCarry.cashFlows[2].taxableIncome, 100);
  assert.equal(withCarry.cashFlows[2].tax, 20);
  assert.equal(withCarry.cashFlows[2].netCashFlow, 340);

  // Check NPV = -300 + 40/1.1 + 340/1.21
  const expectedNpv = -300 + 40 / 1.1 + 340 / 1.21;
  assert.ok(Math.abs(withCarry.npv - expectedNpv) < 1e-6);

  // PI = (40/1.1 + 340/1.21) / 300
  const expectedPi = (40 / 1.1 + 340 / 1.21) / 300;
  assert.ok(withCarry.pi !== null && Math.abs(withCarry.pi - expectedPi) < 1e-6);

  // Without loss carry forward: Year 2 taxable = 150 -> tax = 30
  const noCarry = calculateFeasibility({
    ...base,
    general: { ...base.general, enableLossCarryForward: false },
  });
  assert.equal(noCarry.cashFlows[2].taxableIncome, 150);
  assert.equal(noCarry.cashFlows[2].tax, 30);
});

test('1-year duration project & sample data compute cleanly without NaN', () => {
  const sample = createSampleProjectState();
  const sampleRes = calculateFeasibility(sample);
  assert.equal(sampleRes.cashFlows.length, 6);
  assert.equal(sampleRes.overallFeasible, true);
  assert.ok(sampleRes.npv > 0);
  assert.ok(sampleRes.irr.value !== null && sampleRes.irr.value > sample.general.discountRate);
  assert.ok(sampleRes.pi !== null && sampleRes.pi > 1);

  const sensDown = calculateSensitivityResult(sample, -30, 30);
  assert.ok(sensDown.npv < sampleRes.npv);

  // 1-year edge case
  const oneYear: ProjectState = {
    ...sample,
    general: { ...sample.general, duration: 1 },
  };
  const oneYearRes = calculateFeasibility(oneYear);
  assert.equal(oneYearRes.cashFlows.length, 2);
  assert.ok(Number.isFinite(oneYearRes.npv));

  const validation = validateProjectState(sample);
  assert.equal(validation.hasErrors, false);
});

import { calculateScenarioComparison } from './feasibilityEngine';
import { duplicateSavedProject, normalizeProjectState } from './projectStorage';

test('calculateScenarioComparison orders Pesimis, Moderat, Optimis NPVs correctly', () => {
  const sample = createSampleProjectState();
  const scenarios = calculateScenarioComparison(sample);
  assert.equal(scenarios.length, 3);
  const [pess, mod, opt] = scenarios;
  assert.equal(pess.config.key, 'pessimistic');
  assert.equal(mod.config.key, 'moderate');
  assert.equal(opt.config.key, 'optimistic');
  assert.ok(pess.result.npv < mod.result.npv);
  assert.ok(mod.result.npv < opt.result.npv);
});

test('normalizeProjectState and duplicateSavedProject preserve backward compatibility', () => {
  const sample = createSampleProjectState();
  const withoutNotes: ProjectState = {
    general: sample.general,
    revenues: sample.revenues,
    investments: sample.investments,
    opex: sample.opex,
  };
  const normalized = normalizeProjectState(withoutNotes);
  assert.ok(normalized.notes);
  assert.equal(normalized.notes.businessAssumptions, '');
  assert.deepEqual(normalized.notes.risks, []);

  const dup = duplicateSavedProject({
    id: 'orig-1',
    updatedAt: '2026-01-01T00:00:00.000Z',
    state: sample,
  });
  assert.notEqual(dup.id, 'orig-1');
  assert.ok(dup.state.general.projectName.includes('(Salinan)'));
  assert.equal(dup.state.notes?.risks.length, sample.notes?.risks.length);
});

import { buildPdfDocument } from './exportUtils';
import { resizeNumberArray } from './feasibilityEngine';

test('buildPdfDocument generates multi-page PDF with charts and non-wrapping cash flow chunks', () => {
  const sample = createSampleProjectState();
  const res = calculateFeasibility(sample);
  const doc = buildPdfDocument(sample, res);
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const header = new TextDecoder().decode(bytes.slice(0, 5));
  assert.equal(header, '%PDF-');
  assert.ok(bytes.byteLength > 4000);
  // Page 1: Summary & Scenarios, Page 2: Charts, Page 3: Itemized Breakdown, Page 4+: Cash Flow Table
  assert.ok(doc.getNumberOfPages() >= 4);
  const allPdfContent = (doc.internal.pages ?? []).flat().join('\n');
  assert.ok(allPdfContent.includes('Investasi: Mesin Roasting'));
  assert.ok(allPdfContent.includes('Investasi: Modal Kerja Awal'));
  assert.ok(allPdfContent.includes('Thn 0:'));
  assert.ok(allPdfContent.includes('Thn 1:'));

  // 12-year project chunks year columns into multiple tables so numbers never wrap downward
  const longProject: ProjectState = {
    ...sample,
    general: { ...sample.general, duration: 12 },
    revenues: sample.revenues.map((r) => ({
      ...r,
      yearlyValues: resizeNumberArray(r.yearlyValues, 12, r.yearlyValues[0] ?? 0),
      customEscalationRates: resizeNumberArray(r.customEscalationRates, 12, r.fixedEscalationRate),
    })),
    opex: sample.opex.map((o) => ({
      ...o,
      yearlyValues: resizeNumberArray(o.yearlyValues, 12, o.yearlyValues[0] ?? 0),
      customEscalationRates: resizeNumberArray(o.customEscalationRates, 12, o.fixedEscalationRate),
    })),
  };
  const longRes = calculateFeasibility(longProject);
  const longDoc = buildPdfDocument(longProject, longRes);
  assert.ok(longDoc.getNumberOfPages() >= 5);
});

test('revenue sharing calculates percentage of total gross revenue, reduces tax & NPV, and validates bounds', () => {
  const sample = createSampleProjectState();
  const baseRes = calculateFeasibility(sample);
  assert.equal(baseRes.totalRevenueSharingNominal, 0);
  assert.equal(baseRes.cashFlows[1].revenueSharing, 0);

  const withRevShare: ProjectState = {
    ...sample,
    general: {
      ...sample.general,
      enableRevenueSharing: true,
      revenueSharingRate: 10,
    },
  };
  const rsRes = calculateFeasibility(withRevShare);

  // Year 0 has 0 revenue -> 0 revenue sharing
  assert.equal(rsRes.cashFlows[0].revenueSharing, 0);
  // Year 1 total gross revenue = 1,330,000,000 -> 10% = 133,000,000
  assert.equal(rsRes.cashFlows[1].revenueSharing, rsRes.cashFlows[1].totalRevenue * 0.1);
  assert.equal(
    rsRes.cashFlows[1].totalOpex,
    baseRes.cashFlows[1].totalOpex + rsRes.cashFlows[1].revenueSharing,
  );
  assert.ok(Math.abs(rsRes.totalRevenueSharingNominal - rsRes.totalRevenueNominal * 0.1) < 1e-4);
  // Tax is lower because revenue sharing reduces taxable income
  assert.ok(rsRes.cashFlows[1].tax < baseRes.cashFlows[1].tax);
  assert.ok(rsRes.npv < baseRes.npv);

  // Sensitivity scales revenue sharing proportionally with gross revenue
  const sensUp = calculateSensitivityResult(withRevShare, 20, 0);
  const resUp = calculateFeasibility(withRevShare, { revenueMultiplier: 1.2 });
  assert.equal(sensUp.npv, resUp.npv);
  assert.ok(Math.abs(resUp.cashFlows[1].revenueSharing - rsRes.cashFlows[1].revenueSharing * 1.2) < 1e-4);

  // Validation rejects out-of-range percentage
  const invalidNeg = validateProjectState({
    ...withRevShare,
    general: { ...withRevShare.general, revenueSharingRate: -5 },
  });
  assert.equal(invalidNeg.hasErrors, true);
  assert.ok(invalidNeg.general.revenueSharingRate);

  const invalidOver = validateProjectState({
    ...withRevShare,
    general: { ...withRevShare.general, revenueSharingRate: 120 },
  });
  assert.equal(invalidOver.hasErrors, true);
  assert.ok(invalidOver.general.revenueSharingRate);

  // PDF builds cleanly with revenue sharing enabled
  const rsDoc = buildPdfDocument(withRevShare, rsRes);
  assert.ok(rsDoc.getNumberOfPages() >= 4);
});

import { mapExtractedPayloadToProjectState } from './aiDocumentMapper';

test('mapExtractedPayloadToProjectState sanitizes bounds, staged CapEx, and avoids double escalation', () => {
  const mapped = mapExtractedPayloadToProjectState(
    {
      summary: 'Berhasil membaca RAB Kafe.',
      warnings: ['Tarif pajak diasumsikan 22%.', ''],
      general: {
        projectName: 'Kafe Nusantara',
        duration: 4,
        baseYear: 2027,
        discountRate: 14,
        taxRate: 22,
        initialWorkingCapital: -50_000_000,
        returnWorkingCapital: true,
        enableRevenueSharing: true,
        revenueSharingRate: 150, // out of bounds -> clamped to 100
      },
      revenues: [
        {
          name: 'Penjualan Kopi',
          yearlyValues: [500_000_000, 600_000_000, 720_000_000, 800_000_000],
          escalationMode: 'fixed',
          fixedEscalationRate: 10,
        },
        {
          name: 'Katering',
          yearlyValues: [100_000_000],
          escalationMode: 'fixed',
          fixedEscalationRate: 5,
        },
      ],
      investments: [
        {
          name: 'Renovasi Bertahap',
          stagedAmounts: [200_000_000, 100_000_000],
          isDepreciable: true,
          usefulLife: 4,
        },
      ],
      opex: [
        {
          name: 'Bahan Baku',
          yearlyValues: [200_000_000],
          escalationMode: 'fixed',
          fixedEscalationRate: 4,
        },
      ],
      notes: {
        businessAssumptions: 'Buka 7 hari seminggu',
        targetMarket: 'Pekerja kantor',
        risks: [{ risk: 'Harga sewa naik', level: 'High', mitigation: 'Kontrak 4 tahun' }],
      },
    },
    'rab_kafe.xlsx',
  );

  assert.equal(mapped.projectState.general.projectName, 'Kafe Nusantara');
  assert.equal(mapped.projectState.general.duration, 4);
  assert.equal(mapped.projectState.general.initialWorkingCapital, 0);
  assert.equal(mapped.projectState.general.revenueSharingRate, 100);
  assert.equal(mapped.warnings.length, 1);

  // Explicit multi-year revenue keeps values without compounding escalation again
  assert.equal(mapped.projectState.revenues[0].hasManualPerYearEdits, true);
  assert.equal(mapped.projectState.revenues[0].applyEscalationToManual, false);
  assert.equal(mapped.projectState.revenues[0].yearlyValues.length, 4);

  // Single-year revenue with fixed escalation preserves fixed mode
  assert.equal(mapped.projectState.revenues[1].hasManualPerYearEdits, false);
  assert.equal(mapped.projectState.revenues[1].escalationMode, 'fixed');
  assert.equal(mapped.projectState.revenues[1].yearlyValues.length, 4);

  // Staged investment resized to duration + 1 (Years 0..4)
  assert.equal(mapped.projectState.investments[0].timingMode, 'staged');
  assert.equal(mapped.projectState.investments[0].stagedAmounts.length, 5);
  assert.equal(mapped.projectState.investments[0].stagedAmounts[1], 100_000_000);

  // Risk level normalized from 'High' -> 'Tinggi'
  assert.equal(mapped.projectState.notes?.risks[0].level, 'Tinggi');

  // Mapped ProjectState passes feasibility engine & validation cleanly
  const validation = validateProjectState(mapped.projectState);
  assert.equal(validation.hasErrors, false);
  const res = calculateFeasibility(mapped.projectState);
  assert.equal(res.cashFlows.length, 5);
});

import * as XLSX from 'xlsx';
import { buildFeasibilityExcelWorkbook } from './excelWorkbookBuilder';
import { createAlternativeSampleProjectState } from './sampleData';

type ExcelVal = number | string | boolean;

function createWorkbookEvaluator(wb: XLSX.WorkBook) {
  const cache = new Map<string, ExcelVal>();
  const visiting = new Set<string>();

  const evalCell = (sheetName: string, r: number, c: number): ExcelVal => {
    const addr = XLSX.utils.encode_cell({ r, c });
    const key = `${sheetName}!${addr}`;
    if (cache.has(key)) return cache.get(key)!;
    if (visiting.has(key)) throw new Error(`Circular reference at ${key}`);
    const ws = wb.Sheets[sheetName];
    if (!ws) throw new Error(`Missing sheet ${sheetName} (referenced from ${key})`);
    const cell = ws[addr] as XLSX.CellObject | undefined;
    if (!cell) return 0;
    if (!cell.f) {
      return cell.v as ExcelVal;
    }
    visiting.add(key);
    const val = evalFormula(cell.f, sheetName);
    visiting.delete(key);
    cache.set(key, val);
    return val;
  };

  const toNum = (v: ExcelVal): number => {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const parseRef = (token: string, curSheet: string): { sheet: string; r: number; c: number } => {
    const excl = token.lastIndexOf('!');
    let sheet = curSheet;
    let cellPart = token;
    if (excl !== -1) {
      sheet = token.slice(0, excl).replace(/^'|'$/g, '').replace(/''/g, "'");
      cellPart = token.slice(excl + 1);
    }
    const decoded = XLSX.utils.decode_cell(cellPart.replace(/\$/g, ''));
    return { sheet, r: decoded.r, c: decoded.c };
  };

  const evalRange = (token: string, curSheet: string): ExcelVal[] => {
    const excl = token.lastIndexOf('!');
    let sheet = curSheet;
    let rangePart = token;
    if (excl !== -1) {
      sheet = token.slice(0, excl).replace(/^'|'$/g, '').replace(/''/g, "'");
      rangePart = token.slice(excl + 1);
    }
    const [s, e] = rangePart.split(':');
    const ds = XLSX.utils.decode_cell(s.replace(/\$/g, ''));
    const de = XLSX.utils.decode_cell(e.replace(/\$/g, ''));
    const out: ExcelVal[] = [];
    for (let r = ds.r; r <= de.r; r++) {
      for (let c = ds.c; c <= de.c; c++) {
        out.push(evalCell(sheet, r, c));
      }
    }
    return out;
  };

  const splitTopArgs = (s: string): string[] => {
    const args: string[] = [];
    let depth = 0;
    let inStr = false;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') {
        if (inStr && s[i + 1] === '"') {
          i++;
        } else {
          inStr = !inStr;
        }
      } else if (!inStr) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) {
          args.push(s.slice(start, i));
          start = i + 1;
        }
      }
    }
    args.push(s.slice(start));
    return args.map((a) => a.trim());
  };

  const evalFormula = (raw: string, curSheet: string): ExcelVal => {
    const expr = raw.trim();

    // Tokenize formula respecting strings and quoted sheet names
    const findTopOp = (ops: string[], rightToLeft = false): { idx: number; op: string } | null => {
      let depth = 0;
      let inStr = false;
      let inQuoteSheet = false;
      const scanIndices: number[] = [];
      for (let i = 0; i < expr.length; i++) {
        scanIndices.push(rightToLeft ? expr.length - 1 - i : i);
      }

      // Compute balanced paren/string state forward first
      const validAt = new Array<boolean>(expr.length).fill(false);
      for (let i = 0; i < expr.length; i++) {
        const ch = expr[i];
        if (inStr) {
          if (ch === '"') {
            if (expr[i + 1] === '"') i++;
            else inStr = false;
          }
          continue;
        }
        if (inQuoteSheet) {
          if (ch === "'") {
            if (expr[i + 1] === "'") i++;
            else inQuoteSheet = false;
          }
          continue;
        }
        if (ch === '"') {
          inStr = true;
          continue;
        }
        if (ch === "'") {
          inQuoteSheet = true;
          continue;
        }
        if (ch === '(') {
          depth++;
          continue;
        }
        if (ch === ')') {
          depth--;
          continue;
        }
        if (depth === 0) validAt[i] = true;
      }

      const sortedOps = [...ops].sort((a, b) => b.length - a.length);
      for (const i of scanIndices) {
        if (!validAt[i]) continue;
        for (const op of sortedOps) {
          if (expr.slice(i, i + op.length) === op) {
            if (
              op.length === 1 &&
              (op === '=' || op === '>' || op === '<') &&
              i > 0 &&
              (expr[i - 1] === '<' || expr[i - 1] === '>')
            ) {
              continue;
            }
            if (
              op.length === 1 &&
              op === '<' &&
              (expr[i + 1] === '>' || expr[i + 1] === '=')
            ) {
              continue;
            }
            if (op.length === 1 && op === '>' && expr[i + 1] === '=') {
              continue;
            }
            // Skip unary + or - at start or immediately after another operator
            if ((op === '+' || op === '-') && i === 0) continue;
            if (op === '+' || op === '-') {
              let p = i - 1;
              while (p >= 0 && expr[p] === ' ') p--;
              if (p < 0 || '+-*/^&(<>=,'.includes(expr[p])) continue;
            }
            return { idx: i, op };
          }
        }
      }
      return null;
    };

    // Comparison operators (lowest precedence)
    const cmp = findTopOp(['<>', '<=', '>=', '=', '<', '>'], true);
    if (cmp) {
      const l = evalFormula(expr.slice(0, cmp.idx), curSheet);
      const r = evalFormula(expr.slice(cmp.idx + cmp.op.length), curSheet);
      if (cmp.op === '=') return l === r;
      if (cmp.op === '<>') return l !== r;
      const ln = toNum(l);
      const rn = toNum(r);
      if (cmp.op === '<') return ln < rn;
      if (cmp.op === '<=') return ln <= rn;
      if (cmp.op === '>') return ln > rn;
      if (cmp.op === '>=') return ln >= rn;
    }

    // String concatenation &
    const amp = findTopOp(['&'], true);
    if (amp) {
      const l = evalFormula(expr.slice(0, amp.idx), curSheet);
      const r = evalFormula(expr.slice(amp.idx + 1), curSheet);
      return `${l}${r}`;
    }

    // + / -
    const addSub = findTopOp(['+', '-'], true);
    if (addSub) {
      const l = toNum(evalFormula(expr.slice(0, addSub.idx), curSheet));
      const r = toNum(evalFormula(expr.slice(addSub.idx + 1), curSheet));
      return addSub.op === '+' ? l + r : l - r;
    }

    // * /
    const mulDiv = findTopOp(['*', '/'], true);
    if (mulDiv) {
      const l = toNum(evalFormula(expr.slice(0, mulDiv.idx), curSheet));
      const r = toNum(evalFormula(expr.slice(mulDiv.idx + 1), curSheet));
      if (mulDiv.op === '/') {
        if (r === 0) throw new Error(`#DIV/0! in ${curSheet}: ${expr}`);
        return l / r;
      }
      return l * r;
    }

    // ^
    const powOp = findTopOp(['^'], true);
    if (powOp) {
      const l = toNum(evalFormula(expr.slice(0, powOp.idx), curSheet));
      const r = toNum(evalFormula(expr.slice(powOp.idx + 1), curSheet));
      return Math.pow(l, r);
    }

    // Unary minus / plus
    if (expr.startsWith('-')) {
      return -toNum(evalFormula(expr.slice(1), curSheet));
    }
    if (expr.startsWith('+')) {
      return toNum(evalFormula(expr.slice(1), curSheet));
    }

    // String literal
    if (expr.startsWith('"') && expr.endsWith('"')) {
      return expr.slice(1, -1).replace(/""/g, '"');
    }

    // Parenthesized group
    if (expr.startsWith('(') && expr.endsWith(')')) {
      let depth = 0;
      let wrapsAll = true;
      let inStr = false;
      for (let i = 0; i < expr.length; i++) {
        const ch = expr[i];
        if (ch === '"') inStr = !inStr;
        if (!inStr) {
          if (ch === '(') depth++;
          else if (ch === ')') depth--;
          if (depth === 0 && i < expr.length - 1) {
            wrapsAll = false;
            break;
          }
        }
      }
      if (wrapsAll) return evalFormula(expr.slice(1, -1), curSheet);
    }

    // Function call
    const fnMatch = /^([A-Z_][A-Z0-9_]*)\(([\s\S]*)\)$/i.exec(expr);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const argsRaw = splitTopArgs(fnMatch[2]);

      if (fn === 'IF') {
        const cond = evalFormula(argsRaw[0], curSheet);
        return cond ? evalFormula(argsRaw[1], curSheet) : evalFormula(argsRaw[2], curSheet);
      }
      if (fn === 'IFERROR') {
        try {
          const val = evalFormula(argsRaw[0], curSheet);
          if (typeof val === 'number' && !Number.isFinite(val)) {
            return evalFormula(argsRaw[1], curSheet);
          }
          return val;
        } catch {
          return evalFormula(argsRaw[1], curSheet);
        }
      }
      if (fn === 'AND') {
        return argsRaw.every((a) => Boolean(evalFormula(a, curSheet)));
      }
      if (fn === 'OR') {
        return argsRaw.some((a) => Boolean(evalFormula(a, curSheet)));
      }
      if (fn === 'ABS') return Math.abs(toNum(evalFormula(argsRaw[0], curSheet)));
      if (fn === 'INT') return Math.floor(toNum(evalFormula(argsRaw[0], curSheet)));
      if (fn === 'ROUND') {
        const val = toNum(evalFormula(argsRaw[0], curSheet));
        const digits = toNum(evalFormula(argsRaw[1], curSheet));
        const factor = Math.pow(10, digits);
        return Math.round(val * factor) / factor;
      }
      if (fn === 'SUM' || fn === 'MIN' || fn === 'MAX') {
        const nums: number[] = [];
        for (const a of argsRaw) {
          if (a.includes(':') && !a.startsWith('"')) {
            for (const v of evalRange(a, curSheet)) nums.push(toNum(v));
          } else {
            nums.push(toNum(evalFormula(a, curSheet)));
          }
        }
        if (fn === 'SUM') return nums.reduce((s, n) => s + n, 0);
        if (fn === 'MIN') return Math.min(...nums);
        return Math.max(...nums);
      }
      if (fn === 'NPV') {
        const rate = toNum(evalFormula(argsRaw[0], curSheet));
        const cfs: number[] = [];
        for (const a of argsRaw.slice(1)) {
          if (a.includes(':')) {
            for (const v of evalRange(a, curSheet)) cfs.push(toNum(v));
          } else {
            cfs.push(toNum(evalFormula(a, curSheet)));
          }
        }
        return cfs.reduce((acc, cf, i) => acc + cf / Math.pow(1 + rate, i + 1), 0);
      }
      if (fn === 'IRR') {
        const cfs = evalRange(argsRaw[0], curSheet).map(toNum);
        let r = argsRaw[1] ? toNum(evalFormula(argsRaw[1], curSheet)) : 0.1;
        for (let iter = 0; iter < 100; iter++) {
          let f = 0;
          let df = 0;
          for (let t = 0; t < cfs.length; t++) {
            f += cfs[t] / Math.pow(1 + r, t);
            if (t >= 1) df -= (t * cfs[t]) / Math.pow(1 + r, t + 1);
          }
          if (Math.abs(f) < 1e-7) return r;
          if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
          const nextR = r - f / df;
          if (!Number.isFinite(nextR) || nextR <= -0.99) break;
          if (Math.abs(nextR - r) < 1e-10) return nextR;
          r = nextR;
        }
        throw new Error(`#NUM! IRR did not converge in ${curSheet}`);
      }
      throw new Error(`Unsupported Excel function ${fn} in ${expr}`);
    }

    // Numeric literal
    if (/^-?\d+(\.\d+)?$/.test(expr)) {
      return Number(expr);
    }

    // Cell reference
    const parsed = parseRef(expr, curSheet);
    return evalCell(parsed.sheet, parsed.r, parsed.c);
  };

  return { evalCell };
}

async function assertWorkbookMatchesFeasibility(state: ProjectState, label: string) {
  const result = calculateFeasibility(state);
  const rawWb = buildFeasibilityExcelWorkbook(state, result);
  const buf = Buffer.from(await rawWb.xlsx.writeBuffer());
  const wb = XLSX.read(buf, { type: 'buffer', cellFormula: true });
  const { evalCell } = createWorkbookEvaluator(wb);

  const summarySheet = '1. Ringkasan Eksekutif';
  const cfSheet = '5. Proyeksi Arus Kas';

  assert.deepEqual(
    rawWb.worksheets.map((ws) => ws.name),
    [
      '1. Ringkasan Eksekutif',
      '2. Rincian Pendapatan',
      '3. Investasi & Penyusutan',
      '4. Biaya Operasional',
      '5. Proyeksi Arus Kas',
      '6. Skenario & Sensitivitas',
      '7. Rasio Keuangan Tahunan',
    ],
    `${label}: sheet order mismatch`,
  );
  // Ensure banner & table headers have non-plain fills/fonts/borders
  const summaryWsRaw = rawWb.getWorksheet(summarySheet)!;
  assert.ok(summaryWsRaw.getCell('A1').fill, `${label}: banner should be styled`);
  assert.ok(summaryWsRaw.getCell('A5').border?.bottom, `${label}: table header should have border`);

  // Evaluate EVERY formula cell across all 7 sheets to catch any #REF!, #DIV/0!, #NUM!, NaN
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const refStr = ws['!ref'];
    if (!refStr) continue;
    const rng = XLSX.utils.decode_range(refStr);
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      for (let c = rng.s.c; c <= rng.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        if (cell?.f) {
          const val = evalCell(name, r, c);
          if (typeof val === 'number') {
            assert.ok(Number.isFinite(val), `${label} [${name} r=${r} c=${c}] non-finite: ${val}`);
          }
        }
      }
    }
  }

  // Verify WACC and Tax Rate cells on Sheet 1 match Sheet 5 C4 & E4
  const summaryWs = wb.Sheets[summarySheet];
  assert.equal(summaryWs['B9']?.f, `'5. Proyeksi Arus Kas'!C4`, `${label}: B9 should reference C4`);
  assert.equal(summaryWs['B10']?.f, `'5. Proyeksi Arus Kas'!E4`, `${label}: B10 should reference E4`);
  assert.ok(
    Math.abs(Number(evalCell(summarySheet, 8, 1)) - state.general.discountRate / 100) < 1e-9,
    `${label}: evaluated WACC B9 mismatch`,
  );

  // Locate KPI rows on Summary sheet by column A label
  const findSummaryRow = (prefix: string): number => {
    const rng = XLSX.utils.decode_range(summaryWs['!ref']!);
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      const a = summaryWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
      if (typeof a === 'string' && a.startsWith(prefix)) return r;
    }
    throw new Error(`Row "${prefix}" not found on summary sheet`);
  };

  const npvVal = Number(evalCell(summarySheet, findSummaryRow('Net Present Value'), 1));
  assert.ok(Math.abs(npvVal - result.npv) < 1e-2, `${label}: NPV mismatch (${npvVal} vs ${result.npv})`);

  if (result.irr.value !== null) {
    const irrVal = Number(evalCell(summarySheet, findSummaryRow('Internal Rate of Return'), 1)) * 100;
    assert.ok(
      Math.abs(irrVal - result.irr.value) < 1e-4,
      `${label}: IRR mismatch (${irrVal} vs ${result.irr.value})`,
    );
  }

  if (result.pi !== null) {
    const piVal = Number(evalCell(summarySheet, findSummaryRow('Profitability Index'), 1));
    assert.ok(
      Math.abs(piVal - result.pi) < 1e-6,
      `${label}: PI mismatch (${piVal} vs ${result.pi})`,
    );
  }

  const pbSimpleStr = String(evalCell(summarySheet, findSummaryRow('Payback Period (Sederhana)'), 1));
  assert.equal(pbSimpleStr, result.simplePayback.formatted, `${label}: Simple Payback mismatch`);

  const pbDiscStr = String(evalCell(summarySheet, findSummaryRow('Payback Period (Terdiskonto)'), 1));
  assert.equal(pbDiscStr, result.discountedPayback.formatted, `${label}: Discounted Payback mismatch`);

  const statusStr = String(evalCell(summarySheet, findSummaryRow('STATUS KELAYAKAN KESELURUHAN'), 1));
  assert.equal(
    statusStr,
    result.overallFeasible ? 'LAYAK DIJALANKAN' : 'TIDAK LAYAK',
    `${label}: Overall status mismatch`,
  );

  // Verify Cash Flow sheet annual Net Cash Flow and Cumulative PV match calculateFeasibility
  const cfWs = wb.Sheets[cfSheet];
  const cfRng = XLSX.utils.decode_range(cfWs['!ref']!);
  let ncfRow = -1;
  for (let r = cfRng.s.r; r <= cfRng.e.r; r++) {
    if (cfWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v === 'ARUS KAS BERSIH (NET CASH FLOW)') {
      ncfRow = r;
      break;
    }
  }
  assert.ok(ncfRow >= 0);
  result.cashFlows.forEach((cf, t) => {
    const excelNcf = Number(evalCell(cfSheet, ncfRow, 2 + t));
    assert.ok(
      Math.abs(excelNcf - cf.netCashFlow) < 1e-2,
      `${label}: CashFlow t=${t} NCF mismatch (${excelNcf} vs ${cf.netCashFlow})`,
    );
  });

  // Verify Sheet 1 Section E: Audit Konsistensi & Integritas Model all evaluate to OK
  const auditTotalRow = findSummaryRow('STATUS AUDIT MODEL KESELURUHAN');
  const auditOverall = String(evalCell(summarySheet, auditTotalRow, 3));
  assert.equal(auditOverall, 'SEMUA LULUS (5/5 OK)', `${label}: Model audit overall mismatch`);
  const auditDiffSum = Number(evalCell(summarySheet, auditTotalRow, 1));
  assert.ok(auditDiffSum <= 1, `${label}: Model audit diff sum unexpectedly high: ${auditDiffSum}`);

  // Verify Sheet 6: WACC matrix, BEP & Margin of Safety, Switching Value, and Tornado sections exist and evaluate cleanly
  const scenSheet = '6. Skenario & Sensitivitas';
  const scenWs = wb.Sheets[scenSheet];
  const scenRng = XLSX.utils.decode_range(scenWs['!ref']!);
  const scenLabels: string[] = [];
  for (let r = scenRng.s.r; r <= scenRng.e.r; r++) {
    const v = scenWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (typeof v === 'string') scenLabels.push(v);
  }
  assert.ok(
    scenLabels.some((s) => s.startsWith('C. Matriks Sensitivitas NPV 2D (Perubahan Pendapatan vs Tingkat Diskonto')),
    `${label}: Missing Sheet 6 Rev vs WACC matrix`,
  );
  assert.ok(
    scenLabels.some((s) => s.startsWith('D. Analisis Titik Impas (BEP)')),
    `${label}: Missing Sheet 6 BEP & MoS section`,
  );
  assert.ok(
    scenLabels.some((s) => s.startsWith('E. Batas Aman Kelayakan (Switching Value')),
    `${label}: Missing Sheet 6 Switching Value section`,
  );
  assert.ok(
    scenLabels.some((s) => s.startsWith('F. Peringkat Driver Sensitivitas NPV (Diagram Tornado')),
    `${label}: Missing Sheet 6 Tornado section`,
  );

  const bepReport = computeBreakEvenAndSwitching(state, result);
  let bepAvgRow = -1;
  for (let r = scenRng.s.r; r <= scenRng.e.r; r++) {
    const v = scenWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (typeof v === 'string' && v.startsWith(`RATA-RATA (${state.general.duration} THN)`)) {
      bepAvgRow = r;
      break;
    }
  }
  assert.ok(bepAvgRow >= 0, `${label}: Missing BEP average row on Sheet 6`);
  if (bepReport.avgBepEbitdaRevenue !== null) {
    const excelAvgBepKas = Number(evalCell(scenSheet, bepAvgRow, 4));
    assert.ok(
      Math.abs(excelAvgBepKas - bepReport.avgBepEbitdaRevenue) < 1,
      `${label}: Sheet 6 avg BEP Kas mismatch (${excelAvgBepKas} vs ${bepReport.avgBepEbitdaRevenue})`,
    );
  }
}

test('Excel workbook formulas match calculateFeasibility across samples, unit pricing, loss carry-forward, and edge cases', async () => {
  const sample1 = createSampleProjectState();
  await assertWorkbookMatchesFeasibility(sample1, 'sample1');

  const sample2 = createAlternativeSampleProjectState();
  await assertWorkbookMatchesFeasibility(sample2, 'sample2');

  // Complex project: unit pricing (daily/monthly), staged CapEx, loss carry-forward, revenue sharing, manual escalation
  const complexState: ProjectState = {
    general: {
      projectName: 'Uji Unit, Loss Carry-Forward & Revenue Sharing',
      duration: 4,
      baseYear: 2026,
      discountRate: 14,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 80_000_000,
      returnWorkingCapital: true,
      enableRevenueSharing: true,
      revenueSharingRate: 7.5,
    },
    revenues: [
      {
        id: 'r-unit',
        name: 'Penjualan Harian',
        inputMode: 'unit_price',
        unitLabel: 'cup',
        unitPrice: 28_500,
        unitFrequency: 'daily',
        yearlyVolumes: [25, 45, 70, 80],
        yearlyValues: [
          Math.round(25 * 365 * 28_500),
          Math.round(45 * 365 * 28_500),
          Math.round(70 * 365 * 28_500),
          Math.round(80 * 365 * 28_500),
        ],
        hasManualPerYearEdits: true,
        applyEscalationToManual: true,
        escalationMode: 'custom',
        fixedEscalationRate: 5,
        customEscalationRates: [0, 4, 5, 6],
      },
      {
        id: 'r-direct',
        name: 'Katering Langsung',
        inputMode: 'direct',
        yearlyValues: [50_000_000, 75_000_000, 120_000_000, 120_000_000],
        hasManualPerYearEdits: true,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 10,
        customEscalationRates: [0, 10, 10, 10],
      },
    ],
    investments: [
      {
        id: 'i-unit-upfront',
        name: 'Mesin Unit',
        inputMode: 'unit_price',
        unitLabel: 'unit',
        unitPrice: 125_000_000,
        upfrontQuantity: 2,
        stagedQuantities: [2, 0, 0, 0, 0],
        timingMode: 'upfront',
        upfrontAmount: 250_000_000,
        stagedAmounts: [250_000_000, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 4,
        salvageValue: 30_000_000,
      },
      {
        id: 'i-unit-staged',
        name: 'Booth Ekspansi',
        inputMode: 'unit_price',
        unitLabel: 'booth',
        unitPrice: 90_000_000,
        upfrontQuantity: 1,
        stagedQuantities: [1, 1, 0, 0, 0],
        timingMode: 'staged',
        upfrontAmount: 90_000_000,
        stagedAmounts: [90_000_000, 90_000_000, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 3,
        salvageValue: 20_000_000,
      },
      {
        id: 'i-zero',
        name: 'Aset Nol',
        inputMode: 'direct',
        timingMode: 'upfront',
        upfrontAmount: 0,
        stagedAmounts: [0, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 4,
        salvageValue: 0,
      },
    ],
    opex: [
      {
        id: 'o-unit',
        name: 'Gaji Tim',
        inputMode: 'unit_price',
        unitLabel: 'orang',
        unitPrice: 4_250_000,
        unitFrequency: 'monthly',
        yearlyVolumes: [5, 5, 5, 5],
        yearlyValues: [
          Math.round(5 * 12 * 4_250_000),
          Math.round(5 * 12 * 4_250_000),
          Math.round(5 * 12 * 4_250_000),
          Math.round(5 * 12 * 4_250_000),
        ],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 5,
        customEscalationRates: [0, 5, 5, 5],
      },
    ],
  };
  await assertWorkbookMatchesFeasibility(complexState, 'complexState');

  // Edge case: 1-year project & negative IRR or unachieved payback
  const oneYearLoss: ProjectState = {
    ...complexState,
    general: { ...complexState.general, duration: 1 },
    revenues: [{ ...complexState.revenues[1], yearlyValues: [100_000_000] }],
    opex: [{ ...complexState.opex[0], inputMode: 'direct', yearlyValues: [40_000_000] }],
  };
  await assertWorkbookMatchesFeasibility(oneYearLoss, 'oneYearLoss');

  // Legacy unsynced unit_price item (toggled without entering unitPrice/volumes)
  const unsyncedLegacy: ProjectState = {
    ...sample1,
    revenues: sample1.revenues.map((r, i) =>
      i === 0 ? { ...r, inputMode: 'unit_price', unitPrice: 0, yearlyVolumes: [0, 0, 0, 0, 0] } : r,
    ),
    investments: sample1.investments.map((inv, i) =>
      i === 0 ? { ...inv, inputMode: 'unit_price', unitPrice: 0, upfrontQuantity: 0 } : inv,
    ),
  };
  // Even before normalizeProjectState, Excel workbook matches calculateFeasibility!
  await assertWorkbookMatchesFeasibility(unsyncedLegacy, 'unsyncedLegacy-raw');
  // And normalizeProjectState heals legacy unsynced items cleanly back to direct mode
  const healed = normalizeProjectState(unsyncedLegacy);
  assert.equal(healed.revenues[0].inputMode, 'direct');
  assert.equal(healed.investments[0].inputMode, 'direct');
  await assertWorkbookMatchesFeasibility(healed, 'unsyncedLegacy-healed');
});

import {
  buildCustomChartDataset,
  createCustomChartFromPreset,
  getAvailableChartMetrics,
} from './chartBuilderData';

test('Custom chart builder presets, dataset series, Year 0 filter, donut breakdown, and project normalization', () => {
  const sample = createSampleProjectState();
  const res = calculateFeasibility(sample);

  const metrics = getAvailableChartMetrics(sample);
  assert.ok(metrics.some((m) => m.key === 'totalRevenue'));
  assert.ok(metrics.some((m) => m.key === `rev:${sample.revenues[0].id}`));
  assert.ok(metrics.some((m) => m.key === `opex:${sample.opex[0].id}`));
  assert.ok(metrics.some((m) => m.key === `inv:${sample.investments[0].id}`));
  if (sample.general.initialWorkingCapital > 0) {
    assert.ok(metrics.some((m) => m.key === 'workingCapitalInitial'));
  }

  // Cashflow overview excludes Year 0 by default
  const cfPreset = createCustomChartFromPreset('cashflow_overview', sample);
  const cfDataset = buildCustomChartDataset(cfPreset, sample, res);
  assert.equal(cfDataset.timeSeriesData.length, sample.general.duration);
  assert.equal(cfDataset.timeSeriesData[0].name, 'Thn 1');
  assert.equal(
    cfDataset.timeSeriesData[0].totalRevenue,
    Math.round(res.cashFlows[1].totalRevenue),
  );

  // PV analysis includes Year 0
  const pvPreset = createCustomChartFromPreset('pv_analysis', sample);
  const pvDataset = buildCustomChartDataset(pvPreset, sample, res);
  assert.equal(pvDataset.timeSeriesData.length, sample.general.duration + 1);
  assert.equal(pvDataset.timeSeriesData[0].name, 'Thn 0');
  assert.equal(pvDataset.timeSeriesData[0].netCashFlow, Math.round(res.cashFlows[0].netCashFlow));

  // Investment donut includes asset CapEx & working capital initial
  const invPreset = createCustomChartFromPreset('investment_breakdown', sample);
  const invDataset = buildCustomChartDataset(invPreset, sample, res);
  assert.ok(invDataset.donutData.length >= sample.investments.length);
  const donutSum = invDataset.donutData.reduce((s, d) => s + d.value, 0);
  assert.equal(donutSum, Math.round(res.totalInvestmentNominal));

  // Normalization preserves valid customCharts and drops invalid entries safely
  const normalized = normalizeProjectState({
    ...sample,
    customCharts: [
      cfPreset,
      { ...invPreset, chartType: 'invalid_type' as never, palette: 'unknown' as never },
      null as never,
    ],
  });
  assert.equal(normalized.customCharts?.length, 2);
  assert.equal(normalized.customCharts?.[1].chartType, 'bar');
  assert.equal(normalized.customCharts?.[1].palette, 'ios');
});

import { computeExecutiveMetrics } from './executiveMetrics';

test('computeExecutiveMetrics calculates margins, driver shares summing to 100%, IRR spread, scenarios, and risk counts', () => {
  const sample = createSampleProjectState();
  const res = calculateFeasibility(sample);
  const summary = computeExecutiveMetrics(sample, res);

  assert.ok(summary.avgEbitdaMarginPct > summary.avgNetMarginPct);
  assert.ok(summary.operatingRatioPct > 0 && summary.operatingRatioPct < 100);
  assert.ok(summary.roiPct > 0);
  assert.equal(
    summary.irrSpreadPct,
    res.irr.value !== null ? res.irr.value - sample.general.discountRate : null,
  );
  assert.ok(summary.peakRevenueYear !== null);
  assert.ok(summary.peakNetCashFlowYear !== null);
  assert.equal(summary.scenarios.length, 3);
  assert.equal(summary.feasibleCriteriaCount, 4);

  const revShareSum = summary.revenueDrivers.reduce((s, d) => s + d.sharePct, 0);
  assert.ok(Math.abs(revShareSum - 100) < 1e-6);

  const opexShareSum = summary.opexDrivers.reduce((s, d) => s + d.sharePct, 0);
  assert.ok(Math.abs(opexShareSum - 100) < 1e-6);

  const invShareSum = summary.investmentDrivers.reduce((s, d) => s + d.sharePct, 0);
  assert.ok(Math.abs(invShareSum - 100) < 1e-6);

  const totalRiskCheck =
    summary.riskCounts.Tinggi + summary.riskCounts.Sedang + summary.riskCounts.Rendah;
  assert.equal(totalRiskCheck, summary.totalRisks);
});

test('Multi-currency (IDR & USD) conversion, validation bounds, normalization, and Excel workbook parity', async () => {
  const usdRate = 16_500;
  const multiCurrencyProject: ProjectState = {
    general: {
      projectName: 'Uji Proyek Multi Mata Uang',
      duration: 3,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 100_000_000,
      returnWorkingCapital: true,
      usdToIdrRate: usdRate,
      displayCurrency: 'USD',
    },
    revenues: [
      {
        id: 'rev-usd',
        name: 'Ekspor SaaS USD',
        currency: 'USD',
        yearlyValues: [10_000, 10_000, 10_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 10,
        customEscalationRates: [0, 10, 10],
      },
      {
        id: 'rev-idr',
        name: 'Pendapatan Lokal IDR',
        currency: 'IDR',
        yearlyValues: [50_000_000, 50_000_000, 50_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0],
      },
    ],
    investments: [
      {
        id: 'inv-usd-upfront',
        name: 'Mesin Impor USD',
        currency: 'USD',
        timingMode: 'upfront',
        upfrontAmount: 10_000,
        stagedAmounts: [10_000, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 3,
        salvageValue: 1_000,
      },
      {
        id: 'inv-usd-staged',
        name: 'Lisensi Bertahap USD',
        currency: 'USD',
        timingMode: 'staged',
        upfrontAmount: 0,
        stagedAmounts: [2_000, 1_000, 0, 0],
        isDepreciable: true,
        usefulLife: 2,
        salvageValue: 0,
      },
    ],
    opex: [
      {
        id: 'opex-usd',
        name: 'Cloud Server USD',
        currency: 'USD',
        yearlyValues: [1_000, 1_000, 1_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0],
      },
    ],
  };

  const res = calculateFeasibility(multiCurrencyProject);
  // Year 1 Revenue = $10,000 * 16,500 + Rp 50,000,000 = 165,000,000 + 50,000,000 = 215,000,000
  assert.equal(res.cashFlows[1].totalRevenue, 215_000_000);
  // Year 2 Revenue = $11,000 * 16,500 + Rp 50,000,000 = 181,500,000 + 50,000,000 = 231,500,000
  assert.equal(res.cashFlows[2].totalRevenue, 231_500_000);
  // Year 1 Opex = $1,000 * 16,500 = 16,500,000
  assert.equal(res.cashFlows[1].totalOpex, 16_500_000);
  // Year 0 Investment = ($10,000 + $2,000) * 16,500 + 100,000,000 WC = 198,000,000 + 100,000,000 = 298,000,000
  assert.equal(res.cashFlows[0].investmentOutflow, 298_000_000);
  // Year 1 Investment = $1,000 * 16,500 = 16,500,000
  assert.equal(res.cashFlows[1].investmentOutflow, 16_500_000);
  // Year 1 Depreciation = ((10,000-1,000)/3 + 2,000/2) * 16,500 = 4,000 * 16,500 = 66,000,000
  assert.equal(res.cashFlows[1].depreciation, 66_000_000);
  // Terminal salvage at Year 3 = $1,000 * 16,500 = 16,500,000
  assert.equal(res.cashFlows[3].salvageInflow, 16_500_000);

  // Validation bounds for usdToIdrRate
  assert.equal(validateProjectState(multiCurrencyProject).hasErrors, false);
  const badZeroRate = validateProjectState({
    ...multiCurrencyProject,
    general: { ...multiCurrencyProject.general, usdToIdrRate: 0 },
  });
  assert.equal(badZeroRate.hasErrors, true);
  assert.ok(badZeroRate.general.usdToIdrRate);

  const badHugeRate = validateProjectState({
    ...multiCurrencyProject,
    general: { ...multiCurrencyProject.general, usdToIdrRate: 2_000_000 },
  });
  assert.equal(badHugeRate.hasErrors, true);
  assert.ok(badHugeRate.general.usdToIdrRate);

  // Normalization preserves currency & displayCurrency
  const normalized = normalizeProjectState(multiCurrencyProject);
  assert.equal(normalized.general.usdToIdrRate, usdRate);
  assert.equal(normalized.general.displayCurrency, 'USD');
  assert.equal(normalized.revenues[0].currency, 'USD');
  assert.equal(normalized.investments[0].currency, 'USD');
  assert.equal(normalized.opex[0].currency, 'USD');

  // Excel workbook matches calculateFeasibility for multi-currency items
  await assertWorkbookMatchesFeasibility(multiCurrencyProject, 'multiCurrencyProject');
});

import { formatDisplayCurrency } from './formatters';
import { resolveCurrencyRateToIdr } from './currencies';

test('Expanded popular currencies (EUR, SGD, JPY, GBP, etc.) convert accurately, validate bounds, and preserve manual/auto mode', async () => {
  const eurRate = 18_000;
  const sgdRate = 12_500;
  const jpyRate = 110;
  const globalBasketProject: ProjectState = {
    general: {
      projectName: 'Uji Proyek Mata Uang Global',
      duration: 2,
      baseYear: 2026,
      discountRate: 10,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 50_000_000,
      returnWorkingCapital: true,
      usdToIdrRate: 16_200,
      exchangeRates: {
        USD: 16_200,
        EUR: eurRate,
        SGD: sgdRate,
        JPY: jpyRate,
      },
      exchangeRateMode: 'manual',
      exchangeRatesSource: 'Input Manual',
      displayCurrency: 'EUR',
    },
    revenues: [
      {
        id: 'rev-eur',
        name: 'Kontrak Eropa EUR',
        currency: 'EUR',
        yearlyValues: [10_000, 10_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0],
      },
      {
        id: 'rev-sgd',
        name: 'Lisensi Singapura SGD',
        currency: 'SGD',
        yearlyValues: [8_000, 8_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0],
      },
    ],
    investments: [
      {
        id: 'inv-jpy',
        name: 'Mesin Presisi Jepang JPY',
        currency: 'JPY',
        timingMode: 'upfront',
        upfrontAmount: 2_000_000,
        stagedAmounts: [2_000_000, 0, 0],
        isDepreciable: true,
        usefulLife: 2,
        salvageValue: 200_000,
      },
    ],
    opex: [
      {
        id: 'opex-sgd',
        name: 'Dukungan Teknis SGD',
        currency: 'SGD',
        yearlyValues: [2_000, 2_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0],
      },
    ],
  };

  const res = calculateFeasibility(globalBasketProject);
  // Rev Y1 = 10,000 * 18,000 (180M) + 8,000 * 12,500 (100M) = 280,000,000
  assert.equal(res.cashFlows[1].totalRevenue, 280_000_000);
  // Opex Y1 = 2,000 * 12,500 = 25,000,000
  assert.equal(res.cashFlows[1].totalOpex, 25_000_000);
  // Inv Y0 = 2,000,000 JPY * 110 (220M) + 50M WC = 270,000,000
  assert.equal(res.cashFlows[0].investmentOutflow, 270_000_000);
  // Salvage Y2 = 200,000 * 110 = 22,000,000
  assert.equal(res.cashFlows[2].salvageInflow, 22_000_000);

  // Currency resolver & formatter checks
  assert.equal(resolveCurrencyRateToIdr('EUR', globalBasketProject.general), eurRate);
  assert.equal(resolveCurrencyRateToIdr('JPY', globalBasketProject.general), jpyRate);
  assert.ok(formatDisplayCurrency(18_000_000, 'EUR', globalBasketProject.general).includes('€1,000'));
  assert.ok(formatDisplayCurrency(12_500_000, 'SGD', globalBasketProject.general).includes('S$1,000'));

  // Validation rejects out-of-range exchangeRates entries
  const badEur = validateProjectState({
    ...globalBasketProject,
    general: {
      ...globalBasketProject.general,
      exchangeRates: { ...globalBasketProject.general.exchangeRates, EUR: -10 },
    },
  });
  assert.equal(badEur.hasErrors, true);
  assert.ok(badEur.general.exchangeRates);

  // Normalization preserves exchangeRates, exchangeRateMode, and foreign item currencies
  const normalized = normalizeProjectState(globalBasketProject);
  assert.equal(normalized.general.exchangeRateMode, 'manual');
  assert.equal(normalized.general.displayCurrency, 'EUR');
  assert.equal(normalized.general.exchangeRates?.EUR, eurRate);
  assert.equal(normalized.general.exchangeRates?.JPY, jpyRate);
  assert.equal(normalized.revenues[1].currency, 'SGD');
  assert.equal(normalized.investments[0].currency, 'JPY');

  // Excel workbook formulas evaluate identically for JPY/EUR/SGD project
  await assertWorkbookMatchesFeasibility(globalBasketProject, 'globalBasketProject');
});

import fs from 'node:fs';
import { buildInfographicPdfDocument } from './infographicPdfBuilder';
import { registerPdfCorporateLogos } from './pdfCorporateLogos';

test('buildInfographicPdfDocument generates a valid 2-page PDF across standard, foreign currency, and loss edge cases', () => {
  registerPdfCorporateLogos({
    danantara: new Uint8Array(fs.readFileSync('public/assets/aistudio/images_90114be0.png')),
    ptpn3: new Uint8Array(
      fs.readFileSync('public/assets/aistudio/Logo_Holding_Perkebunan_Nusantara_III_d2d2e381.png'),
    ),
    ptpn1: new Uint8Array(
      fs.readFileSync(
        'public/assets/aistudio/ptpn-iii-3-holding-perkebunan-nusantara-pabrik-teh-kelapa-sawit-kopi-karet-tebu-indonesia-logo-ptpn-i_1a7ae7dd.png',
      ),
    ),
  });

  const sample = createSampleProjectState();
  const sampleResult = calculateFeasibility(sample);
  const sampleDoc = buildInfographicPdfDocument(sample, sampleResult);

  assert.equal(sampleDoc.getNumberOfPages(), 2);
  const sampleBytes = new Uint8Array(sampleDoc.output('arraybuffer'));
  const sampleHeader = new TextDecoder('ascii').decode(sampleBytes.slice(0, 5));
  assert.equal(sampleHeader, '%PDF-');
  assert.ok(sampleBytes.byteLength > 50_000);

  // Multi-currency investmentDrivers accuracy + EUR display mode infographic
  const eurBasket: ProjectState = {
    general: {
      projectName: 'Pabrik Komponen Global',
      duration: 4,
      baseYear: 2026,
      discountRate: 11,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 100_000_000,
      returnWorkingCapital: true,
      usdToIdrRate: 16_000,
      exchangeRates: { USD: 16_000, EUR: 18_000, JPY: 110 },
      exchangeRateMode: 'manual',
      displayCurrency: 'EUR',
    },
    revenues: [
      {
        id: 'rev-1',
        name: 'Ekspor Eropa',
        currency: 'EUR',
        yearlyValues: [80_000, 90_000, 100_000, 110_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0, 0],
      },
    ],
    investments: [
      {
        id: 'inv-jpy',
        name: 'Mesin Jepang',
        currency: 'JPY',
        timingMode: 'upfront',
        upfrontAmount: 5_000_000,
        stagedAmounts: [5_000_000, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 4,
        salvageValue: 500_000,
      },
    ],
    opex: [
      {
        id: 'opex-1',
        name: 'Operasional',
        currency: 'IDR',
        yearlyValues: [300_000_000, 320_000_000, 340_000_000, 360_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0, 0],
      },
    ],
  };
  const eurResult = calculateFeasibility(eurBasket);
  const eurMetrics = computeExecutiveMetrics(eurBasket, eurResult);
  const machineDriver = eurMetrics.investmentDrivers.find((d) => d.id === 'inv-jpy');
  assert.ok(machineDriver);
  // 5,000,000 JPY * 110 = 550,000,000 IDR (must be FX-converted!)
  assert.equal(machineDriver.amount, 550_000_000);

  const eurDoc = buildInfographicPdfDocument(eurBasket, eurResult);
  assert.equal(eurDoc.getNumberOfPages(), 2);
  const eurBytes = new Uint8Array(eurDoc.output('arraybuffer'));
  assert.equal(new TextDecoder('ascii').decode(eurBytes.slice(0, 5)), '%PDF-');

  // Unfeasible / empty notes edge case
  const lossProject: ProjectState = {
    general: {
      projectName: 'Proyek Uji Rugi — Dengan Karakter Khusus ≈ ✓',
      duration: 3,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: false,
      initialWorkingCapital: 0,
      returnWorkingCapital: false,
    },
    revenues: [],
    investments: [
      {
        id: 'inv-loss',
        name: 'Aset Awal',
        timingMode: 'upfront',
        upfrontAmount: 500_000_000,
        stagedAmounts: [500_000_000, 0, 0, 0],
        isDepreciable: false,
        usefulLife: 3,
        salvageValue: 0,
      },
    ],
    opex: [
      {
        id: 'opex-loss',
        name: 'Biaya Tetap',
        yearlyValues: [100_000_000, 100_000_000, 100_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0],
      },
    ],
  };
  const lossResult = calculateFeasibility(lossProject);
  assert.equal(lossResult.overallFeasible, false);
  const lossDoc = buildInfographicPdfDocument(lossProject, lossResult);
  assert.equal(lossDoc.getNumberOfPages(), 2);
  const lossBytes = new Uint8Array(lossDoc.output('arraybuffer'));
  assert.equal(new TextDecoder('ascii').decode(lossBytes.slice(0, 5)), '%PDF-');

  // Unit-price mode + long risk list edge case
  const unitInfoProject: ProjectState = {
    ...sample,
    revenues: [
      {
        ...sample.revenues[0],
        inputMode: 'unit_price',
        unitLabel: 'cup',
        unitPrice: 28_000,
        unitFrequency: 'daily',
        yearlyVolumes: [120, 130, 140, 150, 160],
      },
      ...sample.revenues.slice(1),
    ],
  };
  const unitInfoResult = calculateFeasibility(unitInfoProject);
  const unitInfoDoc = buildInfographicPdfDocument(unitInfoProject, unitInfoResult);
  assert.equal(unitInfoDoc.getNumberOfPages(), 2);
  const unitInfoBytes = new Uint8Array(unitInfoDoc.output('arraybuffer'));
  assert.equal(new TextDecoder('ascii').decode(unitInfoBytes.slice(0, 5)), '%PDF-');
});

import {
  resizeInvestmentItemForDuration,
  resizeOperatingItemForDuration,
} from './unitPricing';

test('Duration slider round-trip (5 -> 1 -> 5 and 5 -> 10 -> 5) preserves all per-year data and feasibility indicators', () => {
  const applyDurationStep = (prev: ProjectState, newDuration: number): ProjectState => ({
    ...prev,
    general: { ...prev.general, duration: newDuration },
    revenues: prev.revenues.map((r) => resizeOperatingItemForDuration(r, newDuration)),
    investments: prev.investments.map((inv) =>
      resizeInvestmentItemForDuration(inv, newDuration),
    ),
    opex: prev.opex.map((o) => resizeOperatingItemForDuration(o, newDuration)),
  });

  const assertSameFeasibility = (a: ProjectState, b: ProjectState, label: string) => {
    const resA = calculateFeasibility(a);
    const resB = calculateFeasibility(b);
    assert.equal(resB.npv, resA.npv, `${label}: npv mismatch`);
    assert.equal(resB.irr.value, resA.irr.value, `${label}: irr mismatch`);
    assert.equal(resB.pi, resA.pi, `${label}: pi mismatch`);
    assert.equal(
      resB.simplePayback.totalYears,
      resA.simplePayback.totalYears,
      `${label}: simplePayback mismatch`,
    );
    assert.equal(
      resB.discountedPayback.totalYears,
      resA.discountedPayback.totalYears,
      `${label}: discountedPayback mismatch`,
    );
    assert.equal(
      resB.totalRevenueNominal,
      resA.totalRevenueNominal,
      `${label}: totalRevenueNominal mismatch`,
    );
    assert.equal(
      resB.totalOpexNominal,
      resA.totalOpexNominal,
      `${label}: totalOpexNominal mismatch`,
    );
    assert.equal(
      resB.totalInvestmentNominal,
      resA.totalInvestmentNominal,
      `${label}: totalInvestmentNominal mismatch`,
    );
    assert.equal(
      resB.overallFeasible,
      resA.overallFeasible,
      `${label}: overallFeasible mismatch`,
    );
    assert.deepEqual(resB.cashFlows, resA.cashFlows, `${label}: cashFlows mismatch`);
  };

  // 1. Default sample project (contains customEscalationRates on rev-sample-2 & opex-sample-3)
  const sampleInitial = createSampleProjectState();
  let currentSample = sampleInitial;
  for (const step of [4, 3, 2, 1, 2, 3, 4, 5]) {
    currentSample = applyDurationStep(currentSample, step);
  }
  assertSameFeasibility(sampleInitial, currentSample, 'sample 5->1->5');
  assert.equal(validateProjectState(currentSample).hasErrors, false);

  let sampleUpDown = sampleInitial;
  for (const step of [6, 8, 10, 8, 5]) {
    sampleUpDown = applyDurationStep(sampleUpDown, step);
  }
  assertSameFeasibility(sampleInitial, sampleUpDown, 'sample 5->10->5');

  // 2. Complex project with manual per-year edits, unit_price volumes, custom escalation, and staged CapEx
  const richInitial: ProjectState = {
    general: {
      projectName: 'Uji Durasi Slider',
      duration: 5,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 150_000_000,
      returnWorkingCapital: true,
    },
    revenues: [
      {
        id: 'rev-manual',
        name: 'Pendapatan Manual Per Tahun',
        inputMode: 'direct',
        yearlyValues: [500_000_000, 620_000_000, 790_000_000, 680_000_000, 910_000_000],
        hasManualPerYearEdits: true,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0, 0, 0],
      },
      {
        id: 'rev-unit',
        name: 'Pendapatan Unit x Harga',
        inputMode: 'unit_price',
        unitLabel: 'ton',
        unitPrice: 1_500_000,
        yearlyVolumes: [100, 130, 160, 145, 200],
        yearlyValues: [150_000_000, 195_000_000, 240_000_000, 217_500_000, 300_000_000],
        hasManualPerYearEdits: true,
        applyEscalationToManual: true,
        escalationMode: 'custom',
        fixedEscalationRate: 5,
        customEscalationRates: [0, 8, 12, 4, 15],
      },
    ],
    investments: [
      {
        id: 'inv-staged-direct',
        name: 'Pembangunan Bertahap',
        inputMode: 'direct',
        timingMode: 'staged',
        upfrontAmount: 0,
        stagedAmounts: [400_000_000, 150_000_000, 80_000_000, 0, 120_000_000, 50_000_000],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 50_000_000,
      },
      {
        id: 'inv-staged-unit',
        name: 'Armada Unit Bertahap',
        inputMode: 'unit_price',
        unitLabel: 'unit',
        unitPrice: 80_000_000,
        stagedQuantities: [2, 1, 0, 2, 0, 1],
        timingMode: 'staged',
        upfrontAmount: 0,
        stagedAmounts: [160_000_000, 80_000_000, 0, 160_000_000, 0, 80_000_000],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 20_000_000,
      },
    ],
    opex: [
      {
        id: 'opex-custom',
        name: 'Biaya Pemeliharaan Custom',
        inputMode: 'direct',
        yearlyValues: [180_000_000, 180_000_000, 180_000_000, 180_000_000, 180_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'custom',
        fixedEscalationRate: 3,
        customEscalationRates: [0, 4, 9, 2, 11],
      },
    ],
  };

  let richCurrent = richInitial;
  for (const step of [4, 3, 2, 1]) {
    richCurrent = applyDurationStep(richCurrent, step);
  }
  assert.equal(validateProjectState(richCurrent).hasErrors, false);

  // Even saving/normalizing while temporarily shortened must preserve tail entries
  richCurrent = normalizeProjectState(richCurrent);
  for (const step of [2, 3, 5]) {
    richCurrent = applyDurationStep(richCurrent, step);
  }
  assertSameFeasibility(richInitial, richCurrent, 'rich 5->1->normalize->5');
  assert.equal(validateProjectState(richCurrent).hasErrors, false);
});

import { computeAnnualFinancialRatios } from './financialRatios';

test('computeAnnualFinancialRatios, Excel 7th sheet ratios, displayCurrency USD equivalence, and buildPdfDocument work accurately', async () => {
  const sample = createSampleProjectState();
  const sampleResult = calculateFeasibility(sample);
  const sampleRatios = computeAnnualFinancialRatios(sample, sampleResult);

  assert.equal(sampleRatios.yearlyRatios.length, sample.general.duration);
  assert.ok((sampleRatios.summary.avgEbitdaMarginPct ?? 0) > 0);
  assert.ok((sampleRatios.summary.avgRoicPct ?? 0) > 0);
  assert.ok(sampleRatios.summary.bestMarginYear !== null);

  // Edge case: zero revenue & negative EBITDA should safely produce null ratios instead of NaN/Infinity
  const zeroRevProject: ProjectState = {
    ...sample,
    revenues: [],
  };
  const zeroRevResult = calculateFeasibility(zeroRevProject);
  const zeroRevRatios = computeAnnualFinancialRatios(zeroRevProject, zeroRevResult);
  assert.equal(zeroRevRatios.yearlyRatios[0].ebitdaMarginPct, null);
  assert.equal(zeroRevRatios.yearlyRatios[0].cashConversionPct, null);
  assert.equal(zeroRevRatios.summary.avgEbitdaMarginPct, null);

  // Full PDF document includes ratios section and respects displayCurrency (USD)
  const usdDisplayProject: ProjectState = {
    ...sample,
    general: {
      ...sample.general,
      displayCurrency: 'USD',
      exchangeRates: {
        ...sample.general.exchangeRates,
        USD: 16_000,
      },
      usdToIdrRate: 16_000,
    },
  };
  const usdResult = calculateFeasibility(usdDisplayProject);
  const pdfDoc = buildPdfDocument(usdDisplayProject, usdResult);
  assert.ok(pdfDoc.getNumberOfPages() >= 5);
  const pdfBytes = new Uint8Array(pdfDoc.output('arraybuffer'));
  assert.equal(new TextDecoder('ascii').decode(pdfBytes.slice(0, 5)), '%PDF-');

  // Excel workbook with displayCurrency='USD' evaluates Sheet 1 USD NPV equivalence & Sheet 7 ratios accurately
  const rawWb = buildFeasibilityExcelWorkbook(usdDisplayProject, usdResult);
  const buf = Buffer.from(await rawWb.xlsx.writeBuffer());
  const wb = XLSX.read(buf, { type: 'buffer', cellFormula: true });
  const { evalCell } = createWorkbookEvaluator(wb);

  const summaryWs = wb.Sheets['1. Ringkasan Eksekutif'];
  const summaryRng = XLSX.utils.decode_range(summaryWs['!ref']!);
  let usdNpvRow = -1;
  for (let r = summaryRng.s.r; r <= summaryRng.e.r; r++) {
    const labelCell = summaryWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (typeof labelCell === 'string' && labelCell.startsWith('Ekuivalen NPV (USD)')) {
      usdNpvRow = r;
      break;
    }
  }
  assert.ok(usdNpvRow >= 0, 'Expected USD NPV row on Summary sheet');
  const evaluatedUsdNpv = Number(evalCell('1. Ringkasan Eksekutif', usdNpvRow, 1));
  assert.ok(Math.abs(evaluatedUsdNpv - usdResult.npv / 16_000) < 1e-2);

  const ratiosWs = wb.Sheets['7. Rasio Keuangan Tahunan'];
  const ratiosRng = XLSX.utils.decode_range(ratiosWs['!ref']!);
  let ebitdaMarginRow = -1;
  for (let r = ratiosRng.s.r; r <= ratiosRng.e.r; r++) {
    const labelCell = ratiosWs[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (labelCell === 'EBITDA Margin (%)') {
      ebitdaMarginRow = r;
      break;
    }
  }
  assert.ok(ebitdaMarginRow >= 0, 'Expected EBITDA Margin (%) row on Ratios sheet');
  const yr1EbitdaMarginPct =
    Number(evalCell('7. Rasio Keuangan Tahunan', ebitdaMarginRow, 2)) * 100;
  assert.ok(
    Math.abs(yr1EbitdaMarginPct - (sampleRatios.yearlyRatios[0].ebitdaMarginPct ?? 0)) < 1e-4,
  );
  const avgEbitdaMarginPct =
    Number(
      evalCell('7. Rasio Keuangan Tahunan', ebitdaMarginRow, 2 + usdDisplayProject.general.duration),
    ) * 100;
  assert.ok(
    Math.abs(avgEbitdaMarginPct - (sampleRatios.summary.avgEbitdaMarginPct ?? 0)) < 1e-4,
  );
});

test('computeBreakEvenAndSwitching computes accurate BEP, unit BEP, and NPV=0 switching thresholds', () => {
  const sample = createSampleProjectState();
  const baseResult = calculateFeasibility(sample);
  const report = computeBreakEvenAndSwitching(sample, baseResult);

  assert.equal(report.yearlyRows.length, sample.general.duration);
  assert.ok((report.avgBepEbitdaRevenue ?? 0) > 0);
  assert.ok((report.avgBepEbitRevenue ?? 0) >= (report.avgBepEbitdaRevenue ?? 0));
  assert.equal(report.unitSummary, null);

  // Verify unit BEP calculation when primary revenue uses unit_price
  const unitProject: ProjectState = {
    ...sample,
    revenues: [
      {
        ...sample.revenues[0],
        inputMode: 'unit_price',
        unitLabel: 'kg',
        unitPrice: 250_000,
        unitFrequency: 'monthly',
        yearlyVolumes: [300, 300, 300, 300, 300],
      },
      ...sample.revenues.slice(1),
    ],
  };
  const unitReport = computeBreakEvenAndSwitching(unitProject);
  assert.ok(unitReport.unitSummary !== null, 'Expected unit BEP summary for unit_price project');
  assert.equal(unitReport.unitSummary.unitLabel, 'kg');
  assert.ok((unitReport.unitSummary.bepEbitdaVolume ?? 0) > 0);

  // Verify switching values satisfy NPV ≈ 0, IRR ≈ WACC, and PI ≈ 1.00 across all 3 criteria
  const revSwitch = report.switchingValues.find((s) => s.key === 'revenue');
  assert.ok(revSwitch && revSwitch.status === 'found' && revSwitch.deltaPct !== null);
  assert.ok(revSwitch.criteria.npv.status === 'found' && revSwitch.criteria.npv.deltaPct !== null);
  assert.ok(revSwitch.criteria.irr.status === 'found' && revSwitch.criteria.irr.deltaPct !== null);
  assert.ok(revSwitch.criteria.pi.status === 'found' && revSwitch.criteria.pi.deltaPct !== null);

  const revAtNpv = calculateFeasibility(sample, {
    revenueMultiplier: 1 + revSwitch.criteria.npv.deltaPct / 100,
  });
  assert.ok(Math.abs(revAtNpv.npv) < 5_000, `Expected NPV near 0 at revenue switch, got ${revAtNpv.npv}`);

  const revAtIrr = calculateFeasibility(sample, {
    revenueMultiplier: 1 + revSwitch.criteria.irr.deltaPct / 100,
  });
  assert.ok(
    revAtIrr.irr.value !== null && Math.abs(revAtIrr.irr.value - sample.general.discountRate) < 0.02,
    `Expected IRR near WACC at revenue IRR switch, got ${revAtIrr.irr.value}`,
  );

  const revAtPi = calculateFeasibility(sample, {
    revenueMultiplier: 1 + revSwitch.criteria.pi.deltaPct / 100,
  });
  assert.ok(
    revAtPi.pi !== null && Math.abs(revAtPi.pi - 1) < 0.005,
    `Expected PI near 1.00 at revenue PI switch, got ${revAtPi.pi}`,
  );

  const opexSwitch = report.switchingValues.find((s) => s.key === 'opex');
  assert.ok(opexSwitch && opexSwitch.status === 'found' && opexSwitch.deltaPct !== null);
  const opexAtSwitch = calculateFeasibility(sample, {
    opexMultiplier: 1 + opexSwitch.criteria.npv.deltaPct! / 100,
  });
  assert.ok(Math.abs(opexAtSwitch.npv) < 5_000, `Expected NPV near 0 at opex switch, got ${opexAtSwitch.npv}`);

  const capexSwitch = report.switchingValues.find((s) => s.key === 'capex');
  assert.ok(capexSwitch && capexSwitch.status === 'found' && capexSwitch.deltaPct !== null);
  const capexAtSwitch = calculateFeasibility(sample, {
    capexMultiplier: 1 + capexSwitch.criteria.pi.deltaPct! / 100,
  });
  assert.ok(
    capexAtSwitch.pi !== null && Math.abs(capexAtSwitch.pi - 1) < 0.005,
    `Expected PI near 1.00 at capex switch, got ${capexAtSwitch.pi}`,
  );

  const waccSwitch = report.switchingValues.find((s) => s.key === 'wacc');
  assert.ok(waccSwitch && waccSwitch.status === 'found' && waccSwitch.thresholdValuePct !== null);
  const waccAtSwitch = calculateFeasibility(sample, {
    discountRateOverridePct: waccSwitch.criteria.npv.thresholdValuePct!,
  });
  assert.ok(Math.abs(waccAtSwitch.npv) < 5_000, `Expected NPV near 0 at WACC switch, got ${waccAtSwitch.npv}`);
  assert.ok(
    waccSwitch.criteria.irr.status === 'found' &&
      baseResult.irr.value !== null &&
      Math.abs(waccSwitch.criteria.irr.thresholdValuePct! - baseResult.irr.value) < 0.02,
  );
  const waccAtPi = calculateFeasibility(sample, {
    discountRateOverridePct: waccSwitch.criteria.pi.thresholdValuePct!,
  });
  assert.ok(waccAtPi.pi !== null && Math.abs(waccAtPi.pi - 1) < 0.005);

  // Custom stricter targets: Target IRR = WACC + 4%, Target PI = 1.20x
  const strictReport = computeBreakEvenAndSwitching(sample, baseResult, {
    targetNpv: 0,
    targetIrrPct: sample.general.discountRate + 4,
    targetPi: 1.2,
  });
  const strictRev = strictReport.switchingValues.find((s) => s.key === 'revenue')!;
  const strictCapex = strictReport.switchingValues.find((s) => s.key === 'capex')!;
  const strictWacc = strictReport.switchingValues.find((s) => s.key === 'wacc')!;

  // Stricter IRR & PI targets must leave strictly smaller safety tolerance than NPV=0
  assert.ok(
    strictRev.criteria.irr.deltaPct! > strictRev.criteria.npv.deltaPct!,
    'Higher IRR target must tighten revenue drop tolerance',
  );
  assert.ok(
    strictRev.criteria.pi.deltaPct! > strictRev.criteria.npv.deltaPct!,
    'Higher PI target must tighten revenue drop tolerance',
  );
  assert.ok(
    strictCapex.criteria.pi.deltaPct! < strictCapex.criteria.npv.deltaPct!,
    'Higher PI target must tighten CapEx rise tolerance',
  );
  assert.ok(!strictCapex.bindingCriteria.includes('npv'), 'NPV=0 should not be binding under strict IRR/PI targets');

  const strictRevAtIrr = calculateFeasibility(sample, {
    revenueMultiplier: 1 + strictRev.criteria.irr.deltaPct! / 100,
  });
  assert.ok(
    strictRevAtIrr.irr.value !== null &&
      Math.abs(strictRevAtIrr.irr.value - (sample.general.discountRate + 4)) < 0.05,
  );

  const strictCapexAtPi = calculateFeasibility(sample, {
    capexMultiplier: 1 + strictCapex.criteria.pi.deltaPct! / 100,
  });
  assert.ok(strictCapexAtPi.pi !== null && Math.abs(strictCapexAtPi.pi - 1.2) < 0.01);

  if (baseResult.irr.value !== null) {
    assert.ok(
      Math.abs(strictWacc.criteria.irr.thresholdValuePct! - (baseResult.irr.value - 4)) < 0.02,
      'WACC IRR ceiling must reflect the 4% spread above WACC',
    );
  }

  // Edge case: zero investment & zero working capital -> PI is not_applicable, NPV & IRR still solve safely
  const zeroInvProject: ProjectState = {
    ...sample,
    general: {
      ...sample.general,
      initialWorkingCapital: 0,
    },
    investments: [],
  };
  const zeroInvReport = computeBreakEvenAndSwitching(zeroInvProject);
  const zeroInvRev = zeroInvReport.switchingValues.find((s) => s.key === 'revenue')!;
  assert.equal(zeroInvRev.criteria.pi.status, 'not_applicable');
  assert.equal(zeroInvRev.criteria.npv.status, 'found');

  // Edge case: zero investment, zero working capital, and zero opex -> both PI & IRR WACC ceiling are not_applicable, NPV is always_feasible
  const pureInflowProject: ProjectState = {
    ...zeroInvProject,
    opex: [],
  };
  const pureInflowReport = computeBreakEvenAndSwitching(pureInflowProject);
  const pureInflowRev = pureInflowReport.switchingValues.find((s) => s.key === 'revenue')!;
  const pureInflowWacc = pureInflowReport.switchingValues.find((s) => s.key === 'wacc')!;
  assert.equal(pureInflowRev.criteria.pi.status, 'not_applicable');
  assert.equal(pureInflowRev.criteria.npv.status, 'always_feasible');
  assert.equal(pureInflowWacc.criteria.irr.status, 'not_applicable');
});

test('computeTornadoAnalysis and computeSensitivityMatrix2D produce valid sorted outputs', () => {
  const sample = createSampleProjectState();
  const baseResult = calculateFeasibility(sample);

  const tornado = computeTornadoAnalysis(sample, 20, baseResult);
  assert.ok(tornado.length >= 3);
  for (let i = 1; i < tornado.length; i++) {
    assert.ok(tornado[i - 1].spread >= tornado[i].spread, 'Tornado bars must be sorted descending by spread');
  }

  const matrixRevOpex = computeSensitivityMatrix2D(sample, 'revenue_vs_opex');
  assert.equal(matrixRevOpex.cells.length, 5);
  assert.equal(matrixRevOpex.cells[0].length, 5);
  assert.equal(matrixRevOpex.cells[2][2].isBaseCase, true);
  assert.ok(Math.abs(matrixRevOpex.cells[2][2].npv - baseResult.npv) < 1e-3);

  const matrixRevWacc = computeSensitivityMatrix2D(sample, 'revenue_vs_wacc');
  assert.equal(matrixRevWacc.cells[2][2].isBaseCase, true);
  assert.ok(Math.abs(matrixRevWacc.cells[2][2].npv - baseResult.npv) < 1e-3);
});

import {
  buildFallbackNarrativeMarkdown,
  buildNarrativePdfDocument,
  generateNarrativeMarkdownWithFallback,
  getCachedDetailedNarrative,
  isCompleteDetailedNarrative,
} from './narrativePdfBuilder';

test('buildFallbackNarrativeMarkdown and buildNarrativePdfDocument produce valid multi-page narrative PDFs', () => {
  const sample = createSampleProjectState();
  const sampleResult = calculateFeasibility(sample);

  const fallbackMd = buildFallbackNarrativeMarkdown(sample, sampleResult);
  assert.ok(fallbackMd.includes('## 1. Pendahuluan'));
  assert.ok(fallbackMd.includes('## 4. Evaluasi Kelayakan Finansial'));
  assert.ok(fallbackMd.includes('## 7. Risiko Utama'));

  const markdownWithTable = [
    fallbackMd,
    '',
    '### Ringkasan Skenario',
    '| Skenario | NPV | Status |',
    '| --- | --- | --- |',
    '| Moderat | Rp 1,2 M | Layak |',
    '| Pesimis | Rp 400 Jt | Layak |',
  ].join('\n');

  const doc = buildNarrativePdfDocument(sample, sampleResult, markdownWithTable);
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const header = new TextDecoder().decode(bytes.slice(0, 8));
  assert.ok(header.startsWith('%PDF-1.'), 'Expected valid PDF header');
  assert.ok(doc.getNumberOfPages() >= 2, 'Detailed 7-section narrative should span >= 2 pages');

  // Foreign currency display (USD) + empty loss case
  const usdEmpty: ProjectState = {
    ...sample,
    general: {
      ...sample.general,
      displayCurrency: 'USD',
    },
    revenues: [],
  };
  const usdRes = calculateFeasibility(usdEmpty);
  const usdMd = buildFallbackNarrativeMarkdown(usdEmpty, usdRes);
  const usdDoc = buildNarrativePdfDocument(usdEmpty, usdRes, usdMd);
  const usdBytes = new Uint8Array(usdDoc.output('arraybuffer'));
  assert.ok(new TextDecoder().decode(usdBytes.slice(0, 8)).startsWith('%PDF-1.'));
});

test('PDF exports (Infographic, Feasibility Report, Narrative) never truncate long sentences, titles, drivers, or risks into "..."', () => {
  const sample = createSampleProjectState();
  const longTitleSuffix = 'Tahap Akhir Proyek Nasional 2026';
  const longRevSuffix = 'Komponen Akhir Pendapatan Ekspor';
  const longAssumptionSuffix = 'Klausa Asumsi Strategis Selesai';
  const longRisk6Title = 'Risiko Keenam Kegagalan Rantai Dingin Distribusi Antar Pulau';
  const longRisk6Mitigation = 'Siapkan cold storage cadangan di pelabuhan utama dengan jaminan layanan penuh.';

  const stressState: ProjectState = {
    ...sample,
    general: {
      ...sample.general,
      projectName: `Pengembangan Kawasan Agroindustri Kopi & Kakao Terpadu Nusantara ${longTitleSuffix}`,
    },
    revenues: [
      {
        ...sample.revenues[0],
        name: `Ekspor Biji Kopi Specialty Grade-1 Kontrak Jangka Panjang Eropa ${longRevSuffix}`,
        inputMode: 'unit_price',
        unitLabel: 'kilogram bersih',
        unitPrice: 185_000,
        unitFrequency: 'monthly',
        yearlyVolumes: [4200, 4600, 5000, 5400, 5800],
      },
      ...sample.revenues.slice(1),
    ],
    notes: {
      businessAssumptions: `Asumsi kapasitas produksi awal 65% meningkat menjadi 90% pada tahun ketiga dengan kontrak offtake tetap dan pengamanan pasokan bahan baku nasional sehingga arus kas terjaga hingga ${longAssumptionSuffix}.`,
      targetMarket:
        'Pasar ekspor specialty coffee roaster di Jerman, Belanda, Jepang serta jaringan kafe premium domestik di seluruh kota besar Indonesia.',
      risks: [
        ...(sample.notes?.risks ?? []),
        {
          id: 'risk-4',
          level: 'Sedang',
          risk: 'Keterlambatan sertifikasi organik internasional untuk pasar ekspor',
          mitigation: 'Ajukan audit pra-sertifikasi enam bulan sebelum panen perdana dimulai.',
        },
        {
          id: 'risk-5',
          level: 'Rendah',
          risk: 'Kenaikan tarif angkutan kontainer antarkota pada musim puncak',
          mitigation: 'Gunakan kontrak tarif logistik tahunan dengan dua operator pelayaran.',
        },
        {
          id: 'risk-6',
          level: 'Tinggi',
          risk: longRisk6Title,
          mitigation: longRisk6Mitigation,
        },
      ],
    },
  };

  const stressResult = calculateFeasibility(stressState);

  const collectPdfStreamText = (doc: ReturnType<typeof buildPdfDocument>): string => {
    const pages = (doc as unknown as { internal: { pages: Array<string[] | undefined> } }).internal.pages;
    return pages
      .filter((p): p is string[] => Array.isArray(p))
      .map((p) => p.join('\n'))
      .join('\n');
  };

  const extractPdfRenderedText = (stream: string): string => {
    const tokens: string[] = [];
    const matches = stream.matchAll(/\(([^()]*)\)\s*Tj/g);
    for (const m of matches) {
      tokens.push(m[1].replace(/\\([()\\])/g, '$1'));
    }
    return tokens.join(' ').replace(/\s+/g, ' ');
  };

  // 1. Infographic PDF (strictly 2 pages max + zero "..." truncation)
  const infoDoc = buildInfographicPdfDocument(stressState, stressResult);
  assert.equal(infoDoc.getNumberOfPages(), 2, 'Infographic PDF must strictly be max 2 pages');
  const infoStream = collectPdfStreamText(infoDoc);
  const infoText = extractPdfRenderedText(infoStream);
  assert.equal(infoStream.includes('...'), false, 'Infographic PDF must not contain "..." truncation');
  assert.ok(infoText.includes(longTitleSuffix), 'Infographic PDF must retain full long project title');
  assert.ok(infoText.includes(longRevSuffix), 'Infographic PDF must retain full revenue driver name');
  assert.ok(infoText.includes(longAssumptionSuffix), 'Infographic PDF must retain full business assumptions');
  assert.ok(infoText.includes('jaminan layanan penuh'), 'Infographic PDF must retain all 6 risks & full mitigation');

  // Extreme 8-risk stress check for Infographic 2-page constraint
  const eightRiskState: ProjectState = {
    ...stressState,
    notes: {
      ...stressState.notes!,
      risks: [
        ...(stressState.notes?.risks ?? []),
        {
          id: 'risk-7',
          level: 'Sedang',
          risk: 'Volatilitas kurs valuta asing terhadap pendapatan ekspor bulanan',
          mitigation: 'Lakukan lindung nilai natural dan klausul penyesuaian harga triwulanan.',
        },
        {
          id: 'risk-8',
          level: 'Rendah',
          risk: 'Keterbatasan tenaga terampil sortasi mutu akhir di gudang daerah',
          mitigation: 'Sertifikasi operator lokal secara berkala sebelum musim panen puncak.',
        },
      ],
    },
  };
  const infoDoc8 = buildInfographicPdfDocument(eightRiskState, stressResult);
  assert.equal(infoDoc8.getNumberOfPages(), 2, 'Infographic PDF with 8 risks must still stay strictly 2 pages');
  const info8Stream = collectPdfStreamText(infoDoc8);
  const info8Text = extractPdfRenderedText(info8Stream);
  assert.equal(info8Stream.includes('...'), false, 'Infographic PDF (8 risks) must not contain "..."');
  assert.ok(info8Text.includes('musim panen puncak'), 'Infographic PDF (8 risks) must retain 8th risk mitigation');

  // 2. Full Feasibility Report PDF
  const reportDoc = buildPdfDocument(stressState, stressResult);
  assert.ok(reportDoc.getNumberOfPages() >= 5);
  const reportStream = collectPdfStreamText(reportDoc);
  const reportText = extractPdfRenderedText(reportStream);
  assert.equal(reportStream.includes('...'), false, 'Report PDF must not contain "..." truncation');
  assert.ok(reportText.includes(longTitleSuffix), 'Report PDF must retain full long project title');
  assert.ok(reportText.includes(longRevSuffix), 'Report PDF must retain full driver name in Tornado/tables');
  assert.ok(reportText.includes('jaminan layanan penuh'), 'Report PDF must retain full risk mitigation');

  // 3. Narrative PDF
  const narrativeMd = buildFallbackNarrativeMarkdown(stressState, stressResult);
  const narrativeDoc = buildNarrativePdfDocument(stressState, stressResult, narrativeMd);
  assert.ok(narrativeDoc.getNumberOfPages() >= 2);
  const narrativeStream = collectPdfStreamText(narrativeDoc);
  const narrativeText = extractPdfRenderedText(narrativeStream);
  assert.equal(narrativeStream.includes('...'), false, 'Narrative PDF must not contain "..." truncation');
  assert.ok(narrativeText.includes(longTitleSuffix), 'Narrative PDF must retain full long project title');
});

test('isCompleteDetailedNarrative and generateNarrativeMarkdownWithFallback reject mid-stream SSE errors or truncated outputs', async () => {
  const sample = createSampleProjectState();
  const sampleResult = calculateFeasibility(sample);
  const fullFallback = buildFallbackNarrativeMarkdown(sample, sampleResult);

  assert.equal(isCompleteDetailedNarrative(fullFallback), true);
  assert.equal(
    isCompleteDetailedNarrative(
      '## 1. Pendahuluan, Profil Proyek & Asumsi Dasar\n' +
        'Proyek dirancang menggunakan tingkat diskonto 12,00% dan tarif pajak 22,00% dengan fasilitas kompensasi rugi fisk',
    ),
    false,
  );

  const originalFetch = globalThis.fetch;
  try {
    // Case A: SSE stream emits partial text (>300 chars) then mid-stream error event
    const sseChunks = [
      `data: ${JSON.stringify({
        delta:
          '## 1. Pendahuluan, Profil Proyek & Asumsi Dasar\n' +
          'Proyek dirancang untuk menangkap peluang pasar nasional selama 5 tahun operasional. ' +
          'Dalam pemodelan finansial ini digunakan WACC 12,00% dan tarif pajak 22,00% dengan fasilitas kompensasi rugi fisk',
      })}\n\n`,
      `data: ${JSON.stringify({ error: 'Stream terputus di tengah.' })}\n\n`,
    ];

    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            for (const c of sseChunks) controller.enqueue(encoder.encode(c));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      )) as typeof fetch;

    const ctxKeyA = `test-ctx-err-${Date.now()}`;
    const resA = await generateNarrativeMarkdownWithFallback(
      sample,
      sampleResult,
      ctxKeyA,
      'Buatkan narasi lengkap',
    );
    assert.equal(resA.usedAi, false);
    assert.ok(resA.markdown.includes('## 7. Risiko Utama'));
    assert.equal(getCachedDetailedNarrative(ctxKeyA), null);

    // Case B: Stream closes without done:true even with 600+ chars
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({ delta: fullFallback.slice(0, 700) })}\n\n`,
              ),
            );
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      )) as typeof fetch;

    const ctxKeyB = `test-ctx-nodone-${Date.now()}`;
    const resB = await generateNarrativeMarkdownWithFallback(
      sample,
      sampleResult,
      ctxKeyB,
      'Buatkan narasi lengkap',
    );
    assert.equal(resB.usedAi, false);
    assert.ok(isCompleteDetailedNarrative(resB.markdown));
  } finally {
    globalThis.fetch = originalFetch;
  }
});



