import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, Trash2, X } from 'lucide-react';

export interface ModalActionHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  isHidden?: boolean;
  onClose?: () => void;
  onCancel?: () => void;
}

export const ModalActionHeader: React.FC<ModalActionHeaderProps> = ({
  title,
  subtitle,
  icon,
  isHidden = false,
  onClose,
  onCancel,
}) => {
  const handleClose = onClose || onCancel;

  return (
    <div className="shrink-0 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E]">
      <div className="px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="shrink-0">{icon}</span>}
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                {title}
              </h2>
              {isHidden && (
                <span className="text-[11px] font-semibold text-[#A32D2D] dark:text-[#E88787] shrink-0 whitespace-nowrap">
                  [非表示中]
                </span>
              )}
            </div>
            {subtitle && (
              <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        {handleClose && (
          <button
            type="button"
            onClick={handleClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export interface ModalActionFooterProps {
  formId?: string;
  onCancel: () => void;
  onSaveClick?: () => void;
  saveLabel?: string;
  saveDisabled?: boolean;
  canDelete?: boolean;
  isHidden?: boolean;
  canRestore?: boolean;
  onRestore?: () => void;
  deleteConfirmMessage?: string;
  onConfirmDelete?: () => void;
  resetKey?: string | number | boolean;
}

export const ModalActionFooter: React.FC<ModalActionFooterProps> = ({
  formId,
  onCancel,
  onSaveClick,
  saveLabel = '保存する',
  saveDisabled = false,
  canDelete = false,
  isHidden = false,
  canRestore = false,
  onRestore,
  deleteConfirmMessage = '非表示フラグをONにします（開発者以外からは見えなくなります）。削除しますか？',
  onConfirmDelete,
  resetKey,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setConfirmOpen(false);
  }, [resetKey, canDelete, isHidden]);

  const hasLeftAction =
    (isHidden && canRestore && Boolean(onRestore)) ||
    (canDelete && Boolean(onConfirmDelete) && !isHidden);

  return (
    <div className="shrink-0 border-t border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E]">
      {confirmOpen && canDelete && onConfirmDelete && (
        <div className="px-3.5 sm:px-5 py-2.5 border-b border-[#F2CACA] dark:border-[#522D31] bg-[#FDF2F2] dark:bg-[#2B1D1F] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-[#A32D2D] dark:text-[#E88787] min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="leading-snug">{deleteConfirmMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#3A3F47] bg-white dark:bg-[#1C1E22] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] whitespace-nowrap"
            >
              戻る
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmOpen(false);
                onConfirmDelete();
              }}
              className="h-8 px-3 rounded-md bg-[#C43E3E] hover:bg-[#A63030] text-white text-xs font-semibold whitespace-nowrap"
            >
              非表示にする（削除）
            </button>
          </div>
        </div>
      )}

      <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-2">
        {hasLeftAction && (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isHidden && canRestore && onRestore && (
              <button
                type="button"
                onClick={onRestore}
                className="h-9 px-3 rounded-md border border-[#2D5A7B]/40 dark:border-[#5B96C2]/50 bg-white dark:bg-[#24272C] hover:bg-[#EDF3F7] dark:hover:bg-[#1E2B36] text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>再表示</span>
              </button>
            )}

            {canDelete && onConfirmDelete && !isHidden && (
              <button
                type="button"
                onClick={() => setConfirmOpen((prev) => !prev)}
                aria-expanded={confirmOpen}
                className={`h-9 px-3 rounded-md border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                  confirmOpen
                    ? 'border-[#C43E3E] bg-[#FDF2F2] dark:bg-[#331E20] text-[#A32D2D] dark:text-[#E88787]'
                    : 'border-[#E6B8B8] dark:border-[#5C2F33] bg-white dark:bg-[#24272C] hover:bg-[#FDF2F2] dark:hover:bg-[#331E20] text-[#C43E3E] dark:text-[#E06C6C]'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3 sm:px-3.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] whitespace-nowrap shrink-0 transition-colors"
          >
            キャンセル
          </button>

          <button
            type={formId ? 'submit' : 'button'}
            form={formId}
            onClick={formId ? undefined : onSaveClick}
            disabled={saveDisabled}
            className="h-9 px-4 sm:px-5 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-45 text-white dark:text-[#141517] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {saveLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
