import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';

export const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const PROMOTION_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const IOS_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 40,
  mass: 0.72,
};

export const IOS_SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 600,
  damping: 42,
  mass: 0.62,
};

export const IOS_SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 38,
  mass: 0.78,
};

interface AnimatedNumberProps {
  value: number | null | undefined;
  format: (value: number) => string;
  fallback?: string;
  className?: string;
  duration?: number;
}

/**
 * Smoothly rolls numeric KPI/financial values when they change,
 * writing directly to textContent via ref for 120fps updates without React re-renders.
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  format,
  fallback = '—',
  className,
  duration = 0.28,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isValid = typeof value === 'number' && Number.isFinite(value);
  const initialVal = isValid ? value : 0;

  const motionVal = useMotionValue(initialVal);
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const formatRef = useRef(format);
  formatRef.current = format;
  const lastRenderedRef = useRef<string>(isValid ? format(initialVal) : fallback);
  const hasMountedRef = useRef(false);
  const isAnimatingRef = useRef(false);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    if (!isValid) {
      isAnimatingRef.current = false;
      el.textContent = fallback;
      lastRenderedRef.current = fallback;
      return;
    }

    if (!hasMountedRef.current || prefersReducedMotion) {
      hasMountedRef.current = true;
      isAnimatingRef.current = false;
      motionVal.jump(value);
      const formatted = formatRef.current(value);
      el.textContent = formatted;
      lastRenderedRef.current = formatted;
      return;
    }

    isAnimatingRef.current = true;
    const controls = animate(motionVal, value, {
      duration,
      ease: PROMOTION_EASE,
      onUpdate: (latest) => {
        const node = spanRef.current;
        if (!node) return;
        const formatted = formatRef.current(latest);
        if (formatted !== lastRenderedRef.current) {
          node.textContent = formatted;
          lastRenderedRef.current = formatted;
        }
      },
      onComplete: () => {
        isAnimatingRef.current = false;
        const node = spanRef.current;
        if (!node) return;
        const exact = formatRef.current(value);
        node.textContent = exact;
        lastRenderedRef.current = exact;
      },
    });

    return () => {
      isAnimatingRef.current = false;
      controls.stop();
    };
  }, [value, isValid, fallback, duration, prefersReducedMotion, motionVal]);

  useEffect(() => {
    const el = spanRef.current;
    if (!el || !isValid || isAnimatingRef.current) return;
    const formatted = format(value);
    if (formatted !== lastRenderedRef.current) {
      el.textContent = formatted;
      lastRenderedRef.current = formatted;
    }
  }, [format, isValid, value]);

  return (
    <span ref={spanRef} className={className}>
      {isValid ? format(value) : fallback}
    </span>
  );
};

interface CollapsibleContentProps {
  isOpen: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Smooth height + opacity accordion wrapper tuned for 120Hz displays.
 */
export const CollapsibleContent: React.FC<CollapsibleContentProps> = ({
  isOpen,
  children,
  className = '',
}) => {
  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          key="collapsible-body"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{
            height: { duration: 0.22, ease: PROMOTION_EASE },
            opacity: { duration: 0.15, ease: 'easeOut' },
          }}
          style={{ willChange: 'height, opacity' }}
          className={`overflow-hidden ${className}`}
        >
          <div className="gpu-layer">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export interface ToastNotice {
  id: number;
  text: string;
  tone?: 'success' | 'info';
}

interface ToastBannerProps {
  toast: ToastNotice | null;
  onDismiss: () => void;
}

export const ToastBanner: React.FC<ToastBannerProps> = ({ toast, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 inset-x-0 z-50 flex justify-center px-4 pointer-events-none print:hidden"
    >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{
              y: IOS_SPRING_SNAPPY,
              scale: IOS_SPRING_SNAPPY,
              opacity: { duration: 0.14, ease: 'easeOut' },
            }}
            style={{ willChange: 'transform, opacity' }}
            role="status"
            className="pointer-events-auto gpu-layer max-w-md flex items-center gap-2.5 pl-3.5 pr-2.5 py-2.5 rounded-2xl bg-[#161B28]/72 dark:bg-[#1E2436]/72 text-white backdrop-blur-2xl border border-white/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_16px_40px_rgba(0,0,0,0.34)] text-xs sm:text-sm font-medium"
          >
            {toast.tone === 'info' ? (
              <Info className="w-4 h-4 text-[#64D2FF] shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#30D158] shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0">{toast.text}</span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup notifikasi"
              className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface RevealSectionProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

/**
 * Subtle viewport scroll-reveal wrapper tuned for 120Hz scroll smoothness.
 * Pre-triggers 80px ahead of viewport to avoid pop-in jank while scrolling fast.
 */
export const RevealSection: React.FC<RevealSectionProps> = ({
  children,
  className,
  delay = 0,
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.01, margin: '80px 0px' }}
      transition={{ duration: 0.2, delay, ease: PROMOTION_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

