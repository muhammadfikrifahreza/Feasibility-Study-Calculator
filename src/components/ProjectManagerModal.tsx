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

  if (!isOpen) return null;

  const toggleSelectedForCompare = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridStrokeColor = isDark ? '#2C2C2E' : '#e2e8f0';
  const tooltipStyle = {
    borderRadius: '12px',
    border: isDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid rgba(0,0,0,0.08)',
    backgroundColor: isDark ? '#1C1C1E' : '#ffffff',
    color: isDark ? '#f8fafc' : '#0f172a',
    fontSize: '13px',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-3 sm:p-6 overscroll-contain print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-manager-title"
    >
      <div className="bg-white dark:bg-[#121722] border border-slate-900/[0.1] dark:border-white/[0.1] rounded-[18px] shadow-[0_24px_60px_rgba(15,23,42,0.28)] w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden overscroll-contain">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-900/[0.07] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="project-manager-title"
              className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-white"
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
            className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Segmented Control Tabs */}
        <div className="px-5 pt-3 pb-2">
          <div className="bg-[#E5E5EA]/90 dark:bg-[#2C2C2E] rounded-[13px] p-1 grid grid-cols-2 gap-1 max-w-md">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                tab === 'list'
                  ? 'bg-white dark:bg-[#1C1C1E] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
              <span>Daftar Proyek ({projects.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('compare')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-[9px] text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                tab === 'compare'
                  ? 'bg-white dark:bg-[#1C1C1E] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GitCompare className="w-4 h-4" aria-hidden="true" />
              <span>Bandingkan Proyek</span>
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
          {tab === 'list' ? (
            <>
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileJson className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                  <span>Ekspor / Impor File (.json)</span>
                </button>
              </div>

              {/* Project List */}
              <div className="space-y-3">
                {evaluatedProjects.map(({ project, result }) => {
                  const isActive = project.id === activeProjectId;
                  return (
                    <div
                      key={project.id}
                      data-testid={`saved-project-card-${project.id}`}
                      className={`rounded-2xl border p-4 transition-colors ${
                        isActive
                          ? 'border-[#007AFF] bg-[#EFF6FF] dark:border-[#0A84FF] dark:bg-[#112036]'
                          : 'border-black/[0.06] dark:border-white/[0.1] bg-[#F9F9FB] dark:bg-[#2C2C2E]/60'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                              {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                            </h3>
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

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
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

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProject(project.id);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] transition-colors cursor-pointer"
                            >
                              <span>Buka Proyek</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadProjectFile(project.state)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-[#3A3A3C] transition-colors cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ekspor (.json)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateProject(project.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-[#3A3A3C] transition-colors cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Duplikat</span>
                          </button>
                          <button
                            type="button"
                            disabled={projects.length <= 1}
                            onClick={() => onDeleteProject(project.id)}
                            aria-label={`Hapus proyek ${project.state.general.projectName}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-[#FF3B30]/25 bg-[#FF3B30]/[0.08] text-[#C81E1E] dark:text-[#FF6961] text-xs font-medium hover:bg-[#FF3B30]/15 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : projects.length < 2 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-white/[0.15] p-6 text-center space-y-3">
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
            </div>
          ) : (
            <div className="space-y-4">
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
                            ? 'border-[#007AFF] bg-[#007AFF]/12 text-[#005BBF] dark:border-[#0A84FF] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]'
                            : 'border-black/[0.08] dark:border-white/[0.12] bg-[#F9F9FB] dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Check
                          className={`w-3.5 h-3.5 ${checked ? 'opacity-100' : 'opacity-25'}`}
                          aria-hidden="true"
                        />
                        <span className="truncate max-w-[200px]">
                          {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                        </span>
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
                        <tr className="bg-[#F9F9FB] dark:bg-[#2C2C2E] border-b border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200">
                          <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap min-w-[160px]">
                            Metrik Kelayakan
                          </th>
                          {comparedProjects.map(({ project }) => (
                            <th
                              key={project.id}
                              className="py-2.5 px-3 text-right font-semibold min-w-[160px]"
                            >
                              <div className="truncate max-w-[190px] ml-auto">
                                {project.state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                              </div>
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
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Periode & WACC
                          </td>
                          {comparedProjects.map(({ project }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {project.state.general.duration} Thn ·{' '}
                              {formatPercent(project.state.general.discountRate, 1)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Total Investasi Nominal
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {formatRupiah(result.totalInvestmentNominal)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Total Pendapatan Nominal
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {formatRupiah(result.totalRevenueNominal)}
                            </td>
                          ))}
                        </tr>
                        <tr className="bg-[#EFFAF3]/60 dark:bg-[#11281B]/60 font-semibold">
                          <td className="py-2 px-3 text-slate-900 dark:text-white whitespace-nowrap">
                            Net Present Value (NPV)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                result.npv > 0
                                  ? 'text-[#15803D] dark:text-[#30D158]'
                                  : 'text-[#C81E1E] dark:text-[#FF6961]'
                              }`}
                            >
                              {formatRupiah(result.npv)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Internal Rate of Return (IRR)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.irr.value !== null
                                ? formatPercent(result.irr.value)
                                : 'Tidak ditemukan'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Payback (Sederhana)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.simplePayback.formatted}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Payback (Terdiskonto)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {result.discountedPayback.formatted}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Profitability Index (PI)
                          </td>
                          {comparedProjects.map(({ project, result }) => (
                            <td
                              key={project.id}
                              className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap"
                            >
                              {formatIndex(result.pi)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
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
                  <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.1] p-4 bg-[#F9F9FB] dark:bg-[#2C2C2E]/40">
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
                            isAnimationActive={false}
                          />
                          <Bar
                            dataKey="Total Investasi"
                            fill="#FF9500"
                            radius={[5, 5, 0, 0]}
                            isAnimationActive={false}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
