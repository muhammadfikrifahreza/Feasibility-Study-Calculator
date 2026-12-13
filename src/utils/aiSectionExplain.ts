import type {
  CurrencyCode,
  CustomChartConfig,
  FeasibilityResult,
  ProjectState,
  ScenarioComparisonItem,
  SensitivityResult,
} from '../types/feasibility';
import type {
  BreakEvenAndSwitchingReport,
  MatrixMode,
  SensitivityMatrix2D,
  TornadoDriverItem,
} from './advancedAnalysis';
import { buildCustomChartDataset } from './chartBuilderData';
import { normalizeCurrencyCode } from './currencies';
import { computeExecutiveMetrics } from './executiveMetrics';
import { computeAnnualFinancialRatios } from './financialRatios';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from './formatters';

export type AiExplainSectionKey =
  | 'kpi_overview'
  | 'overall_conclusion'
  | 'cashflow_curve'
  | 'revenue_opex_profit'
  | 'financial_ratios'
  | 'driver_breakdown'
  | 'sensitivity_simulator'
  | 'scenario_comparison'
  | 'tornado_diagram'
  | 'sensitivity_matrix'
  | 'bep_switching'
  | 'cashflow_table'
  | 'custom_chart'
  | 'general_params';

export interface AiSectionExplainRequest {
  id: string;
  sectionKey: AiExplainSectionKey;
  title: string;
  question: string;
  snapshot: string;
}

export function createExplainRequest(
  sectionKey: AiExplainSectionKey,
  title: string,
  question: string,
  snapshot: string,
): AiSectionExplainRequest {
  return {
    id: `${sectionKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sectionKey,
    title,
    question,
    snapshot,
  };
}

function makeMoneyFormatter(state: ProjectState) {
  const displayCurrency: CurrencyCode = normalizeCurrencyCode(
    state.general.displayCurrency,
  );
  return (amountInIdr: number, compact = false): string =>
    formatDisplayCurrency(amountInIdr, displayCurrency, state.general, { compact });
}

export function buildKpiOverviewExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const metrics = computeExecutiveMetrics(state, result);
  const irrSpread =
    metrics.irrSpreadPct !== null
      ? `${metrics.irrSpreadPct >= 0 ? '+' : ''}${formatPercent(metrics.irrSpreadPct, 2)} vs WACC`
      : 'IRR tidak terdefinisi';
  const snapshot = [
    'Bagian: 4 Kartu KPI Utama Kelayakan Investasi',
    `Status Keseluruhan: ${result.overallFeasible ? 'LAYAK' : 'BELUM LAYAK'} (${metrics.feasibleCriteriaCount}/4 kriteria terpenuhi)`,
    `1. NPV: ${fmt(result.npv)} (${result.isNpvFeasible ? 'Layak, > 0' : 'Belum layak, <= 0'}) | PV Masuk: ${fmt(result.pvOperatingInflow)} vs PV Investasi: ${fmt(result.pvInvestment)}`,
    `2. IRR: ${result.irr.value !== null ? formatPercent(result.irr.value, 2) : 'N/A'} vs WACC ${formatPercent(state.general.discountRate, 2)} (${irrSpread}) -> ${result.isIrrFeasible ? 'Layak' : 'Belum layak'}`,
    `3. Payback Period: Sederhana ${result.simplePayback.formatted} (${result.isPaybackFeasible ? 'tercapai dalam durasi' : 'belum tercapai'}) | Diskonto: ${result.discountedPayback.formatted}`,
    `4. Profitability Index (PI): ${result.pi !== null ? formatIndex(result.pi) : 'N/A'} -> ${result.isPiFeasible ? 'Layak (> 1,00x)' : 'Belum layak'}`,
  ].join('\n');

  return createExplainRequest(
    'kpi_overview',
    '4 KPI Utama (NPV, IRR, Payback, PI)',
    'Jelaskan arti keempat angka KPI utama (NPV, IRR, Payback Period, dan Profitability Index) pada proyek ini dalam bahasa sederhana serta apa implikasi keputusannya.',
    snapshot,
  );
}

export function buildOverallConclusionExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const metrics = computeExecutiveMetrics(state, result);
  const snapshot = [
    'Bagian: Kesimpulan Analisis Otomatis & Ringkasan Agregat',
    `Status: ${result.overallFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK'} (${metrics.feasibleCriteriaCount}/4 kriteria)`,
    `Kesimpulan Otomatis: ${result.conclusion}`,
    `Total Investasi Nominal: ${fmt(result.totalInvestmentNominal)}`,
    `Total Pendapatan (${state.general.duration} Thn): ${fmt(result.totalRevenueNominal)}`,
    `Total Biaya Operasional (${state.general.duration} Thn): ${fmt(result.totalOpexNominal)}`,
    `Total Laba Bersih Kumulatif: ${fmt(result.totalNetProfitNominal)}`,
    `NPV: ${fmt(result.npv)} | IRR: ${result.irr.value !== null ? formatPercent(result.irr.value, 2) : 'N/A'} | Payback: ${result.simplePayback.formatted} | PI: ${result.pi !== null ? formatIndex(result.pi) : 'N/A'}`,
  ].join('\n');

  return createExplainRequest(
    'overall_conclusion',
    'Kesimpulan Analisis Kelayakan',
    'Jelaskan kesimpulan kelayakan proyek ini secara ringkas: mengapa hasilnya demikian, apa kekuatan utamanya, dan apa hal paling kritis yang perlu diperhatikan.',
    snapshot,
  );
}

export function buildCashflowCurveExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const rows = result.cashFlows.map(
    (cf) =>
      `Thn ${cf.yearIndex} (${cf.calendarYear}): Net CF ${fmt(cf.netCashFlow, true)} | Kumulatif ${fmt(cf.cumulativeCashFlow, true)} | PV Kumulatif ${fmt(cf.cumulativePv, true)}`,
  );
  const minCum = result.cashFlows.reduce(
    (best, cf) => (cf.cumulativeCashFlow < best.cumulativeCashFlow ? cf : best),
    result.cashFlows[0],
  );
  const snapshot = [
    'Bagian: Grafik Kurva Pemulihan Modal & Arus Kas Kumulatif',
    `Simple Payback: ${result.simplePayback.formatted} | Discounted Payback: ${result.discountedPayback.formatted}`,
    minCum
      ? `Titik kas kumulatif terendah (kebutuhan kas puncak): Tahun ke-${minCum.yearIndex} sebesar ${fmt(minCum.cumulativeCashFlow)}`
      : '',
    `NPV Akhir (PV Kumulatif Tahun ${state.general.duration}): ${fmt(result.npv)}`,
    'Data Tahunan:',
    ...rows,
  ]
    .filter(Boolean)
    .join('\n');

  return createExplainRequest(
    'cashflow_curve',
    'Kurva Arus Kas Kumulatif & Payback',
    'Jelaskan grafik Kurva Arus Kas Kumulatif & Titik Payback ini: kapan modal kembali secara nominal maupun terdiskonto, kapan tekanan kas terbesar terjadi, dan apakah pemulihan modalnya sehat.',
    snapshot,
  );
}

export function buildRevenueOpexProfitExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const opRows = result.cashFlows
    .filter((cf) => cf.yearIndex >= 1)
    .map(
      (cf) =>
        `Thn ${cf.yearIndex} (${cf.calendarYear}): Pendapatan ${fmt(cf.totalRevenue, true)} | OpEx ${fmt(cf.totalOpex, true)} | Laba Bersih ${fmt(cf.netIncome, true)}`,
    );
  const snapshot = [
    'Bagian: Grafik Pendapatan vs Biaya Operasional & Laba Bersih Tahunan',
    `Total Pendapatan: ${fmt(result.totalRevenueNominal)} | Total OpEx: ${fmt(result.totalOpexNominal)} | Total Laba Bersih: ${fmt(result.totalNetProfitNominal)}`,
    'Rincian per Tahun:',
    ...opRows,
  ].join('\n');

  return createExplainRequest(
    'revenue_opex_profit',
    'Pendapatan vs Biaya & Laba Bersih',
    'Jelaskan tren grafik Pendapatan vs Biaya Operasional dan Laba Bersih per tahun: apakah margin laba membaik atau tertekan seiring waktu, dan apa artinya bagi efisiensi operasi?',
    snapshot,
  );
}

export function buildFinancialRatiosExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
  activeTab: 'margins' | 'returns' = 'margins',
): AiSectionExplainRequest {
  const report = computeAnnualFinancialRatios(state, result);
  const { summary } = report;
  const metrics = computeExecutiveMetrics(state, result);
  const yearlyLines = report.yearlyRatios.map(
    (r) =>
      `Thn ${r.yearIndex}: EBITDA Margin ${r.ebitdaMarginPct !== null ? formatPercent(r.ebitdaMarginPct, 1) : '—'} | Net Margin ${r.netMarginPct !== null ? formatPercent(r.netMarginPct, 1) : '—'} | BOPO ${r.operatingRatioPct !== null ? formatPercent(r.operatingRatioPct, 1) : '—'} | ROIC ${r.roicPct !== null ? formatPercent(r.roicPct, 1) : '—'}`,
  );
  const snapshot = [
    `Bagian: Rasio Keuangan Tahunan (Tab aktif: ${activeTab === 'margins' ? 'Margin & Efisiensi Biaya' : 'Imbal Hasil Modal & Aset'})`,
    `Rata-Rata EBITDA Margin: ${summary.avgEbitdaMarginPct !== null ? formatPercent(summary.avgEbitdaMarginPct, 1) : 'N/A'}`,
    `Rata-Rata EBIT Margin: ${summary.avgEbitMarginPct !== null ? formatPercent(summary.avgEbitMarginPct, 1) : 'N/A'}`,
    `Rata-Rata Net Profit Margin: ${summary.avgNetMarginPct !== null ? formatPercent(summary.avgNetMarginPct, 1) : 'N/A'}`,
    `Rata-Rata Rasio Biaya Ops (BOPO): ${summary.avgOperatingRatioPct !== null ? formatPercent(summary.avgOperatingRatioPct, 1) : 'N/A'}`,
    `Rata-Rata ROIC: ${summary.avgRoicPct !== null ? formatPercent(summary.avgRoicPct, 1) : 'N/A'} vs WACC ${formatPercent(state.general.discountRate, 1)} | Rata-Rata ROA: ${summary.avgRoaPct !== null ? formatPercent(summary.avgRoaPct, 1) : 'N/A'}`,
    `ROI Kumulatif: ${formatPercent(metrics.roiPct, 1)} | Cash Conversion: ${summary.avgCashConversionPct !== null ? formatPercent(summary.avgCashConversionPct, 1) : 'N/A'}`,
    ...yearlyLines,
  ].join('\n');

  return createExplainRequest(
    'financial_ratios',
    'Rasio Keuangan Tahunan',
    'Jelaskan arti rasio keuangan proyek ini (EBITDA Margin, Net Margin, BOPO, ROIC vs WACC, ROA): bagian mana yang sudah kuat dan rasio mana yang perlu diwaspadai.',
    snapshot,
  );
}

export function buildDriverBreakdownExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
  driverTab: 'revenue' | 'opex' | 'investment',
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const metrics = computeExecutiveMetrics(state, result);
  const items =
    driverTab === 'revenue'
      ? metrics.revenueDrivers
      : driverTab === 'opex'
        ? metrics.opexDrivers
        : metrics.investmentDrivers;
  const tabLabel =
    driverTab === 'revenue'
      ? 'Sumber Pendapatan'
      : driverTab === 'opex'
        ? 'Biaya Operasional (OpEx)'
        : 'Investasi Modal (CapEx)';
  const total = items.reduce((s, d) => s + d.amount, 0);

  const snapshot = [
    `Bagian: Struktur Penggerak Utama — Kategori ${tabLabel}`,
    `Total ${tabLabel}: ${fmt(total)} (${items.length} komponen)`,
    ...items.map(
      (item, idx) =>
        `${idx + 1}. ${item.name}: ${fmt(item.amount)} (${formatPercent(item.sharePct, 1)})`,
    ),
  ].join('\n');

  return createExplainRequest(
    'driver_breakdown',
    `Struktur Penggerak (${tabLabel})`,
    `Jelaskan struktur penggerak ${tabLabel.toLowerCase()} pada proyek ini: apakah terlalu bergantung pada satu pos tertentu dan bagaimana strategi pengelolaannya?`,
    snapshot,
  );
}

export function buildSensitivitySimExplainRequest(
  state: ProjectState,
  baseResult: FeasibilityResult,
  revenueDeltaPct: number,
  opexDeltaPct: number,
  simResult: SensitivityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const npvDelta = simResult.npv - baseResult.npv;
  const snapshot = [
    'Bagian: Simulasi Sensitivitas Interaktif (±30%)',
    `Setting Slider Aktif: Pendapatan ${revenueDeltaPct >= 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`} | Biaya Operasional ${opexDeltaPct >= 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`}`,
    `NPV Dasar (0%/0%): ${fmt(baseResult.npv)} -> NPV Skenario Aktif: ${fmt(simResult.npv)} (Selisih ${npvDelta >= 0 ? '+' : ''}${fmt(npvDelta)})`,
    `IRR Skenario Aktif: ${simResult.irr.value !== null ? formatPercent(simResult.irr.value, 2) : 'Tidak ditemukan'} vs WACC ${formatPercent(state.general.discountRate, 1)}`,
    `PI Skenario Aktif: ${simResult.pi !== null ? formatIndex(simResult.pi) : 'N/A'}`,
    `Status Skenario Aktif: ${simResult.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}`,
  ].join('\n');

  return createExplainRequest(
    'sensitivity_simulator',
    `Simulasi Sensitivitas (Rev ${revenueDeltaPct >= 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`}, OpEx ${opexDeltaPct >= 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`})`,
    revenueDeltaPct === 0 && opexDeltaPct === 0
      ? 'Jelaskan cara membaca panel Simulasi Sensitivitas ±30% ini pada posisi dasar (0%) dan kombinasi risiko apa yang paling penting diuji.'
      : `Jelaskan hasil simulasi sensitivitas saat ini (Pendapatan ${revenueDeltaPct >= 0 ? `+${revenueDeltaPct}%` : `${revenueDeltaPct}%`}, OpEx ${opexDeltaPct >= 0 ? `+${opexDeltaPct}%` : `${opexDeltaPct}%`}) terhadap perubahan NPV, IRR, dan status kelayakan proyek.`,
    snapshot,
  );
}

export function buildScenarioComparisonExplainRequest(
  state: ProjectState,
  comparisons: ScenarioComparisonItem[],
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const lines = comparisons.map(
    ({ config, result: sRes }) =>
      `- ${config.label} (Pendapatan ${config.revenueDeltaPct >= 0 ? '+' : ''}${config.revenueDeltaPct}%, OpEx ${config.opexDeltaPct >= 0 ? '+' : ''}${config.opexDeltaPct}%): NPV ${fmt(sRes.npv)}, IRR ${sRes.irr.value !== null ? formatPercent(sRes.irr.value, 2) : 'N/A'}, Payback ${sRes.simplePayback.formatted}, PI ${sRes.pi !== null ? formatIndex(sRes.pi) : 'N/A'}, Status ${sRes.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}`,
  );
  const snapshot = [
    'Bagian: Perbandingan 3 Skenario (Pesimis, Moderat, Optimis)',
    ...lines,
  ].join('\n');

  return createExplainRequest(
    'scenario_comparison',
    'Perbandingan 3 Skenario',
    'Jelaskan perbandingan skenario Pesimis, Moderat, dan Optimis pada proyek ini: apakah proyek tetap tahan banting di kondisi terburuk, dan apa artinya bagi pengambilan keputusan?',
    snapshot,
  );
}

export function buildTornadoExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
  deltaPct: number,
  drivers: TornadoDriverItem[],
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const lines = drivers.map(
    (d, i) =>
      `${i + 1}. ${d.label} (${d.category}): NPV terburuk ${fmt(d.lowNpv)} (${d.lowDelta >= 0 ? '+' : ''}${fmt(d.lowDelta)}) | NPV terbaik ${fmt(d.highNpv)} (${d.highDelta >= 0 ? '+' : ''}${fmt(d.highDelta)}) | Rentang Dampak ${fmt(d.spread)}`,
  );
  const snapshot = [
    `Bagian: Diagram Tornado (Peringkat Sensitivitas Faktor pada variasi ±${deltaPct}%)`,
    `NPV Dasar: ${fmt(result.npv)}`,
    ...(lines.length > 0 ? lines : ['Belum ada faktor bervariasi positif.']),
  ].join('\n');

  return createExplainRequest(
    'tornado_diagram',
    `Diagram Tornado (±${deltaPct}%)`,
    `Jelaskan Diagram Tornado (±${deltaPct}%) ini dalam bahasa sederhana: faktor mana yang paling sensitif mengguncang NPV dan tindakan pengendalian apa yang paling prioritas?`,
    snapshot,
  );
}

export function buildMatrixExplainRequest(
  state: ProjectState,
  matrixMode: MatrixMode,
  matrix: SensitivityMatrix2D,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  let feasibleCount = 0;
  let totalCount = 0;
  const gridLines: string[] = [];

  matrix.cells.forEach((rowCells, rIdx) => {
    const revDelta = matrix.rowValues[rIdx] ?? 0;
    const revLabel = `Rev ${revDelta > 0 ? `+${revDelta}%` : `${revDelta}%`}`;
    const formattedCells = rowCells.map((cell, cIdx) => {
      totalCount += 1;
      if (cell.overallFeasible) feasibleCount += 1;
      const colVal = matrix.colValues[cIdx] ?? 0;
      const colLabel =
        matrix.mode === 'revenue_vs_opex'
          ? `OpEx ${colVal > 0 ? `+${colVal}%` : `${colVal}%`}`
          : `WACC ${colVal.toFixed(1)}%`;
      return `${colLabel}: ${fmt(cell.npv, true)} (${cell.overallFeasible ? 'Layak' : 'Rugi'})`;
    });
    gridLines.push(`${revLabel} -> ${formattedCells.join(' | ')}`);
  });

  const snapshot = [
    `Bagian: Matriks Sensitivitas 2D (${matrixMode === 'revenue_vs_opex' ? 'Pendapatan × Biaya Operasional' : 'Pendapatan × WACC'})`,
    `Ringkasan Zona: ${feasibleCount} dari ${totalCount} kombinasi skenario masih berada di zona LAYAK`,
    ...gridLines,
  ].join('\n');

  return createExplainRequest(
    'sensitivity_matrix',
    `Matriks Sensitivitas 2D (${matrixMode === 'revenue_vs_opex' ? 'Pendapatan × OpEx' : 'Pendapatan × WACC'})`,
    'Jelaskan peta zona kelayakan pada Matriks Sensitivitas 2D ini: seberapa luas area aman proyek dan kombinasi risiko mana yang membuat proyek mulai masuk zona merah?',
    snapshot,
  );
}

export function buildBepExplainRequest(
  state: ProjectState,
  report: BreakEvenAndSwitchingReport,
  targetNpv: number,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const svLines = report.switchingValues.map(
    (sv) =>
      `- ${sv.label} (Basis: ${sv.baselineDisplay}): ${sv.criteria.npv.interpretation}`,
  );
  const unitLine = report.unitSummary
    ? `BEP Unit (${report.unitSummary.itemName}): Rencana Thn 1 = ${report.unitSummary.plannedYear1Volume.toLocaleString('id-ID')} ${report.unitSummary.unitLabel}/${report.unitSummary.frequencyLabel} | BEP Kas = ${report.unitSummary.bepEbitdaVolume !== null ? Math.ceil(report.unitSummary.bepEbitdaVolume).toLocaleString('id-ID') : 'N/A'} | BEP Akuntansi = ${report.unitSummary.bepEbitVolume !== null ? Math.ceil(report.unitSummary.bepEbitVolume).toLocaleString('id-ID') : 'N/A'}`
    : '';

  const snapshot = [
    `Bagian: Analisa Titik Impas (BEP) & Switching Value (Target Ambang NPV: ${fmt(targetNpv)})`,
    `Rata-Rata Pendapatan Rencana/Thn: ${fmt(report.avgProjectedRevenue)}`,
    `BEP Kas (EBITDA = 0): ${report.avgBepEbitdaRevenue !== null ? fmt(report.avgBepEbitdaRevenue) : 'N/A'}/thn | Margin of Safety: ${report.avgMarginOfSafetyEbitdaPct !== null ? formatPercent(report.avgMarginOfSafetyEbitdaPct, 1) : 'N/A'}`,
    `BEP Akuntansi (EBIT = 0): ${report.avgBepEbitRevenue !== null ? fmt(report.avgBepEbitRevenue) : 'N/A'}/thn | Margin of Safety: ${report.avgMarginOfSafetyEbitPct !== null ? formatPercent(report.avgMarginOfSafetyEbitPct, 1) : 'N/A'}`,
    unitLine,
    'Switching Values (Batas Toleransi Sebelum Gagal Target NPV):',
    ...svLines,
  ]
    .filter(Boolean)
    .join('\n');

  return createExplainRequest(
    'bep_switching',
    'Titik Impas (BEP) & Switching Value',
    'Jelaskan angka Titik Impas (BEP), Margin of Safety, dan batas aman (Switching Value) pada bagian ini: seberapa tebal bantalan pengaman bisnis ini dan variabel mana yang toleransinya paling tipis?',
    snapshot,
  );
}

export function buildCashflowTableExplainRequest(
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const rows = result.cashFlows.map(
    (cf) =>
      `Thn ${cf.yearIndex} (${cf.calendarYear}): Rev ${fmt(cf.totalRevenue, true)} | OpEx ${fmt(cf.totalOpex, true)} | EBITDA ${fmt(cf.ebitda, true)} | Pajak ${fmt(cf.tax, true)} | Laba ${fmt(cf.netIncome, true)} | CapEx ${fmt(cf.investmentOutflow, true)} | Net CF ${fmt(cf.netCashFlow, true)} | Kumulatif ${fmt(cf.cumulativeCashFlow, true)}`,
  );
  const snapshot = [
    'Bagian: Tabel Proyeksi Arus Kas Lengkap',
    `Total Investasi: ${fmt(result.totalInvestmentNominal)} | Total Pendapatan: ${fmt(result.totalRevenueNominal)} | Total Laba Bersih: ${fmt(result.totalNetProfitNominal)}`,
    `NPV: ${fmt(result.npv)} | Simple Payback: ${result.simplePayback.formatted} | Discounted Payback: ${result.discountedPayback.formatted}`,
    ...rows,
  ].join('\n');

  return createExplainRequest(
    'cashflow_table',
    'Tabel Proyeksi Arus Kas',
    'Jelaskan pola arus kas tahunan pada tabel ini: bagaimana transisi dari arus kas keluar di Tahun 0 menuju kas positif, serta pengaruh pajak, penyusutan, dan pengembalian modal kerja di tahun akhir.',
    snapshot,
  );
}

export function buildCustomChartExplainRequest(
  chart: CustomChartConfig,
  state: ProjectState,
  result: FeasibilityResult,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const dataset = buildCustomChartDataset(chart, state, result);
  const seriesSummary = dataset.series.map((s) => s.label).join(', ');

  let previewLines: string[];
  if (chart.chartType === 'donut' && dataset.donutData.length > 0) {
    const totalDonut = dataset.donutData.reduce((acc, item) => acc + item.value, 0);
    previewLines = dataset.donutData.map((entry) => {
      const pct = totalDonut > 0 ? ((entry.value / totalDonut) * 100).toFixed(1) : '0.0';
      return `${entry.name}: ${fmt(entry.value, true)} (${pct}%)`;
    });
  } else {
    previewLines = dataset.timeSeriesData.slice(0, 12).map((row) => {
      const vals = dataset.series
        .map((s) => {
          const raw = Number(row[s.key] ?? 0);
          return `${s.label}: ${fmt(raw, true)}`;
        })
        .join(' | ');
      return `${String(row.name ?? '')}: ${vals}`;
    });
  }

  const snapshot = [
    `Bagian: Grafik Kustom "${chart.title || 'Grafik Kustom'}" (Tipe: ${chart.chartType})`,
    `Seri Data: ${seriesSummary}`,
    ...previewLines,
  ].join('\n');

  return createExplainRequest(
    'custom_chart',
    chart.title.trim() || 'Grafik Kustom',
    `Jelaskan tren dan temuan penting dari grafik "${chart.title.trim() || 'Grafik Kustom'}" ini berdasarkan seri data yang ditampilkan.`,
    snapshot,
  );
}

export function buildGeneralParamsExplainRequest(
  state: ProjectState,
): AiSectionExplainRequest {
  const fmt = makeMoneyFormatter(state);
  const g = state.general;
  const snapshot = [
    'Bagian: Parameter & Asumsi Dasar Proyek (Langkah 1)',
    `Nama Proyek: ${g.projectName.trim() || 'Belum diberi nama'}`,
    `Durasi Proyek: ${g.duration} tahun (Mulai ${g.baseYear}, operasi ${g.baseYear + 1}–${g.baseYear + g.duration})`,
    `Discount Rate / WACC: ${formatPercent(g.discountRate, 2)}`,
    `Tarif PPh Badan: ${formatPercent(g.taxRate, 2)}`,
    `Kompensasi Rugi Fiskal (Loss Carry-Forward): ${g.enableLossCarryForward ? 'Aktif' : 'Nonaktif'}`,
    `Modal Kerja Awal: ${fmt(g.initialWorkingCapital)} | Dikembalikan di akhir proyek: ${g.returnWorkingCapital ? 'Ya' : 'Tidak'}`,
    `Bagi Hasil (Revenue Sharing): ${g.enableRevenueSharing ? `Aktif (${formatPercent(g.revenueSharingRate ?? 0, 2)})` : 'Nonaktif'}`,
  ].join('\n');

  return createExplainRequest(
    'general_params',
    'Parameter & Asumsi Dasar',
    'Jelaskan arti dan pengaruh pengaturan asumsi dasar yang sedang aktif ini (durasi, WACC, tarif pajak, kompensasi rugi fiskal, dan modal kerja) terhadap hasil kelayakan proyek.',
    snapshot,
  );
}
