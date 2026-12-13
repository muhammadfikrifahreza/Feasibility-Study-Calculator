import React, { useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  CurrencyCode,
  ForeignCurrencyCode,
  GeneralParams,
  ProjectNotes,
  RiskLevel,
  RiskNote,
  ValidationErrors,
} from '../../types/feasibility';
import { InfoTooltip } from '../InfoTooltip';
import { CurrencyInput } from '../CurrencyInput';
import { IOSSwitch } from '../IOSSwitch';
import { StepVisualBanner } from '../StepVisualBanner';
import { AutoScrollText } from '../AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { CollapsibleContent, IOS_SPRING, SMOOTH_EASE } from '../MotionPrimitives';
import { ExplainSectionButton } from '../ExplainSectionButton';
import {
  CURRENCY_META,
  FOREIGN_CURRENCIES,
  SUPPORTED_CURRENCIES,
  resolveExchangeRates,
} from '../../utils/currencies';
import { formatRupiah } from '../../utils/formatters';

interface GeneralParamsStepProps {
  general: GeneralParams;
  notes: ProjectNotes;
  errors: ValidationErrors['general'];
  onChange: (updated: Partial<GeneralParams>) => void;
  onNotesChange: (updated: ProjectNotes) => void;
  onDurationChange: (newDuration: number) => void;
  onOpenAiImport?: () => void;
  onRefreshExchangeRates?: () => Promise<void>;
  isRefreshingRates?: boolean;
  rateRefreshError?: string | null;
  onGenerateAiRisks?: (focusHint?: string) => Promise<{ summary?: string; risks: RiskNote[] }>;
  onExplainSection?: () => void;
}

const RISK_LEVEL_BADGE: Record<RiskLevel, string> = {
  Rendah: 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]',
  Sedang: 'bg-[#FF9500]/15 text-[#B45309] dark:bg-[#FF9F0A]/20 dark:text-[#FBBF24]',
  Tinggi: 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
};

const DURATION_PRESETS = [3, 5, 10, 15];

function formatRateTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const GeneralParamsStep: React.FC<GeneralParamsStepProps> = ({
  general,
  notes,
  errors,
  onChange,
  onNotesChange,
  onDurationChange,
  onOpenAiImport,
  onRefreshExchangeRates,
  isRefreshingRates = false,
  rateRefreshError = null,
  onGenerateAiRisks,
  onExplainSection,
}) => {
  const [showAdvancedTax, setShowAdvancedTax] = useState<boolean>(false);
  const [showNotesSection, setShowNotesSection] = useState<boolean>(false);
  const [showAiRiskPanel, setShowAiRiskPanel] = useState<boolean>(false);
  const [aiRiskFocusHint, setAiRiskFocusHint] = useState<string>('');
  const [isGeneratingAiRisks, setIsGeneratingAiRisks] = useState<boolean>(false);
  const [aiRiskError, setAiRiskError] = useState<string | null>(null);
  const [aiRiskSummary, setAiRiskSummary] = useState<string | null>(null);
  const [generatedRisks, setGeneratedRisks] = useState<Array<RiskNote & { selected: boolean }>>([]);

  const exchangeRates = resolveExchangeRates(general);
  const rateMode = general.exchangeRateMode ?? 'auto';
  const formattedRateTime = formatRateTimestamp(general.exchangeRatesUpdatedAt);

  const handleManualRateChange = (code: ForeignCurrencyCode, rawValue: number) => {
    const safeVal = rawValue > 0 ? rawValue : CURRENCY_META[code].defaultRateToIdr;
    const nextRates = {
      ...exchangeRates,
      [code]: safeVal,
    };
    onChange({
      exchangeRates: nextRates,
      usdToIdrRate: nextRates.USD,
      exchangeRateMode: 'manual',
      exchangeRatesSource: 'Input Manual',
      exchangeRatesUpdatedAt: new Date().toISOString(),
    });
  };

  const hasAnyNotes =
    notes.businessAssumptions.trim().length > 0 ||
    notes.targetMarket.trim().length > 0 ||
    notes.risks.length > 0;

  const handleAddRisk = () => {
    const newRisk: RiskNote = {
      id: `risk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      risk: '',
      level: 'Sedang',
      mitigation: '',
    };
    onNotesChange({
      ...notes,
      risks: [...notes.risks, newRisk],
    });
  };

  const handleUpdateRisk = (id: string, patch: Partial<RiskNote>) => {
    onNotesChange({
      ...notes,
      risks: notes.risks.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const handleRemoveRisk = (id: string) => {
    onNotesChange({
      ...notes,
      risks: notes.risks.filter((item) => item.id !== id),
    });
  };

  const handleRunAiRiskGenerator = async () => {
    if (!onGenerateAiRisks || isGeneratingAiRisks) return;
    setIsGeneratingAiRisks(true);
    setAiRiskError(null);
    try {
      const response = await onGenerateAiRisks(aiRiskFocusHint);
      setAiRiskSummary(response.summary ?? null);
      setGeneratedRisks(response.risks.map((r) => ({ ...r, selected: true })));
    } catch (err) {
      setAiRiskError(
        err instanceof Error
          ? err.message
          : 'Gagal membuat daftar risiko dengan AI. Silakan coba kembali.',
      );
    } finally {
      setIsGeneratingAiRisks(false);
    }
  };

  const handleToggleGeneratedRisk = (id: string) => {
    setGeneratedRisks((prev) =>
      prev.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item)),
    );
  };

  const handleApplyGeneratedRisks = (mode: 'append' | 'replace') => {
    const selected = generatedRisks
      .filter((r) => r.selected)
      .map(({ selected: _sel, ...risk }, idx) => ({
        ...risk,
        id: `risk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      }));
    if (selected.length === 0) return;
    onNotesChange({
      ...notes,
      risks: mode === 'replace' ? selected : [...notes.risks, ...selected],
    });
    setGeneratedRisks([]);
    setAiRiskSummary(null);
    setAiRiskError(null);
    setShowAiRiskPanel(false);
  };

  const selectedGeneratedCount = generatedRisks.filter((r) => r.selected).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      <StepVisualBanner
        kicker="Langkah 1 dari 5 · Informasi Dasar"
        title="1. Info Proyek & Asumsi Utama"
        description="Isi nama proyek, lama usaha berjalan, target keuntungan minimal, dan tarif pajak sebagai dasar perhitungan."
        theme="blue"
        metricLabel="Periode Analisis"
        metricValue={`${general.baseYear}–${general.baseYear + general.duration} (${general.duration} Thn)`}
        action={
          onOpenAiImport || onExplainSection ? (
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
              {onExplainSection && (
                <ExplainSectionButton
                  label="Jelaskan Pengaturan"
                  title="Jelaskan arti dan dampak pengaturan asumsi dasar proyek ini dengan AI"
                  testId="explain-general-params"
                  onClick={onExplainSection}
                  className="w-full sm:w-auto justify-center min-h-[40px] rounded-[12px]"
                />
              )}
              {onOpenAiImport && (
                <button
                  type="button"
                  onClick={onOpenAiImport}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] w-full sm:w-auto rounded-[12px] bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] text-xs font-semibold hover:bg-[#5856D6]/20 dark:hover:bg-[#5E5CE6]/35 transition-colors text-center cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Isi Otomatis dari Dokumen (AI)</span>
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Core 5 Fields */}
      <div className="ios-surface p-5 sm:p-6 transition-colors">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {/* 1. Nama Proyek */}
          <div className="md:col-span-2">
            <label
              htmlFor="project-name"
              className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
            >
              Nama Proyek / Bisnis
            </label>
            <input
              id="project-name"
              type="text"
              value={general.projectName}
              onChange={(e) => onChange({ projectName: e.target.value })}
              placeholder="Contoh: Kedai Kopi Nusantara atau Pabrik Roti"
              className={`w-full rounded-[13px] border px-3.5 py-2.5 min-h-[44px] text-sm font-medium text-[#1C1C1E] dark:text-white bg-[#F5F5F7] dark:bg-[#2C2C2E] focus:bg-white dark:focus:bg-[#3A3A3C] focus:outline-none focus:ring-[3px] focus:ring-[#007AFF]/20 transition-all duration-150 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                errors.projectName
                  ? 'border-[#FF3B30] focus:border-[#FF3B30] focus:ring-[#FF3B30]/20'
                  : 'border-black/[0.07] dark:border-white/[0.11] focus:border-[#007AFF] dark:focus:border-[#0A84FF]'
              }`}
            />
            {errors.projectName && (
              <p className="mt-1 text-xs text-[#C81E1E] dark:text-[#FF6961]">
                {errors.projectName}
              </p>
            )}
          </div>

          {/* 2. Lama Proyek */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="project-duration"
                className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100"
              >
                Lama Proyek (Tahun)
              </label>
              <div className="flex items-center gap-1">
                {DURATION_PRESETS.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => onDurationChange(yr)}
                    className={`px-2 py-0.5 rounded-[8px] text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      general.duration === yr
                        ? 'bg-[#007AFF] text-white'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300 hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C]'
                    }`}
                  >
                    {yr} Thn
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3.5">
              <input
                id="project-duration"
                type="range"
                min={1}
                max={30}
                value={general.duration}
                onChange={(e) => onDurationChange(Number(e.target.value))}
                aria-label="Slider lama proyek"
                style={{
                  background: `linear-gradient(to right, #007AFF 0%, #007AFF ${Math.max(0, Math.min(100, ((general.duration - 1) / 29) * 100))}%, rgba(120, 120, 128, 0.24) ${Math.max(0, Math.min(100, ((general.duration - 1) / 29) * 100))}%, rgba(120, 120, 128, 0.24) 100%)`,
                }}
                className="flex-1 ios-slider accent-[#007AFF] cursor-pointer"
              />
              <div className="w-24">
                <CurrencyInput
                  value={general.duration}
                  onChange={(val) => {
                    const clamped = Math.max(1, Math.min(30, Math.round(val || 1)));
                    onDurationChange(clamped);
                  }}
                  ariaLabel="Umur proyek dalam tahun"
                  prefix=""
                  suffix="thn"
                  min={1}
                  max={30}
                  error={errors.duration}
                />
              </div>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Tahun ke-0 ({general.baseYear}) untuk modal awal; operasional dihitung dari Tahun 1 s.d. Tahun {general.duration}.
            </p>
          </div>

          {/* 3. Tahun Mulai */}
          <div>
            <label
              htmlFor="base-year"
              className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
            >
              Tahun Mulai Investasi (Tahun 0)
            </label>
            <CurrencyInput
              id="base-year"
              value={general.baseYear}
              onChange={(val) => onChange({ baseYear: Math.round(val) })}
              ariaLabel="Tahun dasar proyek"
              prefix=""
              disableGrouping
              min={1900}
              max={2100}
              error={errors.baseYear}
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Operasi tahun pertama dimulai pada {general.baseYear + 1} sampai {general.baseYear + general.duration}.
            </p>
          </div>

          {/* 4. Target Keuntungan / WACC */}
          <div>
            <label
              htmlFor="discount-rate"
              className="flex items-center text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
            >
              Target Imbal Hasil / WACC (%)
              <InfoTooltip
                term="Discount Rate / WACC"
                description="Tingkat keuntungan minimal per tahun yang diharapkan (misal bunga pinjaman/biaya modal). Proyek dinilai layak jika IRR lebih tinggi dari angka ini."
              />
            </label>
            <CurrencyInput
              id="discount-rate"
              value={general.discountRate}
              onChange={(val) => onChange({ discountRate: val })}
              ariaLabel="Discount Rate atau WACC dalam persen"
              prefix=""
              suffix="%"
              allowDecimal
              min={0}
              max={200}
              error={errors.discountRate}
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Batas minimal pengembalian per tahun (umumnya 10%–15% per tahun).
            </p>
          </div>

          {/* 5. Tarif Pajak */}
          <div>
            <label
              htmlFor="tax-rate"
              className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
            >
              Tarif Pajak Penghasilan (%)
            </label>
            <CurrencyInput
              id="tax-rate"
              value={general.taxRate}
              onChange={(val) => onChange({ taxRate: val })}
              ariaLabel="Tarif pajak penghasilan dalam persen"
              prefix=""
              suffix="%"
              allowDecimal
              min={0}
              max={100}
              error={errors.taxRate}
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Standar PPh Badan di Indonesia 22% (dikenakan hanya saat laba positif).
            </p>
          </div>
        </div>

        {/* Progressive Disclosure: Pengaturan Lanjutan (Pajak & Kurs Multi-Mata Uang) */}
        <div className="mt-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setShowAdvancedTax((prev) => !prev)}
            aria-expanded={showAdvancedTax}
            className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer group"
          >
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] transition-colors">
              <SlidersHorizontal className="w-4 h-4 text-slate-400 group-hover:text-[#007AFF]" aria-hidden="true" />
              <span>Pengaturan Lanjutan (Pajak &amp; Multi-Mata Uang)</span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
                · Kurs {rateMode === 'manual' ? 'Manual' : 'Terkini'} · 1 USD = {formatRupiah(exchangeRates.USD)}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 ios-chevron-spring shrink-0 ${
                showAdvancedTax ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <CollapsibleContent isOpen={showAdvancedTax}>
            <div className="mt-4 pt-4 border-t border-black/[0.05] dark:border-white/[0.06] space-y-5">
              {/* Top row: Mode Kurs + Mata Uang Utama Ringkasan */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center text-sm font-semibold text-[#1C1C1E] dark:text-slate-100">
                      Mode Kurs Mata Uang Asing
                      <InfoTooltip
                        term="Kurs Otomatis vs Manual"
                        description="Mode Otomatis mengambil kurs pasar terkini secara berkala. Anda dapat mengubah ke Input Manual kapan saja atau langsung mengedit nilai kurs di bawah."
                      />
                    </span>

                    {onRefreshExchangeRates && (
                      <button
                        type="button"
                        onClick={() => void onRefreshExchangeRates()}
                        disabled={isRefreshingRates}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-[10px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isRefreshingRates ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isRefreshingRates ? 'Memperbarui...' : 'Perbarui Kurs Terkini'}</span>
                      </button>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-[12px]">
                    <button
                      type="button"
                      onClick={() => {
                        onChange({ exchangeRateMode: 'auto' });
                        void onRefreshExchangeRates?.();
                      }}
                      className={`relative px-3.5 py-2 min-h-[38px] rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                        rateMode === 'auto'
                          ? 'text-[#1C1C1E] dark:text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#1C1C1E] dark:hover:text-white'
                      }`}
                    >
                      {rateMode === 'auto' && (
                        <motion.span
                          layoutId="fx-mode-pill"
                          transition={IOS_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-[9px] bg-white dark:bg-[#3A3A3C] shadow-xs"
                        />
                      )}
                      <span className="relative z-10">Otomatis (Terkini)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          exchangeRateMode: 'manual',
                          exchangeRatesSource: 'Input Manual',
                        })
                      }
                      className={`relative px-3.5 py-2 min-h-[38px] rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                        rateMode === 'manual'
                          ? 'text-[#1C1C1E] dark:text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#1C1C1E] dark:hover:text-white'
                      }`}
                    >
                      {rateMode === 'manual' && (
                        <motion.span
                          layoutId="fx-mode-pill"
                          transition={IOS_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-[9px] bg-white dark:bg-[#3A3A3C] shadow-xs"
                        />
                      )}
                      <span className="relative z-10">Input Manual</span>
                    </button>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {rateMode === 'auto'
                      ? `Kurs terkini aktif (${general.exchangeRatesSource ?? 'Kurs Pasar Terkini'}${formattedRateTime ? ` · Diperbarui ${formattedRateTime}` : ''}). Mengubah angka di bawah akan beralih ke Input Manual.`
                      : 'Menggunakan kurs manual Anda sendiri. Klik "Otomatis (Terkini)" atau "Perbarui Kurs Terkini" untuk sinkronisasi ke nilai pasar terbaru.'}
                  </p>
                  {rateRefreshError && (
                    <p className="text-xs text-[#C81E1E] dark:text-[#FF6961]">
                      {rateRefreshError}
                    </p>
                  )}
                </div>

                <div className="lg:col-span-5">
                  <label
                    htmlFor="display-currency-select"
                    className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
                  >
                    Mata Uang Utama Ringkasan
                  </label>
                  <select
                    id="display-currency-select"
                    value={general.displayCurrency ?? 'IDR'}
                    onChange={(e) =>
                      onChange({ displayCurrency: e.target.value as CurrencyCode })
                    }
                    className="w-full rounded-[13px] border border-black/[0.07] dark:border-white/[0.11] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3.5 py-2.5 min-h-[44px] text-sm font-semibold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-colors"
                  >
                    {SUPPORTED_CURRENCIES.map((code) => {
                      const meta = CURRENCY_META[code];
                      return (
                        <option key={code} value={code}>
                          {code} ({meta.symbol}) — {meta.name}
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Mengubah tampilan angka utama di Ringkasan, Bilah Atas, dan Mode Presentasi.
                  </p>
                </div>
              </div>

              {/* 8 Popular Foreign Currencies Exchange Rate Grid */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Daftar Kurs Konversi ke Rupiah (1 Unit Mata Uang Asing = Rp)
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Digunakan di Langkah 2, 3, dan 4 untuk item bermata uang asing
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {FOREIGN_CURRENCIES.map((code) => {
                    const meta = CURRENCY_META[code];
                    return (
                      <div key={code}>
                        <label
                          htmlFor={`fx-rate-${code}`}
                          className="flex items-center justify-between gap-2 text-xs font-semibold text-[#1C1C1E] dark:text-slate-200 mb-1 min-w-0"
                        >
                          <span className="shrink-0">
                            {code} ({meta.symbol})
                          </span>
                          <AutoScrollText
                            align="right"
                            className="font-normal text-xs text-slate-500 dark:text-slate-400 flex-1"
                          >
                            {meta.name}
                          </AutoScrollText>
                        </label>
                        <CurrencyInput
                          id={`fx-rate-${code}`}
                          value={exchangeRates[code]}
                          onChange={(val) => handleManualRateChange(code, val)}
                          ariaLabel={`Kurs 1 ${code} ke Rupiah`}
                          allowDecimal
                          min={1}
                          max={1_000_000}
                          error={code === 'USD' ? errors.usdToIdrRate : undefined}
                        />
                      </div>
                    );
                  })}
                </div>
                {errors.exchangeRates && (
                  <p className="text-xs text-[#C81E1E] dark:text-[#FF6961]">
                    {errors.exchangeRates}
                  </p>
                )}
              </div>

              <div className="pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                <IOSSwitch
                  id="loss-carry-switch"
                  checked={general.enableLossCarryForward}
                  onChange={(checked) => onChange({ enableLossCarryForward: checked })}
                  label="Aktifkan Kompensasi Kerugian Tahun Sebelumnya (Loss Carry-Forward)"
                  description="Jika aktif, kerugian pajak di tahun awal otomatis mengurangi beban pajak saat bisnis mulai untung."
                  labelSuffix={
                    <InfoTooltip
                      term="Kompensasi Kerugian Fiskal"
                      description="Jika tahun sebelumnya mengalami rugi fiskal (laba kena pajak negatif), kerugian tersebut dapat dikompensasikan untuk mengurangi laba kena pajak di tahun berikutnya."
                    />
                  }
                />
              </div>
            </div>
          </CollapsibleContent>
        </div>
      </div>

      {/* Collapsible Notes & Risk Profile */}
      <div className="ios-surface px-5 py-4 sm:px-6 sm:py-5 transition-colors">
        <button
          type="button"
          onClick={() => setShowNotesSection((prev) => !prev)}
          aria-expanded={showNotesSection}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-[#1C1C1E] dark:text-white group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] transition-colors">
                  Catatan Bisnis & Daftar Risiko (Opsional)
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {hasAnyNotes
                    ? `· ${notes.risks.length} risiko tercatat`
                    : '· Isi manual atau buat otomatis dengan AI'}
                </span>
              </div>
              <AutoScrollText as="p" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tambahkan catatan kapasitas produksi, target pasar, atau mitigasi risiko jika perlu.
              </AutoScrollText>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] shrink-0">
            <span className="hidden sm:inline">{showNotesSection ? 'Tutup' : 'Isi Catatan'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${
                showNotesSection ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </span>
        </button>

        <CollapsibleContent isOpen={showNotesSection}>
          <div className="mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.08] space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="business-assumptions"
                  className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
                >
                  Asumsi Utama Bisnis & Operasional
                </label>
                <textarea
                  id="business-assumptions"
                  rows={3}
                  value={notes.businessAssumptions}
                  onChange={(e) =>
                    onNotesChange({ ...notes, businessAssumptions: e.target.value })
                  }
                  placeholder="Contoh: Kapasitas produksi 1.200 kg/bulan, utilisasi tahun ke-1 65%, harga jual rata-rata..."
                  className="w-full rounded-[13px] border border-black/[0.07] dark:border-white/[0.11] bg-[#F5F5F7] dark:bg-[#2C2C2E] focus:bg-white dark:focus:bg-[#3A3A3C] px-3.5 py-2.5 text-sm text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div>
                <label
                  htmlFor="target-market"
                  className="block text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
                >
                  Target Pasar & Strategi Penjualan
                </label>
                <textarea
                  id="target-market"
                  rows={3}
                  value={notes.targetMarket}
                  onChange={(e) => onNotesChange({ ...notes, targetMarket: e.target.value })}
                  placeholder="Contoh: Kafe independen, hotel butik, dan langganan ritel online di area Jabodetabek..."
                  className="w-full rounded-[13px] border border-black/[0.07] dark:border-white/[0.11] bg-[#F5F5F7] dark:bg-[#2C2C2E] focus:bg-white dark:focus:bg-[#3A3A3C] px-3.5 py-2.5 text-sm text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-all placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Daftar Risiko & Mitigasi ({notes.risks.length})
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Catat potensi kendala beserta langkah pengendaliannya.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onGenerateAiRisks && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAiRiskPanel((prev) => !prev);
                        setAiRiskError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        showAiRiskPanel
                          ? 'bg-[#5856D6] text-white'
                          : 'bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] hover:bg-[#5856D6]/20 dark:hover:bg-[#5E5CE6]/35'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Buat Risiko dengan AI</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddRisk}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Tambah Risiko</span>
                  </button>
                </div>
              </div>

              {onGenerateAiRisks && (
                <CollapsibleContent isOpen={showAiRiskPanel}>
                  <div className="rounded-[14px] border border-[#5856D6]/25 dark:border-[#5E5CE6]/35 bg-[#5856D6]/[0.04] dark:bg-[#5E5CE6]/[0.1] p-4 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                      <div className="flex-1">
                        <label
                          htmlFor="ai-risk-focus"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          Fokus Risiko (Opsional)
                        </label>
                        <input
                          id="ai-risk-focus"
                          type="text"
                          maxLength={300}
                          value={aiRiskFocusHint}
                          onChange={(e) => setAiRiskFocusHint(e.target.value)}
                          placeholder="Misal: Fokus pada pasokan bahan baku, fluktuasi kurs, atau kompetisi pasar"
                          className="w-full rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] px-3 py-2 min-h-[40px] text-xs sm:text-sm text-[#1C1C1E] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#5856D6]"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRunAiRiskGenerator()}
                          disabled={isGeneratingAiRisks}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[11px] bg-[#5856D6] hover:bg-[#4644B8] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {isGeneratingAiRisks ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              <span>Menyusun Risiko...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {generatedRisks.length > 0
                                  ? 'Buat Ulang'
                                  : 'Buat 5 Risiko dengan AI'}
                              </span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAiRiskPanel(false)}
                          className="px-3 py-2 min-h-[40px] rounded-[11px] bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/[0.1] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
                        >
                          Tutup
                        </button>
                      </div>
                    </div>

                    {aiRiskError && (
                      <div className="rounded-[11px] border border-[#FF3B30]/30 bg-[#FF3B30]/[0.08] px-3 py-2 text-xs text-[#C81E1E] dark:text-[#FF6961]">
                        {aiRiskError}
                      </div>
                    )}

                    {generatedRisks.length > 0 && (
                      <div className="space-y-3 pt-1">
                        {aiRiskSummary && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                            {aiRiskSummary}
                          </p>
                        )}

                        <div className="space-y-2">
                          {generatedRisks.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleToggleGeneratedRisk(item.id)}
                              className={`w-full text-left rounded-[12px] border px-3.5 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                                item.selected
                                  ? 'border-[#5856D6]/40 bg-white dark:bg-[#1C1C1E]'
                                  : 'border-black/[0.06] dark:border-white/[0.08] bg-white/50 dark:bg-[#1C1C1E]/50 opacity-65'
                              }`}
                            >
                              {item.selected ? (
                                <CheckSquare
                                  className="w-4 h-4 text-[#5856D6] dark:text-[#A78BFA] mt-0.5 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Square
                                  className="w-4 h-4 text-slate-400 mt-0.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${RISK_LEVEL_BADGE[item.level]}`}
                                  >
                                    {item.level}
                                  </span>
                                  <span className="text-xs sm:text-sm font-semibold text-[#1C1C1E] dark:text-white">
                                    {item.risk}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                                  <span className="font-semibold">Mitigasi:</span> {item.mitigation}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {selectedGeneratedCount} dari {generatedRisks.length} risiko dipilih
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {notes.risks.length > 0 && (
                              <button
                                type="button"
                                disabled={selectedGeneratedCount === 0}
                                onClick={() => handleApplyGeneratedRisks('replace')}
                                className="px-3 py-2 min-h-[38px] rounded-[11px] border border-[#5856D6]/35 text-xs font-semibold text-[#5856D6] dark:text-[#A78BFA] hover:bg-[#5856D6]/10 disabled:opacity-50 transition-colors cursor-pointer"
                              >
                                Ganti Daftar Saat Ini
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={selectedGeneratedCount === 0}
                              onClick={() => handleApplyGeneratedRisks('append')}
                              className="px-3.5 py-2 min-h-[38px] rounded-[11px] bg-[#007AFF] hover:bg-[#0062CC] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Tambahkan Terpilih ({selectedGeneratedCount})
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              )}

              {notes.risks.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  Belum ada risiko dicatat. Klik &ldquo;Tambah Risiko&rdquo; jika diperlukan.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  <AnimatePresence initial={false}>
                  {notes.risks.map((riskItem, idx) => (
                    <motion.div
                      key={riskItem.id}
                      layout="position"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.18, ease: SMOOTH_EASE }}
                      className="py-3.5 first:pt-1 last:pb-0 space-y-2.5 overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Risiko #{idx + 1}
                          </span>
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-md ${RISK_LEVEL_BADGE[riskItem.level]}`}
                          >
                            {riskItem.level}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRisk(riskItem.id)}
                          aria-label={`Hapus risiko ${idx + 1}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-[#C81E1E] dark:text-[#FF6961] hover:bg-[#FF3B30]/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        <div className="md:col-span-5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Deskripsi Risiko
                          </label>
                          <input
                            type="text"
                            value={riskItem.risk}
                            onChange={(e) =>
                              handleUpdateRisk(riskItem.id, { risk: e.target.value })
                            }
                            placeholder="Contoh: Kenaikan harga bahan baku"
                            className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF]"
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Dampak
                          </label>
                          <select
                            value={riskItem.level}
                            onChange={(e) =>
                              handleUpdateRisk(riskItem.id, {
                                level: e.target.value as RiskLevel,
                              })
                            }
                            className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF]"
                          >
                            <option value="Rendah">Rendah</option>
                            <option value="Sedang">Sedang</option>
                            <option value="Tinggi">Tinggi</option>
                          </select>
                        </div>

                        <div className="md:col-span-5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Rencana Mitigasi
                          </label>
                          <input
                            type="text"
                            value={riskItem.mitigation}
                            onChange={(e) =>
                              handleUpdateRisk(riskItem.id, { mitigation: e.target.value })
                            }
                            placeholder="Contoh: Kontrak pasokan jangka panjang"
                            className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF]"
                          />
                        </div>
                      </div>
                    </motion.div>
                  ))}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </div>
  );
};
