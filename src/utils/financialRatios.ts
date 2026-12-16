import type { FeasibilityResult, ProjectState } from '../types/feasibility';

export interface YearlyFinancialRatio {
  yearIndex: number;
  calendarYear: number;
  totalRevenue: number;
  totalOpex: number;
  ebitda: number;
  ebit: number;
  netIncome: number;
  operatingCashFlow: number;
  cumulativeGrossInvestment: number;
  avgNetCapitalBase: number;
  ebitdaMarginPct: number | null;
  ebitMarginPct: number | null;
  netMarginPct: number | null;
  operatingRatioPct: number | null;
  roaPct: number | null;
  roicPct: number | null;
  capexReturnPct: number | null;
  cashConversionPct: number | null;
}

export interface FinancialRatiosSummary {
  avgEbitdaMarginPct: number | null;
  avgEbitMarginPct: number | null;
  avgNetMarginPct: number | null;
  avgOperatingRatioPct: number | null;
  avgRoaPct: number | null;
  avgRoicPct: number | null;
  avgCapexReturnPct: number | null;
  avgCashConversionPct: number | null;
  bestMarginYear: { yearIndex: number; calendarYear: number; netMarginPct: number } | null;
  marginTrendDeltaPct: number | null;
}

export interface FinancialRatiosReport {
  yearlyRatios: YearlyFinancialRatio[];
  summary: FinancialRatiosSummary;
}

function safePct(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 1e-6) {
    return null;
  }
  return (numerator / denominator) * 100;
}

function averageValid(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

export function computeAnnualFinancialRatios(
  state: ProjectState,
  result: FeasibilityResult,
): FinancialRatiosReport {
  const taxRateDecimal = Math.max(0, Math.min(1, (state.general.taxRate ?? 0) / 100));

  let cumulativeGrossInvestment = result.cashFlows[0]?.investmentOutflow ?? 0;
  let cumulativeDepreciation = 0;

  const yearlyRatios: YearlyFinancialRatio[] = [];

  for (const cf of result.cashFlows) {
    if (cf.yearIndex === 0) continue;

    const openingNetCapital = Math.max(0, cumulativeGrossInvestment - cumulativeDepreciation);
    cumulativeGrossInvestment += cf.investmentOutflow;
    cumulativeDepreciation += cf.depreciation;

    // Exclude terminal working capital return / salvage when computing ongoing operating asset base
    const closingNetCapital = Math.max(0, cumulativeGrossInvestment - cumulativeDepreciation);
    const avgNetCapitalBase = (openingNetCapital + cf.investmentOutflow + closingNetCapital) / 2;
    const effectiveCapitalBase =
      avgNetCapitalBase > 1e-6 ? avgNetCapitalBase : cumulativeGrossInvestment;

    const ebit = cf.ebitda - cf.depreciation;
    const nopat = ebit * (1 - taxRateDecimal);

    const ebitdaMarginPct = safePct(cf.ebitda, cf.totalRevenue);
    const ebitMarginPct = safePct(ebit, cf.totalRevenue);
    const netMarginPct = safePct(cf.netIncome, cf.totalRevenue);
    const operatingRatioPct = safePct(cf.totalOpex, cf.totalRevenue);
    const roaPct = safePct(cf.netIncome, effectiveCapitalBase);
    const roicPct = safePct(nopat, effectiveCapitalBase);
    const capexReturnPct = safePct(cf.netIncome, cumulativeGrossInvestment);
    const cashConversionPct = cf.ebitda > 1e-6 ? safePct(cf.operatingCashFlow, cf.ebitda) : null;

    yearlyRatios.push({
      yearIndex: cf.yearIndex,
      calendarYear: cf.calendarYear,
      totalRevenue: cf.totalRevenue,
      totalOpex: cf.totalOpex,
      ebitda: cf.ebitda,
      ebit,
      netIncome: cf.netIncome,
      operatingCashFlow: cf.operatingCashFlow,
      cumulativeGrossInvestment,
      avgNetCapitalBase: effectiveCapitalBase,
      ebitdaMarginPct,
      ebitMarginPct,
      netMarginPct,
      operatingRatioPct,
      roaPct,
      roicPct,
      capexReturnPct,
      cashConversionPct,
    });
  }

  let bestMarginYear: FinancialRatiosSummary['bestMarginYear'] = null;
  for (const row of yearlyRatios) {
    if (
      row.netMarginPct !== null &&
      (!bestMarginYear || row.netMarginPct > bestMarginYear.netMarginPct)
    ) {
      bestMarginYear = {
        yearIndex: row.yearIndex,
        calendarYear: row.calendarYear,
        netMarginPct: row.netMarginPct,
      };
    }
  }

  const firstMargin = yearlyRatios[0]?.netMarginPct ?? null;
  const lastMargin = yearlyRatios[yearlyRatios.length - 1]?.netMarginPct ?? null;
  const marginTrendDeltaPct =
    yearlyRatios.length >= 2 && firstMargin !== null && lastMargin !== null
      ? lastMargin - firstMargin
      : null;

  return {
    yearlyRatios,
    summary: {
      avgEbitdaMarginPct: averageValid(yearlyRatios.map((r) => r.ebitdaMarginPct)),
      avgEbitMarginPct: averageValid(yearlyRatios.map((r) => r.ebitMarginPct)),
      avgNetMarginPct: averageValid(yearlyRatios.map((r) => r.netMarginPct)),
      avgOperatingRatioPct: averageValid(yearlyRatios.map((r) => r.operatingRatioPct)),
      avgRoaPct: averageValid(yearlyRatios.map((r) => r.roaPct)),
      avgRoicPct: averageValid(yearlyRatios.map((r) => r.roicPct)),
      avgCapexReturnPct: averageValid(yearlyRatios.map((r) => r.capexReturnPct)),
      avgCashConversionPct: averageValid(yearlyRatios.map((r) => r.cashConversionPct)),
      bestMarginYear,
      marginTrendDeltaPct,
    },
  };
}
