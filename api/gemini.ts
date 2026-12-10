import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractTrustedClientIp, handleGeminiRequest } from './_lib/gemini.ts';
import { readJsonBody, setApiSecurityHeaders } from './_lib/httpBody.ts';

const MAX_BODY_BYTES = 64 * 1024;

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  setApiSecurityHeaders(res);

  const parsedBody = await readJsonBody(req, MAX_BODY_BYTES);
  if ('error' in parsedBody) {
    res.statusCode = parsedBody.status;
    res.end(JSON.stringify({ error: parsedBody.error }));
    return;
  }

  const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);

  const { status, body } = await handleGeminiRequest(
    { method: req.method ?? '', body: parsedBody.value, ip, headers: req.headers },
    process.env.GEMINI_API_KEY,
  );
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
