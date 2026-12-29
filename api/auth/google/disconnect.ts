import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractTrustedClientIp } from '../../_lib/gemini.ts';
import { handleGoogleOAuthDisconnect } from '../../_lib/googleOAuthApi.ts';
import { readJsonBody, setApiSecurityHeaders } from '../../_lib/httpBody.ts';

const MAX_BODY_BYTES = 16 * 1024;

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  setApiSecurityHeaders(res);

  try {
    const parsed = await readJsonBody(req, MAX_BODY_BYTES);
    if ('error' in parsed) {
      res.statusCode = parsed.status;
      res.end(JSON.stringify({ error: parsed.error }));
      return;
    }

    const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
    const result = await handleGoogleOAuthDisconnect({
      method: req.method ?? '',
      url: req.url,
      body: parsed.value,
      ip,
      headers: req.headers,
    });

    res.statusCode = result.status;
    res.end(JSON.stringify(result.body ?? {}));
  } catch (err) {
    console.error('[api/auth/google/disconnect] Unhandled error:', err instanceof Error ? err.name : 'unknown');
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'Erro interno ao desconectar conta Google.' }));
  }
}
