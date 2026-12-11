import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RotateCcw,
  Database,
  AlertTriangle,
  Moon,
  Sun,
  FolderKanban,
  Sparkles,
  Share2,
  CheckCircle2,
  Check,
  X,
  TrendingUp,
  BarChart3,
  LayoutDashboard,
  MoreHorizontal,
  Presentation,
} from 'lucide-react';
import type { ForeignCurrencyCode, ProjectState, SavedProject } from './types/feasibility';
import {
  calculateFeasibility,
  validateProjectState,
} from './utils/feasibilityEngine';
import {
  resizeInvestmentItemForDuration,
  resizeOperatingItemForDuration,
} from './utils/unitPricing';
import {
  createAlternativeSampleProjectState,
  createEmptyNotes,
  createEmptyProjectState,
  createSampleProjectState,
} from './utils/sampleData';
import {
  ACTIVE_PROJECT_STORAGE_KEY,
  PROJECTS_STORAGE_KEY,
  duplicateSavedProject,
  generateProjectId,
  loadInitialProjectWorkspace,
  normalizeProjectNotes,
  normalizeProjectState,
} from './utils/projectStorage';
import {
  fetchLiveExchangeRates,
  type LiveExchangeRatesResponse,
} from './utils/exchangeRatesClient';
import { SummaryBar } from './components/SummaryBar';
import { GeneralParamsStep } from './components/steps/GeneralParamsStep';
import { RevenueStep } from './components/steps/RevenueStep';
import { InvestmentStep } from './components/steps/InvestmentStep';
import { OpexStep } from './components/steps/OpexStep';
import { ResultsAnalysisStep } from './components/steps/ResultsAnalysisStep';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { PrintReport } from './components/PrintReport';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { AiDocumentImportModal } from './components/AiDocumentImportModal';
import { ShareSaveModal } from './components/ShareSaveModal';
import { PitchViewModal } from './components/PitchViewModal';
import {
  clearShareTokenFromLocation,
  decodeProjectShareToken,
  extractShareTokenFromLocation,
} from './utils/projectShare';

const THEME_STORAGE_KEY = 'feasibility_study_theme_v1';

const STEPS = [
  { id: 0, title: 'Ringkasan', shortLabel: 'Ringkasan' },
  { id: 1, title: 'Info & Asumsi Dasar', shortLabel: 'Info Dasar' },
  { id: 2, title: 'Proyeksi Pendapatan', shortLabel: 'Pendapatan' },
  { id: 3, title: 'Biaya Investasi', shortLabel: 'Investasi' },
  { id: 4, title: 'Biaya Operasional', shortLabel: 'Biaya Ops' },
  { id: 5, title: 'Hasil & Grafik', shortLabel: 'Hasil & Grafik' },
] as const;

function loadInitialDarkMode(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage issues
  }
  return false;
}

export default function App() {
  const [workspace, setWorkspace] = useState<{
    projects: SavedProject[];
    activeProjectId: string;
  }>(() => loadInitialProjectWorkspace());
  const [isDark, setIsDark] = useState<boolean>(() => loadInitialDarkMode());
  const [activeStep, setActiveStep] = useState<number>(0);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [isProjectsModalOpen, setIsProjectsModalOpen] = useState<boolean>(false);
  const [isAiImportOpen, setIsAiImportOpen] = useState<boolean>(false);
  const [isShareSaveOpen, setIsShareSaveOpen] = useState<boolean>(false);
  const [isPitchViewOpen, setIsPitchViewOpen] = useState<boolean>(false);
  const [sharedBanner, setSharedBanner] = useState<string | null>(null);
  const [chartBuilderSignal, setChartBuilderSignal] = useState<number>(0);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [isRefreshingRates, setIsRefreshingRates] = useState<boolean>(false);
  const [rateRefreshError, setRateRefreshError] = useState<string | null>(null);
  const latestLiveRatesRef = useRef<LiveExchangeRatesResponse | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMoreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isMoreMenuOpen]);

  const handleOpenChartBuilder = () => {
    setIsMoreMenuOpen(false);
    setActiveStep(5);
    setChartBuilderSignal((prev) => prev + 1);
    window.setTimeout(() => {
      document.getElementById('custom-chart-builder')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 90);
  };

  const activeProject = useMemo(
    () =>
      workspace.projects.find((p) => p.id === workspace.activeProjectId) ??
      workspace.projects[0],
    [workspace],
  );
  const state = activeProject.state;

  const setState = (updater: ProjectState | ((prev: ProjectState) => ProjectState)) => {
    setWorkspace((prev) => {
      const targetId =
        prev.projects.find((p) => p.id === prev.activeProjectId)?.id ??
        prev.projects[0].id;
      const now = new Date().toISOString();
      return {
        ...prev,
        projects: prev.projects.map((proj) => {
          if (proj.id !== targetId) return proj;
          const nextState =
            typeof updater === 'function' ? updater(proj.state) : updater;
          return {
            ...proj,
            updatedAt: now,
            state: nextState,
          };
        }),
      };
    });
  };

  // Sync dark mode class and theme-color meta tag on <html> and persist preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0B0E14' : '#F6F7F9');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage issues
    }
  }, [isDark]);

  // Auto-save multi-project workspace to localStorage whenever workspace changes
  useEffect(() => {
    try {
      window.localStorage.setItem(
        PROJECTS_STORAGE_KEY,
        JSON.stringify(workspace.projects),
      );
      window.localStorage.setItem(
        ACTIVE_PROJECT_STORAGE_KEY,
        workspace.activeProjectId,
      );
    } catch {
      // Ignore storage quota issues silently
    }
  }, [workspace]);

  // Load shared project if opened via a #share=... or ?share=... URL
  useEffect(() => {
    let active = true;

    const handleShareUrl = async () => {
      const token = extractShareTokenFromLocation();
      if (!token) return;
      const decodedState = await decodeProjectShareToken(token);
      if (!active || !decodedState) return;

      const importedProject: SavedProject = {
        id: generateProjectId(),
        updatedAt: new Date().toISOString(),
        state: normalizeProjectState(decodedState),
      };

      setWorkspace((prev) => ({
        projects: [...prev.projects, importedProject],
        activeProjectId: importedProject.id,
      }));
      setActiveStep(1);
      setConfirmReset(false);
      clearShareTokenFromLocation();
      setSharedBanner(
        `Proyek bersama "${importedProject.state.general.projectName}" berhasil dibuka dan tersimpan ke daftar proyek Anda.`,
      );
    };

    void handleShareUrl();
    const onHashChange = () => {
      void handleShareUrl();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Automatically fetch latest market exchange rates on initial load and apply to auto-mode projects
  useEffect(() => {
    let active = true;

    const loadInitialRates = async () => {
      try {
        const live = await fetchLiveExchangeRates(false);
        if (!active) return;
        latestLiveRatesRef.current = live;
        setRateRefreshError(null);
        setWorkspace((prev) => ({
          ...prev,
          projects: prev.projects.map((proj) => {
            if (proj.state.general.exchangeRateMode === 'manual') {
              return proj;
            }
            return {
              ...proj,
              state: {
                ...proj.state,
                general: {
                  ...proj.state.general,
                  exchangeRates: { ...live.rates },
                  usdToIdrRate: live.rates.USD,
                  exchangeRateMode: 'auto',
                  exchangeRatesUpdatedAt: live.updatedAt,
                  exchangeRatesSource: live.source,
                },
              },
            };
          }),
        }));
      } catch {
        // Keep existing or default fallback rates silently on initial background load
      }
    };

    void loadInitialRates();
    return () => {
      active = false;
    };
  }, []);

  const handleRefreshExchangeRates = async () => {
    setIsRefreshingRates(true);
    setRateRefreshError(null);
    try {
      const live = await fetchLiveExchangeRates(true);
      latestLiveRatesRef.current = live;
      setState((prev) => ({
        ...prev,
        general: {
          ...prev.general,
          exchangeRates: { ...live.rates },
          usdToIdrRate: live.rates.USD,
          exchangeRateMode: 'auto',
          exchangeRatesUpdatedAt: live.updatedAt,
          exchangeRatesSource: live.source,
        },
      }));
    } catch (err) {
      setRateRefreshError(
        err instanceof Error
          ? err.message
          : 'Gagal mengambil kurs terkini. Gunakan input manual sementara.',
      );
    } finally {
      setIsRefreshingRates(false);
    }
  };

  // Real-time feasibility calculation (no "Calculate" button needed)
  const result = useMemo(() => calculateFeasibility(state), [state]);
  const validation = useMemo(() => validateProjectState(state), [state]);

  const handleDurationChange = (newDuration: number) => {
    const clamped = Math.max(1, Math.min(30, Math.round(newDuration || 1)));
    setState((prev) => ({
      ...prev,
      general: { ...prev.general, duration: clamped },
      revenues: prev.revenues.map((r) => resizeOperatingItemForDuration(r, clamped)),
      investments: prev.investments.map((inv) =>
        resizeInvestmentItemForDuration(inv, clamped),
      ),
      opex: prev.opex.map((o) => resizeOperatingItemForDuration(o, clamped)),
    }));
  };

  const applyLiveRatesIfAuto = (targetState: ProjectState): ProjectState => {
    const live = latestLiveRatesRef.current;
    if (!live || targetState.general.exchangeRateMode === 'manual') {
      return targetState;
    }
    return {
      ...targetState,
      general: {
        ...targetState.general,
        exchangeRates: { ...live.rates } as Partial<Record<ForeignCurrencyCode, number>>,
        usdToIdrRate: live.rates.USD,
        exchangeRateMode: 'auto',
        exchangeRatesUpdatedAt: live.updatedAt,
        exchangeRatesSource: live.source,
      },
    };
  };

  const handleLoadSample = () => {
    setState(applyLiveRatesIfAuto(createSampleProjectState()));
    setConfirmReset(false);
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 5000);
      return;
    }
    const empty = applyLiveRatesIfAuto(createEmptyProjectState());
    setState(empty);
    setActiveStep(1);
    setConfirmReset(false);
  };

  const handleCreateProject = (newState: ProjectState) => {
    const created: SavedProject = {
      id: generateProjectId(),
      updatedAt: new Date().toISOString(),
      state: applyLiveRatesIfAuto(newState),
    };
    setWorkspace((prev) => ({
      projects: [...prev.projects, created],
      activeProjectId: created.id,
    }));
    setActiveStep(1);
    setConfirmReset(false);
  };

  const handleDuplicateProject = (id: string) => {
    setWorkspace((prev) => {
      const target = prev.projects.find((p) => p.id === id);
      if (!target) return prev;
      const cloned = duplicateSavedProject(target);
      return {
        projects: [...prev.projects, cloned],
        activeProjectId: cloned.id,
      };
    });
  };

  const handleDeleteProject = (id: string) => {
    setWorkspace((prev) => {
      if (prev.projects.length <= 1) return prev;
      const remaining = prev.projects.filter((p) => p.id !== id);
      const nextActive =
        prev.activeProjectId === id ? remaining[0].id : prev.activeProjectId;
      return {
        projects: remaining,
        activeProjectId: nextActive,
      };
    });
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0B0E14] text-[#0F172A] dark:text-[#F1F5F9] flex flex-col transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#1D4ED8] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Langsung ke konten utama
      </a>

      {/* Institutional Top Navigation Bar */}
      <header className="bg-white/92 dark:bg-[#121722]/92 backdrop-blur-xl border-b border-slate-900/[0.08] dark:border-white/[0.08] print:hidden transition-colors relative z-40">
        <div className="max-w-[1360px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-2.5 space-y-2 sm:space-y-0">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Left: Brand & Desktop Active Project Switcher */}
            <div className="flex items-center gap-3 min-w-0 flex-1 sm:flex-initial">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveStep(0);
                }}
                className="inline-flex items-center gap-2.5 group min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA]"
              >
                <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#0F172A] dark:bg-[#1D4ED8] text-white flex items-center justify-center shadow-xs group-hover:bg-[#1D4ED8] dark:group-hover:bg-[#2563EB] transition-colors shrink-0">
                  <TrendingUp className="w-4 h-4 sm:w-4.5 sm:h-4.5" aria-hidden="true" />
                </span>
                <span className="flex flex-col min-w-0">
                  <span
                    translate="no"
                    className="text-sm sm:text-base font-extrabold font-kpi tracking-tight text-[#0F172A] dark:text-white leading-tight truncate"
                  >
                    Feasibility Study
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight hidden md:block">
                    Kalkulator Kelayakan Bisnis
                  </span>
                </span>
              </a>

              <span
                aria-hidden="true"
                className="hidden sm:inline-block w-px h-5 bg-slate-900/[0.1] dark:bg-white/[0.12] shrink-0"
              />

              <button
                type="button"
                onClick={() => setIsProjectsModalOpen(true)}
                title="Kelola daftar proyek atau bandingkan proyek"
                className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 min-h-[38px] rounded-[10px] bg-slate-100/90 dark:bg-white/[0.06] border border-slate-900/[0.06] dark:border-white/[0.08] hover:bg-slate-200/75 dark:hover:bg-white/[0.1] text-left transition-colors min-w-0 max-w-[220px] md:max-w-[300px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA]"
              >
                <FolderKanban className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                  {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  ({workspace.projects.length})
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Right: Primary Actions + Overflow Menu + Theme Toggle */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-label="Impor otomatis dari dokumen dengan AI"
                title="Impor Dokumen AI"
                onClick={() => setIsAiImportOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:px-3 sm:py-1.5 sm:min-h-[38px] rounded-[10px] border border-slate-900/[0.09] dark:border-white/[0.1] bg-white dark:bg-white/[0.04] text-[#0F172A] dark:text-slate-100 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-white/[0.09] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA]"
              >
                <Sparkles className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Impor AI</span>
              </button>

              <button
                type="button"
                aria-label="Simpan dan bagikan proyek"
                title="Simpan & Bagikan"
                onClick={() => setIsShareSaveOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 w-9 h-9 min-[410px]:w-auto min-[410px]:px-3 sm:px-3.5 sm:py-1.5 sm:min-h-[38px] rounded-[10px] bg-[#1D4ED8] dark:bg-[#2563EB] text-white text-xs sm:text-sm font-semibold hover:bg-[#1E40AF] dark:hover:bg-[#3B82F6] shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#121722]"
              >
                <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Simpan & Bagikan</span>
                <span className="hidden min-[410px]:inline sm:hidden">Bagikan</span>
              </button>

              {/* Overflow Menu: Chart Builder, Sample Data, Reset */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  aria-label="Alat dan opsi lainnya"
                  aria-expanded={isMoreMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:px-3 sm:py-1.5 sm:min-h-[38px] sm:min-w-[38px] rounded-[10px] border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA] ${
                    isMoreMenuOpen
                      ? 'bg-slate-200/80 dark:bg-white/[0.12] border-slate-900/[0.1] dark:border-white/[0.14] text-[#0F172A] dark:text-white'
                      : 'bg-slate-100/85 dark:bg-white/[0.05] border-slate-900/[0.06] dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">Alat</span>
                </button>

                {isMoreMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 rounded-[14px] bg-white dark:bg-[#171E2E] border border-slate-900/[0.1] dark:border-white/[0.12] shadow-[0_12px_32px_rgba(15,23,42,0.14)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.45)] p-1.5 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsPitchViewOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-[10px] text-left text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                    >
                      <Presentation className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
                      <span>Mode Presentasi (Pitch)</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenChartBuilder}
                      className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-[10px] text-left text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                    >
                      <BarChart3 className="w-4 h-4 text-[#047857] dark:text-[#34D399] shrink-0" aria-hidden="true" />
                      <span>Buat Grafik Kustom</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleLoadSample();
                        setIsMoreMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-[10px] text-left text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                    >
                      <Database className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
                      <span>Muat Contoh Data Proyek</span>
                    </button>

                    <div className="my-1 border-t border-slate-900/[0.07] dark:border-white/[0.08]" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        if (confirmReset) {
                          handleReset();
                          setIsMoreMenuOpen(false);
                        } else {
                          handleReset();
                        }
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 min-h-[38px] rounded-[10px] text-left text-xs sm:text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BE123C] ${
                        confirmReset
                          ? 'bg-[#BE123C] text-white'
                          : 'text-[#BE123C] dark:text-[#FB7185] hover:bg-[#BE123C]/10'
                      }`}
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{confirmReset ? 'Klik Lagi untuk Reset Kosong' : 'Reset Data Proyek'}</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsDark((prev) => !prev)}
                aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                aria-pressed={isDark}
                title={isDark ? 'Mode Terang' : 'Mode Gelap'}
                className="inline-flex items-center justify-center w-9 h-9 sm:w-[38px] sm:h-[38px] rounded-[10px] border border-slate-900/[0.06] dark:border-white/[0.08] bg-slate-100/85 dark:bg-white/[0.05] text-slate-700 dark:text-slate-100 hover:bg-slate-200/75 dark:hover:bg-white/[0.1] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA]"
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Active Project Switcher Row */}
          <button
            type="button"
            onClick={() => setIsProjectsModalOpen(true)}
            title="Kelola daftar proyek atau bandingkan proyek"
            className="sm:hidden w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[38px] rounded-[10px] bg-slate-100 dark:bg-white/[0.06] border border-slate-900/[0.06] dark:border-white/[0.08] hover:bg-slate-200/70 dark:hover:bg-white/[0.1] text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <FolderKanban className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              <span className="truncate text-xs font-semibold text-[#0F172A] dark:text-white">
                {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              <span>{workspace.projects.length} proyek</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </span>
          </button>
        </div>
      </header>

      {/* Persistent Compact Real-Time Feasibility Strip (hidden on Dashboard) */}
      {activeStep !== 0 && (
        <SummaryBar
          result={result}
          discountRate={state.general.discountRate}
          projectName={state.general.projectName}
          displayCurrency={state.general.displayCurrency}
          usdToIdrRate={state.general.usdToIdrRate}
          exchangeRates={state.general.exchangeRates}
        />
      )}

      {/* Main Content */}
      <main
        id="main-content"
        className="flex-1 max-w-[1360px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5 print:hidden"
      >
        {/* Unified Institutional Step Navigation Rail */}
        <nav
          aria-label="Langkah Analisis Kelayakan"
          className="bg-white dark:bg-[#121722] border border-slate-900/[0.08] dark:border-white/[0.08] rounded-[14px] p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-x-auto no-scrollbar transition-colors"
        >
          <ol className="flex items-center gap-1 min-w-max sm:grid sm:grid-cols-6">
            {STEPS.map((step) => {
              const isActive = activeStep === step.id;
              const isPassed = step.id > 0 && activeStep > step.id;
              const hasStepError =
                (step.id === 1 && Object.keys(validation.general).length > 0) ||
                (step.id === 2 && Object.keys(validation.revenues).length > 0) ||
                (step.id === 3 && Object.keys(validation.investments).length > 0) ||
                (step.id === 4 &&
                  (Object.keys(validation.opex).length > 0 ||
                    Boolean(validation.general.revenueSharingRate)));

              return (
                <li key={step.id} className="flex-1">
                  <button
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    onClick={() => setActiveStep(step.id)}
                    className={`w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-[10px] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA] ${
                      isActive
                        ? 'bg-[#0F172A] dark:bg-[#1D4ED8] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    {step.id === 0 ? (
                      <LayoutDashboard
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? 'text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold tabular-nums transition-colors ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : isPassed && !hasStepError
                            ? 'bg-[#059669]/15 text-[#047857] dark:bg-[#34D399]/20 dark:text-[#34D399]'
                            : 'bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isPassed && !hasStepError ? (
                          <Check className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          step.id
                        )}
                      </span>
                    )}
                    <span>{step.shortLabel}</span>
                    {hasStepError && (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#FDA4AF]' : 'text-[#BE123C] dark:text-[#FB7185]'
                        }`}
                        aria-label="Ada input perlu diperbaiki"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Shared Project Confirmation Banner */}
        {sharedBanner && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[14px] border border-[#059669]/25 bg-[#ECFDF5] dark:bg-[#0B261F] px-4 py-3 text-xs sm:text-sm text-[#047857] dark:text-[#34D399] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{sharedBanner}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveStep(0);
                  setSharedBanner(null);
                }}
                className="px-3 py-1.5 rounded-[8px] bg-[#047857] text-white text-xs font-semibold hover:bg-[#065F46] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857]"
              >
                Lihat Dashboard
              </button>
              <button
                type="button"
                onClick={() => setSharedBanner(null)}
                aria-label="Tutup notifikasi"
                className="p-1.5 rounded-[8px] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Global Validation Warning Banner if any errors exist */}
        {validation.hasErrors && (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-[14px] border border-[#BE123C]/25 bg-[#FFF1F2] dark:bg-[#2A1219] px-4 py-3 text-xs sm:text-sm text-[#BE123C] dark:text-[#FB7185] flex items-center gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Terdapat input yang tidak valid (angka negatif atau kolom wajib kosong). Periksa kolom bertanda merah untuk memastikan hasil akurat.
            </span>
          </div>
        )}

        {/* Active Step View */}
        {activeStep === 0 && (
          <ExecutiveDashboard
            state={state}
            result={result}
            isDark={isDark}
            onNavigateStep={(step) => setActiveStep(step)}
            onOpenChartBuilder={handleOpenChartBuilder}
            onOpenPitchView={() => setIsPitchViewOpen(true)}
            onChangeDisplayCurrency={(displayCurrency) =>
              setState((prev) => ({
                ...prev,
                general: { ...prev.general, displayCurrency },
              }))
            }
          />
        )}

        {activeStep === 1 && (
          <GeneralParamsStep
            general={state.general}
            notes={normalizeProjectNotes(state.notes ?? createEmptyNotes())}
            errors={validation.general}
            onChange={(updated) =>
              setState((prev) => ({
                ...prev,
                general: { ...prev.general, ...updated },
              }))
            }
            onNotesChange={(updatedNotes) =>
              setState((prev) => ({
                ...prev,
                notes: updatedNotes,
              }))
            }
            onDurationChange={handleDurationChange}
            onOpenAiImport={() => setIsAiImportOpen(true)}
            onRefreshExchangeRates={handleRefreshExchangeRates}
            isRefreshingRates={isRefreshingRates}
            rateRefreshError={rateRefreshError}
          />
        )}

        {activeStep === 2 && (
          <RevenueStep
            revenues={state.revenues}
            duration={state.general.duration}
            baseYear={state.general.baseYear}
            usdToIdrRate={state.general.usdToIdrRate}
            exchangeRates={state.general.exchangeRates}
            errors={validation.revenues}
            onChange={(revenues) => setState((prev) => ({ ...prev, revenues }))}
          />
        )}

        {activeStep === 3 && (
          <InvestmentStep
            investments={state.investments}
            initialWorkingCapital={state.general.initialWorkingCapital}
            returnWorkingCapital={state.general.returnWorkingCapital}
            duration={state.general.duration}
            baseYear={state.general.baseYear}
            usdToIdrRate={state.general.usdToIdrRate}
            exchangeRates={state.general.exchangeRates}
            workingCapitalError={validation.general.initialWorkingCapital}
            errors={validation.investments}
            onInvestmentsChange={(investments) =>
              setState((prev) => ({ ...prev, investments }))
            }
            onWorkingCapitalChange={(initialWorkingCapital, returnWorkingCapital) =>
              setState((prev) => ({
                ...prev,
                general: {
                  ...prev.general,
                  initialWorkingCapital,
                  returnWorkingCapital,
                },
              }))
            }
          />
        )}

        {activeStep === 4 && (
          <OpexStep
            opex={state.opex}
            duration={state.general.duration}
            baseYear={state.general.baseYear}
            usdToIdrRate={state.general.usdToIdrRate}
            exchangeRates={state.general.exchangeRates}
            errors={validation.opex}
            enableRevenueSharing={Boolean(state.general.enableRevenueSharing)}
            revenueSharingRate={state.general.revenueSharingRate ?? 0}
            revenueSharingError={validation.general.revenueSharingRate}
            revenueSharingYearly={result.cashFlows.slice(1).map((cf) => cf.revenueSharing)}
            grossRevenueYearly={result.cashFlows.slice(1).map((cf) => cf.totalRevenue)}
            onChange={(opex) => setState((prev) => ({ ...prev, opex }))}
            onRevenueSharingChange={(enableRevenueSharing, revenueSharingRate) =>
              setState((prev) => ({
                ...prev,
                general: {
                  ...prev.general,
                  enableRevenueSharing,
                  revenueSharingRate,
                },
              }))
            }
          />
        )}

        {activeStep === 5 && (
          <ResultsAnalysisStep
            state={state}
            result={result}
            isDark={isDark}
            onNavigateStep={(step) => setActiveStep(step)}
            onChangeCustomCharts={(customCharts) =>
              setState((prev) => ({ ...prev, customCharts }))
            }
            chartBuilderOpenSignal={chartBuilderSignal}
            onOpenPitchView={() => setIsPitchViewOpen(true)}
          />
        )}

        {/* Step Navigation Footer */}
        <div className="flex items-center justify-between gap-3 pt-3 pb-4 border-t border-slate-900/[0.07] dark:border-white/[0.07]">
          <button
            type="button"
            disabled={activeStep === 0}
            onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[11px] border border-slate-900/[0.09] dark:border-white/[0.1] bg-white dark:bg-[#121722] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] dark:focus-visible:ring-[#60A5FA]"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span>Sebelumnya</span>
          </button>

          <span className="hidden sm:inline-block text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {activeStep === 0 ? 'Ringkasan Eksekutif' : `Langkah ${activeStep} dari 5`}
          </span>

          {activeStep < 5 ? (
            <button
              type="button"
              onClick={() => setActiveStep((prev) => Math.min(5, prev + 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[11px] bg-[#1D4ED8] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1E40AF] dark:hover:bg-[#3B82F6] shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0E14]"
            >
              <span>Lanjut: {STEPS[activeStep + 1]?.title}</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveStep(0)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[11px] border border-slate-900/[0.09] dark:border-white/[0.1] bg-white dark:bg-[#121722] text-sm font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-slate-50 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <span>Kembali ke Ringkasan</span>
            </button>
          )}
        </div>
      </main>

      {/* Print-only executive report */}
      <PrintReport state={state} result={result} />

      {/* Multi-Project Manager & Comparison Modal */}
      <ProjectManagerModal
        isOpen={isProjectsModalOpen}
        isDark={isDark}
        projects={workspace.projects}
        activeProjectId={activeProject.id}
        onClose={() => setIsProjectsModalOpen(false)}
        onSelectProject={(id) => {
          setWorkspace((prev) => ({ ...prev, activeProjectId: id }));
          setConfirmReset(false);
        }}
        onCreateBlankProject={() => handleCreateProject(createEmptyProjectState())}
        onCreateAlternativeSample={() =>
          handleCreateProject(createAlternativeSampleProjectState())
        }
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onOpenExportImport={() => setIsShareSaveOpen(true)}
      />

      {/* Save, Export/Import JSON & Share Link Modal */}
      <ShareSaveModal
        isOpen={isShareSaveOpen}
        activeState={state}
        projects={workspace.projects}
        onClose={() => setIsShareSaveOpen(false)}
        onImportProjectsAsNew={(importedStates) => {
          const now = new Date().toISOString();
          const createdProjects: SavedProject[] = importedStates.map((item) => ({
            id: generateProjectId(),
            updatedAt: now,
            state: normalizeProjectState(item),
          }));
          if (createdProjects.length === 0) return;
          setWorkspace((prev) => ({
            projects: [...prev.projects, ...createdProjects],
            activeProjectId: createdProjects[createdProjects.length - 1].id,
          }));
          setActiveStep(1);
          setConfirmReset(false);
        }}
        onReplaceCurrentProject={(importedState) => {
          setState(normalizeProjectState(importedState));
          setActiveStep(1);
          setConfirmReset(false);
        }}
      />

      {/* Optional AI Document Import Modal */}
      <AiDocumentImportModal
        isOpen={isAiImportOpen}
        onClose={() => setIsAiImportOpen(false)}
        onApplyToCurrentProject={(importedState) => {
          setState(normalizeProjectState(importedState));
          setActiveStep(1);
          setConfirmReset(false);
        }}
        onCreateNewProject={(importedState) => {
          handleCreateProject(normalizeProjectState(importedState));
        }}
      />

      {/* Interactive 5-Slide Pitch Presentation Overlay */}
      <PitchViewModal
        isOpen={isPitchViewOpen}
        isDark={isDark}
        state={state}
        result={result}
        onClose={() => setIsPitchViewOpen(false)}
      />
    </div>
  );
}
