import type {
  InvestmentItem,
  OperatingLineItem,
  ProjectState,
  SavedProject,
} from '../types/feasibility';
import { normalizeProjectNotes, normalizeProjectState } from './projectStorage';

export interface FeasibilityProjectBundle {
  format: 'feasibility-study-calculator';
  version: 1;
  exportedAt: string;
  projects: ProjectState[];
}

export type ShareLinkAccessMode = 'editable' | 'readonly';

export interface ExtractedShareLink {
  token: string;
  mode: ShareLinkAccessMode;
}

function sanitizeFileSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'proyek-studi-kelayakan';
}

function isValidOperatingItem(item: unknown): item is OperatingLineItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as OperatingLineItem;
  return typeof candidate.name === 'string' && Array.isArray(candidate.yearlyValues);
}

function isValidInvestmentItem(item: unknown): item is InvestmentItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as InvestmentItem;
  return typeof candidate.name === 'string';
}

function sanitizeImportedProjectState(raw: unknown): ProjectState | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as ProjectState;

  if (
    !candidate.general ||
    typeof candidate.general !== 'object' ||
    !Array.isArray(candidate.revenues) ||
    !Array.isArray(candidate.investments) ||
    !Array.isArray(candidate.opex)
  ) {
    return null;
  }

  const duration = Math.max(
    1,
    Math.min(30, Math.round(Number(candidate.general.duration) || 5)),
  );
  const baseYear = Math.max(
    1990,
    Math.min(2100, Math.round(Number(candidate.general.baseYear) || new Date().getFullYear())),
  );

  const sanitized: ProjectState = {
    general: {
      projectName:
        typeof candidate.general.projectName === 'string' && candidate.general.projectName.trim()
          ? candidate.general.projectName.trim().slice(0, 160)
          : 'Proyek Impor',
      duration,
      baseYear,
      discountRate: Number.isFinite(Number(candidate.general.discountRate))
        ? Number(candidate.general.discountRate)
        : 12,
      taxRate: Number.isFinite(Number(candidate.general.taxRate))
        ? Number(candidate.general.taxRate)
        : 22,
      enableLossCarryForward: Boolean(candidate.general.enableLossCarryForward),
      initialWorkingCapital: Math.max(
        0,
        Number(candidate.general.initialWorkingCapital) || 0,
      ),
      returnWorkingCapital: Boolean(candidate.general.returnWorkingCapital),
      enableRevenueSharing: Boolean(candidate.general.enableRevenueSharing),
      revenueSharingRate: Number.isFinite(Number(candidate.general.revenueSharingRate))
        ? Number(candidate.general.revenueSharingRate)
        : 0,
      usdToIdrRate: Number.isFinite(Number(candidate.general.usdToIdrRate))
        ? Number(candidate.general.usdToIdrRate)
        : undefined,
      exchangeRates:
        candidate.general.exchangeRates && typeof candidate.general.exchangeRates === 'object'
          ? candidate.general.exchangeRates
          : undefined,
      exchangeRateMode: candidate.general.exchangeRateMode === 'manual' ? 'manual' : 'auto',
      displayCurrency: candidate.general.displayCurrency,
    },
    revenues: candidate.revenues.filter(isValidOperatingItem).map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `rev-${idx + 1}`,
      name: item.name || `Pendapatan #${idx + 1}`,
      currency: item.currency,
      assumptionNote:
        typeof item.assumptionNote === 'string' && item.assumptionNote.trim()
          ? item.assumptionNote.trim().slice(0, 280)
          : undefined,
      inputMode: item.inputMode === 'unit_price' ? 'unit_price' : 'direct',
      unitLabel: typeof item.unitLabel === 'string' ? item.unitLabel.slice(0, 40) : undefined,
      unitPrice: Number.isFinite(Number(item.unitPrice))
        ? Math.max(0, Number(item.unitPrice))
        : undefined,
      unitFrequency:
        item.unitFrequency === 'monthly' ||
        item.unitFrequency === 'daily' ||
        item.unitFrequency === 'yearly'
          ? item.unitFrequency
          : undefined,
      yearlyVolumes: Array.isArray(item.yearlyVolumes)
        ? item.yearlyVolumes.map((v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0))
        : undefined,
      yearlyValues: item.yearlyValues.map((v) =>
        Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0,
      ),
      hasManualPerYearEdits: Boolean(item.hasManualPerYearEdits),
      applyEscalationToManual: Boolean(item.applyEscalationToManual),
      escalationMode:
        item.escalationMode === 'fixed' ||
        item.escalationMode === 'custom' ||
        item.escalationMode === 'none'
          ? item.escalationMode
          : 'none',
      fixedEscalationRate: Number.isFinite(Number(item.fixedEscalationRate))
        ? Number(item.fixedEscalationRate)
        : 0,
      customEscalationRates: Array.isArray(item.customEscalationRates)
        ? item.customEscalationRates.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0))
        : Array(duration).fill(0),
    })),
    investments: candidate.investments.filter(isValidInvestmentItem).map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `inv-${idx + 1}`,
      name: item.name || `Investasi #${idx + 1}`,
      currency: item.currency,
      assumptionNote:
        typeof item.assumptionNote === 'string' && item.assumptionNote.trim()
          ? item.assumptionNote.trim().slice(0, 280)
          : undefined,
      inputMode: item.inputMode === 'unit_price' ? 'unit_price' : 'direct',
      unitLabel: typeof item.unitLabel === 'string' ? item.unitLabel.slice(0, 40) : undefined,
      unitPrice: Number.isFinite(Number(item.unitPrice))
        ? Math.max(0, Number(item.unitPrice))
        : undefined,
      upfrontQuantity: Number.isFinite(Number(item.upfrontQuantity))
        ? Math.max(0, Number(item.upfrontQuantity))
        : undefined,
      stagedQuantities: Array.isArray(item.stagedQuantities)
        ? item.stagedQuantities.map((v) =>
            Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0,
          )
        : undefined,
      timingMode: item.timingMode === 'staged' ? 'staged' : 'upfront',
      upfrontAmount: Number.isFinite(Number(item.upfrontAmount))
        ? Math.max(0, Number(item.upfrontAmount))
        : 0,
      stagedAmounts: Array.isArray(item.stagedAmounts)
        ? item.stagedAmounts.map((v) =>
            Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0,
          )
        : Array(duration + 1).fill(0),
      isDepreciable: typeof item.isDepreciable === 'boolean' ? item.isDepreciable : true,
      usefulLife: Math.max(1, Math.min(50, Math.round(Number(item.usefulLife) || 5))),
      salvageValue: Number.isFinite(Number(item.salvageValue))
        ? Math.max(0, Number(item.salvageValue))
        : 0,
    })),
    opex: candidate.opex.filter(isValidOperatingItem).map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `opex-${idx + 1}`,
      name: item.name || `Biaya Operasional #${idx + 1}`,
      currency: item.currency,
      assumptionNote:
        typeof item.assumptionNote === 'string' && item.assumptionNote.trim()
          ? item.assumptionNote.trim().slice(0, 280)
          : undefined,
      inputMode: item.inputMode === 'unit_price' ? 'unit_price' : 'direct',
      unitLabel: typeof item.unitLabel === 'string' ? item.unitLabel.slice(0, 40) : undefined,
      unitPrice: Number.isFinite(Number(item.unitPrice))
        ? Math.max(0, Number(item.unitPrice))
        : undefined,
      unitFrequency:
        item.unitFrequency === 'monthly' ||
        item.unitFrequency === 'daily' ||
        item.unitFrequency === 'yearly'
          ? item.unitFrequency
          : undefined,
      yearlyVolumes: Array.isArray(item.yearlyVolumes)
        ? item.yearlyVolumes.map((v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0))
        : undefined,
      yearlyValues: item.yearlyValues.map((v) =>
        Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0,
      ),
      hasManualPerYearEdits: Boolean(item.hasManualPerYearEdits),
      applyEscalationToManual: Boolean(item.applyEscalationToManual),
      escalationMode:
        item.escalationMode === 'fixed' ||
        item.escalationMode === 'custom' ||
        item.escalationMode === 'none'
          ? item.escalationMode
          : 'none',
      fixedEscalationRate: Number.isFinite(Number(item.fixedEscalationRate))
        ? Number(item.fixedEscalationRate)
        : 0,
      customEscalationRates: Array.isArray(item.customEscalationRates)
        ? item.customEscalationRates.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0))
        : Array(duration).fill(0),
    })),
    notes: normalizeProjectNotes(candidate.notes),
    customCharts: Array.isArray(candidate.customCharts) ? candidate.customCharts : undefined,
  };

  return normalizeProjectState(sanitized);
}

function triggerJsonDownload(filename: string, payload: unknown): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadProjectFile(state: ProjectState): void {
  const bundle: FeasibilityProjectBundle = {
    format: 'feasibility-study-calculator',
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: [normalizeProjectState(state)],
  };
  const slug = sanitizeFileSlug(state.general.projectName || 'proyek');
  triggerJsonDownload(`${slug}.feasibility.json`, bundle);
}

export function downloadAllProjectsFile(projects: SavedProject[]): void {
  const bundle: FeasibilityProjectBundle = {
    format: 'feasibility-study-calculator',
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: projects.map((p) => normalizeProjectState(p.state)),
  };
  triggerJsonDownload('semua-proyek-kelayakan.feasibility.json', bundle);
}

export function parseImportedProjectFile(rawText: string): ProjectState[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('File bukan format JSON yang valid.');
  }

  if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as FeasibilityProjectBundle).projects)
  ) {
    const validProjects = (parsed as FeasibilityProjectBundle).projects
      .map((item) => sanitizeImportedProjectState(item))
      .filter((item): item is ProjectState => item !== null);
    if (validProjects.length > 0) {
      return validProjects;
    }
  }

  if (Array.isArray(parsed)) {
    const validProjects = parsed
      .map((item) => {
        if (item && typeof item === 'object' && 'state' in item) {
          return sanitizeImportedProjectState((item as SavedProject).state);
        }
        return sanitizeImportedProjectState(item);
      })
      .filter((item): item is ProjectState => item !== null);
    if (validProjects.length > 0) {
      return validProjects;
    }
  }

  if (parsed && typeof parsed === 'object' && 'state' in parsed) {
    const single = sanitizeImportedProjectState((parsed as SavedProject).state);
    if (single) return [single];
  }

  const direct = sanitizeImportedProjectState(parsed);
  if (direct) return [direct];

  throw new Error(
    'Struktur file tidak dikenali sebagai proyek Feasibility Study Calculator.',
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64Url: string): Uint8Array {
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function compressUtf8(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined' || typeof Blob === 'undefined') return null;
  try {
    const task = (async () => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const compressedStream = new Blob([copy]).stream().pipeThrough(new CompressionStream('gzip'));
      const buffer = await new Response(compressedStream).arrayBuffer();
      return new Uint8Array(buffer);
    })();
    return await withTimeout(task, 1000);
  } catch {
    return null;
  }
}

async function decompressUtf8(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined' || typeof Blob === 'undefined') return null;
  try {
    const task = (async () => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const decompressedStream = new Blob([copy])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'));
      const buffer = await new Response(decompressedStream).arrayBuffer();
      return new Uint8Array(buffer);
    })();
    return await withTimeout(task, 2000);
  } catch {
    return null;
  }
}

export async function encodeProjectShareUrl(
  state: ProjectState,
  options?: { mode?: ShareLinkAccessMode },
): Promise<string> {
  const json = JSON.stringify(normalizeProjectState(state));
  const utf8Bytes = new TextEncoder().encode(json);
  const compressed = await compressUtf8(utf8Bytes);

  const token = compressed
    ? `gz.${bytesToBase64Url(compressed)}`
    : `b64.${bytesToBase64Url(utf8Bytes)}`;

  const base = `${window.location.origin}${window.location.pathname}`;
  const modeSuffix = options?.mode === 'readonly' ? '&mode=ro' : '';
  return `${base}#share=${token}${modeSuffix}`;
}

export async function decodeProjectShareToken(token: string): Promise<ProjectState | null> {
  try {
    const trimmed = token.trim();
    if (!trimmed) return null;

    let jsonBytes: Uint8Array | null = null;
    if (trimmed.startsWith('gz.')) {
      const compressed = base64UrlToBytes(trimmed.slice(3));
      jsonBytes = await decompressUtf8(compressed);
    } else if (trimmed.startsWith('b64.')) {
      jsonBytes = base64UrlToBytes(trimmed.slice(4));
    } else {
      jsonBytes = base64UrlToBytes(trimmed);
    }

    if (!jsonBytes) return null;
    const jsonText = new TextDecoder().decode(jsonBytes);
    const parsed = JSON.parse(jsonText);
    return sanitizeImportedProjectState(parsed);
  } catch {
    return null;
  }
}

function parseShareModeParam(params: URLSearchParams): ShareLinkAccessMode {
  const rawMode = (params.get('mode') ?? '').trim().toLowerCase();
  const rawRo = (params.get('ro') ?? params.get('readonly') ?? '').trim().toLowerCase();
  if (rawMode === 'ro' || rawMode === 'readonly' || rawRo === '1' || rawRo === 'true') {
    return 'readonly';
  }
  return 'editable';
}

export function extractShareLinkFromLocation(): ExtractedShareLink | null {
  if (typeof window === 'undefined') return null;

  const hash = window.location.hash;
  if (hash && hash.includes('share=')) {
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const token = params.get('share');
    if (token) {
      return { token, mode: parseShareModeParam(params) };
    }
  }

  const search = window.location.search;
  if (search && search.includes('share=')) {
    const params = new URLSearchParams(search);
    const token = params.get('share');
    if (token) {
      return { token, mode: parseShareModeParam(params) };
    }
  }

  return null;
}

export function extractShareTokenFromLocation(): string | null {
  return extractShareLinkFromLocation()?.token ?? null;
}

export function clearShareTokenFromLocation(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let changed = false;

  if (url.searchParams.has('share')) {
    url.searchParams.delete('share');
    changed = true;
  }
  if (url.searchParams.has('mode')) {
    url.searchParams.delete('mode');
    changed = true;
  }
  if (url.searchParams.has('ro')) {
    url.searchParams.delete('ro');
    changed = true;
  }
  if (url.searchParams.has('readonly')) {
    url.searchParams.delete('readonly');
    changed = true;
  }
  if (url.hash && url.hash.includes('share=')) {
    url.hash = '';
    changed = true;
  }

  if (changed) {
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
}
