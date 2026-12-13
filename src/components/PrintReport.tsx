import React from 'react';
import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
  ScenarioComparisonItem,
} from '../types/feasibility';
import { CURRENCY_META, normalizeCurrencyCode } from '../utils/currencies';
import { computeBreakEvenAndSwitching, type SwitchingValueItem } from '../utils/advancedAnalysis';
import { calculateScenarioComparison } from '../utils/feasibilityEngine';
import { computeAnnualFinancialRatios } from '../utils/financialRatios';
import { formatDisplayCurrency, formatIndex, formatPercent } from '../utils/formatters';

interface PrintReportProps {
  state: ProjectState;
  result: FeasibilityResult;
  scenarios?: ScenarioComparisonItem[];
}

function formatPrintSwitchingVal(
  key: SwitchingValueItem['key'],
  entry: Pick<SwitchingValueItem['criteria']['npv'], 'status' | 'deltaPct' | 'thresholdValuePct'>,
): string {
  if (entry.status === 'not_applicable') return 'N/A';
  if (entry.status === 'never_feasible') return 'Di luar uji';
  if (entry.status === 'always_feasible') {
    if (key === 'revenue') return '-100%';
    if (key === 'wacc') return '> 300%';
    return '> +400%';
  }
  if (key === 'wacc' && entry.thresholdValuePct !== null) {
    return `Maks ${entry.thresholdValuePct.toFixed(1).replace('.', ',')}%`;
  }
  if (entry.deltaPct !== null) {
    const absText = Math.abs(entry.deltaPct).toFixed(1).replace('.', ',');
    return entry.deltaPct >= 0 ? `+${absText}%` : `-${absText}%`;
  }
  return '—';
}

export const PrintReport: React.FC<PrintReportProps> = ({ state, result, scenarios }) => {
  const effectiveScenarios = scenarios ?? calculateScenarioComparison(state);
  const ratioReport = computeAnnualFinancialRatios(state, result);
  const bepReport = computeBreakEvenAndSwitching(state, result);
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(state.general.displayCurrency);
  const fmtMoney = (amountInIdr: number) =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general);
  const fmtRatio = (val: number | null) =>
    val !== null && Number.isFinite(val) ? formatPercent(val, 1) : '—';
  const notes = state.notes;
  const hasNotes = Boolean(
    notes &&
      (notes.businessAssumptions.trim() ||
        notes.targetMarket.trim() ||
        notes.risks.length > 0),
  );
  const itemAssumptionNotes = [
    ...state.revenues
      .filter((item) => item.assumptionNote?.trim())
      .map((item, idx) => ({
        category: 'Pendapatan',
        name: item.name.trim() || `Pendapatan #${idx + 1}`,
        note: item.assumptionNote!.trim(),
      })),
    ...state.investments
      .filter((item) => item.assumptionNote?.trim())
      .map((item, idx) => ({
        category: 'Investasi',
        name: item.name.trim() || `Investasi #${idx + 1}`,
        note: item.assumptionNote!.trim(),
      })),
    ...state.opex
      .filter((item) => item.assumptionNote?.trim())
      .map((item, idx) => ({
        category: 'Biaya Ops',
        name: item.name.trim() || `Biaya Ops #${idx + 1}`,
        note: item.assumptionNote!.trim(),
      })),
  ];

  return (
    <div className="hidden print:block p-2 text-slate-900 text-xs space-y-4">
      <div className="border-b border-slate-300 pb-3 flex justify-between items-end">
        <div>
          <p className="text-[11px] text-slate-500">Laporan Ringkas Studi Kelayakan Bisnis</p>
          <h1 className="text-xl font-bold text-slate-900">{state.general.projectName}</h1>
        </div>
        <div className="text-right">
          <p className="font-bold text-sm">
            Status: {result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}
          </p>
          <p className="text-[11px] text-slate-500">
            Periode {state.general.baseYear}–{state.general.baseYear + state.general.duration} (
            {state.general.duration} tahun) · WACC {formatPercent(state.general.discountRate, 1)} · Pajak{' '}
            {formatPercent(state.general.taxRate, 1)} · Mata Uang: {CURRENCY_META[displayCurrency].code}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        <div className="border border-slate-300 rounded p-2">
          <div className="text-[10px] text-slate-500">NPV</div>
          <div className="text-sm font-bold font-kpi">{fmtMoney(result.npv)}</div>
          <div className="text-[10px]">{result.isNpvFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</div>
        </div>
        <div className="border border-slate-300 rounded p-2">
          <div className="text-[10px] text-slate-500">IRR</div>
          <div className="text-sm font-bold font-kpi">
            {result.irr.value !== null ? formatPercent(result.irr.value) : 'Tidak ditemukan'}
          </div>
          <div className="text-[10px]">{result.isIrrFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</div>
        </div>
        <div className="border border-slate-300 rounded p-2">
          <div className="text-[10px] text-slate-500">Payback Period</div>
          <div className="text-sm font-bold font-kpi">
            {result.simplePayback.formatted}
          </div>
          <div className="text-[10px]">
            Terdiskonto: {result.discountedPayback.formatted}
          </div>
        </div>
        <div className="border border-slate-300 rounded p-2">
          <div className="text-[10px] text-slate-500">Profitability Index</div>
          <div className="text-sm font-bold font-kpi">{formatIndex(result.pi)}</div>
          <div className="text-[10px]">{result.isPiFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</div>
        </div>
      </div>

      <p className="leading-relaxed border border-slate-200 rounded p-2.5 bg-slate-50 text-justify">
        {result.conclusion}
      </p>

      {/* Perbandingan Skenario */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-1.5">
          Perbandingan Skenario (Pesimis · Moderat · Optimis)
        </h2>
        <table className="w-full border-collapse text-[10px] border border-slate-200">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100">
              <th className="py-1 px-2 text-left">Skenario</th>
              <th className="py-1 px-2 text-right">Asumsi</th>
              <th className="py-1 px-2 text-right">NPV</th>
              <th className="py-1 px-2 text-right">IRR</th>
              <th className="py-1 px-2 text-right">Payback</th>
              <th className="py-1 px-2 text-right">PI</th>
              <th className="py-1 px-2 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {effectiveScenarios.map(({ config, result: sRes }) => (
              <tr key={config.key}>
                <td className="py-1 px-2 font-semibold">{config.label}</td>
                <td className="py-1 px-2 text-right tabular-nums">
                  Pend {config.revenueDeltaPct >= 0 ? `+${config.revenueDeltaPct}%` : `${config.revenueDeltaPct}%`} · Biaya {config.opexDeltaPct >= 0 ? `+${config.opexDeltaPct}%` : `${config.opexDeltaPct}%`}
                </td>
                <td className="py-1 px-2 text-right tabular-nums">{fmtMoney(sRes.npv)}</td>
                <td className="py-1 px-2 text-right tabular-nums">
                  {sRes.irr.value !== null ? formatPercent(sRes.irr.value) : '—'}
                </td>
                <td className="py-1 px-2 text-right tabular-nums">{sRes.simplePayback.formatted}</td>
                <td className="py-1 px-2 text-right tabular-nums">{formatIndex(sRes.pi)}</td>
                <td className="py-1 px-2 text-center font-semibold">
                  {sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Batas Aman Kelayakan (Switching Value: NPV) */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-1.5">
          Batas Aman Kelayakan (Switching Value: NPV)
        </h2>
        <table className="w-full border-collapse text-[10px] border border-slate-200">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100">
              <th className="py-1 px-2 text-left">Variabel</th>
              <th className="py-1 px-2 text-right">Basis</th>
              <th className="py-1 px-2 text-right">Batas Aman (NPV = 0)</th>
              <th className="py-1 px-2 text-left">Interpretasi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {bepReport.switchingValues.map((sw) => (
              <tr key={sw.key}>
                <td className="py-1 px-2 font-semibold">{sw.label}</td>
                <td className="py-1 px-2 text-right tabular-nums">{sw.baselineDisplay}</td>
                <td className="py-1 px-2 text-right tabular-nums font-semibold">
                  {formatPrintSwitchingVal(sw.key, sw.criteria.npv)}
                </td>
                <td className="py-1 px-2 text-slate-700 text-justify">{sw.criteria.npv.interpretation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Catatan Asumsi & Profil Risiko */}
      {hasNotes && notes && (
        <div className="space-y-2 border border-slate-200 rounded p-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Catatan Asumsi Bisnis & Profil Risiko
          </h2>
          <div className="grid grid-cols-2 gap-3 text-[10px]">
            {notes.businessAssumptions.trim() && (
              <div>
                <div className="font-semibold text-slate-700 mb-0.5">Asumsi Utama Bisnis:</div>
                <p className="text-slate-700 leading-relaxed text-justify">{notes.businessAssumptions}</p>
              </div>
            )}
            {notes.targetMarket.trim() && (
              <div>
                <div className="font-semibold text-slate-700 mb-0.5">Target Pasar & Strategi:</div>
                <p className="text-slate-700 leading-relaxed text-justify">{notes.targetMarket}</p>
              </div>
            )}
          </div>
          {notes.risks.length > 0 && (
            <table className="w-full border-collapse text-[10px] border border-slate-200 mt-1.5">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200">
                  <th className="py-1 px-2 text-left">Risiko</th>
                  <th className="py-1 px-2 text-center w-20">Dampak</th>
                  <th className="py-1 px-2 text-left">Mitigasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {notes.risks.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1 px-2">{r.risk || '—'}</td>
                    <td className="py-1 px-2 text-center font-semibold">{r.level}</td>
                    <td className="py-1 px-2 text-justify">{r.mitigation || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Catatan Sumber Asumsi per Item */}
      {itemAssumptionNotes.length > 0 && (
        <div className="space-y-1.5 border border-slate-200 rounded p-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Catatan Sumber Asumsi per Item
          </h2>
          <table className="w-full border-collapse text-[10px] border border-slate-200">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200">
                <th className="py-1 px-2 text-left w-24">Kategori</th>
                <th className="py-1 px-2 text-left w-52">Nama Item</th>
                <th className="py-1 px-2 text-left">Sumber / Basis Asumsi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {itemAssumptionNotes.map((entry, idx) => (
                <tr key={`${entry.category}-${idx}`}>
                  <td className="py-1 px-2 font-semibold text-slate-600">{entry.category}</td>
                  <td className="py-1 px-2 font-medium">{entry.name}</td>
                  <td className="py-1 px-2 text-slate-700">{entry.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Rasio Keuangan Tahunan */}
      {ratioReport.yearlyRatios.length > 0 && (
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-1.5">
            Rasio Keuangan Tahunan (Rata-rata EBITDA Margin: {fmtRatio(ratioReport.summary.avgEbitdaMarginPct)} · Net Margin: {fmtRatio(ratioReport.summary.avgNetMarginPct)} · BOPO: {fmtRatio(ratioReport.summary.avgOperatingRatioPct)} · ROIC: {fmtRatio(ratioReport.summary.avgRoicPct)})
          </h2>
          <table className="w-full border-collapse text-[10px] border border-slate-200">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-100">
                <th className="py-1 px-2 text-left">Rasio</th>
                {ratioReport.yearlyRatios.map((r) => (
                  <th key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    Thn {r.yearIndex}
                  </th>
                ))}
                <th className="py-1 px-1.5 text-right tabular-nums">Rata-rata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="py-1 px-2 font-medium">EBITDA Margin</td>
                {ratioReport.yearlyRatios.map((r) => (
                  <td key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    {fmtRatio(r.ebitdaMarginPct)}
                  </td>
                ))}
                <td className="py-1 px-1.5 text-right tabular-nums font-semibold">
                  {fmtRatio(ratioReport.summary.avgEbitdaMarginPct)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2 font-medium">Net Profit Margin</td>
                {ratioReport.yearlyRatios.map((r) => (
                  <td key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    {fmtRatio(r.netMarginPct)}
                  </td>
                ))}
                <td className="py-1 px-1.5 text-right tabular-nums font-semibold">
                  {fmtRatio(ratioReport.summary.avgNetMarginPct)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2 font-medium">Rasio Biaya Ops (BOPO)</td>
                {ratioReport.yearlyRatios.map((r) => (
                  <td key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    {fmtRatio(r.operatingRatioPct)}
                  </td>
                ))}
                <td className="py-1 px-1.5 text-right tabular-nums font-semibold">
                  {fmtRatio(ratioReport.summary.avgOperatingRatioPct)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2 font-medium">ROA / ROIC</td>
                {ratioReport.yearlyRatios.map((r) => (
                  <td key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    {fmtRatio(r.roicPct)}
                  </td>
                ))}
                <td className="py-1 px-1.5 text-right tabular-nums font-semibold">
                  {fmtRatio(ratioReport.summary.avgRoicPct)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2 font-medium">Konversi Kas (OCF/EBITDA)</td>
                {ratioReport.yearlyRatios.map((r) => (
                  <td key={r.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                    {fmtRatio(r.cashConversionPct)}
                  </td>
                ))}
                <td className="py-1 px-1.5 text-right tabular-nums font-semibold">
                  {fmtRatio(ratioReport.summary.avgCashConversionPct)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Tabel Arus Kas */}
      <table className="w-full border-collapse text-[10px]">
        <thead>
          <tr className="border-b border-slate-300 bg-slate-100">
            <th className="py-1.5 px-2 text-left">Komponen</th>
            {result.cashFlows.map((cf) => (
              <th key={cf.yearIndex} className="py-1.5 px-1.5 text-right tabular-nums">
                Thn {cf.yearIndex}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          <tr>
            <td className="py-1 px-2 font-medium">Total Pendapatan</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.totalRevenue)}
              </td>
            ))}
          </tr>
          {state.general.enableRevenueSharing && (
            <tr>
              <td className="py-1 px-2">
                Biaya: Revenue Sharing ({formatPercent(state.general.revenueSharingRate ?? 0, 1)})
              </td>
              {result.cashFlows.map((cf) => (
                <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                  {fmtMoney(cf.revenueSharing)}
                </td>
              ))}
            </tr>
          )}
          <tr>
            <td className="py-1 px-2 font-medium">Total Biaya Operasional</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.totalOpex)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">EBITDA</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.ebitda)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">Penyusutan</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.depreciation)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">Pajak</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.tax)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">Investasi</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.investmentOutflow)}
              </td>
            ))}
          </tr>
          <tr className="font-bold bg-slate-50">
            <td className="py-1 px-2">Arus Kas Bersih</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.netCashFlow)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">Arus Kas Kumulatif</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.cumulativeCashFlow)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="py-1 px-2">PV Arus Kas</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.pvCashFlow)}
              </td>
            ))}
          </tr>
          <tr className="font-bold">
            <td className="py-1 px-2">PV Kumulatif</td>
            {result.cashFlows.map((cf) => (
              <td key={cf.yearIndex} className="py-1 px-1.5 text-right tabular-nums">
                {fmtMoney(cf.cumulativePv)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
};
