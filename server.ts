import 'dotenv/config';
import express, { type Express } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiExtractedPayload } from './src/utils/aiDocumentMapper.ts';
import { mapExtractedPayloadToProjectState } from './src/utils/aiDocumentMapper.ts';
import type { ForeignCurrencyCode } from './src/types/feasibility.ts';
import { DEFAULT_EXCHANGE_RATES, FOREIGN_CURRENCIES } from './src/utils/currencies.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB decoded payload limit
const MAX_TEXT_CHARS = 120_000;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'text/plain',
  'text/csv',
  'text/markdown',
]);

interface ExtractDocumentBody {
  fileName?: string;
  mimeType?: string;
  dataBase64?: string;
  textContent?: string;
  userHint?: string;
}

interface FsChatMessageInput {
  role?: string;
  text?: string;
}

interface FsChatBody {
  projectContext?: string;
  messages?: FsChatMessageInput[];
  mode?: 'chat' | 'detailed_narrative';
}

const MAX_FS_CONTEXT_CHARS = 50_000;
const MAX_CHAT_MESSAGES = 16;
const MAX_CHAT_MESSAGE_CHARS = 4_000;

const EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Ringkasan singkat berbahasa Indonesia mengenai data yang berhasil dideteksi dari dokumen.',
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Catatan atau peringatan jika ada parameter penting yang tidak tercantum sehingga diasumsikan (misal WACC, pajak, umur proyek, atau satuan mata uang).',
    },
    general: {
      type: Type.OBJECT,
      properties: {
        projectName: { type: Type.STRING },
        duration: { type: Type.INTEGER, description: 'Umur proyek dalam tahun (1 sampai 30).' },
        baseYear: { type: Type.INTEGER, description: 'Tahun dasar awal investasi (Tahun ke-0), misal 2026.' },
        discountRate: { type: Type.NUMBER, description: 'Discount rate / WACC dalam persen (misal 12 untuk 12%).' },
        taxRate: { type: Type.NUMBER, description: 'Tarif pajak penghasilan dalam persen (default 22).' },
        enableLossCarryForward: { type: Type.BOOLEAN },
        initialWorkingCapital: { type: Type.NUMBER, description: 'Modal kerja awal dalam Rupiah penuh.' },
        returnWorkingCapital: { type: Type.BOOLEAN },
        enableRevenueSharing: { type: Type.BOOLEAN },
        revenueSharingRate: { type: Type.NUMBER, description: 'Persentase biaya bagi hasil dari total pendapatan kotor (0-100).' },
      },
    },
    revenues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          yearlyValues: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Nilai pendapatan tahunan (Tahun 1 s.d. Tahun ke-duration) dalam Rupiah penuh.',
          },
          escalationMode: {
            type: Type.STRING,
            description: 'Salah satu dari: fixed, custom, none.',
          },
          fixedEscalationRate: { type: Type.NUMBER, description: 'Persentase kenaikan per tahun jika mode fixed.' },
          hasManualPerYearEdits: { type: Type.BOOLEAN },
        },
      },
    },
    investments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          timingMode: { type: Type.STRING, description: 'upfront atau staged' },
          upfrontAmount: { type: Type.NUMBER, description: 'Nominal investasi sekaligus di Tahun 0 dalam Rupiah penuh.' },
          stagedAmounts: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Nominal investasi per tahun dimulai dari Tahun 0, Tahun 1, dst. jika bertahap.',
          },
          isDepreciable: { type: Type.BOOLEAN, description: 'False untuk tanah atau biaya non-susut; true untuk bangunan/mesin/peralatan.' },
          usefulLife: { type: Type.INTEGER, description: 'Umur ekonomis aset dalam tahun (>= 1).' },
          salvageValue: { type: Type.NUMBER, description: 'Nilai sisa di akhir umur proyek dalam Rupiah penuh.' },
        },
      },
    },
    opex: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          yearlyValues: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Nilai biaya operasional tahunan (Tahun 1 s.d. Tahun ke-duration) dalam Rupiah penuh.',
          },
          escalationMode: { type: Type.STRING, description: 'Salah satu dari: fixed, custom, none.' },
          fixedEscalationRate: { type: Type.NUMBER },
          hasManualPerYearEdits: { type: Type.BOOLEAN },
        },
      },
    },
    notes: {
      type: Type.OBJECT,
      properties: {
        businessAssumptions: { type: Type.STRING },
        targetMarket: { type: Type.STRING },
        risks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              risk: { type: Type.STRING },
              level: { type: Type.STRING, description: 'Rendah, Sedang, atau Tinggi' },
              mitigation: { type: Type.STRING },
            },
          },
        },
      },
    },
  },
};

const RISK_GENERATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Ringkasan singkat (1-2 kalimat) mengenai profil risiko utama proyek.',
    },
    risks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          risk: {
            type: Type.STRING,
            description: 'Deskripsi risiko bisnis/finansial/operasional yang spesifik sesuai proyek (5-18 kata).',
          },
          level: {
            type: Type.STRING,
            description: 'Tingkat dampak risiko, harus tepat salah satu dari: Rendah, Sedang, Tinggi.',
          },
          mitigation: {
            type: Type.STRING,
            description: 'Langkah mitigasi konkret, terukur, dan dapat diterapkan langsung (10-28 kata).',
          },
        },
        required: ['risk', 'level', 'mitigation'],
      },
    },
  },
  required: ['summary', 'risks'],
};

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsAi: { apiKey: string; client: GoogleGenAI } | null = null;

function getTtsAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (cachedTtsAi && cachedTtsAi.apiKey === apiKey) {
    return cachedTtsAi.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedTtsAi = { apiKey, client };
  return client;
}

const ALLOWED_TTS_VOICES = new Set(['Kore', 'Charon', 'Puck', 'Fenrir', 'Zephyr']);

async function generateVoiceoverClipWithRetry(
  ttsAi: GoogleGenAI,
  text: string,
  voiceName: string,
): Promise<string> {
  const delays = [0, 650];
  let lastError: unknown;

  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[i]));
    }
    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style:
                    'Clear, poised, warm Indonesian executive financial presenter speaking at a natural crisp pace',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Model TTS tidak mengembalikan data audio.');
      }
      return base64Audio;
    } catch (err) {
      lastError = err;
      if (i < delays.length - 1 && isTransientError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

function isTransientError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 503 || status === 502 || status === 504) return true;
  const rawMessage = (err instanceof Error ? err.message : String(err)).toUpperCase();
  return (
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('HIGH DEMAND') ||
    rawMessage.includes('ETIMEDOUT') ||
    rawMessage.includes('ECONNRESET') ||
    rawMessage.includes('TIMEOUT') ||
    rawMessage.includes('ABORT') ||
    rawMessage.includes('503')
  );
}

function classifyGeminiError(
  err: unknown,
  context: 'document' | 'memo' | 'chat' | 'voiceover' | 'risks' = 'document',
): { status: number; message: string } {
  const status = (err as { status?: number })?.status;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const upper = rawMessage.toUpperCase();
  const actionLabel =
    context === 'memo'
      ? 'Buat Narasi AI'
      : context === 'chat'
      ? 'Kirim Pertanyaan'
      : context === 'voiceover'
      ? 'Buat Suara Narator'
      : context === 'risks'
      ? 'Buat Risiko dengan AI'
      : 'Analisis & Ekstrak Data';

  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || status === 403 || upper.includes('403')) {
    return {
      status: 403,
      message: 'API key Gemini tidak valid atau belum memiliki izin. Periksa konfigurasi di panel Settings > Secrets.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || status === 429 || upper.includes('429')) {
    return {
      status: 429,
      message: 'Batas kuota permintaan AI sedang penuh. Silakan coba beberapa saat lagi.',
    };
  }
  if (
    status === 503 ||
    status === 504 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('TIMEOUT') ||
    upper.includes('ABORT')
  ) {
    return {
      status: 503,
      message: `Server AI sedang mengalami lonjakan permintaan sementara. Silakan klik ${actionLabel} kembali dalam beberapa detik.`,
    };
  }
  if (upper.includes('NOT_FOUND') || status === 404 || upper.includes('404')) {
    return {
      status: 502,
      message: 'Layanan model AI sedang tidak tersedia. Silakan coba lagi.',
    };
  }
  return {
    status: 500,
    message:
      context === 'memo'
        ? 'Gagal menyusun memo eksekutif dengan AI. Silakan coba kembali dalam beberapa saat.'
        : context === 'chat'
        ? 'Gagal memproses pertanyaan dengan AI. Silakan coba beberapa saat lagi.'
        : context === 'voiceover'
        ? 'Gagal membuat suara narator AI. Silakan coba beberapa saat lagi.'
        : context === 'risks'
        ? 'Gagal menyusun daftar risiko & mitigasi dengan AI. Silakan coba beberapa saat lagi.'
        : 'Gagal memproses dokumen dengan AI. Pastikan isi dokumen terbaca jelas dan coba kembali.',
  };
}

async function generateExtractionWithRetry(
  ai: GoogleGenAI,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
  systemInstruction: string,
) {
  const attempts: Array<{ model: string; useThinkingLow: boolean; delayBeforeMs: number }> = [
    { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 0 },
    { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 900 },
    { model: 'gemini-3.5-flash-lite', useThinkingLow: false, delayBeforeMs: 300 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, useThinkingLow, delayBeforeMs } = attempts[i];
    if (delayBeforeMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayBeforeMs));
    }
    try {
      return await ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: EXTRACTION_SCHEMA,
          ...(useThinkingLow
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
    } catch (err) {
      lastError = err;
      if (i < attempts.length - 1 && isTransientError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function generateRisksWithRetry(
  ai: GoogleGenAI,
  prompt: string,
  systemInstruction: string,
) {
  const attempts: Array<{ model: string; useThinkingLow: boolean; delayBeforeMs: number }> = [
    { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 0 },
    { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 700 },
    { model: 'gemini-3.5-flash-lite', useThinkingLow: false, delayBeforeMs: 250 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, useThinkingLow, delayBeforeMs } = attempts[i];
    if (delayBeforeMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayBeforeMs));
    }
    try {
      return await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: RISK_GENERATION_SCHEMA,
          ...(useThinkingLow
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
    } catch (err) {
      lastError = err;
      if (i < attempts.length - 1 && isTransientError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function openFsChatStreamWithRetry(
  ai: GoogleGenAI,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  systemInstruction: string,
  mode: 'chat' | 'detailed_narrative' = 'chat',
) {
  const attempts: Array<{ model: string; useThinkingLow: boolean; delayBeforeMs: number }> =
    mode === 'detailed_narrative'
      ? [
          { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 0 },
          { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 650 },
          { model: 'gemini-3.5-flash-lite', useThinkingLow: false, delayBeforeMs: 250 },
        ]
      : [
          { model: 'gemini-3.5-flash-lite', useThinkingLow: false, delayBeforeMs: 0 },
          { model: 'gemini-3.5-flash-lite', useThinkingLow: false, delayBeforeMs: 450 },
          { model: 'gemini-4-hydrogen', useThinkingLow: true, delayBeforeMs: 250 },
        ];

  const maxOutputTokens = mode === 'detailed_narrative' ? 8192 : 4096;

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, useThinkingLow, delayBeforeMs } = attempts[i];
    if (delayBeforeMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayBeforeMs));
    }
    try {
      return await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          maxOutputTokens,
          ...(useThinkingLow
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
    } catch (err) {
      lastError = err;
      if (i < attempts.length - 1 && isTransientError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

interface CachedExchangeRatesPayload {
  rates: Record<ForeignCurrencyCode, number>;
  source: string;
  updatedAt: string;
  fetchedAt: string;
  isFallback: boolean;
  expiresAtMs: number;
}

const EXCHANGE_RATE_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedExchangeRates: CachedExchangeRatesPayload | null = null;

function buildRatesFromUsdBase(
  usdRates: Record<string, unknown>,
): Record<ForeignCurrencyCode, number> | null {
  const idrPerUsd = Number(usdRates.IDR);
  if (!Number.isFinite(idrPerUsd) || idrPerUsd <= 0) return null;

  const result = { ...DEFAULT_EXCHANGE_RATES };
  result.USD = Math.round(idrPerUsd * 100) / 100;

  for (const code of FOREIGN_CURRENCIES) {
    if (code === 'USD') continue;
    const unitsPerUsd = Number(usdRates[code]);
    if (Number.isFinite(unitsPerUsd) && unitsPerUsd > 0) {
      result[code] = Math.round((idrPerUsd / unitsPerUsd) * 100) / 100;
    }
  }
  return result;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveRatesFromProviders(
  forceRefresh: boolean,
): Promise<CachedExchangeRatesPayload> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedExchangeRates && cachedExchangeRates.expiresAtMs > nowMs) {
    return cachedExchangeRates;
  }

  // Provider 1: ExchangeRate-API Open Access (USD base for high IDR precision)
  try {
    const data = (await fetchJsonWithTimeout(
      'https://open.er-api.com/v6/latest/USD',
    )) as {
      result?: string;
      time_last_update_unix?: number;
      rates?: Record<string, unknown>;
    };
    const parsedRates = data?.rates ? buildRatesFromUsdBase(data.rates) : null;
    if (data?.result === 'success' && parsedRates) {
      const updatedIso =
        typeof data.time_last_update_unix === 'number' &&
        Number.isFinite(data.time_last_update_unix)
          ? new Date(data.time_last_update_unix * 1000).toISOString()
          : new Date().toISOString();
      const payload: CachedExchangeRatesPayload = {
        rates: parsedRates,
        source: 'ExchangeRate-API (Real-Time)',
        updatedAt: updatedIso,
        fetchedAt: new Date().toISOString(),
        isFallback: false,
        expiresAtMs: nowMs + EXCHANGE_RATE_CACHE_TTL_MS,
      };
      cachedExchangeRates = payload;
      return payload;
    }
  } catch {
    // Fall through to secondary provider
  }

  // Provider 2: Frankfurter (European Central Bank reference rates)
  try {
    const symbols = ['IDR', ...FOREIGN_CURRENCIES.filter((c) => c !== 'USD')].join(',');
    const data = (await fetchJsonWithTimeout(
      `https://api.frankfurter.dev/v1/latest?base=USD&symbols=${symbols}`,
    )) as {
      date?: string;
      rates?: Record<string, unknown>;
    };
    const parsedRates = data?.rates ? buildRatesFromUsdBase(data.rates) : null;
    if (parsedRates) {
      const updatedIso =
        typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
          ? new Date(`${data.date}T16:00:00Z`).toISOString()
          : new Date().toISOString();
      const payload: CachedExchangeRatesPayload = {
        rates: parsedRates,
        source: 'ECB (Frankfurter)',
        updatedAt: updatedIso,
        fetchedAt: new Date().toISOString(),
        isFallback: false,
        expiresAtMs: nowMs + EXCHANGE_RATE_CACHE_TTL_MS,
      };
      cachedExchangeRates = payload;
      return payload;
    }
  } catch {
    // Fall back to cached rates if available, otherwise defaults
  }

  if (cachedExchangeRates) {
    return cachedExchangeRates;
  }

  return {
    rates: { ...DEFAULT_EXCHANGE_RATES },
    source: 'Kurs Referensi Default',
    updatedAt: new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    isFallback: true,
    expiresAtMs: nowMs + 60_000,
  };
}

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/exchange-rates', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await fetchLiveRatesFromProviders(forceRefresh);
    res.json({
      rates: data.rates,
      source: data.source,
      updatedAt: data.updatedAt,
      fetchedAt: data.fetchedAt,
      isFallback: data.isFallback,
    });
  });

  app.post('/api/extract-document', async (req, res) => {
    const body = (req.body ?? {}) as ExtractDocumentBody;
    const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 180) : 'dokumen';
    const userHint = typeof body.userHint === 'string' ? body.userHint.trim().slice(0, 1000) : '';
    const textContent = typeof body.textContent === 'string' ? body.textContent.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase().trim() : '';
    const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';

    if (!textContent && !dataBase64) {
      res.status(400).json({
        error: 'Dokumen kosong. Unggah file atau tempelkan teks dokumen terlebih dahulu.',
      });
      return;
    }

    if (textContent.length > MAX_TEXT_CHARS) {
      res.status(413).json({
        error: `Isi teks dokumen terlalu panjang (maksimal ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter).`,
      });
      return;
    }

    if (dataBase64) {
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Format file tidak didukung. Gunakan Excel (.xlsx/.xls/.csv), PDF, gambar (PNG/JPG/WEBP), atau teks.',
        });
        return;
      }
      if (!/^[A-Za-z0-9+/=\s]+$/.test(dataBase64)) {
        res.status(400).json({ error: 'Format data file tidak valid.' });
        return;
      }
      const estimatedBytes = Math.floor((dataBase64.replace(/\s+/g, '').length * 3) / 4);
      if (estimatedBytes > MAX_UPLOAD_BYTES) {
        res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 10 MB.' });
        return;
      }
    }

    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan secret GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan impor AI.',
      });
      return;
    }

    const systemInstruction = [
      'Anda adalah analis keuangan dan studi kelayakan bisnis profesional di Indonesia.',
      'Tugas Anda: mengekstrak data dari dokumen bisnis/keuangan/RAB/Excel/PDF/gambar ke dalam struktur JSON studi kelayakan dalam satuan Rupiah penuh (IDR).',
      'Aturan konversi angka:',
      '- Konversi seluruh singkatan atau skala tabel menjadi Rupiah penuh (contoh: "150 juta" -> 150000000; "dalam ribuan Rp" angka 2500 -> 2500000; "1,5 M" -> 1500000000).',
      '- Jika terdapat data bulanan tanpa total tahunan, setahunkan (x 12) dan catat di warnings.',
      '- Jika tabel sudah memuat angka per tahun (Tahun 1, Tahun 2, dst.), isi yearlyValues sesuai urutan tahun dan set hasManualPerYearEdits: true, escalationMode: "none".',
      '- Jika hanya ada nilai Tahun 1 dan persentase kenaikan tahunan (eskalasi/inflasi/pertumbuhan), isi yearlyValues dengan nilai Tahun 1, set hasManualPerYearEdits: false, escalationMode: "fixed", dan fixedEscalationRate sesuai persennya.',
      '- Pisahkan secara tepat antara Pendapatan (revenues), Biaya Investasi/CapEx (investments), Modal Kerja Awal (initialWorkingCapital), dan Biaya Operasional/OpEx (opex).',
      '- Jangan masukkan penyusutan sebagai item opex (penyusutan dihitung otomatis dari item investments).',
      '- Jika dokumen menyebut skema revenue sharing / bagi hasil berbasis persentase omzet/pendapatan kotor, aktifkan enableRevenueSharing: true dan isi revenueSharingRate.',
      '- Untuk aset tanah atau perizinan tak berwujud tanpa penyusutan, set isDepreciable: false; untuk mesin, peralatan, bangunan, kendaraan, set isDepreciable: true beserta estimasi usefulLife.',
      '- Jika ada parameter wajib (misal WACC, tarif pajak, atau umur proyek) yang tidak disebutkan di dokumen, gunakan default wajar (WACC 12%, pajak 22%, durasi 5 tahun) dan jelaskan di warnings dalam Bahasa Indonesia.',
    ].join('\n');

    const promptLines = [
      `Nama dokumen: ${fileName}`,
      userHint ? `Catatan tambahan pengguna: ${userHint}` : '',
      textContent
        ? `Berikut isi dokumen yang diekstrak:\n\n${textContent}`
        : 'Ekstrak seluruh komponen studi kelayakan dari file terlampir secara akurat.',
    ].filter(Boolean);

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (dataBase64) {
      const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: dataBase64.replace(/\s+/g, ''),
        },
      });
    }
    parts.push({ text: promptLines.join('\n\n') });

    try {
      const response = await generateExtractionWithRetry(ai, parts, systemInstruction);

      const rawJson = (response.text ?? '{}').trim();
      const parsedPayload = JSON.parse(rawJson) as AiExtractedPayload;
      const mapped = mapExtractedPayloadToProjectState(parsedPayload, fileName);

      res.json(mapped);
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.post('/api/fs-chat', async (req, res) => {
    const body = (req.body ?? {}) as FsChatBody;
    const projectContext =
      typeof body.projectContext === 'string' ? body.projectContext.trim() : '';

    if (!projectContext) {
      res.status(400).json({
        error: 'Data proyek studi kelayakan tidak tersedia untuk dianalisis.',
      });
      return;
    }

    if (projectContext.length > MAX_FS_CONTEXT_CHARS) {
      res.status(413).json({
        error: 'Ukuran ringkasan data proyek melebihi batas maksimal.',
      });
      return;
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const normalizedMessages = rawMessages
      .slice(-MAX_CHAT_MESSAGES)
      .map((msg) => ({
        role: msg.role === 'model' ? ('model' as const) : ('user' as const),
        text: typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT_MESSAGE_CHARS) : '',
      }))
      .filter((msg) => msg.text.length > 0);

    if (
      normalizedMessages.length === 0 ||
      normalizedMessages[normalizedMessages.length - 1].role !== 'user'
    ) {
      res.status(400).json({
        error: 'Tuliskan pertanyaan terlebih dahulu sebelum mengirim.',
      });
      return;
    }

    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan secret GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan fitur Tanya AI.',
      });
      return;
    }

    const mode = body.mode === 'detailed_narrative' ? 'detailed_narrative' : 'chat';
    const systemInstruction = (
      mode === 'detailed_narrative'
        ? [
            'Anda adalah analis studi kelayakan bisnis (Feasibility Study) dan penyusun laporan eksekutif senior di Indonesia.',
            'Tugas Anda: menyusun NARASI RINGKASAN STUDI KELAYAKAN YANG MENDETAIL, runtut, formal, dan siap digunakan dalam dokumen laporan bisnis atau memo investasi berdasarkan DATA PROYEK AKTIF di bawah ini.',
            'Struktur wajib narasi (gunakan heading `##` yang jelas dan paragraf analitis yang mengalir, dilengkapi poin ringkas/angka tebal `**...**` bila memperjelas data):',
            '## 1. Pendahuluan, Profil Proyek & Asumsi Dasar (nama proyek, horizon analisis, tahun dasar, WACC, tarif pajak, kompensasi rugi fiskal, mata uang/kurs, serta asumsi bisnis dan target pasar jika tersedia)',
            '## 2. Kebutuhan Investasi & Struktur Permodalan (rincian CapEx upfront/bertahap, kebijakan penyusutan dan nilai sisa, serta modal kerja awal dan pengembaliannya)',
            '## 3. Proyeksi Pendapatan, Biaya Operasional & Arus Kas (komponen pendapatan utama, pertumbuhan/eskalasi, struktur OpEx dan bagi hasil bila aktif, dinamika EBITDA, laba bersih, serta puncak arus kas tahunan)',
            '## 4. Evaluasi Kelayakan Finansial (analisis mendalam atas NPV, perbandingan IRR vs WACC beserta spread-nya, Simple & Discounted Payback Period, Profitability Index, dan PV arus kas masuk vs investasi)',
            '## 5. Kinerja Rasio Keuangan & Titik Impas (BEP) (rata-rata EBITDA Margin, Net Margin, Operating Ratio, ROA, ROIC, Cash Conversion, serta nilai BEP dan Margin of Safety)',
            '## 6. Analisis Sensitivitas, Skenario & Batas Aman (Switching Values) (variabel paling sensitif, ketahanan di skenario Pesimis/Moderat/Optimis, serta batas aman penurunan pendapatan atau kenaikan biaya sebelum NPV=0)',
            '## 7. Risiko Utama, Mitigasi & Kesimpulan Rekomendasi (risiko tercatat beserta mitigasi praktis dan keputusan kelayakan akhir yang tegas).',
            'Aturan ketat:',
            '- Gunakan HANYA angka yang terdapat pada DATA PROYEK AKTIF (jangan mengarang angka eksternal).',
            '- Tulis dalam Bahasa Indonesia bisnis yang lugas, berwibawa, namun mudah dipahami manajemen maupun investor.',
            '- Berikan pembahasan yang mendalam dan menyeluruh (sekitar 750–1.300 kata). Jika data proyek masih kosong (Rp 0), jelaskan bagian yang belum terisi agar pengguna tahu apa yang perlu dilengkapi.',
          ]
        : [
            'Anda adalah penasihat keuangan dan analis studi kelayakan bisnis (Feasibility Study) senior di Indonesia.',
            'Tugas Anda: menjawab pertanyaan pengguna secara akurat, tajam, praktis, dan mudah dipahami terkait data studi kelayakan proyek aktif di bawah ini.',
            'Aturan wajib:',
            '- Gunakan HANYA angka dan fakta yang tercantum dalam DATA PROYEK AKTIF di bawah sebagai sumber kebenaran. Jangan mengarang angka proyek.',
            '- Jika Anda melakukan perhitungan turunan dari angka proyek (misalnya selisih, rasio, atau simulasi dampak), tunjukkan langkah atau asumsi perhitungannya secara jelas.',
            '- Jika data proyek masih kosong atau bernilai nol, beri tahu dengan sopan bagian mana yang perlu diisi pengguna terlebih dahulu.',
            '- Gunakan Bahasa Indonesia yang natural dan profesional. Format jawaban dengan poin ringkas, angka tebal (**...**), atau tabel kecil bila membantu pembacaan.',
            '- Jawab langsung ke inti persoalan (tidak bertele-tele, idealnya 150–350 kata kecuali pengguna meminta rincian mendalam).',
          ]
    )
      .concat(['', '=== DATA PROYEK AKTIF ===', projectContext])
      .join('\n');

    const contents = normalizedMessages.map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    }));

    let clientAborted = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
      }
    });

    try {
      const stream = await openFsChatStreamWithRetry(ai, contents, systemInstruction, mode);
      if (clientAborted) {
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let accumulatedText = '';
      let lastFinishReason: string | undefined;

      for await (const chunk of stream) {
        if (clientAborted) break;
        const candidateFinish = chunk.candidates?.[0]?.finishReason;
        if (candidateFinish) {
          lastFinishReason = String(candidateFinish);
        }
        const delta = chunk.text;
        if (delta) {
          accumulatedText += delta;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      }

      if (!clientAborted && !res.writableEnded) {
        const abnormalFinish =
          lastFinishReason &&
          lastFinishReason !== 'STOP' &&
          lastFinishReason !== 'FINISH_REASON_UNSPECIFIED';
        const trimmedAccum = accumulatedText.trim();
        const headingCount = (trimmedAccum.match(/^#{1,3}\s+/gm) ?? []).length;
        const looksIncompleteNarrative =
          mode === 'detailed_narrative' &&
          (trimmedAccum.length < 900 ||
            headingCount < 5 ||
            !/[.!?*)"'|\]:]$/.test(trimmedAccum));

        if (abnormalFinish || looksIncompleteNarrative) {
          res.write(
            `data: ${JSON.stringify({
              error: 'Narasi AI terhenti sebelum selesai. Menggunakan ringkasan lengkap atau silakan coba lagi.',
            })}\n\n`,
          );
        } else {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        }
        res.end();
      }
    } catch (err) {
      const classified = classifyGeminiError(err, 'chat');
      if (!res.headersSent) {
        res.status(classified.status).json({ error: classified.message });
      } else if (!clientAborted && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: classified.message })}\n\n`);
        res.end();
      }
    } finally {
      if (res.headersSent && !res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/fs-voiceover', async (req, res) => {
    const body = (req.body ?? {}) as {
      voiceName?: unknown;
      segments?: unknown;
    };
    const rawVoice =
      typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Kore';
    const voiceName = ALLOWED_TTS_VOICES.has(rawVoice) ? rawVoice : 'Kore';

    const rawSegments = Array.isArray(body.segments) ? body.segments : [];
    const segments = rawSegments
      .slice(0, 6)
      .map((item, idx) => {
        const obj = (item ?? {}) as { id?: unknown; text?: unknown };
        return {
          id:
            typeof obj.id === 'string' && obj.id.trim()
              ? obj.id.trim().slice(0, 40)
              : `scene-${idx}`,
          text:
            typeof obj.text === 'string'
              ? obj.text.trim().slice(0, 700)
              : '',
        };
      })
      .filter((seg) => seg.text.length > 0);

    if (segments.length === 0) {
      res.status(400).json({
        error: 'Naskah narasi kosong. Isi minimal satu segmen penjelasan.',
      });
      return;
    }

    const ttsAi = getTtsAiClient();
    if (!ttsAi) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan secret GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan suara narator AI.',
      });
      return;
    }

    try {
      const clips = await Promise.all(
        segments.map(async (seg) => {
          const audioBase64 = await generateVoiceoverClipWithRetry(
            ttsAi,
            seg.text,
            voiceName,
          );
          return {
            id: seg.id,
            audioBase64,
            mimeType: 'audio/wav' as const,
          };
        }),
      );

      res.json({ voiceName, clips });
    } catch (err) {
      const classified = classifyGeminiError(err, 'voiceover');
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.post('/api/generate-risks', async (req, res) => {
    const body = (req.body ?? {}) as {
      projectContext?: unknown;
      focusHint?: unknown;
      existingRisks?: unknown;
      count?: unknown;
    };
    const projectContext =
      typeof body.projectContext === 'string' ? body.projectContext.trim() : '';

    if (!projectContext) {
      res.status(400).json({
        error: 'Data proyek belum tersedia untuk menyusun daftar risiko.',
      });
      return;
    }

    if (projectContext.length > MAX_FS_CONTEXT_CHARS) {
      res.status(413).json({
        error: 'Ukuran ringkasan data proyek melebihi batas maksimal.',
      });
      return;
    }

    const focusHint =
      typeof body.focusHint === 'string' ? body.focusHint.trim().slice(0, 400) : '';
    const countRaw = Number(body.count);
    const count = Number.isFinite(countRaw)
      ? Math.max(3, Math.min(8, Math.round(countRaw)))
      : 5;
    const existingRisks = Array.isArray(body.existingRisks)
      ? body.existingRisks
          .slice(0, 12)
          .map((item) => {
            const obj = (item ?? {}) as { risk?: unknown; level?: unknown };
            return {
              risk: typeof obj.risk === 'string' ? obj.risk.trim().slice(0, 200) : '',
              level: typeof obj.level === 'string' ? obj.level.trim().slice(0, 20) : '',
            };
          })
          .filter((r) => r.risk.length > 0)
      : [];

    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan secret GEMINI_API_KEY di Settings > Secrets untuk mengaktifkan pembuatan risiko AI.',
      });
      return;
    }

    const systemInstruction = [
      'Anda adalah konsultan manajemen risiko dan analis studi kelayakan bisnis (Feasibility Study) senior di Indonesia.',
      `Tugas Anda: menyusun tepat ${count} risiko bisnis, finansial, operasional, pasar, atau regulasi yang spesifik dan relevan berdasarkan DATA PROYEK AKTIF.`,
      'Aturan wajib:',
      '- Sesuaikan setiap risiko dengan komponen nyata proyek (nama proyek, item pendapatan, CapEx, OpEx, valuta asing jika ada, titik sensitif / switching value, atau sumber asumsi item).',
      '- Hindari risiko generik bila ada detail spesifik proyek yang dapat dirujuk.',
      '- Setiap risiko harus memiliki tingkat dampak yang proporsional (campuran wajar dari Rendah, Sedang, Tinggi) dan rencana mitigasi yang konkret serta dapat dijalankan.',
      '- Gunakan Bahasa Indonesia profesional yang ringkas dan jelas.',
      existingRisks.length > 0
        ? '- Hindari mengulang risiko yang sudah ada pada daftar risiko saat ini.'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const promptParts = [
      `Susun ${count} risiko utama dan mitigasinya untuk proyek berikut.`,
      focusHint ? `Fokus tambahan dari pengguna: ${focusHint}` : '',
      existingRisks.length > 0
        ? `Risiko yang sudah tercatat saat ini (hindari duplikasi):\n${existingRisks
            .map((r, i) => `${i + 1}. [${r.level || 'Sedang'}] ${r.risk}`)
            .join('\n')}`
        : '',
      '=== DATA PROYEK AKTIF ===',
      projectContext,
    ].filter(Boolean);

    try {
      const response = await generateRisksWithRetry(
        ai,
        promptParts.join('\n\n'),
        systemInstruction,
      );
      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        summary?: unknown;
        risks?: Array<{ risk?: unknown; level?: unknown; mitigation?: unknown }>;
      };

      const normalizeRiskLevel = (rawLevel: unknown): 'Rendah' | 'Sedang' | 'Tinggi' => {
        const lower = typeof rawLevel === 'string' ? rawLevel.trim().toLowerCase() : '';
        if (lower.includes('tinggi') || lower.includes('high')) return 'Tinggi';
        if (lower.includes('rendah') || lower.includes('low')) return 'Rendah';
        return 'Sedang';
      };

      const stamp = Date.now();
      const risks = Array.isArray(parsed.risks)
        ? parsed.risks
            .map((item, idx) => ({
              id: `risk-ai-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              risk: typeof item?.risk === 'string' ? item.risk.trim().slice(0, 240) : '',
              level: normalizeRiskLevel(item?.level),
              mitigation:
                typeof item?.mitigation === 'string' ? item.mitigation.trim().slice(0, 320) : '',
            }))
            .filter((item) => item.risk.length > 0 && item.mitigation.length > 0)
            .slice(0, count)
        : [];

      if (risks.length === 0) {
        res.status(502).json({
          error: 'AI tidak mengembalikan daftar risiko yang valid. Silakan coba lagi.',
        });
        return;
      }

      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 320)
          : `${risks.length} risiko utama berhasil disusun berdasarkan struktur finansial dan asumsi proyek.`;

      res.json({ summary, risks });
    } catch (err) {
      const classified = classifyGeminiError(err, 'risks');
      res.status(classified.status).json({ error: classified.message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith('/api')) {
        const status =
          typeof (err as { status?: number })?.status === 'number'
            ? (err as { status: number }).status
            : 500;
        res.status(status).json({
          error:
            status === 413
              ? 'Ukuran data melebihi batas maksimal server.'
              : 'Terjadi gangguan pada server API.',
        });
        return;
      }
      next(err);
    },
  );

  return app;
}

async function startServer(): Promise<void> {
  const app = createApiApp();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
