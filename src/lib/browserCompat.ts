/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type EnvironmentSupportStatus = 'fully_supported' | 'partially_supported' | 'unsupported';

export interface FeatureSupportMatrix {
  fetchApi: boolean;
  promises: boolean;
  localStorage: boolean;
  sessionStorage: boolean;
  urlAndBlob: boolean;
  fileReader: boolean;
  resizeObserver: boolean;
  intersectionObserver: boolean;
  mutationObserver: boolean;
  cryptoSubtle: boolean;
  clipboardAsync: boolean;
  cssVariables: boolean;
  cssGrid: boolean;
  cssColorMix: boolean;
  cssBackdropFilter: boolean;
  cssDvh: boolean;
  es2023ArrayMethods: boolean;
}

export interface BrowserCompatibilityReport {
  status: EnvironmentSupportStatus;
  browserName: string;
  browserVersion: number | null;
  osName: string;
  isWindows7: boolean;
  isChrome109OrOlder: boolean;
  isLegacyBrowser: boolean;
  isLowSpecDevice: boolean;
  shouldReduceEffects: boolean;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number | null;
  features: FeatureSupportMatrix;
  warnings: string[];
  securityNotes: string[];
  blockingIssues: string[];
}

function testStorage(type: 'localStorage' | 'sessionStorage'): boolean {
  try {
    const storage = window[type];
    const testKey = '__medform_storage_test__';
    storage.setItem(testKey, '1');
    storage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

function safeCssSupports(conditionText: string): boolean {
  try {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
      return false;
    }
    return CSS.supports(conditionText);
  } catch {
    return false;
  }
}

function detectBrowserAndOs(ua: string): {
  browserName: string;
  browserVersion: number | null;
  osName: string;
  isWindows7: boolean;
  isChrome109OrOlder: boolean;
} {
  let osName = 'Không xác định';
  const isWindows7 = /Windows NT 6\.1/i.test(ua);
  if (isWindows7) {
    osName = 'Windows 7';
  } else if (/Windows NT 6\.[23]/i.test(ua)) {
    osName = 'Windows 8 / 8.1';
  } else if (/Windows NT 10\.0/i.test(ua)) {
    osName = 'Windows 10 / 11';
  } else if (/Android/i.test(ua)) {
    osName = 'Android';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    osName = 'iOS';
  } else if (/Mac OS X/i.test(ua)) {
    osName = 'macOS';
  } else if (/Linux/i.test(ua)) {
    osName = 'Linux';
  }

  let browserName = 'Trình duyệt Web';
  let browserVersion: number | null = null;
  let isChrome109OrOlder = false;

  const edgeMatch = ua.match(/Edg\/(\d+)/);
  const firefoxMatch = ua.match(/Firefox\/(\d+)/);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/(\d+)/);
  const safariMatch = !chromeMatch && !edgeMatch ? ua.match(/Version\/(\d+).*Safari/) : null;

  if (edgeMatch) {
    browserName = 'Microsoft Edge';
    browserVersion = parseInt(edgeMatch[1], 10);
    if (browserVersion <= 109) isChrome109OrOlder = true;
  } else if (firefoxMatch) {
    browserName = 'Mozilla Firefox';
    browserVersion = parseInt(firefoxMatch[1], 10);
  } else if (chromeMatch) {
    browserName = 'Google Chrome';
    browserVersion = parseInt(chromeMatch[1], 10);
    if (browserVersion <= 109) isChrome109OrOlder = true;
  } else if (safariMatch) {
    browserName = 'Safari';
    browserVersion = parseInt(safariMatch[1], 10);
  }

  return {
    browserName,
    browserVersion: Number.isFinite(browserVersion) ? browserVersion : null,
    osName,
    isWindows7,
    isChrome109OrOlder,
  };
}

export function detectBrowserEnvironment(): BrowserCompatibilityReport {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      status: 'fully_supported',
      browserName: 'Server',
      browserVersion: null,
      osName: 'Server',
      isWindows7: false,
      isChrome109OrOlder: false,
      isLegacyBrowser: false,
      isLowSpecDevice: false,
      shouldReduceEffects: false,
      deviceMemoryGb: null,
      hardwareConcurrency: null,
      features: {
        fetchApi: true,
        promises: true,
        localStorage: true,
        sessionStorage: true,
        urlAndBlob: true,
        fileReader: true,
        resizeObserver: true,
        intersectionObserver: true,
        mutationObserver: true,
        cryptoSubtle: true,
        clipboardAsync: true,
        cssVariables: true,
        cssGrid: true,
        cssColorMix: true,
        cssBackdropFilter: true,
        cssDvh: true,
        es2023ArrayMethods: true,
      },
      warnings: [],
      securityNotes: [],
      blockingIssues: [],
    };
  }

  const ua = navigator.userAgent || '';
  const { browserName, browserVersion, osName, isWindows7, isChrome109OrOlder } = detectBrowserAndOs(ua);

  const features: FeatureSupportMatrix = {
    fetchApi: typeof window.fetch === 'function',
    promises: typeof Promise === 'function' && typeof Promise.allSettled === 'function',
    localStorage: testStorage('localStorage'),
    sessionStorage: testStorage('sessionStorage'),
    urlAndBlob: typeof URL === 'function' && typeof Blob === 'function' && typeof URL.createObjectURL === 'function',
    fileReader: typeof FileReader === 'function',
    resizeObserver: typeof window.ResizeObserver === 'function',
    intersectionObserver: typeof window.IntersectionObserver === 'function',
    mutationObserver: typeof window.MutationObserver === 'function',
    cryptoSubtle: typeof window.crypto !== 'undefined' && typeof window.crypto.subtle !== 'undefined',
    clipboardAsync:
      typeof navigator.clipboard !== 'undefined' &&
      typeof navigator.clipboard.writeText === 'function' &&
      Boolean(window.isSecureContext),
    cssVariables: safeCssSupports('--med-test: 1'),
    cssGrid: safeCssSupports('display: grid'),
    cssColorMix: safeCssSupports('color: color-mix(in oklab, #0F766E 50%, white)'),
    cssBackdropFilter:
      safeCssSupports('backdrop-filter: blur(2px)') || safeCssSupports('-webkit-backdrop-filter: blur(2px)'),
    cssDvh: safeCssSupports('height: 100dvh'),
    es2023ArrayMethods:
      typeof (Array.prototype as any).toSorted === 'function' &&
      typeof (Array.prototype as any).toReversed === 'function',
  };

  const deviceMemoryGb =
    typeof (navigator as any).deviceMemory === 'number' ? (navigator as any).deviceMemory : null;
  const hardwareConcurrency =
    typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null;

  const isLowSpecDevice =
    (deviceMemoryGb !== null && deviceMemoryGb <= 4) ||
    (hardwareConcurrency !== null && hardwareConcurrency <= 2);

  // Feature-first legacy detection: Chrome <= 109 does not support color-mix() (Chrome 111+)
  const isLegacyByFeature = !features.cssColorMix || !features.cssGrid || !features.cssVariables;
  const isLegacyBrowser = isChrome109OrOlder || isWindows7 || isLegacyByFeature;

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const shouldReduceEffects = isLegacyBrowser || isLowSpecDevice || prefersReducedMotion || !features.cssBackdropFilter;

  const blockingIssues: string[] = [];
  if (!features.fetchApi) {
    blockingIssues.push('Trình duyệt không hỗ trợ Fetch API để kết nối Google API.');
  }
  if (!features.promises) {
    blockingIssues.push('Trình duyệt không hỗ trợ Promise hiện đại.');
  }
  if (!features.urlAndBlob) {
    blockingIssues.push('Trình duyệt thiếu Blob/URL API cần cho xuất dữ liệu và tạo mã QR.');
  }

  const warnings: string[] = [];
  const securityNotes: string[] = [];

  if (isChrome109OrOlder) {
    warnings.push(
      `Phát hiện ${browserName} phiên bản ${browserVersion ?? 'cũ'} (≤ 109). Hệ thống đã tự động bật chế độ hiển thị tương thích và giảm hiệu ứng nặng.`
    );
  }
  if (isWindows7) {
    warnings.push(
      'Đang chạy trên Windows 7. Nên sử dụng chế độ xem gọn và thu gọn thanh bên trên màn hình độ phân giải 1024×768 hoặc 1366×768.'
    );
    securityNotes.push(
      'Windows 7 và Chrome 109 đã ngừng nhận bản vá bảo mật từ nhà sản xuất. Với dữ liệu biểu mẫu y tế, vui lòng đảm bảo đồng hồ hệ thống chính xác, không bỏ qua cảnh báo SSL/TLS và ưu tiên nâng cấp lên Windows 10/11 khi có điều kiện.'
    );
  } else if (isChrome109OrOlder) {
    securityNotes.push(
      'Phiên bản trình duyệt hiện tại đã ngừng cập nhật bảo mật. Nếu đăng nhập Google OAuth gặp lỗi chứng chỉ hoặc bị từ chối bởi chính sách Google, hãy nâng cấp trình duyệt mới hơn.'
    );
  }

  if (!features.localStorage) {
    warnings.push(
      'Trình duyệt đang chặn LocalStorage (hoặc ở chế độ ẩn danh chặt). Phiên đăng nhập Google có thể không được ghi nhớ giữa các lần tải lại trang.'
    );
  }
  if (!features.cssColorMix) {
    warnings.push('Trình duyệt chưa hỗ trợ CSS color-mix(); hệ thống sử dụng bảng màu RGB/RGBA dự phòng.');
  }
  if (!features.clipboardAsync) {
    warnings.push('Clipboard API bất đồng bộ không khả dụng; hệ thống tự chuyển sang cơ chế sao chép dự phòng.');
  }
  if (isLowSpecDevice && !isChrome109OrOlder) {
    warnings.push(
      `Thiết bị có cấu hình tài nguyên hạn chế${deviceMemoryGb ? ` (~${deviceMemoryGb}GB RAM)` : ''}; hệ thống đã tối giản hiệu ứng để giữ tốc độ mượt.`
    );
  }

  let status: EnvironmentSupportStatus = 'fully_supported';
  if (blockingIssues.length > 0) {
    status = 'unsupported';
  } else if (isLegacyBrowser || !features.localStorage || !features.cssBackdropFilter) {
    status = 'partially_supported';
  }

  return {
    status,
    browserName,
    browserVersion,
    osName,
    isWindows7,
    isChrome109OrOlder,
    isLegacyBrowser,
    isLowSpecDevice,
    shouldReduceEffects,
    deviceMemoryGb,
    hardwareConcurrency,
    features,
    warnings,
    securityNotes,
    blockingIssues,
  };
}

export function applyCompatibilityClasses(report: BrowserCompatibilityReport): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('medform-legacy-browser', report.isLegacyBrowser);
  root.classList.toggle('medform-low-spec', report.isLowSpecDevice);
  root.classList.toggle('medform-reduced-effects', report.shouldReduceEffects);
  root.classList.toggle('medform-no-backdrop', !report.features.cssBackdropFilter || report.shouldReduceEffects);
}
