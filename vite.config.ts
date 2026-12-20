import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {createRequire} from 'module';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const require = createRequire(import.meta.url);
const lightningcss = require('lightningcss') as {
  transform: (opts: {
    filename: string;
    code: Buffer;
    targets?: Record<string, number>;
    minify?: boolean;
  }) => {code: Buffer};
};

function oklchToRgba(lRaw: string, cRaw: string, hRaw: string, aRaw?: string): string | null {
  const parseNum = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : NaN;
  };

  let L = parseNum(lRaw);
  if (lRaw.endsWith('%')) L /= 100;

  let C = parseNum(cRaw);
  if (cRaw.endsWith('%')) C = (C / 100) * 0.4;

  let H = parseNum(hRaw);
  if (hRaw.endsWith('rad')) H = (H * 180) / Math.PI;
  else if (hRaw.endsWith('turn')) H = H * 360;

  if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H)) {
    return null;
  }

  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  return oklabValuesToRgba(L, a, b, aRaw);
}

function oklabToRgba(lRaw: string, aRaw: string, bRaw: string, alphaRaw?: string): string | null {
  let L = parseFloat(lRaw);
  if (lRaw.endsWith('%')) L /= 100;

  let a = parseFloat(aRaw);
  if (aRaw.endsWith('%')) a = (a / 100) * 0.4;

  let b = parseFloat(bRaw);
  if (bRaw.endsWith('%')) b = (b / 100) * 0.4;

  if (!Number.isFinite(L) || !Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }

  return oklabValuesToRgba(L, a, b, alphaRaw);
}

function oklabValuesToRgba(L: number, a: number, b: number, alphaRaw?: string): string {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toSrgb = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    const v =
      clamped <= 0.0031308
        ? 12.92 * clamped
        : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, v)) * 255);
  };

  const r = toSrgb(rLin);
  const g = toSrgb(gLin);
  const bl = toSrgb(bLin);

  if (alphaRaw !== undefined && alphaRaw !== '') {
    let alpha = parseFloat(alphaRaw);
    if (alphaRaw.endsWith('%')) alpha /= 100;
    if (Number.isFinite(alpha)) {
      const clampedAlpha = Math.max(0, Math.min(1, alpha));
      return `rgba(${r}, ${g}, ${bl}, ${Number(clampedAlpha.toFixed(4))})`;
    }
  }

  return `rgb(${r}, ${g}, ${bl})`;
}

// PostCSS plugin ensuring Tailwind v4 CSS works on Chrome 109 (Windows 7)
const chrome109CssCompatPlugin = () => ({
  postcssPlugin: 'chrome109-css-compat',
  Once(root: any, helpers: any) {
    const rewriteDecls = (nodeRoot: any) => {
      nodeRoot.walkDecls((decl: any) => {
        if (!decl.value) return;
        let val = decl.value;

        if (val.includes('oklch(')) {
          val = val.replace(
            /oklch\(\s*([^\s)]+)\s+([^\s)]+)\s+([^\s)/]+)(?:\s*\/\s*([^\s)]+))?\s*\)/gi,
            (match: string, l: string, c: string, h: string, alpha?: string) => {
              return oklchToRgba(l, c, h, alpha) ?? match;
            }
          );
        }

        if (val.includes('oklab(')) {
          val = val.replace(
            /oklab\(\s*([^\s)]+)\s+([^\s)]+)\s+([^\s)/]+)(?:\s*\/\s*([^\s)]+))?\s*\)/gi,
            (match: string, l: string, a: string, b: string, alpha?: string) => {
              return oklabToRgba(l, a, b, alpha) ?? match;
            }
          );
        }

        if (/\sin\s+(?:oklab|oklch|lab|lch|srgb|srgb-linear|display-p3|hsl|hwb)\b/i.test(val)) {
          val = val.replace(
            /\s+in\s+(?:oklab|oklch|lab|lch|srgb|srgb-linear|display-p3|hsl|hwb)\b/gi,
            ''
          );
        }

        decl.value = val;
      });
    };

    rewriteDecls(root);

    // In dev/serve mode, @tailwindcss/vite skips LightningCSS, leaving CSS nesting (&).
    // Chrome 109 (Windows 7) does not support CSS nesting, so flatten it via LightningCSS.
    const serialized = root.toString();
    if (serialized.includes('&')) {
      try {
        const transformed = lightningcss.transform({
          filename: root.source?.input?.file || 'index.css',
          code: Buffer.from(serialized),
          targets: {chrome: 109 << 16},
          minify: false,
        });
        const reparsed = helpers.postcss.parse(transformed.code.toString(), {
          from: root.source?.input?.file,
        });
        rewriteDecls(reparsed);
        root.removeAll();
        root.append(reparsed.nodes);
      } catch (err) {
        console.warn('[chrome109-css-compat] CSS nesting transform skipped:', err);
      }
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'icon-maskable.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'MEDFORM OS — Quản lý Biểu mẫu Y tế',
          short_name: 'MEDFORM OS',
          description:
            'Hệ thống quản lý, khảo sát lâm sàng, kiểm soát phân quyền và đồng bộ bảo mật biểu mẫu Google Forms dành cho cơ sở y tế.',
          lang: 'vi',
          theme_color: '#0F766E',
          background_color: '#101B2D',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          categories: ['medical', 'productivity', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    css: {
      postcss: {
        plugins: [chrome109CssCompatPlugin()],
      },
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'chrome109',
      },
    },
    build: {
      target: ['chrome109', 'es2020'],
      cssTarget: 'chrome109',
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/firebase/') || id.includes('/@firebase/')) {
              return 'vendor-firebase';
            }
            if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-vendor/')) {
              return 'vendor-charts';
            }
            if (id.includes('/jspdf/') || id.includes('/html2canvas/') || id.includes('/dompurify/')) {
              return 'vendor-pdf';
            }
            if (id.includes('/xlsx/')) {
              return 'vendor-xlsx';
            }
            if (id.includes('/mammoth/') || id.includes('/jszip/')) {
              return 'vendor-docx';
            }
            if (id.includes('/docx/')) {
              return 'vendor-docx-export';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
