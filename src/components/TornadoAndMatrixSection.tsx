import React, { useMemo, useState } from 'react';
import { BarChart2, Grid3X3, Image as ImageIcon } from 'lucide-react';
import type { CurrencyCode, FeasibilityResult, ProjectState } from '../types/feasibility';
import type { VisualAssetId } from '../utils/visualAssetSvgBuilder';
import { normalizeCurrencyCode } from '../utils/currencies';
import {
  computeSensitivityMatrix2D,
  computeTornadoAnalysis,
  type MatrixMode,
} from '../utils/advancedAnalysis';
import { formatDisplayCurrency, formatPercent } from '../utils/formatters';
import { InfoTooltip } from './InfoTooltip';
import { AutoScrollText } from './AutoScrollText';
import { motion } from 'motion/react';
import { IOS_SPRING, PROMOTION_EASE } from './MotionPrimitives';
import { ExplainSectionButton } from './ExplainSectionButton';
import {
  buildMatrixExplainRequest,
  buildTornadoExplainRequest,
  type AiSectionExplainRequest,
} from '../utils/aiSectionExplain';

interface TornadoAndMatrixSectionProps {
  state: ProjectState;
  result: FeasibilityResult;
  onOpenVisualAssets?: (assetId?: VisualAssetId) => void;
  onExplainSection?: (req: AiSectionExplainRequest) => void;
}

const DELTA_PRESETS = [10, 20, 30] as const;

export const TornadoAndMatrixSection: React.FC<TornadoAndMatrixSectionProps> = ({
  state,
  result,
  onOpenVisualAssets,
  onExplainSection,
}) => {
  const [tornadoDeltaPct, setTornadoDeltaPct] = useState<number>(20);
  const [matrixMode, setMatrixMode] = useState<MatrixMode>('revenue_vs_opex');
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (amountInIdr: number, options?: { compact?: boolean }) =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, options);

  const tornadoDrivers = useMemo(
    () => computeTornadoAnalysis(state, tornadoDeltaPct, result).slice(0, 8),
    [state, tornadoDeltaPct, result],
  );

  const maxAbsDelta = useMemo(() => {
    let maxVal = 1;
    for (const d of tornadoDrivers) {
      maxVal = Math.max(maxVal, Math.abs(d.lowDelta), Math.abs(d.highDelta));
    }
    return maxVal;
  }, [tornadoDrivers]);

  const matrix = useMemo(
    () => computeSensitivityMatrix2D(state, matrixMode),
    [state, matrixMode],
  );

  return (
    <section
      id="analisa-tornado-matriks"
      data-testid="tornado-and-matrix-section"
      className="ios-surface p-5 sm:p-6 space-y-6 transition-colors"
    >
      {/* Part 1: Tornado Diagram */}
      <div className="space-y-4">
        <div className="space-y-3 border-b border-black/[0.06] dark:border-white/[0.08] pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#F59E0B] to-[#EA580C] text-white flex items-center justify-center shrink-0 shadow-xs">
                <BarChart2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white flex items-center">
                  Diagram Tornado (Peringkat Sensitivitas Faktor)
                  <InfoTooltip
                    term="Diagram Tornado"
                    description="Mengurutkan komponen pendapatan, biaya operasional, CapEx, dan WACC dari yang paling besar hingga paling kecil pengaruhnya terhadap NPV ketika berubah ±10% hingga ±30%."
                  />
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Menunjukkan faktor mana yang paling sensitif menggeser NPV dasar ({fmtMoney(result.npv)}).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              {onExplainSection && (
                <ExplainSectionButton
                  title="Jelaskan Diagram Tornado ini dengan AI"
                  testId="explain-tornado"
                  onClick={() =>
                    onExplainSection(
                      buildTornadoExplainRequest(state, result, tornadoDeltaPct, tornadoDrivers),
                    )
                  }
                />
              )}
              {onOpenVisualAssets && (
                <button
                  type="button"
                  onClick={() => onOpenVisualAssets('tornado_sensitivity')}
                  title="Ekspor Diagram Tornado ke PNG atau SVG"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.96] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>PNG/SVG</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Rentang Simulasi Deviasi:
            </span>
            <div className="inline-flex items-center gap-1 p-1 rounded-[11px] ios-glass-nav max-w-full overflow-x-auto no-scrollbar">
              {DELTA_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTornadoDeltaPct(pct)}
                  className={`relative px-3 py-1.5 rounded-[8px] text-xs tabular-nums font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tornadoDeltaPct === pct
                      ? 'text-[#1C1C1E] dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                  }`}
                >
                  {tornadoDeltaPct === pct && (
                    <motion.span
                      layoutId="tornado-delta-pill"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                    />
                  )}
                  <span className="relative z-10">±{pct}%</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {tornadoDrivers.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
            Belum ada variasi komponen bernilai positif untuk menampilkan Diagram Tornado.
          </p>
        ) : (
          <div className="space-y-3" data-testid="tornado-bars-list">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#FF3B30] dark:bg-[#FF453A]" />
                  <span>Dampak Negatif (NPV Turun)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#34C759] dark:bg-[#30D158]" />
                  <span>Dampak Positif (NPV Naik)</span>
                </span>
              </div>
              <span className="tabular-nums">
                Garis tengah = NPV Dasar ({fmtMoney(result.npv, { compact: true })})
              </span>
            </div>

            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
              {tornadoDrivers.map((driver, index) => {
                const leftPct = Math.min(100, (Math.abs(driver.lowDelta) / maxAbsDelta) * 100);
                const rightPct = Math.min(100, (Math.abs(driver.highDelta) / maxAbsDelta) * 100);

                return (
                  <div
                    key={driver.id}
                    className="py-2.5 px-2 -mx-2 rounded-[12px] hover:bg-[#007AFF]/[0.04] dark:hover:bg-white/[0.045] transition-colors grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-center group"
                  >
                    <div className="md:col-span-4 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <AutoScrollText className="text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-slate-100 flex-1">
                          {index + 1}. {driver.label}
                        </AutoScrollText>
                        <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                          Rentang {fmtMoney(driver.spread, { compact: true })}
                        </span>
                      </div>
                    </div>

                    <div className="md:col-span-8 flex items-center gap-2">
                      <span className="w-20 sm:w-24 text-right text-xs tabular-nums text-[#C81E1E] dark:text-[#FF6961] shrink-0">
                        {fmtMoney(driver.lowNpv, { compact: true })}
                      </span>

                      <div className="flex-1 grid grid-cols-2 items-center h-6 bg-black/[0.06] dark:bg-white/[0.08] rounded-lg overflow-hidden relative">
                        {/* Left half: Downside bar anchored to center */}
                        <div className="h-full flex justify-end items-center pr-px">
                          <motion.div
                            className="w-full h-4 rounded-l-md bg-[#FF3B30]/85 dark:bg-[#FF453A]/85"
                            style={{ transformOrigin: 'right', willChange: 'transform' }}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.min(1, Math.max(0, leftPct / 100)) }}
                            transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                            title={`NPV Terendah: ${fmtMoney(driver.lowNpv)}`}
                          />
                        </div>
                        {/* Center baseline marker */}
                        <div
                          aria-hidden="true"
                          className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400 dark:bg-slate-500 z-10"
                        />
                        {/* Right half: Upside bar anchored to center */}
                        <div className="h-full flex justify-start items-center pl-px">
                          <motion.div
                            className="w-full h-4 rounded-r-md bg-[#34C759]/85 dark:bg-[#30D158]/85"
                            style={{ transformOrigin: 'left', willChange: 'transform' }}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.min(1, Math.max(0, rightPct / 100)) }}
                            transition={{ duration: 0.34, ease: PROMOTION_EASE }}
                            title={`NPV Tertinggi: ${fmtMoney(driver.highNpv)}`}
                          />
                        </div>
                      </div>

                      <span className="w-20 sm:w-24 text-left text-xs tabular-nums text-[#15803D] dark:text-[#30D158] shrink-0">
                        {fmtMoney(driver.highNpv, { compact: true })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-black/[0.06] dark:border-white/[0.08]" />

      {/* Part 2: 2D Sensitivity Matrix Heatmap */}
      <div className="space-y-4">
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#10B981] to-[#059669] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Grid3X3 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#1C1C1E] dark:text-white flex items-center">
                  Matriks Sensitivitas 2D (Peta Zona Kelayakan)
                  <InfoTooltip
                    term="Matriks Sensitivitas 2D"
                    description="Memetakan kombinasi dua variabel risiko secara bersamaan agar Anda langsung melihat batas aman hijau (Layak) vs zona merah (NPV negatif)."
                  />
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Menampilkan nilai NPV &amp; IRR di setiap kombinasi skenario. Sel bertanda biru adalah asumsi dasar Anda.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              {onExplainSection && (
                <ExplainSectionButton
                  title="Jelaskan Matriks Sensitivitas 2D ini dengan AI"
                  testId="explain-matrix"
                  onClick={() =>
                    onExplainSection(buildMatrixExplainRequest(state, matrixMode, matrix))
                  }
                />
              )}
              {onOpenVisualAssets && (
                <button
                  type="button"
                  onClick={() => onOpenVisualAssets('sensitivity_matrix')}
                  title="Ekspor Matriks Sensitivitas 2D ke PNG atau SVG"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-[0.96] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>PNG/SVG</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center">
            <div className="inline-flex items-center gap-1 p-1 rounded-[11px] ios-glass-nav max-w-full overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setMatrixMode('revenue_vs_opex')}
                className={`relative px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  matrixMode === 'revenue_vs_opex'
                    ? 'text-[#1C1C1E] dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                }`}
              >
                {matrixMode === 'revenue_vs_opex' && (
                  <motion.span
                    layoutId="matrix-mode-pill"
                    transition={IOS_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                  />
                )}
                <span className="relative z-10">Pendapatan × Biaya Ops</span>
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('revenue_vs_wacc')}
                className={`relative px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  matrixMode === 'revenue_vs_wacc'
                    ? 'text-[#1C1C1E] dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                }`}
              >
                {matrixMode === 'revenue_vs_wacc' && (
                  <motion.span
                    layoutId="matrix-mode-pill"
                    transition={IOS_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[8px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-xs"
                  />
                )}
                <span className="relative z-10">Pendapatan × WACC</span>
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.1] rounded-2xl">
          <table
            className="w-full border-collapse text-xs"
            data-testid="sensitivity-matrix-table"
          >
            <thead>
              <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.1]">
                <th className="sticky left-0 z-10 bg-white/82 dark:bg-[#161B28]/84 backdrop-blur-md py-2.5 px-2 sm:px-3 text-left font-semibold text-slate-600 dark:text-slate-300 border-r border-black/[0.06] dark:border-white/[0.1]">
                  <div className="w-[82px] sm:w-auto sm:min-w-[140px] whitespace-normal sm:whitespace-nowrap leading-snug">
                    {matrix.rowLabel} ↓ / {matrix.colLabel} →
                  </div>
                </th>
                {matrix.colValues.map((colVal, cIdx) => (
                  <th
                    key={cIdx}
                    className="py-2.5 px-2 sm:px-3 text-center tabular-nums font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap min-w-[96px] sm:min-w-[110px]"
                  >
                    {matrix.mode === 'revenue_vs_opex'
                      ? `OpEx ${colVal > 0 ? `+${colVal}%` : `${colVal}%`}`
                      : `WACC ${colVal.toFixed(1)}%`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {matrix.cells.map((rowCells, rIdx) => {
                const revDelta = matrix.rowValues[rIdx];
                return (
                  <tr key={rIdx}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 py-2.5 px-2 sm:px-3 text-left tabular-nums font-semibold text-slate-700 dark:text-slate-200 bg-white/82 dark:bg-[#161B28]/84 backdrop-blur-md border-r border-black/[0.06] dark:border-white/[0.1]"
                    >
                      <div className="w-[82px] sm:w-auto whitespace-normal sm:whitespace-nowrap leading-snug">
                        Rev {revDelta > 0 ? `+${revDelta}%` : `${revDelta}%`}
                      </div>
                    </th>
                    {rowCells.map((cell, cIdx) => {
                      const bgClass = cell.isBaseCase
                        ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 ring-2 ring-inset ring-[#007AFF] dark:ring-[#64D2FF]'
                        : cell.overallFeasible
                          ? 'bg-[#34C759]/12 dark:bg-[#30D158]/16'
                          : cell.npv > 0
                            ? 'bg-[#FF9500]/14 dark:bg-[#FF9F0A]/18'
                            : 'bg-[#FF3B30]/12 dark:bg-[#FF453A]/18';

                      const textClass = cell.overallFeasible
                        ? 'text-[#15803D] dark:text-[#30D158]'
                        : cell.npv > 0
                          ? 'text-[#B45309] dark:text-[#FBBF24]'
                          : 'text-[#C81E1E] dark:text-[#FF6961]';

                      return (
                        <td
                          key={cIdx}
                          className={`relative py-2.5 px-2.5 text-center border-l border-black/[0.04] dark:border-white/[0.06] transition-transform duration-150 hover:scale-[1.03] hover:z-10 hover:shadow-[0_6px_16px_rgba(15,23,42,0.10)] dark:hover:shadow-[0_6px_16px_rgba(0,0,0,0.45)] hover:ring-2 hover:ring-inset hover:ring-[#007AFF]/50 dark:hover:ring-[#64D2FF]/50 ${bgClass}`}
                        >
                          <div className={`tabular-nums font-bold ${textClass}`}>
                            {cell.overallFeasible ? '✓ ' : '× '}
                            {fmtMoney(cell.npv, { compact: true })}
                          </div>
                          <div className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                            {cell.isBaseCase
                              ? 'Basis'
                              : cell.irr !== null
                                ? `IRR ${formatPercent(cell.irr, 1)}`
                                : 'IRR —'}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
