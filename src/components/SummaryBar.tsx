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
import { AnimatePresence, motion } from 'motion/react';
import { InfoTooltip } from './InfoTooltip';
import { AutoScrollText } from './AutoScrollText';
import { AnimatedNumber, PROMOTION_EASE } from './MotionPrimitives';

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
      className="ios-glass-bar border-b sticky top-0 z-30 print:hidden transition-colors"
    >
      <div className="w-full px-3 sm:px-5 lg:px-6 py-1.5 sm:py-2 flex items-center justify-between gap-x-3 sm:gap-x-5">
        {/* Left: Status & Active Project Context */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={result.overallFeasible ? 'feasible' : 'not-feasible'}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ duration: 0.14, ease: PROMOTION_EASE }}
              className={`inline-flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 ${
                result.overallFeasible
                  ? 'text-[#15803D] dark:text-[#30D158]'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              {result.overallFeasible ? (
                <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#34C759] dark:text-[#30D158] shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0" aria-hidden="true" />
              )}
              <span>{result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</span>
            </motion.span>
          </AnimatePresence>

          <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <div className="hidden sm:block max-w-[180px] md:max-w-[260px] min-w-0">
            <AutoScrollText className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
              {projectName.trim() || 'Proyek Tanpa Nama'}
            </AutoScrollText>
          </div>
        </div>

        {/* Right: Compact Real-Time KPI Strip */}
        <div className="flex items-center gap-2.5 sm:gap-5 md:gap-6 overflow-x-auto no-scrollbar min-w-0">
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
                  ? 'text-[#15803D] dark:text-[#30D158]'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              <AnimatedNumber
                value={result.npv}
                format={(v) => formatDisplayCurrency(v, displayCurrency, rateSource, { compact: true })}
              />
            </span>
          </div>

          <span className="h-3.5 w-px bg-black/[0.08] dark:bg-white/[0.12] shrink-0" aria-hidden="true" />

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
                  ? 'text-[#15803D] dark:text-[#30D158]'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              <AnimatedNumber value={result.irr.value} format={(v) => formatPercent(v, 1)} />
            </span>
          </div>

          <span className="h-3.5 w-px bg-black/[0.08] dark:bg-white/[0.12] shrink-0" aria-hidden="true" />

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
                  ? 'text-[#15803D] dark:text-[#30D158]'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              {result.simplePayback.formatted}
            </span>
          </div>

          <span className="h-3.5 w-px bg-black/[0.08] dark:bg-white/[0.12] shrink-0 hidden sm:inline-block" aria-hidden="true" />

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
                  ? 'text-[#15803D] dark:text-[#30D158]'
                  : 'text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              <AnimatedNumber value={result.pi} format={(v) => formatIndex(v)} />
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
