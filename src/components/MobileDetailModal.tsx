import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';

interface MobileDetailModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  /** Breakpoint at which the desktop inline detail pane takes over ('md' = 768px, 'lg' = 1024px) */
  breakpoint?: 'md' | 'lg';
  onClose: () => void;
  /** Optional custom handler for right flick (default: onClose) */
  onSwipeBack?: () => void;
  /** Optional handler for left flick (forward / next) */
  onSwipeForward?: () => void;
  children: React.ReactNode;
}

/**
 * スマホ画面用の詳細ポップアップモーダル。
 * z-40 でモバイル下部タブバー(z-30)より上、編集モーダル・ライトボックス(z-50)より下に配置します。
 */
export const MobileDetailModal: React.FC<MobileDetailModalProps> = ({
  isOpen,
  title,
  subtitle,
  icon,
  headerActions,
  breakpoint = 'md',
  onClose,
  onSwipeBack,
  onSwipeForward,
  children,
}) => {
  const swipeHandlers = useHorizontalSwipe({
    enabled: isOpen,
    stopPropagation: true,
    onSwipeRight: () => {
      if (onSwipeBack) {
        onSwipeBack();
      } else {
        onClose();
      }
    },
    onSwipeLeft: () => {
      onSwipeForward?.();
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hideClass = breakpoint === 'lg' ? 'lg:hidden' : 'md:hidden';

  return (
    <div
      {...swipeHandlers}
      className={`${hideClass} fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3 sm:p-4`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl max-h-[88dvh] rounded-2xl bg-[#F4F4F2] dark:bg-[#141517] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl flex flex-col overflow-hidden">
        {/* Sticky Modal Header */}
        <div className="px-3 py-2.5 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {icon && (
              <span className="text-[#2D5A7B] dark:text-[#70A6CE] shrink-0 flex items-center">
                {icon}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate leading-tight">
                {title}
              </div>
              {subtitle && (
                <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate leading-tight mt-0.5">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="詳細を閉じる"
              className="h-8 px-2.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#5A5E66] dark:text-[#D4D8DF] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>閉じる</span>
            </button>
          </div>
        </div>

        {/* Scrollable Detail Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>
  );
};
