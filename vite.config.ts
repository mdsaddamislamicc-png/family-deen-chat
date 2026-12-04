import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const configDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  const isCapacitorBuild =
    process.env.CAPACITOR_BUILD === 'true' ||
    process.env.VITE_CAPACITOR_BUILD === 'true' ||
    process.env.DISABLE_PWA === 'true';

  const hasGoogleServicesJson =
    fs.existsSync(path.resolve(configDir, 'android/app/google-services.json')) ||
    fs.existsSync(path.resolve(configDir, 'google-services.json'));

  const parsedAppBuildNumber = Number.parseInt(
    process.env.VITE_APP_BUILD_NUMBER || process.env.GITHUB_RUN_NUMBER || '0',
    10
  );
  const appBuildNumber =
    Number.isFinite(parsedAppBuildNumber) && parsedAppBuildNumber > 0
      ? parsedAppBuildNumber
      : 0;
  const appBuildSha = String(
    process.env.VITE_APP_BUILD_SHA || process.env.GITHUB_SHA || ''
  ).trim();
  const appBuildTime = String(
    process.env.VITE_APP_BUILD_TIME || new Date().toISOString()
  ).trim();

  return {
    base: './',
    define: {
      __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__: JSON.stringify(
        hasGoogleServicesJson
      ),
      __APP_BUILD_NUMBER__: JSON.stringify(appBuildNumber),
      __APP_BUILD_SHA__: JSON.stringify(appBuildSha),
      __APP_BUILD_TIME__: JSON.stringify(appBuildTime),
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(!isCapacitorBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              injectRegister: null,
              manifestFilename: 'manifest.json',
              includeAssets: [
                'icon.svg',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
                'offline.html',
              ],
              manifest: {
                id: '/',
                name: 'Family Deen Chat — Saddam Family',
                short_name: 'Deen Chat',
                description:
                  'Private, verified family messaging for the Saddam Family with real-time presence and push notifications.',
                theme_color: '#081E15',
                background_color: '#081E15',
                display: 'standalone',
                start_url: '/',
                scope: '/',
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
                maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                globIgnores: ['**/index.html'],
                navigateFallback: undefined,
                navigateFallbackDenylist: [
                  /^\/api\//,
                  /^\/firebase-messaging-sw\.js$/,
                  /^\/firebase-config\.js$/,
                ],
                runtimeCaching: [
                  {
                    urlPattern: ({ request, url }) =>
                      request.mode === 'navigate' &&
                      !url.pathname.startsWith('/api/') &&
                      url.pathname !== '/firebase-messaging-sw.js' &&
                      url.pathname !== '/firebase-config.js',
                    handler: 'NetworkOnly',
                    options: {
                      precacheFallback: {
                        fallbackURL: '/offline.html',
                      },
                    },
                  },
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
                  {
                    urlPattern: ({ url }) =>
                      url.pathname === '/firebase-config.js' ||
                      url.pathname === '/api/firebase-config',
                    handler: 'StaleWhileRevalidate',
                    options: {
                      cacheName: 'firebase-config-cache',
                      expiration: {
                        maxEntries: 4,
                        maxAgeSeconds: 60 * 60 * 24 * 7,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  {
                    urlPattern: /^https:\/\/www\.gstatic\.com\/firebasejs\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                      cacheName: 'firebase-sdk-cdn-cache',
                      expiration: {
                        maxEntries: 10,
                        maxAgeSeconds: 60 * 60 * 24 * 30,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                ],
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : []),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(configDir, 'dist');
          const srcAssets = path.resolve(configDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(configDir, '.'),
      },
    },
    build: {
      target: 'es2020',
      cssTarget: 'chrome87',
      modulePreload: {
        polyfill: true,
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
