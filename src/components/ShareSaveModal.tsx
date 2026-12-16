import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Link2,
  Copy,
  Check,
  Download,
  Upload,
  FolderArchive,
  AlertCircle,
  CheckCircle2,
  Share2,
  Eye,
  Pencil,
} from 'lucide-react';
import type { ProjectState, SavedProject } from '../types/feasibility';
import {
  downloadAllProjectsFile,
  downloadProjectFile,
  encodeProjectShareUrl,
  parseImportedProjectFile,
  type ShareLinkAccessMode,
} from '../utils/projectShare';
import { AutoScrollText } from './AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING_SHEET, PROMOTION_EASE } from './MotionPrimitives';

interface ShareSaveModalProps {
  isOpen: boolean;
  activeState: ProjectState;
  projects: SavedProject[];
  onClose: () => void;
  onImportProjectsAsNew: (states: ProjectState[]) => void;
  onReplaceCurrentProject: (state: ProjectState) => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
}

export const ShareSaveModal: React.FC<ShareSaveModalProps> = ({
  isOpen,
  activeState,
  projects,
  onClose,
  onImportProjectsAsNew,
  onReplaceCurrentProject,
  onNotify,
}) => {
  const [shareUrl, setShareUrl] = useState<string>('');
  const [shareMode, setShareMode] = useState<ShareLinkAccessMode>('editable');
  const [isGeneratingUrl, setIsGeneratingUrl] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [importMode, setImportMode] = useState<'new' | 'replace'>('new');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setCopied(false);
    setStatusMessage(null);
    setIsGeneratingUrl(true);

    encodeProjectShareUrl(activeState, { mode: shareMode })
      .then((url) => {
        if (!cancelled) {
          setShareUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setShareUrl('');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsGeneratingUrl(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeState, shareMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const projectName = activeState.general.projectName.trim() || 'Proyek Tanpa Nama';

  const copyToastText =
    shareMode === 'readonly'
      ? 'Tautan mode hanya-baca disalin ke clipboard'
      : 'Tautan proyek disalin ke clipboard';

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else if (urlInputRef.current) {
        urlInputRef.current.select();
        document.execCommand('copy');
      }
      setCopied(true);
      onNotify?.(copyToastText);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      if (urlInputRef.current) {
        urlInputRef.current.select();
        document.execCommand('copy');
        setCopied(true);
        onNotify?.(copyToastText);
        window.setTimeout(() => setCopied(false), 3000);
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const importedStates = parseImportedProjectFile(text);

      if (importMode === 'replace' && importedStates.length === 1) {
        onReplaceCurrentProject(importedStates[0]);
        setStatusMessage({
          type: 'success',
          text: `Data proyek "${importedStates[0].general.projectName}" berhasil diimpor menggantikan proyek aktif.`,
        });
      } else {
        onImportProjectsAsNew(importedStates);
        setStatusMessage({
          type: 'success',
          text:
            importedStates.length === 1
              ? `Data proyek "${importedStates[0].general.projectName}" berhasil diimpor dan langsung dibuka.`
              : `${importedStates.length} proyek berhasil diimpor ke daftar proyek Anda.`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membaca file proyek. Pastikan file berformat .json hasil ekspor dari aplikasi ini.',
      });
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="share-save-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: PROMOTION_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-3 sm:p-6 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-save-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="share-save-panel"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.975, y: 6 }}
            transition={{
              opacity: { duration: 0.15, ease: PROMOTION_EASE },
              scale: IOS_SPRING_SHEET,
              y: IOS_SPRING_SHEET,
            }}
            style={{ willChange: 'transform, opacity' }}
            className="gpu-layer ios-glass-popover rounded-[26px] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-white/50 dark:bg-white/[0.04] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-gradient-to-br from-[#007AFF] to-[#5856D6] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Share2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <AutoScrollText
                as="h2"
                id="share-save-title"
                className="text-base sm:text-lg font-bold text-[#1C1C1E] dark:text-white"
              >
                Simpan, Ekspor & Bagikan Data
              </AutoScrollText>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bagikan lewat link instan (paling cepat) atau ekspor/impor file (.json) agar dapat dibuka oleh siapa saja.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela simpan dan bagikan"
            className="w-8 h-8 rounded-full ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/85 dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Status Banner */}
          {statusMessage && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5 ${
                statusMessage.type === 'success'
                  ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#15803D] dark:text-[#30D158]'
                  : 'border-[#FF3B30]/30 bg-[#FF3B30]/10 text-[#C81E1E] dark:text-[#FF6961]'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Section 1: Bagikan via Link Instan */}
          <section className="rounded-2xl border border-[#007AFF]/25 bg-[#EFF6FF]/65 dark:border-[#0A84FF]/30 dark:bg-[#112036]/55 backdrop-blur-md p-4 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <div className="flex items-start gap-2.5">
              <Link2 className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  1. Bagikan via Link (Paling Mudah)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                  Salin link proyek <span className="font-semibold">{projectName}</span> dan kirim lewat WhatsApp atau email. Pilih mode akses penerima sebelum menyalin link.
                </p>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label="Mode akses tautan berbagi"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              <button
                type="button"
                role="radio"
                aria-checked={shareMode === 'editable'}
                onClick={() => setShareMode('editable')}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-[background-color,border-color] duration-150 cursor-pointer ${
                  shareMode === 'editable'
                    ? 'border-[#007AFF] bg-white/78 dark:bg-white/[0.16] backdrop-blur-md shadow-xs ring-1 ring-[#007AFF]/25'
                    : 'ios-glass-tile hover:bg-white/70 dark:hover:bg-white/[0.10]'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    shareMode === 'editable'
                      ? 'bg-[#007AFF] text-white'
                      : 'bg-black/[0.06] dark:bg-white/[0.1] text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-[#1C1C1E] dark:text-white">
                    Bisa Diedit (Kolaborasi)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    Penerima bisa mengimpor &amp; mengubah angka proyek.
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={shareMode === 'readonly'}
                onClick={() => setShareMode('readonly')}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-[background-color,border-color] duration-150 cursor-pointer ${
                  shareMode === 'readonly'
                    ? 'border-[#D97706] dark:border-[#FBBF24] bg-white/78 dark:bg-white/[0.16] backdrop-blur-md shadow-xs ring-1 ring-[#D97706]/25'
                    : 'ios-glass-tile hover:bg-white/70 dark:hover:bg-white/[0.10]'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    shareMode === 'readonly'
                      ? 'bg-[#D97706] text-white'
                      : 'bg-black/[0.06] dark:bg-white/[0.1] text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-[#1C1C1E] dark:text-white">
                    Hanya-Baca (Presentasi)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    Aman untuk investor: hanya lihat Ringkasan, Grafik &amp; Ekspor.
                  </span>
                </span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={urlInputRef}
                type="text"
                readOnly
                value={isGeneratingUrl ? 'Menyiapkan link proyek...' : shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Link berbagi proyek"
                className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border ios-glass-input text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
              />
              <button
                type="button"
                disabled={!shareUrl || isGeneratingUrl}
                onClick={handleCopyLink}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold active:scale-[0.97] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  copied
                    ? 'bg-[#34C759] text-white'
                    : 'bg-[#007AFF] text-white hover:bg-[#0062CC]'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copied ? (
                    <motion.span
                      key="copied-state"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{ duration: 0.11, ease: PROMOTION_EASE }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Link Tersalin!</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key="copy-state"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{ duration: 0.11, ease: PROMOTION_EASE }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Copy className="w-4 h-4" aria-hidden="true" />
                      <span>Salin Link</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            </div>
          </section>

          {/* Section 2: Ekspor ke File (.json) */}
          <section className="rounded-2xl ios-glass-tile p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Download className="w-4 h-4 text-[#34C759] dark:text-[#30D158] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. Ekspor File Data (.json) — Cocok untuk Backup / Proyek Besar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Unduh seluruh data proyek menjadi file <span className="font-mono">.feasibility.json</span> untuk dikirim ke rekan kerja agar bisa diimpor ulang tanpa batas ukuran.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadProjectFile(activeState);
                  onNotify?.(`File proyek "${projectName}" berhasil diunduh`);
                  setStatusMessage({
                    type: 'success',
                    text: `File proyek "${projectName}" berhasil diekspor dan siap dikirim.`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-xl bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#15803D] dark:text-[#30D158] text-xs font-semibold hover:bg-[#34C759]/25 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Ekspor Proyek Ini (.json)</span>
              </button>

              {projects.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    downloadAllProjectsFile(projects);
                    onNotify?.(`Seluruh ${projects.length} proyek berhasil diunduh`);
                    setStatusMessage({
                      type: 'success',
                      text: `Seluruh ${projects.length} proyek berhasil diekspor ke dalam satu file.`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-xl ios-glass-control text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4" aria-hidden="true" />
                  <span>Ekspor Semua Proyek ({projects.length})</span>
                </button>
              )}
            </div>
          </section>

          {/* Section 3: Impor Data dari File (.json) */}
          <section className="rounded-2xl ios-glass-tile p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Upload className="w-4 h-4 text-[#5856D6] dark:text-[#A78BFA] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  3. Impor File Proyek dari Orang Lain
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih file <span className="font-mono">.feasibility.json</span> atau <span className="font-mono">.json</span> yang Anda terima untuk langsung membukanya di kalkulator.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="project-import-mode"
                  checked={importMode === 'new'}
                  onChange={() => setImportMode('new')}
                  className="accent-[#007AFF]"
                />
                <span>Tambahkan sebagai proyek baru</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="project-import-mode"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="accent-[#007AFF]"
                />
                <span>Ganti proyek yang sedang dibuka</span>
              </label>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-xl bg-[#5856D6] text-white text-xs font-semibold hover:bg-[#4B49B8] transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Pilih & Impor File (.json)</span>
              </button>
            </div>
          </section>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
