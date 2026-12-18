/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  X,
  Loader2,
} from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title?: string;
  message: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Thông báo hệ thống"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-50 flex flex-col gap-2.5 pointer-events-none"
    >
      {toasts.map((toast) => {
        const tone =
          toast.type === 'success'
            ? {
                border: 'border-emerald-200',
                bg: 'bg-white',
                accent: 'bg-emerald-600',
                iconWrap: 'bg-emerald-50 text-emerald-700',
                icon: <CheckCircle2 className="h-4.5 w-4.5" />,
              }
            : toast.type === 'warning'
            ? {
                border: 'border-amber-200',
                bg: 'bg-white',
                accent: 'bg-amber-500',
                iconWrap: 'bg-amber-50 text-amber-700',
                icon: <AlertTriangle className="h-4.5 w-4.5" />,
              }
            : toast.type === 'error'
            ? {
                border: 'border-red-200',
                bg: 'bg-white',
                accent: 'bg-red-600',
                iconWrap: 'bg-red-50 text-red-700',
                icon: <XCircle className="h-4.5 w-4.5" />,
              }
            : {
                border: 'border-teal-200',
                bg: 'bg-white',
                accent: 'bg-[#0F766E]',
                iconWrap: 'bg-teal-50 text-[#0F766E]',
                icon: <Info className="h-4.5 w-4.5" />,
              };

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto relative overflow-hidden flex items-start gap-3 p-3.5 rounded-xl border ${tone.border} ${tone.bg} shadow-lg shadow-slate-900/10 animate-in`}
          >
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tone.iconWrap}`}>
              {tone.icon}
            </div>
            <div className="min-w-0 flex-1 text-left">
              {toast.title && (
                <p className="text-xs font-bold text-[#172B3A] leading-snug mb-0.5">{toast.title}</p>
              )}
              <p className="text-xs text-[#64748B] leading-relaxed break-words">{toast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-1.5 -mr-1 -mt-1 text-slate-400 hover:text-[#172B3A] hover:bg-slate-100 rounded-lg transition-colors shrink-0 cursor-pointer"
              aria-label="Đóng thông báo"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

interface MedBadgeProps {
  variant?: 'teal' | 'success' | 'warning' | 'danger' | 'blue' | 'neutral';
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const MedBadge: React.FC<MedBadgeProps> = ({
  variant = 'neutral',
  icon,
  children,
  className = '',
}) => {
  const styles: Record<NonNullable<MedBadgeProps['variant']>, string> = {
    teal: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
    danger: 'bg-red-50 text-red-700 border-red-200',
    blue: 'bg-blue-50 text-[#2563EB] border-blue-200',
    neutral: 'bg-slate-100 text-[#64748B] border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold leading-none whitespace-nowrap ${styles[variant]} ${className}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
};

interface MedEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export const MedEmptyState: React.FC<MedEmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => {
  return (
    <div
      className={`bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 text-center flex flex-col items-center justify-center gap-3.5 shadow-[var(--shadow-card)] ${className}`}
    >
      <div className="w-12 h-12 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] flex items-center justify-center">
        {icon}
      </div>
      <div className="space-y-1 max-w-md">
        <h4 className="text-base font-bold text-[#172B3A] leading-snug">{title}</h4>
        <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">{action}</div>}
    </div>
  );
};

interface MedConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  isLoading?: boolean;
  loadingLabel?: string;
  extraContent?: React.ReactNode;
}

export const MedConfirmModal: React.FC<MedConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy bỏ',
  variant = 'danger',
  isLoading = false,
  loadingLabel = 'Đang xử lý...',
  extraContent,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B2D]/60 backdrop-blur-3xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="med-confirm-title"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in max-h-90dvh-safe flex flex-col">
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  variant === 'danger'
                    ? 'bg-red-50 text-red-600 border border-red-100'
                    : 'bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1]'
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <h3 id="med-confirm-title" className="text-base font-bold text-[#172B3A] leading-snug">
                {title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="p-1.5 text-slate-400 hover:text-[#172B3A] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label="Đóng hộp thoại"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          <div className="text-xs sm:text-sm text-[#64748B] leading-relaxed space-y-2">
            {description}
          </div>

          {extraContent}
        </div>

        <div className="px-5 py-4 sm:px-6 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-[#172B3A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={`min-h-[44px] px-5 py-2.5 rounded-xl text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
              variant === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#0F766E] hover:bg-[#0D5E58]'
            }`}
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{isLoading ? loadingLabel : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
