import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface MiniSparklineProps {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  autoTone?: boolean;
  showZeroLine?: boolean;
  ariaLabel?: string;
  className?: string;
}

export const MiniSparkline: React.FC<MiniSparklineProps> = ({
  values,
  width = 76,
  height = 24,
  color,
  autoTone = false,
  showZeroLine = false,
  ariaLabel,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();

  const geometry = useMemo(() => {
    const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
    if (clean.length === 0) return null;

    const padX = 3;
    const padY = 3;
    const innerW = Math.max(1, width - padX * 2);
    const innerH = Math.max(1, height - padY * 2);

    const minVal = Math.min(...clean);
    const maxVal = Math.max(...clean);
    const allZero = minVal === 0 && maxVal === 0;
    const range = maxVal - minVal;

    const toY = (val: number): number => {
      if (range < 1e-9) {
        return padY + innerH / 2;
      }
      return padY + innerH - ((val - minVal) / range) * innerH;
    };

    const points = clean.map((val, idx) => {
      const x =
        clean.length === 1
          ? padX + innerW / 2
          : padX + (idx / (clean.length - 1)) * innerW;
      const y = toY(val);
      return { x, y, val };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    const baselineY =
      minVal < 0 && maxVal > 0
        ? toY(0)
        : minVal >= 0
        ? padY + innerH
        : padY;

    const areaPath =
      points.length >= 2
        ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L${points[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`
        : '';

    const last = points[points.length - 1];
    const first = points[0];

    let resolvedColor = color ?? '#007AFF';
    if (autoTone && !color) {
      if (allZero) {
        resolvedColor = '#94a3b8';
      } else if (last.val < 0) {
        resolvedColor = '#EF4444';
      } else if (last.val >= first.val) {
        resolvedColor = '#10B981';
      } else {
        resolvedColor = '#F59E0B';
      }
    }

    return {
      points,
      linePath,
      areaPath,
      zeroY: minVal < 0 && maxVal > 0 ? toY(0) : null,
      allZero,
      resolvedColor,
      lastPoint: last,
    };
  }, [values, width, height, color, autoTone]);

  if (!geometry) return null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      className={`inline-block shrink-0 overflow-visible ${className}`}
    >
      {showZeroLine && geometry.zeroY !== null && (
        <line
          x1={2}
          x2={width - 2}
          y1={geometry.zeroY}
          y2={geometry.zeroY}
          stroke="currentColor"
          strokeOpacity={0.22}
          strokeWidth={1}
          strokeDasharray="2 2"
        />
      )}

      {geometry.areaPath && !geometry.allZero && (
        <motion.path
          d={geometry.areaPath}
          fill={geometry.resolvedColor}
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 0.14 }}
          transition={{ duration: 0.45, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
        />
      )}

      {geometry.points.length >= 2 && (
        <motion.path
          d={geometry.linePath}
          fill="none"
          stroke={geometry.resolvedColor}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={geometry.allZero ? 0.4 : 1}
          initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        />
      )}

      {!prefersReducedMotion && !geometry.allZero && (
        <motion.circle
          cx={geometry.lastPoint.x}
          cy={geometry.lastPoint.y}
          r={3.8}
          fill={geometry.resolvedColor}
          className="print:hidden"
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{
            scale: [0.85, 1.45, 0.85],
            opacity: [0.35, 0, 0.35],
          }}
          transition={{
            duration: 2.6,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: 0.5,
          }}
        />
      )}

      <motion.circle
        cx={geometry.lastPoint.x}
        cy={geometry.lastPoint.y}
        r={geometry.allZero ? 1.8 : 2.3}
        fill={geometry.resolvedColor}
        fillOpacity={geometry.allZero ? 0.5 : 1}
        initial={prefersReducedMotion ? false : { scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.28, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
};
