import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Download } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING_SNAPPY, PROMOTION_EASE } from './MotionPrimitives';

export interface CardExportMenuItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  onSelect: () => void | Promise<void>;
  disabled?: boolean;
}

interface CardExportMenuProps {
  items: CardExportMenuItem[];
  label?: string;
  title?: string;
  testId?: string;
  compact?: boolean;
  disabled?: boolean;
}

export const CardExportMenu: React.FC<CardExportMenuProps> = ({
  items,
  label = 'Ekspor',
  title = 'Pilih format ekspor',
  testId,
  compact = false,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 12,
    width: 224,
    maxHeight: 320,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuW = Math.min(244, Math.max(200, vw - 24));
    const desiredLeft = rect.right - menuW;
    const clampedLeft = Math.max(12, Math.min(desiredLeft, vw - 12 - menuW));
    const top = rect.bottom + 8;
    const maxH = Math.max(160, vh - top - 12);

    setMenuStyle({
      top,
      left: clampedLeft,
      width: menuW,
      maxHeight: maxH,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const inTrigger = triggerRef.current?.contains(target) ?? false;
      const inMenu = menuRef.current?.contains(target) ?? false;
      if (!inTrigger && !inMenu) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  const handleToggle = () => {
    if (disabled || items.length === 0) return;
    if (!isOpen) {
      updatePosition();
    }
    setIsOpen((prev) => !prev);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        disabled={disabled || items.length === 0}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        title={title}
        aria-label={title}
        data-testid={testId}
        className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-[10px] ios-glass-control hover:bg-white/85 dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 active:scale-[0.97] transition-[transform,background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-2.5 py-1.5' : 'px-3 py-1.5'
        }`}
      >
        <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#64D2FF] shrink-0" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ios-chevron-spring ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                ref={menuRef}
                role="menu"
                aria-label={title}
                initial={{ opacity: 0, scale: 0.96, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -6, transition: { duration: 0.12, ease: 'easeIn' } }}
                transition={{ ...IOS_SPRING_SNAPPY, opacity: { duration: 0.14, ease: PROMOTION_EASE } }}
                style={{
                  position: 'fixed',
                  top: `${menuStyle.top}px`,
                  left: `${menuStyle.left}px`,
                  width: `${menuStyle.width}px`,
                  maxHeight: `${menuStyle.maxHeight}px`,
                  transformOrigin: 'top right',
                  willChange: 'transform, opacity',
                }}
                className="z-[9999] overflow-y-auto overscroll-contain rounded-[16px] ios-glass-dropdown p-1.5 space-y-0.5 text-left"
              >
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setIsOpen(false);
                        void item.onSelect();
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[11px] text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      <span className="w-7 h-7 rounded-[9px] bg-[#007AFF]/10 dark:bg-[#0A84FF]/18 flex items-center justify-center shrink-0">
                        <Icon
                          className={`w-3.5 h-3.5 ${item.iconClassName || 'text-[#007AFF] dark:text-[#64D2FF]'}`}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-[#1C1C1E] dark:text-white leading-tight">
                          {item.label}
                        </span>
                        {item.description && (
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {item.description}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
};
