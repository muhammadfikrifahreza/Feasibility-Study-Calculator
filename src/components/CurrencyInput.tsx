import React, { useState, useEffect } from 'react';
import { formatInputThousands, parseNumericInput } from '../utils/formatters';

interface CurrencyInputProps {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  prefix?: string;
  suffix?: string;
  allowDecimal?: boolean;
  disableGrouping?: boolean;
  min?: number;
  max?: number;
  disabled?: boolean;
  error?: string;
  className?: string;
}

export const CurrencyInput: React.FC<CurrencyInputProps> = ({
  id,
  value,
  onChange,
  ariaLabel,
  prefix = 'Rp',
  suffix,
  allowDecimal = false,
  disableGrouping = false,
  min = 0,
  max,
  disabled = false,
  error,
  className = '',
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>('');

  const formatDisplay = (num: number): string => {
    if (!Number.isFinite(num)) return '0';
    if (disableGrouping) {
      return String(Math.round(num));
    }
    if (allowDecimal) {
      return num.toLocaleString('id-ID', { maximumFractionDigits: 2 });
    }
    return formatInputThousands(num);
  };

  useEffect(() => {
    if (!focused) {
      setDraft(formatDisplay(value));
    }
  }, [value, focused]);

  const handleFocus = () => {
    setFocused(true);
    setDraft(value === 0 ? '' : String(value).replace('.', ','));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);

    if (raw.trim() === '' || raw.trim() === '-') {
      return;
    }

    const parsed = allowDecimal
      ? Number(raw.replace(/[^0-9,.-]/g, '').replace(',', '.'))
      : parseNumericInput(raw);

    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (draft.trim() === '' || draft.trim() === '-') {
      onChange(0);
      setDraft('0');
      return;
    }
    const parsed = allowDecimal
      ? Number(draft.replace(/[^0-9,.-]/g, '').replace(',', '.'))
      : parseNumericInput(draft);

    if (!Number.isFinite(parsed)) {
      onChange(0);
      setDraft('0');
      return;
    }

    let finalValue = parsed;
    if (min !== undefined && finalValue < min && finalValue >= 0) {
      finalValue = min;
    }
    if (max !== undefined && finalValue > max) {
      finalValue = max;
    }
    onChange(finalValue);
    setDraft(formatDisplay(finalValue));
  };

  const isNegativeInvalid = Number.isFinite(value) && value < min;

  return (
    <div className={className}>
      <div
        className={`flex items-center rounded-[13px] border bg-white/46 dark:bg-white/[0.065] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[background-color,border-color,box-shadow] duration-150 ease-out focus-within:bg-white/78 dark:focus-within:bg-white/[0.12] ${
          error || isNegativeInvalid
            ? 'border-[#FF3B30] focus-within:border-[#FF3B30] focus-within:shadow-[0_0_0_3.5px_rgba(255,59,48,0.18)]'
            : 'border-black/[0.08] dark:border-white/[0.13] hover:border-black/[0.14] dark:hover:border-white/[0.22] focus-within:border-[#007AFF] dark:focus-within:border-[#0A84FF] focus-within:shadow-[0_0_0_3.5px_rgba(0,122,255,0.18)]'
        } ${disabled ? 'bg-black/[0.05] dark:bg-white/[0.03] text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-70' : ''}`}
      >
        {prefix && (
          <span className="pl-3 pr-1.5 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 select-none shrink-0">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type="text"
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          aria-label={ariaLabel}
          aria-invalid={Boolean(error || isNegativeInvalid)}
          disabled={disabled}
          value={focused ? draft : formatDisplay(value)}
          onFocus={handleFocus}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="0"
          className={`w-full min-w-0 py-2.5 text-sm sm:text-base font-kpi font-semibold text-right text-[#1C1C1E] dark:text-white bg-transparent focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
            prefix ? 'pl-1' : 'pl-3'
          } ${suffix ? 'pr-1' : 'pr-3'}`}
        />
        {suffix && (
          <span className="pr-3 pl-1 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 select-none shrink-0">
            {suffix}
          </span>
        )}
      </div>
      {(error || isNegativeInvalid) && (
        <p className="mt-1 text-xs text-[#C81E1E] dark:text-[#FF6961]">
          {error || `Nilai tidak boleh kurang dari ${min}.`}
        </p>
      )}
    </div>
  );
};
