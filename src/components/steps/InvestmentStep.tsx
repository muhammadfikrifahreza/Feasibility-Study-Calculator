import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, CopyCheck, Divide, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  CurrencyCode,
  ForeignCurrencyCode,
  InvestmentItem,
  InvestmentTimingMode,
  ItemInputMode,
} from '../../types/feasibility';
import {
  computeItemDepreciation,
  ensureMinArrayLength,
  getCurrencyMultiplier,
} from '../../utils/feasibilityEngine';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from '../../utils/currencies';
import { computeInvestmentAmountsFromUnits } from '../../utils/unitPricing';
import { formatCurrency, formatRupiah } from '../../utils/formatters';
import { CurrencyInput } from '../CurrencyInput';
import { InfoTooltip } from '../InfoTooltip';
import { IOSSwitch } from '../IOSSwitch';
import { StepVisualBanner } from '../StepVisualBanner';
import { AutoScrollText } from '../AutoScrollText';
import { MiniSparkline } from '../MiniSparkline';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimatedNumber,
  CollapsibleContent,
  IOS_SPRING,
  PROMOTION_EASE,
} from '../MotionPrimitives';

interface InvestmentStepProps {
  investments: InvestmentItem[];
  initialWorkingCapital: number;
  returnWorkingCapital: boolean;
  duration: number;
  baseYear: number;
  usdToIdrRate?: number;
  exchangeRates?: Partial<Record<ForeignCurrencyCode, number>>;
  workingCapitalError?: string;
  errors: Record<string, string[]>;
  onInvestmentsChange: (items: InvestmentItem[]) => void;
  onWorkingCapitalChange: (amount: number, returnAtEnd: boolean) => void;
}

function getInvestmentSummaryText(item: InvestmentItem): string {
  const itemCurrency = normalizeCurrencyCode(item.currency);
  const timingLabel =
    item.timingMode === 'upfront' ? 'Sekaligus di Tahun 0' : 'Bertahap tiap tahun';
  const depLabel = item.isDepreciable
    ? `Susut ${item.usefulLife} thn`
    : 'Tidak disusutkan';
  return `${itemCurrency !== 'IDR' ? `${itemCurrency} · ` : ''}${timingLabel} · ${depLabel}`;
}

export const InvestmentStep: React.FC<InvestmentStepProps> = ({
  investments,
  initialWorkingCapital,
  returnWorkingCapital,
  duration,
  baseYear,
  usdToIdrRate,
  exchangeRates,
  workingCapitalError,
  errors,
  onInvestmentsChange,
  onWorkingCapitalChange,
}) => {
  const rateSource = { usdToIdrRate, exchangeRates };
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    if (investments.length > 0) {
      return { [investments[0].id]: true };
    }
    return {};
  });

  const isItemExpanded = (item: InvestmentItem): boolean => {
    if ((errors[item.id]?.length ?? 0) > 0) return true;
    return Boolean(expandedIds[item.id]);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allExpanded =
    investments.length > 0 && investments.every((item) => isItemExpanded(item));

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      investments.forEach((item) => {
        next[item.id] = true;
      });
      setExpandedIds(next);
    }
  };

  const handleAddInvestment = () => {
    const newId = `inv-${Date.now()}`;
    const newItem: InvestmentItem = {
      id: newId,
      name: `Item Investasi ${investments.length + 1}`,
      timingMode: 'upfront',
      upfrontAmount: 0,
      stagedAmounts: new Array(duration + 1).fill(0),
      isDepreciable: true,
      usefulLife: duration,
      salvageValue: 0,
    };
    onInvestmentsChange([...investments, newItem]);
    setExpandedIds((prev) => ({ ...prev, [newId]: true }));
  };

  const handleDelete = (id: string) => {
    onInvestmentsChange(investments.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, updater: (item: InvestmentItem) => InvestmentItem) => {
    onInvestmentsChange(investments.map((item) => (item.id === id ? updater(item) : item)));
  };

  const handleCopyStagedFromYear0 = (id: string) => {
    updateItem(id, (prev) => {
      const len = duration + 1;
      if (prev.inputMode === 'unit_price') {
        const baseQty = prev.stagedQuantities?.[0] ?? 0;
        const nextQtys = new Array(len).fill(baseQty);
        return {
          ...prev,
          stagedQuantities: nextQtys,
          stagedAmounts: computeInvestmentAmountsFromUnits(nextQtys, prev.unitPrice ?? 0, duration),
        };
      }
      const baseAmt = prev.stagedAmounts[0] ?? 0;
      return {
        ...prev,
        stagedAmounts: new Array(len).fill(baseAmt),
      };
    });
  };

  const handleSplitStagedEvenly = (id: string) => {
    updateItem(id, (prev) => {
      const len = duration + 1;
      if (prev.inputMode === 'unit_price') {
        const existingQtys = ensureMinArrayLength(prev.stagedQuantities ?? [], len, 0);
        const totalQty = existingQtys.reduce((s, v) => s + (v ?? 0), 0);
        const perYear = Number((totalQty / len).toFixed(2));
        const nextQtys = new Array(len).fill(perYear);
        return {
          ...prev,
          stagedQuantities: nextQtys,
          stagedAmounts: computeInvestmentAmountsFromUnits(nextQtys, prev.unitPrice ?? 0, duration),
        };
      }
      const existingAmts = ensureMinArrayLength(prev.stagedAmounts, len, 0);
      const totalAmt = existingAmts.reduce((s, v) => s + (v ?? 0), 0);
      const baseSlice = Math.floor(totalAmt / len);
      const remainder = Math.round(totalAmt - baseSlice * len);
      const nextAmts = new Array(len).fill(baseSlice);
      if (nextAmts.length > 0) {
        nextAmts[0] += remainder;
      }
      return {
        ...prev,
        stagedAmounts: nextAmts,
      };
    });
  };

  const handleResetStaged = (id: string) => {
    updateItem(id, (prev) => {
      const len = duration + 1;
      return {
        ...prev,
        stagedQuantities: prev.inputMode === 'unit_price' ? new Array(len).fill(0) : prev.stagedQuantities,
        stagedAmounts: new Array(len).fill(0),
      };
    });
  };

  const schedules = investments.map((item) =>
    computeItemDepreciation(
      item,
      duration,
      getCurrencyMultiplier(item.currency, rateSource),
    ),
  );
  const rawSchedules = investments.map((item) => computeItemDepreciation(item, duration, 1));
  const totalCapex = schedules.reduce(
    (sum, s) => sum + s.investmentOutflowByYear.reduce((a, b) => a + b, 0),
    0,
  );
  const totalAnnualDepYear1 = schedules.reduce(
    (sum, s) => sum + (s.depreciationByYear[1] ?? 0),
    0,
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      <StepVisualBanner
        kicker="Langkah 3 dari 5 · Modal & Aset"
        title="3. Biaya Investasi & Modal Kerja"
        description="Catat belanja aset usaha (peralatan, bangunan, izin) serta modal kerja awal yang dibutuhkan di awal proyek."
        theme="amber"
        metricLabel="Total Modal Dibutuhkan"
        metricValue={formatRupiah(totalCapex + initialWorkingCapital)}
        metricNumericValue={totalCapex + initialWorkingCapital}
        metricFormatter={formatRupiah}
        action={
          <button
            type="button"
            onClick={handleAddInvestment}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] w-full sm:w-auto rounded-[12px] bg-[#007AFF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tambah Aset / Investasi</span>
          </button>
        }
      />

      {/* Working Capital Section */}
      <div className="ios-surface p-5 sm:p-6 transition-colors">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div>
            <label
              htmlFor="working-capital"
              className="flex items-center text-sm font-semibold text-[#1C1C1E] dark:text-slate-100 mb-1.5"
            >
              Modal Kerja Awal (Tahun ke-0 · Opsional)
              <InfoTooltip
                term="Modal Kerja Awal"
                description="Dana kas awal untuk stok bahan baku, kas operasional, atau biaya awal sebelum penjualan mulai masuk."
              />
            </label>
            <CurrencyInput
              id="working-capital"
              value={initialWorkingCapital}
              onChange={(val) => onWorkingCapitalChange(val, returnWorkingCapital)}
              ariaLabel="Modal kerja awal tahun ke-0"
              min={0}
              error={workingCapitalError}
            />
          </div>

          <div className="md:pt-5">
            <IOSSwitch
              id="return-wc-switch"
              checked={returnWorkingCapital}
              onChange={(checked) => onWorkingCapitalChange(initialWorkingCapital, checked)}
              label={`Modal kerja kembali di akhir proyek (Tahun ${duration})`}
              description="Jika aktif, dana modal kerja masuk kembali ke arus kas pada tahun terakhir."
            />
          </div>
        </div>
      </div>

      {/* Investment Items Header */}
      {investments.length > 0 && (
        <div className="rounded-[16px] ios-glass-tile px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 px-0.5">
            Daftar Aset &amp; Investasi ({investments.length})
          </span>
          {investments.length > 1 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{allExpanded ? 'Ringkas Semua' : 'Buka Semua'}</span>
            </button>
          )}
        </div>
      )}

      {/* Investment Items */}
      {investments.length === 0 ? (
        <div className="ios-surface p-8 sm:p-10 text-center">
          <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white">
            Belum ada item investasi
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Tambahkan aset seperti Tanah, Renovasi, Mesin, atau Peralatan agar kebutuhan modal dan penyusutan tercatat akurat.
          </p>
          <button
            type="button"
            onClick={handleAddInvestment}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-[13px] bg-[#007AFF] text-white text-sm font-semibold hover:bg-[#0062CC] active:scale-[0.98] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tambah Aset / Investasi</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {investments.map((item, idx) => {
              const sched = schedules[idx];
              const rawSched = rawSchedules[idx];
              const itemCurrency = normalizeCurrencyCode(item.currency);
              const isForeign = itemCurrency !== 'IDR';
              const itemMeta = CURRENCY_META[itemCurrency];
              const itemRateToIdr = resolveCurrencyRateToIdr(itemCurrency, rateSource);
              const itemTotal = sched.investmentOutflowByYear.reduce((a, b) => a + b, 0);
              const rawItemTotal = rawSched.investmentOutflowByYear.reduce((a, b) => a + b, 0);
              const itemErrors = errors[item.id] ?? [];
              const expanded = isItemExpanded(item);

              return (
                <motion.div
                  key={item.id}
                  layout="position"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: PROMOTION_EASE }}
                  className="ios-surface overflow-hidden transition-colors"
                >
                {/* Compact Summary Header */}
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item.id)}
                    aria-expanded={expanded}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-[9px] ios-glass-control text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {idx + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <AutoScrollText className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] transition-colors">
                          {item.name.trim() || `Item Investasi #${idx + 1}`}
                        </AutoScrollText>
                        {itemErrors.length > 0 && (
                          <AlertTriangle
                            className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0"
                            aria-label="Ada input perlu diperbaiki"
                          />
                        )}
                      </div>
                      <AutoScrollText as="p" className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        {getInvestmentSummaryText(item)}
                      </AutoScrollText>
                      {item.assumptionNote?.trim() && (
                        <AutoScrollText
                          as="p"
                          className="text-[11px] sm:text-xs text-[#007AFF] dark:text-[#64D2FF] mt-0.5 font-medium"
                        >
                          Sumber: {item.assumptionNote.trim()}
                        </AutoScrollText>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                    {item.timingMode === 'staged' && duration >= 1 && (
                      <div
                        className="hidden md:flex items-center px-2 py-1 rounded-[10px] ios-glass-control"
                        title={`Pola investasi Thn 0–${duration}`}
                      >
                        <MiniSparkline
                          values={sched.investmentOutflowByYear}
                          width={68}
                          height={22}
                          color="#F59E0B"
                        />
                      </div>
                    )}
                    <div className="text-right">
                      <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                        Total Investasi
                      </span>
                      <span className="text-xs sm:text-sm font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                        {formatCurrency(
                          isForeign ? rawItemTotal : itemTotal,
                          itemCurrency,
                          { compact: true },
                        )}
                      </span>
                      {isForeign && (
                        <span className="block text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400">
                          ≈ {formatRupiah(itemTotal, { compact: true })}
                        </span>
                      )}
                    </div>

                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        aria-label={expanded ? `Tutup rincian ${item.name}` : `Edit rincian ${item.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                      >
                        <span className="hidden sm:inline">{expanded ? 'Tutup' : 'Edit'}</span>
                        <ChevronDown
                          className={`w-4 h-4 ios-chevron-spring ${
                            expanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        aria-label={`Hapus ${item.name || 'Item Investasi'}`}
                        title={`Hapus ${item.name || 'Item Investasi'}`}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-[10px] ios-glass-control text-slate-400 hover:text-[#C81E1E] dark:hover:text-[#FF6961] hover:bg-[#FF3B30]/10 active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded Body */}
                <CollapsibleContent isOpen={expanded}>
                  <div className="px-4 pb-5 pt-4 sm:px-5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-5">
                    {itemErrors.length > 0 && (
                      <div className="rounded-[12px] bg-[#FF3B30]/[0.08] border border-[#FF3B30]/25 px-3.5 py-2.5 text-xs text-[#C81E1E] dark:text-[#FF6961]">
                        {itemErrors.map((err, i) => (
                          <p key={i}>{err}</p>
                        ))}
                      </div>
                    )}

                    {/* Asset Name + Currency + Input Method */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                      <div className="lg:col-span-5">
                        <label
                          htmlFor={`inv-name-${item.id}`}
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          Nama Aset / Investasi
                        </label>
                        <input
                          id={`inv-name-${item.id}`}
                          type="text"
                          value={item.name}
                          onChange={(e) =>
                            updateItem(item.id, (prev) => ({ ...prev, name: e.target.value }))
                          }
                          placeholder="Contoh: Mesin Produksi, Tanah, Renovasi"
                          className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2 min-h-[42px] text-sm font-semibold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-[background-color,border-color,box-shadow] duration-150"
                        />
                      </div>

                      <div className="lg:col-span-3">
                        <label
                          htmlFor={`inv-currency-${item.id}`}
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          Mata Uang
                        </label>
                        <select
                          id={`inv-currency-${item.id}`}
                          aria-label={`Mata uang ${item.name || 'aset'}`}
                          value={itemCurrency}
                          onChange={(e) =>
                            updateItem(item.id, (prev) => ({
                              ...prev,
                              currency: e.target.value as CurrencyCode,
                            }))
                          }
                          className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-colors cursor-pointer"
                        >
                          {SUPPORTED_CURRENCIES.map((code) => (
                            <option key={code} value={code}>
                              {CURRENCY_META[code].shortLabel}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="lg:col-span-4">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                          Cara Mengisi Nilai
                        </span>
                        <div className="inline-flex items-center gap-1 p-1 ios-glass-nav rounded-[12px]">
                          {(
                            [
                              { id: 'direct', label: `Nominal (${itemMeta.symbol})` },
                              { id: 'unit_price', label: 'Unit × Harga' },
                            ] as { id: ItemInputMode; label: string }[]
                          ).map((opt) => {
                            const active = (item.inputMode ?? 'direct') === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, (prev) => {
                                    if (opt.id === 'unit_price') {
                                      const unitPrice = prev.unitPrice ?? 0;
                                      const hasNonZeroUpfrontQty = (prev.upfrontQuantity ?? 0) > 0;
                                      const upfrontQty = hasNonZeroUpfrontQty
                                        ? prev.upfrontQuantity ?? 0
                                        : unitPrice > 0
                                        ? Math.round(prev.upfrontAmount / unitPrice)
                                        : 0;
                                      const hasNonZeroStagedQtys = Boolean(
                                        prev.stagedQuantities &&
                                          prev.stagedQuantities.some((q) => q > 0),
                                      );
                                      const stagedQtys = hasNonZeroStagedQtys
                                        ? ensureMinArrayLength(
                                            prev.stagedQuantities!,
                                            duration + 1,
                                            0,
                                          )
                                        : unitPrice > 0
                                        ? ensureMinArrayLength(
                                            prev.stagedAmounts.map((v) =>
                                              Math.round(v / unitPrice),
                                            ),
                                            duration + 1,
                                            0,
                                          )
                                        : new Array(duration + 1).fill(0);
                                      return {
                                        ...prev,
                                        inputMode: 'unit_price',
                                        unitLabel: prev.unitLabel ?? 'unit',
                                        unitPrice,
                                        upfrontQuantity: upfrontQty,
                                        stagedQuantities: stagedQtys,
                                        upfrontAmount: Math.round(upfrontQty * unitPrice),
                                        stagedAmounts: computeInvestmentAmountsFromUnits(
                                          stagedQtys,
                                          unitPrice,
                                          duration,
                                        ),
                                      };
                                    }
                                    return {
                                      ...prev,
                                      inputMode: 'direct',
                                    };
                                  })
                                }
                                className={`relative px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'text-slate-900 dark:text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId={`inv-mode-pill-${item.id}`}
                                    transition={IOS_SPRING}
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-[9px] bg-white/75 dark:bg-white/[0.18] backdrop-blur-md shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                                  />
                                )}
                                <span className="relative z-10">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Assumption Source Note */}
                    <div>
                      <label
                        htmlFor={`inv-assumption-${item.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                      >
                        Catatan Sumber Asumsi (Opsional)
                      </label>
                      <input
                        id={`inv-assumption-${item.id}`}
                        type="text"
                        maxLength={240}
                        value={item.assumptionNote ?? ''}
                        onChange={(e) =>
                          updateItem(item.id, (prev) => ({
                            ...prev,
                            assumptionNote: e.target.value,
                          }))
                        }
                        placeholder="Misal: Penawaran resmi vendor, RAB kontraktor, atau tarif resmi perizinan"
                        className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2 min-h-[40px] text-xs sm:text-sm text-[#1C1C1E] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-[background-color,border-color,box-shadow] duration-150"
                      />
                    </div>

                    <CollapsibleContent isOpen={item.inputMode === 'unit_price'}>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                        <div>
                          <label
                            htmlFor={`inv-unit-price-${item.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                          >
                            {isForeign ? `Harga Satuan Aset (${itemMeta.symbol} ${itemCurrency})` : 'Harga Satuan Aset (Rp)'}
                          </label>
                          <CurrencyInput
                            id={`inv-unit-price-${item.id}`}
                            value={item.unitPrice ?? 0}
                            onChange={(newPrice) =>
                              updateItem(item.id, (prev) => {
                                const upfrontQty = prev.upfrontQuantity ?? 0;
                                const stagedQtys = ensureMinArrayLength(
                                  prev.stagedQuantities ?? [],
                                  duration + 1,
                                  0,
                                );
                                return {
                                  ...prev,
                                  unitPrice: newPrice,
                                  upfrontQuantity: upfrontQty,
                                  stagedQuantities: stagedQtys,
                                  upfrontAmount: Math.round(upfrontQty * newPrice * 100) / 100,
                                  stagedAmounts: computeInvestmentAmountsFromUnits(
                                    stagedQtys,
                                    newPrice,
                                    duration,
                                  ),
                                };
                              })
                            }
                            ariaLabel={`Harga satuan aset ${item.name}`}
                            prefix={itemMeta.symbol}
                            allowDecimal={isForeign}
                            min={0}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`inv-unit-label-${item.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                          >
                            Nama Satuan (Opsional)
                          </label>
                          <input
                            id={`inv-unit-label-${item.id}`}
                            type="text"
                            value={item.unitLabel ?? ''}
                            onChange={(e) =>
                              updateItem(item.id, (prev) => ({
                                ...prev,
                                unitLabel: e.target.value,
                              }))
                            }
                            placeholder="unit, mesin, m², lisensi"
                            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2.5 min-h-[44px] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 transition-colors"
                          />
                        </div>
                      </div>
                    </CollapsibleContent>

                    {/* Timing & Depreciation (Flattened 2-Column) */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                      <div className="lg:col-span-5">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                          Jadwal Pengeluaran Investasi
                        </span>
                        <div className="inline-flex items-center gap-1 p-1 ios-glass-nav rounded-[12px]">
                          {(
                            [
                              { id: 'upfront', label: 'Sekaligus (Thn 0)' },
                              { id: 'staged', label: 'Bertahap per tahun' },
                            ] as { id: InvestmentTimingMode; label: string }[]
                          ).map((opt) => {
                            const active = item.timingMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    timingMode: opt.id,
                                    stagedAmounts: ensureMinArrayLength(
                                      prev.stagedAmounts,
                                      duration + 1,
                                      0,
                                    ),
                                    stagedQuantities: ensureMinArrayLength(
                                      prev.stagedQuantities ?? [],
                                      duration + 1,
                                      0,
                                    ),
                                  }))
                                }
                                className={`relative px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'text-slate-900 dark:text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId={`inv-timing-pill-${item.id}`}
                                    transition={IOS_SPRING}
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-[9px] bg-white/75 dark:bg-white/[0.18] backdrop-blur-md shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                                  />
                                )}
                                <span className="relative z-10">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {item.timingMode === 'upfront' &&
                          (item.inputMode === 'unit_price' ? (
                            <div className="mt-3 space-y-2 max-w-xs">
                              <div>
                                <label
                                  htmlFor={`inv-upfront-qty-${item.id}`}
                                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                                >
                                  Jumlah Unit (Tahun 0)
                                </label>
                                <CurrencyInput
                                  id={`inv-upfront-qty-${item.id}`}
                                  value={item.upfrontQuantity ?? 0}
                                  onChange={(newQty) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      upfrontQuantity: newQty,
                                      upfrontAmount: Math.round(newQty * (prev.unitPrice ?? 0) * 100) / 100,
                                    }))
                                  }
                                  ariaLabel={`Jumlah unit awal ${item.name}`}
                                  prefix=""
                                  suffix={item.unitLabel?.trim() || 'unit'}
                                  allowDecimal
                                  min={0}
                                />
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-kpi tabular-nums">
                                Total Awal:{' '}
                                <strong className="text-[#1C1C1E] dark:text-white">
                                  {isForeign
                                    ? `${formatCurrency(item.upfrontAmount, itemCurrency)} (≈ ${formatRupiah(item.upfrontAmount * itemRateToIdr)})`
                                    : formatRupiah(item.upfrontAmount)}
                                </strong>
                              </p>
                            </div>
                          ) : (
                            <div className="mt-3 max-w-xs">
                              <label
                                htmlFor={`inv-upfront-${item.id}`}
                                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                              >
                                {isForeign
                                  ? `Nominal Investasi (${itemMeta.symbol} ${itemCurrency} · Tahun 0)`
                                  : 'Nominal Investasi (Tahun 0)'}
                              </label>
                              <CurrencyInput
                                id={`inv-upfront-${item.id}`}
                                value={item.upfrontAmount}
                                onChange={(val) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    upfrontAmount: val,
                                  }))
                                }
                                ariaLabel={`Nominal investasi awal ${item.name}`}
                                prefix={itemMeta.symbol}
                                allowDecimal={isForeign}
                                min={0}
                              />
                              {isForeign && (
                                <p className="mt-1 text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400">
                                  ≈ {formatRupiah(item.upfrontAmount * itemRateToIdr)} (1 {itemCurrency} = {formatRupiah(itemRateToIdr)})
                                </p>
                              )}
                            </div>
                          ))}
                      </div>

                      {/* Depreciation Settings */}
                      <div className="lg:col-span-7 space-y-3 lg:pl-5 lg:border-l lg:border-black/[0.06] lg:dark:border-white/[0.08]">
                        <IOSSwitch
                          id={`dep-switch-${item.id}`}
                          checked={item.isDepreciable}
                          onChange={(checked) =>
                            updateItem(item.id, (prev) => ({
                              ...prev,
                              isDepreciable: checked,
                            }))
                          }
                          label="Hitung Penyusutan Aset (Pengurang Pajak)"
                          description={
                            item.isDepreciable
                              ? `Estimasi penyusutan Thn 1: ${formatRupiah(sched.depreciationByYear[1] ?? 0)}/thn`
                              : 'Nonaktif untuk aset seperti Tanah atau Biaya Izin.'
                          }
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                              Umur Ekonomis Aset (Tahun)
                            </label>
                            <CurrencyInput
                              value={item.usefulLife}
                              onChange={(val) =>
                                updateItem(item.id, (prev) => ({
                                  ...prev,
                                  usefulLife: Math.max(1, Math.round(val || 1)),
                                }))
                              }
                              ariaLabel={`Umur ekonomis ${item.name}`}
                              prefix=""
                              suffix="thn"
                              min={1}
                              max={50}
                              disabled={!item.isDepreciable}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                              {isForeign
                                ? `Nilai Sisa Akhir Proyek (${itemMeta.symbol} ${itemCurrency})`
                                : 'Nilai Sisa di Akhir Proyek (Opsional)'}
                            </label>
                            <CurrencyInput
                              value={item.salvageValue}
                              onChange={(val) =>
                                updateItem(item.id, (prev) => ({
                                  ...prev,
                                  salvageValue: val,
                                }))
                              }
                              ariaLabel={`Nilai sisa ${item.name}`}
                              prefix={itemMeta.symbol}
                              allowDecimal={isForeign}
                              min={0}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Staged Investment Yearly Table */}
                    <CollapsibleContent isOpen={item.timingMode === 'staged'}>
                      <div className="pt-2 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Isi cepat jadwal investasi bertahap (Thn 0–{duration}):
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyStagedFromYear0(item.id)}
                              title="Salin nilai Tahun 0 ke seluruh tahun berikutnya"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 transition-colors cursor-pointer"
                            >
                              <CopyCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Salin Thn 0</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSplitStagedEvenly(item.id)}
                              title="Bagi rata total investasi saat ini ke seluruh tahun"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] ios-glass-control text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                            >
                              <Divide className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Bagi Rata</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResetStaged(item.id)}
                              title="Nolkan seluruh jadwal investasi bertahap"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] bg-[#FF3B30]/10 text-xs font-semibold text-[#C81E1E] dark:text-[#FF6961] hover:bg-[#FF3B30]/18 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Reset 0</span>
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto pb-1 border border-black/[0.06] dark:border-white/[0.08] rounded-xl">
                          <table className="w-full border-collapse text-xs">
                            <thead>
                              <tr className="bg-black/[0.03] dark:bg-white/[0.04] border-b border-black/[0.06] dark:border-white/[0.1] text-slate-500 dark:text-slate-400">
                                <th className="sticky left-0 top-0 z-30 bg-white/82 dark:bg-[#171D2B]/86 backdrop-blur-md py-2 px-2.5 sm:px-3 text-left font-medium w-[116px] min-w-[116px] sm:w-auto sm:min-w-[135px] whitespace-normal sm:whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.1]">
                                  Investasi Bertahap
                                </th>
                                {Array.from({ length: duration + 1 }, (_, t) => (
                                  <th
                                    key={t}
                                    className="sticky top-0 z-20 bg-white/75 dark:bg-[#171D2B]/80 backdrop-blur-md py-2 px-2 text-right font-medium whitespace-nowrap min-w-[125px] md:min-w-[135px]"
                                  >
                                    Thn {t} ({baseYear + t})
                                  </th>
                                ))}
                                <th className="sticky top-0 z-20 md:right-0 md:z-30 bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md py-2 px-3 text-right font-bold text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap min-w-[110px] md:min-w-[120px] border-l border-black/[0.06] dark:border-white/[0.1]">
                                  Total
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100/70 dark:divide-white/[0.06]">
                              {item.inputMode === 'unit_price' ? (
                                <>
                                  <tr>
                                    <td className="sticky left-0 z-10 w-[116px] min-w-[116px] sm:w-auto whitespace-normal sm:whitespace-nowrap bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 font-medium text-slate-700 dark:text-slate-300 border-r border-black/[0.06] dark:border-white/[0.08]">
                                      Jumlah ({item.unitLabel?.trim() || 'unit'})
                                    </td>
                                    {Array.from({ length: duration + 1 }, (_, t) => (
                                      <td key={t} className="py-2 px-1.5">
                                        <CurrencyInput
                                          value={item.stagedQuantities?.[t] ?? 0}
                                          onChange={(newQty) =>
                                            updateItem(item.id, (prev) => {
                                              const nextQtys = ensureMinArrayLength(
                                                prev.stagedQuantities ?? [],
                                                duration + 1,
                                                0,
                                              );
                                              nextQtys[t] = newQty;
                                              return {
                                                ...prev,
                                                stagedQuantities: nextQtys,
                                                stagedAmounts: computeInvestmentAmountsFromUnits(
                                                  nextQtys,
                                                  prev.unitPrice ?? 0,
                                                  duration,
                                                ),
                                              };
                                            })
                                          }
                                          ariaLabel={`Jumlah ${item.name} bertahap Tahun ${t}`}
                                          prefix=""
                                          suffix={item.unitLabel?.trim() || undefined}
                                          allowDecimal
                                          min={0}
                                        />
                                      </td>
                                    ))}
                                    <td className="md:sticky md:right-0 md:z-10 bg-white/75 dark:bg-[#172132]/82 backdrop-blur-md py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap border-l border-black/[0.06] dark:border-white/[0.1]">
                                      {Array.from({ length: duration + 1 }, (_, t) => item.stagedQuantities?.[t] ?? 0)
                                        .reduce((s, v) => s + v, 0)
                                        .toLocaleString('id-ID')}{' '}
                                      {item.unitLabel?.trim() || 'unit'}
                                    </td>
                                  </tr>
                                  <tr className="bg-black/[0.025] dark:bg-white/[0.04]">
                                    <td className="sticky left-0 z-10 w-[116px] min-w-[116px] sm:w-auto whitespace-normal sm:whitespace-nowrap bg-white/82 dark:bg-[#192030]/86 backdrop-blur-md py-2.5 px-3 font-medium text-slate-600 dark:text-slate-300 border-r border-black/[0.06] dark:border-white/[0.1]">
                                      Nominal ({itemCurrency})
                                    </td>
                                    {Array.from({ length: duration + 1 }, (_, t) => (
                                      <td
                                        key={t}
                                        className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap"
                                      >
                                        {formatCurrency(item.stagedAmounts[t] ?? 0, itemCurrency)}
                                      </td>
                                    ))}
                                    <td className="md:sticky md:right-0 md:z-10 bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md py-2.5 px-3 text-right tabular-nums font-bold text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap border-l border-black/[0.06] dark:border-white/[0.1]">
                                      {formatCurrency(rawItemTotal, itemCurrency, { compact: true })}
                                    </td>
                                  </tr>
                                </>
                              ) : (
                                <>
                                  <tr>
                                    <td className="sticky left-0 z-10 w-[116px] min-w-[116px] sm:w-auto whitespace-normal sm:whitespace-nowrap bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 px-2.5 sm:px-3 font-medium text-slate-700 dark:text-slate-300 border-r border-black/[0.06] dark:border-white/[0.08]">
                                      {`Nominal (${itemMeta.symbol}${isForeign ? ` ${itemCurrency}` : ''})`}
                                    </td>
                                    {Array.from({ length: duration + 1 }, (_, t) => (
                                      <td key={t} className="py-2 px-1.5">
                                        <CurrencyInput
                                          value={item.stagedAmounts[t] ?? 0}
                                          onChange={(val) =>
                                            updateItem(item.id, (prev) => {
                                              const next = ensureMinArrayLength(
                                                prev.stagedAmounts,
                                                duration + 1,
                                                0,
                                              );
                                              next[t] = val;
                                              return { ...prev, stagedAmounts: next };
                                            })
                                          }
                                          ariaLabel={`${item.name} bertahap Tahun ${t}`}
                                          prefix={itemMeta.symbol}
                                          allowDecimal={isForeign}
                                          min={0}
                                        />
                                      </td>
                                    ))}
                                    <td className="md:sticky md:right-0 md:z-10 bg-[#EFF6FF]/82 dark:bg-[#0D223A]/84 backdrop-blur-md py-2.5 px-3 text-right tabular-nums font-bold text-[#0055B3] dark:text-[#64D2FF] whitespace-nowrap border-l border-black/[0.06] dark:border-white/[0.1]">
                                      {formatCurrency(rawItemTotal, itemCurrency, { compact: true })}
                                    </td>
                                  </tr>
                                  {isForeign && (
                                    <tr className="bg-black/[0.025] dark:bg-white/[0.04]">
                                      <td className="sticky left-0 z-10 w-[116px] min-w-[116px] sm:w-auto whitespace-normal sm:whitespace-nowrap bg-white/82 dark:bg-[#192030]/86 backdrop-blur-md py-2 px-3 font-medium text-slate-500 dark:text-slate-400 border-r border-black/[0.06] dark:border-white/[0.1]">
                                        Setara Rupiah (1 {itemCurrency} = {formatRupiah(itemRateToIdr)})
                                      </td>
                                      {Array.from({ length: duration + 1 }, (_, t) => (
                                        <td
                                          key={t}
                                          className="py-2 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap"
                                        >
                                          {formatRupiah((item.stagedAmounts[t] ?? 0) * itemRateToIdr)}
                                        </td>
                                      ))}
                                      <td className="md:sticky md:right-0 md:z-10 bg-white/75 dark:bg-[#172132]/82 backdrop-blur-md py-2 px-3 text-right tabular-nums font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap border-l border-black/[0.06] dark:border-white/[0.1]">
                                        {formatRupiah(itemTotal, { compact: true })}
                                      </td>
                                    </tr>
                                  )}
                                </>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </CollapsibleContent>
                  </div>
                </CollapsibleContent>
              </motion.div>
            );
          })}
          </AnimatePresence>

          {/* Investment Summary Strip */}
          <div className="ios-surface p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Total Investasi Aset + Modal Kerja
              </span>
              <span className="text-base font-bold font-kpi text-[#1C1C1E] dark:text-white">
                <AnimatedNumber
                  value={totalCapex + initialWorkingCapital}
                  format={(v) => formatRupiah(v)}
                />
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Estimasi Penyusutan Tahun 1
              </span>
              <span className="text-base font-bold font-kpi text-[#1C1C1E] dark:text-white">
                <AnimatedNumber
                  value={totalAnnualDepYear1}
                  format={(v) => `${formatRupiah(v)} / thn`}
                />
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
