import test from 'node:test';
import assert from 'node:assert/strict';
import { createLatestGuard, isPaletteShortcut, rankEntries, type PaletteEntry } from './commandPalette';

const entry = (id: string, group: PaletteEntry['group'], title: string, over: Partial<PaletteEntry> = {}): PaletteEntry => ({
  id,
  group,
  title,
  run: () => {},
  ...over,
});

const entries = [
  entry('a', 'Ações', 'Nova tarefa'),
  entry('m1', 'E-mails', 'Relatório de vendas', { accountIds: ['a@x.com'] }),
  entry('m2', 'E-mails', 'Vendas', { accountIds: ['b@y.com'] }),
  entry('m1', 'E-mails', 'Relatório de vendas'),
  entry('r', 'E-mails', 'Sem relação', { remote: true, accountIds: ['a@x.com'] }),
];

test('empty query shows only actions, apps and accounts', () => {
  assert.deepEqual(rankEntries(entries, '').map((e) => e.id), ['a']);
});

test('ignores accents, ranks exact first, dedupes and keeps server matches', () => {
  assert.deepEqual(rankEntries(entries, 'vendas').map((e) => e.id), ['m2', 'm1', 'r']);
  assert.deepEqual(rankEntries(entries, 'relatorio').map((e) => e.id), ['m1', 'r']);
});

test('account scope hides other accounts but keeps global entries', () => {
  assert.deepEqual(rankEntries(entries, 'vendas', { scope: new Set(['b@y.com']) }).map((e) => e.id), ['m2']);
  assert.deepEqual(rankEntries(entries, '', { scope: new Set(['b@y.com']) }).map((e) => e.id), ['a']);
});

test('shortcut respects handled events and modifiers', () => {
  const base = { key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false };
  assert.equal(isPaletteShortcut(base), true);
  assert.equal(isPaletteShortcut({ ...base, defaultPrevented: true }), false);
  assert.equal(isPaletteShortcut({ ...base, shiftKey: true }), false);
  assert.equal(isPaletteShortcut({ ...base, ctrlKey: false }), false);
});

test('only the latest request is current', () => {
  const next = createLatestGuard();
  const first = next();
  const second = next();
  assert.equal(first(), false);
  assert.equal(second(), true);
});
