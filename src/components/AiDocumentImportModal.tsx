import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import type { ProjectState } from '../types/feasibility';
import type { AiExtractionResult } from '../utils/aiDocumentMapper';
import {
  ACCEPTED_FILE_EXTENSIONS,
  prepareDocumentForAi,
  type PreparedDocumentPayload,
} from '../utils/documentFileParser';
import { formatPercent, formatRupiah } from '../utils/formatters';
import { AutoScrollText } from './AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING, SMOOTH_EASE } from './MotionPrimitives';

interface AiDocumentImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyToCurrentProject: (state: ProjectState) => void;
  onCreateNewProject: (state: ProjectState) => void;
}

type InputTab = 'file' | 'text';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AiDocumentImportModal: React.FC<AiDocumentImportModalProps> = ({
  isOpen,
  onClose,
  onApplyToCurrentProject,
  onCreateNewProject,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputTab, setInputTab] = useState<InputTab>('file');
  const [isDragging, setIsDragging] = useState(false);
  const [preparedFile, setPreparedFile] = useState<PreparedDocumentPayload | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [userHint, setUserHint] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<AiExtractionResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isLoading, onClose]);

  const handleSelectedFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const prepared = await prepareDocumentForAi(file);
      setPreparedFile(prepared);
    } catch (err) {
      setPreparedFile(null);
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca file.');
    }
  };

  const handleAnalyze = async () => {
    setErrorMsg(null);

    if (inputTab === 'file' && !preparedFile) {
      setErrorMsg('Pilih file dokumen terlebih dahulu.');
      return;
    }
    if (inputTab === 'text' && !pastedText.trim()) {
      setErrorMsg('Tempelkan isi teks atau tabel dokumen terlebih dahulu.');
      return;
    }

    setIsLoading(true);
    try {
      const requestBody =
        inputTab === 'file' && preparedFile
          ? {
              fileName: preparedFile.fileName,
              mimeType: preparedFile.mimeType,
              dataBase64: preparedFile.dataBase64,
              textContent: preparedFile.textContent,
              userHint: userHint.trim() || undefined,
            }
          : {
              fileName: 'Teks Tempelan',
              textContent: pastedText.trim(),
              userHint: userHint.trim() || undefined,
            };

      const res = await fetch('/api/extract-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const rawText = await res.text();
      let data: Partial<AiExtractionResult> & { error?: string } = {};
      try {
        data = rawText
          ? (JSON.parse(rawText) as Partial<AiExtractionResult> & { error?: string })
          : {};
      } catch {
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          throw new Error(
            'Server AI sedang sibuk atau waktu tunggu habis. Silakan coba beberapa detik lagi.',
          );
        }
        throw new Error(
          'Layanan backend Impor AI belum merespons JSON. Muat ulang halaman lalu coba kembali.',
        );
      }

      if (!res.ok || !data.projectState) {
        throw new Error(data.error || 'Gagal menganalisis dokumen dengan AI.');
      }

      setExtraction(data as AiExtractionResult);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Terjadi gangguan saat memproses dokumen dengan AI.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetToUpload = () => {
    setExtraction(null);
    setErrorMsg(null);
  };

  const canSubmit =
    !isLoading &&
    ((inputTab === 'file' && Boolean(preparedFile)) ||
      (inputTab === 'text' && pastedText.trim().length > 0));

  const previewState = extraction?.projectState;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="ai-import-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/45 backdrop-blur-md print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-import-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isLoading) onClose();
          }}
        >
          <motion.div
            key="ai-import-panel"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="w-full max-w-4xl max-h-[90vh] bg-[#F2F2F7] dark:bg-[#1C1C1E] rounded-[26px] border border-black/[0.08] dark:border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.28)] flex flex-col overflow-hidden"
          >
        {/* Modal Header */}
        <div className="bg-white/95 dark:bg-[#2C2C2E]/95 backdrop-blur-xl px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#5856D6] to-[#007AFF] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <AutoScrollText
                as="h2"
                id="ai-import-title"
                className="text-base sm:text-lg font-bold text-[#1C1C1E] dark:text-white"
              >
                Impor Dokumen Proyek dengan AI (Opsional)
              </AutoScrollText>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Deteksi otomatis dari Excel, PDF, gambar RAB, atau catatan teks — tetap dapat diubah manual kapan saja.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            aria-label="Tutup dialog impor dokumen"
            className="w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#3A3A3C] text-slate-600 dark:text-slate-300 hover:bg-[#E5E5EA] dark:hover:bg-[#48484A] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <AnimatePresence mode="wait" initial={false}>
          {!extraction ? (
            <motion.div
              key="ai-upload-step"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: SMOOTH_EASE }}
              className="space-y-4"
            >
              {/* Source mode segmented control */}
              <div className="inline-flex rounded-xl bg-[#E5E5EA] dark:bg-[#2C2C2E] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('file');
                    setErrorMsg(null);
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                    inputTab === 'file'
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {inputTab === 'file' && (
                    <motion.span
                      layoutId="ai-import-tab"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] bg-white dark:bg-[#3A3A3C] shadow-sm"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Unggah File Dokumen</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('text');
                    setErrorMsg(null);
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                    inputTab === 'text'
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {inputTab === 'text' && (
                    <motion.span
                      layoutId="ai-import-tab"
                      transition={IOS_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] bg-white dark:bg-[#3A3A3C] shadow-sm"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tempel Teks / Catatan</span>
                  </span>
                </button>
              </div>

              <AnimatePresence mode="wait" initial={false}>
              {inputTab === 'file' ? (
                <motion.div
                  key="ai-input-file"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                  className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_FILE_EXTENSIONS}
                    className="hidden"
                    aria-label="Pilih file dokumen"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      void handleSelectedFile(file);
                      e.target.value = '';
                    }}
                  />

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      void handleSelectedFile(file);
                    }}
                    className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors cursor-pointer ${
                      isDragging
                        ? 'border-[#007AFF] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/15'
                        : 'border-slate-300 dark:border-white/20 hover:border-[#007AFF]/70 bg-[#F9F9FB] dark:bg-[#1C1C1E]/70'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-2xl bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center mx-auto mb-3">
                      <UploadCloud className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Klik untuk memilih atau seret dokumen ke sini
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Mendukung Excel (.xlsx, .xls, .csv), PDF, Gambar/Scan RAB (PNG, JPG, WEBP), dan Teks (.txt, .md) · Maks 8 MB
                    </p>

                    <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#34C759]/12 text-[#15803D] dark:text-[#30D158] text-xs font-medium">
                        <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                        Excel / CSV
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF3B30]/12 text-[#C81E1E] dark:text-[#FF6961] text-xs font-medium">
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        PDF / Teks
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#AF52DE]/12 text-[#7E22CE] dark:text-[#C084FC] text-xs font-medium">
                        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        Foto / Scan
                      </span>
                    </div>
                  </div>

                  <AnimatePresence>
                    {preparedFile && (
                      <motion.div
                        key="prepared-file-card"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                        className="flex items-center justify-between gap-3 rounded-xl bg-[#007AFF]/[0.07] dark:bg-[#0A84FF]/15 border border-[#007AFF]/20 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <AutoScrollText as="p" className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                            {preparedFile.fileName}
                          </AutoScrollText>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {preparedFile.kindLabel} · {formatFileSize(preparedFile.fileSizeBytes)} · Siap diproses AI
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreparedFile(null)}
                          className="text-xs font-semibold text-[#C81E1E] dark:text-[#FF6961] hover:underline cursor-pointer shrink-0"
                        >
                          Ganti File
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ) : (
                <motion.div
                  key="ai-input-text"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                  className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-2"
                >
                  <label
                    htmlFor="ai-paste-text"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Tempel isi dokumen (proposal, tabel Word, catatan anggaran, atau rincian biaya)
                  </label>
                  <textarea
                    id="ai-paste-text"
                    rows={7}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Contoh: Proyek Pembukaan Kafe 5 tahun mulai 2026. Investasi sewa & renovasi Rp 350 juta, mesin espresso Rp 180 juta (umur 5 tahun). Target pendapatan tahun 1 Rp 900 juta naik 8%/tahun. Biaya bahan baku Rp 360 juta/tahun, gaji Rp 240 juta/tahun..."
                    className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-[#F9F9FB] dark:bg-[#1C1C1E] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/25"
                  />
                </motion.div>
              )}
              </AnimatePresence>

              {/* Optional context hint */}
              <div className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-1.5">
                <label
                  htmlFor="ai-user-hint"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Instruksi Tambahan untuk AI (Opsional)
                </label>
                <input
                  id="ai-user-hint"
                  type="text"
                  value={userHint}
                  onChange={(e) => setUserHint(e.target.value)}
                  placeholder="Contoh: Angka pada sheet RAB dalam ribuan rupiah; gunakan WACC 12% dan durasi 5 tahun."
                  className="w-full rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-[#F9F9FB] dark:bg-[#1C1C1E] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/25"
                />
              </div>
            </motion.div>
          ) : (
            /* Preview Extracted Structure */
            previewState && (
              <motion.div
                key="ai-preview-step"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                className="space-y-4"
              >
                <div className="rounded-2xl bg-[#34C759]/12 dark:bg-[#30D158]/15 border border-[#34C759]/30 p-4 flex items-start gap-3">
                  <CheckCircle2
                    className="w-5 h-5 text-[#15803D] dark:text-[#30D158] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Hasil Deteksi Siap Diterapkan
                    </p>
                    <p className="text-[13px] sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                      {extraction.summary}
                    </p>
                  </div>
                </div>

                {extraction.warnings.length > 0 && (
                  <div className="rounded-2xl bg-[#FF9500]/12 dark:bg-[#FF9F0A]/15 border border-[#FF9500]/30 p-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#B45309] dark:text-[#FBBF24]">
                      <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Catatan & Asumsi Deteksi ({extraction.warnings.length})</span>
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                      {extraction.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* General Parameters Summary */}
                <div className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Parameter Umum Terdeteksi
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Nama Proyek</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {previewState.general.projectName}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Periode Analisis</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {previewState.general.duration} tahun (mulai {previewState.general.baseYear})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">WACC / Pajak</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatPercent(previewState.general.discountRate, 1)} / {formatPercent(previewState.general.taxRate, 1)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Modal Kerja Awal</span>
                      <span className="font-semibold text-slate-900 dark:text-white font-kpi">
                        {formatRupiah(previewState.general.initialWorkingCapital)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Revenue Sharing</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {previewState.general.enableRevenueSharing
                          ? `Aktif (${formatPercent(previewState.general.revenueSharingRate ?? 0, 1)})`
                          : 'Tidak aktif'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Line Items Preview */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-2">
                    <h4 className="text-xs font-bold text-[#15803D] dark:text-[#30D158]">
                      Pendapatan ({previewState.revenues.length} item)
                    </h4>
                    <ul className="space-y-1.5 text-xs">
                      {previewState.revenues.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-white/[0.06] pb-1 last:border-0"
                        >
                          <AutoScrollText className="flex-1">{item.name}</AutoScrollText>
                          <span className="font-kpi font-semibold shrink-0">
                            {formatRupiah(item.yearlyValues[0] ?? 0, { compact: true })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-2">
                    <h4 className="text-xs font-bold text-[#B45309] dark:text-[#FBBF24]">
                      Investasi / CapEx ({previewState.investments.length} item)
                    </h4>
                    <ul className="space-y-1.5 text-xs">
                      {previewState.investments.map((item) => {
                        const totalInv =
                          item.timingMode === 'upfront'
                            ? item.upfrontAmount
                            : item.stagedAmounts.reduce((s, v) => s + v, 0);
                        return (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-white/[0.06] pb-1 last:border-0"
                          >
                            <AutoScrollText className="flex-1">{item.name}</AutoScrollText>
                            <span className="font-kpi font-semibold shrink-0">
                              {formatRupiah(totalInv, { compact: true })}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="bg-white dark:bg-[#2C2C2E] rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-2">
                    <h4 className="text-xs font-bold text-[#6D28D9] dark:text-[#C4B5FD]">
                      Biaya Operasional ({previewState.opex.length} item)
                    </h4>
                    <ul className="space-y-1.5 text-xs">
                      {previewState.opex.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-white/[0.06] pb-1 last:border-0"
                        >
                          <AutoScrollText className="flex-1">{item.name}</AutoScrollText>
                          <span className="font-kpi font-semibold shrink-0">
                            {formatRupiah(item.yearlyValues[0] ?? 0, { compact: true })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </motion.div>
            )
          )}
          </AnimatePresence>

          <AnimatePresence>
            {errorMsg && (
              <motion.div
                key="ai-error-alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: SMOOTH_EASE }}
                role="alert"
                className="rounded-xl border border-[#FF3B30]/30 bg-[#FF3B30]/[0.08] dark:bg-[#FF453A]/15 px-4 py-3 text-xs sm:text-sm text-[#C81E1E] dark:text-[#FF6961] flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Modal Footer */}
        <div className="bg-white dark:bg-[#2C2C2E] px-5 py-3.5 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
          {!extraction ? (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isLoading}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-100 dark:bg-[#3A3A3C] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium hover:bg-slate-200 dark:hover:bg-[#48484A] transition-colors cursor-pointer"
              >
                Lanjutkan Input Manual
              </button>

              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={!canSubmit}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#007AFF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] disabled:opacity-45 disabled:cursor-not-allowed shadow-[0_2px_8px_rgba(0,122,255,0.25)] transition-colors cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Mendeteksi Data dengan AI...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>Analisis & Ekstrak Data</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleResetToUpload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-slate-100 dark:bg-[#3A3A3C] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium hover:bg-slate-200 dark:hover:bg-[#48484A] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Unggah Ulang</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCreateNewProject(extraction.projectState);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] text-xs sm:text-sm font-semibold hover:bg-[#5856D6]/20 transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Simpan sebagai Proyek Baru</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onApplyToCurrentProject(extraction.projectState);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#007AFF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] shadow-[0_2px_8px_rgba(0,122,255,0.25)] transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Terapkan ke Proyek Aktif</span>
                </button>
              </div>
            </>
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
