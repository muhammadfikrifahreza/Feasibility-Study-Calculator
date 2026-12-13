import React from 'react';
import { AnimatedNumber } from './MotionPrimitives';

export type BannerTheme = 'blue' | 'emerald' | 'amber' | 'violet';

interface StepVisualBannerProps {
  kicker: string;
  title: string;
  description: string;
  theme: BannerTheme;
  action?: React.ReactNode;
  metricLabel?: string;
  metricValue?: string;
  metricNumericValue?: number;
  metricFormatter?: (value: number) => string;
}

const THEME_STYLES: Record<
  BannerTheme,
  {
    kickerText: string;
    metricAccent: string;
  }
> = {
  blue: {
    kickerText: 'text-[#007AFF] dark:text-[#64D2FF]',
    metricAccent: 'text-[#007AFF] dark:text-[#64D2FF]',
  },
  emerald: {
    kickerText: 'text-[#0D9488] dark:text-[#30D158]',
    metricAccent: 'text-[#15803D] dark:text-[#30D158]',
  },
  amber: {
    kickerText: 'text-[#D97706] dark:text-[#FBBF24]',
    metricAccent: 'text-[#B45309] dark:text-[#FBBF24]',
  },
  violet: {
    kickerText: 'text-[#7C3AED] dark:text-[#C4B5FD]',
    metricAccent: 'text-[#6D28D9] dark:text-[#C4B5FD]',
  },
};

export const StepVisualBanner: React.FC<StepVisualBannerProps> = ({
  kicker,
  title,
  description,
  theme,
  action,
  metricLabel,
  metricValue,
  metricNumericValue,
  metricFormatter,
}) => {
  const styles = THEME_STYLES[theme];
  const hasMetric =
    Boolean(metricLabel) &&
    (Boolean(metricValue) || (typeof metricNumericValue === 'number' && Boolean(metricFormatter)));

  return (
    <div className="ios-surface px-5 py-4 sm:px-6 sm:py-5 transition-colors">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className={`text-xs font-semibold tracking-wide ${styles.kickerText}`}>
            {kicker}
          </p>
          <h2 className="text-lg sm:text-[22px] leading-snug font-bold text-[#1C1C1E] dark:text-white mt-0.5">
            {title}
          </h2>
          <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed text-justify">
            {description}
          </p>
        </div>

        {(hasMetric || action) && (
          <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 sm:gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-black/[0.06] dark:border-white/[0.08] min-w-0 w-full md:w-auto">
            {hasMetric && (
              <div className="md:text-right">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                  {metricLabel}
                </span>
                <span className={`text-base sm:text-xl font-bold font-kpi tabular-nums ${styles.metricAccent}`}>
                  {typeof metricNumericValue === 'number' && metricFormatter ? (
                    <AnimatedNumber value={metricNumericValue} format={metricFormatter} />
                  ) : (
                    metricValue
                  )}
                </span>
              </div>
            )}
            {action && <div className="min-w-0 max-w-full w-full sm:w-auto">{action}</div>}
          </div>
        )}
      </div>
    </div>
  );
};
