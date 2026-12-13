export type EscalationMode = 'fixed' | 'custom' | 'none';

export type InvestmentTimingMode = 'upfront' | 'staged';

export type ItemInputMode = 'direct' | 'unit_price';

export type UnitFrequency = 'yearly' | 'monthly' | 'daily';

export type ForeignCurrencyCode =
  | 'USD'
  | 'EUR'
  | 'SGD'
  | 'GBP'
  | 'JPY'
  | 'AUD'
  | 'CNY'
  | 'MYR';

export type CurrencyCode = 'IDR' | ForeignCurrencyCode;

export type ExchangeRateMode = 'auto' | 'manual';

export interface OperatingLineItem {
  id: string;
  name: string;
  /** Optional note explaining the source/basis of this line item's assumption */
  assumptionNote?: string;
  /** Optional item currency ('IDR' default or major foreign currency) */
  currency?: CurrencyCode;
  /** Optional input mode: direct nominal or Volume × Harga Satuan */
  inputMode?: ItemInputMode;
  /** Unit label when inputMode === 'unit_price' (e.g., 'cup', 'unit', 'paket') */
  unitLabel?: string;
  /** Unit price/cost in item currency when inputMode === 'unit_price' */
  unitPrice?: number;
  /** Volume frequency multiplier: yearly (x1), monthly (x12), daily (x365) */
  unitFrequency?: UnitFrequency;
  /** Volume per year for Year 1 .. Year N when inputMode === 'unit_price' */
  yearlyVolumes?: number[];
  /** Base values for Year 1 .. Year N (length >= duration) */
  yearlyValues: number[];
  /** True when the user manually edited values in Years 2..N */
  hasManualPerYearEdits: boolean;
  /** Whether to still apply escalation on top of manual per-year inputs */
  applyEscalationToManual: boolean;
  escalationMode: EscalationMode;
  /** Annual percentage rate for 'fixed' mode (e.g., 5 = 5%) */
  fixedEscalationRate: number;
  /** Per-year escalation percentages indexed by Year 1..N (Year 1 = index 0 is 0%) */
  customEscalationRates: number[];
}

export interface InvestmentItem {
  id: string;
  name: string;
  /** Optional note explaining the source/basis of this asset's assumption */
  assumptionNote?: string;
  /** Optional item currency ('IDR' default or major foreign currency) */
  currency?: CurrencyCode;
  /** Optional input mode: direct nominal or Jumlah Unit × Harga Satuan */
  inputMode?: ItemInputMode;
  /** Unit label when inputMode === 'unit_price' (e.g., 'unit', 'mesin', 'm²') */
  unitLabel?: string;
  /** Unit price in item currency when inputMode === 'unit_price' */
  unitPrice?: number;
  /** Number of units for upfront investment (Year 0) */
  upfrontQuantity?: number;
  /** Number of units per year (Year 0 .. Year N) for staged investment */
  stagedQuantities?: number[];
  timingMode: InvestmentTimingMode;
  /** Used when timingMode === 'upfront' (Year 0) */
  upfrontAmount: number;
  /** Used when timingMode === 'staged', indexed by Year 0 .. Year N */
  stagedAmounts: number[];
  /** Whether the asset is depreciated (straight-line) */
  isDepreciable: boolean;
  /** Useful life in years (>= 1) */
  usefulLife: number;
  /** Optional residual/salvage value at end of project */
  salvageValue: number;
}

export interface GeneralParams {
  projectName: string;
  duration: number; // 1..30 years
  baseYear: number; // Year 0 calendar year
  discountRate: number; // WACC % (e.g., 12)
  taxRate: number; // Corporate income tax % (default 22)
  enableLossCarryForward: boolean;
  initialWorkingCapital: number;
  returnWorkingCapital: boolean;
  enableRevenueSharing?: boolean;
  revenueSharingRate?: number; // percentage of total gross revenue (0..100)
  /** Exchange rate: 1 USD in IDR (kept synchronized with exchangeRates.USD) */
  usdToIdrRate?: number;
  /** Exchange rates: 1 unit of foreign currency in IDR */
  exchangeRates?: Partial<Record<ForeignCurrencyCode, number>>;
  /** Whether exchange rates sync automatically from live market data or use manual input */
  exchangeRateMode?: ExchangeRateMode;
  /** ISO timestamp of last live exchange-rate sync */
  exchangeRatesUpdatedAt?: string;
  /** Provider name of last exchange-rate sync */
  exchangeRatesSource?: string;
  /** Optional summary display currency */
  displayCurrency?: CurrencyCode;
}

export type RiskLevel = 'Rendah' | 'Sedang' | 'Tinggi';

export interface RiskNote {
  id: string;
  risk: string;
  level: RiskLevel;
  mitigation: string;
}

export interface ProjectNotes {
  businessAssumptions: string;
  targetMarket: string;
  risks: RiskNote[];
}

export type CustomChartType = 'bar' | 'stacked_bar' | 'line' | 'area' | 'donut';

export type CustomChartPreset =
  | 'cashflow_overview'
  | 'revenue_breakdown'
  | 'opex_breakdown'
  | 'investment_breakdown'
  | 'pv_analysis'
  | 'custom';

export type CustomChartPalette = 'ios' | 'emerald' | 'sunset' | 'ocean';

export interface CustomChartConfig {
  id: string;
  title: string;
  chartType: CustomChartType;
  preset: CustomChartPreset;
  seriesKeys: string[];
  includeYearZero: boolean;
  palette: CustomChartPalette;
  showGrid: boolean;
  showLegend: boolean;
}

export interface ProjectState {
  general: GeneralParams;
  revenues: OperatingLineItem[];
  investments: InvestmentItem[];
  opex: OperatingLineItem[];
  notes?: ProjectNotes;
  customCharts?: CustomChartConfig[];
}

export interface ScenarioConfig {
  key: 'pessimistic' | 'moderate' | 'optimistic';
  label: string;
  revenueDeltaPct: number;
  opexDeltaPct: number;
}

export interface ScenarioComparisonItem {
  config: ScenarioConfig;
  result: FeasibilityResult;
}

export interface SavedProject {
  id: string;
  updatedAt: string;
  state: ProjectState;
}

export interface YearlyLineDetail {
  id: string;
  name: string;
  amount: number;
}

export interface YearlyCashFlow {
  yearIndex: number; // 0 .. duration
  calendarYear: number;
  revenuesBySource: YearlyLineDetail[];
  totalRevenue: number;
  opexByItem: YearlyLineDetail[];
  revenueSharing: number;
  totalOpex: number;
  ebitda: number;
  depreciation: number;
  ebtBeforeCarry: number;
  lossCarriedApplied: number;
  taxableIncome: number;
  tax: number;
  netIncome: number;
  investmentOutflow: number;
  salvageInflow: number;
  workingCapitalReturnInflow: number;
  operatingCashFlow: number; // Revenue - Opex - Tax + terminal inflows (excluding investment)
  netCashFlow: number;
  cumulativeCashFlow: number;
  discountFactor: number;
  pvCashFlow: number;
  cumulativePv: number;
}

export interface PaybackResult {
  achieved: boolean;
  totalYears: number | null;
  years: number;
  months: number;
  formatted: string;
}

export interface IrrResult {
  value: number | null; // percentage, e.g., 18.45 means 18.45%
  status: 'found' | 'no_sign_change' | 'not_convergent';
  message: string;
}

export interface FeasibilityResult {
  cashFlows: YearlyCashFlow[];
  npv: number;
  irr: IrrResult;
  simplePayback: PaybackResult;
  discountedPayback: PaybackResult;
  pi: number | null;
  pvOperatingInflow: number;
  pvInvestment: number;
  totalInvestmentNominal: number;
  totalRevenueNominal: number;
  totalOpexNominal: number;
  totalRevenueSharingNominal: number;
  totalNetProfitNominal: number;
  isNpvFeasible: boolean;
  isIrrFeasible: boolean;
  isPiFeasible: boolean;
  isPaybackFeasible: boolean;
  overallFeasible: boolean;
  conclusion: string;
}

export interface SensitivityResult {
  revenueDeltaPct: number;
  opexDeltaPct: number;
  npv: number;
  irr: IrrResult;
  pi: number | null;
  overallFeasible: boolean;
}

export interface ValidationErrors {
  general: Partial<Record<keyof GeneralParams, string>>;
  revenues: Record<string, string[]>;
  investments: Record<string, string[]>;
  opex: Record<string, string[]>;
  hasErrors: boolean;
}
