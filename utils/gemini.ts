import {
  buildLocalAIRequest,
  DEFAULT_BYOK_GEMINI_MODEL,
  extractLocalAIResponseText,
  loadAIConfig,
  normalizeByokModel,
  validateLocalEndpoint,
  type LocalAIConfig,
} from './aiConfig';
import { loadByokGeminiKey, validateGeminiApiKey } from './byokConfig';
import { fetchWithTimeout, RequestTimeoutError } from './perfUtils';
import { auth } from './firebase';

export type GeminiPayload = {
  task: 'chat' | 'search' | 'generate';
  prompt: string;
  history?: { role: 'user' | 'assistant'; text: string }[];
  tool?: 'search' | 'maps';
};

export class GeminiUnavailableError extends Error {}

const LOCAL_PROBE_TIMEOUT_MS = 5_000;
const LOCAL_AI_TIMEOUT_MS = 45_000;
const CLOUD_AI_TIMEOUT_MS = 30_000;
const BYOK_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

const LOCAL_SYSTEM_INSTRUCTION =
  'Você é o assistente local do Google OS rodando na máquina do usuário. Seja direto, claro e responda em português do Brasil.';

const BYOK_SYSTEM_INSTRUCTION =
  'Você é o assistente inteligente do Google Workspace OS. Ajude o usuário a gerenciar e-mails, arquivos do Drive, agenda, tarefas e documentos. Seja direto, útil e responda em português do Brasil.';

interface GeminiRestCandidate {
  content?: { parts?: Array<{ text?: string }> };
  groundingMetadata?: { groundingChunks?: unknown[] };
}

interface GeminiRestResponse {
  candidates?: GeminiRestCandidate[];
  error?: { message?: string; code?: number; status?: string };
}

function extractGeminiRestText(json: GeminiRestResponse): { text: string; sources: unknown[] } {
  const candidate = json.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();
  const sources = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
    ? candidate.groundingMetadata.groundingChunks
    : [];
  return { text, sources };
}

async function callByokGeminiOnce(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ res: Response; json: GeminiRestResponse }> {
  const url = `${BYOK_GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
  const json = (await res.json().catch(() => ({}))) as GeminiRestResponse;
  return { res, json };
}

async function askByokGemini(
  config: LocalAIConfig,
  payload: GeminiPayload,
): Promise<{ text: string; sources: unknown[] }> {
  const { key: apiKey } = loadByokGeminiKey();
  if (!apiKey) {
    throw new GeminiUnavailableError(
      'Cole sua chave gratuita do Google AI Studio em Configurações > Integrações e IA para usar o modo Sua Chave Gemini.',
    );
  }
  const model = normalizeByokModel(config.byokModel || DEFAULT_BYOK_GEMINI_MODEL);
  const contents =
    payload.task === 'chat'
      ? [
          ...(payload.history ?? []).slice(-20).map((item) => ({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.text }],
          })),
          { role: 'user', parts: [{ text: payload.prompt }] },
        ]
      : [{ role: 'user', parts: [{ text: payload.prompt }] }];

  const buildBody = (withTools: boolean): Record<string, unknown> => {
    const body: Record<string, unknown> = { contents };
    if (payload.task === 'chat') {
      body.systemInstruction = { parts: [{ text: BYOK_SYSTEM_INSTRUCTION }] };
    }
    if (withTools && payload.task !== 'generate') {
      body.tools = [{ google_search: {} }];
    }
    return body;
  };

  try {
    const wantsTools = payload.task === 'search';
    let { res, json } = await callByokGeminiOnce(apiKey, model, buildBody(wantsTools), CLOUD_AI_TIMEOUT_MS);

    // Retry cleanly without search tool if user's free tier / model rejects grounding tool
    if (!res.ok && wantsTools && res.status === 400) {
      ({ res, json } = await callByokGeminiOnce(apiKey, model, buildBody(false), CLOUD_AI_TIMEOUT_MS));
    }

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      const apiStatus = json.error?.status || '';
      if (apiStatus === 'INVALID_ARGUMENT' || apiStatus === 'PERMISSION_DENIED' || res.status === 401 || res.status === 403) {
        throw new GeminiUnavailableError(
          'Sua chave do Google AI Studio foi recusada ou expirou. Revise a chave em Configurações > Integrações e IA.',
        );
      }
      throw new Error('O Gemini recusou esta solicitação. Tente reformular a pergunta.');
    }
    if (res.status === 429) {
      throw new Error('Limite gratuito da sua chave Gemini atingido por agora. Aguarde alguns segundos e tente novamente.');
    }
    if (!res.ok) {
      throw new Error(`O Gemini retornou erro HTTP ${res.status}. Tente novamente em instantes.`);
    }

    const extracted = extractGeminiRestText(json);
    if (!extracted.text) {
      throw new Error('O Gemini retornou uma resposta vazia.');
    }
    return extracted;
  } catch (err) {
    if (err instanceof GeminiUnavailableError) throw err;
    if (err instanceof RequestTimeoutError) {
      throw new Error('A resposta da sua chave Gemini excedeu o tempo limite (30s).');
    }
    if (err instanceof Error) throw err;
    throw new Error('Falha de rede ao consultar sua chave Gemini.');
  }
}

export async function testByokGeminiKey(
  rawApiKey: string,
  rawModel = DEFAULT_BYOK_GEMINI_MODEL,
): Promise<{ ok: boolean; message: string }> {
  const keyCheck = validateGeminiApiKey(rawApiKey);
  if (!keyCheck.valid) {
    return { ok: false, message: keyCheck.error || 'Chave Gemini inválida.' };
  }
  const model = normalizeByokModel(rawModel);
  try {
    const { res, json } = await callByokGeminiOnce(
      keyCheck.normalized,
      model,
      {
        contents: [{ role: 'user', parts: [{ text: 'Responda apenas OK.' }] }],
        generationConfig: { maxOutputTokens: 8 },
      },
      12_000,
    );
    if (res.ok) {
      return { ok: true, message: `Chave validada com sucesso no modelo ${model}.` };
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return {
        ok: false,
        message: 'Chave recusada pelo Google AI Studio. Confira se ela está ativa e com a API Gemini liberada.',
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        message: 'Chave reconhecida, mas a cota gratuita por minuto foi atingida agora. Tente novamente em instantes.',
      };
    }
    const statusText = json.error?.status ? ` (${json.error.status})` : '';
    return { ok: false, message: `O Google retornou HTTP ${res.status}${statusText}.` };
  } catch (err) {
    if (err instanceof RequestTimeoutError) {
      return { ok: false, message: 'Tempo limite excedido ao validar a chave com o Google.' };
    }
    return { ok: false, message: 'Falha de rede ao testar a chave no Google AI Studio.' };
  }
}

async function askLocalAI(config: LocalAIConfig, payload: GeminiPayload): Promise<{ text: string; sources: unknown[] }> {
  const { url, body } = buildLocalAIRequest(
    config,
    payload.prompt,
    payload.history ?? [],
    payload.task === 'chat' ? LOCAL_SYSTEM_INSTRUCTION : undefined,
  );
  let res: Response;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      LOCAL_AI_TIMEOUT_MS,
    );
  } catch (err) {
    if (err instanceof RequestTimeoutError) {
      throw new Error(`A IA local em ${config.endpoint} excedeu o tempo limite (45s).`);
    }
    throw new GeminiUnavailableError(
      `Não foi possível conectar à IA local em ${config.endpoint}. Verifique se o ${config.engine === 'ollama' ? 'Ollama' : 'servidor local'} está em execução e com CORS liberado.`,
    );
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`IA local respondeu com erro (${res.status}). Verifique o modelo "${config.model}".`);
  }
  const text = extractLocalAIResponseText(config.engine, json);
  if (!text) {
    throw new Error('A IA local retornou uma resposta vazia.');
  }
  return { text, sources: [] };
}

export async function testLocalAIConnection(
  config: LocalAIConfig,
): Promise<{ ok: boolean; message: string }> {
  const check = validateLocalEndpoint(config.endpoint);
  if (!check.valid) {
    return { ok: false, message: check.error || 'Endereço inválido.' };
  }
  const probeUrl = config.engine === 'ollama' ? `${check.normalized}/api/tags` : `${check.normalized}/v1/models`;
  try {
    const res = await fetchWithTimeout(probeUrl, { method: 'GET' }, LOCAL_PROBE_TIMEOUT_MS);
    if (!res.ok) {
      return { ok: false, message: `Servidor respondeu HTTP ${res.status}.` };
    }
    return { ok: true, message: `Conectado com sucesso em ${check.normalized}.` };
  } catch (err) {
    if (err instanceof RequestTimeoutError) {
      return { ok: false, message: `Tempo limite excedido (5s) ao testar ${check.normalized}.` };
    }
    return {
      ok: false,
      message: `Sem resposta em ${check.normalized}. Inicie o ${config.engine === 'ollama' ? 'Ollama' : 'LM Studio'} na sua máquina.`,
    };
  }
}

export async function askGemini(payload: GeminiPayload): Promise<{ text: string; sources: unknown[] }> {
  const aiConfig = loadAIConfig();
  if (aiConfig.mode === 'local') {
    return askLocalAI(aiConfig, payload);
  }
  if (aiConfig.mode === 'byok') {
    return askByokGemini(aiConfig, payload);
  }

  // If user saved their own Gemini key even while mode was left on cloud without server login,
  // guide them cleanly instead of silently failing.
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  if (!idToken) {
    const savedByok = loadByokGeminiKey();
    if (savedByok.key) {
      return askByokGemini(aiConfig, payload);
    }
    throw new GeminiUnavailableError(
      'Cole sua chave gratuita do Google AI Studio em Configurações > Integrações e IA, configure uma IA local ou faça login com sua conta Google.',
    );
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(
      '/api/gemini',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'GoogleOS',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      },
      CLOUD_AI_TIMEOUT_MS,
    );
  } catch (err) {
    if (err instanceof RequestTimeoutError) {
      throw new Error('Tempo limite excedido ao aguardar resposta da IA.');
    }
    throw new Error('Falha de rede ao consultar o servidor de IA.');
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 503) {
    throw new GeminiUnavailableError(json.error ?? 'IA não configurada.');
  }
  if (!res.ok) throw new Error(json.error ?? 'Não foi possível responder agora.');
  return json;
}
