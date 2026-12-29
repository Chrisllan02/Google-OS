import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractTrustedClientIp } from '../../_lib/gemini.ts';
import { handleGoogleOAuthCallback } from '../../_lib/googleOAuthApi.ts';
import { setApiSecurityHeaders } from '../../_lib/httpBody.ts';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  try {
    const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
    const result = await handleGoogleOAuthCallback({
      method: req.method ?? '',
      url: req.url,
      ip,
      headers: req.headers,
    });

    setApiSecurityHeaders(res, result.html ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8');
    if (result.headers) {
      for (const [key, value] of Object.entries(result.headers)) {
        res.setHeader(key, value);
      }
    }
    res.statusCode = result.status;
    res.end(result.html ?? JSON.stringify(result.body ?? {}));
  } catch (err) {
    console.error('[api/auth/google/callback] Unhandled error:', err instanceof Error ? err.name : 'unknown');
    setApiSecurityHeaders(res, 'application/json; charset=utf-8');
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'Erro interno ao processar retorno do Google.' }));
  }
}
