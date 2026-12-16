import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface AutoScrollTextProps {
  children: React.ReactNode;
  className?: string;
  align?: 'left' | 'right' | 'center';
  speedPxPerSec?: number;
  gapPx?: number;
  as?: 'span' | 'div' | 'p' | 'h2' | 'h3' | 'h4';
  id?: string;
  title?: string;
}

interface ScrollMetrics {
  overflowing: boolean;
  distance: number;
  durationSec: number;
}

export const AutoScrollText: React.FC<AutoScrollTextProps> = ({
  children,
  className = '',
  align = 'left',
  speedPxPerSec = 38,
  gapPx = 36,
  as = 'span',
  id,
  title,
}) => {
  const containerRef = useRef<HTMLElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [metrics, setMetrics] = useState<ScrollMetrics>({
    overflowing: false,
    distance: 0,
    durationSec: 6,
  });

  useLayoutEffect(() => {
    const containerEl = containerRef.current;
    const textEl = measureRef.current;
    if (!containerEl || !textEl) return;

    const update = () => {
      const availableWidth = containerEl.getBoundingClientRect().width;
      const contentWidth = textEl.getBoundingClientRect().width;
      const overflowPx = contentWidth - availableWidth;

      setMetrics((prev) => {
        const shouldScroll = prev.overflowing ? overflowPx > 0.5 : overflowPx > 2;
        if (!shouldScroll) {
          if (!prev.overflowing) return prev;
          return { overflowing: false, distance: 0, durationSec: 6 };
        }
        const distance = Math.ceil(contentWidth + gapPx);
        const scrollSeconds = Math.max(3.0, distance / Math.max(15, speedPxPerSec));
        const durationSec = Number((scrollSeconds / 0.76).toFixed(2));

        if (
          prev.overflowing &&
          Math.abs(prev.distance - distance) <= 1 &&
          Math.abs(prev.durationSec - durationSec) <= 0.1
        ) {
          return prev;
        }
        return { overflowing: true, distance, durationSec };
      });
    };

    update();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(containerEl);
      ro.observe(textEl);
    }

    return () => {
      ro?.disconnect();
    };
  }, [children, gapPx, speedPxPerSec]);

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (!active) return;
      const containerEl = containerRef.current;
      const textEl = measureRef.current;
      if (!containerEl || !textEl) return;
      const availableWidth = containerEl.getBoundingClientRect().width;
      const contentWidth = textEl.getBoundingClientRect().width;
      const overflowPx = contentWidth - availableWidth;
      setMetrics((prev) => {
        const shouldScroll = overflowPx > 2;
        if (!shouldScroll) {
          return prev.overflowing ? { overflowing: false, distance: 0, durationSec: 6 } : prev;
        }
        const distance = Math.ceil(contentWidth + gapPx);
        const scrollSeconds = Math.max(3.0, distance / Math.max(15, speedPxPerSec));
        const durationSec = Number((scrollSeconds / 0.76).toFixed(2));
        return { overflowing: true, distance, durationSec };
      });
    });
    return () => {
      active = false;
    };
  }, [children, gapPx, speedPxPerSec]);

  const alignClass = !metrics.overflowing
    ? align === 'right'
      ? 'text-right'
      : align === 'center'
        ? 'text-center'
        : 'text-left'
    : 'text-left';

  const Tag = as;
  const resolvedTitle =
    title ?? (metrics.overflowing && (typeof children === 'string' || typeof children === 'number') ? String(children) : undefined);

  return (
    <Tag
      ref={containerRef as React.RefObject<never>}
      id={id}
      title={resolvedTitle}
      className={`auto-scroll-viewport block min-w-0 max-w-full ${
        metrics.overflowing ? 'is-scrolling' : ''
      } ${alignClass} ${className}`}
    >
      <span
        className={metrics.overflowing ? 'auto-scroll-track' : 'inline-block max-w-full align-bottom'}
        style={
          metrics.overflowing
            ? ({
                '--auto-scroll-distance': `${metrics.distance}px`,
                '--auto-scroll-duration': `${metrics.durationSec}s`,
              } as React.CSSProperties)
            : undefined
        }
      >
        <span ref={measureRef} className="inline-block whitespace-nowrap">
          {children}
        </span>
        {metrics.overflowing && (
          <>
            <span
              aria-hidden="true"
              style={{ width: `${gapPx}px` }}
              className="inline-block shrink-0"
            />
            <span
              aria-hidden="true"
              className="auto-scroll-duplicate inline-block whitespace-nowrap"
            >
              {children}
            </span>
          </>
        )}
      </span>
    </Tag>
  );
};
