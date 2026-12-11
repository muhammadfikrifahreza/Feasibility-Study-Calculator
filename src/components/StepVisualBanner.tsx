import React from 'react';

export type BannerTheme = 'blue' | 'emerald' | 'amber' | 'violet';

interface StepVisualBannerProps {
  kicker: string;
  title: string;
  description: string;
  theme: BannerTheme;
  action?: React.ReactNode;
  metricLabel?: string;
  metricValue?: string;
}

const THEME_STYLES: Record<
  BannerTheme,
  {
    accentBar: string;
    badge: string;
    metricAccent: string;
  }
> = {
  blue: {
    accentBar: 'bg-[#1D4ED8] dark:bg-[#3B82F6]',
    badge: 'bg-[#1D4ED8]/10 text-[#1D4ED8] dark:bg-[#3B82F6]/15 dark:text-[#93C5FD]',
    metricAccent: 'text-[#0F172A] dark:text-white',
  },
  emerald: {
    accentBar: 'bg-[#047857] dark:bg-[#34D399]',
    badge: 'bg-[#059669]/10 text-[#047857] dark:bg-[#34D399]/15 dark:text-[#34D399]',
    metricAccent: 'text-[#047857] dark:text-[#34D399]',
  },
  amber: {
    accentBar: 'bg-[#B45309] dark:bg-[#F59E0B]',
    badge: 'bg-[#D97706]/10 text-[#B45309] dark:bg-[#F59E0B]/15 dark:text-[#FCD34D]',
    metricAccent: 'text-[#B45309] dark:text-[#FCD34D]',
  },
  violet: {
    accentBar: 'bg-[#4338CA] dark:bg-[#818CF8]',
    badge: 'bg-[#4F46E5]/10 text-[#4338CA] dark:bg-[#818CF8]/15 dark:text-[#C7D2FE]',
    metricAccent: 'text-[#4338CA] dark:text-[#C7D2FE]',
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
}) => {
  const styles = THEME_STYLES[theme];
  const cleanKicker = kicker.replace(/\s*·\s*/g, ' — ');

  return (
    <div className="ios-surface relative overflow-hidden px-5 py-4 sm:px-6 sm:py-5 transition-colors">
      <div
        aria-hidden="true"
        className={`absolute left-0 top-0 bottom-0 w-1 ${styles.accentBar}`}
      />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pl-1.5">
        <div className="min-w-0 max-w-[65ch]">
          <span
            className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold ${styles.badge}`}
          >
            {cleanKicker}
          </span>
          <h1 className="text-xl sm:text-2xl leading-snug font-bold text-[#0F172A] dark:text-white mt-2">
            {title}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
            {description}
          </p>
        </div>

        {(metricValue || action) && (
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-slate-900/[0.06] dark:border-white/[0.08] shrink-0">
            {metricLabel && metricValue && (
              <div className="md:text-right">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                  {metricLabel}
                </span>
                <span className={`text-base sm:text-lg font-bold font-kpi tabular-nums ${styles.metricAccent}`}>
                  {metricValue}
                </span>
              </div>
            )}
            {action && <div className="shrink-0">{action}</div>}
          </div>
        )}
      </div>
    </div>
  );
};
