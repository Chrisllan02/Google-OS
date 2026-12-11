import type { DriveItem, FileVersion, Permission } from './GASBridge';
import { normalizeAccountId } from './accountsStore';

export type DriveCategory =
  | 'home'
  | 'my-drive'
  | 'shared'
  | 'recent'
  | 'starred'
  | 'spam'
  | 'trash'
  | 'storage';

export type DriveFileTypeFilter = 'all' | 'folder' | 'doc' | 'sheet' | 'slide' | 'pdf' | 'image' | 'video';
export type DriveOwnerFilter = 'all' | 'me' | 'others';
export type DriveModifiedFilter = 'any' | 'today' | 'week' | 'month';
export type DriveSortField = 'name' | 'date' | 'size';
export type DriveSortOrder = 'asc' | 'desc';

export interface DriveActivityEntry {
  id: string;
  actor: string;
  action: string;
  timestamp: string;
}

export interface DriveRemoteQuotaInfo {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes?: number;
  usageInDriveTrashBytes?: number;
}

export interface SharedDriveItem {
  id: string;
  name: string;
  accountId: string;
  accountEmail: string;
  accountColor?: string;
  backgroundImageLink?: string;
}

export interface DriveCommentItem {
  id: string;
  authorName: string;
  authorPhoto?: string;
  content: string;
  createdTime: string;
  resolved?: boolean;
}

export function getGoogleWorkspaceExportTarget(mimeOrType?: string): {
  mimeType: string;
  extension: string;
  label: string;
} | null {
  const val = (mimeOrType || '').toLowerCase();
  if (val === 'doc' || val === 'application/vnd.google-apps.document') {
    return { mimeType: 'application/pdf', extension: '.pdf', label: 'PDF' };
  }
  if (val === 'sheet' || val === 'application/vnd.google-apps.spreadsheet') {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: '.xlsx',
      label: 'Excel (.xlsx)',
    };
  }
  if (val === 'slide' || val === 'application/vnd.google-apps.presentation') {
    return { mimeType: 'application/pdf', extension: '.pdf', label: 'PDF' };
  }
  return null;
}

export interface EnrichedDriveItem extends DriveItem {
  folderColor?: string;
  description?: string;
  createdAt?: string;
  modifiedIso?: string;
  lastOpenedIso?: string;
  sizeBytes?: number;
  offlineAvailable?: boolean;
  spam?: boolean;
  ownedByMe?: boolean;
  sharedWithMe?: boolean;
  isDemo?: boolean;
  generalAccess?: 'restricted' | 'anyone_with_link';
  generalRole?: 'viewer' | 'commenter' | 'editor';
  activityLog?: DriveActivityEntry[];
  versions?: FileVersion[];
}

export interface FolderTreeNode {
  folder: EnrichedDriveItem;
  depth: number;
}

export const DRIVE_FOLDER_COLORS: Array<{ id: string; name: string; hex: string }> = [
  { id: 'graphite', name: 'Grafite (Padrão)', hex: '#5F6368' },
  { id: 'blue', name: 'Azul Céu', hex: '#1A73E8' },
  { id: 'emerald', name: 'Verde Esmeralda', hex: '#0F9D58' },
  { id: 'amber', name: 'Amarelo Solar', hex: '#F4B400' },
  { id: 'red', name: 'Vermelho Coral', hex: '#DB4437' },
  { id: 'purple', name: 'Roxo Ametista', hex: '#8E24AA' },
  { id: 'teal', name: 'Turquesa', hex: '#00897B' },
  { id: 'pink', name: 'Rosa Quartzo', hex: '#D81B60' },
  { id: 'orange', name: 'Laranja Tangerina', hex: '#F4511E' },
  { id: 'indigo', name: 'Índigo', hex: '#3949AB' },
];

export function isDriveItemOwnedByMe(item: Pick<EnrichedDriveItem, 'ownedByMe' | 'owner'>): boolean {
  if (typeof item.ownedByMe === 'boolean') return item.ownedByMe;
  return item.owner === 'eu';
}

export function deduplicateDriveItems(items: EnrichedDriveItem[]): EnrichedDriveItem[] {
  const byId = new Map<string, EnrichedDriveItem>();
  for (const item of items) {
    if (!item || !item.id) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    byId.set(item.id, {
      ...prev,
      ...item,
      offlineAvailable: Boolean(prev.offlineAvailable || item.offlineAvailable),
      description: item.description ?? prev.description,
      folderColor: item.folderColor ?? prev.folderColor,
      thumbnail: item.thumbnail ?? prev.thumbnail,
      sharedWith: item.sharedWith && item.sharedWith.length > 0 ? item.sharedWith : prev.sharedWith,
      versions: item.versions && item.versions.length > 0 ? item.versions : prev.versions,
      activityLog: item.activityLog && item.activityLog.length > 0 ? item.activityLog : prev.activityLog,
    });
  }
  return Array.from(byId.values());
}

export function formatBytes(bytes = 0): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatStoragePercent(
  usedBytes: number,
  totalQuotaBytes: number
): { label: string; barWidthPercent: number } {
  if (!usedBytes || usedBytes <= 0 || !totalQuotaBytes || totalQuotaBytes <= 0) {
    return { label: '0%', barWidthPercent: 0 };
  }
  const exact = (usedBytes / totalQuotaBytes) * 100;
  if (exact < 1) {
    return { label: '< 1%', barWidthPercent: 2 };
  }
  const clamped = Math.min(100, Math.round(exact));
  return { label: `${clamped}%`, barWidthPercent: clamped };
}

export function isDescendantFolder(
  allItems: EnrichedDriveItem[],
  sourceFolderId: string,
  candidateTargetId: string | null
): boolean {
  if (!candidateTargetId) return false;
  if (sourceFolderId === candidateTargetId) return true;
  let pointer: string | null = candidateTargetId;
  const visited = new Set<string>();
  while (pointer && !visited.has(pointer)) {
    visited.add(pointer);
    const node = allItems.find((i) => i.id === pointer);
    if (!node) break;
    if (node.parentId === sourceFolderId) return true;
    pointer = node.parentId || null;
  }
  return false;
}

export function buildFolderTreeNodes(allItems: EnrichedDriveItem[]): FolderTreeNode[] {
  const activeFolders = allItems.filter((i) => i.type === 'folder' && !i.trashed && !i.spam);
  const byParent = new Map<string | null, EnrichedDriveItem[]>();
  const activeIds = new Set(activeFolders.map((f) => f.id));

  for (const fld of activeFolders) {
    const parentKey = fld.parentId && activeIds.has(fld.parentId) ? fld.parentId : null;
    const list = byParent.get(parentKey) || [];
    list.push(fld);
    byParent.set(parentKey, list);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
  }

  const result: FolderTreeNode[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) || [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push({ folder: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

export function buildFolderBreadcrumbs(
  allItems: EnrichedDriveItem[],
  currentFolderId: string | null
): Array<{ id: string | null; name: string }> {
  const trail: Array<{ id: string | null; name: string }> = [];
  let pointerId = currentFolderId;
  const visited = new Set<string>();

  while (pointerId && !visited.has(pointerId)) {
    visited.add(pointerId);
    const folder = allItems.find((i) => i.id === pointerId && i.type === 'folder');
    if (!folder) break;
    trail.unshift({ id: folder.id, name: folder.name });
    pointerId = folder.parentId || null;
  }

  trail.unshift({ id: null, name: 'Meu Drive' });
  return trail;
}

export function filterAndSortDriveItems(
  items: EnrichedDriveItem[],
  options: {
    category: DriveCategory;
    currentFolderId: string | null;
    accountId?: 'all' | string;
    searchQuery?: string;
    typeFilter?: DriveFileTypeFilter;
    ownerFilter?: DriveOwnerFilter;
    modifiedFilter?: DriveModifiedFilter;
    sortField?: DriveSortField;
    sortOrder?: DriveSortOrder;
  }
): { folders: EnrichedDriveItem[]; files: EnrichedDriveItem[] } {
  const {
    category,
    currentFolderId,
    accountId = 'all',
    searchQuery = '',
    typeFilter = 'all',
    ownerFilter = 'all',
    modifiedFilter = 'any',
    sortField = 'name',
    sortOrder = 'asc',
  } = options;
  const normAccount = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : '';

  let q = searchQuery.trim().toLowerCase();
  const forcedTypes = new Set<DriveFileTypeFilter>();
  let forcedStarred = false;
  let forcedOffline = false;
  let forcedShared = false;
  let forcedOwner: DriveOwnerFilter | null = null;

  const typeOperators: Array<[string, DriveFileTypeFilter]> = [
    ['type:doc', 'doc'],
    ['type:sheet', 'sheet'],
    ['type:slide', 'slide'],
    ['type:pdf', 'pdf'],
    ['type:folder', 'folder'],
    ['type:image', 'image'],
    ['type:video', 'video'],
  ];
  for (const [token, mapped] of typeOperators) {
    const tokenRegex = new RegExp(`\\b${token}\\b`, 'g');
    if (tokenRegex.test(q)) {
      forcedTypes.add(mapped);
      q = q.replace(tokenRegex, ' ');
    }
  }

  if (/\bis:starred\b/.test(q)) {
    forcedStarred = true;
    q = q.replace(/\bis:starred\b/g, ' ');
  }
  if (/\bis:offline\b/.test(q)) {
    forcedOffline = true;
    q = q.replace(/\bis:offline\b/g, ' ');
  }
  if (/\bis:shared\b/.test(q)) {
    forcedShared = true;
    q = q.replace(/\bis:shared\b/g, ' ');
  }
  if (/\bowner:me\b/.test(q)) {
    forcedOwner = 'me';
    q = q.replace(/\bowner:me\b/g, ' ');
  } else if (/\bowner:others\b/.test(q)) {
    forcedOwner = 'others';
    q = q.replace(/\bowner:others\b/g, ' ');
  }
  q = q.replace(/\s+/g, ' ').trim();

  const nowMs = Date.now();
  const activeFolderIds = new Set(
    items.filter((i) => i.type === 'folder' && !i.trashed && !i.spam).map((i) => i.id)
  );

  const filtered = items.filter((item) => {
    if (normAccount) {
      const itemAcc = normalizeAccountId(item.accountId || item.accountEmail || '');
      if (itemAcc !== normAccount) return false;
    }

    // Trash & Spam isolation
    if (category === 'trash') {
      if (!item.trashed) return false;
    } else if (category === 'spam') {
      if (!item.spam || item.trashed) return false;
    } else {
      if (item.trashed || item.spam) return false;
    }

    const ownedByMe = isDriveItemOwnedByMe(item);
    const isSharedWithMeItem = item.sharedWithMe === true || !ownedByMe;

    // Category specific rules when no global search query is active
    if (!searchQuery.trim()) {
      if (category === 'my-drive') {
        const itemParent = item.parentId || null;
        if (currentFolderId === null) {
          // Real Google Drive root items carry an opaque root parentId not listed among folders.
          // Treat an item as a Meu Drive root item when it isn't strictly sharedWithMe and its parent isn't a known subfolder.
          if (item.sharedWithMe === true && !ownedByMe) return false;
          const resolvedRootParent = itemParent && activeFolderIds.has(itemParent) ? itemParent : null;
          if (resolvedRootParent !== null) return false;
        } else {
          if (itemParent !== currentFolderId) return false;
        }
      } else if (category === 'shared') {
        if (!isSharedWithMeItem) return false;
      } else if (category === 'starred') {
        if (!item.isStarred) return false;
      } else if (category === 'recent' || category === 'storage') {
        if (item.type === 'folder') return false;
      }
    }

    // Type filter
    if (forcedTypes.size > 0) {
      if (!forcedTypes.has(item.type as DriveFileTypeFilter)) return false;
    } else if (typeFilter !== 'all' && item.type !== typeFilter) {
      return false;
    }

    // Starred, Offline & Shared operators
    if (forcedStarred && !item.isStarred) return false;
    if (forcedOffline && !item.offlineAvailable) return false;
    if (forcedShared) {
      const hasCollaborators = Boolean(item.sharedWith && item.sharedWith.length > 0);
      const isPublic = item.generalAccess === 'anyone_with_link';
      if (!isSharedWithMeItem && !hasCollaborators && !isPublic) return false;
    }

    // Owner filter
    const effectiveOwner = forcedOwner || ownerFilter;
    if (effectiveOwner === 'me' && !ownedByMe) return false;
    if (effectiveOwner === 'others' && ownedByMe) return false;

    // Modified filter
    if (modifiedFilter !== 'any') {
      if (!item.modifiedIso) return false;
      const modMs = new Date(item.modifiedIso).getTime();
      if (!Number.isFinite(modMs)) return false;
      const diffDays = (nowMs - modMs) / 86400000;
      if (modifiedFilter === 'today' && diffDays > 1) return false;
      if (modifiedFilter === 'week' && diffDays > 7) return false;
      if (modifiedFilter === 'month' && diffDays > 31) return false;
    }

    // Text search
    if (q) {
      const hay = `${item.name} ${item.owner} ${item.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const getActivityTime = (item: EnrichedDriveItem) => {
    for (const iso of [item.lastOpenedIso, item.modifiedIso]) {
      if (!iso) continue;
      const ms = new Date(iso).getTime();
      if (Number.isFinite(ms)) return ms;
    }
    return 0;
  };

  const comparator = (a: EnrichedDriveItem, b: EnrichedDriveItem) => {
    let cmp = 0;
    if (category === 'storage' && sortField === 'name') {
      return (b.sizeBytes || 0) - (a.sizeBytes || 0);
    }
    if ((category === 'recent' || category === 'home') && sortField === 'name' && sortOrder === 'asc') {
      return getActivityTime(b) - getActivityTime(a);
    }
    if (sortField === 'name') {
      cmp = a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    } else if (sortField === 'size') {
      cmp = (a.sizeBytes || 0) - (b.sizeBytes || 0);
    } else if (sortField === 'date') {
      cmp = getActivityTime(a) - getActivityTime(b);
    }
    return sortOrder === 'asc' ? cmp : -cmp;
  };

  const folders = filtered.filter((i) => i.type === 'folder').sort(comparator);
  const files = filtered.filter((i) => i.type !== 'folder').sort(comparator);

  return { folders, files };
}

export function calculateStorageBreakdown(
  items: EnrichedDriveItem[],
  remoteQuota?: DriveRemoteQuotaInfo | null
): {
  totalQuotaBytes: number;
  usedBytes: number;
  usageInDriveBytes: number;
  usageInDriveTrashBytes: number;
  isRemoteQuota: boolean;
  byType: Record<string, number>;
} {
  const defaultQuotaBytes = 15 * 1024 * 1024 * 1024; // 15 GB Google Workspace Standard
  const hasValidRemoteLimit = Boolean(remoteQuota && remoteQuota.limitBytes > 0);
  const totalQuotaBytes = hasValidRemoteLimit ? remoteQuota!.limitBytes : defaultQuotaBytes;

  const byType: Record<string, number> = {
    doc: 0,
    sheet: 0,
    slide: 0,
    pdf: 0,
    image: 0,
    other: 0,
  };

  let localUsedBytes = 0;
  let localTrashBytes = 0;
  for (const item of items) {
    if (item.type === 'folder') continue;
    const sz = item.sizeBytes || 0;
    localUsedBytes += sz;
    if (item.trashed) localTrashBytes += sz;
    if (byType[item.type] !== undefined) {
      byType[item.type] += sz;
    } else {
      byType.other += sz;
    }
  }

  const hasRemoteUsage = Boolean(remoteQuota && typeof remoteQuota.usageBytes === 'number' && remoteQuota.usageBytes >= 0 && hasValidRemoteLimit);
  const usedBytes = hasRemoteUsage ? remoteQuota!.usageBytes : localUsedBytes;
  const usageInDriveBytes =
    hasRemoteUsage && typeof remoteQuota!.usageInDriveBytes === 'number'
      ? remoteQuota!.usageInDriveBytes
      : localUsedBytes;
  const usageInDriveTrashBytes =
    hasRemoteUsage && typeof remoteQuota!.usageInDriveTrashBytes === 'number'
      ? remoteQuota!.usageInDriveTrashBytes
      : localTrashBytes;

  return {
    totalQuotaBytes,
    usedBytes,
    usageInDriveBytes,
    usageInDriveTrashBytes,
    isRemoteQuota: hasValidRemoteLimit,
    byType,
  };
}

export function createDemoDriveBundle(nowMs = Date.now()): EnrichedDriveItem[] {
  const isoAgo = (hours: number) => new Date(nowMs - hours * 3600_000).toISOString();
  const labelAgo = (hours: number) =>
    new Date(nowMs - hours * 3600_000).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

  return [
    {
      id: 'demo_drv_fld_projects',
      name: 'Projetos 2026',
      type: 'folder',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(4),
      modifiedIso: isoAgo(4),
      lastOpenedIso: isoAgo(2),
      size: 'Pasta',
      sizeBytes: 0,
      isStarred: true,
      folderColor: '#1A73E8',
      description: 'Entregas trimestrais, cronogramas e materiais do time.',
      isDemo: true,
      activityLog: [
        { id: 'demo_act_1', actor: 'Você', action: 'Criou a pasta "Projetos 2026"', timestamp: 'Hoje' },
      ],
    },
    {
      id: 'demo_drv_fld_design',
      name: 'Design & Marca',
      type: 'folder',
      parentId: 'demo_drv_fld_projects',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(10),
      modifiedIso: isoAgo(10),
      lastOpenedIso: isoAgo(6),
      size: 'Pasta',
      sizeBytes: 0,
      isStarred: false,
      folderColor: '#8E24AA',
      description: 'Identidade visual, banners e guia de estilo.',
      isDemo: true,
    },
    {
      id: 'demo_drv_fld_finance',
      name: 'Financeiro',
      type: 'folder',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(26),
      modifiedIso: isoAgo(26),
      lastOpenedIso: isoAgo(18),
      size: 'Pasta',
      sizeBytes: 0,
      isStarred: false,
      folderColor: '#0F9D58',
      description: 'Planilhas orçamentárias e contratos assinados.',
      isDemo: true,
    },
    {
      id: 'demo_drv_doc_plan',
      name: 'Planejamento Estratégico Q2',
      type: 'doc',
      mimeType: 'application/vnd.google-apps.document',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(2),
      modifiedIso: isoAgo(2),
      lastOpenedIso: isoAgo(1),
      size: '245 KB',
      sizeBytes: 250_880,
      isStarred: true,
      offlineAvailable: true,
      description: 'Metas principais, marcos de produto e prioridades do trimestre.',
      generalAccess: 'restricted',
      sharedWith: [
        { id: 'demo_perm_1', name: 'Marina Costa', email: 'marina.costa@empresa.com', role: 'editor' },
      ],
      versions: [
        { id: 'v2', date: 'Hoje · 14:20', author: 'Você', size: '245 KB' },
        { id: 'v1', date: 'Ontem · 17:05', author: 'Marina Costa', size: '210 KB' },
      ],
      activityLog: [
        { id: 'demo_act_2', actor: 'Você', action: 'Atualizou a seção de metas Q2', timestamp: 'Há 2 horas' },
        { id: 'demo_act_3', actor: 'Marina Costa', action: 'Revisou o cronograma', timestamp: 'Ontem' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_drv_slide_results',
      name: 'Apresentação de Resultados',
      type: 'slide',
      mimeType: 'application/vnd.google-apps.presentation',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(8),
      modifiedIso: isoAgo(8),
      lastOpenedIso: isoAgo(5),
      size: '3.4 MB',
      sizeBytes: 3_565_158,
      isStarred: false,
      description: 'Deck executivo mensal com métricas de crescimento e retenção.',
      generalAccess: 'anyone_with_link',
      generalRole: 'viewer',
      versions: [
        { id: 'v1', date: labelAgo(8), author: 'Você', size: '3.4 MB' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_drv_sheet_budget',
      name: 'Orçamento Anual 2026',
      type: 'sheet',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      parentId: 'demo_drv_fld_finance',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(14),
      modifiedIso: isoAgo(14),
      lastOpenedIso: isoAgo(9),
      size: '612 KB',
      sizeBytes: 626_688,
      isStarred: true,
      offlineAvailable: true,
      description: 'Fluxo de caixa previsto, custos operacionais e metas por equipe.',
      isDemo: true,
    },
    {
      id: 'demo_drv_pdf_contract',
      name: 'Contrato Fornecedor 2026.pdf',
      type: 'pdf',
      mimeType: 'application/pdf',
      parentId: 'demo_drv_fld_finance',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(48),
      modifiedIso: isoAgo(48),
      lastOpenedIso: isoAgo(30),
      size: '1.8 MB',
      sizeBytes: 1_887_436,
      isStarred: false,
      description: 'Via assinada do contrato anual de infraestrutura.',
      isDemo: true,
    },
    {
      id: 'demo_drv_doc_brand',
      name: 'Briefing Identidade Visual',
      type: 'doc',
      mimeType: 'application/vnd.google-apps.document',
      parentId: 'demo_drv_fld_design',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(16),
      modifiedIso: isoAgo(16),
      lastOpenedIso: isoAgo(12),
      size: '420 KB',
      sizeBytes: 430_080,
      isStarred: false,
      description: 'Diretrizes de tipografia, paleta de cores e componentes.',
      isDemo: true,
    },
    {
      id: 'demo_drv_img_banner',
      name: 'Banner Lançamento.png',
      type: 'image',
      mimeType: 'image/png',
      parentId: 'demo_drv_fld_design',
      owner: 'eu',
      ownedByMe: true,
      date: labelAgo(32),
      modifiedIso: isoAgo(32),
      lastOpenedIso: isoAgo(22),
      size: '4.6 MB',
      sizeBytes: 4_823_449,
      isStarred: false,
      description: 'Arte principal em alta resolução para campanha de produto.',
      isDemo: true,
    },
    {
      id: 'demo_drv_shared_roadmap',
      name: 'Roadmap Produto Compartilhado',
      type: 'doc',
      mimeType: 'application/vnd.google-apps.document',
      owner: 'Marina Costa',
      ownedByMe: false,
      sharedWithMe: true,
      date: labelAgo(5),
      modifiedIso: isoAgo(5),
      lastOpenedIso: isoAgo(3),
      size: '310 KB',
      sizeBytes: 317_440,
      isStarred: false,
      description: 'Documento colaborativo compartilhado pela equipe de produto.',
      sharedWith: [
        { id: 'demo_perm_2', name: 'Marina Costa', email: 'marina.costa@empresa.com', role: 'owner' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_drv_spam_offer',
      name: 'Oferta Premiada Suspeita.pdf',
      type: 'pdf',
      mimeType: 'application/pdf',
      owner: 'Remetente desconhecido',
      ownedByMe: false,
      sharedWithMe: true,
      spam: true,
      date: labelAgo(96),
      modifiedIso: isoAgo(96),
      size: '180 KB',
      sizeBytes: 184_320,
      description: 'Arquivo sinalizado como spam.',
      isDemo: true,
    },
    {
      id: 'demo_drv_trash_old',
      name: 'Rascunho Antigo 2025',
      type: 'doc',
      mimeType: 'application/vnd.google-apps.document',
      owner: 'eu',
      ownedByMe: true,
      trashed: true,
      date: labelAgo(240),
      modifiedIso: isoAgo(240),
      size: '96 KB',
      sizeBytes: 98_304,
      description: 'Versão descartada do planejamento anterior.',
      isDemo: true,
    },
  ];
}

