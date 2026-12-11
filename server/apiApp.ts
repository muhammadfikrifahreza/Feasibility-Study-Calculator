import 'dotenv/config';
import express, { type Express } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiExtractedPayload } from '../src/utils/aiDocumentMapper.ts';
import { mapExtractedPayloadToProjectState } from '../src/utils/aiDocumentMapper.ts';
import type { ForeignCurrencyCode } from '../src/types/feasibility.ts';
import { DEFAULT_EXCHANGE_RATES, FOREIGN_CURRENCIES } from '../src/utils/currencies.ts';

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

function isTransientError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 503 || status === 502 || status === 504) return true;
  const rawMessage = (err instanceof Error ? err.message : String(err)).toUpperCase();
  return (
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('HIGH DEMAND') ||
    rawMessage.includes('ETIMEDOUT') ||
    rawMessage.includes('ECONNRESET') ||
    rawMessage.includes('503')
  );
}

function classifyGeminiError(err: unknown): { status: number; message: string } {
  const status = (err as { status?: number })?.status;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const upper = rawMessage.toUpperCase();

  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || status === 403 || upper.includes('403')) {
    return {
      status: 403,
      message: 'API key Gemini tidak valid atau belum memiliki izin. Periksa konfigurasi GEMINI_API_KEY di environment server.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || status === 429 || upper.includes('429')) {
    return {
      status: 429,
      message: 'Batas kuota permintaan AI sedang penuh. Silakan coba beberapa saat lagi.',
    };
  }
  if (status === 503 || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND')) {
    return {
      status: 503,
      message: 'Server AI sedang mengalami lonjakan permintaan sementara. Silakan klik Analisis & Ekstrak Data kembali dalam beberapa detik.',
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
    message: 'Gagal memproses dokumen dengan AI. Pastikan isi dokumen terbaca jelas dan coba kembali.',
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
        error: 'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY di .env atau Environment Variables Vercel untuk mengaktifkan impor AI.',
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

  return app;
}
