import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOfflineCache,
  getOfflineFile,
  listOfflineFileIds,
  removeOfflineFile,
  saveOfflineFile,
} from './offlineCache';

test('offlineCache saves, reads, lists, removes, and clears cached files', async () => {
  await clearOfflineCache();

  await saveOfflineFile({
    id: 'doc-123',
    name: 'Plano.docx',
    mimeType: 'text/html',
    content: '<h1>Plano</h1>',
  });

  const ids = await listOfflineFileIds();
  assert.deepEqual(ids, ['doc-123']);

  const loaded = await getOfflineFile('doc-123');
  assert.equal(loaded?.name, 'Plano.docx');
  assert.equal(loaded?.content, '<h1>Plano</h1>');

  await removeOfflineFile('doc-123');
  assert.equal(await getOfflineFile('doc-123'), null);
  assert.deepEqual(await listOfflineFileIds(), []);
});
