import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import {
  X,
  Plus,
  Copy,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  GitCompare,
  Check,
  Download,
  FileJson,
} from 'lucide-react';
import type { FeasibilityResult, SavedProject } from '../types/feasibility';
import { calculateFeasibility } from '../utils/feasibilityEngine';
import { formatIndex, formatPercent, formatRupiah } from '../utils/formatters';
import { downloadProjectFile } from '../utils/projectShare';
import { AutoScrollText } from './AutoScrollText';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING, IOS_SPRING_SHEET, IOS_SPRING_SNAPPY, PROMOTION_EASE } from './MotionPrimitives';

interface ProjectManagerModalProps {
  isOpen: boolean;
  isDark: boolean;
  projects: SavedProject[];
  activeProjectId: string;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateBlankProject: () => void;
  onCreateAlternativeSample: () => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onOpenExportImport: () => void;
}

interface EvaluatedProject {
  project: SavedProject;
  result: FeasibilityResult;
}

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  isOpen,
  isDark,
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onCreateBlankProject,
  onCreateAlternativeSample,
  onDuplicateProject,
  onDeleteProject,
  onOpenExportImport,
}) => {
  const [tab, setTab] = useState<'list' | 'compare'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    projects.slice(0, 4).map((p) => p.id),
  );

  // Keep selectedIds synced when projects are added or deleted
  useEffect(() => {
    const existingIds = new Set(projects.map((p) => p.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => existingIds.has(id));
      if (filtered.length < 2 && projects.length >= 2) {
        return projects.slice(0, 4).map((p) => p.id);
      }
      return filtered.length > 0 ? filtered : projects.slice(0, 4).map((p) => p.id);
    });
  }, [projects]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const evaluatedProjects: EvaluatedProject[] = useMemo(
    () =>
      projects.map((project) => ({
        project,
        result: calculateFeasibility(project.state),
      })),
    [projects],
  );

  const comparedProjects = useMemo(
    () => evaluatedProjects.filter((ep) => selectedIds.includes(ep.project.id)),
    [evaluatedProjects, selectedIds],
  );

  const bestNpvId = useMemo(() => {
    if (comparedProjects.length === 0) return null;
    return comparedProjects.reduce((best, curr) =>
      curr.result.npv > best.result.npv ? curr : best,
    ).project.id;
  }, [comparedProjects]);

  const comparisonChartData = useMemo(
    () =>
      comparedProjects.map(({ project, result }) => {
        const rawName = project.state.general.projectName.trim() || 'Proyek';
        const shortName = rawName.length > 22 ? `${rawName.slice(0, 20)}…` : rawName;
        return {
          name: shortName,
          NPV: Math.round(result.npv),
          'Total Investasi': Math.round(result.totalInvestmentNominal),
        };
      }),
    [comparedProjects],
  );

  const toggleSelectedForCompare = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#e2e8f0';
  const tooltipStyle = {
    borderRadius: '14px',
    border: isDark ? '1px solid rgba(255,255,255,0.18)' : '1px solid rgba(255,255,255,0.72)',
    backgroundColor: isDark ? 'rgba(24, 28, 42, 0.84)' : 'rgba(255, 255, 255, 0.84)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    color: isDark ? '#f8fafc' : '#0f172a',
    fontSize: '13px',
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="project-manager-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: PROMOTION_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-3 sm:p-6 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-manager-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="project-manager-panel"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.975, y: 6 }}
            transition={{
              opacity: { duration: 0.15, ease: PROMOTION_EASE },
              scale: IOS_SPRING_SHEET,
              y: IOS_SPRING_SHEET,
            }}
            style={{ willChange: 'transform, opacity' }}
            className="gpu-layer ios-glass-popover rounded-[26px] w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
          >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-white/50 dark:bg-white/[0.04] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="project-manager-title"
              className="text-base sm:text-lg font-bold text-[#1C1C1E] dark:text-white"
            >
              Kelola & Bandingkan Proyek
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Simpan banyak studi kelayakan sekaligus di browser Anda dan bandingkan hasilnya berdampingan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengelola proyek"
            className="w-8 h-8 rounded-full ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/85 dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Segmented Control Tabs */}
        <div className="px-5 pt-3 pb-2">
          <div className="ios-glass-nav rounded-[13px] p-1 grid grid-cols-2 gap-1 max-w-md">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`relative inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                tab === 'list'
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab === 'list' && (
                <motion.span
                  layoutId="project-mgr-tab"
                  transition={IOS_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[9px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-sm"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <FolderOpen className="w-4 h-4" aria-hidden="true" />
                <span>Daftar Proyek ({projects.length})</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('compare')}
              className={`relative inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                tab === 'compare'
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab === 'compare' && (
                <motion.span
                  layoutId="project-mgr-tab"
                  transition={IOS_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[9px] bg-white/78 dark:bg-white/[0.18] backdrop-blur-md shadow-sm"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <GitCompare className="w-4 h-4" aria-hidden="true" />
                <span>Bandingkan Proyek</span>
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
          <AnimatePresence mode="wait" initial={false}>
            {tab === 'list' ? (
              <motion.div
                key="tab-list"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: PROMOTION_EASE } }}
                exit={{ opacity: 0, y: -3, transition: { duration: 0.08, ease: 'easeIn' } }}
                className="space-y-4 gpu-layer"
              >
              {/* Quick Creation Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCreateBlankProject}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Proyek Baru (Kosong)</span>
                </button>
                <button
                  type="button"
                  onClick={onCreateAlternativeSample}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#15803D] dark:text-[#30D158] text-xs font-semibold hover:bg-[#34C759]/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Tambah Contoh: Kedai Kopi Ekspres</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenExportImport();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl ios-glass-control text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileJson className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>Ekspor / Impor File (.json)</span>
                </button>
              </div>

              {/* Project List */}
              <div className="space-y-3">
                <AnimatePresence initial={false}>
                  {evaluatedProjects.map(({ project, result }, idx) => {
                    const isActive = project.id === activeProjectId;
                    return (
                      <motion.div
                        key={project.id}
                        layout="position"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4, scale: 0.985 }}
                        whileHover={{ y: -2, transition: IOS_SPRING_SNAPPY }}
                        transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.1), ease: PROMOTION_EASE }}
                        data-testid={`saved-project-card-${project.id}`}
                        className={`gpu-layer rounded-2xl border p-4 transition-[background-color,border-color] duration-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${
                          isActive
                            ? 'border-[#007AFF]/65 bg-[#EFF6FF]/72 dark:border-[#0A84FF]/65 dark:bg-[#112036]/68 backdrop-blur-md'
                            : 'ios-glass-tile'
                        }`}
                      >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <AutoScrollText
                              as="h3"
                              className="text-sm sm:text-base font-bold text-slate-900 dark:text-white"
                            >
                              {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                            </AutoScrollText>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-[#007AFF] text-white">
                                <Check className="w-3 h-3" aria-hidden="true" />
                                <span>Aktif</span>
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                                result.overallFeasible
                                  ? 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                                  : 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                              }`}
                            >
                              {result.overallFeasible ? (
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}</span>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                            <span>
                              {project.state.general.duration} Thn · WACC{' '}
                              {formatPercent(project.state.general.discountRate, 1)}
                            </span>
                            <span>NPV: {formatRupiah(result.npv)}</span>
                            <span>
                              IRR:{' '}
                              {result.irr.value !== null
                                ? formatPercent(result.irr.value, 1)
                                : '—'}
                            </span>
                            <span>Payback: {result.simplePayback.formatted}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProject(project.id);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                            >
                              <span>Buka Proyek</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadProjectFile(project.state)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl ios-glass-control text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ekspor (.json)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateProject(project.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl ios-glass-control text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Duplikat</span>
                          </button>
                          <button
                            type="button"
                            disabled={projects.length <= 1}
                            onClick={() => onDeleteProject(project.id)}
                            aria-label={`Hapus proyek ${project.state.general.projectName}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-[#FF3B30]/25 bg-[#FF3B30]/[0.08] text-[#C81E1E] dark:text-[#FF6961] text-xs font-medium hover:bg-[#FF3B30]/15 active:scale-[0.96] disabled:opacity-40 disabled:cursor-not-allowed transition-[transform,background-color] duration-150 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
                </AnimatePresence>
              </div>
              </motion.div>
            ) : projects.length < 2 ? (
              <motion.div
                key="tab-compare-empty"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: PROMOTION_EASE } }}
                exit={{ opacity: 0, y: -3, transition: { duration: 0.08, ease: 'easeIn' } }}
                className="rounded-2xl border border-dashed border-slate-200 dark:border-white/[0.15] p-6 text-center space-y-3"
              >
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Diperlukan minimal 2 proyek tersimpan untuk dibandingkan berdampingan.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tambahkan proyek contoh kedua atau duplikat proyek Anda saat ini untuk mulai membandingkan.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onCreateAlternativeSample}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Tambah Contoh: Kedai Kopi Ekspres</span>
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="tab-compare"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.16, ease: PROMOTION_EASE } }}
                exit={{ opacity: 0, y: -3, transition: { duration: 0.08, ease: 'easeIn' } }}
                className="space-y-4 gpu-layer"
              >
              {/* Project Selector Checkboxes */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                  Pilih proyek untuk dibandingkan ({comparedProjects.length} dipilih):
                </span>
                <div className="flex flex-wrap gap-2">
                  {evaluatedProjects.map(({ project }) => {
                    const checked = selectedIds.includes(project.id);
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => toggleSelectedForCompare(project.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          checked
                            ? 'border-[#007AFF] bg-[#007AFF]/12 text-[#005BBF] dark:border-[#0A84FF] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF] backdrop-blur-sm'
                            : 'ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        <Check
                          className={`w-3.5 h-3.5 shrink-0 ${checked ? 'opacity-100' : 'opacity-25'}`}
                          aria-hidden="true"
                        />
                        <AutoScrollText className="max-w-[200px]">
                          {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                        </AutoScrollText>
                      </button>
                    );
                  })}
                </div>
              </div>

              {comparedProjects.length < 2 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih minimal 2 proyek di atas untuk melihat perbandingan metrik kelayakan.
                </p>
              ) : (
                <>
                  {/* Side-by-side Comparison Table */}
                  <div className="overflow-x-auto border border-black/[0.06] dark:border-white/[0.1] rounded-2xl">
                    <table className="w-full border-collapse text-xs sm:text-sm" data-testid="project-compare-table">
                      <thead>
                        <tr className="bg-white/60 dark:bg-white/[0.04] backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-200">
                          <th className="sticky left-0 z-10 bg-white/82 dark:bg-[#161B28]/84 backdrop-blur-md py-2.5 px-3 text-left font-semibold whitespace-nowrap min-w-[160px] border-r border-slate-200/80 dark:border-white/[0.1]">
                            Metrik Kelayakan
                          </th>
                          {comparedProjects.map(({ project }) => (
                            <th
                              key={project.id}
                              className="py-2.5 px-3 text-right font-semibold min-w-[160px]"
                            >
                              <AutoScrollText align="right" className="max-w-[190px] ml-auto">
                                {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                              </AutoScrollText>
                              {project.id === bestNpvId && (
                                <span className="inline-block mt-0.5 text-xs font-semibold px-1.5 py-0.5 rounded bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]">
                                  NPV Tertinggi
                                </span>
                              )}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Periode & WACC
                          </td>
                          {comparedProjects.map(({ project }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {project.state.general.duration} Thn ·{' '}
                              {formatPercent(project.state.general.discountRate, 1)}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Total Investasi Nominal
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {formatRupiah(result.totalInvestmentNominal)}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Total Pendapatan Nominal
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {formatRupiah(result.totalRevenueNominal)}
                            </td>
                          ))}
                        </tr>
                        <tr className="bg-[#EFFAF3]/68 dark:bg-[#11281B]/68 font-semibold">
                          <td className="sticky left-0 z-10 bg-[#EFFAF3]/86 dark:bg-[#11281B]/86 backdrop-blur-md py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-200/80 dark:border-white/[0.1]">
                            Net Present Value (NPV)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className={`py-2 px-3 text-right tabular-nums whitespace-nowrap ${
                                result.npv > 0
                                  ? 'text-[#15803D] dark:text-[#30D158]'
                                  : 'text-[#C81E1E] dark:text-[#FF6961]'
                              }`}
                            >
                              {formatRupiah(result.npv)}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Internal Rate of Return (IRR)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.irr.value !== null
                                ? formatPercent(result.irr.value)
                                : 'Tidak ditemukan'}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Payback (Sederhana)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.simplePayback.formatted}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Payback (Terdiskonto)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.discountedPayback.formatted}
                            </td>
                          ))}
                        </tr>
                        <tr className="ios-table-row">
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Profitability Index (PI)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {formatIndex(result.pi)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="sticky left-0 z-10 bg-white/80 dark:bg-[#161B28]/82 backdrop-blur-md py-2 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap border-r border-slate-100/80 dark:border-white/[0.08]">
                            Status Kelayakan
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td key={project.id} className="py-2 px-3 text-right whitespace-nowrap">
                              <span
                                className={`inline-block text-xs font-bold px-2 py-0.5 rounded-md ${
                                  result.overallFeasible
                                    ? 'bg-[#34C759]/15 text-[#15803D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                                    : 'bg-[#FF3B30]/15 text-[#C81E1E] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                                }`}
                              >
                                {result.overallFeasible ? 'LAYAK' : 'TIDAK LAYAK'}
                              </span>
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Bar Chart comparing NPV & Total Investment */}
                  <div className="rounded-2xl ios-glass-tile p-4">
                    <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      Perbandingan NPV vs Total Investasi Antar Proyek
                    </p>
                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={comparisonChartData}
                          margin={{ top: 10, right: 12, left: 10, bottom: 5 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={gridStrokeColor}
                            vertical={false}
                          />
                          <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} />
                          <YAxis
                            tick={{ fontSize: 12, fill: axisTickColor }}
                            width={82}
                            tickFormatter={(val: number) =>
                              formatRupiah(val, { compact: true })
                            }
                          />
                          <ReferenceLine y={0} stroke={isDark ? '#64748b' : '#94a3b8'} />
                          <RechartsTooltip
                            formatter={(value) => formatRupiah(Number(value ?? 0))}
                            contentStyle={tooltipStyle}
                          />
                          <Legend wrapperStyle={{ fontSize: '13px' }} />
                          <Bar
                            dataKey="NPV"
                            fill="#34C759"
                            radius={[5, 5, 0, 0]}
                            isAnimationActive animationDuration={340} animationEasing="ease-out"
                          />
                          <Bar
                            dataKey="Total Investasi"
                            fill="#FF9500"
                            radius={[5, 5, 0, 0]}
                            isAnimationActive animationDuration={340} animationEasing="ease-out"
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
