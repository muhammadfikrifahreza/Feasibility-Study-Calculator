import React from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import type {
  CurrencyCode,
  FeasibilityResult,
  ForeignCurrencyCode,
} from '../types/feasibility';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';

interface SummaryBarProps {
  result: FeasibilityResult;
  discountRate: number;
  projectName: string;
  displayCurrency?: CurrencyCode;
  usdToIdrRate?: number;
  exchangeRates?: Partial<Record<ForeignCurrencyCode, number>>;
}

export const SummaryBar: React.FC<SummaryBarProps> = ({
  result,
  discountRate,
  projectName,
  displayCurrency = 'IDR',
  usdToIdrRate,
  exchangeRates,
}) => {
  const rateSource = { usdToIdrRate, exchangeRates };
  return (
    <section
      aria-label="Ringkasan Indikator Kelayakan Real-Time"
      className="bg-white/95 dark:bg-[#121722]/95 backdrop-blur-xl border-b border-slate-900/[0.07] dark:border-white/[0.08] md:sticky md:top-0 md:z-30 print:hidden transition-colors"
    >
      <div className="max-w-[1360px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
        {/* Left: Verdict Badge & Active Project Context */}
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold whitespace-nowrap shrink-0 ${
              result.overallFeasible
                ? 'bg-[#ECFDF5] text-[#047857] dark:bg-[#059669]/20 dark:text-[#34D399]'
                : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#E11D48]/20 dark:text-[#FB7185]'
            }`}
          >
            {result.overallFeasible ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{result.overallFeasible ? 'Layak' : 'Tidak Layak'}</span>
          </span>

          <span className="h-3.5 w-px bg-slate-900/[0.1] dark:bg-white/[0.12] hidden sm:inline-block shrink-0" aria-hidden="true" />

          <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 truncate max-w-[180px] md:max-w-[260px] hidden sm:inline">
            {projectName.trim() || 'Proyek Tanpa Nama'}
          </span>
        </div>

        {/* Right: Compact Real-Time KPI Strip */}
        <div className="flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar">
          {/* 1. NPV */}
          <div
            data-testid="kpi-npv"
            className="flex items-baseline gap-1.5 whitespace-nowrap shrink-0"
            title={`Net Present Value: ${formatDisplayCurrency(result.npv, displayCurrency, rateSource)} (Layak jika > 0)`}
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center">
              NPV
              <InfoTooltip
                term="Net Present Value (NPV)"
                description="Selisih nilai sekarang arus kas masuk bersih terhadap investasi awal. Layak jika > Rp 0."
              />
            </span>
            <span
              className={`text-xs sm:text-sm font-bold font-kpi tabular-nums ${
                result.isNpvFeasible
                  ? 'text-[#047857] dark:text-[#34D399]'
                  : 'text-[#BE123C] dark:text-[#FB7185]'
              }`}
            >
              {formatDisplayCurrency(result.npv, displayCurrency, rateSource, { compact: true })}
            </span>
          </div>

          <span className="h-3.5 w-px bg-slate-900/[0.09] dark:bg-white/[0.12] shrink-0" aria-hidden="true" />

          {/* 2. IRR */}
          <div
            data-testid="kpi-irr"
            className="flex items-baseline gap-1.5 whitespace-nowrap shrink-0"
            title={`Internal Rate of Return (Target WACC ${formatPercent(discountRate, 1)})`}
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center">
              IRR
              <InfoTooltip
                term="Internal Rate of Return (IRR)"
                description={`Tingkat imbal hasil tahunan proyek. Layak jika lebih besar dari target pengembalian / WACC (${formatPercent(discountRate, 1)}).`}
              />
            </span>
            <span
              className={`text-xs sm:text-sm font-bold font-kpi tabular-nums ${
                result.isIrrFeasible
                  ? 'text-[#047857] dark:text-[#34D399]'
                  : 'text-[#BE123C] dark:text-[#FB7185]'
              }`}
            >
              {result.irr.value !== null ? formatPercent(result.irr.value, 1) : '—'}
            </span>
          </div>

          <span className="h-3.5 w-px bg-slate-900/[0.09] dark:bg-white/[0.12] shrink-0" aria-hidden="true" />

          {/* 3. Payback Period */}
          <div
            data-testid="kpi-payback"
            className="flex items-baseline gap-1.5 whitespace-nowrap shrink-0"
            title={`Balik Modal Terdiskonto: ${result.discountedPayback.formatted}`}
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center">
              Balik Modal
              <InfoTooltip
                term="Payback Period (Balik Modal)"
                description={`Waktu hingga modal investasi awal kembali. Terdiskonto: ${result.discountedPayback.formatted}.`}
              />
            </span>
            <span
              className={`text-xs sm:text-sm font-bold font-kpi tabular-nums ${
                result.isPaybackFeasible
                  ? 'text-[#047857] dark:text-[#34D399]'
                  : 'text-[#BE123C] dark:text-[#FB7185]'
              }`}
            >
              {result.simplePayback.formatted}
            </span>
          </div>

          <span className="h-3.5 w-px bg-slate-900/[0.09] dark:bg-white/[0.12] shrink-0 hidden sm:inline-block" aria-hidden="true" />

          {/* 4. Profitability Index */}
          <div
            data-testid="kpi-pi"
            className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap shrink-0"
            title="Profitability Index (Layak jika > 1,00x)"
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center">
              PI
              <InfoTooltip
                term="Profitability Index (PI)"
                description="Rasio nilai sekarang arus kas masuk terhadap investasi. Layak jika > 1,00x."
              />
            </span>
            <span
              className={`text-xs sm:text-sm font-bold font-kpi tabular-nums ${
                result.isPiFeasible
                  ? 'text-[#047857] dark:text-[#34D399]'
                  : 'text-[#BE123C] dark:text-[#FB7185]'
              }`}
            >
              {formatIndex(result.pi)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
