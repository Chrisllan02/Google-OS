import { createVerify } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  createSlidingWindowRateLimiter,
  RequestTimeoutError,
  withTimeout,
} from '../../utils/perfUtils.ts';

type Task = 'chat' | 'search' | 'generate';
type Tool = 'search' | 'maps';
type HistoryItem = { role: 'user' | 'assistant'; text: string };
type GeminiInput = { task: Task; prompt: string; history: HistoryItem[]; tool: Tool };
type GeminiResult = { status: number; body: object };
export type RequestHeaders = Record<string, string | string[] | undefined>;
export type VerifiedUser = { uid: string; email?: string; emailVerified?: boolean };
export type IdTokenVerifier = (token: string) => Promise<VerifiedUser | null>;

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const MAX_TEXT = 4000;
const MAX_HISTORY = 20;
const RATE_LIMIT = 20;
const IP_RATE_LIMIT = 40;
const RATE_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 1000;
const UPSTREAM_TIMEOUT_MS = 25_000;
const CERT_FETCH_TIMEOUT_MS = 5_000;
const MAX_CACHED_CLIENTS = 4;
const CLOCK_SKEW_SECONDS = 300;
const DEFAULT_CERT_TTL_MS = 60 * 60 * 1000;
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const EXPECTED_REQUESTED_WITH = 'GoogleOS';
const SYSTEM_INSTRUCTION =
  'Você é um assistente inteligente do Google Workspace OS. Você ajuda o usuário a gerenciar seus e-mails, arquivos do Drive, agenda e tarefas. Seja conciso, útil e amigável. Use formatação Markdown simples quando necessário.';

const RETRY_DELAY_MS = 500;

const userRateLimiter = createSlidingWindowRateLimiter(RATE_LIMIT, RATE_WINDOW_MS, MAX_TRACKED_KEYS);
const ipRateLimiter = createSlidingWindowRateLimiter(IP_RATE_LIMIT, RATE_WINDOW_MS, MAX_TRACKED_KEYS);
const clientCache = new Map<string, GoogleGenAI>();

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

export function readHeader(headers: RequestHeaders | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      if (Array.isArray(value)) return (value[0] ?? '').trim();
      return typeof value === 'string' ? value.trim() : '';
    }
  }
  return '';
}

function normalizeHost(rawHost: string): string {
  return rawHost.split(',')[0].trim().toLowerCase();
}

export function extractTrustedClientIp(
  headers: RequestHeaders | undefined,
  remoteAddress?: string | null,
): string {
  // Never trust client-prepended x-forwarded-for[0]; prefer platform-injected headers or socket IP.
  const vercelIp = readHeader(headers, 'x-vercel-forwarded-for').split(',')[0].trim();
  const realIp = readHeader(headers, 'x-real-ip');
  const socketIp = typeof remoteAddress === 'string' ? remoteAddress.trim() : '';
  const chosen = vercelIp || realIp || socketIp || 'unknown';
  return chosen.slice(0, 64);
}

export function isSameOriginRequest(headers: RequestHeaders | undefined): boolean {
  const requestedWith = readHeader(headers, 'x-requested-with');
  if (requestedWith !== EXPECTED_REQUESTED_WITH) return false;

  const expectedHost = normalizeHost(
    readHeader(headers, 'x-forwarded-host') || readHeader(headers, 'host'),
  );
  const origin = readHeader(headers, 'origin');
  const referer = readHeader(headers, 'referer');

  if (origin) {
    if (!expectedHost) return false;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }

  if (referer) {
    if (!expectedHost) return false;
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const response = await withTimeout(
    fetch(FIREBASE_CERTS_URL, { method: 'GET' }),
    CERT_FETCH_TIMEOUT_MS,
    'Tempo limite ao carregar chaves públicas do Firebase.',
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase certs (${response.status})`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') ?? '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : DEFAULT_CERT_TTL_MS;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

export function verifySignedJwtWithKey(
  token: string,
  publicKeyPem: string,
  projectId: string,
  nowSec = Math.floor(Date.now() / 1000),
): VerifiedUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [rawHeader, rawPayload, rawSignature] = parts;
  const header = decodeBase64UrlJson(rawHeader);
  const payload = decodeBase64UrlJson(rawPayload);
  if (!header || !payload) return null;
  if (header.alg !== 'RS256') return null;

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const sub = payload.sub;
  const exp = payload.exp;
  const iat = payload.iat;
  const authTime = payload.auth_time;

  if (payload.aud !== projectId || payload.iss !== expectedIssuer) return null;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) return null;
  if (typeof exp !== 'number' || exp <= nowSec) return null;
  if (typeof iat !== 'number' || iat > nowSec + CLOCK_SKEW_SECONDS) return null;
  if (typeof authTime === 'number' && authTime > nowSec + CLOCK_SKEW_SECONDS) return null;

  if (payload.email_verified === false) return null;
  if (typeof payload.email === 'string' && payload.email.length > 0 && payload.email_verified !== true) {
    return null;
  }

  try {
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${rawHeader}.${rawPayload}`);
    verifier.end();
    const signature = Buffer.from(rawSignature, 'base64url');
    if (!verifier.verify(publicKeyPem, signature)) return null;
    const verified: VerifiedUser = { uid: sub };
    if (typeof payload.email === 'string' && payload.email.trim()) {
      verified.email = payload.email.trim();
      verified.emailVerified = payload.email_verified === true;
    }
    return verified;
  } catch {
    return null;
  }
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId,
): Promise<VerifiedUser | null> {
  if (!token || !projectId) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const header = decodeBase64UrlJson(parts[0]);
  const kid = typeof header?.kid === 'string' ? header.kid : '';
  if (!kid || header?.alg !== 'RS256') return null;

  try {
    let certs = await getFirebasePublicCerts(false);
    let cert = certs[kid];
    if (!cert) {
      certs = await getFirebasePublicCerts(true);
      cert = certs[kid];
    }
    if (!cert) return null;
    return verifySignedJwtWithKey(token, cert, projectId);
  } catch {
    return null;
  }
}

export function extractBearerToken(headers: RequestHeaders | undefined): string | null {
  const authHeader = readHeader(headers, 'authorization');
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 && token.length <= 4096 ? token : null;
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  const existing = clientCache.get(apiKey);
  if (existing) return existing;
  if (clientCache.size >= MAX_CACHED_CLIENTS) {
    const oldest = clientCache.keys().next().value;
    if (oldest !== undefined) clientCache.delete(oldest);
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  clientCache.set(apiKey, client);
  return client;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isAuthError(err: unknown): boolean {
  const errorObj = err as { message?: string; status?: number } | null;
  const msg = errorObj?.message ?? '';
  return (
    msg.includes('API key not valid') ||
    msg.includes('API_KEY_INVALID') ||
    errorObj?.status === 401 ||
    errorObj?.status === 403
  );
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= MAX_TEXT ? text : null;
}

function parseInput(body: unknown): GeminiInput | null {
  if (typeof body !== 'object' || body === null) return null;
  const { task, prompt, history = [], tool = 'search' } = body as Record<string, unknown>;
  if (task !== 'chat' && task !== 'search' && task !== 'generate') return null;
  if (tool !== 'search' && tool !== 'maps') return null;
  const cleanPrompt = cleanText(prompt);
  if (!cleanPrompt || !Array.isArray(history) || history.length > MAX_HISTORY) return null;
  const cleanHistory: HistoryItem[] = [];
  for (const item of history) {
    if (typeof item !== 'object' || item === null) return null;
    const { role, text } = item as Record<string, unknown>;
    const cleanItem = cleanText(text);
    if ((role !== 'user' && role !== 'assistant') || !cleanItem) return null;
    cleanHistory.push({ role, text: cleanItem });
  }
  return { task, prompt: cleanPrompt, history: cleanHistory, tool };
}

export async function handleGeminiRequest(
  input: {
    method: string;
    body: unknown;
    ip: string;
    headers?: RequestHeaders;
  },
  apiKey: string | undefined,
  options?: { verifyIdToken?: IdTokenVerifier },
): Promise<GeminiResult> {
  if (input.method !== 'POST') return { status: 405, body: { error: 'Método não permitido.' } };
  if (!isSameOriginRequest(input.headers)) {
    return { status: 403, body: { error: 'Origem da requisição não permitida.' } };
  }
  if (ipRateLimiter.isLimited(`ip:${input.ip}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  const token = extractBearerToken(input.headers);
  if (!token) {
    return {
      status: 401,
      body: { error: 'Faça login com sua conta Google para usar o assistente em nuvem.' },
    };
  }
  const verifier = options?.verifyIdToken ?? verifyFirebaseIdToken;
  const verifiedUser = await verifier(token);
  if (!verifiedUser) {
    return {
      status: 401,
      body: { error: 'Sessão expirada ou inválida. Entre novamente com sua conta Google.' },
    };
  }

  const parsed = parseInput(input.body);
  if (!parsed) return { status: 400, body: { error: 'Requisição inválida.' } };
  if (!apiKey) return { status: 503, body: { error: 'IA não configurada.' } };
  const allowedEmails = (process.env.GEMINI_ALLOWED_EMAILS || '')
    .toLowerCase()
    .split(',')
    .map((email) => email.trim())
    .filter(Boolean);
  if (allowedEmails.length > 0 && !allowedEmails.includes((verifiedUser.email || '').toLowerCase())) {
    return { status: 403, body: { error: 'Esta conta não tem acesso ao assistente em nuvem.' } };
  }
  if (userRateLimiter.isLimited(`uid:${verifiedUser.uid}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  const { task, prompt, history, tool } = parsed;
  const contents =
    task === 'chat'
      ? [
          ...history.map((item) => ({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.text }],
          })),
          { role: 'user', parts: [{ text: prompt }] },
        ]
      : prompt;
  const systemInstruction = task === 'chat' ? SYSTEM_INSTRUCTION : undefined;
  const tools =
    task === 'generate' ? undefined : tool === 'maps' && task === 'search' ? [{ googleMaps: {} }] : [{ googleSearch: {} }];

  try {
    const ai = getGeminiClient(apiKey);
    const modelName = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    const generate = (withTools: boolean) =>
      withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents,
          config: { systemInstruction, tools: withTools ? tools : undefined },
        }),
        UPSTREAM_TIMEOUT_MS,
        'Tempo limite da resposta de IA excedido.',
      );
    const useTools = Boolean(tools);
    const response = await generate(useTools).catch(async (firstErr) => {
      if (!useTools || isAuthError(firstErr) || firstErr instanceof RequestTimeoutError) throw firstErr;
      await delay(RETRY_DELAY_MS);
      return generate(false);
    });
    return {
      status: 200,
      body: {
        text: (response.text ?? '').trim(),
        sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [],
      },
    };
  } catch (err: unknown) {
    if (err instanceof RequestTimeoutError) {
      return { status: 504, body: { error: 'A IA demorou demais para responder. Tente novamente.' } };
    }
    const errorObj = err as { message?: string; status?: number } | null;
    if (isAuthError(errorObj)) {
      return { status: 503, body: { error: 'A IA ainda não está disponível neste ambiente.' } };
    }
    if (errorObj?.status === 400) {
      return { status: 502, body: { error: 'O provedor de IA recusou a solicitação atual. Tente simplificar o pedido.' } };
    }
    return { status: 502, body: { error: 'Não foi possível responder agora.' } };
  }
}


