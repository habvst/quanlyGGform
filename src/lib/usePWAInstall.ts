import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const BANNER_DISMISS_KEY = 'medform_pwa_banner_dismissed_at';
const BANNER_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type PWAPlatform = 'ios' | 'android' | 'desktop';

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
    if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) {
      return true;
    }
    if (document.referrer && document.referrer.startsWith('android-app://')) {
      return true;
    }
  } catch {
    // Ignore unsupported matchMedia errors on legacy browsers
  }
  return false;
}

function detectEnvironment(): {
  platform: PWAPlatform;
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isInAppBrowser: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      platform: 'desktop',
      isIOS: false,
      isAndroid: false,
      isMobile: false,
      isInAppBrowser: false,
    };
  }

  const ua = window.navigator.userAgent || '';
  const uaLower = ua.toLowerCase();

  // iOS including iPadOS 13+ reporting Macintosh with touch support
  const isIOS =
    /iphone|ipad|ipod/.test(uaLower) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(uaLower);
  const isMobile = isIOS || isAndroid || /mobile/.test(uaLower);

  // Common in-app WebViews in Vietnam (Zalo, Facebook, Messenger, Line, Instagram, TikTok)
  const isInAppBrowser = /zalo|fban|fbav|fb_iab|messenger|instagram|line\/|micromessenger|tiktok|bytedancewebview/.test(
    uaLower
  );

  const platform: PWAPlatform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  return { platform, isIOS, isAndroid, isMobile, isInAppBrowser };
}

function isBannerDismissedRecently(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(BANNER_DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < BANNER_DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkStandalone());
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => isBannerDismissedRecently());
  const [env] = useState(() => detectEnvironment());

  useEffect(() => {
    setIsInstalled(checkStandalone());

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    let displayModeMql: MediaQueryList | null = null;
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    try {
      if (window.matchMedia) {
        displayModeMql = window.matchMedia('(display-mode: standalone)');
        if (typeof displayModeMql.addEventListener === 'function') {
          displayModeMql.addEventListener('change', handleDisplayModeChange);
        }
      }
    } catch {
      // Ignore on legacy browsers
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (displayModeMql && typeof displayModeMql.removeEventListener === 'function') {
        displayModeMql.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      window.localStorage.setItem(BANNER_DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    bannerDismissed,
    dismissBanner,
    install,
    ...env,
  };
}
