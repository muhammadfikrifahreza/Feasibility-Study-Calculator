import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Loader2,
  Mic,
  Monitor,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCIES,
  normalizeCurrencyCode,
} from '../utils/currencies';
import {
  buildVideoDownloadFilename,
  detectSupportedVideoCodec,
  getVideoDimensions,
  getVideoDurationSec,
  getVideoScenes,
  prepareVideoData,
  renderAndRecordFsVideo,
  renderFsVideoFrame,
  type RenderedVideoArtifact,
  type VideoAspectRatio,
  type VideoDurationPreset,
  type VideoRenderOptions,
} from '../utils/fsVideoRenderer';
import {
  TTS_VOICE_OPTIONS,
  buildDefaultVoiceoverScripts,
  fetchAndDecodeFsVoiceover,
  type DecodedVoiceoverClip,
  type TtsVoiceName,
  type VoiceoverSegmentScript,
} from '../utils/fsVideoVoiceover';
import { AutoScrollText } from './AutoScrollText';
import { IOS_SPRING_SHEET, PROMOTION_EASE } from './MotionPrimitives';

interface FsVideoModalProps {
  isOpen: boolean;
  isDark: boolean;
  state: ProjectState;
  result: FeasibilityResult;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info') => void;
}

export const FsVideoModal: React.FC<FsVideoModalProps> = ({
  isOpen,
  isDark,
  state,
  result,
  onClose,
  onNotify,
}) => {
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationPreset, setDurationPreset] =
    useState<VideoDurationPreset>('standard');
  const [videoThemeDark, setVideoThemeDark] = useState<boolean>(isDark);
  const [currency, setCurrency] = useState<CurrencyCode>(() =>
    normalizeCurrencyCode(state.general.displayCurrency),
  );

  // Voiceover states
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [voiceName, setVoiceName] = useState<TtsVoiceName>('Kore');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showScriptEditor, setShowScriptEditor] = useState<boolean>(false);
  const [customScripts, setCustomScripts] = useState<VoiceoverSegmentScript[] | null>(null);
  const [voiceClips, setVoiceClips] = useState<DecodedVoiceoverClip[] | null>(null);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState<boolean>(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Playback & Export states
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<number>(0);
  const [renderSec, setRenderSec] = useState<number>(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [exportedVideo, setExportedVideo] = useState<{
    url: string;
    filename: string;
    sizeMb: string;
    extension: 'mp4' | 'webm';
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRenderRef = useRef<AbortController | null>(null);
  const abortVoiceRef = useRef<AbortController | null>(null);
  const exportedUrlRef = useRef<string | null>(null);
  const currentTimeRef = useRef<number>(0);
  const previewAudioCtxRef = useRef<AudioContext | null>(null);
  const previewSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const defaultScripts = useMemo(
    () => buildDefaultVoiceoverScripts(state, result, currency),
    [state, result, currency],
  );
  const activeScripts = customScripts ?? defaultScripts;

  // Compute scene durations synced to voiceover clips when active
  const sceneDurationsSec = useMemo(() => {
    const baseTotal = getVideoDurationSec(durationPreset);
    const ratios = [0.24, 0.26, 0.27, 0.23];
    if (!voiceEnabled || !voiceClips || voiceClips.length !== 4) {
      return undefined;
    }
    return ratios.map((ratio, idx) => {
      const baseDur = baseTotal * ratio;
      const clipDur = voiceClips[idx]?.durationSec ?? 0;
      return Math.max(baseDur, clipDur + 0.55);
    });
  }, [durationPreset, voiceEnabled, voiceClips]);

  const totalDurationSec = getVideoDurationSec(durationPreset, sceneDurationsSec);
  const dimensions = useMemo(
    () => getVideoDimensions(aspectRatio),
    [aspectRatio],
  );
  const scenes = useMemo(
    () => getVideoScenes(totalDurationSec, sceneDurationsSec),
    [totalDurationSec, sceneDurationsSec],
  );
  const preparedData = useMemo(
    () => prepareVideoData(state, result),
    [state, result],
  );
  const hasActiveVoiceAudio = Boolean(
    voiceEnabled && voiceClips && voiceClips.length === 4,
  );
  const supportedCodec = useMemo(
    () => detectSupportedVideoCodec(hasActiveVoiceAudio),
    [hasActiveVoiceAudio],
  );

  const renderOptions: VideoRenderOptions = useMemo(
    () => ({
      aspectRatio,
      durationPreset,
      isDark: videoThemeDark,
      currency,
      sceneDurationsSec,
    }),
    [aspectRatio, durationPreset, videoThemeDark, currency, sceneDurationsSec],
  );

  const stopPreviewAudio = useCallback(() => {
    previewSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped sources
      }
    });
    previewSourcesRef.current = [];
  }, []);

  const clearExportedVideo = useCallback(() => {
    if (exportedUrlRef.current) {
      URL.revokeObjectURL(exportedUrlRef.current);
      exportedUrlRef.current = null;
    }
    setExportedVideo(null);
  }, []);

  const generateVoiceover = useCallback(
    async (scriptsToSpeak: VoiceoverSegmentScript[], selectedVoice: TtsVoiceName) => {
      abortVoiceRef.current?.abort();
      const controller = new AbortController();
      abortVoiceRef.current = controller;

      setIsGeneratingVoice(true);
      setVoiceError(null);

      try {
        const decoded = await fetchAndDecodeFsVoiceover({
          segments: scriptsToSpeak,
          voiceName: selectedVoice,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setVoiceClips(decoded);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setVoiceClips(null);
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Gagal menyiapkan suara narator AI.',
        );
      } finally {
        if (abortVoiceRef.current === controller) {
          abortVoiceRef.current = null;
        }
        setIsGeneratingVoice(false);
      }
    },
    [],
  );

  // Reset state and auto-generate voiceover when modal opens
  useEffect(() => {
    if (!isOpen) {
      abortRenderRef.current?.abort();
      abortRenderRef.current = null;
      abortVoiceRef.current?.abort();
      abortVoiceRef.current = null;
      stopPreviewAudio();
      setIsPlaying(false);
      setIsRendering(false);
      return;
    }

    setVideoThemeDark(isDark);
    const initialCurrency = normalizeCurrencyCode(state.general.displayCurrency);
    setCurrency(initialCurrency);
    setCustomScripts(null);
    setRenderError(null);
    clearExportedVideo();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startSec = prefersReduced ? 1.5 : 0;
    currentTimeRef.current = startSec;
    setCurrentTimeSec(startSec);
    setIsPlaying(false);

    if (voiceEnabled) {
      const initialScripts = buildDefaultVoiceoverScripts(
        state,
        result,
        initialCurrency,
      );
      void generateVoiceover(initialScripts, voiceName);
    }
    // Intentionally trigger fresh generation only on modal open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Clear cached export when parameters change
  useEffect(() => {
    clearExportedVideo();
    setRenderError(null);
  }, [
    aspectRatio,
    durationPreset,
    videoThemeDark,
    currency,
    voiceEnabled,
    voiceClips,
    state,
    clearExportedVideo,
  ]);

  // Cleanup resources on unmount
  useEffect(() => {
    return () => {
      abortRenderRef.current?.abort();
      abortVoiceRef.current?.abort();
      stopPreviewAudio();
      if (previewAudioCtxRef.current) {
        void previewAudioCtxRef.current.close().catch(() => undefined);
      }
      if (exportedUrlRef.current) {
        URL.revokeObjectURL(exportedUrlRef.current);
      }
    };
  }, [stopPreviewAudio]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        abortRenderRef.current?.abort();
        abortVoiceRef.current?.abort();
        stopPreviewAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, stopPreviewAudio]);

  // Paint canvas frame whenever time or render options change
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderFsVideoFrame(ctx, preparedData, state, renderOptions, currentTimeSec);
  }, [isOpen, preparedData, state, renderOptions, currentTimeSec]);

  // Repaint once web fonts are ready
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || !('fonts' in document)) {
      return;
    }
    let active = true;
    void document.fonts.ready.then(() => {
      if (!active) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        renderFsVideoFrame(
          ctx,
          preparedData,
          state,
          renderOptions,
          currentTimeRef.current,
        );
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen, preparedData, state, renderOptions]);

  // Schedule preview audio synced to current playback cursor
  const startPreviewAudioFrom = useCallback(
    async (fromSec: number) => {
      stopPreviewAudio();
      if (!voiceEnabled || isMuted || !voiceClips || voiceClips.length !== 4) {
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      if (!previewAudioCtxRef.current || previewAudioCtxRef.current.state === 'closed') {
        previewAudioCtxRef.current = new AudioCtx();
      }
      const ctx = previewAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }

      const baseNow = ctx.currentTime;
      scenes.forEach((scene, idx) => {
        const clip = voiceClips[idx];
        if (!clip) return;
        const clipStart = scene.startSec + 0.15;
        const clipEnd = clipStart + clip.durationSec;

        if (fromSec >= clipEnd) return;

        const src = ctx.createBufferSource();
        src.buffer = clip.audioBuffer;
        src.connect(ctx.destination);

        if (fromSec <= clipStart) {
          const delay = clipStart - fromSec;
          src.start(baseNow + delay, 0);
        } else {
          const offset = fromSec - clipStart;
          src.start(baseNow, offset);
        }
        previewSourcesRef.current.push(src);
      });
    },
    [voiceEnabled, isMuted, voiceClips, scenes, stopPreviewAudio],
  );

  // Playback loop (visual + synced audio)
  useEffect(() => {
    if (!isOpen || !isPlaying || isRendering) {
      stopPreviewAudio();
      return;
    }

    void startPreviewAudioFrom(currentTimeRef.current);

    let rafId = 0;
    let lastMs = performance.now();

    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const nextTime = currentTimeRef.current + dtSec;
      if (nextTime >= totalDurationSec) {
        currentTimeRef.current = totalDurationSec;
        setCurrentTimeSec(totalDurationSec);
        setIsPlaying(false);
        stopPreviewAudio();
        return;
      }

      currentTimeRef.current = nextTime;
      setCurrentTimeSec(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      stopPreviewAudio();
    };
  }, [
    isOpen,
    isPlaying,
    isRendering,
    totalDurationSec,
    startPreviewAudioFrom,
    stopPreviewAudio,
  ]);

  const handleTogglePlay = () => {
    if (isRendering) return;
    if (currentTimeRef.current >= totalDurationSec - 0.05) {
      currentTimeRef.current = 0;
      setCurrentTimeSec(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReplay = () => {
    if (isRendering) return;
    stopPreviewAudio();
    currentTimeRef.current = 0;
    setCurrentTimeSec(0);
    setIsPlaying(true);
  };

  const handleSeek = (nextSec: number) => {
    stopPreviewAudio();
    const clamped = Math.max(0, Math.min(totalDurationSec, nextSec));
    currentTimeRef.current = clamped;
    setCurrentTimeSec(clamped);
  };

  const triggerDownload = (url: string, filename: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRenderAndDownload = async () => {
    if (isRendering) return;
    setIsPlaying(false);
    stopPreviewAudio();
    setRenderError(null);
    clearExportedVideo();
    setIsRendering(true);
    setRenderProgress(0);
    setRenderSec(0);

    const controller = new AbortController();
    abortRenderRef.current = controller;

    try {
      const audioBuffers =
        voiceEnabled && voiceClips && voiceClips.length === 4
          ? voiceClips.map((c) => c.audioBuffer)
          : undefined;

      const artifact: RenderedVideoArtifact = await renderAndRecordFsVideo({
        state,
        result,
        options: renderOptions,
        audioBuffers,
        abortSignal: controller.signal,
        onProgress: (ratio, sec) => {
          setRenderProgress(ratio);
          setRenderSec(sec);
          currentTimeRef.current = sec;
          setCurrentTimeSec(sec);
        },
      });

      const url = URL.createObjectURL(artifact.blob);
      exportedUrlRef.current = url;
      const filename = buildVideoDownloadFilename(
        state.general.projectName,
        aspectRatio,
        artifact.extension,
      );
      const sizeMb = (artifact.blob.size / (1024 * 1024)).toFixed(1);

      setExportedVideo({
        url,
        filename,
        sizeMb,
        extension: artifact.extension,
      });

      triggerDownload(url, filename);
      onNotify?.(
        `Video FS${audioBuffers ? ' dengan suara narator' : ''} (${artifact.durationSec} dtk, .${artifact.extension}) berhasil dibuat dan diunduh.`,
        'success',
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setRenderError(null);
      } else {
        setRenderError(
          err instanceof Error
            ? err.message
            : 'Gagal merender video. Silakan coba lagi.',
        );
      }
    } finally {
      abortRenderRef.current = null;
      setIsRendering(false);
    }
  };

  const activeSceneIdx = useMemo(() => {
    let found = 0;
    for (let i = 0; i < scenes.length; i++) {
      if (currentTimeSec >= scenes[i].startSec) found = i;
    }
    return found;
  }, [scenes, currentTimeSec]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="fs-video-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: PROMOTION_EASE }}
          role="dialog"
          aria-modal="true"
          aria-label="Buat Video Ringkas Studi Kelayakan"
          data-testid="fs-video-modal"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 lg:p-6 print:hidden"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.965, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.975, y: 6 }}
            transition={{
              opacity: { duration: 0.15, ease: PROMOTION_EASE },
              scale: IOS_SPRING_SHEET,
              y: IOS_SPRING_SHEET,
            }}
            style={{ willChange: 'transform, opacity' }}
            className="gpu-layer w-full max-w-6xl max-h-[94vh] rounded-[26px] ios-glass-popover flex flex-col overflow-hidden"
          >
            {/* Header */}
            <header className="px-4 sm:px-6 py-3.5 bg-white/55 dark:bg-white/[0.04] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-[11px] bg-gradient-to-br from-[#007AFF] to-[#5856D6] text-white flex items-center justify-center shrink-0">
                  <Film className="w-4.5 h-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <AutoScrollText
                    as="h2"
                    className="text-sm sm:text-base font-bold text-[#1C1C1E] dark:text-white"
                  >
                    Video Animasi Ringkas FS
                  </AutoScrollText>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {state.general.projectName.trim() || 'Proyek Studi Kelayakan'} ·{' '}
                    {totalDurationSec.toFixed(1)} detik ·{' '}
                    {hasActiveVoiceAudio ? 'Dengan Suara Narator AI' : 'Visual 4 Babak'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  abortRenderRef.current?.abort();
                  abortVoiceRef.current?.abort();
                  stopPreviewAudio();
                  onClose();
                }}
                aria-label="Tutup studio video"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[11px] ios-glass-control text-xs font-semibold text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Tutup</span>
              </button>
            </header>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Preview Canvas Stage */}
              <div className="lg:col-span-8 flex flex-col gap-3.5 min-w-0">
                <div className="rounded-[20px] ios-glass-tile p-3 sm:p-4 flex items-center justify-center min-h-[260px] sm:min-h-[380px] relative overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    width={dimensions.width}
                    height={dimensions.height}
                    aria-label="Pratinjau video animasi studi kelayakan"
                    className={`rounded-[14px] shadow-[0_12px_32px_rgba(0,0,0,0.22)] bg-white dark:bg-[#060A13] transition-[width,height] duration-150 ${
                      aspectRatio === '9:16'
                        ? 'h-[360px] sm:h-[460px] w-auto max-w-full'
                        : 'w-full max-w-full h-auto max-h-[440px] aspect-video'
                    }`}
                  />

                  {isRendering && (
                    <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-white text-center">
                      <Loader2
                        className="w-8 h-8 animate-spin text-[#38BDF8] mb-3"
                        aria-hidden="true"
                      />
                      <p className="text-sm sm:text-base font-bold">
                        Merekam Video {hasActiveVoiceAudio ? '+ Audio ' : ''}({Math.round(renderProgress * 100)}%)
                      </p>
                      <p className="text-xs text-white/80 mt-1 tabular-nums">
                        Detik ke-{renderSec.toFixed(1)} dari {totalDurationSec.toFixed(1)} detik...
                      </p>
                      <div className="w-56 h-2 rounded-full bg-white/20 overflow-hidden mt-3">
                        <div
                          className="h-full w-full bg-[#34D399] origin-left transition-transform duration-100"
                          style={{ transform: `scaleX(${Math.max(0, Math.min(1, renderProgress))})` }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => abortRenderRef.current?.abort()}
                        className="mt-4 px-3.5 py-1.5 rounded-[10px] bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer transition-colors"
                      >
                        Batalkan
                      </button>
                    </div>
                  )}
                </div>

                {/* Scrubber & Chapter Controls */}
                <div className="ios-surface p-3.5 sm:p-4 space-y-3">
                  <div className="flex items-center gap-2 sm:gap-3">
                    <button
                      type="button"
                      disabled={isRendering}
                      onClick={handleTogglePlay}
                      aria-label={isPlaying ? 'Jeda pratinjau' : 'Putar pratinjau'}
                      className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-[#007AFF] hover:bg-[#0062CC] text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isRendering}
                      onClick={handleReplay}
                      aria-label="Putar ulang dari awal"
                      title="Putar Ulang"
                      className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-[#1C1C1E] dark:text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    </button>

                    {voiceEnabled && (
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setIsMuted((prev) => !prev)}
                        aria-label={isMuted ? 'Nyalakan suara pratinjau' : 'Bisukan suara pratinjau'}
                        title={isMuted ? 'Nyalakan Suara' : 'Bisukan Suara'}
                        className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-[#1C1C1E] dark:text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                      >
                        {isMuted ? (
                          <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    <div className="flex-1 flex items-center gap-3 min-w-0">
                      <input
                        type="range"
                        aria-label="Garis waktu pratinjau video"
                        min={0}
                        max={totalDurationSec}
                        step={0.05}
                        disabled={isRendering}
                        value={currentTimeSec}
                        onChange={(e) => {
                          setIsPlaying(false);
                          handleSeek(Number(e.target.value));
                        }}
                        style={{
                          background: `linear-gradient(to right, #007AFF 0%, #007AFF ${totalDurationSec > 0 ? Math.max(0, Math.min(100, (currentTimeSec / totalDurationSec) * 100)) : 0}%, rgba(120, 120, 128, 0.24) ${totalDurationSec > 0 ? Math.max(0, Math.min(100, (currentTimeSec / totalDurationSec) * 100)) : 0}%, rgba(120, 120, 128, 0.24) 100%)`,
                        }}
                        className="ios-slider w-full cursor-pointer"
                      />
                      <span className="text-xs font-semibold font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                        {currentTimeSec.toFixed(1)}s / {totalDurationSec.toFixed(1)}s
                      </span>
                    </div>
                  </div>

                  {/* Scene Jump Tabs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {scenes.map((scene, idx) => {
                      const isActive = activeSceneIdx === idx;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          disabled={isRendering}
                          onClick={() => {
                            setIsPlaying(false);
                            handleSeek(scene.startSec + 0.25);
                          }}
                          className={`px-2.5 py-2 min-h-[38px] rounded-[11px] text-xs font-semibold transition-colors cursor-pointer truncate ${
                            isActive
                              ? 'bg-[#007AFF]/15 dark:bg-[#0A84FF]/25 text-[#007AFF] dark:text-[#64D2FF] border border-[#007AFF]/30'
                              : 'ios-glass-control text-slate-600 dark:text-slate-300 hover:bg-white/85 dark:hover:bg-white/[0.14]'
                          }`}
                        >
                          {idx + 1}. {scene.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Export Settings, Voiceover & Download Panel */}
              <aside className="lg:col-span-4 flex flex-col gap-3.5">
                {/* Voiceover Panel */}
                <div className="ios-surface p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-[10px] bg-[#5856D6]/12 dark:bg-[#5E5CE6]/25 text-[#5856D6] dark:text-[#A78BFA] flex items-center justify-center shrink-0">
                        <Mic className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#1C1C1E] dark:text-white">
                          Suara Penjelas AI
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Narasi Bahasa Indonesia per babak
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={voiceEnabled}
                      aria-label="Aktifkan suara penjelas AI"
                      disabled={isRendering}
                      onClick={() => {
                        const checked = !voiceEnabled;
                        setVoiceEnabled(checked);
                        if (!checked) {
                          abortVoiceRef.current?.abort();
                          stopPreviewAudio();
                        } else if (!voiceClips) {
                          void generateVoiceover(activeScripts, voiceName);
                        }
                      }}
                      className={`relative inline-flex h-[31px] w-[51px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${
                        voiceEnabled
                          ? 'bg-[#34C759] dark:bg-[#30D158]'
                          : 'bg-black/15 dark:bg-white/[0.18]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.24)] transition-transform duration-200 ${
                          voiceEnabled ? 'translate-x-[20px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {voiceEnabled && (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Pilih karakter suara narator"
                          disabled={isRendering || isGeneratingVoice}
                          value={voiceName}
                          onChange={(e) => {
                            const nextVoice = e.target.value as TtsVoiceName;
                            setVoiceName(nextVoice);
                            void generateVoiceover(activeScripts, nextVoice);
                          }}
                          className="flex-1 px-3 py-2 min-h-[40px] rounded-[12px] ios-glass-input border text-xs font-semibold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] cursor-pointer"
                        >
                          {TTS_VOICE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value} className="bg-white dark:bg-[#1C1C1E]">
                              {opt.label} · {opt.description}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={isRendering || isGeneratingVoice}
                          onClick={() =>
                            void generateVoiceover(activeScripts, voiceName)
                          }
                          title="Buat ulang suara narasi"
                          aria-label="Buat ulang suara narasi"
                          className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-[#1C1C1E] dark:text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isGeneratingVoice ? (
                            <Loader2
                              className="w-4 h-4 animate-spin text-[#5856D6]"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {isGeneratingVoice && (
                        <div className="flex items-center gap-2 text-xs text-[#5856D6] dark:text-[#A78BFA] font-medium">
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                          <span>Menyusun suara narator untuk 4 babak...</span>
                        </div>
                      )}

                      {!isGeneratingVoice && voiceClips && (
                        <div className="flex items-center justify-between gap-2 text-xs text-[#15803D] dark:text-[#30D158] font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Suara narator siap ({totalDurationSec.toFixed(1)} dtk)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowScriptEditor((prev) => !prev)}
                            className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                          >
                            <span>Ubah Naskah</span>
                            {showScriptEditor ? (
                              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      )}

                      {voiceError && (
                        <div
                          role="alert"
                          className="rounded-[12px] bg-[#FF3B30]/10 border border-[#FF3B30]/25 px-3 py-2 text-xs text-[#C81E1E] dark:text-[#FF6961] space-y-1.5"
                        >
                          <p>{voiceError}</p>
                          <button
                            type="button"
                            onClick={() =>
                              void generateVoiceover(activeScripts, voiceName)
                            }
                            className="font-semibold underline cursor-pointer"
                          >
                            Coba Buat Suara Lagi
                          </button>
                        </div>
                      )}

                      {showScriptEditor && (
                        <div className="space-y-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                          {activeScripts.map((seg, idx) => (
                            <div key={seg.id} className="space-y-1">
                              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                                {seg.sceneTitle}
                              </label>
                              <textarea
                                rows={2}
                                value={seg.text}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setCustomScripts((prev) => {
                                    const base = prev ?? defaultScripts;
                                    return base.map((item, i) =>
                                      i === idx ? { ...item, text: nextVal } : item,
                                    );
                                  });
                                }}
                                className="w-full rounded-[10px] border ios-glass-input px-2.5 py-1.5 text-xs text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF]"
                              />
                            </div>
                          ))}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCustomScripts(null);
                                void generateVoiceover(defaultScripts, voiceName);
                              }}
                              className="text-xs text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                            >
                              Reset Naskah
                            </button>
                            <button
                              type="button"
                              disabled={isGeneratingVoice}
                              onClick={() =>
                                void generateVoiceover(activeScripts, voiceName)
                              }
                              className="px-3 py-1.5 rounded-[10px] bg-[#5856D6] hover:bg-[#4F46E5] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              Terapkan & Buat Suara
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Video Settings & Export Card */}
                <div className="ios-surface p-4 sm:p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#1C1C1E] dark:text-white">
                      Pengaturan Video
                    </h3>
                  </div>

                  {/* Aspect Ratio */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                      Rasio Layar
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setAspectRatio('16:9')}
                        className={`flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-[12px] text-xs font-semibold border transition-colors cursor-pointer ${
                          aspectRatio === '16:9'
                            ? 'bg-[#007AFF] border-[#007AFF] text-white'
                            : 'ios-glass-control text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>16:9 Presentasi</span>
                      </button>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setAspectRatio('9:16')}
                        className={`flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-[12px] text-xs font-semibold border transition-colors cursor-pointer ${
                          aspectRatio === '9:16'
                            ? 'bg-[#007AFF] border-[#007AFF] text-white'
                            : 'ios-glass-control text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>9:16 Vertikal</span>
                      </button>
                    </div>
                  </div>

                  {/* Duration */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                      Kecepatan Visual
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setDurationPreset('short')}
                        className={`px-3 py-2.5 min-h-[42px] rounded-[12px] text-xs font-semibold transition-colors cursor-pointer ${
                          durationPreset === 'short'
                            ? 'bg-[#007AFF] text-white'
                            : 'ios-glass-control text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        Ringkas (10s+)
                      </button>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => setDurationPreset('standard')}
                        className={`px-3 py-2.5 min-h-[42px] rounded-[12px] text-xs font-semibold transition-colors cursor-pointer ${
                          durationPreset === 'standard'
                            ? 'bg-[#007AFF] text-white'
                            : 'ios-glass-control text-[#1C1C1E] dark:text-white hover:bg-white/85 dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        Standar (15s+)
                      </button>
                    </div>
                  </div>

                  {/* Theme & Currency */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                        Tema Video
                      </span>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] ios-glass-nav">
                        <button
                          type="button"
                          disabled={isRendering}
                          onClick={() => setVideoThemeDark(false)}
                          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                            !videoThemeDark
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Terang</span>
                        </button>
                        <button
                          type="button"
                          disabled={isRendering}
                          onClick={() => setVideoThemeDark(true)}
                          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                            videoThemeDark
                              ? 'bg-white/78 dark:bg-white/[0.18] backdrop-blur-md text-[#1C1C1E] dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Gelap</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="video-currency-select"
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 block"
                      >
                        Mata Uang
                      </label>
                      <select
                        id="video-currency-select"
                        disabled={isRendering || isGeneratingVoice}
                        value={currency}
                        onChange={(e) => {
                          const nextCur = e.target.value as CurrencyCode;
                          setCurrency(nextCur);
                          setCustomScripts(null);
                          if (voiceEnabled) {
                            const updated = buildDefaultVoiceoverScripts(
                              state,
                              result,
                              nextCur,
                            );
                            void generateVoiceover(updated, voiceName);
                          }
                        }}
                        className="w-full px-3 py-2 min-h-[40px] rounded-[12px] ios-glass-input border text-xs font-bold text-[#1C1C1E] dark:text-white focus:outline-none focus:border-[#007AFF] cursor-pointer"
                      >
                        {SUPPORTED_CURRENCIES.map((code) => (
                          <option key={code} value={code} className="bg-white dark:bg-[#1C1C1E]">
                            {CURRENCY_META[code].shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Summary spec line */}
                  <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between tabular-nums">
                    <span>
                      {dimensions.width}×{dimensions.height} · 30 fps
                      {hasActiveVoiceAudio ? ' · Audio' : ''}
                    </span>
                    <span className="font-mono font-semibold uppercase">
                      .{supportedCodec?.extension ?? 'webm'}
                    </span>
                  </div>

                  {renderError && (
                    <div
                      role="alert"
                      className="rounded-[12px] bg-[#FF3B30]/12 border border-[#FF3B30]/25 px-3 py-2.5 text-xs text-[#C81E1E] dark:text-[#FF6961]"
                    >
                      {renderError}
                    </div>
                  )}

                  {exportedVideo && (
                    <div
                      role="status"
                      className="rounded-[14px] bg-[#34C759]/12 border border-[#34C759]/25 p-3 space-y-2"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] dark:text-[#30D158]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Video siap ({exportedVideo.sizeMb} MB · .{exportedVideo.extension})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(exportedVideo.url, exportedVideo.filename)
                        }
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-[10px] bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Unduh Ulang Video</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isRendering || isGeneratingVoice || !supportedCodec}
                    onClick={() => void handleRenderAndDownload()}
                    data-testid="render-download-video-btn"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] rounded-[14px] bg-[#007AFF] hover:bg-[#0062CC] text-white text-sm font-semibold shadow-[0_4px_14px_rgba(0,122,255,0.28)] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-[transform,background-color,opacity] duration-150 cursor-pointer"
                  >
                    {isRendering ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Merender ({Math.round(renderProgress * 100)}%)...</span>
                      </>
                    ) : isGeneratingVoice ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Menyiapkan Suara AI...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" aria-hidden="true" />
                        <span>
                          Buat & Unduh Video (.{supportedCodec?.extension ?? 'webm'})
                        </span>
                      </>
                    )}
                  </button>

                  {!supportedCodec && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Browser ini tidak mendukung perekaman MediaRecorder. Gunakan Chrome, Edge, atau Safari versi terbaru.
                    </p>
                  )}
                </div>
              </aside>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
