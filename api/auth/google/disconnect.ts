import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractTrustedClientIp } from '../../_lib/gemini.ts';
import { handleGoogleOAuthDisconnect } from '../../_lib/googleOAuthApi.ts';
import { setApiSecurityHeaders } from '../../_lib/httpBody.ts';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  setApiSecurityHeaders(res);

  const ip = extractTrustedClientIp(req.headers, req.socket.remoteAddress);
  const result = await handleGoogleOAuthDisconnect({
    method: req.method ?? '',
    url: req.url,
    ip,
    headers: req.headers,
  });

  res.statusCode = result.status;
  res.end(JSON.stringify(result.body ?? {}));
}
