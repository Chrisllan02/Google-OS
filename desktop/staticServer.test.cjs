const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { startStaticServer } = require('./staticServer.cjs');

test('static server serves dist with SPA fallback and blocks traversal', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gos-'));
  const root = path.join(base, 'dist');
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<p>app</p>');
  fs.writeFileSync(path.join(root, 'assets', 'a.js'), 'x=1');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'secret');
  const server = await startStaticServer(root);
  const { port, address } = server.address();
  const get = (urlPath, headers) =>
    new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: urlPath, headers }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
      }).on('error', reject);
    });
  try {
    assert.equal(address, '127.0.0.1');
    const js = await get('/assets/a.js?v=1');
    assert.equal(js.body, 'x=1');
    assert.match(js.type, /javascript/);
    assert.equal((await get('/mail/inbox')).body, '<p>app</p>');
    assert.equal((await get('/assets/missing.js')).status, 404);
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%5csecret.txt']) {
      const res = await get(p);
      assert.equal(res.status, 403, p);
      assert.doesNotMatch(res.body, /secret/);
    }
    assert.equal((await get('/', { host: 'evil.example' })).status, 403);
  } finally {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
