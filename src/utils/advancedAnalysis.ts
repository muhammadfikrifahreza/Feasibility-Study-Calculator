import type { FeasibilityResult, ProjectState } from '../types/feasibility.ts';
import { calculateFeasibility, getCurrencyMultiplier } from './feasibilityEngine.ts';
import { getFrequencyMultiplier, getFrequencyShortLabel } from './unitPricing.ts';

export interface YearlyBreakEvenRow {
  yearIndex: number;
  calendarYear: number;
  projectedRevenue: number;
  fixedOpex: number;
  depreciation: number;
  revenueSharingRatePct: number;
  bepEbitdaRevenue: number | null;
  bepEbitRevenue: number | null;
  marginOfSafetyEbitdaPct: number | null;
  marginOfSafetyEbitPct: number | null;
}

export interface UnitBreakEvenSummary {
  itemName: string;
  unitLabel: string;
  frequencyLabel: string;
  plannedYear1Volume: number;
  bepEbitdaVolume: number | null;
  bepEbitVolume: number | null;
  effectiveUnitPriceIdr: number;
}

export type SwitchingStatus =
  | 'found'
  | 'always_feasible'
  | 'never_feasible'
  | 'not_applicable';

export type SwitchingCriterionKey = 'npv' | 'irr' | 'pi';

export interface SwitchingTargets {
  /** Target minimal NPV (dalam IDR), default 0 */
  targetNpv?: number;
  /** Target minimal IRR (%), default WACC proyek */
  targetIrrPct?: number;
  /** Target minimal Profitability Index (x), default 1.0 */
  targetPi?: number;
}

export interface SwitchingCriterionThreshold {
  criterion: SwitchingCriterionKey;
  label: string;
  targetDisplay: string;
  status: SwitchingStatus;
  /** Percentage delta from base case (e.g., -22.5 means -22.5%, +34.1 means +34.1%). For WACC, headroom in percentage points. */
  deltaPct: number | null;
  /** For WACC, exact maximum WACC %; for others, resulting multiplier % (e.g. 77.5% of baseline) */
  thresholdValuePct: number | null;
  isSafeBuffer: boolean;
  interpretation: string;
}

export interface SwitchingValueItem {
  key: 'revenue' | 'opex' | 'capex' | 'wacc';
  label: string;
  status: SwitchingStatus;
  /** Binding (strictest) percentage delta from base case. For WACC, headroom (maxWacc - currentWacc). */
  deltaPct: number | null;
  /** For WACC, the exact binding maximum WACC %; for others, the resulting multiplier % (e.g. 77.5% of baseline) */
  thresholdValuePct: number | null;
  baselineDisplay: string;
  interpretation: string;
  /** Breakdown batas aman untuk masing-masing sisi: NPV, IRR, dan Profitability Index */
  criteria: {
    npv: SwitchingCriterionThreshold;
    irr: SwitchingCriterionThreshold;
    pi: SwitchingCriterionThreshold;
  };
  /** Kriteria yang menjadi pembatas terketat (atau seluruhnya jika serempak) */
  bindingCriteria: SwitchingCriterionKey[];
}

export interface BreakEvenAndSwitchingReport {
  yearlyRows: YearlyBreakEvenRow[];
  avgProjectedRevenue: number;
  avgBepEbitdaRevenue: number | null;
  avgBepEbitRevenue: number | null;
  avgMarginOfSafetyEbitdaPct: number | null;
  avgMarginOfSafetyEbitPct: number | null;
  unitSummary: UnitBreakEvenSummary | null;
  switchingTargets: {
    targetNpv: number;
    targetIrrPct: number;
    targetPi: number;
  };
  switchingValues: SwitchingValueItem[];
}

function solveBisectionNullable(
  fn: (x: number) => number | null,
  lo: number,
  hi: number,
  iterations = 50,
): number {
  let a = lo;
  let b = hi;
  let fa = fn(a);
  if (fa === null || !Number.isFinite(fa)) {
    return (a + b) / 2;
  }

  for (let i = 0; i < iterations; i++) {
    const mid = (a + b) / 2;
    const fmid = fn(mid);
    if (fmid === null || !Number.isFinite(fmid)) {
      return mid;
    }
    if (Math.abs(fmid) < 1e-5 || Math.abs(b - a) < 1e-7) {
      return mid;
    }
    if ((fa >= 0 && fmid >= 0) || (fa < 0 && fmid < 0)) {
      a = mid;
      fa = fmid;
    } else {
      b = mid;
    }
  }
  return (a + b) / 2;
}

function formatCriterionLabel(criterion: SwitchingCriterionKey): string {
  if (criterion === 'npv') return 'NPV';
  if (criterion === 'irr') return 'IRR';
  return 'PI';
}

function formatTargetSummary(
  criterion: SwitchingCriterionKey,
  targetNpv: number,
  targetIrrPct: number,
  targetPi: number,
  isWaccVariable = false,
  currentWacc = 0,
): string {
  if (criterion === 'npv') {
    if (Math.abs(targetNpv) < 1) return 'NPV = Rp 0';
    const compact = Math.abs(targetNpv) >= 1_000_000_000
      ? `Rp ${(targetNpv / 1_000_000_000).toFixed(1).replace('.', ',')} M`
      : Math.abs(targetNpv) >= 1_000_000
        ? `Rp ${(targetNpv / 1_000_000).toFixed(1).replace('.', ',')} Jt`
        : `Rp ${Math.round(targetNpv).toLocaleString('id-ID')}`;
    return `NPV = ${compact}`;
  }
  if (criterion === 'irr') {
    if (isWaccVariable) {
      const margin = Math.max(0, targetIrrPct - currentWacc);
      return margin > 0.05
        ? `IRR >= WACC + ${margin.toFixed(1).replace('.', ',')}%`
        : 'IRR = WACC';
    }
    return `IRR = ${targetIrrPct.toFixed(1).replace('.', ',')}%`;
  }
  return `PI = ${targetPi.toFixed(2).replace('.', ',')}x`;
}

function formatPctComma(val: number, decimals = 1): string {
  return `${val.toFixed(decimals).replace('.', ',')}%`;
}

function computeIsSafeBuffer(
  key: SwitchingValueItem['key'],
  status: SwitchingStatus,
  deltaPct: number | null,
): boolean {
  if (status === 'always_feasible') return true;
  if (status !== 'found' || deltaPct === null) return false;
  return key === 'revenue' ? deltaPct < 0 : deltaPct > 0;
}

function buildCriterionInterpretation(
  key: SwitchingValueItem['key'],
  targetDisplay: string,
  status: SwitchingStatus,
  deltaPct: number | null,
  thresholdValuePct: number | null,
  baselineWaccPct: number,
): string {
  if (status === 'not_applicable') {
    if (key === 'opex') return 'Tidak ada item biaya operasional tetap untuk diuji.';
    if (key === 'capex') return 'Tidak ada item investasi/CapEx yang tercatat untuk diuji.';
    return `Kriteria ${targetDisplay} tidak terdefinisi pada struktur arus kas ini.`;
  }

  if (status === 'always_feasible') {
    if (key === 'revenue') {
      return `Tetap memenuhi ${targetDisplay} bahkan jika pendapatan turun hingga 100%.`;
    }
    if (key === 'wacc') {
      return `Tetap memenuhi ${targetDisplay} bahkan hingga tingkat diskonto/WACC > 300%.`;
    }
    if (key === 'opex') {
      return `Tetap memenuhi ${targetDisplay} hingga kenaikan biaya operasional +400%.`;
    }
    return `Tetap memenuhi ${targetDisplay} hingga kenaikan belanja modal (CapEx) +400%.`;
  }

  if (status === 'never_feasible') {
    if (key === 'revenue') {
      return `Pendapatan perlu naik lebih dari +400% untuk mencapai ${targetDisplay}.`;
    }
    if (key === 'wacc') {
      return `Pada tingkat diskonto 0% sekalipun, proyek belum mencapai ${targetDisplay}.`;
    }
    if (key === 'opex') {
      return `Meskipun biaya operasional ditekan hingga 0%, belum mencapai ${targetDisplay}.`;
    }
    return `Meskipun CapEx ditekan mendekati Rp 0, belum cukup memenuhi ${targetDisplay}.`;
  }

  if (key === 'wacc' && thresholdValuePct !== null && deltaPct !== null) {
    return deltaPct >= 0
      ? `WACC masih aman naik hingga ${formatPctComma(thresholdValuePct)} (+${formatPctComma(deltaPct)} dari ${formatPctComma(baselineWaccPct)}) sebelum menyentuh ${targetDisplay}.`
      : `Agar memenuhi ${targetDisplay}, WACC maksimal harus di bawah ${formatPctComma(thresholdValuePct)}.`;
  }

  if (deltaPct !== null) {
    if (key === 'revenue') {
      return deltaPct < 0
        ? `Pendapatan masih aman turun hingga ${formatPctComma(Math.abs(deltaPct))} sebelum menyentuh ${targetDisplay}.`
        : `Pendapatan harus naik minimal +${formatPctComma(deltaPct)} agar mencapai ${targetDisplay}.`;
    }
    if (key === 'opex') {
      return deltaPct >= 0
        ? `Biaya operasional boleh membengkak hingga +${formatPctComma(deltaPct)} sebelum menyentuh ${targetDisplay}.`
        : `Biaya operasional perlu dihemat minimal ${formatPctComma(Math.abs(deltaPct))} agar mencapai ${targetDisplay}.`;
    }
    return deltaPct >= 0
      ? `Belanja modal (CapEx) boleh naik hingga +${formatPctComma(deltaPct)} sebelum menyentuh ${targetDisplay}.`
      : `Belanja modal (CapEx) perlu diefisienkan minimal ${formatPctComma(Math.abs(deltaPct))} agar mencapai ${targetDisplay}.`;
  }

  return '-';
}

interface BracketSolveResult {
  status: SwitchingStatus;
  rootValue: number | null;
}

/**
 * Solves `evalDiff(x) = 0` over `[minX, maxX]` starting from `startX`,
 * safely handling regions where IRR or PI may return null.
 */
function solveScalarCriterion(params: {
  evalDiff: (x: number) => number | null;
  startX: number;
  minX: number;
  maxX: number;
  direction: 'increasing' | 'decreasing';
  downGrid: number[];
  upGrid: number[];
}): BracketSolveResult {
  const { evalDiff, startX, minX, maxX, direction, downGrid, upGrid } = params;
  const cache = new Map<number, number | null>();
  const sample = (x: number): number | null => {
    const key = Number(x.toFixed(8));
    if (cache.has(key)) return cache.get(key)!;
    const val = evalDiff(x);
    const normalized = val !== null && Number.isFinite(val) ? val : null;
    cache.set(key, normalized);
    return normalized;
  };

  const scanOrderedGrid = (grid: number[]): BracketSolveResult | null => {
    for (let i = 1; i < grid.length; i++) {
      const prevX = grid[i - 1];
      const currX = grid[i];
      const prevD = sample(prevX);
      const currD = sample(currX);

      if (prevD !== null && currD !== null) {
        if ((prevD >= 0 && currD < 0) || (prevD < 0 && currD >= 0)) {
          const lo = Math.min(prevX, currX);
          const hi = Math.max(prevX, currX);
          return { status: 'found', rootValue: solveBisectionNullable(sample, lo, hi) };
        }
      } else if (prevD !== null && currD === null) {
        // Transition from valid region into null domain (e.g. IRR no_sign_change)
        const steps = 24;
        let lastValidX = prevX;
        let lastValidD = prevD;
        for (let s = 1; s <= steps; s++) {
          const testX = prevX + ((currX - prevX) * s) / steps;
          const testD = sample(testX);
          if (testD !== null) {
            if ((lastValidD >= 0 && testD < 0) || (lastValidD < 0 && testD >= 0)) {
              const lo = Math.min(lastValidX, testX);
              const hi = Math.max(lastValidX, testX);
              return { status: 'found', rootValue: solveBisectionNullable(sample, lo, hi) };
            }
            lastValidX = testX;
            lastValidD = testD;
          } else {
            break;
          }
        }
      } else if (prevD === null && currD !== null) {
        // Transition from null domain into valid region
        const steps = 24;
        let firstValidX = currX;
        let firstValidD = currD;
        for (let s = steps - 1; s >= 0; s--) {
          const testX = prevX + ((currX - prevX) * s) / steps;
          const testD = sample(testX);
          if (testD !== null) {
            if ((firstValidD >= 0 && testD < 0) || (firstValidD < 0 && testD >= 0)) {
              const lo = Math.min(firstValidX, testX);
              const hi = Math.max(firstValidX, testX);
              return { status: 'found', rootValue: solveBisectionNullable(sample, lo, hi) };
            }
            firstValidX = testX;
            firstValidD = testD;
          } else {
            break;
          }
        }
        // If metric entered valid domain already feasible (e.g. jumped from -Inf/null straight >= 0)
        if (firstValidD >= 0) {
          return { status: 'found', rootValue: firstValidX };
        }
      }
    }
    return null;
  };

  const baseD = sample(startX);
  const fullChecks = [minX, startX, (minX + maxX) / 2, maxX];
  const checkAnyValid = (): boolean => {
    for (const x of fullChecks) {
      if (sample(x) !== null) return true;
    }
    for (const x of downGrid) {
      if (sample(x) !== null) return true;
    }
    for (const x of upGrid) {
      if (sample(x) !== null) return true;
    }
    return false;
  };

  if (direction === 'increasing') {
    if (baseD !== null && baseD >= 0) {
      const hit = scanOrderedGrid(downGrid);
      if (hit) return hit;
      const minD = sample(minX);
      if (minD !== null && minD >= 0) {
        return { status: 'always_feasible', rootValue: minX };
      }
      return checkAnyValid()
        ? { status: 'never_feasible', rootValue: null }
        : { status: 'not_applicable', rootValue: null };
    }
    // Base is unfeasible (< 0) or null -> scan upward toward maxX first
    const hitUp = scanOrderedGrid(upGrid);
    if (hitUp) return hitUp;
    // Also verify downward in case non-monotonic
    const hitDown = scanOrderedGrid(downGrid);
    if (hitDown) return hitDown;
    return checkAnyValid()
      ? { status: 'never_feasible', rootValue: null }
      : { status: 'not_applicable', rootValue: null };
  }

  // direction === 'decreasing'
  if (baseD !== null && baseD >= 0) {
    const hit = scanOrderedGrid(upGrid);
    if (hit) return hit;
    const maxD = sample(maxX);
    if (maxD !== null && maxD >= 0) {
      return { status: 'always_feasible', rootValue: maxX };
    }
    return checkAnyValid()
      ? { status: 'never_feasible', rootValue: null }
      : { status: 'not_applicable', rootValue: null };
  }

  const hitDown = scanOrderedGrid(downGrid);
  if (hitDown) return hitDown;
  const hitUp = scanOrderedGrid(upGrid);
  if (hitUp) return hitUp;
  return checkAnyValid()
    ? { status: 'never_feasible', rootValue: null }
    : { status: 'not_applicable', rootValue: null };
}

function aggregateSwitchingCriteria(params: {
  key: SwitchingValueItem['key'];
  label: string;
  baselineDisplay: string;
  baselineWaccPct: number;
  direction: 'increasing' | 'decreasing';
  criteria: {
    npv: SwitchingCriterionThreshold;
    irr: SwitchingCriterionThreshold;
    pi: SwitchingCriterionThreshold;
  };
}): SwitchingValueItem {
  const { key, label, baselineDisplay, baselineWaccPct, direction, criteria } = params;
  const allList = [criteria.npv, criteria.irr, criteria.pi];
  const applicable = allList.filter((c) => c.status !== 'not_applicable');

  if (applicable.length === 0) {
    return {
      key,
      label,
      status: 'not_applicable',
      deltaPct: null,
      thresholdValuePct: null,
      baselineDisplay,
      interpretation: criteria.npv.interpretation,
      criteria,
      bindingCriteria: [],
    };
  }

  const neverItems = applicable.filter((c) => c.status === 'never_feasible');
  if (neverItems.length > 0) {
    return {
      key,
      label,
      status: 'never_feasible',
      deltaPct: null,
      thresholdValuePct: null,
      baselineDisplay,
      interpretation: `${neverItems.map((c) => c.label).join(' & ')}: ${neverItems[0].interpretation}`,
      criteria,
      bindingCriteria: neverItems.map((c) => c.criterion),
    };
  }

  const foundItems = applicable.filter(
    (c) => c.status === 'found' && c.deltaPct !== null && c.thresholdValuePct !== null,
  );

  if (foundItems.length === 0) {
    // All applicable criteria are always_feasible
    const rep = applicable[0];
    return {
      key,
      label,
      status: 'always_feasible',
      deltaPct: rep.deltaPct,
      thresholdValuePct: rep.thresholdValuePct,
      baselineDisplay,
      interpretation: `Seluruh kriteria aktif (${applicable.map((c) => c.label).join(', ')}) tetap terpenuhi hingga batas ekstrim pengujian.`,
      criteria,
      bindingCriteria: applicable.map((c) => c.criterion),
    };
  }

  // Strictest binding threshold:
  // - For 'increasing' (revenue): LARGEST deltaPct (least negative drop or largest required gain)
  // - For 'decreasing' (opex, capex, wacc): SMALLEST deltaPct (smallest allowed rise or largest required cut)
  const strictest = foundItems.reduce((best, curr) => {
    if (direction === 'increasing') {
      return (curr.deltaPct ?? -Infinity) > (best.deltaPct ?? -Infinity) ? curr : best;
    }
    return (curr.deltaPct ?? Infinity) < (best.deltaPct ?? Infinity) ? curr : best;
  }, foundItems[0]);

  const tol = 0.15; // 0.15 percentage-point tie tolerance
  const bindingCriteria = foundItems
    .filter((c) => Math.abs((c.deltaPct ?? 0) - (strictest.deltaPct ?? 0)) <= tol)
    .map((c) => c.criterion);

  const bindingNames = bindingCriteria.map(formatCriterionLabel).join(' · ');
  const bindingTag =
    bindingCriteria.length === applicable.length
      ? `Seluruh kriteria (${bindingNames}) berbalik serempak`
      : `Pembatas terketat: ${bindingNames} (${strictest.targetDisplay})`;

  let adjustedLabel = label;
  if (key === 'revenue') {
    adjustedLabel =
      (strictest.deltaPct ?? 0) < 0 ? 'Batas Penurunan Pendapatan' : 'Kenaikan Pendapatan Minimal';
  } else if (key === 'opex') {
    adjustedLabel =
      (strictest.deltaPct ?? 0) >= 0 ? 'Batas Kenaikan Biaya Ops' : 'Penghematan Biaya Ops Minimal';
  } else if (key === 'capex') {
    adjustedLabel =
      (strictest.deltaPct ?? 0) >= 0
        ? 'Batas Kenaikan Investasi (CapEx)'
        : 'Penurunan Investasi (CapEx) Minimal';
  }

  const baseInterp = buildCriterionInterpretation(
    key,
    strictest.targetDisplay,
    'found',
    strictest.deltaPct,
    strictest.thresholdValuePct,
    baselineWaccPct,
  );

  return {
    key,
    label: adjustedLabel,
    status: 'found',
    deltaPct: strictest.deltaPct,
    thresholdValuePct: strictest.thresholdValuePct,
    baselineDisplay,
    interpretation: `${baseInterp} (${bindingTag}).`,
    criteria,
    bindingCriteria,
  };
}

export function computeBreakEvenAndSwitching(
  state: ProjectState,
  baseResult?: FeasibilityResult,
  targets?: SwitchingTargets,
): BreakEvenAndSwitchingReport {
  const result = baseResult ?? calculateFeasibility(state);
  const currentWacc = state.general.discountRate;
  const targetNpv =
    typeof targets?.targetNpv === 'number' && Number.isFinite(targets.targetNpv)
      ? targets.targetNpv
      : 0;
  const targetIrrPct =
    typeof targets?.targetIrrPct === 'number' && Number.isFinite(targets.targetIrrPct)
      ? targets.targetIrrPct
      : currentWacc;
  const targetPi =
    typeof targets?.targetPi === 'number' && Number.isFinite(targets.targetPi) && targets.targetPi > 0
      ? targets.targetPi
      : 1;

  const enableRevShare = Boolean(state.general.enableRevenueSharing);
  const revSharePct = enableRevShare
    ? Math.max(0, Math.min(100, state.general.revenueSharingRate ?? 0))
    : 0;
  const cmRatio = 1 - revSharePct / 100;

  const operatingRows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);
  const yearlyRows: YearlyBreakEvenRow[] = operatingRows.map((cf) => {
    const fixedOpex = Math.max(0, cf.totalOpex - cf.revenueSharing);
    const bepEbitdaRevenue = cmRatio > 1e-6 ? fixedOpex / cmRatio : null;
    const bepEbitRevenue = cmRatio > 1e-6 ? (fixedOpex + cf.depreciation) / cmRatio : null;
    const marginOfSafetyEbitdaPct =
      cf.totalRevenue > 1e-6 && bepEbitdaRevenue !== null
        ? ((cf.totalRevenue - bepEbitdaRevenue) / cf.totalRevenue) * 100
        : null;
    const marginOfSafetyEbitPct =
      cf.totalRevenue > 1e-6 && bepEbitRevenue !== null
        ? ((cf.totalRevenue - bepEbitRevenue) / cf.totalRevenue) * 100
        : null;

    return {
      yearIndex: cf.yearIndex,
      calendarYear: cf.calendarYear,
      projectedRevenue: cf.totalRevenue,
      fixedOpex,
      depreciation: cf.depreciation,
      revenueSharingRatePct: revSharePct,
      bepEbitdaRevenue,
      bepEbitRevenue,
      marginOfSafetyEbitdaPct,
      marginOfSafetyEbitPct,
    };
  });

  const count = yearlyRows.length || 1;
  const avgProjectedRevenue =
    yearlyRows.reduce((sum, r) => sum + r.projectedRevenue, 0) / count;
  const validEbitdaBeps = yearlyRows
    .map((r) => r.bepEbitdaRevenue)
    .filter((v): v is number => v !== null);
  const validEbitBeps = yearlyRows
    .map((r) => r.bepEbitRevenue)
    .filter((v): v is number => v !== null);

  const avgBepEbitdaRevenue =
    validEbitdaBeps.length > 0
      ? validEbitdaBeps.reduce((s, v) => s + v, 0) / validEbitdaBeps.length
      : null;
  const avgBepEbitRevenue =
    validEbitBeps.length > 0
      ? validEbitBeps.reduce((s, v) => s + v, 0) / validEbitBeps.length
      : null;

  const avgMarginOfSafetyEbitdaPct =
    avgProjectedRevenue > 1e-6 && avgBepEbitdaRevenue !== null
      ? ((avgProjectedRevenue - avgBepEbitdaRevenue) / avgProjectedRevenue) * 100
      : null;
  const avgMarginOfSafetyEbitPct =
    avgProjectedRevenue > 1e-6 && avgBepEbitRevenue !== null
      ? ((avgProjectedRevenue - avgBepEbitRevenue) / avgProjectedRevenue) * 100
      : null;

  // Unit-based BEP summary (if project has unit_price revenue items with positive Year 1 volume)
  let unitSummary: UnitBreakEvenSummary | null = null;
  const unitItems = state.revenues.filter(
    (r) =>
      r.inputMode === 'unit_price' &&
      (r.yearlyVolumes?.[0] ?? 0) > 0 &&
      (r.unitPrice ?? 0) > 0,
  );
  if (unitItems.length > 0 && yearlyRows[0]) {
    const primary = unitItems[0];
    const year1Row = yearlyRows[0];
    const freqMult = getFrequencyMultiplier(primary.unitFrequency);
    const fxMult = getCurrencyMultiplier(primary.currency, state.general);
    const plannedVolPerFreq = primary.yearlyVolumes?.[0] ?? 0;
    const effectivePricePerUnitIdr = (primary.unitPrice ?? 0) * fxMult;
    const primaryYear1Share =
      year1Row.projectedRevenue > 1e-6
        ? (plannedVolPerFreq * freqMult * effectivePricePerUnitIdr) / year1Row.projectedRevenue
        : 1;

    if (effectivePricePerUnitIdr > 0 && freqMult > 0 && primaryYear1Share > 0) {
      const bepEbitdaVol =
        year1Row.bepEbitdaRevenue !== null
          ? (year1Row.bepEbitdaRevenue * primaryYear1Share) /
            (effectivePricePerUnitIdr * freqMult)
          : null;
      const bepEbitVol =
        year1Row.bepEbitRevenue !== null
          ? (year1Row.bepEbitRevenue * primaryYear1Share) /
            (effectivePricePerUnitIdr * freqMult)
          : null;

      unitSummary = {
        itemName: primary.name || 'Produk Utama',
        unitLabel: primary.unitLabel?.trim() || 'unit',
        frequencyLabel: getFrequencyShortLabel(primary.unitFrequency),
        plannedYear1Volume: plannedVolPerFreq,
        bepEbitdaVolume: bepEbitdaVol,
        bepEbitVolume: bepEbitVol,
        effectiveUnitPriceIdr: effectivePricePerUnitIdr,
      };
    }
  }

  const downMultGrid = [
    1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2,
    0.15, 0.1, 0.05, 0.02, 0.005, 0.0001, 0,
  ];
  const downMultGridPositive = downMultGrid.filter((v) => v > 0);
  const upMultGrid = [
    1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.25, 2.5,
    2.75, 3.0, 3.5, 4.0, 4.5, 5.0,
  ];

  const extractMetric = (res: FeasibilityResult, criterion: SwitchingCriterionKey): number | null => {
    if (criterion === 'npv') return res.npv;
    if (criterion === 'irr') return res.irr.value;
    return res.pi;
  };

  const getTargetVal = (criterion: SwitchingCriterionKey): number => {
    if (criterion === 'npv') return targetNpv;
    if (criterion === 'irr') return targetIrrPct;
    return targetPi;
  };

  const buildMultiplierThreshold = (
    key: 'revenue' | 'opex' | 'capex',
    criterion: SwitchingCriterionKey,
    direction: 'increasing' | 'decreasing',
    isApplicable: boolean,
    evalOverride: (m: number) => FeasibilityResult,
  ): SwitchingCriterionThreshold => {
    const label = formatCriterionLabel(criterion);
    const targetDisplay = formatTargetSummary(
      criterion,
      targetNpv,
      targetIrrPct,
      targetPi,
      false,
      currentWacc,
    );
    if (!isApplicable) {
      return {
        criterion,
        label,
        targetDisplay,
        status: 'not_applicable',
        deltaPct: null,
        thresholdValuePct: null,
        isSafeBuffer: false,
        interpretation: buildCriterionInterpretation(key, targetDisplay, 'not_applicable', null, null, currentWacc),
      };
    }

    const target = getTargetVal(criterion);
    const minX = key === 'capex' && criterion === 'pi' && state.general.initialWorkingCapital <= 1e-6 ? 0.0001 : 0;
    const resCache = new Map<number, FeasibilityResult>();
    const getRes = (m: number): FeasibilityResult => {
      const k = Number(m.toFixed(8));
      if (Math.abs(k - 1) < 1e-8) return result;
      const existing = resCache.get(k);
      if (existing) return existing;
      const computed = evalOverride(m);
      resCache.set(k, computed);
      return computed;
    };

    const solved = solveScalarCriterion({
      evalDiff: (m) => {
        const val = extractMetric(getRes(m), criterion);
        return val !== null && Number.isFinite(val) ? val - target : null;
      },
      startX: 1,
      minX,
      maxX: 5,
      direction,
      downGrid: minX > 0 ? downMultGridPositive : downMultGrid,
      upGrid: upMultGrid,
    });

    if (solved.status === 'always_feasible') {
      const deltaPct = key === 'revenue' ? -100 : 400;
      const thresholdValuePct = key === 'revenue' ? 0 : 500;
      return {
        criterion,
        label,
        targetDisplay,
        status: 'always_feasible',
        deltaPct,
        thresholdValuePct,
        isSafeBuffer: true,
        interpretation: buildCriterionInterpretation(
          key,
          targetDisplay,
          'always_feasible',
          deltaPct,
          thresholdValuePct,
          currentWacc,
        ),
      };
    }

    if (solved.status === 'found' && solved.rootValue !== null) {
      const deltaPct = (solved.rootValue - 1) * 100;
      const thresholdValuePct = solved.rootValue * 100;
      return {
        criterion,
        label,
        targetDisplay,
        status: 'found',
        deltaPct,
        thresholdValuePct,
        isSafeBuffer: computeIsSafeBuffer(key, 'found', deltaPct),
        interpretation: buildCriterionInterpretation(
          key,
          targetDisplay,
          'found',
          deltaPct,
          thresholdValuePct,
          currentWacc,
        ),
      };
    }

    return {
      criterion,
      label,
      targetDisplay,
      status: solved.status,
      deltaPct: null,
      thresholdValuePct: null,
      isSafeBuffer: false,
      interpretation: buildCriterionInterpretation(key, targetDisplay, solved.status, null, null, currentWacc),
    };
  };

  // Pre-build cached single-variable evaluation wrappers so NPV, IRR, and PI share cached FeasibilityResult evaluations
  const makeCachedMultEval = (mode: 'revenue' | 'opex' | 'capex') => {
    const cache = new Map<number, FeasibilityResult>();
    return (m: number): FeasibilityResult => {
      const k = Number(m.toFixed(8));
      if (Math.abs(k - 1) < 1e-8) return result;
      const hit = cache.get(k);
      if (hit) return hit;
      const computed =
        mode === 'revenue'
          ? calculateFeasibility(state, { revenueMultiplier: m })
          : mode === 'opex'
            ? calculateFeasibility(state, { opexMultiplier: m })
            : calculateFeasibility(state, { capexMultiplier: m });
      cache.set(k, computed);
      return computed;
    };
  };

  const switchingValues: SwitchingValueItem[] = [];

  // 1. Revenue switching values across NPV, IRR, PI
  {
    const hasRevenue = result.totalRevenueNominal > 1e-6;
    const evalRev = makeCachedMultEval('revenue');
    const revCriteria = {
      npv: buildMultiplierThreshold('revenue', 'npv', 'increasing', hasRevenue, evalRev),
      irr: buildMultiplierThreshold('revenue', 'irr', 'increasing', hasRevenue, evalRev),
      pi: buildMultiplierThreshold('revenue', 'pi', 'increasing', hasRevenue, evalRev),
    };
    switchingValues.push(
      aggregateSwitchingCriteria({
        key: 'revenue',
        label: result.npv >= targetNpv ? 'Batas Penurunan Pendapatan' : 'Kenaikan Pendapatan Minimal',
        baselineDisplay: '100% rencana',
        baselineWaccPct: currentWacc,
        direction: 'increasing',
        criteria: revCriteria,
      }),
    );
  }

  // 2. OpEx switching values across NPV, IRR, PI
  {
    const hasOpex = result.totalOpexNominal - result.totalRevenueSharingNominal > 1e-6;
    const evalOpex = makeCachedMultEval('opex');
    const opexCriteria = {
      npv: buildMultiplierThreshold('opex', 'npv', 'decreasing', hasOpex, evalOpex),
      irr: buildMultiplierThreshold('opex', 'irr', 'decreasing', hasOpex, evalOpex),
      pi: buildMultiplierThreshold('opex', 'pi', 'decreasing', hasOpex, evalOpex),
    };
    switchingValues.push(
      aggregateSwitchingCriteria({
        key: 'opex',
        label: 'Batas Kenaikan Biaya Ops',
        baselineDisplay: hasOpex ? '100% rencana' : 'Rp 0',
        baselineWaccPct: currentWacc,
        direction: 'decreasing',
        criteria: opexCriteria,
      }),
    );
  }

  // 3. CapEx switching values across NPV, IRR, PI
  {
    const hasCapex = state.investments.some(
      (inv) =>
        (inv.timingMode === 'upfront' && inv.upfrontAmount > 0) ||
        (inv.timingMode === 'staged' && inv.stagedAmounts.some((a) => a > 0)),
    );
    const evalCapex = makeCachedMultEval('capex');
    const capexCriteria = {
      npv: buildMultiplierThreshold('capex', 'npv', 'decreasing', hasCapex, evalCapex),
      irr: buildMultiplierThreshold('capex', 'irr', 'decreasing', hasCapex, evalCapex),
      pi: buildMultiplierThreshold('capex', 'pi', 'decreasing', hasCapex, evalCapex),
    };
    switchingValues.push(
      aggregateSwitchingCriteria({
        key: 'capex',
        label: 'Batas Kenaikan Investasi (CapEx)',
        baselineDisplay: hasCapex ? '100% rencana' : 'Rp 0',
        baselineWaccPct: currentWacc,
        direction: 'decreasing',
        criteria: capexCriteria,
      }),
    );
  }

  // 4. Max WACC switching values across NPV, IRR, PI
  {
    const waccCache = new Map<number, FeasibilityResult>();
    const evalWacc = (ratePct: number): FeasibilityResult => {
      const k = Number(ratePct.toFixed(8));
      if (Math.abs(k - currentWacc) < 1e-8) return result;
      const hit = waccCache.get(k);
      if (hit) return hit;
      const computed = calculateFeasibility(state, { discountRateOverridePct: ratePct });
      waccCache.set(k, computed);
      return computed;
    };

    const upWaccGrid: number[] = [currentWacc];
    for (let r = Math.ceil(currentWacc) + 1; r <= 300; r += r < 40 ? 1 : r < 100 ? 2 : 5) {
      upWaccGrid.push(r);
    }
    if (upWaccGrid[upWaccGrid.length - 1] !== 300) upWaccGrid.push(300);

    const downWaccGrid: number[] = [currentWacc];
    for (let r = Math.floor(currentWacc) - 1; r >= 0; r -= 1) {
      downWaccGrid.push(r);
    }
    if (downWaccGrid[downWaccGrid.length - 1] !== 0) downWaccGrid.push(0);

    const solveWaccForMetric = (criterion: 'npv' | 'pi'): SwitchingCriterionThreshold => {
      const target = criterion === 'npv' ? targetNpv : targetPi;
      const targetDisplay = formatTargetSummary(
        criterion,
        targetNpv,
        targetIrrPct,
        targetPi,
        true,
        currentWacc,
      );
      const solved = solveScalarCriterion({
        evalDiff: (r) => {
          const val = extractMetric(evalWacc(r), criterion);
          return val !== null && Number.isFinite(val) ? val - target : null;
        },
        startX: currentWacc,
        minX: 0,
        maxX: 300,
        direction: 'decreasing',
        downGrid: downWaccGrid,
        upGrid: upWaccGrid,
      });

      if (solved.status === 'always_feasible') {
        const deltaPct = 300 - currentWacc;
        return {
          criterion,
          label: formatCriterionLabel(criterion),
          targetDisplay,
          status: 'always_feasible',
          deltaPct,
          thresholdValuePct: 300,
          isSafeBuffer: true,
          interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'always_feasible', deltaPct, 300, currentWacc),
        };
      }

      if (solved.status === 'found' && solved.rootValue !== null) {
        const maxWacc = solved.rootValue;
        const headroom = maxWacc - currentWacc;
        return {
          criterion,
          label: formatCriterionLabel(criterion),
          targetDisplay,
          status: 'found',
          deltaPct: headroom,
          thresholdValuePct: maxWacc,
          isSafeBuffer: headroom > 0,
          interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'found', headroom, maxWacc, currentWacc),
        };
      }

      return {
        criterion,
        label: formatCriterionLabel(criterion),
        targetDisplay,
        status: solved.status,
        deltaPct: null,
        thresholdValuePct: null,
        isSafeBuffer: false,
        interpretation: buildCriterionInterpretation('wacc', targetDisplay, solved.status, null, null, currentWacc),
      };
    };

    const buildWaccIrrThreshold = (): SwitchingCriterionThreshold => {
      const targetDisplay = formatTargetSummary(
        'irr',
        targetNpv,
        targetIrrPct,
        targetPi,
        true,
        currentWacc,
      );
      if (result.irr.value === null) {
        return {
          criterion: 'irr',
          label: 'IRR',
          targetDisplay,
          status: 'not_applicable',
          deltaPct: null,
          thresholdValuePct: null,
          isSafeBuffer: false,
          interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'not_applicable', null, null, currentWacc),
        };
      }
      const irrMargin = Math.max(0, targetIrrPct - currentWacc);
      const maxWacc = result.irr.value - irrMargin;
      if (maxWacc < 0) {
        return {
          criterion: 'irr',
          label: 'IRR',
          targetDisplay,
          status: 'never_feasible',
          deltaPct: null,
          thresholdValuePct: null,
          isSafeBuffer: false,
          interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'never_feasible', null, null, currentWacc),
        };
      }
      if (maxWacc > 300) {
        const deltaPct = 300 - currentWacc;
        return {
          criterion: 'irr',
          label: 'IRR',
          targetDisplay,
          status: 'always_feasible',
          deltaPct,
          thresholdValuePct: 300,
          isSafeBuffer: true,
          interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'always_feasible', deltaPct, 300, currentWacc),
        };
      }
      const headroom = maxWacc - currentWacc;
      return {
        criterion: 'irr',
        label: 'IRR',
        targetDisplay,
        status: 'found',
        deltaPct: headroom,
        thresholdValuePct: maxWacc,
        isSafeBuffer: headroom > 0,
        interpretation: buildCriterionInterpretation('wacc', targetDisplay, 'found', headroom, maxWacc, currentWacc),
      };
    };

    const waccCriteria = {
      npv: solveWaccForMetric('npv'),
      irr: buildWaccIrrThreshold(),
      pi: solveWaccForMetric('pi'),
    };

    switchingValues.push(
      aggregateSwitchingCriteria({
        key: 'wacc',
        label: 'Batas Maksimal WACC',
        baselineDisplay: `${currentWacc.toFixed(1)}%`,
        baselineWaccPct: currentWacc,
        direction: 'decreasing',
        criteria: waccCriteria,
      }),
    );
  }

  return {
    yearlyRows,
    avgProjectedRevenue,
    avgBepEbitdaRevenue,
    avgBepEbitRevenue,
    avgMarginOfSafetyEbitdaPct,
    avgMarginOfSafetyEbitPct,
    unitSummary,
    switchingTargets: {
      targetNpv,
      targetIrrPct,
      targetPi,
    },
    switchingValues,
  };
}

// ============================================================================
// 2. Tornado Diagram & 2D Sensitivity Matrix
// ============================================================================

export type TornadoCategory = 'revenue' | 'opex' | 'capex' | 'wacc';

export interface TornadoDriverItem {
  id: string;
  label: string;
  category: TornadoCategory;
  baseNpv: number;
  npvAtMinus: number;
  npvAtPlus: number;
  lowNpv: number;
  highNpv: number;
  /** Signed offsets relative to baseNpv for diverging horizontal bar chart */
  lowDelta: number;
  highDelta: number;
  spread: number;
}

export function computeTornadoAnalysis(
  state: ProjectState,
  deltaPct = 20,
  baseResult?: FeasibilityResult,
): TornadoDriverItem[] {
  const base = baseResult ?? calculateFeasibility(state);
  const baseNpv = base.npv;
  const minusMult = Math.max(0, 1 - deltaPct / 100);
  const plusMult = 1 + deltaPct / 100;

  const drivers: TornadoDriverItem[] = [];

  const pushDriver = (
    id: string,
    label: string,
    category: TornadoCategory,
    npvAtMinus: number,
    npvAtPlus: number,
  ) => {
    const lowNpv = Math.min(npvAtMinus, npvAtPlus);
    const highNpv = Math.max(npvAtMinus, npvAtPlus);
    const spread = highNpv - lowNpv;
    if (spread <= 1e-3) return;
    drivers.push({
      id,
      label,
      category,
      baseNpv,
      npvAtMinus,
      npvAtPlus,
      lowNpv,
      highNpv,
      lowDelta: lowNpv - baseNpv,
      highDelta: highNpv - baseNpv,
      spread,
    });
  };

  for (const rev of state.revenues) {
    const minus = calculateFeasibility(state, {
      itemRevenueMultipliers: { [rev.id]: minusMult },
    }).npv;
    const plus = calculateFeasibility(state, {
      itemRevenueMultipliers: { [rev.id]: plusMult },
    }).npv;
    pushDriver(`rev-${rev.id}`, `Pendapatan: ${rev.name || 'Sumber'}`, 'revenue', minus, plus);
  }

  for (const opex of state.opex) {
    const minus = calculateFeasibility(state, {
      itemOpexMultipliers: { [opex.id]: minusMult },
    }).npv;
    const plus = calculateFeasibility(state, {
      itemOpexMultipliers: { [opex.id]: plusMult },
    }).npv;
    pushDriver(`opex-${opex.id}`, `Biaya: ${opex.name || 'OpEx'}`, 'opex', minus, plus);
  }

  // CapEx aggregate
  {
    const minus = calculateFeasibility(state, { capexMultiplier: minusMult }).npv;
    const plus = calculateFeasibility(state, { capexMultiplier: plusMult }).npv;
    pushDriver('capex-total', 'Total Investasi (CapEx)', 'capex', minus, plus);
  }

  // WACC relative +-deltaPct (minimum 0%)
  if (state.general.discountRate > 0) {
    const waccMinus = Math.max(0, state.general.discountRate * minusMult);
    const waccPlus = state.general.discountRate * plusMult;
    const minus = calculateFeasibility(state, { discountRateOverridePct: waccMinus }).npv;
    const plus = calculateFeasibility(state, { discountRateOverridePct: waccPlus }).npv;
    pushDriver('wacc-rate', 'Tingkat Diskonto (WACC)', 'wacc', minus, plus);
  }

  return drivers.sort((a, b) => b.spread - a.spread);
}

export type MatrixMode = 'revenue_vs_opex' | 'revenue_vs_wacc';

export interface SensitivityMatrixCell {
  rowValue: number;
  colValue: number;
  npv: number;
  irr: number | null;
  overallFeasible: boolean;
  isBaseCase: boolean;
}

export interface SensitivityMatrix2D {
  mode: MatrixMode;
  rowLabel: string;
  colLabel: string;
  rowValues: number[]; // Revenue deltas e.g. [-20, -10, 0, 10, 20]
  colValues: number[]; // OpEx deltas OR absolute WACC %
  cells: SensitivityMatrixCell[][];
}

export function computeSensitivityMatrix2D(
  state: ProjectState,
  mode: MatrixMode = 'revenue_vs_opex',
): SensitivityMatrix2D {
  const revDeltas = [-20, -10, 0, 10, 20];

  if (mode === 'revenue_vs_opex') {
    const opexDeltas = [-20, -10, 0, 10, 20];
    const cells = revDeltas.map((revDelta) =>
      opexDeltas.map((opexDelta) => {
        const res = calculateFeasibility(state, {
          revenueMultiplier: 1 + revDelta / 100,
          opexMultiplier: 1 + opexDelta / 100,
        });
        return {
          rowValue: revDelta,
          colValue: opexDelta,
          npv: res.npv,
          irr: res.irr.value,
          overallFeasible: res.overallFeasible,
          isBaseCase: revDelta === 0 && opexDelta === 0,
        };
      }),
    );

    return {
      mode,
      rowLabel: 'Perubahan Pendapatan',
      colLabel: 'Perubahan Biaya Ops',
      rowValues: revDeltas,
      colValues: opexDeltas,
      cells,
    };
  }

  // revenue_vs_wacc: WACC offsets -4%, -2%, 0%, +2%, +4% around current WACC (clamped >= 0)
  const baseWacc = state.general.discountRate;
  const waccOffsets = [-4, -2, 0, 2, 4];
  const colValues = waccOffsets.map((off) =>
    Number(Math.max(0, baseWacc + off).toFixed(2)),
  );

  const cells = revDeltas.map((revDelta) =>
    waccOffsets.map((off, colIdx) => {
      const waccPct = colValues[colIdx];
      const res = calculateFeasibility(state, {
        revenueMultiplier: 1 + revDelta / 100,
        discountRateOverridePct: waccPct,
      });
      return {
        rowValue: revDelta,
        colValue: waccPct,
        npv: res.npv,
        irr: res.irr.value,
        overallFeasible: res.overallFeasible,
        isBaseCase: revDelta === 0 && off === 0,
      };
    }),
  );

  return {
    mode,
    rowLabel: 'Perubahan Pendapatan',
    colLabel: 'Tingkat Diskonto (WACC)',
    rowValues: revDeltas,
    colValues,
    cells,
  };
}
