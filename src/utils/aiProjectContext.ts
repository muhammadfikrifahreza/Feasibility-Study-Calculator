import type { FeasibilityResult, ProjectState } from '../types/feasibility';
import {
  computeBreakEvenAndSwitching,
  computeTornadoAnalysis,
} from './advancedAnalysis';
import {
  CURRENCY_META,
  FOREIGN_CURRENCIES,
  normalizeCurrencyCode,
  resolveCurrencyRateToIdr,
} from './currencies';
import { computeExecutiveMetrics } from './executiveMetrics';
import {
  computeEscalatedSeries,
  getCurrencyMultiplier,
} from './feasibilityEngine';
import { computeAnnualFinancialRatios } from './financialRatios';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
  formatRupiah,
} from './formatters';
import { getFrequencyShortLabel } from './unitPricing';

export interface RecommendedQuestion {
  id: string;
  category: string;
  question: string;
}

export function buildFsAiContext(
  state: ProjectState,
  result: FeasibilityResult,
): string {
  const { general, revenues, investments, opex, notes } = state;
  const projectName = general.projectName.trim() || 'Proyek Tanpa Nama';
  const duration = Math.max(1, Math.min(30, Math.round(general.duration || 1)));
  const displayCurrency = normalizeCurrencyCode(general.displayCurrency);
  const fmtMoney = (idrAmount: number): string => {
    if (displayCurrency === 'IDR') {
      return formatRupiah(idrAmount);
    }
    return `${formatDisplayCurrency(idrAmount, displayCurrency, general)} (${formatRupiah(idrAmount)})`;
  };

  const execMetrics = computeExecutiveMetrics(state, result);
  const ratioReport = computeAnnualFinancialRatios(state, result);
  const bepReport = computeBreakEvenAndSwitching(state, result);
  const tornadoDrivers = computeTornadoAnalysis(state, 20, result).slice(0, 6);

  const lines: string[] = [];

  lines.push('=== PROFIL & ASUMSI UMUM PROYEK ===');
  lines.push(`Nama Proyek: ${projectName}`);
  lines.push(`Durasi Analisis: ${duration} tahun operasional (${general.baseYear} s.d. ${general.baseYear + duration})`);
  lines.push(`Discount Rate / WACC: ${formatPercent(general.discountRate, 2)}`);
  lines.push(`Tarif Pajak Penghasilan (PPh): ${formatPercent(general.taxRate, 2)}`);
  lines.push(`Kompensasi Rugi Fiskal (Loss Carry-Forward): ${general.enableLossCarryForward ? 'Aktif' : 'Nonaktif'}`);
  lines.push(`Modal Kerja Awal (Tahun 0): ${fmtMoney(general.initialWorkingCapital)}`);
  lines.push(`Pengembalian Modal Kerja di Akhir Proyek: ${general.returnWorkingCapital ? 'Ya' : 'Tidak'}`);
  lines.push(
    `Skema Bagi Hasil (Revenue Sharing di OpEx): ${
      general.enableRevenueSharing
        ? `Aktif (${formatPercent(general.revenueSharingRate ?? 0, 2)} dari pendapatan kotor)`
        : 'Tidak aktif'
    }`,
  );
  lines.push(`Mata Uang Tampilan: ${displayCurrency} (${CURRENCY_META[displayCurrency].name})`);

  const usedForeignCurrencies = new Set<string>();
  [...revenues, ...investments, ...opex].forEach((item) => {
    const code = normalizeCurrencyCode(item.currency);
    if (code !== 'IDR') usedForeignCurrencies.add(code);
  });
  if (displayCurrency !== 'IDR') usedForeignCurrencies.add(displayCurrency);

  if (usedForeignCurrencies.size > 0) {
    const rateLines = FOREIGN_CURRENCIES.filter((c) => usedForeignCurrencies.has(c)).map(
      (code) => `1 ${code} = ${formatRupiah(resolveCurrencyRateToIdr(code, general))}`,
    );
    lines.push(`Kurs Valas Digunakan (${general.exchangeRateMode === 'manual' ? 'Manual' : 'Otomatis'}): ${rateLines.join('; ')}`);
  }

  lines.push('');
  lines.push('=== RINGKASAN INDIKATOR KELAYAKAN UTAMA ===');
  lines.push(`Status Kelayakan Keseluruhan: ${result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'} (${execMetrics.feasibleCriteriaCount}/4 kriteria terpenuhi)`);
  lines.push(`Kesimpulan Mesin Kalkulator: ${result.conclusion}`);
  lines.push(`Net Present Value (NPV): ${fmtMoney(result.npv)} -> ${result.isNpvFeasible ? 'Layak (> 0)' : 'Tidak Layak (<= 0)'}`);
  lines.push(
    `Internal Rate of Return (IRR): ${
      result.irr.value !== null ? formatPercent(result.irr.value, 2) : `Tidak terdefinisi (${result.irr.message})`
    } vs WACC ${formatPercent(general.discountRate, 2)}${
      execMetrics.irrSpreadPct !== null
        ? ` (selisih ${execMetrics.irrSpreadPct >= 0 ? '+' : ''}${formatPercent(execMetrics.irrSpreadPct, 2)})`
        : ''
    } -> ${result.isIrrFeasible ? 'Layak' : 'Tidak Layak'}`,
  );
  lines.push(
    `Profitability Index (PI): ${
      result.pi !== null ? formatIndex(result.pi) : 'N/A'
    } -> ${result.isPiFeasible ? 'Layak (> 1,0x)' : 'Tidak Layak'}`,
  );
  lines.push(`Simple Payback Period: ${result.simplePayback.formatted} -> ${result.isPaybackFeasible ? 'Tercapai sebelum proyek berakhir' : 'Belum balik modal selama durasi proyek'}`);
  lines.push(`Discounted Payback Period: ${result.discountedPayback.formatted}`);
  lines.push(`PV Arus Kas Masuk Operasional: ${fmtMoney(result.pvOperatingInflow)}`);
  lines.push(`PV Investasi: ${fmtMoney(result.pvInvestment)}`);
  lines.push(`Total Investasi Nominal (CapEx + Modal Kerja Awal): ${fmtMoney(result.totalInvestmentNominal)}`);
  lines.push(`Total Pendapatan Nominal: ${fmtMoney(result.totalRevenueNominal)}`);
  lines.push(`Total Biaya Operasional Nominal (termasuk bagi hasil): ${fmtMoney(result.totalOpexNominal)}`);
  if (result.totalRevenueSharingNominal > 0) {
    lines.push(`Total Bagi Hasil Nominal: ${fmtMoney(result.totalRevenueSharingNominal)}`);
  }
  lines.push(`Total Laba Bersih Nominal: ${fmtMoney(result.totalNetProfitNominal)}`);
  lines.push(`ROI Akumulatif Sederhana: ${formatPercent(execMetrics.roiPct, 2)}`);
  lines.push(
    `Rata-Rata Margin EBITDA: ${formatPercent(execMetrics.avgEbitdaMarginPct, 2)} | Margin Laba Bersih: ${formatPercent(execMetrics.avgNetMarginPct, 2)} | Operating Ratio: ${formatPercent(execMetrics.operatingRatioPct, 2)}`,
  );
  if (execMetrics.revenueCagrPct !== null) {
    lines.push(`CAGR Pertumbuhan Pendapatan: ${formatPercent(execMetrics.revenueCagrPct, 2)}/tahun`);
  }
  if (execMetrics.peakRevenueYear) {
    lines.push(
      `Puncak Pendapatan Tahunan: Tahun ke-${execMetrics.peakRevenueYear.yearIndex} (${execMetrics.peakRevenueYear.calendarYear}) sebesar ${fmtMoney(execMetrics.peakRevenueYear.amount)}`,
    );
  }
  if (execMetrics.peakNetCashFlowYear) {
    lines.push(
      `Puncak Arus Kas Bersih Operasional: Tahun ke-${execMetrics.peakNetCashFlowYear.yearIndex} (${execMetrics.peakNetCashFlowYear.calendarYear}) sebesar ${fmtMoney(execMetrics.peakNetCashFlowYear.amount)}`,
    );
  }

  lines.push('');
  lines.push(`=== RINCIAN SUMBER PENDAPATAN (${revenues.length} item) ===`);
  if (revenues.length === 0) {
    lines.push('- Belum ada item pendapatan.');
  } else {
    revenues.forEach((item, idx) => {
      const series = computeEscalatedSeries(
        item,
        duration,
        1,
        getCurrencyMultiplier(item.currency, general),
      );
      const total = series.reduce((s, v) => s + v, 0);
      const share = result.totalRevenueNominal > 0 ? (total / result.totalRevenueNominal) * 100 : 0;
      const itemCurr = normalizeCurrencyCode(item.currency);
      const unitDesc =
        item.inputMode === 'unit_price'
          ? `Volume × Harga (${item.unitPrice ?? 0} ${itemCurr}/${item.unitLabel || 'unit'}, periode ${getFrequencyShortLabel(item.unitFrequency)})`
          : `Input nominal (${itemCurr})`;
      const escDesc =
        item.escalationMode === 'fixed'
          ? `naik tetap ${item.fixedEscalationRate}%/thn`
          : item.escalationMode === 'custom'
          ? 'eskalasi kustom tiap tahun'
          : 'tanpa eskalasi';
      const noteDesc = item.assumptionNote?.trim()
        ? ` | Sumber Asumsi: ${item.assumptionNote.trim()}`
        : '';
      lines.push(
        `${idx + 1}. ${item.name || `Pendapatan ${idx + 1}`}: Total ${fmtMoney(total)} (${formatPercent(share, 1)} dari total pendapatan) | Thn 1: ${fmtMoney(series[0] ?? 0)}, Thn ${duration}: ${fmtMoney(series[duration - 1] ?? 0)} | ${unitDesc}, ${escDesc}${noteDesc}`,
      );
    });
  }

  lines.push('');
  lines.push(`=== RINCIAN INVESTASI / CAPEX (${investments.length} item) ===`);
  if (investments.length === 0) {
    lines.push('- Belum ada item investasi.');
  } else {
    investments.forEach((item, idx) => {
      const mult = getCurrencyMultiplier(item.currency, general);
      const nominalIdr =
        item.timingMode === 'upfront'
          ? (item.upfrontAmount ?? 0) * mult
          : Array.from({ length: duration + 1 }, (_, y) => (item.stagedAmounts[y] ?? 0) * mult).reduce(
              (a, b) => a + b,
              0,
            );
      const timing = item.timingMode === 'upfront' ? 'Sekaligus Tahun 0' : 'Bertahap';
      const dep = item.isDepreciable
        ? `Susut ${item.usefulLife} thn, nilai sisa ${fmtMoney((item.salvageValue ?? 0) * mult)}`
        : 'Tidak disusutkan (misal tanah)';
      const noteDesc = item.assumptionNote?.trim()
        ? ` | Sumber Asumsi: ${item.assumptionNote.trim()}`
        : '';
      lines.push(
        `${idx + 1}. ${item.name || `Investasi ${idx + 1}`}: ${fmtMoney(nominalIdr)} | ${timing} | ${dep}${noteDesc}`,
      );
    });
  }

  lines.push('');
  lines.push(`=== RINCIAN BIAYA OPERASIONAL / OPEX (${opex.length} item) ===`);
  if (opex.length === 0) {
    lines.push('- Belum ada item biaya operasional.');
  } else {
    opex.forEach((item, idx) => {
      const series = computeEscalatedSeries(
        item,
        duration,
        1,
        getCurrencyMultiplier(item.currency, general),
      );
      const total = series.reduce((s, v) => s + v, 0);
      const share = result.totalOpexNominal > 0 ? (total / result.totalOpexNominal) * 100 : 0;
      const escDesc =
        item.escalationMode === 'fixed'
          ? `naik tetap ${item.fixedEscalationRate}%/thn`
          : item.escalationMode === 'custom'
          ? 'eskalasi kustom tiap tahun'
          : 'tanpa eskalasi';
      const noteDesc = item.assumptionNote?.trim()
        ? ` | Sumber Asumsi: ${item.assumptionNote.trim()}`
        : '';
      lines.push(
        `${idx + 1}. ${item.name || `Biaya Ops ${idx + 1}`}: Total ${fmtMoney(total)} (${formatPercent(share, 1)} dari total OpEx) | Thn 1: ${fmtMoney(series[0] ?? 0)}, Thn ${duration}: ${fmtMoney(series[duration - 1] ?? 0)} | ${escDesc}${noteDesc}`,
      );
    });
  }

  lines.push('');
  lines.push('=== PROYEKSI ARUS KAS & LABA RUGI TAHUNAN (IDR) ===');
  lines.push(
    'Tahun | Pendapatan | OpEx | EBITDA | Penyusutan | Pajak | Laba Bersih | CapEx | Net Cash Flow | Kumulatif NCF | PV Cash Flow | Kumulatif PV',
  );
  result.cashFlows.forEach((cf) => {
    lines.push(
      `Thn ${cf.yearIndex} (${cf.calendarYear}) | ${Math.round(cf.totalRevenue)} | ${Math.round(cf.totalOpex)} | ${Math.round(cf.ebitda)} | ${Math.round(cf.depreciation)} | ${Math.round(cf.tax)} | ${Math.round(cf.netIncome)} | ${Math.round(cf.investmentOutflow)} | ${Math.round(cf.netCashFlow)} | ${Math.round(cf.cumulativeCashFlow)} | ${Math.round(cf.pvCashFlow)} | ${Math.round(cf.cumulativePv)}`,
    );
  });

  lines.push('');
  lines.push('=== RASIO KEUANGAN TAHUNAN ===');
  lines.push(
    `Rata-Rata -> EBITDA Margin: ${ratioReport.summary.avgEbitdaMarginPct !== null ? formatPercent(ratioReport.summary.avgEbitdaMarginPct, 1) : 'N/A'}, EBIT Margin: ${ratioReport.summary.avgEbitMarginPct !== null ? formatPercent(ratioReport.summary.avgEbitMarginPct, 1) : 'N/A'}, Net Margin: ${ratioReport.summary.avgNetMarginPct !== null ? formatPercent(ratioReport.summary.avgNetMarginPct, 1) : 'N/A'}, Operating Ratio: ${ratioReport.summary.avgOperatingRatioPct !== null ? formatPercent(ratioReport.summary.avgOperatingRatioPct, 1) : 'N/A'}, ROA: ${ratioReport.summary.avgRoaPct !== null ? formatPercent(ratioReport.summary.avgRoaPct, 1) : 'N/A'}, ROIC: ${ratioReport.summary.avgRoicPct !== null ? formatPercent(ratioReport.summary.avgRoicPct, 1) : 'N/A'}, Cash Conversion: ${ratioReport.summary.avgCashConversionPct !== null ? formatPercent(ratioReport.summary.avgCashConversionPct, 1) : 'N/A'}`,
  );

  lines.push('');
  lines.push('=== ANALISIS BREAK-EVEN POINT (BEP) & SWITCHING VALUES (BATAS AMAN) ===');
  lines.push(
    `Rata-Rata Pendapatan Proyeksi: ${fmtMoney(bepReport.avgProjectedRevenue)}/thn | Rata-Rata BEP EBITDA: ${
      bepReport.avgBepEbitdaRevenue !== null ? fmtMoney(bepReport.avgBepEbitdaRevenue) : 'N/A'
    }/thn (Margin of Safety ${
      bepReport.avgMarginOfSafetyEbitdaPct !== null
        ? formatPercent(bepReport.avgMarginOfSafetyEbitdaPct, 1)
        : 'N/A'
    }) | Rata-Rata BEP EBIT: ${
      bepReport.avgBepEbitRevenue !== null ? fmtMoney(bepReport.avgBepEbitRevenue) : 'N/A'
    }/thn (MoS ${
      bepReport.avgMarginOfSafetyEbitPct !== null
        ? formatPercent(bepReport.avgMarginOfSafetyEbitPct, 1)
        : 'N/A'
    })`,
  );
  if (bepReport.unitSummary) {
    lines.push(
      `BEP Unit (${bepReport.unitSummary.itemName}): Rencana Thn 1 = ${bepReport.unitSummary.plannedYear1Volume.toLocaleString('id-ID')} ${bepReport.unitSummary.unitLabel}/${bepReport.unitSummary.frequencyLabel}, BEP EBITDA = ${
        bepReport.unitSummary.bepEbitdaVolume !== null
          ? Math.ceil(bepReport.unitSummary.bepEbitdaVolume).toLocaleString('id-ID')
          : 'N/A'
      }, BEP EBIT = ${
        bepReport.unitSummary.bepEbitVolume !== null
          ? Math.ceil(bepReport.unitSummary.bepEbitVolume).toLocaleString('id-ID')
          : 'N/A'
      }`,
    );
  }
  bepReport.switchingValues.forEach((sv) => {
    lines.push(`- Batas Aman ${sv.label}: ${sv.interpretation}`);
  });

  if (tornadoDrivers.length > 0) {
    lines.push('');
    lines.push('=== VARIABEL PALING SENSITIF (±20% DAMPAK KE NPV, TORNADO) ===');
    tornadoDrivers.forEach((td, idx) => {
      lines.push(
        `${idx + 1}. ${td.label}: NPV di -20% = ${fmtMoney(td.npvAtMinus)}, NPV di +20% = ${fmtMoney(td.npvAtPlus)} (rentang dampak ${fmtMoney(td.spread)})`,
      );
    });
  }

  lines.push('');
  lines.push('=== PERBANDINGAN 3 SKENARIO ===');
  execMetrics.scenarios.forEach((sc) => {
    lines.push(
      `- ${sc.config.label} (Pendapatan ${sc.config.revenueDeltaPct >= 0 ? '+' : ''}${sc.config.revenueDeltaPct}%, OpEx ${sc.config.opexDeltaPct >= 0 ? '+' : ''}${sc.config.opexDeltaPct}%): NPV ${fmtMoney(sc.result.npv)}, IRR ${sc.result.irr.value !== null ? formatPercent(sc.result.irr.value, 2) : 'N/A'}, Payback ${sc.result.simplePayback.formatted}, Status ${sc.result.overallFeasible ? 'Layak' : 'Tidak Layak'}`,
    );
  });

  if (notes) {
    const hasNotes =
      notes.businessAssumptions.trim() ||
      notes.targetMarket.trim() ||
      notes.risks.length > 0;
    if (hasNotes) {
      lines.push('');
      lines.push('=== CATATAN BISNIS & DAFTAR RISIKO ===');
      if (notes.businessAssumptions.trim()) {
        lines.push(`Asumsi Bisnis: ${notes.businessAssumptions.trim()}`);
      }
      if (notes.targetMarket.trim()) {
        lines.push(`Target Pasar: ${notes.targetMarket.trim()}`);
      }
      if (notes.risks.length > 0) {
        notes.risks.forEach((r, idx) => {
          lines.push(
            `${idx + 1}. [${r.level}] ${r.risk}${r.mitigation ? ` | Mitigasi: ${r.mitigation}` : ''}`,
          );
        });
      }
    }
  }

  return lines.join('\n');
}

export function getRecommendedFsQuestions(
  state: ProjectState,
  result: FeasibilityResult,
): RecommendedQuestion[] {
  const projectName = state.general.projectName.trim() || 'proyek ini';
  const hasForeignCurrency =
    normalizeCurrencyCode(state.general.displayCurrency) !== 'IDR' ||
    [...state.revenues, ...state.investments, ...state.opex].some(
      (item) => normalizeCurrencyCode(item.currency) !== 'IDR',
    );
  const hasRevenueSharing = Boolean(state.general.enableRevenueSharing);

  const questions: RecommendedQuestion[] = [
    {
      id: 'feasibility-verdict',
      category: 'Kelayakan Utama',
      question: result.overallFeasible
        ? `Mengapa ${projectName} dinilai layak, dan apa kekuatan serta titik rawan utamanya?`
        : `Mengapa ${projectName} belum layak, dan perubahan angka apa yang paling cepat membuatnya layak?`,
    },
    {
      id: 'switching-safety',
      category: 'Batas Aman & Risiko',
      question:
        'Seberapa besar penurunan pendapatan atau kenaikan biaya yang masih aman sebelum NPV menjadi negatif?',
    },
    {
      id: 'bep-payback',
      category: 'Titik Impas & Balik Modal',
      question:
        'Kapan proyek ini mencapai Payback Period, dan bagaimana Margin of Safety serta titik BEP tahunannya?',
    },
    {
      id: 'drivers-optimization',
      category: 'Struktur Biaya & Pendapatan',
      question:
        'Komponen pendapatan dan biaya operasional mana yang paling dominan memengaruhi laba bersih serta NPV?',
    },
    {
      id: 'actionable-strategy',
      category: 'Strategi Optimasi',
      question:
        'Rekomendasi langkah konkret apa untuk mempercepat balik modal dan meningkatkan IRR di atas WACC?',
    },
  ];

  if (hasRevenueSharing) {
    questions.push({
      id: 'revenue-sharing-impact',
      category: 'Dampak Bagi Hasil',
      question:
        'Seberapa besar pengaruh persentase biaya bagi hasil (revenue sharing) terhadap laba bersih, pajak, dan NPV proyek ini?',
    });
  } else if (hasForeignCurrency) {
    questions.push({
      id: 'fx-sensitivity',
      category: 'Risiko Kurs Valas',
      question:
        'Bagaimana pengaruh item valuta asing dan perubahan kurs terhadap arus kas serta kelayakan proyek ini?',
    });
  } else {
    questions.push({
      id: 'scenario-resilience',
      category: 'Ketahanan Skenario',
      question:
        'Bagaimana ketahanan arus kas dan laba bersih proyek ini jika skenario Pesimis benar-benar terjadi?',
    });
  }

  return questions;
}

export function getFollowUpSuggestions(
  state: ProjectState,
  result: FeasibilityResult,
  askedQuestions: string[],
): RecommendedQuestion[] {
  const normalizedAsked = new Set(askedQuestions.map((q) => q.trim().toLowerCase()));
  const pool: RecommendedQuestion[] = [
    ...getRecommendedFsQuestions(state, result),
    {
      id: 'cashflow-peak-dip',
      category: 'Arus Kas Tahunan',
      question:
        'Tahun keberapa arus kas bersih paling ketat dan tahun keberapa performanya paling puncak?',
    },
    {
      id: 'investor-pitch-summary',
      category: 'Ringkasan Eksekutif',
      question:
        'Buat ringkasan eksekutif singkat 3–4 poin untuk dipresentasikan ke investor atau manajemen.',
    },
    {
      id: 'working-capital-tax',
      category: 'Pajak & Modal Kerja',
      question:
        'Seberapa besar pengaruh pajak penghasilan, penyusutan, dan modal kerja terhadap arus kas bebas proyek?',
    },
  ];

  return pool
    .filter((item) => !normalizedAsked.has(item.question.trim().toLowerCase()))
    .slice(0, 3);
}

export function buildDetailedNarrativePrompt(
  state: ProjectState,
  result: FeasibilityResult,
): string {
  const projectName = state.general.projectName.trim() || 'proyek ini';
  const statusLabel = result.overallFeasible ? 'Layak' : 'Belum Layak';
  return `Buatkan narasi ringkasan studi kelayakan (Feasibility Study) yang lengkap, runtut, dan mendetail untuk "${projectName}" (status saat ini: ${statusLabel}), mencakup profil & asumsi proyek, struktur investasi & permodalan, proyeksi pendapatan & biaya operasional, evaluasi indikator kelayakan (NPV, IRR vs WACC, Payback Period, PI), rasio keuangan & BEP, sensitivitas & batas aman (switching values), perbandingan skenario, serta mitigasi risiko dan kesimpulan rekomendasi.`;
}
