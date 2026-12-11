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
        className={`flex items-center rounded-[11px] border bg-slate-50/90 dark:bg-[#1A2130] transition-colors duration-150 focus-within:bg-white dark:focus-within:bg-[#1F283B] focus-within:ring-[3px] focus-within:ring-[#1D4ED8]/18 ${
          error || isNegativeInvalid
            ? 'border-[#BE123C] focus-within:border-[#BE123C] focus-within:ring-[#BE123C]/20'
            : 'border-slate-900/[0.1] dark:border-white/[0.12] focus-within:border-[#1D4ED8] dark:focus-within:border-[#3B82F6]'
        } ${disabled ? 'bg-slate-100 dark:bg-[#121722] text-slate-400 dark:text-slate-500 cursor-not-allowed' : ''}`}
      >
        {prefix && (
          <span className="pl-3 pr-1.5 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 select-none shrink-0">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          aria-label={ariaLabel}
          aria-invalid={Boolean(error || isNegativeInvalid)}
          disabled={disabled}
          value={focused ? draft : formatDisplay(value)}
          onFocus={handleFocus}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="0"
          className={`w-full min-w-0 py-2 text-sm font-mono tabular-nums font-medium text-right text-[#0F172A] dark:text-white bg-transparent focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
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
