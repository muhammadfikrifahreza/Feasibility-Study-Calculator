import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  CopyCheck,
  Layers,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react';
import type {
  CurrencyCode,
  EscalationMode,
  ForeignCurrencyCode,
  ItemInputMode,
  OperatingLineItem,
  UnitFrequency,
} from '../types/feasibility';
import {
  computeEscalatedSeries,
  ensureMinArrayLength,
  getCurrencyMultiplier,
  resizeNumberArray,
} from '../utils/feasibilityEngine';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from '../utils/currencies';
import {
  computeOperatingValuesFromUnits,
  getFrequencyMultiplier,
  getFrequencyShortLabel,
} from '../utils/unitPricing';
import { formatCurrency, formatPercent, formatRupiah } from '../utils/formatters';
import { CurrencyInput } from './CurrencyInput';
import { IOSSwitch } from './IOSSwitch';
import { StepVisualBanner, type BannerTheme } from './StepVisualBanner';
import { AutoScrollText } from './AutoScrollText';
import { MiniSparkline } from './MiniSparkline';
import { AnimatePresence, motion } from 'motion/react';
import { CollapsibleContent, PROMOTION_EASE } from './MotionPrimitives';

interface OperatingItemsEditorProps {
  kicker: string;
  title: string;
  subtitle: string;
  theme: BannerTheme;
  itemNoun: string;
  defaultNewName: string;
  emptyTitle: string;
  emptyDescription: string;
  addButtonLabel: string;
  items: OperatingLineItem[];
  duration: number;
  baseYear: number;
  errors: Record<string, string[]>;
  onChange: (items: OperatingLineItem[]) => void;
  additionalYearlyCosts?: number[];
  additionalCostLabel?: string;
  middleSection?: React.ReactNode;
  unitPriceLabel?: string;
  unitPlaceholder?: string;
  usdToIdrRate?: number;
  exchangeRates?: Partial<Record<ForeignCurrencyCode, number>>;
}

function getItemSummaryText(item: OperatingLineItem): string {
  const itemCurrency = normalizeCurrencyCode(item.currency);
  const meta = CURRENCY_META[itemCurrency];
  const isForeign = itemCurrency !== 'IDR';
  const modeLabel =
    item.inputMode === 'unit_price'
      ? `Volume × Harga (${formatCurrency(item.unitPrice ?? 0, itemCurrency, {
          compact: true,
        })}/${item.unitLabel?.trim() || 'unit'})`
      : isForeign
      ? `Input dalam ${itemCurrency} (${meta.symbol})`
      : 'Nominal langsung';

  const escLabel =
    item.escalationMode === 'fixed'
      ? `Naik ${formatPercent(item.fixedEscalationRate, 1)}/thn`
      : item.escalationMode === 'custom'
      ? 'Kenaikan khusus'
      : 'Tanpa kenaikan';

  return `${isForeign ? `${itemCurrency} · ` : ''}${modeLabel} · ${escLabel}`;
}

export const OperatingItemsEditor: React.FC<OperatingItemsEditorProps> = ({
  kicker,
  title,
  subtitle,
  theme,
  itemNoun,
  defaultNewName,
  emptyTitle,
  emptyDescription,
  addButtonLabel,
  items,
  duration,
  baseYear,
  errors,
  onChange,
  additionalYearlyCosts,
  additionalCostLabel,
  middleSection,
  unitPriceLabel = 'Harga Satuan (Rp)',
  unitPlaceholder = 'unit, paket, orang',
  usdToIdrRate,
  exchangeRates,
}) => {
  const rateSource = { usdToIdrRate, exchangeRates };
  // Expand the first item initially so new users immediately see how to fill values,
  // while keeping additional items neatly collapsed until opened.
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    if (items.length > 0) {
      return { [items[0].id]: true };
    }
    return {};
  });
  const [showGlobalEscalation, setShowGlobalEscalation] = useState<boolean>(false);
  const [globalMode, setGlobalMode] = useState<EscalationMode>('fixed');
  const [globalFixedRate, setGlobalFixedRate] = useState<number>(5);
  const [globalAppliedMessage, setGlobalAppliedMessage] = useState<string>('');

  const isItemExpanded = (item: OperatingLineItem): boolean => {
    if ((errors[item.id]?.length ?? 0) > 0) return true;
    return Boolean(expandedIds[item.id]);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allExpanded = items.length > 0 && items.every((item) => isItemExpanded(item));

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      items.forEach((item) => {
        next[item.id] = true;
      });
      setExpandedIds(next);
    }
  };

  const handleAddItem = () => {
    const newId = `${itemNoun.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
    const newItem: OperatingLineItem = {
      id: newId,
      name: `${defaultNewName} ${items.length + 1}`,
      yearlyValues: new Array(duration).fill(0),
      hasManualPerYearEdits: false,
      applyEscalationToManual: false,
      escalationMode: 'fixed',
      fixedEscalationRate: 5,
      customEscalationRates: resizeNumberArray([0], duration, 5),
    };
    onChange([...items, newItem]);
    setExpandedIds((prev) => ({ ...prev, [newId]: true }));
  };

  const handleDeleteItem = (id: string) => {
    onChange(items.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, updater: (item: OperatingLineItem) => OperatingLineItem) => {
    onChange(items.map((item) => (item.id === id ? updater(item) : item)));
  };

  const handleQuickFillFromYear1 = (id: string) => {
    updateItem(id, (item) => {
      if (item.inputMode === 'unit_price') {
        const year1Vol = item.yearlyVolumes?.[0] ?? 0;
        const targetLen = Math.max(duration, item.yearlyVolumes?.length ?? 0);
        const filledVolumes = new Array(targetLen).fill(year1Vol);
        return {
          ...item,
          yearlyVolumes: filledVolumes,
          yearlyValues: computeOperatingValuesFromUnits(
            filledVolumes,
            item.unitPrice ?? 0,
            item.unitFrequency,
            duration,
          ),
          hasManualPerYearEdits: false,
          applyEscalationToManual: false,
        };
      }
      const year1Val = item.yearlyValues[0] ?? 0;
      const targetLen = Math.max(duration, item.yearlyValues.length);
      return {
        ...item,
        yearlyValues: new Array(targetLen).fill(year1Val),
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
      };
    });
  };

  const handleApplyGlobalEscalation = () => {
    const updated = items.map((item) => {
      const targetLen = Math.max(duration, item.customEscalationRates.length);
      return {
        ...item,
        escalationMode: globalMode,
        fixedEscalationRate: globalMode === 'fixed' ? globalFixedRate : item.fixedEscalationRate,
        customEscalationRates:
          globalMode === 'fixed'
            ? resizeNumberArray([0], targetLen, globalFixedRate)
            : resizeNumberArray([0], targetLen, 0),
      };
    });
    onChange(updated);
    setGlobalAppliedMessage(
      `Kenaikan "${
        globalMode === 'fixed'
          ? `Tetap ${globalFixedRate}%/thn`
          : globalMode === 'custom'
          ? 'Berbeda tiap tahun'
          : 'Tanpa kenaikan'
      }" diterapkan ke semua ${items.length} item.`,
    );
    window.setTimeout(() => setGlobalAppliedMessage(''), 4000);
  };

  const escalatedPerItem = items.map((item) =>
    computeEscalatedSeries(
      item,
      duration,
      1,
      getCurrencyMultiplier(item.currency, rateSource),
    ),
  );
  const escalatedRawPerItem = items.map((item) =>
    computeEscalatedSeries(item, duration, 1, 1),
  );
  const additionalTotal = additionalYearlyCosts
    ? additionalYearlyCosts.reduce((sum, v) => sum + (v ?? 0), 0)
    : 0;
  const yearlyTotals = Array.from({ length: duration }, (_, idx) => {
    const fixedSum = escalatedPerItem.reduce((sum, series) => sum + (series[idx] ?? 0), 0);
    return fixedSum + (additionalYearlyCosts?.[idx] ?? 0);
  });
  const grandTotal = yearlyTotals.reduce((sum, v) => sum + v, 0);

  return (
    <div className="space-y-4 sm:space-y-5">
      <StepVisualBanner
        kicker={kicker}
        title={title}
        description={subtitle}
        theme={theme}
        metricLabel={`Total ${duration} Tahun`}
        metricValue={formatRupiah(grandTotal)}
        metricNumericValue={grandTotal}
        metricFormatter={formatRupiah}
        action={
          <button
            type="button"
            onClick={handleAddItem}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] w-full sm:w-auto rounded-[12px] bg-[#007AFF] hover:bg-[#0062CC] text-white text-xs sm:text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        }
      />

      {middleSection}

      {/* Toolbar: Item count, Global Escalation trigger, Expand/Collapse All */}
      {items.length > 0 && (
        <div className="space-y-2.5">
          <div className="rounded-[16px] ios-glass-tile px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 px-0.5">
              Daftar {itemNoun} ({items.length})
            </span>
            {items.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowGlobalEscalation((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showGlobalEscalation
                      ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white shadow-xs'
                      : 'ios-glass-control text-[#007AFF] dark:text-[#64D2FF] hover:bg-white/85 dark:hover:bg-white/[0.14]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Samakan Kenaikan</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{allExpanded ? 'Ringkas Semua' : 'Buka Semua'}</span>
                </button>
              </div>
            )}
          </div>

          {showGlobalEscalation && items.length > 1 && (
            <div className="ios-surface px-4 py-3.5 sm:px-5 transition-colors">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-[#1C1C1E] dark:text-white">
                    Samakan Kenaikan Tahunan:{' '}
                  </span>
                  Atur persentase kenaikan yang sama untuk seluruh {items.length} item sekaligus.
                </div>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <select
                    aria-label={`Mode eskalasi global untuk ${itemNoun}`}
                    value={globalMode}
                    onChange={(e) => setGlobalMode(e.target.value as EscalationMode)}
                    className="rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3 py-2 min-h-[40px] text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF]"
                  >
                    <option value="fixed">Tetap per tahun (%)</option>
                    <option value="custom">Berbeda tiap tahun</option>
                    <option value="none">Tanpa kenaikan</option>
                  </select>

                  {globalMode === 'fixed' && (
                    <div className="w-24">
                      <CurrencyInput
                        value={globalFixedRate}
                        onChange={(val) => setGlobalFixedRate(val)}
                        ariaLabel="Persentase eskalasi global"
                        prefix=""
                        suffix="%"
                        allowDecimal
                        min={-100}
                        max={500}
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleApplyGlobalEscalation}
                    className="px-3.5 py-2 min-h-[40px] rounded-[11px] bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Terapkan
                  </button>
                </div>
              </div>
              {globalAppliedMessage && (
                <p className="mt-2 text-xs text-[#15803D] dark:text-[#30D158] font-medium">
                  {globalAppliedMessage}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Empty State */}
      {items.length === 0 ? (
        <div className="ios-surface p-8 sm:p-10 text-center">
          <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white">{emptyTitle}</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            {emptyDescription}
          </p>
          <button
            type="button"
            onClick={handleAddItem}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-[13px] bg-[#007AFF] text-white text-sm font-semibold hover:bg-[#0062CC] active:scale-[0.98] transition-[transform,background-color] duration-150 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {items.map((item, itemIdx) => {
              const effectiveSeries = escalatedPerItem[itemIdx] ?? [];
              const effectiveRawSeries = escalatedRawPerItem[itemIdx] ?? [];
              const itemTotalIdr = effectiveSeries.reduce((sum, v) => sum + v, 0);
              const itemTotalRaw = effectiveRawSeries.reduce((sum, v) => sum + v, 0);
              const itemCurrency = normalizeCurrencyCode(item.currency);
              const isForeign = itemCurrency !== 'IDR';
              const itemMeta = CURRENCY_META[itemCurrency];
              const effectiveRateToIdr = resolveCurrencyRateToIdr(itemCurrency, rateSource);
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
                {/* Compact Header Bar (Always Visible) */}
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item.id)}
                    aria-expanded={expanded}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-[9px] ios-glass-control text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {itemIdx + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <AutoScrollText className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] transition-colors">
                          {item.name.trim() || `${itemNoun} #${itemIdx + 1}`}
                        </AutoScrollText>
                        {itemErrors.length > 0 && (
                          <AlertTriangle
                            className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0"
                            aria-label="Ada input perlu diperbaiki"
                          />
                        )}
                      </div>
                      <AutoScrollText as="p" className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        {getItemSummaryText(item)}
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
                    {duration >= 2 && (
                      <div
                        className="hidden md:flex items-center px-2 py-1 rounded-[10px] ios-glass-control"
                        title={`Tren ${duration} tahun`}
                      >
                        <MiniSparkline
                          values={effectiveSeries}
                          width={72}
                          height={22}
                          color={theme === 'emerald' ? '#10B981' : theme === 'violet' ? '#8B5CF6' : '#007AFF'}
                        />
                      </div>
                    )}
                    <div className="text-right">
                      <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                        Total {duration} Thn
                      </span>
                      <span className="text-xs sm:text-sm font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                        {formatCurrency(
                          isForeign ? itemTotalRaw : itemTotalIdr,
                          itemCurrency,
                          { compact: true },
                        )}
                      </span>
                      {isForeign && (
                        <span className="block text-xs font-kpi tabular-nums text-slate-500 dark:text-slate-400">
                          ≈ {formatRupiah(itemTotalIdr, { compact: true })}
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
                        onClick={() => handleDeleteItem(item.id)}
                        aria-label={`Hapus ${item.name || itemNoun}`}
                        title={`Hapus ${item.name || itemNoun}`}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-[10px] ios-glass-control text-slate-400 hover:text-[#C81E1E] dark:hover:text-[#FF6961] hover:bg-[#FF3B30]/10 active:scale-[0.94] transition-[transform,background-color,color] duration-150 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded Editor Body (Flattened, No Nested Cards) */}
                <CollapsibleContent isOpen={expanded}>
                  <div className="px-4 pb-5 pt-4 sm:px-5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-5">
                    {itemErrors.length > 0 && (
                      <div className="rounded-[12px] bg-[#FF3B30]/[0.08] border border-[#FF3B30]/25 px-3.5 py-2.5 text-xs text-[#C81E1E] dark:text-[#FF6961]">
                        {itemErrors.map((err, i) => (
                          <p key={i}>{err}</p>
                        ))}
                      </div>
                    )}

                    {/* Row 1: Name + Currency + Quick Fill */}
                    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
                      <div className="flex flex-col sm:flex-row sm:items-end gap-3 flex-1">
                        <div className="flex-1 max-w-md">
                          <label
                            htmlFor={`item-name-${item.id}`}
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                          >
                            Nama {itemNoun}
                          </label>
                          <input
                            id={`item-name-${item.id}`}
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              updateItem(item.id, (prev) => ({ ...prev, name: e.target.value }))
                            }
                            placeholder={`Contoh: ${defaultNewName}`}
                            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2 min-h-[42px] text-sm font-semibold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-[background-color,border-color,box-shadow] duration-150"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`item-currency-${item.id}`}
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                          >
                            Mata Uang
                          </label>
                          <select
                            id={`item-currency-${item.id}`}
                            aria-label={`Mata uang ${item.name || itemNoun}`}
                            value={itemCurrency}
                            onChange={(e) =>
                              updateItem(item.id, (prev) => ({
                                ...prev,
                                currency: e.target.value as CurrencyCode,
                              }))
                            }
                            className="rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-colors cursor-pointer"
                          >
                            {SUPPORTED_CURRENCIES.map((code) => (
                              <option key={code} value={code}>
                                {CURRENCY_META[code].shortLabel}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleQuickFillFromYear1(item.id)}
                        title="Salin nilai Tahun 1 ke seluruh tahun berikutnya"
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-[12px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CopyCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Samakan dari Thn 1</span>
                      </button>
                    </div>

                    {isForeign && (
                      <p className="text-xs text-[#007AFF] dark:text-[#64D2FF] font-medium">
                        Input menggunakan {itemMeta.name} ({itemMeta.symbol}) · Otomatis dikonversi ke Rupiah dengan kurs 1 {itemCurrency} = {formatRupiah(effectiveRateToIdr)}.
                      </p>
                    )}

                    {/* Assumption Source Note */}
                    <div>
                      <label
                        htmlFor={`item-assumption-${item.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                      >
                        Catatan Sumber Asumsi (Opsional)
                      </label>
                      <input
                        id={`item-assumption-${item.id}`}
                        type="text"
                        maxLength={240}
                        value={item.assumptionNote ?? ''}
                        onChange={(e) =>
                          updateItem(item.id, (prev) => ({
                            ...prev,
                            assumptionNote: e.target.value,
                          }))
                        }
                        placeholder="Misal: Kontrak B2B 18 kafe, survei harga pasar Q1, atau utilisasi awal 65%"
                        className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2 min-h-[40px] text-xs sm:text-sm text-[#1C1C1E] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#007AFF] focus:ring-[3px] focus:ring-[#007AFF]/20 transition-[background-color,border-color,box-shadow] duration-150"
                      />
                    </div>

                    {/* Row 2: Input Mode & Escalation Controls */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                      {/* Input Method */}
                      <div>
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                          Cara Mengisi Nilai
                        </span>
                        <div className="inline-flex items-center gap-1 p-1 ios-glass-nav rounded-[12px]">
                          {(
                            [
                              { id: 'direct', label: `Nominal Langsung (${itemMeta.symbol})` },
                              { id: 'unit_price', label: 'Volume × Harga Satuan' },
                            ] as { id: ItemInputMode; label: string }[]
                          ).map((mode) => {
                            const active = (item.inputMode ?? 'direct') === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, (prev) => {
                                    if (mode.id === 'unit_price') {
                                      const freq = prev.unitFrequency ?? 'yearly';
                                      const mult = getFrequencyMultiplier(freq);
                                      const unitPrice = prev.unitPrice ?? 0;
                                      const existingVols = prev.yearlyVolumes;
                                      const hasNonZeroVols = Boolean(
                                        existingVols && existingVols.some((v) => v > 0),
                                      );
                                      const nextVols = hasNonZeroVols
                                        ? ensureMinArrayLength(
                                            existingVols!,
                                            duration,
                                            existingVols![0] ?? 0,
                                          )
                                        : unitPrice > 0
                                        ? ensureMinArrayLength(
                                            prev.yearlyValues.map((v) =>
                                              Math.round(v / (unitPrice * mult)),
                                            ),
                                            duration,
                                            0,
                                          )
                                        : new Array(duration).fill(0);
                                      return {
                                        ...prev,
                                        inputMode: 'unit_price',
                                        unitLabel: prev.unitLabel ?? 'unit',
                                        unitPrice,
                                        unitFrequency: freq,
                                        yearlyVolumes: nextVols,
                                        yearlyValues: computeOperatingValuesFromUnits(
                                          nextVols,
                                          unitPrice,
                                          freq,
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
                                className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-[background-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'bg-white/75 dark:bg-white/[0.18] backdrop-blur-md text-slate-900 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {mode.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Escalation Mode */}
                      <div>
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                          Kenaikan Tahunan (Inflasi / Pertumbuhan)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center gap-1 p-1 ios-glass-nav rounded-[12px]">
                            {(
                              [
                                { id: 'fixed', label: 'Tetap / thn' },
                                { id: 'custom', label: 'Tiap thn' },
                                { id: 'none', label: 'Tanpa naik' },
                              ] as const
                            ).map((mode) => (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    escalationMode: mode.id,
                                  }))
                                }
                                className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-[9px] transition-[background-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                                  item.escalationMode === mode.id
                                    ? 'bg-white/75 dark:bg-white/[0.18] backdrop-blur-md text-slate-900 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.12)]'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {mode.label}
                              </button>
                            ))}
                          </div>

                          {item.escalationMode === 'fixed' && (
                            <div className="w-24">
                              <CurrencyInput
                                value={item.fixedEscalationRate}
                                onChange={(val) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    fixedEscalationRate: val,
                                  }))
                                }
                                ariaLabel={`Persentase eskalasi tetap untuk ${item.name}`}
                                prefix=""
                                suffix="%"
                                allowDecimal
                                min={-100}
                                max={500}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Unit Pricing Parameters (shown only when unit_price is active) */}
                    {item.inputMode === 'unit_price' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-black/[0.05] dark:border-white/[0.06]">
                        <div>
                          <label
                            htmlFor={`unit-price-${item.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                          >
                            {isForeign ? unitPriceLabel.replace('(Rp)', `(${itemCurrency})`) : unitPriceLabel}
                          </label>
                          <CurrencyInput
                            id={`unit-price-${item.id}`}
                            value={item.unitPrice ?? 0}
                            onChange={(newPrice) =>
                              updateItem(item.id, (prev) => {
                                const volumes = ensureMinArrayLength(
                                  prev.yearlyVolumes ?? [],
                                  duration,
                                  prev.yearlyVolumes?.[0] ?? 0,
                                );
                                return {
                                  ...prev,
                                  unitPrice: newPrice,
                                  yearlyVolumes: volumes,
                                  yearlyValues: computeOperatingValuesFromUnits(
                                    volumes,
                                    newPrice,
                                    prev.unitFrequency,
                                    duration,
                                  ),
                                };
                              })
                            }
                            ariaLabel={`${unitPriceLabel} ${item.name}`}
                            prefix={itemMeta.symbol}
                            allowDecimal={isForeign}
                            min={0}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`unit-label-${item.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                          >
                            Nama Satuan (Opsional)
                          </label>
                          <input
                            id={`unit-label-${item.id}`}
                            type="text"
                            value={item.unitLabel ?? ''}
                            onChange={(e) =>
                              updateItem(item.id, (prev) => ({
                                ...prev,
                                unitLabel: e.target.value,
                              }))
                            }
                            placeholder={unitPlaceholder}
                            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3.5 py-2.5 min-h-[44px] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 transition-colors"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`unit-freq-${item.id}`}
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                          >
                            Periode Volume
                          </label>
                          <select
                            id={`unit-freq-${item.id}`}
                            value={item.unitFrequency ?? 'yearly'}
                            onChange={(e) => {
                              const nextFreq = e.target.value as UnitFrequency;
                              updateItem(item.id, (prev) => {
                                const volumes = ensureMinArrayLength(
                                  prev.yearlyVolumes ?? [],
                                  duration,
                                  prev.yearlyVolumes?.[0] ?? 0,
                                );
                                return {
                                  ...prev,
                                  unitFrequency: nextFreq,
                                  yearlyVolumes: volumes,
                                  yearlyValues: computeOperatingValuesFromUnits(
                                    volumes,
                                    prev.unitPrice ?? 0,
                                    nextFreq,
                                    duration,
                                  ),
                                };
                              });
                            }}
                            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] ios-glass-input px-3 py-2.5 min-h-[44px] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#007AFF]"
                          >
                            <option value="yearly">Per Tahun (×1)</option>
                            <option value="monthly">Per Bulan (×12)</option>
                            <option value="daily">Per Hari (×365)</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {item.hasManualPerYearEdits && item.escalationMode !== 'none' && (
                      <div className="pt-3 border-t border-black/[0.05] dark:border-white/[0.06]">
                        <IOSSwitch
                          id={`manual-esc-${item.id}`}
                          checked={item.applyEscalationToManual}
                          onChange={(checked) =>
                            updateItem(item.id, (prev) => ({
                              ...prev,
                              applyEscalationToManual: checked,
                            }))
                          }
                          label="Tetap terapkan kenaikan otomatis di atas input tahunan"
                          description={
                            item.applyEscalationToManual
                              ? 'Kenaikan tahunan dihitung di atas angka yang Anda isi.'
                              : 'Nonaktif agar angka manual Anda dipakai apa adanya.'
                          }
                        />
                      </div>
                    )}

                    {/* Per-Year Horizontal Table */}
                    <div className="pt-2">
                      {duration > 5 && (
                        <p className="text-xs text-slate-400 dark:text-slate-500 mb-1.5">
                          Geser tabel ke samping untuk mengisi tahun ke-1 hingga tahun ke-{duration}.
                        </p>
                      )}
                      <div className="overflow-x-auto pb-1">
                        <table className="w-full border-collapse text-xs sm:text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-slate-400">
                              <th className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 pr-3 text-left font-medium whitespace-nowrap min-w-[145px] border-r border-black/[0.06] dark:border-white/[0.08]">
                                Komponen
                              </th>
                              {Array.from({ length: duration }, (_, i) => (
                                <th
                                  key={i}
                                  className="py-2 px-2 text-right font-medium whitespace-nowrap min-w-[135px]"
                                >
                                  Thn {i + 1} ({baseYear + i + 1})
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100/70 dark:divide-white/[0.06]">
                            {item.inputMode === 'unit_price' ? (
                              <>
                                <tr>
                                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.08]">
                                    Volume ({item.unitLabel?.trim() || 'unit'}/{getFrequencyShortLabel(item.unitFrequency)})
                                  </td>
                                  {Array.from({ length: duration }, (_, idx) => {
                                    const vol = item.yearlyVolumes?.[idx] ?? 0;
                                    return (
                                      <td key={idx} className="py-2 px-1.5">
                                        <CurrencyInput
                                          value={vol}
                                          onChange={(newVol) =>
                                            updateItem(item.id, (prev) => {
                                              const nextVolumes = ensureMinArrayLength(
                                                prev.yearlyVolumes ?? [],
                                                duration,
                                                0,
                                              );
                                              if (idx === 0 && !prev.hasManualPerYearEdits) {
                                                nextVolumes.fill(newVol);
                                              } else {
                                                nextVolumes[idx] = newVol;
                                              }
                                              return {
                                                ...prev,
                                                yearlyVolumes: nextVolumes,
                                                yearlyValues: computeOperatingValuesFromUnits(
                                                  nextVolumes,
                                                  prev.unitPrice ?? 0,
                                                  prev.unitFrequency,
                                                  duration,
                                                ),
                                                hasManualPerYearEdits:
                                                  idx > 0 ? true : prev.hasManualPerYearEdits,
                                              };
                                            })
                                          }
                                          ariaLabel={`Volume ${item.name} Tahun ${idx + 1}`}
                                          prefix=""
                                          suffix={item.unitLabel?.trim() || undefined}
                                          allowDecimal
                                          min={0}
                                        />
                                      </td>
                                    );
                                  })}
                                </tr>
                                <tr>
                                  <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 pr-3 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.08]">
                                    Nilai Dasar (Vol × Harga)
                                  </td>
                                  {Array.from({ length: duration }, (_, idx) => (
                                    <td
                                      key={idx}
                                      className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap"
                                    >
                                      {formatCurrency(item.yearlyValues[idx] ?? 0, itemCurrency)}
                                    </td>
                                  ))}
                                </tr>
                              </>
                            ) : (
                              <tr>
                                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.08]">
                                  {`Nilai Dasar (${itemMeta.symbol})`}
                                </td>
                                {Array.from({ length: duration }, (_, idx) => {
                                  const val = item.yearlyValues[idx] ?? 0;
                                  return (
                                    <td key={idx} className="py-2 px-1.5">
                                      <CurrencyInput
                                        value={val}
                                        onChange={(newVal) =>
                                          updateItem(item.id, (prev) => {
                                            const nextValues = ensureMinArrayLength(
                                              prev.yearlyValues,
                                              duration,
                                              0,
                                            );
                                            if (idx === 0 && !prev.hasManualPerYearEdits) {
                                              nextValues.fill(newVal);
                                            } else {
                                              nextValues[idx] = newVal;
                                            }
                                            return {
                                              ...prev,
                                              yearlyValues: nextValues,
                                              hasManualPerYearEdits:
                                                idx > 0 ? true : prev.hasManualPerYearEdits,
                                            };
                                          })
                                        }
                                        ariaLabel={`${item.name} Tahun ${idx + 1}`}
                                        prefix={itemMeta.symbol}
                                        allowDecimal={isForeign}
                                        min={0}
                                      />
                                    </td>
                                  );
                                })}
                              </tr>
                            )}

                            {item.escalationMode === 'custom' && (
                              <tr>
                                <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2.5 pr-3 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.08]">
                                  Kenaikan (%)
                                </td>
                                {Array.from({ length: duration }, (_, idx) => (
                                  <td key={idx} className="py-2 px-1.5">
                                    {idx === 0 ? (
                                      <div className="text-right pr-3 py-2 text-slate-400 dark:text-slate-500 tabular-nums">
                                        Dasar (0%)
                                      </div>
                                    ) : (
                                      <CurrencyInput
                                        value={item.customEscalationRates[idx] ?? 0}
                                        onChange={(newRate) =>
                                          updateItem(item.id, (prev) => {
                                            const nextRates = ensureMinArrayLength(
                                              prev.customEscalationRates,
                                              duration,
                                              prev.fixedEscalationRate ?? 0,
                                            );
                                            nextRates[idx] = newRate;
                                            return { ...prev, customEscalationRates: nextRates };
                                          })
                                        }
                                        ariaLabel={`Eskalasi ${item.name} Tahun ${idx + 1}`}
                                        prefix=""
                                        suffix="%"
                                        allowDecimal
                                        min={-100}
                                        max={500}
                                      />
                                    )}
                                  </td>
                                ))}
                              </tr>
                            )}

                            <tr className="bg-black/[0.03] dark:bg-white/[0.05]">
                              <td className="sticky left-0 z-10 bg-white/85 dark:bg-[#1B2233]/88 backdrop-blur-md py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap border-r border-black/[0.06] dark:border-white/[0.08]">
                                {isForeign ? 'Efektif (Setara Rp)' : 'Nilai Efektif Akhir'}
                              </td>
                              {effectiveSeries.map((effIdr, idx) => (
                                <td
                                  key={idx}
                                  className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap"
                                >
                                  {isForeign ? (
                                    <div>
                                      <span>
                                        {formatCurrency(
                                          effectiveRawSeries[idx] ?? 0,
                                          itemCurrency,
                                        )}
                                      </span>
                                      <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
                                        ≈ {formatRupiah(effIdr)}
                                      </span>
                                    </div>
                                  ) : (
                                    formatRupiah(effIdr)
                                  )}
                                </td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </CollapsibleContent>
              </motion.div>
            );
          })}
          </AnimatePresence>

          {/* Total Summary Footer Row */}
          <div className="ios-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <span className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                      Total {itemNoun} Efektif per Tahun
                    </span>
                    {additionalYearlyCosts && additionalCostLabel && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Termasuk {additionalCostLabel}:{' '}
                        <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">
                          {formatRupiah(additionalTotal)}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {duration >= 2 && (
                      <MiniSparkline
                        values={yearlyTotals}
                        width={76}
                        height={22}
                        color="#15803D"
                      />
                    )}
                    <span className="text-sm font-bold font-kpi text-[#15803D] dark:text-[#30D158]">
                      Total {duration} Tahun: {formatRupiah(grandTotal)}
                    </span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-slate-400">
                        {yearlyTotals.map((_, idx) => (
                          <th
                            key={idx}
                            className="py-1.5 px-2 text-right font-medium whitespace-nowrap"
                          >
                            Thn {idx + 1}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        {yearlyTotals.map((tot, idx) => (
                          <td
                            key={idx}
                            className="py-2 px-2 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap"
                          >
                            {formatRupiah(tot)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
        </div>
      )}
    </div>
  );
};
