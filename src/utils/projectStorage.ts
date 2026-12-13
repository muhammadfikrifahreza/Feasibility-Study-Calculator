import type {
  CustomChartConfig,
  InvestmentItem,
  OperatingLineItem,
  ProjectNotes,
  ProjectState,
  SavedProject,
} from '../types/feasibility';
import { ensureMinArrayLength } from './feasibilityEngine';
import { normalizeCurrencyCode, resolveExchangeRates } from './currencies';
import { createEmptyNotes, createSampleProjectState } from './sampleData';
import {
  computeInvestmentAmountsFromUnits,
  computeOperatingValuesFromUnits,
} from './unitPricing';

export const LEGACY_STORAGE_KEY = 'feasibility_study_calculator_v1';
export const PROJECTS_STORAGE_KEY = 'feasibility_study_projects_v1';
export const ACTIVE_PROJECT_STORAGE_KEY = 'feasibility_study_active_project_v1';

export function normalizeProjectNotes(notes?: Partial<ProjectNotes>): ProjectNotes {
  const empty = createEmptyNotes();
  return {
    businessAssumptions:
      typeof notes?.businessAssumptions === 'string'
        ? notes.businessAssumptions
        : empty.businessAssumptions,
    targetMarket:
      typeof notes?.targetMarket === 'string' ? notes.targetMarket : empty.targetMarket,
    risks: Array.isArray(notes?.risks) ? notes.risks : [],
  };
}

function normalizeAssumptionNote(note?: string): string | undefined {
  if (typeof note !== 'string') return undefined;
  const trimmed = note.trim().slice(0, 280);
  return trimmed || undefined;
}

function normalizeOperatingItem(item: OperatingLineItem, duration: number): OperatingLineItem {
  const currency = normalizeCurrencyCode(item.currency);
  const assumptionNote = normalizeAssumptionNote(item.assumptionNote);
  if (item.inputMode !== 'unit_price') return { ...item, currency, assumptionNote };
  const unitPrice = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice ?? 0) : 0;
  const volumes = ensureMinArrayLength(
    item.yearlyVolumes ?? [],
    duration,
    item.yearlyVolumes?.[0] ?? 0,
  );
  const hasAnyVolume = volumes.slice(0, duration).some((v) => v > 0);
  const hasDirectValues = item.yearlyValues
    .slice(0, duration)
    .some((v) => Number.isFinite(v) && v > 0);

  if (unitPrice === 0 && !hasAnyVolume && hasDirectValues) {
    return {
      ...item,
      currency,
      assumptionNote,
      inputMode: 'direct',
    };
  }

  return {
    ...item,
    currency,
    assumptionNote,
    unitPrice,
    yearlyVolumes: volumes,
    yearlyValues: computeOperatingValuesFromUnits(
      volumes,
      unitPrice,
      item.unitFrequency,
      duration,
    ),
  };
}

function normalizeInvestmentItem(item: InvestmentItem, duration: number): InvestmentItem {
  const currency = normalizeCurrencyCode(item.currency);
  const assumptionNote = normalizeAssumptionNote(item.assumptionNote);
  if (item.inputMode !== 'unit_price') return { ...item, currency, assumptionNote };
  const unitPrice = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice ?? 0) : 0;
  const upfrontQty = Number.isFinite(item.upfrontQuantity)
    ? Math.max(0, item.upfrontQuantity ?? 0)
    : 0;
  const stagedQtys = ensureMinArrayLength(item.stagedQuantities ?? [], duration + 1, 0);
  const hasAnyQty =
    item.timingMode === 'upfront'
      ? upfrontQty > 0
      : stagedQtys.slice(0, duration + 1).some((q) => q > 0);
  const hasDirectAmounts =
    item.timingMode === 'upfront'
      ? Number.isFinite(item.upfrontAmount) && item.upfrontAmount > 0
      : item.stagedAmounts.slice(0, duration + 1).some((v) => Number.isFinite(v) && v > 0);

  if (unitPrice === 0 && !hasAnyQty && hasDirectAmounts) {
    return {
      ...item,
      currency,
      assumptionNote,
      inputMode: 'direct',
    };
  }

  return {
    ...item,
    currency,
    assumptionNote,
    unitPrice,
    upfrontQuantity: upfrontQty,
    stagedQuantities: stagedQtys,
    upfrontAmount: Math.round(upfrontQty * unitPrice),
    stagedAmounts: computeInvestmentAmountsFromUnits(stagedQtys, unitPrice, duration),
  };
}

function normalizeCustomCharts(charts?: CustomChartConfig[]): CustomChartConfig[] {
  if (!Array.isArray(charts)) return [];
  const validTypes = new Set(['bar', 'stacked_bar', 'line', 'area', 'donut']);
  const validPresets = new Set([
    'cashflow_overview',
    'revenue_breakdown',
    'opex_breakdown',
    'investment_breakdown',
    'pv_analysis',
    'custom',
  ]);
  const validPalettes = new Set(['ios', 'emerald', 'sunset', 'ocean']);

  return charts
    .filter((c) => c && typeof c.id === 'string' && typeof c.title === 'string')
    .map((c) => ({
      id: c.id,
      title: c.title.trim() || 'Grafik Kustom',
      chartType: validTypes.has(c.chartType) ? c.chartType : 'bar',
      preset: validPresets.has(c.preset) ? c.preset : 'custom',
      seriesKeys: Array.isArray(c.seriesKeys)
        ? c.seriesKeys.filter((k) => typeof k === 'string')
        : [],
      includeYearZero: Boolean(c.includeYearZero),
      palette: validPalettes.has(c.palette) ? c.palette : 'ios',
      showGrid: c.showGrid !== false,
      showLegend: c.showLegend !== false,
    }));
}

export function normalizeProjectState(state: ProjectState): ProjectState {
  const duration = Math.max(1, Math.min(30, Math.round(state.general.duration || 1)));
  const resolvedRates = resolveExchangeRates(state.general);
  return {
    ...state,
    general: {
      ...state.general,
      enableRevenueSharing: Boolean(state.general.enableRevenueSharing),
      revenueSharingRate:
        typeof state.general.revenueSharingRate === 'number' &&
        Number.isFinite(state.general.revenueSharingRate)
          ? state.general.revenueSharingRate
          : 0,
      usdToIdrRate: resolvedRates.USD,
      exchangeRates: resolvedRates,
      exchangeRateMode: state.general.exchangeRateMode === 'manual' ? 'manual' : 'auto',
      exchangeRatesUpdatedAt:
        typeof state.general.exchangeRatesUpdatedAt === 'string'
          ? state.general.exchangeRatesUpdatedAt
          : undefined,
      exchangeRatesSource:
        typeof state.general.exchangeRatesSource === 'string'
          ? state.general.exchangeRatesSource
          : undefined,
      displayCurrency: normalizeCurrencyCode(state.general.displayCurrency),
    },
    revenues: state.revenues.map((item) => normalizeOperatingItem(item, duration)),
    investments: state.investments.map((item) => normalizeInvestmentItem(item, duration)),
    opex: state.opex.map((item) => normalizeOperatingItem(item, duration)),
    notes: normalizeProjectNotes(state.notes),
    customCharts: normalizeCustomCharts(state.customCharts),
  };
}

function isValidProjectState(obj: unknown): obj is ProjectState {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as ProjectState;
  return Boolean(
    candidate.general &&
      Array.isArray(candidate.revenues) &&
      Array.isArray(candidate.investments) &&
      Array.isArray(candidate.opex),
  );
}

export function generateProjectId(): string {
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function duplicateSavedProject(source: SavedProject): SavedProject {
  const clonedState: ProjectState = JSON.parse(JSON.stringify(source.state));
  clonedState.general.projectName = `${clonedState.general.projectName || 'Proyek'} (Salinan)`;
  return {
    id: generateProjectId(),
    updatedAt: new Date().toISOString(),
    state: normalizeProjectState(clonedState),
  };
}

export function loadInitialProjectWorkspace(): {
  projects: SavedProject[];
  activeProjectId: string;
} {
  try {
    const rawList = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList) as SavedProject[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed
          .filter((item) => item && typeof item.id === 'string' && isValidProjectState(item.state))
          .map((item) => ({
            ...item,
            state: normalizeProjectState(item.state),
          }));
        if (valid.length > 0) {
          const savedActive = window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY);
          const matchedActive = valid.find((p) => p.id === savedActive)?.id ?? valid[0].id;
          return { projects: valid, activeProjectId: matchedActive };
        }
      }
    }

    // Backward-compatible migration from single-project localStorage key
    const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (isValidProjectState(legacyParsed)) {
        const migrated: SavedProject = {
          id: 'proj-initial-1',
          updatedAt: new Date().toISOString(),
          state: normalizeProjectState(legacyParsed),
        };
        return { projects: [migrated], activeProjectId: migrated.id };
      }
    }
  } catch {
    // Fall back gracefully if storage is unavailable or malformed
  }

  const initial: SavedProject = {
    id: 'proj-initial-1',
    updatedAt: new Date().toISOString(),
    state: createSampleProjectState(),
  };
  return { projects: [initial], activeProjectId: initial.id };
}
