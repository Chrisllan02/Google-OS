import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EnrichedDriveItem,
  buildFolderBreadcrumbs,
  buildFolderTreeNodes,
  filterAndSortDriveItems,
  calculateStorageBreakdown,
  formatStoragePercent,
  isDescendantFolder,
  isDriveItemOwnedByMe,
  deduplicateDriveItems,
  createDemoDriveBundle,
  getGoogleWorkspaceExportTarget,
} from './driveLogic';

const NOW = Date.now();
const SAMPLE_ITEMS: EnrichedDriveItem[] = [
  {
    id: 'fld_1',
    name: 'Projetos Q2',
    type: 'folder',
    owner: 'eu',
    date: 'Hoje',
    parentId: undefined,
  },
  {
    id: 'fld_2',
    name: 'Arquitetura',
    type: 'folder',
    owner: 'eu',
    date: 'Hoje',
    parentId: 'fld_1',
  },
  {
    id: 'fld_3',
    name: 'Diagramas',
    type: 'folder',
    owner: 'eu',
    date: 'Hoje',
    parentId: 'fld_2',
  },
  {
    id: 'f1',
    name: 'Plano Trimestral Q2 2026',
    type: 'doc',
    owner: 'eu',
    date: 'Editado hoje',
    modifiedIso: new Date(NOW - 3600_000).toISOString(),
    sizeBytes: 2500000,
    isStarred: true,
    offlineAvailable: true,
    parentId: undefined,
  },
  {
    id: 'f2',
    name: 'Budget 2026',
    type: 'sheet',
    owner: 'Ana Lima',
    date: 'Ontem',
    modifiedIso: new Date(NOW - 86400_000).toISOString(),
    lastOpenedIso: new Date(NOW - 1000).toISOString(),
    sizeBytes: 5400000,
    isStarred: false,
    parentId: undefined,
  },
  {
    id: 'f3',
    name: 'Especificacao_Tecnica.pdf',
    type: 'pdf',
    owner: 'eu',
    date: 'Hoje',
    modifiedIso: new Date(NOW - 7200_000).toISOString(),
    sizeBytes: 12000000,
    parentId: 'fld_2',
  },
  {
    id: 'f_img',
    name: 'Mockup_Home.png',
    type: 'image',
    owner: 'eu',
    date: 'Hoje',
    modifiedIso: new Date(NOW - 1800_000).toISOString(),
    sizeBytes: 1800000,
    parentId: undefined,
  },
  {
    id: 'f_spam',
    name: 'Premio_Suspeito.pdf',
    type: 'pdf',
    owner: 'Desconhecido',
    date: 'Ontem',
    spam: true,
    sizeBytes: 120000,
  },
  {
    id: 'f4',
    name: 'Rascunho Antigo',
    type: 'doc',
    owner: 'eu',
    date: 'Mês passado',
    trashed: true,
    sizeBytes: 500000,
  },
];

test('buildFolderBreadcrumbs returns full nested folder trail from Meu Drive', () => {
  const trail = buildFolderBreadcrumbs(SAMPLE_ITEMS, 'fld_3');
  assert.equal(trail.length, 4);
  assert.deepEqual(
    trail.map((t) => t.name),
    ['Meu Drive', 'Projetos Q2', 'Arquitetura', 'Diagramas']
  );
});

test('isDescendantFolder detects self, children, and grandchildren to prevent circular moves', () => {
  assert.equal(isDescendantFolder(SAMPLE_ITEMS, 'fld_1', 'fld_1'), true);
  assert.equal(isDescendantFolder(SAMPLE_ITEMS, 'fld_1', 'fld_2'), true);
  assert.equal(isDescendantFolder(SAMPLE_ITEMS, 'fld_1', 'fld_3'), true);
  assert.equal(isDescendantFolder(SAMPLE_ITEMS, 'fld_2', 'fld_1'), false);
  assert.equal(isDescendantFolder(SAMPLE_ITEMS, 'fld_1', null), false);
});

test('buildFolderTreeNodes returns nested folders in hierarchical depth order', () => {
  const nodes = buildFolderTreeNodes(SAMPLE_ITEMS);
  assert.deepEqual(
    nodes.map((n) => [n.folder.id, n.depth]),
    [
      ['fld_1', 0],
      ['fld_2', 1],
      ['fld_3', 2],
    ]
  );
});

test('filterAndSortDriveItems handles categories, search operators, recent sorting, and spam', () => {
  // Root of my-drive
  const rootRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: null,
  });
  assert.equal(rootRes.folders.length, 1);
  assert.equal(rootRes.files.length, 3);

  // Inside fld_2
  const nestedRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: 'fld_2',
  });
  assert.equal(nestedRes.folders.length, 1);
  assert.equal(nestedRes.files.length, 1);
  assert.equal(nestedRes.files[0].name, 'Especificacao_Tecnica.pdf');

  // Shared with me
  const sharedRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'shared',
    currentFolderId: null,
  });
  assert.equal(sharedRes.files.length, 1);
  assert.equal(sharedRes.files[0].owner, 'Ana Lima');

  // Spam category isolates spam items
  const spamRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'spam',
    currentFolderId: null,
  });
  assert.equal(spamRes.files.length, 1);
  assert.equal(spamRes.files[0].id, 'f_spam');

  // Trash
  const trashRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'trash',
    currentFolderId: null,
  });
  assert.equal(trashRes.files.length, 1);
  assert.equal(trashRes.files[0].id, 'f4');

  // Recent excludes folders and sorts newest lastOpenedIso/modifiedIso first
  const recentRes = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'recent',
    currentFolderId: null,
  });
  assert.equal(recentRes.folders.length, 0);
  assert.equal(recentRes.files[0].id, 'f2'); // opened 1s ago

  // Search operators: type:pdf, type:image, is:offline, owner:others
  const pdfSearch = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'type:pdf',
  });
  assert.equal(pdfSearch.files.length, 1);
  assert.equal(pdfSearch.files[0].id, 'f3');

  const imageSearch = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'type:image',
  });
  assert.equal(imageSearch.files.length, 1);
  assert.equal(imageSearch.files[0].id, 'f_img');

  const offlineSearch = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'is:offline',
  });
  assert.equal(offlineSearch.files.length, 1);
  assert.equal(offlineSearch.files[0].id, 'f1');

  const othersSearch = filterAndSortDriveItems(SAMPLE_ITEMS, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'owner:others',
  });
  assert.equal(othersSearch.files.length, 1);
  assert.equal(othersSearch.files[0].id, 'f2');
});

test('calculateStorageBreakdown and formatStoragePercent compute honest 15 GB metrics and remote quota overrides', () => {
  const breakdown = calculateStorageBreakdown(SAMPLE_ITEMS);
  assert.equal(breakdown.usedBytes, 2500000 + 5400000 + 12000000 + 1800000 + 120000 + 500000);
  assert.equal(breakdown.byType.pdf, 12120000);
  assert.equal(breakdown.byType.image, 1800000);
  assert.equal(breakdown.isRemoteQuota, false);

  const remoteBreakdown = calculateStorageBreakdown(SAMPLE_ITEMS, {
    limitBytes: 100 * 1024 * 1024 * 1024,
    usageBytes: 42 * 1024 * 1024 * 1024,
    usageInDriveBytes: 30 * 1024 * 1024 * 1024,
    usageInDriveTrashBytes: 1 * 1024 * 1024 * 1024,
  });
  assert.equal(remoteBreakdown.isRemoteQuota, true);
  assert.equal(remoteBreakdown.totalQuotaBytes, 100 * 1024 * 1024 * 1024);
  assert.equal(remoteBreakdown.usedBytes, 42 * 1024 * 1024 * 1024);
  assert.deepEqual(formatStoragePercent(remoteBreakdown.usedBytes, remoteBreakdown.totalQuotaBytes), {
    label: '42%',
    barWidthPercent: 42,
  });

  assert.deepEqual(formatStoragePercent(0, breakdown.totalQuotaBytes), { label: '0%', barWidthPercent: 0 });
  assert.deepEqual(formatStoragePercent(breakdown.usedBytes, breakdown.totalQuotaBytes), {
    label: '< 1%',
    barWidthPercent: 2,
  });
  assert.deepEqual(formatStoragePercent(3 * 1024 * 1024 * 1024, breakdown.totalQuotaBytes), {
    label: '20%',
    barWidthPercent: 20,
  });
});

test('real Google Drive opaque root parentId items appear in Meu Drive root and ownedByMe does not leak into Compartilhados comigo', () => {
  const realDriveItems: EnrichedDriveItem[] = [
    {
      id: '1RootFolderReal',
      name: 'Documentos Pessoais',
      type: 'folder',
      owner: 'eu',
      ownedByMe: true,
      sharedWithMe: false,
      parentId: '0AOpaqueRootFolderId',
      date: '08 dez',
    },
    {
      id: '1RootDocReal',
      name: 'Contrato Real.gdoc',
      type: 'doc',
      owner: 'Chrisllan Santos',
      ownedByMe: true,
      sharedWithMe: false,
      parentId: '0AOpaqueRootFolderId',
      date: '08 dez',
      sizeBytes: 12000,
    },
    {
      id: '1NestedPdfReal',
      name: 'Comprovante.pdf',
      type: 'pdf',
      owner: 'eu',
      ownedByMe: true,
      sharedWithMe: false,
      parentId: '1RootFolderReal',
      date: '08 dez',
      sizeBytes: 98000,
    },
    {
      id: '1SharedVideoReal',
      name: 'Demo_Cliente.mp4',
      type: 'video',
      owner: 'Maria Oliveira',
      ownedByMe: false,
      sharedWithMe: true,
      parentId: '0AOpaqueOtherRoot',
      date: '07 dez',
      sizeBytes: 5000000,
    },
  ];

  assert.equal(isDriveItemOwnedByMe(realDriveItems[1]), true);
  assert.equal(isDriveItemOwnedByMe(realDriveItems[3]), false);

  const rootView = filterAndSortDriveItems(realDriveItems, {
    category: 'my-drive',
    currentFolderId: null,
  });
  assert.deepEqual(rootView.folders.map((f) => f.id), ['1RootFolderReal']);
  assert.deepEqual(rootView.files.map((f) => f.id), ['1RootDocReal']);

  const subView = filterAndSortDriveItems(realDriveItems, {
    category: 'my-drive',
    currentFolderId: '1RootFolderReal',
  });
  assert.deepEqual(subView.files.map((f) => f.id), ['1NestedPdfReal']);

  const sharedView = filterAndSortDriveItems(realDriveItems, {
    category: 'shared',
    currentFolderId: null,
  });
  assert.deepEqual(sharedView.files.map((f) => f.id), ['1SharedVideoReal']);

  const videoSearch = filterAndSortDriveItems(realDriveItems, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'type:video is:shared',
  });
  assert.deepEqual(videoSearch.files.map((f) => f.id), ['1SharedVideoReal']);
});

test('deduplicateDriveItems merges duplicate IDs preserving offlineAvailable and richer fields', () => {
  const deduped = deduplicateDriveItems([
    {
      id: 'dup1',
      name: 'Relatorio.pdf',
      type: 'pdf',
      owner: 'eu',
      date: '08 dez',
      offlineAvailable: true,
      description: 'Original desc',
    },
    {
      id: 'dup1',
      name: 'Relatorio.pdf',
      type: 'pdf',
      owner: 'eu',
      date: '08 dez',
      offlineAvailable: false,
    },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].offlineAvailable, true);
  assert.equal(deduped[0].description, 'Original desc');
});

test('createDemoDriveBundle covers Meu Drive, nested folders, Shared, Starred, Spam, and Trash', () => {
  const demo = createDemoDriveBundle(NOW);
  assert.ok(demo.length >= 10);
  assert.ok(demo.every((i) => i.id.startsWith('demo_drv_') && i.isDemo === true));

  const root = filterAndSortDriveItems(demo, { category: 'my-drive', currentFolderId: null });
  assert.ok(root.folders.length >= 2);
  assert.ok(root.files.length >= 2);

  const shared = filterAndSortDriveItems(demo, { category: 'shared', currentFolderId: null });
  assert.ok(shared.files.length >= 1);

  const starred = filterAndSortDriveItems(demo, { category: 'starred', currentFolderId: null });
  assert.ok(starred.folders.length + starred.files.length >= 2);

  const spam = filterAndSortDriveItems(demo, { category: 'spam', currentFolderId: null });
  assert.equal(spam.files.length, 1);

  const trash = filterAndSortDriveItems(demo, { category: 'trash', currentFolderId: null });
  assert.equal(trash.files.length, 1);
});

test('filterAndSortDriveItems supports multiple type: tokens, word-boundary owner:me without corrupting owner:melissa, and NaN-safe activity sorting', () => {
  const edgeItems: EnrichedDriveItem[] = [
    {
      id: 'ed_1',
      name: 'Relatório Melissa',
      type: 'doc',
      owner: 'owner:melissa',
      ownedByMe: false,
      date: 'Hoje',
      lastOpenedIso: 'invalid-date',
      modifiedIso: 'also-invalid',
    },
    {
      id: 'ed_2',
      name: 'Contrato Final',
      type: 'pdf',
      owner: 'eu',
      ownedByMe: true,
      date: 'Hoje',
      lastOpenedIso: new Date(NOW - 5000).toISOString(),
    },
    {
      id: 'ed_3',
      name: 'Planilha Extra',
      type: 'sheet',
      owner: 'eu',
      ownedByMe: true,
      date: 'Hoje',
      lastOpenedIso: new Date(NOW - 1000).toISOString(),
    },
  ];

  // owner:me must not corrupt owner:melissa
  const melissaSearch = filterAndSortDriveItems(edgeItems, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'owner:melissa',
  });
  assert.deepEqual(melissaSearch.files.map((f) => f.id), ['ed_1']);

  // Multiple type: tokens should match any of the specified types
  const multiType = filterAndSortDriveItems(edgeItems, {
    category: 'my-drive',
    currentFolderId: null,
    searchQuery: 'type:doc type:pdf',
  });
  assert.deepEqual(
    multiType.files.map((f) => f.id).sort(),
    ['ed_1', 'ed_2']
  );

  // Recent sort with invalid ISO timestamps must remain deterministic and not produce NaN
  const recentSorted = filterAndSortDriveItems(edgeItems, {
    category: 'recent',
    currentFolderId: null,
  });
  assert.deepEqual(
    recentSorted.files.map((f) => f.id),
    ['ed_3', 'ed_2', 'ed_1']
  );
});

test('filterAndSortDriveItems isolates files by accountId and resolves Workspace export targets', () => {
  const multiAccItems: EnrichedDriveItem[] = [
    {
      id: 'acc_doc_1',
      name: 'Contrato Empresa A',
      type: 'doc',
      owner: 'eu',
      date: 'Hoje',
      accountId: 'a@empresa.com',
      accountEmail: 'a@empresa.com',
    },
    {
      id: 'acc_sheet_2',
      name: 'Planilha Studio B',
      type: 'sheet',
      owner: 'eu',
      date: 'Hoje',
      accountId: 'b@studio.dev',
      accountEmail: 'b@studio.dev',
    },
  ];

  const all = filterAndSortDriveItems(multiAccItems, {
    category: 'my-drive',
    currentFolderId: null,
    accountId: 'all',
  });
  assert.equal(all.files.length, 2);

  const onlyB = filterAndSortDriveItems(multiAccItems, {
    category: 'my-drive',
    currentFolderId: null,
    accountId: 'b@studio.dev',
  });
  assert.deepEqual(onlyB.files.map((f) => f.id), ['acc_sheet_2']);

  assert.deepEqual(getGoogleWorkspaceExportTarget('doc'), {
    mimeType: 'application/pdf',
    extension: '.pdf',
    label: 'PDF',
  });
  assert.deepEqual(getGoogleWorkspaceExportTarget('application/vnd.google-apps.spreadsheet'), {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: '.xlsx',
    label: 'Excel (.xlsx)',
  });
  assert.equal(getGoogleWorkspaceExportTarget('application/pdf'), null);
});


