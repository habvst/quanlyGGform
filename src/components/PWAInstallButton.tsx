import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

export interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'header-mobile' | 'login' | 'banner';
  sidebarCollapsed?: boolean;
  onAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'sidebar',
  sidebarCollapsed = false,
  onAction,
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    bannerDismissed,
    dismissBanner,
    install,
  } = usePWAInstall();

  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Close modal with Escape key
  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Hide install prompts entirely when already running as an installed app
  if (isInstalled) {
    return null;
  }

  // Dismissible mobile banner only appears on mobile viewports when not recently dismissed
  if (variant === 'banner' && bannerDismissed) {
    return null;
  }

  const handleInstallClick = async () => {
    onAction?.();
    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === 'unavailable') {
          setShowGuide(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  const guideModal = showGuide
    ? createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-[#101B2D]/65 p-3 sm:p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-[#172B3A]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-[#0F766E] px-5 py-4 flex items-center justify-between gap-3 text-white">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src="/pwa-192x192.png"
                    alt="MEDFORM OS"
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                </div>
                <div className="min-w-0 text-left">
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display font-bold text-base leading-tight truncate"
                  >
                    Cài đặt MEDFORM OS
                  </h3>
                  <p className="text-xs text-[#CCFBF1] mt-0.5 truncate">
                    Mở nhanh như ứng dụng gốc trên điện thoại
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Đóng hướng dẫn cài đặt"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 text-left max-h-[70vh] overflow-y-auto">
              {/* Warning if opened inside Zalo / Facebook / Messenger WebView */}
              {isInAppBrowser && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-amber-800">
                    <ExternalLink className="h-4 w-4 shrink-0" />
                    <span>Bạn đang mở trong trình duyệt nội bộ (Zalo / Facebook)</span>
                  </div>
                  <p className="leading-relaxed">
                    Hãy nhấn nút <strong>•••</strong> hoặc <strong>⋮</strong> ở góc màn hình và chọn{' '}
                    <strong>“Mở bằng {isIOS ? 'Safari' : 'Chrome'}”</strong> để cài đặt ứng dụng lên màn hình chính.
                  </p>
                </div>
              )}

              {/* Direct install button when browser supports prompt */}
              {isInstallable && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  disabled={installing}
                  className="w-full min-h-[46px] rounded-xl bg-[#0F766E] hover:bg-[#0D625C] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download className="h-4.5 w-4.5" />
                  <span>{installing ? 'Đang mở hộp thoại cài đặt...' : 'Cài đặt ngay lên thiết bị'}</span>
                </button>
              )}

              {/* iOS Safari instructions */}
              <div
                className={`rounded-xl border p-4 space-y-3 ${
                  isIOS
                    ? 'bg-[#F0FDFA] border-[#99F6E4]'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#172B3A] uppercase tracking-wider">
                    iPhone / iPad (Safari)
                  </h4>
                  {isIOS && (
                    <span className="text-[11px] font-semibold text-[#0F766E]">
                      Thiết bị của bạn
                    </span>
                  )}
                </div>
                <ol className="space-y-2.5 text-xs text-[#334155]">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span className="leading-relaxed">
                      Mở trang này bằng trình duyệt <strong>Safari</strong>, sau đó nhấn biểu tượng{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E] whitespace-nowrap">
                        <Share className="h-3.5 w-3.5" /> Chia sẻ
                      </span>{' '}
                      ở thanh công cụ phía dưới (hoặc trên cùng với iPad).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="leading-relaxed">
                      Cuộn xuống và chọn{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E] whitespace-nowrap">
                        <PlusSquare className="h-3.5 w-3.5" /> Thêm vào MH chính
                      </span>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="leading-relaxed">
                      Nhấn <strong>Thêm</strong> ở góc phải trên. Biểu tượng <strong>MEDFORM OS</strong> sẽ xuất hiện trên màn hình chính.
                    </span>
                  </li>
                </ol>
              </div>

              {/* Android Chrome instructions */}
              <div
                className={`rounded-xl border p-4 space-y-3 ${
                  isAndroid
                    ? 'bg-[#F0FDFA] border-[#99F6E4]'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#172B3A] uppercase tracking-wider">
                    Android (Chrome / Edge / Samsung)
                  </h4>
                  {isAndroid && (
                    <span className="text-[11px] font-semibold text-[#0F766E]">
                      Thiết bị của bạn
                    </span>
                  )}
                </div>
                <ol className="space-y-2.5 text-xs text-[#334155]">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span className="leading-relaxed">
                      Nhấn biểu tượng menu{' '}
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[#0F766E] whitespace-nowrap">
                        <MoreVertical className="h-3.5 w-3.5" /> Ba chấm
                      </span>{' '}
                      ở góc phải trên của trình duyệt Chrome.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="leading-relaxed">
                      Chọn <strong>“Cài đặt ứng dụng”</strong> hoặc <strong>“Thêm vào màn hình chính”</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="leading-relaxed">
                      Xác nhận <strong>Cài đặt</strong> để dùng ứng dụng toàn màn hình, mở nhanh và mượt hơn.
                    </span>
                  </li>
                </ol>
              </div>

              {/* Benefits strip */}
              <div className="flex items-start gap-2.5 text-xs text-[#475569] bg-slate-50 rounded-xl p-3 border border-slate-100">
                <CheckCircle2 className="h-4 w-4 text-[#0F766E] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  An toàn, không tốn dung lượng kho ứng dụng, mở trực tiếp toàn màn hình và luôn tự động cập nhật phiên bản mới nhất.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-[#172B3A] text-sm font-semibold transition-colors cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  // Variant 1: Compact mobile header icon button
  if (variant === 'header-mobile') {
    return (
      <>
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={installing}
          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[#CCFBF1] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]/70 transition-colors cursor-pointer disabled:opacity-50"
          title="Cài đặt ứng dụng lên điện thoại"
          aria-label="Cài đặt ứng dụng lên điện thoại"
        >
          <Download className="h-4.5 w-4.5" />
        </button>
        {guideModal}
      </>
    );
  }

  // Variant 2: Secondary install trigger on Login card
  if (variant === 'login') {
    return (
      <>
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={installing}
          className="w-full min-h-[42px] rounded-xl border border-[#CCFBF1] bg-[#F0FDFA] hover:bg-[#CCFBF1]/60 text-[#0F766E] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>
            {installing
              ? 'Đang mở trình cài đặt...'
              : isInstallable
                ? 'Cài đặt MEDFORM OS lên thiết bị'
                : 'Hướng dẫn cài đặt trên điện thoại'}
          </span>
        </button>
        {guideModal}
      </>
    );
  }

  // Variant 3: Floating dismissible bottom install banner (mobile only)
  if (variant === 'banner') {
    return (
      <>
        <div className="md:hidden fixed bottom-3 left-3 right-3 z-30 bg-[#101B2D] text-white rounded-2xl border border-slate-700/80 shadow-2xl p-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="MEDFORM OS"
              className="w-10 h-10 rounded-xl shrink-0 border border-white/15"
            />
            <div className="min-w-0 text-left">
              <p className="text-xs font-bold text-white leading-tight truncate">
                Cài đặt MEDFORM OS
              </p>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                {isInstallable
                  ? 'Thêm vào màn hình chính để mở nhanh'
                  : isIOS
                    ? 'Xem hướng dẫn cài đặt cho iPhone/iPad'
                    : 'Dùng toàn màn hình như ứng dụng gốc'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              disabled={installing}
              className="min-h-[36px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#149188] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{isInstallable ? 'Cài đặt' : 'Hướng dẫn'}</span>
            </button>
            <button
              type="button"
              onClick={dismissBanner}
              className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Ẩn gợi ý cài đặt"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {guideModal}
      </>
    );
  }

  // Variant 4 (default): Sidebar navigation button matching MEDFORM OS dark sidebar
  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        disabled={installing}
        title="Cài đặt ứng dụng lên thiết bị"
        className={`w-full min-h-[44px] flex items-center ${
          sidebarCollapsed ? 'md:justify-center md:px-0 justify-between px-3.5' : 'justify-between px-3.5'
        } py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-[#5EEAD4] hover:text-white hover:bg-[#0F766E]/35 border border-[#0F766E]/40 bg-[#0F766E]/15 disabled:opacity-60`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Smartphone className="h-4 w-4 shrink-0" />
          <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>
            {installing ? 'Đang mở cài đặt...' : 'Cài đặt ứng dụng'}
          </span>
        </div>
        {isInstallable && !sidebarCollapsed && (
          <Download className="h-3.5 w-3.5 shrink-0 opacity-85" />
        )}
      </button>
      {guideModal}
    </>
  );
};
