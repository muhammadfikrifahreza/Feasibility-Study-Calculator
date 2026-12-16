import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import { CURRENCY_META, normalizeCurrencyCode, resolveCurrencyRateToIdr } from './currencies';
import { computeExecutiveMetrics } from './executiveMetrics';

export type TtsVoiceName = 'Kore' | 'Charon' | 'Zephyr' | 'Puck';

export interface TtsVoiceOption {
  value: TtsVoiceName;
  label: string;
  description: string;
}

export const TTS_VOICE_OPTIONS: readonly TtsVoiceOption[] = [
  { value: 'Kore', label: 'Kore', description: 'Jelas & Profesional (Wanita)' },
  { value: 'Charon', label: 'Charon', description: 'Berwibawa & Tegas (Pria)' },
  { value: 'Zephyr', label: 'Zephyr', description: 'Hangat & Ramah (Wanita)' },
  { value: 'Puck', label: 'Puck', description: 'Dinamis & Ringkas (Pria)' },
];

export interface VoiceoverSegmentScript {
  id: string;
  sceneTitle: string;
  text: string;
}

export interface DecodedVoiceoverClip {
  id: string;
  audioBuffer: AudioBuffer;
  durationSec: number;
}

const CURRENCY_SPOKEN_UNIT: Record<CurrencyCode, string> = {
  IDR: 'rupiah',
  USD: 'dolar Amerika',
  EUR: 'euro',
  SGD: 'dolar Singapura',
  GBP: 'poundsterling',
  JPY: 'yen',
  AUD: 'dolar Australia',
  CNY: 'yuan',
  MYR: 'ringgit',
};

function formatSpokenMoney(
  amountInIdr: number,
  currency: CurrencyCode,
  general: ProjectState['general'],
): string {
  const code = normalizeCurrencyCode(currency);
  const rate = resolveCurrencyRateToIdr(code, general);
  const value = code === 'IDR' ? amountInIdr : amountInIdr / rate;

  if (!Number.isFinite(value)) return `nol ${CURRENCY_SPOKEN_UNIT[code]}`;
  const negPrefix = value < 0 ? 'minus ' : '';
  const abs = Math.abs(value);
  const unit = CURRENCY_SPOKEN_UNIT[code] ?? CURRENCY_META[code].name;

  const fmtNum = (n: number, maxDecimals = 2) =>
    n.toLocaleString('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDecimals,
    });

  if (abs >= 1_000_000_000_000) {
    return `${negPrefix}${fmtNum(abs / 1_000_000_000_000)} triliun ${unit}`;
  }
  if (abs >= 1_000_000_000) {
    return `${negPrefix}${fmtNum(abs / 1_000_000_000)} miliar ${unit}`;
  }
  if (abs >= 1_000_000) {
    return `${negPrefix}${fmtNum(abs / 1_000_000, 1)} juta ${unit}`;
  }
  if (abs >= 1_000) {
    return `${negPrefix}${fmtNum(abs / 1_000, 0)} ribu ${unit}`;
  }
  return `${negPrefix}${fmtNum(abs, 0)} ${unit}`;
}

function formatSpokenPercent(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return 'belum tercapai';
  return `${value.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  })} persen`;
}

export function buildDefaultVoiceoverScripts(
  state: ProjectState,
  result: FeasibilityResult,
  currency: CurrencyCode,
): VoiceoverSegmentScript[] {
  const metrics = computeExecutiveMetrics(state, result);
  const name = state.general.projectName.trim() || 'proyek ini';
  const years = state.general.duration;
  const verdict = result.overallFeasible
    ? `dinyatakan layak dengan ${metrics.feasibleCriteriaCount} dari 4 kriteria terpenuhi`
    : `belum memenuhi syarat kelayakan dengan ${metrics.feasibleCriteriaCount} dari 4 kriteria terpenuhi`;

  const capexSpoken = formatSpokenMoney(
    result.totalInvestmentNominal,
    currency,
    state.general,
  );
  const revSpoken = formatSpokenMoney(
    result.totalRevenueNominal,
    currency,
    state.general,
  );

  const npvSpoken = formatSpokenMoney(result.npv, currency, state.general);
  const irrSpoken =
    result.irr.value !== null
      ? `IRR sebesar ${formatSpokenPercent(result.irr.value, 1)}, dibanding target WACC ${formatSpokenPercent(state.general.discountRate, 1)}`
      : 'IRR belum dapat dihitung';
  const paybackSpoken =
    result.simplePayback.achieved && result.simplePayback.formatted !== 'Belum Tercapai'
      ? `balik modal dalam ${result.simplePayback.formatted}`
      : 'balik modal belum tercapai selama periode proyek';
  const piSpoken =
    result.pi !== null && Number.isFinite(result.pi)
      ? `${result.pi.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kali`
      : 'belum tersedia';

  const netProfitSpoken = formatSpokenMoney(
    result.totalNetProfitNominal,
    currency,
    state.general,
  );
  const peakRev = metrics.peakRevenueYear;
  const peakRevSpoken = peakRev
    ? `Puncak pendapatan terjadi pada tahun ke-${peakRev.yearIndex} sebesar ${formatSpokenMoney(peakRev.amount, currency, state.general)}.`
    : '';

  const feasibleScenarios = metrics.scenarios.filter((s) => s.result.overallFeasible).length;
  const optimistic = metrics.scenarios.find((s) => s.config.key === 'optimistic');
  const pessimistic = metrics.scenarios.find((s) => s.config.key === 'pessimistic');

  const scenarioSummary =
    feasibleScenarios === 3
      ? 'Di seluruh skenario pesimis, moderat, hingga optimis, proyek ini tetap layak.'
      : feasibleScenarios === 0
      ? 'Pada seluruh skenario simulasi, proyek masih membutuhkan perbaikan struktur pendapatan atau efisiensi biaya.'
      : `Dari tiga simulasi, ${feasibleScenarios} skenario tetap layak, dengan NPV pesimis ${pessimistic ? formatSpokenMoney(pessimistic.result.npv, currency, state.general) : ''} dan optimis ${optimistic ? formatSpokenMoney(optimistic.result.npv, currency, state.general) : ''}.`;

  const closingRec = result.overallFeasible
    ? 'Secara finansial, proyek ini direkomendasikan untuk dilanjutkan.'
    : 'Disarankan melakukan peninjauan ulang asumsi investasi dan biaya sebelum melanjutkan.';

  return [
    {
      id: 'scene-0',
      sceneTitle: '01 · Profil & Keputusan',
      text: `Ringkasan studi kelayakan ${name} untuk periode ${years} tahun. Dengan kebutuhan modal ${capexSpoken} dan proyeksi pendapatan ${revSpoken}, proyek ini ${verdict}.`,
    },
    {
      id: 'scene-1',
      sceneTitle: '02 · Empat KPI Utama',
      text: `Dari indikator utama, proyek mencatat NPV sebesar ${npvSpoken}, ${irrSpoken}, waktu ${paybackSpoken}, serta Profitability Index ${piSpoken}.`,
    },
    {
      id: 'scene-2',
      sceneTitle: '03 · Grafik & Arus Kas',
      text: `Secara operasional, total laba bersih mencapai ${netProfitSpoken} dengan ROI ${formatSpokenPercent(metrics.roiPct, 1)}. ${peakRevSpoken}`,
    },
    {
      id: 'scene-3',
      sceneTitle: '04 · Skenario & Rekomendasi',
      text: `${scenarioSummary} ${closingRec}`,
    },
  ];
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function fetchAndDecodeFsVoiceover(params: {
  segments: VoiceoverSegmentScript[];
  voiceName: TtsVoiceName;
  signal?: AbortSignal;
}): Promise<DecodedVoiceoverClip[]> {
  const { segments, voiceName, signal } = params;

  const res = await fetch('/api/fs-voiceover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      voiceName,
      segments: segments.map((s) => ({ id: s.id, text: s.text })),
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    clips?: Array<{ id: string; audioBase64: string; mimeType: string }>;
  };

  if (!res.ok) {
    throw new Error(
      payload.error || 'Gagal membuat suara narator AI di server.',
    );
  }

  const clips = Array.isArray(payload.clips) ? payload.clips : [];
  if (clips.length === 0) {
    throw new Error('Server tidak mengembalikan audio narasi.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const decodeCtx = new AudioCtx();

  try {
    const decoded: DecodedVoiceoverClip[] = [];
    for (const clip of clips) {
      const ab = base64ToArrayBuffer(clip.audioBase64);
      const audioBuffer = await decodeCtx.decodeAudioData(ab.slice(0));
      decoded.push({
        id: clip.id,
        audioBuffer,
        durationSec: audioBuffer.duration,
      });
    }
    return decoded;
  } finally {
    void decodeCtx.close().catch(() => undefined);
  }
}
