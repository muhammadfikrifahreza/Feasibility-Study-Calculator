import type {
  CurrencyCode,
  FeasibilityResult,
  InvestmentItem,
  IrrResult,
  OperatingLineItem,
  PaybackResult,
  ProjectState,
  ScenarioComparisonItem,
  ScenarioConfig,
  SensitivityResult,
  ValidationErrors,
  YearlyCashFlow,
} from '../types/feasibility.ts';
import {
  DEFAULT_EXCHANGE_RATES,
  FOREIGN_CURRENCIES,
  resolveCurrencyRateToIdr,
  type ExchangeRateSourceInput,
} from './currencies.ts';
import { formatIndex, formatPercent, formatRupiah } from './formatters.ts';

export const DEFAULT_USD_TO_IDR_RATE = DEFAULT_EXCHANGE_RATES.USD;

export function resolveUsdToIdrRate(rate?: number): number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0
    ? rate
    : DEFAULT_USD_TO_IDR_RATE;
}

export function getCurrencyMultiplier(
  currency: CurrencyCode | undefined,
  rateSource?: ExchangeRateSourceInput,
): number {
  return resolveCurrencyRateToIdr(currency, rateSource);
}

/**
 * Ensures an array of numbers has exact target length, padding with fillValue.
 */
export function resizeNumberArray(arr: number[], targetLength: number, fillValue = 0): number[] {
  const result = new Array<number>(targetLength);
  for (let i = 0; i < targetLength; i++) {
    result[i] = i < arr.length && Number.isFinite(arr[i]) ? arr[i] : fillValue;
  }
  return result;
}

/**
 * Ensures an array of numbers has at least minLength elements without truncating
 * existing entries beyond minLength (preserves user inputs if duration is temporarily reduced).
 */
export function ensureMinArrayLength(arr: number[], minLength: number, fillValue = 0): number[] {
  const targetLength = Math.max(minLength, arr.length);
  return resizeNumberArray(arr, targetLength, fillValue);
}

/**
 * Computes escalated values for Year 1 .. Year N (length = duration).
 * Formula:
 *   When escalation applies:
 *     Year 1 = base[0]
 *     Year t >= 2 = base[t-1] * cumulativeFactor(t)
 *     where cumulativeFactor(1) = 1 and cumulativeFactor(t) = cumulativeFactor(t-1) * (1 + rate_t / 100).
 *   Note: When base[t] == base[0] for all t (quick-fill), this equals value_{t-1} * (1 + rate_t / 100).
 *   If the user manually edited individual years and chose NOT to apply escalation on top
 *   (to avoid double escalation), returns the raw yearlyValues directly.
 */
export function computeEscalatedSeries(
  item: OperatingLineItem,
  duration: number,
  sensitivityMultiplier = 1,
  currencyMultiplier = 1,
): number[] {
  const result = new Array<number>(duration);
  const shouldEscalate =
    item.escalationMode !== 'none' &&
    (!item.hasManualPerYearEdits || item.applyEscalationToManual);

  let cumulativeFactor = 1;
  const safeCurrencyMult =
    Number.isFinite(currencyMultiplier) && currencyMultiplier > 0 ? currencyMultiplier : 1;

  for (let t = 1; t <= duration; t++) {
    const idx = t - 1;
    const rawBase = Number.isFinite(item.yearlyValues[idx]) ? Math.max(0, item.yearlyValues[idx]) : 0;

    if (t >= 2 && shouldEscalate) {
      let rate = 0;
      if (item.escalationMode === 'fixed') {
        rate = Number.isFinite(item.fixedEscalationRate) ? item.fixedEscalationRate : 0;
      } else if (item.escalationMode === 'custom') {
        rate = Number.isFinite(item.customEscalationRates[idx]) ? item.customEscalationRates[idx] : 0;
      }
      cumulativeFactor *= Math.max(0, 1 + rate / 100);
    }

    const effective =
      (shouldEscalate ? rawBase * cumulativeFactor : rawBase) *
      sensitivityMultiplier *
      safeCurrencyMult;
    result[idx] = effective;
  }

  return result;
}

/**
 * Computes straight-line depreciation schedule for Year 0 .. Year duration (length = duration + 1).
 * Year 0 always has 0 depreciation.
 */
export function computeItemDepreciation(
  item: InvestmentItem,
  duration: number,
  currencyMultiplier = 1,
): {
  depreciationByYear: number[];
  investmentOutflowByYear: number[];
  totalSalvageAtEnd: number;
} {
  const depreciationByYear = new Array<number>(duration + 1).fill(0);
  const investmentOutflowByYear = new Array<number>(duration + 1).fill(0);
  const safeCurrencyMult =
    Number.isFinite(currencyMultiplier) && currencyMultiplier > 0 ? currencyMultiplier : 1;

  if (item.timingMode === 'upfront') {
    investmentOutflowByYear[0] =
      Math.max(0, Number.isFinite(item.upfrontAmount) ? item.upfrontAmount : 0) * safeCurrencyMult;
  } else {
    for (let t = 0; t <= duration; t++) {
      const amt = item.stagedAmounts[t];
      investmentOutflowByYear[t] =
        Math.max(0, Number.isFinite(amt) ? amt : 0) * safeCurrencyMult;
    }
  }

  const totalCost = investmentOutflowByYear.reduce((sum, val) => sum + val, 0);
  const salvage =
    Math.max(0, Number.isFinite(item.salvageValue) ? item.salvageValue : 0) * safeCurrencyMult;
  const effectiveSalvage = Math.min(totalCost, salvage);
  const usefulLife = Math.max(1, Math.round(Number.isFinite(item.usefulLife) ? item.usefulLife : 1));

  if (item.isDepreciable && totalCost > effectiveSalvage) {
    const depreciableRatio = (totalCost - effectiveSalvage) / totalCost;

    for (let k = 0; k <= duration; k++) {
      const tranche = investmentOutflowByYear[k];
      if (tranche <= 0) continue;

      const trancheDepreciable = tranche * depreciableRatio;
      const annualDep = trancheDepreciable / usefulLife;

      // Year 0 tranche depreciates starting Year 1 .. usefulLife
      // Year k >= 1 tranche depreciates starting Year k+1 .. k+usefulLife
      const startYear = k === 0 ? 1 : k + 1;
      const endYear = Math.min(duration, (k === 0 ? 0 : k) + usefulLife);

      for (let t = startYear; t <= endYear; t++) {
        depreciationByYear[t] += annualDep;
      }
    }
  }

  return {
    depreciationByYear,
    investmentOutflowByYear,
    totalSalvageAtEnd: item.isDepreciable || salvage > 0 ? effectiveSalvage : 0,
  };
}

/**
 * Computes NPV at a given decimal discount rate r (e.g. 0.12 for 12%).
 */
export function computeNpvAtRate(cashFlows: number[], rateDecimal: number): number {
  if (rateDecimal <= -1) return Number.NaN;
  let npv = 0;
  for (let t = 0; t < cashFlows.length; t++) {
    npv += cashFlows[t] / Math.pow(1 + rateDecimal, t);
  }
  return npv;
}

function computeNpvDerivativeAtRate(cashFlows: number[], rateDecimal: number): number {
  let deriv = 0;
  for (let t = 1; t < cashFlows.length; t++) {
    deriv -= (t * cashFlows[t]) / Math.pow(1 + rateDecimal, t + 1);
  }
  return deriv;
}

/**
 * Computes Internal Rate of Return (IRR) using Newton-Raphson with a bracketed Bisection fallback.
 * Returns percentage (e.g., 18.5 means 18.5%).
 */
export function computeIrr(cashFlows: number[], hintRatePct = 12): IrrResult {
  const hasPositive = cashFlows.some((cf) => cf > 1e-6);
  const hasNegative = cashFlows.some((cf) => cf < -1e-6);

  if (!hasPositive || !hasNegative) {
    return {
      value: null,
      status: 'no_sign_change',
      message:
        'IRR tidak ditemukan karena arus kas tidak memiliki kombinasi arus keluar negatif dan arus masuk positif.',
    };
  }

  // Attempt 1: Newton-Raphson from reasonable guesses
  const guesses = [hintRatePct / 100, 0.1, 0.25, 0.0, -0.2, 0.5];
  for (const initialGuess of guesses) {
    let r = Math.max(-0.95, Math.min(9.5, initialGuess));
    let converged = false;

    for (let iter = 0; iter < 100; iter++) {
      const f = computeNpvAtRate(cashFlows, r);
      const df = computeNpvDerivativeAtRate(cashFlows, r);

      if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-12) {
        break;
      }

      if (Math.abs(f) < 1e-6) {
        converged = true;
        break;
      }

      const nextR = r - f / df;
      if (!Number.isFinite(nextR) || nextR <= -0.99 || nextR > 10) {
        break;
      }

      if (Math.abs(nextR - r) < 1e-9 && Math.abs(computeNpvAtRate(cashFlows, nextR)) < 1e-4) {
        r = nextR;
        converged = true;
        break;
      }
      r = nextR;
    }

    if (converged && r > -0.99 && r <= 10) {
      return {
        value: r * 100,
        status: 'found',
        message: 'IRR berhasil dihitung menggunakan metode numerik.',
      };
    }
  }

  // Attempt 2: Grid scan + Bisection fallback over [-0.98, 10.0]
  const samplePoints: number[] = [];
  for (let r = -0.98; r < 0.0; r += 0.01) samplePoints.push(r);
  for (let r = 0.0; r < 1.0; r += 0.005) samplePoints.push(r);
  for (let r = 1.0; r <= 10.0; r += 0.02) samplePoints.push(r);

  let bracketLow: number | null = null;
  let bracketHigh: number | null = null;

  for (let i = 0; i < samplePoints.length - 1; i++) {
    const a = samplePoints[i];
    const b = samplePoints[i + 1];
    const fa = computeNpvAtRate(cashFlows, a);
    const fb = computeNpvAtRate(cashFlows, b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;

    if (Math.abs(fa) < 1e-6) {
      return {
        value: a * 100,
        status: 'found',
        message: 'IRR berhasil dihitung menggunakan metode numerik.',
      };
    }

    if (fa * fb < 0) {
      bracketLow = a;
      bracketHigh = b;
      // Prefer positive root closest to standard business range if one exists
      if (a >= -0.05) break;
    }
  }

  if (bracketLow !== null && bracketHigh !== null) {
    let lo = bracketLow;
    let hi = bracketHigh;
    let fLo = computeNpvAtRate(cashFlows, lo);

    for (let iter = 0; iter < 100; iter++) {
      const mid = (lo + hi) / 2;
      const fMid = computeNpvAtRate(cashFlows, mid);
      if (Math.abs(fMid) < 1e-7 || Math.abs(hi - lo) < 1e-10) {
        return {
          value: mid * 100,
          status: 'found',
          message: 'IRR berhasil dihitung dengan metode bisection.',
        };
      }
      if (fLo * fMid <= 0) {
        hi = mid;
      } else {
        lo = mid;
        fLo = fMid;
      }
    }

    return {
      value: ((lo + hi) / 2) * 100,
      status: 'found',
      message: 'IRR berhasil dihitung dengan metode bisection.',
    };
  }

  return {
    value: null,
    status: 'not_convergent',
    message: 'IRR tidak konvergen dalam rentang wajar (-98% hingga 1000%).',
  };
}

/**
 * Computes Payback Period with linear interpolation in "X tahun Y bulan" format.
 */
export function computePaybackPeriod(
  cumulativeSeries: number[],
  duration: number,
): PaybackResult {
  if (cumulativeSeries.length === 0) {
    return {
      achieved: false,
      totalYears: null,
      years: 0,
      months: 0,
      formatted: 'Tidak tercapai',
    };
  }

  // Edge case: Year 0 cumulative CF >= 0 and stays >= 0
  if (cumulativeSeries[0] >= 0) {
    const dipsNegative = cumulativeSeries.some((v) => v < 0);
    if (!dipsNegative) {
      return {
        achieved: true,
        totalYears: 0,
        years: 0,
        months: 0,
        formatted: '0 tahun 0 bulan',
      };
    }
  }

  for (let t = 1; t < cumulativeSeries.length; t++) {
    const prev = cumulativeSeries[t - 1];
    const curr = cumulativeSeries[t];
    if (prev < 0 && curr >= 0) {
      const span = curr - prev;
      const fraction = span > 0 ? Math.abs(prev) / span : 0;
      const totalYears = (t - 1) + fraction;
      let years = Math.floor(totalYears);
      let months = Math.round((totalYears - years) * 12);
      if (months >= 12) {
        years += 1;
        months = 0;
      }
      return {
        achieved: true,
        totalYears,
        years,
        months,
        formatted: `${years} tahun ${months} bulan`,
      };
    }
  }

  return {
    achieved: false,
    totalYears: null,
    years: 0,
    months: 0,
    formatted: `Tidak tercapai (> ${duration} thn)`,
  };
}

export interface FeasibilityCalculationOptions {
  revenueMultiplier?: number;
  opexMultiplier?: number;
  capexMultiplier?: number;
  discountRateOverridePct?: number;
  itemRevenueMultipliers?: Record<string, number>;
  itemOpexMultipliers?: Record<string, number>;
  itemInvestmentMultipliers?: Record<string, number>;
}

/**
 * Full Feasibility Study Calculation Engine.
 */
export function calculateFeasibility(
  state: ProjectState,
  options?: FeasibilityCalculationOptions,
): FeasibilityResult {
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const baseYear = Math.round(state.general.baseYear || new Date().getFullYear());
  const rawDiscountRate =
    options?.discountRateOverridePct !== undefined
      ? options.discountRateOverridePct
      : state.general.discountRate;
  const discountRatePct = Number.isFinite(rawDiscountRate) ? rawDiscountRate : 0;
  const discountRate = discountRatePct / 100;
  const taxRatePct = Math.max(0, Number.isFinite(state.general.taxRate) ? state.general.taxRate : 0);
  const taxRate = taxRatePct / 100;
  const initialWorkingCapital = Math.max(
    0,
    Number.isFinite(state.general.initialWorkingCapital) ? state.general.initialWorkingCapital : 0,
  );
  const enableRevenueSharing = Boolean(state.general.enableRevenueSharing);
  const revenueSharingRatePct = enableRevenueSharing
    ? Math.max(
        0,
        Math.min(
          100,
          Number.isFinite(state.general.revenueSharingRate)
            ? (state.general.revenueSharingRate ?? 0)
            : 0,
        ),
      )
    : 0;
  const revenueSharingRate = revenueSharingRatePct / 100;

  const revenueMultiplier = options?.revenueMultiplier ?? 1;
  const opexMultiplier = options?.opexMultiplier ?? 1;
  const capexMultiplier = options?.capexMultiplier ?? 1;

  // Precompute escalated series for revenues and opex (Years 1..duration, converted to IDR)
  const revenueSchedules = state.revenues.map((item) => {
    const itemMult = options?.itemRevenueMultipliers?.[item.id] ?? 1;
    return {
      id: item.id,
      name: item.name || 'Sumber Pendapatan',
      values: computeEscalatedSeries(
        item,
        duration,
        revenueMultiplier * itemMult,
        getCurrencyMultiplier(item.currency, state.general),
      ),
    };
  });

  const opexSchedules = state.opex.map((item) => {
    const itemMult = options?.itemOpexMultipliers?.[item.id] ?? 1;
    return {
      id: item.id,
      name: item.name || 'Biaya Operasional',
      values: computeEscalatedSeries(
        item,
        duration,
        opexMultiplier * itemMult,
        getCurrencyMultiplier(item.currency, state.general),
      ),
    };
  });

  // Precompute investments & depreciation (Years 0..duration, converted to IDR)
  const investmentSchedules = state.investments.map((item) => {
    const itemMult = options?.itemInvestmentMultipliers?.[item.id] ?? 1;
    return computeItemDepreciation(
      item,
      duration,
      getCurrencyMultiplier(item.currency, state.general) * capexMultiplier * itemMult,
    );
  });

  const totalSalvageAtEnd = investmentSchedules.reduce((sum, s) => sum + s.totalSalvageAtEnd, 0);

  const cashFlows: YearlyCashFlow[] = [];
  let cumulativeCashFlow = 0;
  let cumulativePv = 0;
  let accumulatedLoss = 0;

  let pvOperatingInflow = 0;
  let pvInvestment = 0;
  let totalInvestmentNominal = 0;
  let totalRevenueNominal = 0;
  let totalOpexNominal = 0;
  let totalRevenueSharingNominal = 0;
  let totalNetProfitNominal = 0;

  for (let t = 0; t <= duration; t++) {
    const calendarYear = baseYear + t;

    const revenuesBySource = revenueSchedules.map((src) => ({
      id: src.id,
      name: src.name,
      amount: t === 0 ? 0 : src.values[t - 1],
    }));
    const totalRevenue = revenuesBySource.reduce((sum, r) => sum + r.amount, 0);

    const opexByItem = opexSchedules.map((item) => ({
      id: item.id,
      name: item.name,
      amount: t === 0 ? 0 : item.values[t - 1],
    }));
    const totalFixedOpex = opexByItem.reduce((sum, o) => sum + o.amount, 0);
    const revenueSharing = t === 0 ? 0 : totalRevenue * revenueSharingRate;
    const totalOpex = totalFixedOpex + revenueSharing;

    const ebitda = totalRevenue - totalOpex;

    const depreciation =
      t === 0
        ? 0
        : investmentSchedules.reduce((sum, sched) => sum + sched.depreciationByYear[t], 0);

    const ebtBeforeCarry = t === 0 ? 0 : ebitda - depreciation;

    let lossCarriedApplied = 0;
    let taxableIncome = ebtBeforeCarry;
    let tax = 0;

    if (t >= 1) {
      if (state.general.enableLossCarryForward) {
        if (ebtBeforeCarry < 0) {
          accumulatedLoss += Math.abs(ebtBeforeCarry);
          taxableIncome = ebtBeforeCarry;
          tax = 0;
        } else {
          lossCarriedApplied = Math.min(ebtBeforeCarry, accumulatedLoss);
          accumulatedLoss -= lossCarriedApplied;
          taxableIncome = ebtBeforeCarry - lossCarriedApplied;
          tax = taxableIncome * taxRate;
        }
      } else {
        taxableIncome = ebtBeforeCarry;
        tax = taxableIncome > 0 ? taxableIncome * taxRate : 0;
      }
    }

    const netIncome = t === 0 ? 0 : ebtBeforeCarry - tax;

    const itemInvestmentOutflow = investmentSchedules.reduce(
      (sum, sched) => sum + sched.investmentOutflowByYear[t],
      0,
    );
    const workingCapitalOutflow = t === 0 ? initialWorkingCapital : 0;
    const investmentOutflow = itemInvestmentOutflow + workingCapitalOutflow;

    const salvageInflow = t === duration ? totalSalvageAtEnd : 0;
    const workingCapitalReturnInflow =
      t === duration && state.general.returnWorkingCapital ? initialWorkingCapital : 0;

    const operatingCashFlow =
      t === 0
        ? 0
        : totalRevenue - totalOpex - tax + salvageInflow + workingCapitalReturnInflow;

    const netCashFlow =
      t === 0
        ? -investmentOutflow
        : operatingCashFlow - investmentOutflow;

    cumulativeCashFlow += netCashFlow;

    const discountFactor = discountRate > -1 ? 1 / Math.pow(1 + discountRate, t) : 0;
    const pvCashFlow = netCashFlow * discountFactor;
    cumulativePv += pvCashFlow;

    pvOperatingInflow += operatingCashFlow * discountFactor;
    pvInvestment += investmentOutflow * discountFactor;
    totalInvestmentNominal += investmentOutflow;
    totalRevenueNominal += totalRevenue;
    totalOpexNominal += totalOpex;
    totalRevenueSharingNominal += revenueSharing;
    totalNetProfitNominal += netIncome;

    cashFlows.push({
      yearIndex: t,
      calendarYear,
      revenuesBySource,
      totalRevenue,
      opexByItem,
      revenueSharing,
      totalOpex,
      ebitda,
      depreciation,
      ebtBeforeCarry,
      lossCarriedApplied,
      taxableIncome,
      tax,
      netIncome,
      investmentOutflow,
      salvageInflow,
      workingCapitalReturnInflow,
      operatingCashFlow,
      netCashFlow,
      cumulativeCashFlow,
      discountFactor,
      pvCashFlow,
      cumulativePv,
    });
  }

  const npv = cumulativePv;
  const netCashFlowSeries = cashFlows.map((c) => c.netCashFlow);
  const irr = computeIrr(netCashFlowSeries, discountRatePct);

  const simplePayback = computePaybackPeriod(
    cashFlows.map((c) => c.cumulativeCashFlow),
    duration,
  );
  const discountedPayback = computePaybackPeriod(
    cashFlows.map((c) => c.cumulativePv),
    duration,
  );

  const pi = pvInvestment > 1e-6 ? pvOperatingInflow / pvInvestment : null;

  const isNpvFeasible = npv > 0;
  const isIrrFeasible = irr.value !== null && irr.value > discountRatePct;
  const isPiFeasible = pi !== null ? pi > 1 : npv > 0;
  const isPaybackFeasible =
    simplePayback.achieved &&
    simplePayback.totalYears !== null &&
    simplePayback.totalYears <= duration;

  // Overall feasibility follows core financial criteria: NPV > 0, IRR > WACC (when available), PI > 1
  const overallFeasible =
    isNpvFeasible &&
    (irr.value === null ? true : isIrrFeasible) &&
    (pi === null ? true : isPiFeasible);

  const projectLabel = state.general.projectName.trim() || 'Proyek ini';
  const irrText =
    irr.value !== null
      ? `IRR sebesar ${formatPercent(irr.value)} (${isIrrFeasible ? 'lebih tinggi' : 'lebih rendah'} dari discount rate/WACC ${formatPercent(discountRatePct)})`
      : `IRR tidak dapat dikonvergensi (${irr.message.toLowerCase()})`;
  const piText =
    pi !== null
      ? `Profitability Index (PI) sebesar ${formatIndex(pi)} (${pi > 1 ? '> 1,00' : '<= 1,00'})`
      : 'Profitability Index tidak terdefinisi karena tidak ada arus investasi';
  const paybackText = simplePayback.achieved
    ? `modal investasi kembali dalam ${simplePayback.formatted} (sederhana) atau ${discountedPayback.achieved ? discountedPayback.formatted : 'belum tercapai dalam periode proyek'} (terdiskonto)`
    : `modal investasi belum dapat kembali dalam periode analisis ${duration} tahun`;

  const conclusion = overallFeasible
    ? `${projectLabel} dinyatakan LAYAK secara finansial karena menghasilkan Net Present Value (NPV) positif sebesar ${formatRupiah(npv)}, ${irrText}, serta ${piText}. Selain itu, ${paybackText} dengan total investasi awal dan bertahap sebesar ${formatRupiah(totalInvestmentNominal)} selama horizon ${duration} tahun.`
    : `${projectLabel} dinyatakan TIDAK LAYAK secara finansial pada skenario saat ini karena menghasilkan Net Present Value (NPV) sebesar ${formatRupiah(npv)} (<= Rp 0 atau indikator pengembalian belum memenuhi ambang batas), ${irrText}, serta ${piText}. Secara arus kas, ${paybackText}; disarankan meninjau ulang struktur biaya, target pendapatan, atau besaran investasi awal.`;

  return {
    cashFlows,
    npv,
    irr,
    simplePayback,
    discountedPayback,
    pi,
    pvOperatingInflow,
    pvInvestment,
    totalInvestmentNominal,
    totalRevenueNominal,
    totalOpexNominal,
    totalRevenueSharingNominal,
    totalNetProfitNominal,
    isNpvFeasible,
    isIrrFeasible,
    isPiFeasible,
    isPaybackFeasible,
    overallFeasible,
    conclusion,
  };
}

export function calculateSensitivityResult(
  state: ProjectState,
  revenueDeltaPct: number,
  opexDeltaPct: number,
): SensitivityResult {
  const res = calculateFeasibility(state, {
    revenueMultiplier: 1 + revenueDeltaPct / 100,
    opexMultiplier: 1 + opexDeltaPct / 100,
  });
  return {
    revenueDeltaPct,
    opexDeltaPct,
    npv: res.npv,
    irr: res.irr,
    pi: res.pi,
    overallFeasible: res.overallFeasible,
  };
}

export const DEFAULT_SCENARIOS: ScenarioConfig[] = [
  { key: 'pessimistic', label: 'Pesimis', revenueDeltaPct: -15, opexDeltaPct: 10 },
  { key: 'moderate', label: 'Moderat (Dasar)', revenueDeltaPct: 0, opexDeltaPct: 0 },
  { key: 'optimistic', label: 'Optimis', revenueDeltaPct: 15, opexDeltaPct: -5 },
];

export function calculateScenarioComparison(
  state: ProjectState,
  scenarios: ScenarioConfig[] = DEFAULT_SCENARIOS,
): ScenarioComparisonItem[] {
  return scenarios.map((config) => ({
    config,
    result: calculateFeasibility(state, {
      revenueMultiplier: Math.max(0, 1 + config.revenueDeltaPct / 100),
      opexMultiplier: Math.max(0, 1 + config.opexDeltaPct / 100),
    }),
  }));
}

export function validateProjectState(state: ProjectState): ValidationErrors {
  const general: ValidationErrors['general'] = {};
  const revenues: Record<string, string[]> = {};
  const investments: Record<string, string[]> = {};
  const opex: Record<string, string[]> = {};

  if (!state.general.projectName.trim()) {
    general.projectName = 'Nama proyek wajib diisi.';
  }
  if (!Number.isFinite(state.general.duration) || state.general.duration < 1 || state.general.duration > 30) {
    general.duration = 'Umur proyek harus antara 1 hingga 30 tahun.';
  }
  if (!Number.isFinite(state.general.baseYear) || state.general.baseYear < 1900 || state.general.baseYear > 2100) {
    general.baseYear = 'Tahun dasar harus antara 1900 hingga 2100.';
  }
  if (!Number.isFinite(state.general.discountRate) || state.general.discountRate < 0 || state.general.discountRate > 200) {
    general.discountRate = 'Discount rate / WACC harus berupa angka antara 0% hingga 200%.';
  }
  if (!Number.isFinite(state.general.taxRate) || state.general.taxRate < 0 || state.general.taxRate > 100) {
    general.taxRate = 'Tarif pajak harus berupa angka antara 0% hingga 100%.';
  }
  if (!Number.isFinite(state.general.initialWorkingCapital) || state.general.initialWorkingCapital < 0) {
    general.initialWorkingCapital = 'Modal kerja awal tidak boleh negatif.';
  }
  if (state.general.enableRevenueSharing) {
    const rate = state.general.revenueSharingRate ?? 0;
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      general.revenueSharingRate = 'Persentase revenue sharing harus antara 0% hingga 100%.';
    }
  }
  if (state.general.usdToIdrRate !== undefined) {
    const fx = state.general.usdToIdrRate;
    if (!Number.isFinite(fx) || fx <= 0 || fx > 1_000_000) {
      general.usdToIdrRate = 'Kurs USD ke IDR harus lebih besar dari Rp 0.';
    }
  }
  if (state.general.exchangeRates) {
    for (const code of FOREIGN_CURRENCIES) {
      const rate = state.general.exchangeRates[code];
      if (rate !== undefined && (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000)) {
        general.exchangeRates = `Kurs ${code} ke IDR harus berada di antara Rp 1 hingga Rp 1.000.000.`;
        if (code === 'USD' && !general.usdToIdrRate) {
          general.usdToIdrRate = 'Kurs USD ke IDR harus lebih besar dari Rp 0.';
        }
        break;
      }
    }
  }

  const activeDuration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));

  for (const rev of state.revenues) {
    const errs: string[] = [];
    if (!rev.name.trim()) errs.push('Nama sumber pendapatan wajib diisi.');
    if (rev.yearlyValues.slice(0, activeDuration).some((v) => !Number.isFinite(v) || v < 0)) {
      errs.push('Nilai pendapatan per tahun tidak boleh negatif.');
    }
    if (rev.escalationMode === 'fixed' && (!Number.isFinite(rev.fixedEscalationRate) || rev.fixedEscalationRate < -100)) {
      errs.push('Persentase eskalasi tidak valid (minimal -100%).');
    }
    if (errs.length > 0) revenues[rev.id] = errs;
  }

  for (const inv of state.investments) {
    const errs: string[] = [];
    if (!inv.name.trim()) errs.push('Nama item investasi wajib diisi.');
    if (inv.timingMode === 'upfront' && (!Number.isFinite(inv.upfrontAmount) || inv.upfrontAmount < 0)) {
      errs.push('Nominal investasi tidak boleh negatif.');
    }
    if (
      inv.timingMode === 'staged' &&
      inv.stagedAmounts.slice(0, activeDuration + 1).some((v) => !Number.isFinite(v) || v < 0)
    ) {
      errs.push('Nominal investasi bertahap tidak boleh negatif.');
    }
    if (inv.isDepreciable && (!Number.isFinite(inv.usefulLife) || inv.usefulLife < 1)) {
      errs.push('Umur ekonomis penyusutan minimal 1 tahun.');
    }
    if (!Number.isFinite(inv.salvageValue) || inv.salvageValue < 0) {
      errs.push('Nilai sisa tidak boleh negatif.');
    }
    if (errs.length > 0) investments[inv.id] = errs;
  }

  for (const cost of state.opex) {
    const errs: string[] = [];
    if (!cost.name.trim()) errs.push('Nama biaya operasional wajib diisi.');
    if (cost.yearlyValues.slice(0, activeDuration).some((v) => !Number.isFinite(v) || v < 0)) {
      errs.push('Nilai biaya operasional tidak boleh negatif.');
    }
    if (cost.escalationMode === 'fixed' && (!Number.isFinite(cost.fixedEscalationRate) || cost.fixedEscalationRate < -100)) {
      errs.push('Persentase eskalasi biaya tidak valid (minimal -100%).');
    }
    if (errs.length > 0) opex[cost.id] = errs;
  }

  const hasErrors =
    Object.keys(general).length > 0 ||
    Object.keys(revenues).length > 0 ||
    Object.keys(investments).length > 0 ||
    Object.keys(opex).length > 0;

  return { general, revenues, investments, opex, hasErrors };
}
