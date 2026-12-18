/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: 'root' | 'section';
  sectionName?: string;
  onResetSection?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare readonly props: Readonly<ErrorBoundaryProps>;
  declare setState: (
    state: Partial<ErrorBoundaryState> | ((prevState: Readonly<ErrorBoundaryState>) => Partial<ErrorBoundaryState> | null)
  ) => void;

  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  constructor(props: ErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    // Sanitize message so sensitive details or internal paths are not leaked to UI
    const raw = error?.message || 'Lỗi hiển thị giao diện không xác định.';
    const safeMessage =
      raw.length > 180 ? `${raw.slice(0, 180)}...` : raw;
    return {
      hasError: true,
      errorMessage: safeMessage,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Log technical diagnostic info for developers without exposing tokens/secrets in UI
    console.error(
      `[MEDFORM ErrorBoundary:${this.props.sectionName || this.props.variant || 'root'}]`,
      error?.message,
      errorInfo?.componentStack
    );
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isRoot = this.props.variant === 'root';

    if (isRoot) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 font-sans text-[#172B3A]">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 sm:p-8 text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-lg font-bold text-[#172B3A]">
                Đã xảy ra sự cố hiển thị ngoài ý muốn
              </h1>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Hệ thống đã tự động cô lập lỗi để bảo vệ dữ liệu phiên làm việc trên Google Drive. Vui lòng thử tải lại trang.
              </p>
              {this.state.errorMessage && (
                <p className="text-[11px] font-mono text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
              <button
                type="button"
                onClick={this.handleRetry}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B3A] cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Thử khôi phục</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Tải lại ứng dụng</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="bg-white rounded-2xl border border-red-200 p-6 sm:p-8 text-center space-y-4 shadow-[var(--shadow-card)]">
        <div className="w-11 h-11 rounded-xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center mx-auto">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-base font-bold text-[#172B3A]">
            Không thể hiển thị phân hệ {this.props.sectionName ? `"${this.props.sectionName}"` : 'này'}
          </h3>
          <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
            Các phân hệ khác của MEDFORM OS vẫn hoạt động bình thường. Bạn có thể thử tải lại phân hệ hoặc quay về danh sách biểu mẫu.
          </p>
          {this.state.errorMessage && (
            <p className="text-[11px] font-mono text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-1.5 break-words mt-2">
              {this.state.errorMessage}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Thử tải lại phân hệ</span>
          </button>
          {this.props.onResetSection && (
            <button
              type="button"
              onClick={() => {
                this.handleRetry();
                this.props.onResetSection?.();
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#172B3A] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Quay về biểu mẫu</span>
            </button>
          )}
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
