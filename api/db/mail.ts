import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractTrustedClientIp } from '../_lib/gemini.ts';
import { handleNeonMailApiRequest } from '../_lib/neonMailApi.ts';

const MAX_BODY_BYTES = 512 * 1024;

function parseBody(
  body: unknown,
): { ok: true; value: unknown } | { ok: false; status: number; error: string } {
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
      return { ok: false, status: 413, error: 'Requisição muito grande.' };
    }
    try {
      return { ok: true, value: JSON.parse(body) };
    } catch {
      return { ok: false, status: 400, error: 'Requisição inválida.' };
    }
  }
  if (body !== undefined && body !== null) {
    try {
      const serialized = JSON.stringify(body);
      if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
        return { ok: false, status: 413, error: 'Requisição muito grande.' };
      }
    } catch {
      return { ok: false, status: 400, error: 'Requisição inválida.' };
    }
  }
  return { ok: true, value: body };
}

function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  setSecurityHeaders(res);

  const parsedBody = parseBody(req.body);
  if ('error' in parsedBody) {
    res.statusCode = parsedBody.status;
    res.end(JSON.stringify({ error: parsedBody.error }));
    return;
  }

  const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
  const { status, body } = await handleNeonMailApiRequest({
    method: req.method ?? '',
    url: req.url,
    body: parsedBody.value,
    ip,
    headers: req.headers,
  });

  res.statusCode = status;
  res.end(JSON.stringify(body));
}
