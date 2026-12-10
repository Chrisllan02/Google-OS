import type { IncomingMessage, ServerResponse } from 'node:http';

const BODY_READ_TIMEOUT_MS = 10_000;

export type ParsedJsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; error: string };

export function setApiSecurityHeaders(res: ServerResponse, contentType = 'application/json; charset=utf-8'): void {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

/**
 * Safely parses `req.body` (Vercel pre-parsed) or reads the raw Node stream with size and timeout guards.
 */
export async function readJsonBody(
  req: IncomingMessage & { body?: unknown },
  maxBytes: number,
): Promise<ParsedJsonBodyResult> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        return { ok: false, status: 413, error: 'Requisição muito grande.' };
      }
      if (!req.body.trim()) return { ok: true, value: undefined };
      try {
        return { ok: true, value: JSON.parse(req.body) };
      } catch {
        return { ok: false, status: 400, error: 'Requisição inválida.' };
      }
    }
    if (req.body !== null) {
      try {
        const serialized = JSON.stringify(req.body);
        if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
          return { ok: false, status: 413, error: 'Requisição muito grande.' };
        }
      } catch {
        return { ok: false, status: 400, error: 'Requisição inválida.' };
      }
    }
    return { ok: true, value: req.body };
  }

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return { ok: true, value: undefined };
  }

  return await new Promise<ParsedJsonBodyResult>((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const finish = (result: ParsedJsonBodyResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, status: 408, error: 'Tempo limite de leitura da requisição excedido.' });
      req.destroy();
    }, BODY_READ_TIMEOUT_MS);

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      size += buf.length;
      if (size > maxBytes) {
        finish({ ok: false, status: 413, error: 'Requisição muito grande.' });
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      if (chunks.length === 0) {
        finish({ ok: true, value: undefined });
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        finish({ ok: true, value: undefined });
        return;
      }
      try {
        finish({ ok: true, value: JSON.parse(raw) });
      } catch {
        finish({ ok: false, status: 400, error: 'Requisição inválida.' });
      }
    });

    req.on('error', () => {
      finish({ ok: false, status: 400, error: 'Conexão interrompida ao ler a requisição.' });
    });
  });
}
