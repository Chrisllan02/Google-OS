import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { extractTrustedClientIp, handleGeminiRequest } from './api/_lib/gemini';
import {
  handleGoogleOAuthCallback,
  handleGoogleOAuthDisconnect,
  handleGoogleOAuthStart,
  handleGoogleOAuthTokens,
} from './api/_lib/googleOAuthApi';
import { readJsonBody, setApiSecurityHeaders } from './api/_lib/httpBody';
import { handleNeonMailApiRequest } from './api/_lib/neonMailApi';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_DB_BODY_BYTES = 512 * 1024;
const BODY_READ_TIMEOUT_MS = 10_000;

function geminiDevApi(envKey: string | undefined): Plugin {
  return {
    name: 'gemini-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/gemini', async (req, res) => {
        const send = (status: number, body: object) => {
          if (res.writableEnded) return;
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
          res.end(JSON.stringify(body));
        };
        const chunks: Buffer[] = [];
        let size = 0;
        let timedOut = false;
        const readTimer = setTimeout(() => {
          timedOut = true;
          send(408, { error: 'Tempo limite de leitura da requisição excedido.' });
          req.destroy();
        }, BODY_READ_TIMEOUT_MS);

        try {
          for await (const chunk of req) {
            if (timedOut) return;
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
              send(413, { error: 'Requisição muito grande.' });
              return;
            }
            chunks.push(chunk);
          }
        } catch {
          send(400, { error: 'Conexão interrompida ao ler a requisição.' });
          return;
        } finally {
          clearTimeout(readTimer);
        }

        if (timedOut) return;
        let body: unknown;
        if (chunks.length) {
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            send(400, { error: 'Requisição inválida.' });
            return;
          }
        }
        try {
          const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
          const { status, body: result } = await handleGeminiRequest(
            { method: req.method ?? '', body, ip, headers: req.headers },
            process.env.GEMINI_API_KEY ?? envKey,
          );
          send(status, result);
        } catch {
          send(500, { error: 'Erro interno ao processar requisição.' });
        }
      });
    },
  };
}

function neonMailDevApi(envVars: Record<string, string>): Plugin {
  return {
    name: 'neon-mail-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/db/mail', async (req, res) => {
        const send = (status: number, body: object) => {
          if (res.writableEnded) return;
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
          res.end(JSON.stringify(body));
        };

        const chunks: Buffer[] = [];
        let size = 0;
        let timedOut = false;
        const readTimer = setTimeout(() => {
          timedOut = true;
          send(408, { error: 'Tempo limite de leitura da requisição excedido.' });
          req.destroy();
        }, BODY_READ_TIMEOUT_MS);

        try {
          for await (const chunk of req) {
            if (timedOut) return;
            size += chunk.length;
            if (size > MAX_DB_BODY_BYTES) {
              send(413, { error: 'Requisição muito grande.' });
              return;
            }
            chunks.push(chunk);
          }
        } catch {
          send(400, { error: 'Conexão interrompida ao ler a requisição.' });
          return;
        } finally {
          clearTimeout(readTimer);
        }

        if (timedOut) return;
        let body: unknown;
        if (chunks.length) {
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            send(400, { error: 'Requisição inválida.' });
            return;
          }
        }
        try {
          const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
          const mergedEnv = {
            NODE_ENV: process.env.NODE_ENV ?? envVars.NODE_ENV,
            VERCEL_ENV: process.env.VERCEL_ENV ?? envVars.VERCEL_ENV,
            NEON_ENV: process.env.NEON_ENV ?? envVars.NEON_ENV,
            NEON_BRANCH: process.env.NEON_BRANCH ?? envVars.NEON_BRANCH,
            DATABASE_URL: process.env.DATABASE_URL ?? envVars.DATABASE_URL,
            DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED ?? envVars.DATABASE_URL_UNPOOLED,
            DATABASE_URL_PREVIEW: process.env.DATABASE_URL_PREVIEW ?? envVars.DATABASE_URL_PREVIEW,
            DATABASE_URL_TEST: process.env.DATABASE_URL_TEST ?? envVars.DATABASE_URL_TEST,
          };
          const { status, body: result } = await handleNeonMailApiRequest(
            { method: req.method ?? '', url: req.url, body, ip, headers: req.headers },
            { env: mergedEnv },
          );
          send(status, result);
        } catch {
          send(500, { error: 'Erro interno ao processar requisição.' });
        }
      });
    },
  };
}

function googleOAuthDevApi(envVars: Record<string, string>): Plugin {
  return {
    name: 'google-oauth-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/auth/google', async (req, res, next) => {
        const subPath = (req.url || '').split('?')[0];
        if (
          subPath !== '/start' &&
          subPath !== '/callback' &&
          subPath !== '/token' &&
          subPath !== '/disconnect'
        ) {
          next();
          return;
        }

        const mergedEnv = {
          NODE_ENV: process.env.NODE_ENV ?? envVars.NODE_ENV,
          VERCEL_ENV: process.env.VERCEL_ENV ?? envVars.VERCEL_ENV,
          NEON_ENV: process.env.NEON_ENV ?? envVars.NEON_ENV,
          NEON_BRANCH: process.env.NEON_BRANCH ?? envVars.NEON_BRANCH,
          DATABASE_URL: process.env.DATABASE_URL ?? envVars.DATABASE_URL,
          DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED ?? envVars.DATABASE_URL_UNPOOLED,
          DATABASE_URL_PREVIEW: process.env.DATABASE_URL_PREVIEW ?? envVars.DATABASE_URL_PREVIEW,
          DATABASE_URL_TEST: process.env.DATABASE_URL_TEST ?? envVars.DATABASE_URL_TEST,
          GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID ?? envVars.GOOGLE_OAUTH_CLIENT_ID,
          GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? envVars.GOOGLE_OAUTH_CLIENT_SECRET,
          GOOGLE_OAUTH_REDIRECT_URI: process.env.GOOGLE_OAUTH_REDIRECT_URI ?? envVars.GOOGLE_OAUTH_REDIRECT_URI,
          OAUTH_TOKEN_ENCRYPTION_KEY: process.env.OAUTH_TOKEN_ENCRYPTION_KEY ?? envVars.OAUTH_TOKEN_ENCRYPTION_KEY,
          OAUTH_STATE_SECRET: process.env.OAUTH_STATE_SECRET ?? envVars.OAUTH_STATE_SECRET,
        };

        try {
          const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
          let body: unknown;
          const methodUpper = (req.method ?? '').toUpperCase();
          if (
            methodUpper !== 'GET' &&
            (subPath === '/start' || subPath === '/token' || subPath === '/disconnect')
          ) {
            const parsed = await readJsonBody(req, 16 * 1024);
            if ('error' in parsed) {
              setApiSecurityHeaders(res);
              res.statusCode = parsed.status;
              res.end(JSON.stringify({ error: parsed.error }));
              return;
            }
            body = parsed.value;
          }

          const apiReq = {
            method: req.method ?? '',
            url: `/api/auth/google${req.url || ''}`,
            body,
            ip,
            headers: req.headers,
          };

          const result =
            subPath === '/start'
              ? await handleGoogleOAuthStart(apiReq, { env: mergedEnv })
              : subPath === '/callback'
                ? await handleGoogleOAuthCallback(apiReq, { env: mergedEnv })
                : subPath === '/token'
                  ? await handleGoogleOAuthTokens(apiReq, { env: mergedEnv })
                  : await handleGoogleOAuthDisconnect(apiReq, { env: mergedEnv });

          setApiSecurityHeaders(
            res,
            result.html ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
          );
          if (result.headers) {
            for (const [key, value] of Object.entries(result.headers)) {
              res.setHeader(key, value);
            }
          }
          res.statusCode = result.status;
          res.end(result.html ?? JSON.stringify(result.body ?? {}));
        } catch {
          setApiSecurityHeaders(res);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Erro interno ao processar autenticação Google.' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: process.env.DEV_HOST || 'localhost',
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      preview: {
        port: 3000,
        host: process.env.DEV_HOST || 'localhost',
      },
      plugins: [
        tailwindcss(),
        react(),
        geminiDevApi(env.GEMINI_API_KEY),
        neonMailDevApi(env),
        googleOAuthDevApi(env),
        VitePWA({
          registerType: 'autoUpdate',
          includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
          manifest: {
            id: '/',
            name: 'Google OS',
            short_name: 'Google OS',
            description: 'Ambiente de produtividade local-first conectado diretamente à sua conta Google Workspace.',
            theme_color: '#ffffff',
            background_color: '#f0f4f9',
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
            importScripts: ['notification-click.js'],
            navigateFallbackDenylist: [/^\/api\//],
            globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
            maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
            runtimeCaching: [
              {
                urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                handler: 'CacheFirst',
                options: {
                  cacheName: 'google-fonts-cache',
                  expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                  cacheableResponse: { statuses: [0, 200] },
                },
              },
              {
                urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                handler: 'CacheFirst',
                options: {
                  cacheName: 'gstatic-fonts-cache',
                  expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                  cacheableResponse: { statuses: [0, 200] },
                },
              },
            ],
          },
          devOptions: {
            enabled: false,
            type: 'module',
          },
        }),
      ],
      build: {
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes('node_modules')) return undefined;
              if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
                return 'vendor-react';
              }
              if (id.includes('/firebase/') || id.includes('/@firebase/')) {
                return 'vendor-firebase';
              }
              if (id.includes('/peerjs/')) return 'vendor-peerjs';
              if (id.includes('/lucide-react/')) return 'vendor-icons';
              if (id.includes('/ogl/')) return 'vendor-webgl';
              return undefined;
            },
          },
        },
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
