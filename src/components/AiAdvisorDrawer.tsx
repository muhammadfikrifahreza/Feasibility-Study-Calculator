import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileDown,
  FileText,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { CurrencyCode, FeasibilityResult, ProjectState } from '../types/feasibility';
import { normalizeCurrencyCode } from '../utils/currencies';
import { formatDisplayCurrency } from '../utils/formatters';
import {
  buildDetailedNarrativePrompt,
  buildFsAiContext,
  getFollowUpSuggestions,
  getRecommendedFsQuestions,
} from '../utils/aiProjectContext';
import type { AiSectionExplainRequest } from '../utils/aiSectionExplain';
import { exportNarrativeTextToPdf } from '../utils/exportUtils';
import {
  buildFallbackNarrativeMarkdown,
  isCompleteDetailedNarrative,
  setCachedDetailedNarrative,
} from '../utils/narrativePdfBuilder';
import { SimpleMarkdown } from './SimpleMarkdown';
import { IOS_SPRING_SHEET, PROMOTION_EASE } from './MotionPrimitives';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  mode?: 'chat' | 'detailed_narrative';
  sectionTitle?: string;
  sectionSnapshot?: string;
}

interface AiAdvisorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  state: ProjectState;
  result: FeasibilityResult;
  explainRequest?: AiSectionExplainRequest | null;
}

export const AiAdvisorDrawer: React.FC<AiAdvisorDrawerProps> = ({
  isOpen,
  onClose,
  state,
  result,
  explainRequest = null,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRecommendationsPanel, setShowRecommendationsPanel] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [exportedPdfId, setExportedPdfId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastHandledExplainIdRef = useRef<string | null>(null);
  const activeSectionFocusRef = useRef<{ title: string; snapshot: string } | null>(null);

  const displayCurrency: CurrencyCode = normalizeCurrencyCode(
    state.general.displayCurrency,
  );
  const npvDisplay = formatDisplayCurrency(
    result.npv,
    displayCurrency,
    state.general,
    { compact: true },
  );
  const projectName = state.general.projectName.trim() || 'Proyek Tanpa Nama';
  const hasEmptyProjectData =
    result.totalRevenueNominal === 0 && result.totalInvestmentNominal === 0;

  const recommendedQuestions = useMemo(
    () => getRecommendedFsQuestions(state, result),
    [state, result],
  );

  const askedQuestions = useMemo(
    () => messages.filter((m) => m.role === 'user').map((m) => m.text),
    [messages],
  );

  const followUpSuggestions = useMemo(
    () => getFollowUpSuggestions(state, result, askedQuestions),
    [state, result, askedQuestions],
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    const focusTimer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 180);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.clearTimeout(focusTimer);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!scrollContainerRef.current) return;
    scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
  }, [messages, isStreaming, errorMsg, showRecommendationsPanel]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, Math.max(42, el.scrollHeight))}px`;
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  };

  const handleResetChat = () => {
    handleStopStreaming();
    activeSectionFocusRef.current = null;
    setMessages([]);
    setErrorMsg(null);
    setShowRecommendationsPanel(false);
    setInputValue('');
    window.setTimeout(() => {
      resizeTextarea(textareaRef.current);
      textareaRef.current?.focus();
    }, 40);
  };

  const handleCopyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2200);
    } catch {
      // Clipboard may be restricted in some sandbox contexts
    }
  };

  const handleDownloadMarkdownText = (text: string) => {
    const safeSlug = projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'proyek-fs';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `narasi-fs-${safeSlug}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadNarrativePdf = async (
    id: string,
    text: string,
    mode?: 'chat' | 'detailed_narrative',
  ) => {
    if (!text.trim() || exportingPdfId) return;
    setExportingPdfId(id);
    try {
      const pdfMarkdown =
        mode === 'detailed_narrative' && !isCompleteDetailedNarrative(text)
          ? buildFallbackNarrativeMarkdown(state, result)
          : text;
      await exportNarrativeTextToPdf(state, result, pdfMarkdown);
      setExportedPdfId(id);
      window.setTimeout(() => {
        setExportedPdfId((prev) => (prev === id ? null : prev));
      }, 2400);
    } catch {
      setErrorMsg('Gagal membuat file PDF narasi. Silakan coba lagi.');
    } finally {
      setExportingPdfId(null);
    }
  };

  const sendQuestion = async (
    rawQuestion: string,
    options?: {
      retryExistingHistory?: boolean;
      mode?: 'chat' | 'detailed_narrative';
      sectionTitle?: string;
      sectionSnapshot?: string;
      overrideStream?: boolean;
    },
  ) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    if (isStreaming) {
      if (options?.overrideStream && abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
        setIsStreaming(false);
      } else {
        return;
      }
    }

    const retryExistingHistory = Boolean(options?.retryExistingHistory);
    const requestMode = options?.mode ?? 'chat';

    if (options?.sectionSnapshot) {
      activeSectionFocusRef.current = {
        title: options.sectionTitle ?? '',
        snapshot: options.sectionSnapshot,
      };
    }

    setErrorMsg(null);
    setShowRecommendationsPanel(false);

    let conversationForRequest: ChatMessage[];
    let assistantMessageId: string;

    if (retryExistingHistory) {
      conversationForRequest = messages.filter(
        (m) => !(m.role === 'model' && m.text.trim() === ''),
      );
      const lastUser = [...conversationForRequest].reverse().find((m) => m.role === 'user');
      const retryMode = lastUser?.mode ?? requestMode;
      assistantMessageId = `ai-${Date.now()}`;
      setMessages([
        ...conversationForRequest,
        { id: assistantMessageId, role: 'model', text: '', mode: retryMode },
      ]);
    } else {
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        mode: requestMode,
        sectionTitle: options?.sectionTitle,
        sectionSnapshot: options?.sectionSnapshot,
      };
      assistantMessageId = `ai-${Date.now() + 1}`;
      conversationForRequest = [
        ...messages.filter((m) => !(m.role === 'model' && m.text.trim() === '')),
        userMsg,
      ];
      setMessages([
        ...conversationForRequest,
        { id: assistantMessageId, role: 'model', text: '', mode: requestMode },
      ]);
      setInputValue('');
      if (textareaRef.current) {
        textareaRef.current.style.height = '42px';
      }
    }

    const effectiveMode =
      conversationForRequest[conversationForRequest.length - 1]?.mode ?? requestMode;
    const effectiveSnapshot =
      options?.sectionSnapshot ??
      [...conversationForRequest]
        .reverse()
        .find((m) => m.role === 'user' && m.sectionSnapshot)?.sectionSnapshot ??
      activeSectionFocusRef.current?.snapshot;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);

    try {
      const baseContext = buildFsAiContext(state, result);
      const sectionFocusBlock = effectiveSnapshot
        ? `\n\n=== FOKUS BAGIAN YANG SEDANG DILIHAT PENGGUNA ===\n${effectiveSnapshot}`
        : '';
      const projectContext = `${baseContext}${sectionFocusBlock}`.slice(0, 48_000);
      const response = await fetch('/api/fs-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          projectContext,
          mode: effectiveMode,
          messages: conversationForRequest.map((m) => ({
            role: m.role,
            text: m.text,
          })),
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('text/event-stream')) {
        const rawErr = await response.text();
        let errMessage = 'Gagal terhubung ke layanan AI. Silakan coba lagi.';
        try {
          const parsed = JSON.parse(rawErr) as { error?: string };
          if (parsed.error) errMessage = parsed.error;
        } catch {
          if (response.status === 502 || response.status === 503 || response.status === 504) {
            errMessage = 'Server AI sedang sibuk atau waktu tunggu habis. Silakan coba lagi.';
          }
        }
        throw new Error(errMessage);
      }

      if (!response.body) {
        throw new Error('Respons streaming AI tidak tersedia.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';
      let receivedDone = false;

      const processSseEvent = (evt: string) => {
        const lines = evt.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;

          let payload: { delta?: string; done?: boolean; error?: string };
          try {
            payload = JSON.parse(jsonStr) as {
              delta?: string;
              done?: boolean;
              error?: string;
            };
          } catch {
            continue;
          }

          if (payload.error) {
            throw new Error(payload.error);
          }

          if (payload.delta) {
            accumulatedText += payload.delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, text: m.text + payload.delta }
                  : m,
              ),
            );
          }

          if (payload.done) {
            receivedDone = true;
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer = `${buffer}${decoder.decode(value, { stream: true })}`.replace(/\r\n/g, '\n');
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const evt of events) {
          processSseEvent(evt);
        }
      }

      const trailing = `${buffer}${decoder.decode()}`.trim();
      if (trailing) {
        processSseEvent(trailing);
      }

      if (
        effectiveMode === 'detailed_narrative' &&
        (!receivedDone || !isCompleteDetailedNarrative(accumulatedText))
      ) {
        throw new Error(
          'Narasi AI terputus sebelum selesai. Klik "Coba Kirim Ulang" atau gunakan tombol Unduh PDF untuk versi lengkap otomatis.',
        );
      }

      if (
        effectiveMode === 'detailed_narrative' &&
        receivedDone &&
        isCompleteDetailedNarrative(accumulatedText)
      ) {
        setCachedDetailedNarrative(projectContext, accumulatedText.trim(), true);
      }

      // Remove empty assistant bubble if stream closed without tokens
      setMessages((prev) =>
        prev.filter((m) => !(m.id === assistantMessageId && m.text.trim() === '')),
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMessageId && m.text.trim() === '')),
        );
      } else {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMessageId && m.text.trim() === '')),
        );
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Terjadi gangguan saat memproses pertanyaan Anda.',
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    }
  };

  useEffect(() => {
    if (!isOpen || !explainRequest) return;
    if (lastHandledExplainIdRef.current === explainRequest.id) return;
    lastHandledExplainIdRef.current = explainRequest.id;
    void sendQuestion(explainRequest.question, {
      mode: 'chat',
      sectionTitle: explainRequest.title,
      sectionSnapshot: explainRequest.snapshot,
      overrideStream: true,
    });
  }, [isOpen, explainRequest]);

  const handleGenerateDetailedNarrative = () => {
    const prompt = buildDetailedNarrativePrompt(state, result);
    void sendQuestion(prompt, { mode: 'detailed_narrative' });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(inputValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendQuestion(inputValue);
    }
  };

  const lastUserQuestion = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') return messages[i].text;
    }
    return '';
  }, [messages]);

  const showEmptyLanding = messages.length === 0 || showRecommendationsPanel;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-advisor-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14, ease: PROMOTION_EASE }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40"
          />

          {/* Slide-over Panel */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={IOS_SPRING_SHEET}
            style={{ willChange: 'transform' }}
            className="gpu-layer relative z-10 w-full sm:w-[490px] md:w-[540px] h-full ios-glass-popover border-l border-white/75 dark:border-white/[0.14] border-y-0 border-r-0 flex flex-col"
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-white/55 dark:bg-white/[0.04] backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-[10px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] flex items-center justify-center shrink-0">
                    <MessageSquareText className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <h2
                    id="ai-advisor-title"
                    className="text-base sm:text-lg font-bold text-[#1C1C1E] dark:text-white tracking-tight truncate"
                  >
                    Tanya AI Studi Kelayakan
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {projectName} · NPV {npvDisplay} ·{' '}
                  {result.overallFeasible ? 'Layak' : 'Belum Layak'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={handleGenerateDetailedNarrative}
                  title="Buat narasi ringkasan FS secara detail"
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] rounded-[11px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Narasi Detail</span>
                </button>

                {messages.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowRecommendationsPanel((prev) => !prev)}
                      title="Lihat rekomendasi pertanyaan"
                      className={`inline-flex items-center gap-1 px-2.5 py-2 min-h-[40px] rounded-[11px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        showRecommendationsPanel
                          ? 'bg-[#007AFF]/14 dark:bg-[#0A84FF]/24 text-[#007AFF] dark:text-[#64D2FF] border border-[#007AFF]/30'
                          : 'ios-glass-control text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14]'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">Rekomendasi</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetChat}
                      title="Mulai percakapan baru"
                      aria-label="Mulai percakapan baru"
                      className="inline-flex items-center justify-center w-10 h-10 rounded-[11px] ios-glass-control text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup panel Tanya AI"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-[11px] ios-glass-control text-slate-700 dark:text-slate-200 hover:bg-white/85 dark:hover:bg-white/[0.14] transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4"
            >
              {showEmptyLanding ? (
                <div className="space-y-4">
                  <div className="rounded-[16px] ios-glass-tile px-4 py-3.5">
                    <p className="text-[13px] sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-justify">
                      Tanyakan apa saja mengenai proyek{' '}
                      <span className="font-semibold text-[#1C1C1E] dark:text-white">
                        {projectName}
                      </span>
                      . AI membaca langsung data arus kas, NPV, IRR, Payback, BEP, batas aman
                      (switching value), rasio keuangan, skenario, hingga profil risiko yang sedang
                      aktif.
                    </p>
                    {hasEmptyProjectData && (
                      <p className="mt-2 text-xs text-[#B45309] dark:text-[#FBBF24] font-medium leading-relaxed text-justify">
                        Catatan: Data pendapatan dan investasi proyek ini masih kosong (Rp 0). Anda
                        tetap bisa bertanya, atau isi data terlebih dahulu untuk analisis angka nyata.
                      </p>
                    )}
                  </div>

                  {/* Featured Generator: Detailed FS Narrative */}
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={handleGenerateDetailedNarrative}
                    className="w-full text-left px-4 py-3.5 rounded-[16px] border border-[#007AFF]/25 dark:border-[#0A84FF]/35 bg-[#007AFF]/[0.05] dark:bg-[#0A84FF]/[0.12] hover:bg-[#007AFF]/[0.09] dark:hover:bg-[#0A84FF]/[0.18] active:scale-[0.99] transition-[transform,background-color] duration-150 flex items-start justify-between gap-3 group disabled:opacity-50 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#007AFF] dark:text-[#64D2FF]">
                        <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Buat Narasi Ringkasan FS Detail</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
                        Susun laporan naratif lengkap 7 bagian siap salin &amp; unduh PDF: profil proyek,
                        investasi, proyeksi pendapatan &amp; biaya, kelayakan NPV/IRR/Payback/PI,
                        rasio &amp; BEP, batas aman skenario, serta rekomendasi keputusan.
                      </p>
                    </div>
                    <ArrowUpRight
                      className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF] shrink-0 mt-0.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                      aria-hidden="true"
                    />
                  </button>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Rekomendasi Pertanyaan untuk Data FS Ini
                      </h3>
                      {messages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowRecommendationsPanel(false)}
                          className="text-xs font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
                        >
                          Kembali ke Chat
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {recommendedQuestions.map((rec, idx) => (
                        <motion.button
                          key={rec.id}
                          type="button"
                          disabled={isStreaming}
                          onClick={() => void sendQuestion(rec.question)}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.1), ease: PROMOTION_EASE }}
                          whileTap={{ scale: 0.985 }}
                          className="w-full text-left px-3.5 py-3 min-h-[44px] rounded-[14px] ios-glass-tile hover:border-[#007AFF]/50 dark:hover:border-[#0A84FF]/60 hover:bg-[#007AFF]/[0.05] dark:hover:bg-[#0A84FF]/[0.1] transition-colors flex items-center justify-between gap-3 group disabled:opacity-50 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <span className="block text-[11px] font-semibold text-[#007AFF] dark:text-[#64D2FF]">
                              {rec.category}
                            </span>
                            <span className="block text-xs sm:text-[13px] font-medium text-[#1C1C1E] dark:text-white leading-snug">
                              {rec.question}
                            </span>
                          </div>
                          <ArrowUpRight
                            className="w-4 h-4 text-slate-400 group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                            aria-hidden="true"
                          />
                        </motion.button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const isLastModel = idx === messages.length - 1 && !isUser;

                    if (isUser) {
                      return (
                        <motion.div
                          key={msg.id}
                          initial={{ opacity: 0, y: 8, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ duration: 0.16, ease: PROMOTION_EASE }}
                          style={{ transformOrigin: 'bottom right' }}
                          className="flex justify-end gpu-layer"
                        >
                          <div className="max-w-[86%] rounded-[18px] rounded-br-[6px] bg-[#007AFF] dark:bg-[#0A84FF] text-white px-4 py-2.5 text-[13px] sm:text-sm leading-relaxed shadow-[0_2px_10px_rgba(0,122,255,0.22)]">
                            {msg.sectionTitle && (
                              <span className="block text-[11px] font-semibold text-white/80 mb-0.5">
                                Fokus: {msg.sectionTitle}
                              </span>
                            )}
                            <span>{msg.text}</span>
                          </div>
                        </motion.div>
                      );
                    }

                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.18, ease: PROMOTION_EASE }}
                        style={{ transformOrigin: 'bottom left' }}
                        className="flex flex-col items-start gap-1.5 gpu-layer"
                      >
                        <div className="w-full rounded-[18px] rounded-bl-[6px] ios-glass-tile text-[#1C1C1E] dark:text-slate-100 px-4 py-3">
                          {msg.text ? (
                            <SimpleMarkdown content={msg.text} />
                          ) : (
                            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-500 dark:text-slate-300 py-0.5">
                              <span className="inline-flex items-center gap-1 px-1.5 py-1 rounded-full bg-[#007AFF]/10 dark:bg-[#0A84FF]/20" aria-hidden="true">
                                <span
                                  className="ios-typing-dot w-1.5 h-1.5 rounded-full bg-[#007AFF] dark:bg-[#64D2FF]"
                                  style={{ animationDelay: '0ms' }}
                                />
                                <span
                                  className="ios-typing-dot w-1.5 h-1.5 rounded-full bg-[#007AFF] dark:bg-[#64D2FF]"
                                  style={{ animationDelay: '160ms' }}
                                />
                                <span
                                  className="ios-typing-dot w-1.5 h-1.5 rounded-full bg-[#007AFF] dark:bg-[#64D2FF]"
                                  style={{ animationDelay: '320ms' }}
                                />
                              </span>
                              <span>Menelaah data proyek Anda...</span>
                            </div>
                          )}
                        </div>

                        {(!isStreaming || !isLastModel) && msg.text && (
                          <motion.div
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.14, ease: PROMOTION_EASE }}
                            className="flex flex-wrap items-center gap-3 px-1"
                          >
                            <button
                              type="button"
                              disabled={exportingPdfId === msg.id}
                              onClick={() => void handleDownloadNarrativePdf(msg.id, msg.text, msg.mode)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 text-[11px] font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:bg-[#007AFF]/18 dark:hover:bg-[#0A84FF]/30 active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer disabled:opacity-60"
                            >
                              {exportingPdfId === msg.id ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  <span>Membuat PDF...</span>
                                </>
                              ) : exportedPdfId === msg.id ? (
                                <motion.span
                                  key="pdf-done"
                                  initial={{ scale: 0.9, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  className="inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5 text-[#15803D] dark:text-[#30D158]" aria-hidden="true" />
                                  <span className="text-[#15803D] dark:text-[#30D158]">PDF Diunduh</span>
                                </motion.span>
                              ) : (
                                <>
                                  <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Unduh PDF</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyAnswer(msg.id, msg.text)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-[#1C1C1E] dark:hover:text-white active:scale-[0.96] transition-[transform,color] duration-150 cursor-pointer"
                            >
                              <AnimatePresence mode="wait" initial={false}>
                                {copiedId === msg.id ? (
                                  <motion.span
                                    key="copied"
                                    initial={{ opacity: 0, scale: 0.9 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.9 }}
                                    transition={{ duration: 0.1, ease: PROMOTION_EASE }}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3.5 h-3.5 text-[#15803D] dark:text-[#30D158]" aria-hidden="true" />
                                    <span className="text-[#15803D] dark:text-[#30D158]">Tersalin</span>
                                  </motion.span>
                                ) : (
                                  <motion.span
                                    key="copy"
                                    initial={{ opacity: 0, scale: 0.92 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.92 }}
                                    transition={{ duration: 0.1, ease: PROMOTION_EASE }}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Salin jawaban</span>
                                  </motion.span>
                                )}
                              </AnimatePresence>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadMarkdownText(msg.text)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-[#1C1C1E] dark:hover:text-white active:scale-[0.96] transition-[transform,color] duration-150 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Unduh .txt</span>
                            </button>
                          </motion.div>
                        )}
                      </motion.div>
                    );
                  })}

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-[14px] border border-[#FF3B30]/30 bg-[#FF3B30]/[0.10] dark:bg-[#FF453A]/15 backdrop-blur-md px-3.5 py-3 text-xs text-[#C81E1E] dark:text-[#FF6961] space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="leading-relaxed">{errorMsg}</span>
                      </div>
                      {lastUserQuestion && (
                        <button
                          type="button"
                          onClick={() =>
                            void sendQuestion(lastUserQuestion, { retryExistingHistory: true })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#FF3B30] hover:bg-[#DC2626] text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Coba Kirim Ulang</span>
                        </button>
                      )}
                    </div>
                  )}

                  {!isStreaming && followUpSuggestions.length > 0 && (
                    <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Rekomendasi pertanyaan lanjutan
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowRecommendationsPanel(true)}
                          className="text-[11px] font-semibold text-[#007AFF] dark:text-[#64D2FF] hover:underline cursor-pointer"
                        >
                          Lihat semua
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {followUpSuggestions.map((sug) => (
                          <button
                            key={sug.id}
                            type="button"
                            onClick={() => void sendQuestion(sug.question)}
                            className="w-full text-left px-3 py-2 min-h-[40px] rounded-[12px] ios-glass-tile hover:border-[#007AFF]/50 dark:hover:border-[#0A84FF]/60 hover:bg-[#007AFF]/[0.05] dark:hover:bg-[#0A84FF]/[0.1] transition-[background-color,border-color] duration-150 flex items-center justify-between gap-2.5 group cursor-pointer"
                          >
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-snug">
                              {sug.question}
                            </span>
                            <ArrowUpRight
                              className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#007AFF] dark:group-hover:text-[#64D2FF] shrink-0"
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Composer */}
            <form
              onSubmit={handleSubmit}
              className="px-4 sm:px-5 py-3 border-t border-black/[0.06] dark:border-white/[0.08] bg-white/55 dark:bg-white/[0.04] backdrop-blur-xl shrink-0 space-y-1.5"
            >
              <div className="flex items-end gap-2">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={inputValue}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    resizeTextarea(e.target);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Tanyakan apa saja tentang data FS proyek ini..."
                  aria-label="Pertanyaan mengenai studi kelayakan proyek"
                  className="flex-1 resize-none rounded-[14px] ios-glass-control px-3.5 py-2.5 min-h-[44px] max-h-[120px] text-sm text-[#1C1C1E] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 transition-colors"
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    aria-label="Hentikan jawaban AI"
                    title="Hentikan"
                    className="inline-flex items-center justify-center w-11 h-11 rounded-[14px] bg-[#FF3B30] hover:bg-[#DC2626] text-white active:scale-[0.97] transition-[transform,background-color,opacity] duration-150 shrink-0 cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputValue.trim()}
                    aria-label="Kirim pertanyaan"
                    title="Kirim pertanyaan"
                    className="inline-flex items-center justify-center w-11 h-11 rounded-[14px] bg-[#007AFF] hover:bg-[#0062CC] text-white shadow-[0_2px_8px_rgba(0,122,255,0.24)] active:scale-[0.97] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed transition-[transform,background-color,opacity] duration-150 shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Jawaban dihitung dari angka real-time proyek aktif · Enter untuk kirim
              </p>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
