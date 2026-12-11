import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, Plus, Trash2 } from 'lucide-react';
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
        action={
          <button
            type="button"
            onClick={handleAddInvestment}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] rounded-[10px] bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Daftar Aset & Investasi ({investments.length})
          </span>
          {investments.length > 1 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white cursor-pointer"
            >
              {allExpanded ? 'Ringkas Semua' : 'Buka Semua'}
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
            className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-[13px] bg-[#007AFF] text-white text-sm font-semibold hover:bg-[#0062CC] active:scale-[0.98] transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tambah Aset / Investasi</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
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
              <div
                key={item.id}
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
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-[9px] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {idx + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white truncate group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] transition-colors">
                          {item.name.trim() || `Item Investasi #${idx + 1}`}
                        </span>
                        {itemErrors.length > 0 && (
                          <AlertTriangle
                            className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0"
                            aria-label="Ada input perlu diperbaiki"
                          />
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {getInvestmentSummaryText(item)}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0">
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

                    <button
                      type="button"
                      onClick={() => toggleExpanded(item.id)}
                      aria-label={expanded ? `Tutup rincian ${item.name}` : `Edit rincian ${item.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[40px] rounded-[11px] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#E5E5EA] dark:hover:bg-[#3A3A3C] transition-colors cursor-pointer"
                    >
                      <span className="hidden sm:inline">{expanded ? 'Tutup' : 'Edit'}</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-150 ${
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
                      className="inline-flex items-center justify-center w-10 h-10 rounded-[11px] text-slate-400 hover:text-[#C81E1E] dark:hover:text-[#FF6961] hover:bg-[#FF3B30]/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Expanded Body */}
                {expanded && (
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
                          className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] focus:bg-white dark:focus:bg-[#3A3A3C] px-3.5 py-2 min-h-[42px] text-sm font-semibold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-all"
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
                          className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-colors cursor-pointer"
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
                        <div className="inline-flex items-center gap-1 p-1 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-[12px]">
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
                                className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'bg-white dark:bg-[#3A3A3C] text-slate-900 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {item.inputMode === 'unit_price' && (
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
                            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] px-3.5 py-2.5 min-h-[44px] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 transition-colors"
                          />
                        </div>
                      </div>
                    )}

                    {/* Timing & Depreciation (Flattened 2-Column) */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                      <div className="lg:col-span-5">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                          Jadwal Pengeluaran Investasi
                        </span>
                        <div className="inline-flex items-center gap-1 p-1 bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-[12px]">
                          {(
                            [
                              { id: 'upfront', label: 'Sekaligus (Thn 0)' },
                              { id: 'staged', label: 'Bertahap per tahun' },
                            ] as { id: InvestmentTimingMode; label: string }[]
                          ).map((opt) => (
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
                              className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                                item.timingMode === opt.id
                                  ? 'bg-white dark:bg-[#3A3A3C] text-slate-900 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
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
                    {item.timingMode === 'staged' && (
                      <div className="pt-2 overflow-x-auto pb-1">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-slate-400">
                              <th className="py-2 pr-3 text-left font-medium whitespace-nowrap min-w-[130px]">
                                Investasi Bertahap
                              </th>
                              {Array.from({ length: duration + 1 }, (_, t) => (
                                <th
                                  key={t}
                                  className="py-2 px-2 text-right font-medium whitespace-nowrap min-w-[135px]"
                                >
                                  Thn {t} ({baseYear + t})
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                            {item.inputMode === 'unit_price' ? (
                              <>
                                <tr>
                                  <td className="py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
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
                                </tr>
                                <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/60">
                                  <td className="py-2.5 pr-3 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    Nominal ({itemCurrency})
                                  </td>
                                  {Array.from({ length: duration + 1 }, (_, t) => (
                                    <td
                                      key={t}
                                      className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap"
                                    >
                                      {formatCurrency(item.stagedAmounts[t] ?? 0, itemCurrency)}
                                    </td>
                                  ))}
                                </tr>
                              </>
                            ) : (
                              <>
                                <tr>
                                  <td className="py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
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
                                </tr>
                                {isForeign && (
                                  <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E]/60">
                                    <td className="py-2 pr-3 font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                      Setara Rupiah (1 {itemCurrency} = {formatRupiah(itemRateToIdr)})
                                    </td>
                                    {Array.from({ length: duration + 1 }, (_, t) => (
                                      <td
                                        key={t}
                                        className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap"
                                      >
                                        {formatRupiah((item.stagedAmounts[t] ?? 0) * itemRateToIdr)}
                                      </td>
                                    ))}
                                  </tr>
                                )}
                              </>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Investment Summary Strip */}
          <div className="ios-surface p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Total Investasi Aset + Modal Kerja
              </span>
              <span className="text-base font-bold font-mono tabular-nums text-[#1C1C1E] dark:text-white">
                {formatRupiah(totalCapex + initialWorkingCapital)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Estimasi Penyusutan Tahun 1
              </span>
              <span className="text-base font-bold font-mono tabular-nums text-[#1C1C1E] dark:text-white">
                {formatRupiah(totalAnnualDepYear1)} / thn
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
