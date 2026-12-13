import type { ProjectNotes, ProjectState } from '../types/feasibility';
import { resizeNumberArray } from './feasibilityEngine';
import { DEFAULT_EXCHANGE_RATES } from './currencies';

export function createEmptyNotes(): ProjectNotes {
  return {
    businessAssumptions: '',
    targetMarket: '',
    risks: [],
  };
}

export function createEmptyProjectState(): ProjectState {
  const duration = 5;
  return {
    general: {
      projectName: 'Proyek Baru',
      duration,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 0,
      returnWorkingCapital: true,
      enableRevenueSharing: false,
      revenueSharingRate: 0,
      usdToIdrRate: DEFAULT_EXCHANGE_RATES.USD,
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      exchangeRateMode: 'auto',
      displayCurrency: 'IDR',
    },
    revenues: [
      {
        id: 'rev-1',
        name: 'Pendapatan Utama',
        yearlyValues: resizeNumberArray([0], duration, 0),
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 5,
        customEscalationRates: resizeNumberArray([0], duration, 5),
      },
    ],
    investments: [
      {
        id: 'inv-1',
        name: 'Peralatan & Mesin',
        timingMode: 'upfront',
        upfrontAmount: 0,
        stagedAmounts: resizeNumberArray([0], duration + 1, 0),
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 0,
      },
    ],
    opex: [
      {
        id: 'opex-1',
        name: 'Biaya Operasional Utama',
        yearlyValues: resizeNumberArray([0], duration, 0),
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 4,
        customEscalationRates: resizeNumberArray([0], duration, 4),
      },
    ],
    notes: createEmptyNotes(),
  };
}

export function createSampleProjectState(): ProjectState {
  const duration = 5;
  return {
    general: {
      projectName: 'Roastery & Distribusi Kopi Specialty Nusantara',
      duration,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 150_000_000,
      returnWorkingCapital: true,
      enableRevenueSharing: false,
      revenueSharingRate: 0,
      usdToIdrRate: DEFAULT_EXCHANGE_RATES.USD,
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      exchangeRateMode: 'auto',
      displayCurrency: 'IDR',
    },
    revenues: [
      {
        id: 'rev-sample-1',
        name: 'Penjualan Kopi Sangrai (B2B Kafe)',
        assumptionNote: 'Kontrak pasokan awal 18 kafe mitra (rata-rata Rp 185.000/kg, utilisasi 65%->85%)',
        yearlyValues: [900_000_000, 900_000_000, 900_000_000, 900_000_000, 900_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 8,
        customEscalationRates: [0, 8, 8, 8, 8],
      },
      {
        id: 'rev-sample-2',
        name: 'Penjualan Ritel & Langganan Online',
        assumptionNote: 'Estimasi marketplace & D2C berbasis benchmark kompetitor sejenis',
        yearlyValues: [320_000_000, 320_000_000, 320_000_000, 320_000_000, 320_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'custom',
        fixedEscalationRate: 10,
        customEscalationRates: [0, 15, 12, 10, 8],
      },
      {
        id: 'rev-sample-3',
        name: 'Jasa Pelatihan Barista & Sewa Ruang',
        assumptionNote: 'Target 4 kelas pelatihan/bulan untuk barista pemula & UMKM',
        yearlyValues: [110_000_000, 110_000_000, 110_000_000, 110_000_000, 110_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0, 0, 0],
      },
    ],
    investments: [
      {
        id: 'inv-sample-1',
        name: 'Mesin Roasting & Pengemasan Otomatis',
        assumptionNote: 'Penawaran resmi vendor mesin kapasitas 30 kg/batch',
        timingMode: 'upfront',
        upfrontAmount: 650_000_000,
        stagedAmounts: [650_000_000, 0, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 100_000_000,
      },
      {
        id: 'inv-sample-2',
        name: 'Renovasi Fasilitas Produksi (Bertahap)',
        assumptionNote: 'RAB kontraktor tahap 1 (Thn 0) & ekspansi gudang (Thn 1)',
        timingMode: 'staged',
        upfrontAmount: 420_000_000,
        stagedAmounts: [300_000_000, 120_000_000, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 50_000_000,
      },
      {
        id: 'inv-sample-3',
        name: 'Perizinan BPOM, Halal & Hak Merek',
        assumptionNote: 'Estimasi PNBP resmi BPOM, BPJPH, dan DJKI plus konsultan',
        timingMode: 'upfront',
        upfrontAmount: 65_000_000,
        stagedAmounts: [65_000_000, 0, 0, 0, 0, 0],
        isDepreciable: false,
        usefulLife: 5,
        salvageValue: 0,
      },
    ],
    opex: [
      {
        id: 'opex-sample-1',
        name: 'Bahan Baku Biji Kopi Hijau & Kemasan',
        assumptionNote: 'Kontrak harga koperasi petani Aceh/Toraja/Flores & vendor pouch',
        yearlyValues: [420_000_000, 420_000_000, 420_000_000, 420_000_000, 420_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 5,
        customEscalationRates: [0, 5, 5, 5, 5],
      },
      {
        id: 'opex-sample-2',
        name: 'Gaji Tim Produksi & Pemasaran',
        assumptionNote: '4 staf produksi/roaster + 2 sales/marketing sesuai UMP + BPJS',
        yearlyValues: [260_000_000, 260_000_000, 260_000_000, 260_000_000, 260_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 6,
        customEscalationRates: [0, 6, 6, 6, 6],
      },
      {
        id: 'opex-sample-3',
        name: 'Listrik, Gas, Sewa Gudang & Perawatan',
        assumptionNote: 'Tarif sewa gudang komersial & estimasi pemakaian daya industri',
        yearlyValues: [120_000_000, 120_000_000, 120_000_000, 120_000_000, 120_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'custom',
        fixedEscalationRate: 4,
        customEscalationRates: [0, 4, 4, 5, 5],
      },
      {
        id: 'opex-sample-4',
        name: 'Pemasaran Digital & Aktivasi Kafe',
        assumptionNote: 'Anggaran iklan digital & sampel produk B2B Rp 6,25 jt/bulan',
        yearlyValues: [75_000_000, 75_000_000, 75_000_000, 75_000_000, 75_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'none',
        fixedEscalationRate: 0,
        customEscalationRates: [0, 0, 0, 0, 0],
      },
    ],
    notes: {
      businessAssumptions:
        'Utilisasi mesin roasting 65% pada tahun pertama dan meningkat bertahap hingga 85% di tahun ke-3. Harga jual B2B rata-rata Rp 185.000/kg dengan kontrak pasokan 18 kafe mitra.',
      targetMarket:
        'Kafe independen, hotel butik, dan konsumen kopi rumahan segmen menengah-atas di Jabodetabek dan Bandung.',
      risks: [
        {
          id: 'risk-sample-1',
          risk: 'Fluktuasi harga & pasokan biji kopi hijau musiman',
          level: 'Tinggi',
          mitigation: 'Kontrak panen langsung dengan 4 koperasi petani di Aceh, Toraja, dan Flores serta stok penyangga 2 bulan.',
        },
        {
          id: 'risk-sample-2',
          risk: 'Ketergantungan pada pelanggan B2B besar',
          level: 'Sedang',
          mitigation: 'Diversifikasi ke kanal ritel langganan online dan kelas pelatihan barista.',
        },
        {
          id: 'risk-sample-3',
          risk: 'Kerusakan mesin roasting utama saat jam puncak',
          level: 'Rendah',
          mitigation: 'Jadwal perawatan preventif per kuartal dan perjanjian SLA teknisi 24 jam.',
        },
      ],
    },
  };
}

export function createAlternativeSampleProjectState(): ProjectState {
  const duration = 5;
  return {
    general: {
      projectName: 'Kedai Kopi Grab-and-Go (Outlet Ekspres)',
      duration,
      baseYear: 2026,
      discountRate: 12,
      taxRate: 22,
      enableLossCarryForward: true,
      initialWorkingCapital: 60_000_000,
      returnWorkingCapital: true,
      enableRevenueSharing: false,
      revenueSharingRate: 0,
      usdToIdrRate: DEFAULT_EXCHANGE_RATES.USD,
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      exchangeRateMode: 'auto',
      displayCurrency: 'IDR',
    },
    revenues: [
      {
        id: 'rev-alt-1',
        name: 'Penjualan Minuman & Pastry Outlet',
        yearlyValues: [780_000_000, 780_000_000, 780_000_000, 780_000_000, 780_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 6,
        customEscalationRates: [0, 6, 6, 6, 6],
      },
      {
        id: 'rev-alt-2',
        name: 'Pesanan Pengiriman Online (App)',
        yearlyValues: [240_000_000, 240_000_000, 240_000_000, 240_000_000, 240_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 9,
        customEscalationRates: [0, 9, 9, 9, 9],
      },
    ],
    investments: [
      {
        id: 'inv-alt-1',
        name: 'Sewa & Fit-out Booth Mal/Perkantoran',
        timingMode: 'upfront',
        upfrontAmount: 380_000_000,
        stagedAmounts: [380_000_000, 0, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 30_000_000,
      },
      {
        id: 'inv-alt-2',
        name: 'Mesin Espresso, Grinder & POS',
        timingMode: 'upfront',
        upfrontAmount: 210_000_000,
        stagedAmounts: [210_000_000, 0, 0, 0, 0, 0],
        isDepreciable: true,
        usefulLife: 5,
        salvageValue: 45_000_000,
      },
    ],
    opex: [
      {
        id: 'opex-alt-1',
        name: 'Bahan Baku Minuman, Susu & Cup',
        yearlyValues: [340_000_000, 340_000_000, 340_000_000, 340_000_000, 340_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 5,
        customEscalationRates: [0, 5, 5, 5, 5],
      },
      {
        id: 'opex-alt-2',
        name: 'Sewa Lokasi & Gaji Barista',
        yearlyValues: [310_000_000, 310_000_000, 310_000_000, 310_000_000, 310_000_000],
        hasManualPerYearEdits: false,
        applyEscalationToManual: false,
        escalationMode: 'fixed',
        fixedEscalationRate: 6,
        customEscalationRates: [0, 6, 6, 6, 6],
      },
    ],
    notes: {
      businessAssumptions:
        'Target penjualan rata-rata 140 gelas per hari pada hari kerja dan 95 gelas pada akhir pekan dengan tiket rata-rata Rp 28.000.',
      targetMarket:
        'Pekerja kantoran, komuter stasiun/MRT, dan mahasiswa di area komersial padat.',
      risks: [
        {
          id: 'risk-alt-1',
          risk: 'Kenaikan tarif sewa tahunan pengelola gedung',
          level: 'Sedang',
          mitigation: 'Negosiasi kontrak sewa jangka menengah 3–5 tahun dengan batas kenaikan maksimal 5%/tahun.',
        },
        {
          id: 'risk-alt-2',
          risk: 'Kompetisi harga gerai minuman cepat saji di sekitar lokasi',
          level: 'Tinggi',
          mitigation: 'Program loyalitas member mingguan dan paket bundling sarapan.',
        },
      ],
    },
  };
}
