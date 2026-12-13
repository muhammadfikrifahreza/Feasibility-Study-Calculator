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
  MessageSquareText,
  Film,
  Image as ImageIcon,
  Eye,
  Lock,
  Copy,
} from 'lucide-react';
import type {
  CurrencyCode,
  ForeignCurrencyCode,
  ProjectState,
  RiskNote,
  SavedProject,
} from './types/feasibility';
import { buildFsAiContext } from './utils/aiProjectContext';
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
import { AiAdvisorDrawer } from './components/AiAdvisorDrawer';
import { ShareSaveModal } from './components/ShareSaveModal';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { PitchViewModal } from './components/PitchViewModal';
import { FsVideoModal } from './components/FsVideoModal';
import { VisualAssetExportModal } from './components/VisualAssetExportModal';
import type { VisualAssetId } from './utils/visualAssetSvgBuilder';
import type { AiSectionExplainRequest } from './utils/aiSectionExplain';
import { AutoScrollText } from './components/AutoScrollText';
import {
  IOS_SPRING,
  IOS_SPRING_SNAPPY,
  PROMOTION_EASE,
  ToastBanner,
  type ToastNotice,
} from './components/MotionPrimitives';
import {
  clearShareTokenFromLocation,
  decodeProjectShareToken,
  extractShareLinkFromLocation,
} from './utils/projectShare';

const THEME_STORAGE_KEY = 'feasibility_study_theme_v1';

const STEPS = [
  { id: 0, title: 'Ringkasan', shortLabel: 'Ringkasan', dotColor: 'bg-[#007AFF]', activeText: 'text-[#007AFF] dark:text-[#64D2FF]' },
  { id: 1, title: 'Info & Asumsi Dasar', shortLabel: 'Info Dasar', dotColor: 'bg-[#007AFF]', activeText: 'text-[#007AFF] dark:text-[#0A84FF]' },
  { id: 2, title: 'Proyeksi Pendapatan', shortLabel: 'Pendapatan', dotColor: 'bg-[#34C759]', activeText: 'text-[#15803D] dark:text-[#30D158]' },
  { id: 3, title: 'Biaya Investasi', shortLabel: 'Investasi', dotColor: 'bg-[#FF9500]', activeText: 'text-[#C2410C] dark:text-[#FF9F0A]' },
  { id: 4, title: 'Biaya Operasional', shortLabel: 'Biaya Ops', dotColor: 'bg-[#AF52DE]', activeText: 'text-[#7E22CE] dark:text-[#BF5AF2]' },
  { id: 5, title: 'Hasil & Grafik', shortLabel: 'Hasil & Grafik', dotColor: 'bg-[#00C7BE]', activeText: 'text-[#0F766E] dark:text-[#64D2FF]' },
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
  const [[activeStep, stepDirection], setStepState] = useState<[number, number]>([0, 1]);
  const setActiveStep = (next: number | ((prev: number) => number)) => {
    setStepState(([prev]) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      if (resolved === prev) return [prev, 0];
      return [resolved, resolved > prev ? 1 : -1];
    });
  };
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [isProjectsModalOpen, setIsProjectsModalOpen] = useState<boolean>(false);
  const [isAiImportOpen, setIsAiImportOpen] = useState<boolean>(false);
  const [isAiAdvisorOpen, setIsAiAdvisorOpen] = useState<boolean>(false);
  const [aiExplainRequest, setAiExplainRequest] =
    useState<AiSectionExplainRequest | null>(null);
  const [isShareSaveOpen, setIsShareSaveOpen] = useState<boolean>(false);
  const [isPitchViewOpen, setIsPitchViewOpen] = useState<boolean>(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState<boolean>(false);
  const [isVisualExportOpen, setIsVisualExportOpen] = useState<boolean>(false);
  const [visualExportInitialAsset, setVisualExportInitialAsset] = useState<
    VisualAssetId | undefined
  >(undefined);
  const [sharedBanner, setSharedBanner] = useState<string | null>(null);
  const [readOnlyProject, setReadOnlyProject] = useState<ProjectState | null>(null);
  const isReadOnly = readOnlyProject !== null;
  const [chartBuilderSignal, setChartBuilderSignal] = useState<number>(0);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [isRefreshingRates, setIsRefreshingRates] = useState<boolean>(false);
  const [rateRefreshError, setRateRefreshError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const latestLiveRatesRef = useRef<LiveExchangeRatesResponse | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const navStepRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const hasMountedStepRef = useRef(false);
  const skipScrollTopRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (text: string, tone: 'success' | 'info' = 'success') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hasMountedStepRef.current) {
      hasMountedStepRef.current = true;
      return;
    }
    const behavior: ScrollBehavior = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
      ? 'auto'
      : 'smooth';
    navStepRefs.current[activeStep]?.scrollIntoView({
      behavior,
      inline: 'center',
      block: 'nearest',
    });
    if (skipScrollTopRef.current) {
      skipScrollTopRef.current = false;
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeStep]);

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

  const handleOpenVisualAssets = (assetId?: VisualAssetId) => {
    setIsMoreMenuOpen(false);
    setVisualExportInitialAsset(assetId);
    setIsVisualExportOpen(true);
  };

  const handleExplainSection = (req: AiSectionExplainRequest) => {
    setIsMoreMenuOpen(false);
    setAiExplainRequest(req);
    setIsAiAdvisorOpen(true);
  };

  const handleOpenChartBuilder = () => {
    setIsMoreMenuOpen(false);
    skipScrollTopRef.current = true;
    setActiveStep(5);
    setChartBuilderSignal((prev) => prev + 1);
    const behavior: ScrollBehavior = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
      ? 'auto'
      : 'smooth';
    window.setTimeout(() => {
      document.getElementById('custom-chart-builder')?.scrollIntoView({
        behavior,
        block: 'start',
      });
    }, 260);
  };

  const handleNavigateStep = (step: number, sectionId?: string) => {
    if (isReadOnly && step !== 0 && step !== 5) return;
    if (sectionId) {
      skipScrollTopRef.current = true;
      setActiveStep(step);
      const behavior: ScrollBehavior = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches
        ? 'auto'
        : 'smooth';
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({
          behavior,
          block: 'start',
        });
      }, 260);
    } else {
      setActiveStep(step);
    }
  };

  const activeProject = useMemo(
    () =>
      workspace.projects.find((p) => p.id === workspace.activeProjectId) ??
      workspace.projects[0],
    [workspace],
  );
  const state = readOnlyProject ?? activeProject.state;

  const setState = (updater: ProjectState | ((prev: ProjectState) => ProjectState)) => {
    if (readOnlyProject !== null) return;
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

  const handleDisplayCurrencyChange = (displayCurrency: CurrencyCode) => {
    if (isReadOnly) {
      setReadOnlyProject((prev) =>
        prev ? { ...prev, general: { ...prev.general, displayCurrency } } : prev,
      );
      return;
    }
    setState((prev) => ({
      ...prev,
      general: { ...prev.general, displayCurrency },
    }));
  };

  // Sync dark mode class on <html> and persist preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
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
      const link = extractShareLinkFromLocation();
      if (!link) return;
      const decodedState = await decodeProjectShareToken(link.token);
      if (!active || !decodedState) return;
      const normalized = normalizeProjectState(decodedState);

      if (link.mode === 'readonly') {
        setReadOnlyProject(normalized);
        setActiveStep(0);
        setConfirmReset(false);
        setSharedBanner(null);
        return;
      }

      setReadOnlyProject(null);
      const importedProject: SavedProject = {
        id: generateProjectId(),
        updatedAt: new Date().toISOString(),
        state: normalized,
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

  const handleSaveReadOnlyCopy = () => {
    if (!readOnlyProject) return;
    const clonedState: ProjectState = JSON.parse(JSON.stringify(readOnlyProject));
    clonedState.general.projectName = `${clonedState.general.projectName || 'Proyek'} (Salinan)`;
    const savedCopy: SavedProject = {
      id: generateProjectId(),
      updatedAt: new Date().toISOString(),
      state: normalizeProjectState(clonedState),
    };
    setWorkspace((prev) => ({
      projects: [...prev.projects, savedCopy],
      activeProjectId: savedCopy.id,
    }));
    setReadOnlyProject(null);
    clearShareTokenFromLocation();
    setActiveStep(1);
    setConfirmReset(false);
    showToast(
      `Salinan "${savedCopy.state.general.projectName}" tersimpan dan siap diedit.`,
      'success',
    );
  };

  const handleExitReadOnly = () => {
    setReadOnlyProject(null);
    clearShareTokenFromLocation();
    setActiveStep(0);
    setConfirmReset(false);
    showToast('Kembali ke daftar proyek Anda.', 'info');
  };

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
      showToast('Kurs valas terkini berhasil diperbarui.', 'success');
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
  const firstErrorStep = useMemo(() => {
    const generalErrorKeys = Object.keys(validation.general);
    if (generalErrorKeys.some((k) => k !== 'revenueSharingRate')) return 1;
    if (Object.keys(validation.revenues).length > 0) return 2;
    if (Object.keys(validation.investments).length > 0) return 3;
    if (
      Object.keys(validation.opex).length > 0 ||
      Boolean(validation.general.revenueSharingRate)
    ) {
      return 4;
    }
    return null;
  }, [validation]);

  const visibleSteps = useMemo(
    () => (isReadOnly ? [STEPS[0], STEPS[5]] : [...STEPS]),
    [isReadOnly],
  );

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
    showToast('Contoh data proyek berhasil dimuat.', 'success');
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
    showToast('Data proyek direset menjadi kosong.', 'info');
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
    showToast('Salinan proyek berhasil dibuat.', 'success');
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

  const handleGenerateAiRisks = async (
    focusHint?: string,
  ): Promise<{ summary?: string; risks: RiskNote[] }> => {
    const projectContext = buildFsAiContext(state, result);
    const response = await fetch('/api/generate-risks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectContext,
        focusHint: focusHint?.trim() || undefined,
        existingRisks: (state.notes?.risks ?? []).map((r) => ({
          risk: r.risk,
          level: r.level,
        })),
        count: 5,
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      summary?: string;
      risks?: RiskNote[];
    };

    if (!response.ok || !Array.isArray(data.risks)) {
      throw new Error(
        data.error || 'Gagal menyusun daftar risiko dengan AI. Silakan coba lagi.',
      );
    }

    return {
      summary: data.summary,
      risks: data.risks,
    };
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate min-h-screen bg-gradient-to-br from-[#DCE9FC] via-[#EBF1FA] to-[#D7F0EC] dark:from-[#050914] dark:via-[#0B1224] dark:to-[#081A22] text-[#1C1C1E] dark:text-[#F5F5F7] flex flex-col overflow-x-clip transition-colors duration-200">
      {/* Soft Ambient iOS Glass Backdrop (Zero-blur radial gradients for 120Hz compositing) */}
      <div
        aria-hidden="true"
        className="ios-ambient-backdrop fixed inset-0 -z-10 overflow-hidden pointer-events-none print:hidden"
      >
        <div className="ios-orb-a ios-ambient-orb-sky absolute -top-48 -left-40 w-[720px] h-[720px] rounded-full" />
        <div className="ios-orb-b ios-ambient-orb-indigo absolute top-[14%] -right-44 w-[700px] h-[700px] rounded-full" />
        <div className="ios-orb-c ios-ambient-orb-teal absolute -bottom-52 left-[18%] w-[780px] h-[680px] rounded-full" />
      </div>

      {/* Clean Translucent Frosted Glass Top Bar */}
      <header className="ios-glass-bar border-b print:hidden transition-colors relative z-40">
        <div className="w-full px-3 sm:px-5 lg:px-6 py-2 sm:py-2.5 space-y-2 sm:space-y-0">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            {/* Left: Brand & Desktop Active Project Switcher */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveStep(0);
                }}
                className="inline-flex items-center gap-2 sm:gap-2.5 group min-w-0"
              >
                <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[11px] bg-gradient-to-br from-[#007AFF] via-[#2563EB] to-[#5856D6] text-white flex items-center justify-center shadow-[0_2px_8px_rgba(0,122,255,0.24)] group-hover:scale-[1.03] transition-transform duration-150 shrink-0">
                  <TrendingUp className="w-4 h-4 sm:w-4.5 sm:h-4.5" aria-hidden="true" />
                </span>
                <span className="flex flex-col min-w-0">
                  <AutoScrollText className="text-sm sm:text-lg font-bold tracking-tight text-[#1C1C1E] dark:text-white leading-tight">
                    Feasibility Study
                  </AutoScrollText>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-tight hidden md:block">
                    Kalkulator Kelayakan Bisnis
                  </span>
                </span>
              </a>

              <span
                aria-hidden="true"
                className="hidden sm:inline-block w-px h-5 bg-black/[0.08] dark:bg-white/[0.12] shrink-0"
              />

              {isReadOnly ? (
                <div
                  title="Tautan dibagikan dalam mode hanya-baca"
                  className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 min-h-[40px] rounded-[12px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 backdrop-blur-md border border-[#007AFF]/25 dark:border-[#0A84FF]/30 text-left min-w-0 max-w-[260px] md:max-w-[320px]"
                >
                  <Lock className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
                  <AutoScrollText className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                    {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                  </AutoScrollText>
                  <span className="text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] whitespace-nowrap shrink-0">
                    Hanya-Baca
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsProjectsModalOpen(true)}
                  title="Kelola daftar proyek atau bandingkan proyek"
                  className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 min-h-[40px] rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-left transition-colors min-w-0 max-w-[220px] md:max-w-[290px] cursor-pointer"
                >
                  <FolderKanban className="w-4 h-4 text-[#5856D6] dark:text-[#A78BFA] shrink-0" aria-hidden="true" />
                  <AutoScrollText className="text-sm font-semibold text-[#1C1C1E] dark:text-white">
                    {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                  </AutoScrollText>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    ({workspace.projects.length})
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Right: Primary Action + Compact Secondary Actions + Theme Toggle */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-label="Tanya AI terkait data studi kelayakan"
                title="Tanya AI FS"
                onClick={() => {
                  setAiExplainRequest(null);
                  setIsAiAdvisorOpen(true);
                }}
                className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] sm:rounded-[12px] ios-glass-control text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.97] transition-[transform,background-color] duration-150 shrink-0 cursor-pointer"
              >
                <MessageSquareText className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
              </button>

              {isReadOnly ? (
                <button
                  type="button"
                  onClick={handleSaveReadOnlyCopy}
                  className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[12px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] shadow-[0_2px_10px_rgba(0,122,255,0.28)] active:scale-[0.97] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Salin &amp; Edit</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label="Impor otomatis dari dokumen dengan AI"
                    title="Impor AI"
                    onClick={() => setIsAiImportOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:px-3 sm:py-2 sm:min-h-[40px] rounded-[11px] sm:rounded-[12px] ios-glass-control text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.97] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#5856D6] dark:text-[#A78BFA] shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Impor AI</span>
                  </button>

                  <button
                    type="button"
                    aria-label="Simpan dan bagikan proyek"
                    title="Simpan & Bagikan"
                    onClick={() => setIsShareSaveOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 w-9 h-9 min-[410px]:w-auto min-[410px]:px-3 sm:px-3.5 sm:py-2 sm:min-h-[40px] rounded-[11px] sm:rounded-[12px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] shadow-[0_2px_10px_rgba(0,122,255,0.28)] active:scale-[0.97] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Simpan & Bagikan</span>
                    <span className="hidden min-[410px]:inline sm:hidden">Bagikan</span>
                  </button>
                </>
              )}

              {/* Overflow Menu: Chart Builder, Sample Data, Reset */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  aria-label="Alat dan opsi lainnya"
                  aria-expanded={isMoreMenuOpen}
                  onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center justify-center gap-1 w-9 h-9 sm:w-auto sm:px-3 sm:py-2 sm:min-h-[40px] sm:min-w-[40px] rounded-[11px] sm:rounded-[12px] ios-glass-control text-xs sm:text-sm font-medium transition-[transform,background-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    isMoreMenuOpen
                      ? 'bg-white/90 dark:bg-white/[0.16] text-[#1C1C1E] dark:text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14]'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">Alat</span>
                </button>

              <AnimatePresence>
                {isMoreMenuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -3, transition: { duration: 0.1, ease: 'easeIn' } }}
                    transition={{
                      scale: IOS_SPRING_SNAPPY,
                      y: IOS_SPRING_SNAPPY,
                      opacity: { duration: 0.12, ease: 'easeOut' },
                    }}
                    style={{ transformOrigin: 'top right', willChange: 'transform, opacity' }}
                    className="absolute right-0 mt-2 w-60 rounded-[18px] ios-glass-dropdown p-1.5 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsPitchViewOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <Presentation className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
                      <span>Mode Presentasi (Pitch)</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        setIsVideoModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <Film className="w-4 h-4 text-[#5856D6] dark:text-[#A78BFA] shrink-0" aria-hidden="true" />
                      <span>Video Animasi Ringkas FS</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleOpenVisualAssets('kpi_scorecard')}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
                      <span>Ekspor Kartu KPI &amp; Grafik</span>
                    </button>

                    {!isReadOnly && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={handleOpenChartBuilder}
                          className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                        >
                          <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
                          <span>Buat Grafik Kustom</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            handleLoadSample();
                            setIsMoreMenuOpen(false);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-medium text-[#1C1C1E] dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                        >
                          <Database className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" aria-hidden="true" />
                          <span>Muat Contoh Data Proyek</span>
                        </button>

                        <div className="my-1 border-t border-black/[0.06] dark:border-white/[0.08]" />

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
                          className={`w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-[12px] text-left text-xs sm:text-sm font-semibold active:scale-[0.98] transition-[transform,background-color,color] duration-150 cursor-pointer ${
                            confirmReset
                              ? 'bg-[#FF3B30] text-white'
                              : 'text-[#C81E1E] dark:text-[#FF6961] hover:bg-[#FF3B30]/10'
                          }`}
                        >
                          <RotateCcw
                            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                              confirmReset ? '-rotate-45' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{confirmReset ? 'Klik Lagi untuk Reset Kosong' : 'Reset Data Proyek'}</span>
                        </button>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              aria-pressed={isDark}
              title={isDark ? 'Mode Terang' : 'Mode Gelap'}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] sm:rounded-[12px] ios-glass-control text-slate-800 dark:text-slate-100 hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.97] transition-[transform,background-color] duration-150 shrink-0 cursor-pointer overflow-hidden"
            >
              <AnimatePresence mode="wait" initial={false}>
                {isDark ? (
                  <motion.span
                    key="sun-icon"
                    initial={{ opacity: 0, rotate: -35, scale: 0.75 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 35, scale: 0.75 }}
                    transition={{ duration: 0.11, ease: PROMOTION_EASE }}
                    className="inline-flex"
                  >
                    <Sun className="w-4 h-4 text-[#FFD60A]" aria-hidden="true" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="moon-icon"
                    initial={{ opacity: 0, rotate: 35, scale: 0.75 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: -35, scale: 0.75 }}
                    transition={{ duration: 0.11, ease: PROMOTION_EASE }}
                    className="inline-flex"
                  >
                    <Moon className="w-4 h-4 text-[#5856D6]" aria-hidden="true" />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            </div>
          </div>

          {/* Mobile Active Project Switcher Row */}
          {isReadOnly ? (
            <div className="sm:hidden w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[38px] rounded-[11px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 backdrop-blur-md border border-[#007AFF]/25 dark:border-[#0A84FF]/30 text-left">
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <Lock className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
                <AutoScrollText className="text-xs font-semibold text-[#1C1C1E] dark:text-white">
                  {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                </AutoScrollText>
              </span>
              <span className="text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] shrink-0">
                Hanya-Baca
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsProjectsModalOpen(true)}
              title="Kelola daftar proyek atau bandingkan proyek"
              className="sm:hidden w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[38px] rounded-[11px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <FolderKanban className="w-3.5 h-3.5 text-[#5856D6] dark:text-[#A78BFA] shrink-0" aria-hidden="true" />
                <AutoScrollText className="text-xs font-semibold text-[#1C1C1E] dark:text-white">
                  {state.general.projectName.trim() || 'Proyek Tanpa Nama'}
                </AutoScrollText>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                <span>{workspace.projects.length} proyek</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Persistent Compact Real-Time Feasibility Strip (hidden on Dashboard) */}
      <AnimatePresence initial={false}>
        {activeStep !== 0 && (
          <motion.div
            key="summary-bar-strip"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8, transition: { duration: 0.11, ease: 'easeIn' } }}
            transition={{ duration: 0.18, ease: PROMOTION_EASE }}
            style={{ willChange: 'transform, opacity' }}
            className="sticky top-0 z-30 gpu-layer print:hidden"
          >
            <SummaryBar
              result={result}
              discountRate={state.general.discountRate}
              projectName={state.general.projectName}
              displayCurrency={state.general.displayCurrency}
              usdToIdrRate={state.general.usdToIdrRate}
              exchangeRates={state.general.exchangeRates}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-full min-w-0 px-3 sm:px-5 lg:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5 print:hidden">
        {/* Clean Frosted Glass Step Navigation Bar */}
        <nav
          aria-label="Langkah Analisis Kelayakan"
          className="ios-glass-nav rounded-[16px] p-1 overflow-x-auto transition-colors"
        >
          <ol
            className={`flex items-center gap-1 min-w-max sm:grid ${
              isReadOnly ? 'sm:grid-cols-2' : 'sm:grid-cols-6'
            }`}
          >
            {visibleSteps.map((step) => {
              const isActive = activeStep === step.id;
              const isPassed = !isReadOnly && step.id > 0 && activeStep > step.id;
              const hasStepError =
                !isReadOnly &&
                ((step.id === 1 && Object.keys(validation.general).length > 0) ||
                  (step.id === 2 && Object.keys(validation.revenues).length > 0) ||
                  (step.id === 3 && Object.keys(validation.investments).length > 0) ||
                  (step.id === 4 &&
                    (Object.keys(validation.opex).length > 0 ||
                      Boolean(validation.general.revenueSharingRate))));

              return (
                <li key={step.id} className="flex-1">
                  <button
                    ref={(el) => {
                      navStepRefs.current[step.id] = el;
                    }}
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    onClick={() => setActiveStep(step.id)}
                    className={`relative w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[42px] rounded-[12px] text-xs sm:text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-[#1C1C1E] dark:text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#1C1C1E] dark:hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="active-step-pill"
                        transition={IOS_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[12px] bg-white/72 dark:bg-white/[0.16] backdrop-blur-md border border-white/80 dark:border-white/[0.2] shadow-[0_2px_12px_rgba(15,23,42,0.08)] dark:shadow-[0_2px_12px_rgba(0,0,0,0.35)]"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center justify-center gap-2">
                      {step.id === 0 ? (
                        <LayoutDashboard
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-[#007AFF] dark:text-[#64D2FF]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                      ) : step.id === 5 && isReadOnly ? (
                        <BarChart3
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-[#0F766E] dark:text-[#64D2FF]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-xs font-bold tabular-nums transition-colors ${
                            isActive
                              ? `${step.dotColor} text-white`
                              : isPassed && !hasStepError
                              ? 'bg-[#34C759]/18 text-[#15803D] dark:bg-[#30D158]/22 dark:text-[#30D158]'
                              : 'bg-black/[0.06] dark:bg-white/[0.1] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isPassed && !hasStepError ? (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            step.id
                          )}
                        </span>
                      )}
                      <span className={isActive ? step.activeText : ''}>{step.shortLabel}</span>
                      {hasStepError && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 text-[#FF3B30] dark:text-[#FF453A]"
                          aria-label="Ada input perlu diperbaiki"
                        />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Read-Only Presentation Share Banner */}
        <AnimatePresence>
          {isReadOnly && (
            <motion.div
              key="readonly-share-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.15, ease: PROMOTION_EASE }}
              role="status"
              data-testid="readonly-share-banner"
              className="rounded-[18px] border border-[#007AFF]/25 dark:border-[#0A84FF]/35 bg-[#EFF6FF]/80 dark:bg-[#111E33]/75 backdrop-blur-xl px-4 py-3 text-xs sm:text-sm text-[#1E3A8A] dark:text-[#93C5FD] flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs"
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Eye className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <p className="leading-relaxed text-justify">
                  <strong className="font-semibold">Mode Pratinjau Hanya-Baca.</strong> Anda sedang meninjau proyek yang dibagikan tanpa mengubah asumsi sumber atau menimpa daftar proyek Anda.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSaveReadOnlyCopy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-[10px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Salin &amp; Edit Proyek</span>
                </button>
                <button
                  type="button"
                  onClick={handleExitReadOnly}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-[10px] ios-glass-control text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-white/75 dark:hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Kembali ke Proyek Saya</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Shared Project Confirmation Banner */}
        <AnimatePresence>
          {sharedBanner && (
            <motion.div
              key="shared-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.15, ease: PROMOTION_EASE }}
              role="status"
              className="rounded-[18px] border border-[#34C759]/30 bg-[#EFFAF3]/80 dark:bg-[#11281B]/75 backdrop-blur-xl px-4 py-3 text-xs sm:text-sm text-[#15803D] dark:text-[#30D158] flex items-center justify-between gap-3 shadow-xs"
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
                  className="px-3 py-1.5 rounded-[10px] bg-[#34C759] text-white text-xs font-semibold hover:bg-[#28A745] transition-colors cursor-pointer"
                >
                  Lihat Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => setSharedBanner(null)}
                  aria-label="Tutup notifikasi"
                  className="p-1.5 rounded-[10px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Global Validation Warning Banner if any errors exist */}
        <AnimatePresence>
          {!isReadOnly && validation.hasErrors && (
            <motion.div
              key="validation-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.15, ease: PROMOTION_EASE }}
              role="alert"
              className="rounded-[18px] border border-[#FF3B30]/30 bg-[#FFF5F5]/80 dark:bg-[#291517]/75 backdrop-blur-xl px-4 py-3 text-xs sm:text-sm text-[#C81E1E] dark:text-[#FF6961] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A] shrink-0" aria-hidden="true" />
                <span>
                  Terdapat input yang tidak valid (angka negatif atau kolom wajib kosong). Periksa kolom bertanda merah untuk memastikan hasil akurat.
                </span>
              </div>
              {firstErrorStep !== null && firstErrorStep !== activeStep && (
                <button
                  type="button"
                  onClick={() => setActiveStep(firstErrorStep)}
                  className="inline-flex items-center justify-center gap-1 self-start sm:self-auto px-3 py-1.5 rounded-[10px] bg-[#FF3B30] hover:bg-[#DC2626] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <span>Periksa Langkah {firstErrorStep}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Step View with Smooth 120Hz Directional Slide */}
        <AnimatePresence mode="wait" custom={stepDirection} initial={false}>
          <motion.div
            key={activeStep}
            custom={stepDirection}
            initial={{ opacity: 0, x: stepDirection * 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{
              opacity: 0,
              x: stepDirection * -10,
              transition: { duration: 0.085, ease: 'easeIn' },
            }}
            transition={{ duration: 0.2, ease: PROMOTION_EASE }}
            style={{ willChange: 'transform, opacity' }}
            className="gpu-layer"
          >
            {(activeStep === 0 || isReadOnly) && activeStep !== 5 && (
              <ExecutiveDashboard
                state={state}
                result={result}
                isDark={isDark}
                readOnly={isReadOnly}
                onNavigateStep={handleNavigateStep}
                onOpenChartBuilder={handleOpenChartBuilder}
                onOpenPitchView={() => setIsPitchViewOpen(true)}
                onOpenVideoSummary={() => setIsVideoModalOpen(true)}
                onOpenVisualAssets={handleOpenVisualAssets}
                onOpenAiAdvisor={() => {
                  setAiExplainRequest(null);
                  setIsAiAdvisorOpen(true);
                }}
                onExplainSection={handleExplainSection}
                onNotify={showToast}
                onChangeDisplayCurrency={handleDisplayCurrencyChange}
              />
            )}

        {!isReadOnly && activeStep === 1 && (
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
            onGenerateAiRisks={handleGenerateAiRisks}
            onExplainSection={() =>
              import('./utils/aiSectionExplain').then((m) =>
                handleExplainSection(m.buildGeneralParamsExplainRequest(state)),
              )
            }
          />
        )}

        {!isReadOnly && activeStep === 2 && (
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

        {!isReadOnly && activeStep === 3 && (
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

        {!isReadOnly && activeStep === 4 && (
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
                readOnly={isReadOnly}
                onNavigateStep={handleNavigateStep}
                onChangeCustomCharts={(customCharts) =>
                  setState((prev) => ({ ...prev, customCharts }))
                }
                chartBuilderOpenSignal={chartBuilderSignal}
                onOpenPitchView={() => setIsPitchViewOpen(true)}
                onOpenVideoSummary={() => setIsVideoModalOpen(true)}
                onOpenVisualAssets={handleOpenVisualAssets}
                onOpenAiAdvisor={() => {
                  setAiExplainRequest(null);
                  setIsAiAdvisorOpen(true);
                }}
                onExplainSection={handleExplainSection}
                onNotify={showToast}
                onChangeDisplayCurrency={handleDisplayCurrencyChange}
              />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Step Navigation Footer */}
        {isReadOnly ? (
          <div className="w-full max-w-full min-w-0 flex items-center justify-end sm:justify-between gap-2 sm:gap-3 pt-2 pb-2">
            <span className="hidden sm:inline-block shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">
              {activeStep === 5 ? 'Hasil & Grafik Analisis' : 'Ringkasan Eksekutif (Hanya-Baca)'}
            </span>
            {activeStep === 5 ? (
              <button
                type="button"
                onClick={() => setActiveStep(0)}
                className="w-full sm:w-auto min-w-0 max-w-full inline-flex items-center justify-center sm:justify-end gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[14px] ios-glass-control text-xs sm:text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Kembali ke Ringkasan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveStep(5)}
                className="w-full sm:w-auto min-w-0 max-w-full inline-flex items-center justify-center sm:justify-end gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[14px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] shadow-[0_2px_10px_rgba(0,122,255,0.28)] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap cursor-pointer"
              >
                <span>Lanjut: Hasil &amp; Grafik</span>
                <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        ) : (
          <div
            className={`w-full max-w-full min-w-0 gap-2 sm:gap-3 pt-2 pb-2 ${
              activeStep === 0
                ? 'flex items-center justify-end sm:justify-between'
                : 'grid grid-cols-2 sm:flex sm:items-center sm:justify-between'
            }`}
          >
            {activeStep > 0 && (
              <button
                type="button"
                onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
                className="w-full sm:w-auto min-w-0 max-w-full inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-4 py-2.5 min-h-[44px] rounded-[14px] ios-glass-control text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.98] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Langkah Sebelumnya</span>
              </button>
            )}

            <span className="hidden sm:inline-block shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {activeStep === 0 ? 'Ringkasan Eksekutif' : `Langkah ${activeStep} dari 5`}
            </span>

            {activeStep < 5 ? (
              <button
                type="button"
                onClick={() => setActiveStep((prev) => Math.min(5, prev + 1))}
                className="w-full sm:w-auto min-w-0 max-w-full inline-flex items-center justify-center sm:justify-end gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[14px] bg-[#007AFF] dark:bg-[#0A84FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062CC] dark:hover:bg-[#0070E0] shadow-[0_2px_10px_rgba(0,122,255,0.28)] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap cursor-pointer"
              >
                <span>{`Lanjut: ${STEPS[activeStep + 1]?.shortLabel}`}</span>
                <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveStep(0)}
                className="w-full sm:w-auto min-w-0 max-w-full inline-flex items-center justify-center sm:justify-end gap-1.5 px-4 py-2.5 min-h-[44px] rounded-[14px] ios-glass-control text-xs sm:text-sm font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-white/85 dark:hover:bg-white/[0.14] active:scale-[0.98] transition-[transform,background-color] duration-150 whitespace-nowrap cursor-pointer"
              >
                <span>Kembali ke Dashboard</span>
              </button>
            )}
          </div>
        )}
      </main>

      {/* Print-only executive report */}
      <PrintReport state={state} result={result} />

      {/* Multi-Project Manager & Comparison Modal */}
      {!isReadOnly && (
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
      )}

      {/* Save, Export/Import JSON & Share Link Modal */}
      {!isReadOnly && (
        <ShareSaveModal
          isOpen={isShareSaveOpen}
          activeState={state}
          projects={workspace.projects}
          onClose={() => setIsShareSaveOpen(false)}
          onNotify={showToast}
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
      )}

      {/* Optional AI Document Import Modal */}
      {!isReadOnly && (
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
      )}

      {/* Interactive 5-Slide Pitch Presentation Overlay */}
      <PitchViewModal
        isOpen={isPitchViewOpen}
        isDark={isDark}
        state={state}
        result={result}
        onClose={() => setIsPitchViewOpen(false)}
        onOpenVideoSummary={() => setIsVideoModalOpen(true)}
      />

      {/* Short Executive Animated Video Generator */}
      <FsVideoModal
        isOpen={isVideoModalOpen}
        isDark={isDark}
        state={state}
        result={result}
        onClose={() => setIsVideoModalOpen(false)}
        onNotify={showToast}
      />

      {/* High-Res PNG & Vector SVG Card/Chart Export Studio */}
      <VisualAssetExportModal
        isOpen={isVisualExportOpen}
        isDark={isDark}
        state={state}
        result={result}
        initialAssetId={visualExportInitialAsset}
        onClose={() => setIsVisualExportOpen(false)}
        onNotify={showToast}
      />

      {/* AI Financial Analyst Drawer */}
      <AiAdvisorDrawer
        isOpen={isAiAdvisorOpen}
        onClose={() => setIsAiAdvisorOpen(false)}
        state={state}
        result={result}
        explainRequest={aiExplainRequest}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
  );
}
