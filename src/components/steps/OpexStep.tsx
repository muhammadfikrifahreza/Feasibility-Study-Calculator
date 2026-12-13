import React, { useState } from 'react';
import { ChevronDown, Percent } from 'lucide-react';
import type { ForeignCurrencyCode, OperatingLineItem } from '../../types/feasibility';
import { formatPercent, formatRupiah } from '../../utils/formatters';
import { CurrencyInput } from '../CurrencyInput';
import { InfoTooltip } from '../InfoTooltip';
import { IOSSwitch } from '../IOSSwitch';
import { OperatingItemsEditor } from '../OperatingItemsEditor';
import { AutoScrollText } from '../AutoScrollText';
import { CollapsibleContent } from '../MotionPrimitives';

interface OpexStepProps {
  opex: OperatingLineItem[];
  duration: number;
  baseYear: number;
  errors: Record<string, string[]>;
  enableRevenueSharing: boolean;
  revenueSharingRate: number;
  revenueSharingError?: string;
  revenueSharingYearly: number[];
  grossRevenueYearly: number[];
  usdToIdrRate?: number;
  exchangeRates?: Partial<Record<ForeignCurrencyCode, number>>;
  onChange: (opex: OperatingLineItem[]) => void;
  onRevenueSharingChange: (enabled: boolean, rate: number) => void;
}

export const OpexStep: React.FC<OpexStepProps> = ({
  opex,
  duration,
  baseYear,
  errors,
  enableRevenueSharing,
  revenueSharingRate,
  revenueSharingError,
  revenueSharingYearly,
  grossRevenueYearly,
  usdToIdrRate,
  exchangeRates,
  onChange,
  onRevenueSharingChange,
}) => {
  const [showTablePreview, setShowTablePreview] = useState<boolean>(false);
  const totalRevenueSharing = revenueSharingYearly.reduce((sum, v) => sum + v, 0);

  const revenueSharingCard = (
    <div
      data-testid="revenue-sharing-card"
      className="ios-surface px-4 py-3.5 sm:px-5 sm:py-4 space-y-3.5 transition-colors"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-[11px] bg-[#AF52DE]/12 dark:bg-[#AF52DE]/22 text-[#7E22CE] dark:text-[#D8B4FE] flex items-center justify-center shrink-0">
            <Percent className="w-4.5 h-4.5" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center">
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                Bagi Hasil / Royalti (% dari Omzet)
              </h3>
              <InfoTooltip
                term="Biaya Revenue Sharing"
                description="Bagi hasil, royalti, atau komisi mitra yang dihitung otomatis sebesar persentase tertentu dari total pendapatan kotor setiap tahun."
              />
            </div>
            <AutoScrollText as="p" className="text-xs text-slate-500 dark:text-slate-400">
              Aktifkan jika ada komisi atau bagi hasil yang dihitung otomatis dari omzet kotor.
            </AutoScrollText>
          </div>
        </div>

        <div className="shrink-0">
          <IOSSwitch
            id="revenue-sharing-switch"
            checked={enableRevenueSharing}
            onChange={(checked) => onRevenueSharingChange(checked, revenueSharingRate)}
            label={enableRevenueSharing ? 'Aktif' : 'Nonaktif'}
          />
        </div>
      </div>

      <CollapsibleContent isOpen={enableRevenueSharing}>
        <div className="pt-3.5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-3">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="w-full md:max-w-xs">
              <label
                htmlFor="revenue-sharing-rate"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                Persentase Bagi Hasil (%)
              </label>
              <CurrencyInput
                id="revenue-sharing-rate"
                value={revenueSharingRate}
                onChange={(val) => onRevenueSharingChange(true, val)}
                ariaLabel="Persentase revenue sharing dari pendapatan kotor"
                prefix=""
                suffix="%"
                allowDecimal
                min={0}
                max={100}
                error={revenueSharingError}
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Tahun 1 ({baseYear + 1})</span>
                <span className="text-sm font-bold font-kpi tabular-nums text-[#1C1C1E] dark:text-white">
                  {formatRupiah(revenueSharingYearly[0] ?? 0)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Total {duration} Tahun</span>
                <span className="text-sm font-bold font-kpi tabular-nums text-[#7E22CE] dark:text-[#D8B4FE]">
                  {formatRupiah(totalRevenueSharing)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTablePreview((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
              >
                <span>{showTablePreview ? 'Sembunyikan Rincian' : 'Lihat Rincian per Tahun'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showTablePreview ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          <CollapsibleContent isOpen={showTablePreview}>
            <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.08] rounded-xl">
              <table className="w-full border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-black/[0.03] dark:bg-white/[0.04] border-b border-black/[0.06] dark:border-white/[0.1] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 text-left font-medium whitespace-nowrap">
                      Komponen
                    </th>
                    {Array.from({ length: duration }, (_, idx) => (
                      <th key={idx} className="py-2 px-3 text-right font-medium whitespace-nowrap">
                        Thn {idx + 1} ({baseYear + idx + 1})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100/70 dark:divide-white/[0.06]">
                  <tr>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      Pendapatan Kotor
                    </td>
                    {grossRevenueYearly.map((rev, idx) => (
                      <td
                        key={idx}
                        className="py-2 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
                      >
                        {formatRupiah(rev)}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-[#AF52DE]/[0.08] dark:bg-[#AF52DE]/[0.14] font-semibold">
                    <td className="py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap">
                      Bagi Hasil ({formatPercent(revenueSharingRate, 1)})
                    </td>
                    {revenueSharingYearly.map((rs, idx) => (
                      <td
                        key={idx}
                        className="py-2 px-3 text-right tabular-nums text-[#7E22CE] dark:text-[#D8B4FE] whitespace-nowrap"
                      >
                        {formatRupiah(rs)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </CollapsibleContent>
        </div>
      </CollapsibleContent>
    </div>
  );

  return (
    <OperatingItemsEditor
      kicker="Langkah 4 dari 5 · Pengeluaran Rutin"
      title="4. Biaya Operasional"
      subtitle="Catat pengeluaran rutin usaha (gaji, bahan baku, sewa, listrik, pemasaran) beserta perkiraan kenaikannya per tahun."
      theme="violet"
      itemNoun="Biaya Operasional"
      defaultNewName="Biaya Operasional"
      emptyTitle="Belum ada biaya operasional"
      emptyDescription="Tambahkan pengeluaran rutin seperti Gaji, Bahan Baku, Sewa, Listrik, atau Pemasaran agar perhitungan laba dan pajak akurat."
      addButtonLabel="Tambah Biaya Operasional"
      items={opex}
      duration={duration}
      baseYear={baseYear}
      errors={errors}
      onChange={onChange}
      additionalYearlyCosts={enableRevenueSharing ? revenueSharingYearly : undefined}
      additionalCostLabel={
        enableRevenueSharing
          ? `Bagi Hasil (${formatPercent(revenueSharingRate, 1)})`
          : undefined
      }
      middleSection={revenueSharingCard}
      unitPriceLabel="Biaya Satuan (Rp)"
      unitPlaceholder="kg, kWh, orang, jam, unit"
      usdToIdrRate={usdToIdrRate}
      exchangeRates={exchangeRates}
    />
  );
};
