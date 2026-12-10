import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePickerOrigin,
  mapPickerMimeTypeToDriveType,
  mapPickedDocToDriveItem,
  mergePickedDriveItems,
} from './googlePicker';
import type { EnrichedDriveItem } from './driveLogic';

test('resolvePickerOrigin uses top ancestor origin inside iframes and falls back to window origin', () => {
  assert.equal(
    resolvePickerOrigin({
      origin: 'https://iframe.example.com',
      ancestorOrigins: ['https://middle.example.com', 'https://aistudio.google.com'],
    }),
    'https://aistudio.google.com',
  );
  assert.equal(
    resolvePickerOrigin({
      origin: 'https://localhost:3000',
      ancestorOrigins: [],
    }),
    'https://localhost:3000',
  );
});

test('mapPickerMimeTypeToDriveType maps Google Workspace and binary mimeTypes cleanly', () => {
  assert.equal(mapPickerMimeTypeToDriveType('application/vnd.google-apps.folder'), 'folder');
  assert.equal(mapPickerMimeTypeToDriveType('application/vnd.google-apps.document'), 'doc');
  assert.equal(mapPickerMimeTypeToDriveType('application/vnd.google-apps.spreadsheet'), 'sheet');
  assert.equal(mapPickerMimeTypeToDriveType('application/vnd.google-apps.presentation'), 'slide');
  assert.equal(mapPickerMimeTypeToDriveType('application/pdf'), 'pdf');
  assert.equal(mapPickerMimeTypeToDriveType('image/png'), 'image');
  assert.equal(mapPickerMimeTypeToDriveType('video/mp4'), 'video');
  assert.equal(mapPickerMimeTypeToDriveType('application/octet-stream'), 'file');
});

test('mapPickedDocToDriveItem sanitizes unsafe URLs and maps metadata accurately', () => {
  assert.equal(mapPickedDocToDriveItem({ id: '' }), null);

  const safeDoc = mapPickedDocToDriveItem(
    {
      id: 'drive_doc_42',
      name: 'Relatório Comercial Q4',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      url: 'https://docs.google.com/spreadsheets/d/drive_doc_42/edit',
      sizeBytes: 2048,
      lastEditedUtc: Date.UTC(2026, 11, 9, 10, 0),
    },
    { ownerLabel: 'eu' },
  );
  assert.ok(safeDoc);
  assert.equal(safeDoc.id, 'drive_doc_42');
  assert.equal(safeDoc.type, 'sheet');
  assert.equal(safeDoc.size, '2 KB');
  assert.equal(safeDoc.webViewLink, 'https://docs.google.com/spreadsheets/d/drive_doc_42/edit');

  const unsafeDoc = mapPickedDocToDriveItem({
    id: 'drive_xss_1',
    name: 'Arquivo suspeito',
    mimeType: 'application/pdf',
    url: 'javascript:alert(1)',
  });
  assert.ok(unsafeDoc);
  assert.equal(unsafeDoc.webViewLink, undefined);
  assert.equal(unsafeDoc.url, undefined);
});

test('mergePickedDriveItems deduplicates by id, puts newly picked items first, and restores trashed matches', () => {
  const existing: EnrichedDriveItem[] = [
    { id: 'f1', name: 'Antigo', type: 'doc', owner: 'eu', date: 'Ontem', trashed: true },
    { id: 'f2', name: 'Mantido', type: 'pdf', owner: 'eu', date: 'Ontem' },
  ];
  const picked: EnrichedDriveItem[] = [
    { id: 'f3', name: 'Novo do Picker', type: 'sheet', owner: 'eu', date: 'Agora' },
    { id: 'f1', name: 'Antigo Atualizado', type: 'doc', owner: 'eu', date: 'Agora' },
  ];

  const merged = mergePickedDriveItems(existing, picked);
  assert.deepEqual(
    merged.map((i) => i.id),
    ['f3', 'f1', 'f2'],
  );
  assert.equal(merged[1].name, 'Antigo Atualizado');
  assert.equal(merged[1].trashed, false);
});
