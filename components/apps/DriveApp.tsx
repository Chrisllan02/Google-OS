import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Plus,
  HardDrive,
  FileText,
  Folder,
  File,
  Image as ImageIcon,
  Trash2,
  Loader2,
  Edit2,
  ExternalLink,
  CheckSquare,
  Search,
  Star,
  Users,
  Clock,
  AlertOctagon,
  Cloud,
  LayoutGrid,
  List,
  Info,
  Share2,
  Link2,
  Copy,
  Download,
  FolderInput,
  History,
  MoreVertical,
  ChevronRight,
  ChevronDown,
  Upload,
  FolderUp,
  RotateCcw,
  Eye,
  Check,
  ArrowUpDown,
  HelpCircle,
  Mail,
  Lock,
  Globe,
  WifiOff,
  Home,
  Palette,
  Menu,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  RefreshCw,
  Film,
  MessageSquare,
  Send,
  Settings,
  UserPlus,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import {
  AppOpenPayload,
  bridge,
  ContactItem,
  DashboardData,
  FileVersion,
  TaskItem,
  type ConnectedAccountRecord,
  type DriveCommentItem,
  type SharedDriveItem,
} from '../../utils/GASBridge';
import type { DriveStorageQuota } from '../../utils/googleWorkspaceApi';
import { formatShortAccountTag, normalizeAccountId, pickAccountColor } from '../../utils/accountsStore';
import { escapeHtml } from '../../utils/sanitize';
import ContextMenu, { ContextMenuItem } from '../ContextMenu';
import {
  DriveCategory,
  DriveFileTypeFilter,
  DriveOwnerFilter,
  DriveModifiedFilter,
  DriveSortField,
  DriveSortOrder,
  EnrichedDriveItem,
  DRIVE_FOLDER_COLORS,
  formatBytes,
  formatStoragePercent,
  buildFolderBreadcrumbs,
  buildFolderTreeNodes,
  filterAndSortDriveItems,
  calculateStorageBreakdown,
  getGoogleWorkspaceExportTarget,
  isDescendantFolder,
  isDriveItemOwnedByMe,
} from '../../utils/driveLogic';

interface DriveAppProps {
  onClose: () => void;
  data: DashboardData;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
  onUpdateTasks?: (tasks: TaskItem[]) => void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
}

const renderItemIcon = (item: EnrichedDriveItem, className = 'w-6 h-6') => {
  switch (item.type) {
    case 'sheet':
      return <GoogleIcons.Sheets className={className} />;
    case 'slide':
      return <GoogleIcons.Slides className={className} />;
    case 'doc':
      return <GoogleIcons.Docs className={className} />;
    case 'image':
      return <ImageIcon className={`${className} text-rose-500`} />;
    case 'video':
      return <Film className={`${className} text-violet-500`} />;
    case 'pdf':
      return <FileText className={`${className} text-red-500`} />;
    case 'folder':
      return (
        <Folder
          className={`${className} fill-current`}
          style={{ color: item.folderColor || '#5F6368' }}
        />
      );
    default:
      return <File className={`${className} text-blue-400`} />;
  }
};

const TYPE_LABEL_MAP: Record<string, string> = {
  folder: 'Pasta do Google Drive',
  doc: 'Documento do Google Docs',
  sheet: 'Planilha do Google Sheets',
  slide: 'Apresentação do Google Slides',
  pdf: 'Documento PDF',
  image: 'Imagem',
  video: 'Vídeo',
};

export default function DriveApp({
  onClose,
  data,
  onOpenApp,
  onUpdateTasks,
  showToast,
  isDarkMode = true,
}: DriveAppProps) {
  const [allItems, setAllItems] = useState<EnrichedDriveItem[]>(() => data?.files || []);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<DriveCategory>('my-drive');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [expandedSidebarFolders, setExpandedSidebarFolders] = useState<boolean>(true);
  const [viewLayout, setViewLayout] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Search, Filters & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<DriveFileTypeFilter>('all');
  const [ownerFilter, setOwnerFilter] = useState<DriveOwnerFilter>('all');
  const [modifiedFilter, setModifiedFilter] = useState<DriveModifiedFilter>('any');
  const [sortField, setSortField] = useState<DriveSortField>('name');
  const [sortOrder, setSortOrder] = useState<DriveSortOrder>('asc');

  // Menus & Drawers
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [openFilterPopover, setOpenFilterPopover] = useState<'type' | 'owner' | 'modified' | null>(null);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [showDetailsDrawer, setShowDetailsDrawer] = useState<boolean>(false);
  const [detailsTab, setDetailsTab] = useState<'details' | 'activity' | 'comments'>('details');
  const [driveAccounts, setDriveAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'drive' }),
  );
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [sharedDrives, setSharedDrives] = useState<SharedDriveItem[]>(() => bridge.getSharedDrives());
  const [quotaByAccount, setQuotaByAccount] = useState<
    Record<string, DriveStorageQuota & { accountId: string; email: string; color?: string }>
  >(() => bridge.getDriveStorageQuotaByAccount());
  const [itemComments, setItemComments] = useState<DriveCommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');

  // Modals
  const [modalMode, setModalMode] = useState<'create_folder' | 'rename' | 'create_doc' | null>(null);
  const [pendingDocType, setPendingDocType] = useState<'doc' | 'sheet' | 'slide'>('doc');
  const [modalInput, setModalInput] = useState('');
  const [modalFolderColor, setModalFolderColor] = useState('#1A73E8');
  const [modalTargetId, setModalTargetId] = useState<string | null>(null);

  const [shareItem, setShareItem] = useState<EnrichedDriveItem | null>(null);
  const [shareEmailInput, setShareEmailInput] = useState('');
  const [shareRoleInput, setShareRoleInput] = useState<'editor' | 'viewer'>('editor');
  const [contactSuggestions, setContactSuggestions] = useState<ContactItem[]>([]);

  const [moveItems, setMoveItems] = useState<EnrichedDriveItem[]>([]);
  const [moveDestFolderId, setMoveDestFolderId] = useState<string | null>(null);

  const [versionItem, setVersionItem] = useState<EnrichedDriveItem | null>(null);
  const [previewItem, setPreviewItem] = useState<EnrichedDriveItem | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showColorPickerForId, setShowColorPickerForId] = useState<string | null>(null);
  const [undoTrashBanner, setUndoTrashBanner] = useState<{ ids: string[]; label: string } | null>(null);

  // Upload & Drag-and-drop states
  const [uploadStatus, setUploadStatus] = useState<{
    state: 'uploading' | 'success' | 'error';
    fileName: string;
    progress: number;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const [remoteQuota, setRemoteQuota] = useState<DriveStorageQuota | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [openingPicker, setOpeningPicker] = useState(false);
  const [showPickerAuthModal, setShowPickerAuthModal] = useState(false);
  const [connectingPickerGoogle, setConnectingPickerGoogle] = useState(false);
  const [loadingPermissions, setLoadingPermissions] = useState(false);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const versionUploadRef = useRef<HTMLInputElement>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = (msg: string) => showToast?.(msg);

  const guard =
    <A extends unknown[]>(action: (...args: A) => Promise<void>) =>
    async (...args: A) => {
      try {
        await action(...args);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Não foi possível concluir a ação.');
        await loadDriveItems();
      }
    };

  const loadDriveItems = async () => {
    setLoading(true);
    try {
      const [items, quota] = await Promise.all([
        bridge.getAllDriveItems(),
        bridge.getDriveStorageQuota().catch(() => null),
      ]);
      setAllItems(items);
      if (quota) setRemoteQuota(quota);
      setSharedDrives(bridge.getSharedDrives());
      setQuotaByAccount(bridge.getDriveStorageQuotaByAccount());
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshDrive = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await bridge.syncDriveNow();
      setAllItems(res.items);
      if (res.quota) setRemoteQuota(res.quota);
      setSharedDrives(bridge.getSharedDrives());
      setQuotaByAccount(bridge.getDriveStorageQuotaByAccount());
      toast(
        res.syncedRemote
          ? `Google Drive atualizado (${res.items.length} itens).`
          : 'Drive local atualizado.'
      );
    } catch {
      toast('Não foi possível atualizar o Google Drive agora.');
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenGooglePicker = async () => {
    if (openingPicker) return;
    setShowNewMenu(false);
    setShowMobileSidebar(false);
    setOpeningPicker(true);
    try {
      const result = await bridge.openDrivePicker({
        multiSelect: true,
        title: 'Selecionar arquivos com Google Picker',
      });
      if (result.requiresAuth) {
        setShowPickerAuthModal(true);
        return;
      }
      if (result.cancelled) {
        return;
      }
      setAllItems(result.allItems);
      if (result.pickedItems.length > 0) {
        setCategory('my-drive');
        setCurrentFolderId(null);
        setSelectedIds(result.pickedItems.map((i) => i.id));
        toast(
          result.pickedItems.length === 1
            ? `"${result.pickedItems[0].name}" selecionado pelo Google Picker.`
            : `${result.pickedItems.length} arquivos selecionados pelo Google Picker.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível abrir o Google Picker agora.';
      toast(msg);
    } finally {
      setOpeningPicker(false);
    }
  };

  const handleConnectGoogleForPicker = async () => {
    if (connectingPickerGoogle) return;
    setConnectingPickerGoogle(true);
    try {
      await bridge.addGoogleAccount();
      setShowPickerAuthModal(false);
      await handleOpenGooglePicker();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed')) {
        toast('Não foi possível conectar sua conta Google agora.');
      }
    } finally {
      setConnectingPickerGoogle(false);
    }
  };

  useEffect(() => {
    loadDriveItems();
    const unsubscribe = bridge.subscribeConnectedAccounts(
      (nextAccounts) => setDriveAccounts(nextAccounts),
      { capability: 'drive' },
    );
    const handleResize = () => {
      if (window.innerWidth < 1280) {
        setShowDetailsDrawer(false);
      }
      if (window.innerWidth >= 768) {
        setShowMobileSidebar(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', handleResize);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Load real permissions on demand when Share modal opens (strictly read-only)
  useEffect(() => {
    if (!shareItem?.id) return;
    let cancelled = false;
    setLoadingPermissions(true);
    bridge
      .getFilePermissions(shareItem.id)
      .then(async (perms) => {
        if (cancelled) return;
        const freshAll = await bridge.getAllDriveItems();
        const refreshed = freshAll.find((i) => i.id === shareItem.id);
        setShareItem((prev) =>
          prev && prev.id === shareItem.id
            ? {
                ...prev,
                sharedWith: perms,
                generalAccess: refreshed?.generalAccess ?? prev.generalAccess,
                generalRole: refreshed?.generalRole ?? prev.generalRole,
              }
            : prev
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingPermissions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareItem?.id]);

  // Load real revisions on demand when Versions modal opens (strictly read-only)
  useEffect(() => {
    if (!versionItem?.id) return;
    let cancelled = false;
    setLoadingVersions(true);
    bridge
      .getFileVersions(versionItem.id)
      .then((versions) => {
        if (cancelled || versions.length === 0) return;
        setVersionItem((prev) =>
          prev && prev.id === versionItem.id ? { ...prev, versions } : prev
        );
      })
      .catch(() => {
        if (!cancelled) toast('Não foi possível carregar as versões.');
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [versionItem?.id]);

  // Contact autocomplete inside Share modal
  useEffect(() => {
    if (shareEmailInput.trim().length < 2) {
      setContactSuggestions([]);
      return;
    }
    bridge
      .searchContacts(shareEmailInput)
      .then(setContactSuggestions)
      .catch(() => setContactSuggestions([]));
  }, [shareEmailInput]);

  const canChangeVersions =
    Boolean(versionItem && bridge.isRemoteDriveFile(versionItem.id)) &&
    !versionItem?.mimeType?.startsWith('application/vnd.google-apps');

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItemId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const selectedItem = useMemo(
    () => (selectedItemId ? allItems.find((i) => i.id === selectedItemId) || null : null),
    [allItems, selectedItemId]
  );
  const selectedItems = useMemo(
    () => allItems.filter((i) => selectedIdSet.has(i.id)),
    [allItems, selectedIdSet]
  );

  // Sync description draft when active selection changes
  useEffect(() => {
    setDescriptionDraft(selectedItem?.description || '');
  }, [selectedItem?.id, selectedItem?.description]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const hasOverlayOpen = Boolean(
          showNewMenu ||
            showMobileSidebar ||
            contextMenu ||
            modalMode ||
            shareItem ||
            moveItems.length > 0 ||
            versionItem ||
            previewItem ||
            showShortcutsModal ||
            showColorPickerForId ||
            showPickerAuthModal
        );
        setShowNewMenu(false);
        setShowMobileSidebar(false);
        setContextMenu(null);
        setModalMode(null);
        setShareItem(null);
        setMoveItems([]);
        setVersionItem(null);
        setPreviewItem(null);
        setShowShortcutsModal(false);
        setShowColorPickerForId(null);
        setShowPickerAuthModal(false);
        if (!hasOverlayOpen) {
          setSelectedIds([]);
        }
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setViewLayout((l) => (l === 'grid' ? 'list' : 'grid'));
        return;
      }
      if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowDetailsDrawer((d) => !d);
        return;
      }

      if (selectedItems.length === 0 || modalMode) return;
      if (e.key === 'Enter' && selectedItem) {
        e.preventDefault();
        handleOpenItem(selectedItem);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const ids = selectedItems.map((i) => i.id);
        if (selectedItems.every((i) => i.trashed)) {
          handleBatchDeleteForever(ids);
        } else {
          handleTrashItems(ids);
        }
      } else if ((e.key === 'F2' || e.key.toLowerCase() === 'n') && selectedItem) {
        e.preventDefault();
        setModalTargetId(selectedItem.id);
        setModalInput(selectedItem.name);
        setModalMode('rename');
      } else if (e.key.toLowerCase() === 's' && selectedItem) {
        e.preventDefault();
        handleToggleStar(selectedItem);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedItem,
    selectedItems,
    modalMode,
    showNewMenu,
    showMobileSidebar,
    contextMenu,
    shareItem,
    moveItems.length,
    versionItem,
    previewItem,
    showShortcutsModal,
    showColorPickerForId,
    showPickerAuthModal,
  ]);

  const driveAccountPills = useMemo(() => {
    const byId = new Map<string, { id: string; email: string; color: string; count: number }>();
    for (const acc of driveAccounts) {
      const id = normalizeAccountId(acc.id || acc.email);
      if (!id) continue;
      byId.set(id, { id, email: acc.email, color: acc.color, count: 0 });
    }
    for (const item of allItems) {
      if (item.trashed || item.spam) continue;
      const email = (item.accountEmail || item.accountId || '').trim();
      const id = normalizeAccountId(item.accountId || email);
      if (!id) continue;
      const existing = byId.get(id);
      if (existing) {
        existing.count += 1;
      } else {
        byId.set(id, {
          id,
          email: email || id,
          color: pickAccountColor(email || id, driveAccounts),
          count: 1,
        });
      }
    }
    return Array.from(byId.values());
  }, [driveAccounts, allItems]);

  const resolveDriveAccountColor = (item: Pick<EnrichedDriveItem, 'accountId' | 'accountEmail'>) => {
    const id = normalizeAccountId(item.accountId || item.accountEmail || '');
    return (
      driveAccountPills.find((p) => p.id === id)?.color ||
      pickAccountColor(item.accountEmail || item.accountId || '', driveAccounts)
    );
  };

  const breadcrumbs = useMemo(
    () => buildFolderBreadcrumbs(allItems, currentFolderId),
    [allItems, currentFolderId]
  );

  const { folders, files } = useMemo(
    () =>
      filterAndSortDriveItems(allItems, {
        category,
        currentFolderId,
        accountId: selectedAccountId,
        searchQuery,
        typeFilter,
        ownerFilter,
        modifiedFilter,
        sortField,
        sortOrder,
      }),
    [allItems, category, currentFolderId, selectedAccountId, searchQuery, typeFilter, ownerFilter, modifiedFilter, sortField, sortOrder]
  );

  const visibleItemsOrdered = useMemo(() => [...folders, ...files], [folders, files]);
  const storageBreakdown = useMemo(
    () => calculateStorageBreakdown(allItems, remoteQuota),
    [allItems, remoteQuota]
  );
  const folderTreeNodes = useMemo(() => buildFolderTreeNodes(allItems), [allItems]);
  const storagePercentInfo = useMemo(
    () => formatStoragePercent(storageBreakdown.usedBytes, storageBreakdown.totalQuotaBytes),
    [storageBreakdown]
  );
  const hasActiveFilters =
    typeFilter !== 'all' ||
    ownerFilter !== 'all' ||
    modifiedFilter !== 'any' ||
    searchQuery.trim() !== '';

  const handleClearFilters = () => {
    setTypeFilter('all');
    setOwnerFilter('all');
    setModifiedFilter('any');
    setSearchQuery('');
  };

  // Selection helpers
  const handleSelectItemClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey) {
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
      return;
    }
    if (e.shiftKey && selectedIds.length > 0) {
      const anchor = selectedIds[selectedIds.length - 1];
      const orderedIds = visibleItemsOrdered.map((i) => i.id);
      const startIdx = orderedIds.indexOf(anchor);
      const endIdx = orderedIds.indexOf(id);
      if (startIdx !== -1 && endIdx !== -1) {
        const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedIds(orderedIds.slice(lo, hi + 1));
        return;
      }
    }
    setSelectedIds([id]);
  };

  const handleToggleItemCheckbox = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleHeaderSortClick = (field: DriveSortField) => {
    if (sortField === field) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder(field === 'name' ? 'asc' : 'desc');
    }
  };

  // Actions
  const handleOpenItem = (item: EnrichedDriveItem) => {
    if (item.type === 'folder') {
      setCategory('my-drive');
      setCurrentFolderId(item.id);
      setSelectedIds([]);
      setShowMobileSidebar(false);
      return;
    }
    const nowIso = new Date().toISOString();
    bridge
      .updateDriveItemMeta(item.id, { lastOpenedIso: nowIso })
      .then((ok) => {
        if (ok) setAllItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, lastOpenedIso: nowIso } : it)));
      })
      .catch(() => {});
    if (item.type === 'doc' || item.type === 'sheet' || item.type === 'slide') {
      onOpenApp?.(item.type, item);
    } else {
      setPreviewItem(item);
    }
  };

  const handleCreateFolder = guard(async () => {
    const name = modalInput.trim();
    if (!name) return;
    const folder = await bridge.createDriveFolder(
      name,
      currentFolderId,
      modalFolderColor,
      selectedAccountId !== 'all' ? selectedAccountId : undefined,
    );
    if (!folder) return;
    setModalMode(null);
    setModalInput('');
    toast(`Pasta "${name}" criada.`);
    await loadDriveItems();
  });

  const handleCreateNativeDoc = guard(async () => {
    const defaultTitle =
      pendingDocType === 'doc'
        ? 'Documento sem título'
        : pendingDocType === 'sheet'
        ? 'Planilha sem título'
        : 'Apresentação sem título';
    const name = modalInput.trim() || defaultTitle;
    const created = await bridge.createDriveDocument(
      pendingDocType,
      name,
      currentFolderId,
      selectedAccountId !== 'all' ? selectedAccountId : undefined,
    );
    if (!created) return;
    setModalMode(null);
    setModalInput('');
    await loadDriveItems();
    toast(`${TYPE_LABEL_MAP[pendingDocType]} "${name}" criado!`);
    onOpenApp?.(pendingDocType, created);
  });

  const handleRename = guard(async () => {
    const name = modalInput.trim();
    if (!name || !modalTargetId) return;
    const ok = await bridge.renameDriveItem(modalTargetId, name);
    if (!ok) return;
    setModalMode(null);
    setModalInput('');
    setModalTargetId(null);
    toast(`Renomeado para "${name}".`);
    await loadDriveItems();
  });

  const handleToggleStar = guard(async (item: EnrichedDriveItem) => {
    const nextStarred = !item.isStarred;
    const ok = await bridge.setStarredDriveItem(item.id, nextStarred);
    if (!ok) return;
    toast(nextStarred ? `"${item.name}" adicionado a Com estrela.` : `Estrela removida de "${item.name}".`);
    await loadDriveItems();
    if (previewItem?.id === item.id) {
      setPreviewItem({ ...previewItem, isStarred: nextStarred });
    }
  });

  const handleBatchStar = guard(async (itemsToStar: EnrichedDriveItem[]) => {
    const shouldStar = itemsToStar.some((i) => !i.isStarred);
    let updatedCount = 0;
    for (const it of itemsToStar) {
      const ok = await bridge.setStarredDriveItem(it.id, shouldStar);
      if (ok) updatedCount += 1;
    }
    if (updatedCount === 0) return;
    toast(
      shouldStar
        ? `${updatedCount === 1 ? '1 item adicionado' : `${updatedCount} itens adicionados`} a Com estrela.`
        : `Estrela removida de ${updatedCount === 1 ? '1 item' : `${updatedCount} itens`}.`
    );
    await loadDriveItems();
  });

  const handleDuplicate = guard(async (item: EnrichedDriveItem) => {
    const copy = await bridge.duplicateDriveItem(item.id);
    if (copy) {
      toast(`Cópia criada: "${copy.name}".`);
      await loadDriveItems();
      setSelectedIds([copy.id]);
    }
  });

  const handleTrashItems = guard(async (ids: string[]) => {
    if (ids.length === 0) return;
    const trashedIds: string[] = [];
    for (const id of ids) {
      const ok = await bridge.trashDriveItem(id);
      if (ok) trashedIds.push(id);
    }
    if (trashedIds.length === 0) return;
    const label = trashedIds.length === 1 ? 'Item movido para a lixeira.' : `${trashedIds.length} itens movidos para a lixeira.`;
    setSelectedIds((prev) => prev.filter((id) => !trashedIds.includes(id)));
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoTrashBanner({ ids: trashedIds, label });
    undoTimerRef.current = setTimeout(() => setUndoTrashBanner(null), 6000);
    await loadDriveItems();
  });

  const handleUndoTrash = guard(async () => {
    if (!undoTrashBanner) return;
    const { ids } = undoTrashBanner;
    setUndoTrashBanner(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    let count = 0;
    for (const id of ids) {
      if (await bridge.restoreDriveItem(id)) count += 1;
    }
    if (count === 0) return;
    toast(count === 1 ? 'Item restaurado da lixeira.' : `${count} itens restaurados da lixeira.`);
    await loadDriveItems();
  });

  const handleBatchRestore = guard(async (ids: string[]) => {
    const done: string[] = [];
    for (const id of ids) {
      if (await bridge.restoreDriveItem(id)) done.push(id);
    }
    if (done.length === 0) return;
    setSelectedIds((prev) => prev.filter((id) => !done.includes(id)));
    toast(done.length === 1 ? 'Item restaurado.' : `${done.length} itens restaurados.`);
    await loadDriveItems();
  });

  const handleBatchDeleteForever = guard(async (ids: string[]) => {
    const done: string[] = [];
    for (const id of ids) {
      if (await bridge.deleteDriveItemForever(id)) done.push(id);
    }
    if (done.length === 0) return;
    setSelectedIds((prev) => prev.filter((id) => !done.includes(id)));
    toast(done.length === 1 ? 'Item excluído definitivamente.' : `${done.length} itens excluídos definitivamente.`);
    await loadDriveItems();
  });

  const handleReportSpam = guard(async (ids: string[]) => {
    const done: string[] = [];
    for (const id of ids) {
      if (await bridge.setSpamDriveItem(id, true)) done.push(id);
    }
    if (done.length === 0) return;
    setSelectedIds((prev) => prev.filter((id) => !done.includes(id)));
    toast(done.length === 1 ? 'Item movido para Spam.' : `${done.length} itens movidos para Spam.`);
    await loadDriveItems();
  });

  const handleNotSpam = guard(async (ids: string[]) => {
    const done: string[] = [];
    for (const id of ids) {
      if (await bridge.setSpamDriveItem(id, false)) done.push(id);
    }
    if (done.length === 0) return;
    setSelectedIds((prev) => prev.filter((id) => !done.includes(id)));
    toast(done.length === 1 ? 'Item removido de Spam.' : `${done.length} itens removidos de Spam.`);
    await loadDriveItems();
  });

  const handleEmptyTrash = guard(async () => {
    const ok = await bridge.emptyTrash();
    if (!ok) return;
    toast('Lixeira esvaziada com sucesso.');
    setSelectedIds([]);
    await loadDriveItems();
  });

  const handleChangeFolderColor = guard(async (folderId: string, hex: string) => {
    const ok = await bridge.updateDriveItemMeta(folderId, { folderColor: hex });
    if (!ok) return;
    setShowColorPickerForId(null);
    toast('Cor da pasta atualizada.');
    await loadDriveItems();
  });

  const handleToggleOffline = guard(async (item: EnrichedDriveItem) => {
    const nextOffline = !item.offlineAvailable;
    const ok = await bridge.updateDriveItemMeta(item.id, { offlineAvailable: nextOffline });
    if (!ok) return;
    toast(nextOffline ? `"${item.name}" disponível offline.` : `Acesso offline desativado para "${item.name}".`);
    await loadDriveItems();
  });

  const handleCommitDescription = guard(async (item: EnrichedDriveItem, desc: string) => {
    if ((item.description || '') === desc) return;
    const ok = await bridge.updateDriveItemMeta(item.id, { description: desc });
    if (!ok) return;
    setAllItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, description: desc } : it)));
    toast('Descrição salva.');
  });

  const handleCopyShareLink = async (item: EnrichedDriveItem) => {
    let link = '';
    try {
      link = await bridge.getDriveShareLink(item.id);
      await navigator.clipboard.writeText(link);
    } catch {
      toast(link ? `Não foi possível copiar. O link é ${link}` : 'Não foi possível gerar o link.');
      return;
    }
    toast(`Link copiado: ${link}`);
  };

  const handleDownloadItem = async (item: EnrichedDriveItem) => {
    if (item.thumbnail && item.thumbnail.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = item.thumbnail;
      a.download = item.name.includes('.') ? item.name : `${item.name}.png`;
      a.click();
      toast(`Download de "${item.name}" iniciado.`);
      return;
    }

    try {
      const dl = await bridge.downloadDriveFile(item);
      if (!dl.success || !dl.blob) {
        toast(dl.message || `Não foi possível baixar "${item.name}".`);
        return;
      }
      let filename = dl.filename;
      if (!filename.includes('.') && dl.blob.type.startsWith('text/plain')) {
        filename += /<[a-z][\s\S]*>/i.test(await dl.blob.text()) ? '.html' : '.txt';
      }
      const url = URL.createObjectURL(dl.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      const expTarget = getGoogleWorkspaceExportTarget(item.mimeType || item.type);
      toast(
        expTarget
          ? `Exportação (${expTarget.label}) de "${filename}" iniciada.`
          : `Download de "${filename}" iniciado.`,
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : `Não foi possível baixar "${item.name}".`);
    }
  };

  const handleLoadCommentsForItem = async (item: EnrichedDriveItem | null) => {
    if (!item || item.type === 'folder') {
      setItemComments([]);
      return;
    }
    setLoadingComments(true);
    try {
      const list = await bridge.getDriveComments(item.id, item.accountId);
      setItemComments(list);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleAddCommentForSelected = async (targetItem: EnrichedDriveItem) => {
    const clean = commentDraft.trim();
    if (!clean || submittingComment) return;
    setSubmittingComment(true);
    try {
      const created = await bridge.addDriveComment(targetItem.id, clean, targetItem.accountId);
      const commentRecord: DriveCommentItem = created || {
        id: `local_cmt_${Date.now()}`,
        authorName: data?.user?.name || 'Você',
        content: clean,
        createdTime: new Date().toISOString(),
      };
      setItemComments((prev) => [...prev, commentRecord]);
      setCommentDraft('');
      toast('Comentário adicionado.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível enviar o comentário.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const MAX_DRIVE_UPLOAD_BYTES = 10 * 1024 * 1024;

  const handleFileUpload = async (file: File) => {
    const safeFileName = (file.name || 'arquivo')
      .replace(/[/\\:*?"<>|\u0000-\u001F]+/g, '_')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 180) || 'arquivo';

    if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
      toast(`"${safeFileName}" excede o limite de 10 MB para upload local.`);
      return;
    }

    setUploadStatus({ state: 'uploading', fileName: safeFileName, progress: 35 });
    try {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const resultStr = (ev.target?.result as string) || '';
          const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : '';
          const uploaded = await bridge.uploadFileToDrive(
            base64,
            safeFileName,
            file.type,
            currentFolderId,
            selectedAccountId !== 'all' ? selectedAccountId : undefined,
          );
          if (!uploaded) {
            setUploadStatus(null);
            return;
          }
          setUploadStatus({ state: 'success', fileName: safeFileName, progress: 100 });
          toast(`Upload concluído: "${safeFileName}"`);
          await loadDriveItems();
        } catch (err) {
          setUploadStatus({ state: 'error', fileName: safeFileName, progress: 0 });
          toast(err instanceof Error ? err.message : `Falha ao enviar "${safeFileName}".`);
        } finally {
          setTimeout(() => setUploadStatus(null), 2500);
        }
      };
      reader.onerror = () => {
        setUploadStatus({ state: 'error', fileName: safeFileName, progress: 0 });
        toast(`Não foi possível ler "${safeFileName}".`);
        setTimeout(() => setUploadStatus(null), 2500);
      };
      reader.onabort = () => {
        setUploadStatus(null);
      };
      reader.readAsDataURL(file);
    } catch {
      setUploadStatus({ state: 'error', fileName: safeFileName, progress: 0 });
      setTimeout(() => setUploadStatus(null), 2500);
    }
  };

  const refreshVersions = async (id: string) => {
    await loadDriveItems();
    const versions = await bridge.getFileVersions(id);
    setVersionItem((prev) => (prev && prev.id === id && versions.length > 0 ? { ...prev, versions } : prev));
  };

  const handleUploadNewVersion = guard(async (file: File) => {
    if (!versionItem) return;
    if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
      toast(`"${file.name}" excede o limite de 10 MB.`);
      return;
    }
    const ok = await bridge.uploadDriveFileVersion(versionItem.id, file);
    if (!ok) return;
    toast(`Nova versão de "${versionItem.name}" enviada.`);
    await refreshVersions(versionItem.id);
  });

  const handleRestoreVersion = guard(async (ver: FileVersion) => {
    if (!versionItem) return;
    const ok = await bridge.restoreDriveFileVersion(versionItem.id, ver.id);
    if (!ok) return;
    toast(`Versão de ${ver.date} restaurada.`);
    await refreshVersions(versionItem.id);
  });

  const handleCreateTaskFromFile = guard(async (item: EnrichedDriveItem) => {
    const sourceType =
      item.type === 'sheet' || item.type === 'slide' || item.type === 'doc'
        ? item.type
        : 'doc';
    const res = await bridge.createTask(
      `Revisar: ${item.name}`,
      `Arquivo do Google Drive (${item.owner})`,
      'default',
      new Date().toISOString(),
      undefined,
      {
        linkedSource: {
          type: sourceType,
          id: item.id,
          label: item.name,
        },
      }
    );
    if (res.success) {
      const allTasks = await bridge.getTasks('all');
      onUpdateTasks?.(allTasks);
      toast(`Tarefa vinculada a "${item.name}" criada no Google Tarefas!`);
    }
  });

  const handleAddCollaborator = guard(async (emailToInvite?: string) => {
    const email = (emailToInvite || shareEmailInput).trim();
    if (!email || !shareItem) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast('Informe um endereço de e-mail válido.');
      return;
    }
    const ok = await bridge.addDrivePermission(shareItem.id, email, shareRoleInput);
    if (!ok) return;
    setShareEmailInput('');
    setContactSuggestions([]);
    await loadDriveItems();
    const updated = (await bridge.getAllDriveItems()).find((i) => i.id === shareItem.id) || null;
    setShareItem(updated);
    toast(`Acesso concedido para ${email}.`);
  });

  const handleChangeCollaboratorRole = guard(async (email: string, nextRole: 'editor' | 'viewer') => {
    if (!shareItem) return;
    const ok = await bridge.addDrivePermission(shareItem.id, email, nextRole);
    if (!ok) return;
    await loadDriveItems();
    const updated = (await bridge.getAllDriveItems()).find((i) => i.id === shareItem.id) || null;
    setShareItem(updated);
    toast(`Permissão de ${email} atualizada para ${nextRole === 'editor' ? 'Editor' : 'Leitor'}.`);
  });

  const handleRemoveCollaborator = guard(async (email: string) => {
    if (!shareItem) return;
    const ok = await bridge.removeDrivePermission(shareItem.id, email);
    if (!ok) return;
    await loadDriveItems();
    const updated = (await bridge.getAllDriveItems()).find((i) => i.id === shareItem.id) || null;
    setShareItem(updated);
    toast(`Acesso removido de ${email}.`);
  });

  const handleMoveConfirm = guard(async () => {
    if (moveItems.length === 0) return;
    for (const item of moveItems) {
      if (item.type === 'folder' && isDescendantFolder(allItems, item.id, moveDestFolderId)) {
        toast('Não é possível mover uma pasta para dentro dela mesma ou de uma subpasta.');
        return;
      }
    }
    let movedCount = 0;
    for (const item of moveItems) {
      const ok = await bridge.moveDriveItem(item.id, moveDestFolderId);
      if (ok) movedCount += 1;
    }
    if (movedCount === 0) return;
    const label =
      movedCount === 1 && moveItems.length === 1
        ? `"${moveItems[0].name}" movido com sucesso.`
        : `${movedCount === 1 ? '1 item movido' : `${movedCount} itens movidos`} com sucesso.`;
    setMoveItems([]);
    await loadDriveItems();
    toast(label);
  });

  const handleContextMenu = (e: React.MouseEvent, item: EnrichedDriveItem) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedIdSet.has(item.id)) {
      setSelectedIds([item.id]);
    }
    setContextMenu(null);

    const menuItems: ContextMenuItem[] = item.trashed
      ? [
          {
            label: 'Restaurar da lixeira',
            icon: <RotateCcw size={14} />,
            action: () => handleBatchRestore([item.id]),
          },
          {
            label: 'Excluir definitivamente',
            icon: <Trash2 size={14} />,
            isDestructive: true,
            action: () => handleBatchDeleteForever([item.id]),
          },
        ]
      : item.spam
      ? [
          {
            label: 'Não é spam',
            icon: <ShieldCheck size={14} />,
            action: () => handleNotSpam([item.id]),
          },
          {
            label: 'Excluir definitivamente',
            icon: <Trash2 size={14} />,
            isDestructive: true,
            action: () => handleBatchDeleteForever([item.id]),
          },
        ]
      : [
          { label: 'Abrir / Visualizar', icon: <ExternalLink size={14} />, action: () => handleOpenItem(item) },
          { label: 'Compartilhar', icon: <Share2 size={14} />, action: () => setShareItem(item) },
          { label: 'Copiar link', icon: <Link2 size={14} />, action: () => handleCopyShareLink(item) },
          { isSeparator: true, label: '', action: () => {} },
          {
            label: item.isStarred ? 'Remover de Com estrela' : 'Adicionar a Com estrela',
            icon: <Star size={14} />,
            action: () => handleToggleStar(item),
          },
          {
            label: 'Mover para...',
            icon: <FolderInput size={14} />,
            action: () => {
              setMoveItems([item]);
              setMoveDestFolderId(item.parentId || null);
            },
          },
          {
            label: 'Renomear',
            icon: <Edit2 size={14} />,
            action: () => {
              setModalTargetId(item.id);
              setModalInput(item.name);
              setModalMode('rename');
            },
          },
          ...(item.type === 'folder'
            ? [
                {
                  label: 'Alterar cor da pasta',
                  icon: <Palette size={14} />,
                  action: () => setShowColorPickerForId(item.id),
                },
              ]
            : [
                {
                  label: item.offlineAvailable ? 'Desativar acesso offline' : 'Tornar disponível offline',
                  icon: <WifiOff size={14} />,
                  action: () => handleToggleOffline(item),
                },
                { label: 'Fazer uma cópia', icon: <Copy size={14} />, action: () => handleDuplicate(item) },
                { label: 'Gerenciar versões', icon: <History size={14} />, action: () => setVersionItem(item) },
                { label: 'Fazer download', icon: <Download size={14} />, action: () => handleDownloadItem(item) },
              ]),
          {
            label: 'Adicionar às Tarefas',
            icon: <CheckSquare size={14} />,
            action: () => handleCreateTaskFromFile(item),
          },
          { isSeparator: true, label: '', action: () => {} },
          {
            label: 'Denunciar spam',
            icon: <AlertOctagon size={14} />,
            action: () => handleReportSpam([item.id]),
          },
          {
            label: 'Mover para a lixeira',
            icon: <Trash2 size={14} />,
            isDestructive: true,
            action: () => handleTrashItems([item.id]),
          },
        ];

    setTimeout(() => setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems }), 30);
  };

  // Drag & Drop handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('text/plain', id);
    setDraggingItemId(id);
  };
  const handleItemDropOnFolder = guard(async (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    if (!draggingItemId || draggingItemId === targetFolderId) return;
    const dragged = allItems.find((i) => i.id === draggingItemId);
    if (dragged?.type === 'folder' && isDescendantFolder(allItems, dragged.id, targetFolderId)) {
      setDraggingItemId(null);
      toast('Não é possível mover uma pasta para dentro dela mesma ou de uma subpasta.');
      return;
    }
    const moved = await bridge.moveDriveItem(draggingItemId, targetFolderId);
    setDraggingItemId(null);
    if (moved) {
      toast('Item movido com sucesso!');
      await loadDriveItems();
    }
  });

  // Theme tokens (Apple Finder neutral hierarchy)
  const bgMain = isDarkMode ? 'bg-[#121318] text-[#F5F5F7]' : 'bg-[#F5F5F7] text-[#1D1D1F]';
  const bgSidebar = isDarkMode ? 'bg-[#17181E] border-white/[0.08]' : 'bg-[#ECEEF2]/80 border-black/[0.07]';
  const bgDrawerOverlay = isDarkMode ? 'bg-[#17181E] border-white/[0.08]' : 'bg-[#F4F6FA] border-black/[0.08]';
  const borderSubtle = isDarkMode ? 'border-white/[0.08]' : 'border-black/[0.07]';
  const textMuted = isDarkMode ? 'text-white/55' : 'text-[#6E6E73]';
  const hoverItem = isDarkMode ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.045]';
  const cardSurface = isDarkMode ? 'bg-[#1C1D24] border-white/[0.10]' : 'bg-white border-black/[0.07]';

  const navItems: Array<{ id: DriveCategory; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Página inicial', icon: <Home size={16} /> },
    { id: 'my-drive', label: 'Meu Drive', icon: <HardDrive size={16} /> },
    { id: 'shared', label: 'Compartilhados comigo', icon: <Users size={16} /> },
    { id: 'recent', label: 'Recentes', icon: <Clock size={16} /> },
    { id: 'starred', label: 'Com estrela', icon: <Star size={16} /> },
    { id: 'spam', label: 'Spam', icon: <AlertOctagon size={16} /> },
    { id: 'trash', label: 'Lixeira', icon: <Trash2 size={16} /> },
    { id: 'storage', label: 'Armazenamento', icon: <Cloud size={16} /> },
  ];

  const renderSidebarContent = () => (
    <>
      <div className="space-y-4">
        {/* + Novo Button + Dropdown */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            data-testid="drive-new-btn"
            onClick={() => setShowNewMenu((v) => !v)}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold text-xs shadow-sm transition-all min-h-[38px]"
          >
            <Plus size={16} />
            <span>Novo</span>
          </button>

          {showNewMenu && (
            <div
              data-testid="drive-new-menu"
              className={`absolute left-0 right-0 mt-2 rounded-2xl border ${cardSurface} shadow-2xl p-1.5 z-50 space-y-1 text-xs`}
            >
              <button
                data-testid="drive-new-folder-btn"
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  setModalInput('');
                  setModalFolderColor('#1A73E8');
                  setModalMode('create_folder');
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <Folder size={15} className="text-blue-400" />
                <span>Nova pasta</span>
              </button>
              <button
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  fileInputRef.current?.click();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <Upload size={15} className={textMuted} />
                <span>Upload de arquivo</span>
              </button>
              <button
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  folderInputRef.current?.click();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <FolderUp size={15} className={textMuted} />
                <span>Upload de lote / pasta</span>
              </button>
              <button
                type="button"
                data-testid="drive-new-picker-btn"
                onClick={handleOpenGooglePicker}
                disabled={openingPicker}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left ${hoverItem} disabled:opacity-60`}
              >
                <FolderInput size={15} className="text-emerald-500 shrink-0" />
                <span>Google Picker</span>
              </button>

              <div className={`my-1 border-t ${borderSubtle}`} />

              <button
                data-testid="drive-new-doc-btn"
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  setPendingDocType('doc');
                  setModalInput('');
                  setModalMode('create_doc');
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <GoogleIcons.Docs className="w-4 h-4" />
                <span>Documentos Google</span>
              </button>
              <button
                data-testid="drive-new-sheet-btn"
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  setPendingDocType('sheet');
                  setModalInput('');
                  setModalMode('create_doc');
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <GoogleIcons.Sheets className="w-4 h-4" />
                <span>Planilhas Google</span>
              </button>
              <button
                data-testid="drive-new-slide-btn"
                onClick={() => {
                  setShowNewMenu(false);
                  setShowMobileSidebar(false);
                  setPendingDocType('slide');
                  setModalInput('');
                  setModalMode('create_doc');
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl ${hoverItem}`}
              >
                <GoogleIcons.Slides className="w-4 h-4" />
                <span>Apresentações Google</span>
              </button>
            </div>
          )}
        </div>

        {/* Category Navigation */}
        <nav aria-label="Categorias do Google Drive" className="space-y-1">
          {navItems.map((nav) => {
            const isActive = category === nav.id;
            return (
              <div key={nav.id}>
                <button
                  data-testid={`drive-nav-${nav.id}`}
                  onClick={() => {
                    setCategory(nav.id);
                    setSelectedIds([]);
                    if (nav.id !== 'my-drive') setCurrentFolderId(null);
                    setShowMobileSidebar(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-all min-h-[34px] ${
                    isActive
                      ? 'bg-[#1A73E8]/15 text-[#1A73E8] font-semibold'
                      : `${textMuted} ${hoverItem}`
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {nav.icon}
                    <span>{nav.label}</span>
                  </span>
                  {nav.id === 'my-drive' && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedSidebarFolders((v) => !v);
                      }}
                      className="p-0.5 rounded hover:bg-white/10"
                    >
                      {expandedSidebarFolders ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    </span>
                  )}
                </button>

                {/* Hierarchical Expandable Folder Tree under Meu Drive */}
                {nav.id === 'my-drive' && expandedSidebarFolders && folderTreeNodes.length > 0 && (
                  <div className="pl-3 pr-1 py-1 space-y-0.5">
                    {folderTreeNodes.map(({ folder: fld, depth }) => (
                      <button
                        key={fld.id}
                        onClick={() => {
                          setCategory('my-drive');
                          setCurrentFolderId(fld.id);
                          setSelectedIds([]);
                          setShowMobileSidebar(false);
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => handleItemDropOnFolder(e, fld.id)}
                        style={{ paddingLeft: `${10 + Math.min(depth, 4) * 14}px` }}
                        className={`w-full flex items-center gap-2 pr-2.5 py-1.5 rounded-lg text-[11px] truncate transition-colors min-h-[28px] ${
                          currentFolderId === fld.id && category === 'my-drive'
                            ? 'bg-blue-500/20 text-blue-400 font-semibold'
                            : `${textMuted} ${hoverItem}`
                        }`}
                      >
                        <Folder
                          size={13}
                          className="shrink-0 fill-current"
                          style={{ color: fld.folderColor || '#1A73E8' }}
                        />
                        <span className="truncate">{fld.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {sharedDrives.length > 0 && (
          <div className={`pt-3 border-t ${borderSubtle} space-y-1.5`}>
            <div className={`px-2 text-[11px] font-semibold ${textMuted}`}>Drives compartilhados</div>
            {sharedDrives
              .filter(
                (sd) =>
                  selectedAccountId === 'all' ||
                  normalizeAccountId(sd.accountId) === normalizeAccountId(selectedAccountId),
              )
              .map((sd) => (
                <button
                  key={sd.id}
                  type="button"
                  onClick={() => {
                    setCategory('my-drive');
                    setCurrentFolderId(sd.id);
                    setSelectedAccountId(normalizeAccountId(sd.accountId) || 'all');
                    setSelectedIds([]);
                    setShowMobileSidebar(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-full text-xs transition-colors ${
                    currentFolderId === sd.id
                      ? 'bg-[#1A73E8]/15 text-[#1A73E8] font-semibold'
                      : `${textMuted} ${hoverItem}`
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    <HardDrive size={13} className="shrink-0" style={{ color: sd.accountColor || '#1A73E8' }} />
                    <span className="truncate">{sd.name}</span>
                  </span>
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Storage Meter Widget */}
      <div className={`pt-4 border-t ${borderSubtle} space-y-2 text-xs`}>
        <div className="flex items-center justify-between">
          <span className="font-semibold flex items-center gap-1.5">
            <Cloud size={14} className="text-[#1A73E8]" />
            Armazenamento
          </span>
          <span data-testid="drive-storage-percent" className={`text-[11px] font-mono ${textMuted}`}>
            {storagePercentInfo.label}
          </span>
        </div>
        <div className={`w-full h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-white/10' : 'bg-black/10'}`}>
          <div
            className="h-full bg-gradient-to-r from-[#1A73E8] to-[#34A853] rounded-full transition-all"
            style={{ width: `${storagePercentInfo.barWidthPercent}%` }}
          />
        </div>
        <p className={`text-[11px] tabular-nums ${textMuted}`}>
          {storageBreakdown.usedBytes === 0 ? '0 B' : formatBytes(storageBreakdown.usedBytes)} de{' '}
          {formatBytes(storageBreakdown.totalQuotaBytes)} usados
        </p>
        <button
          onClick={() => {
            setCategory('storage');
            setShowMobileSidebar(false);
          }}
          className="w-full py-1.5 rounded-xl border border-[#1A73E8]/40 text-[#1A73E8] text-[11px] font-medium hover:bg-[#1A73E8]/10 transition-colors min-h-[30px]"
        >
          Gerenciar armazenamento
        </button>
      </div>
    </>
  );

  return (
    <div
      data-testid="drive-app"
      className={`flex flex-col h-full select-none relative overflow-hidden ${bgMain}`}
      onClick={() => {
        setContextMenu(null);
        setShowNewMenu(false);
        setShowColorPickerForId(null);
        setShowSettingsPopover(false);
        setOpenFilterPopover(null);
      }}
    >
      {/* Hidden file inputs (reset value after selection so re-uploading the same file works) */}
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <input
        type="file"
        ref={folderInputRef}
        className="hidden"
        multiple
        onChange={(e) => {
          const filesList = Array.from(e.target.files || []) as File[];
          filesList.forEach((f) => handleFileUpload(f));
          e.target.value = '';
        }}
      />
      <input
        type="file"
        ref={versionUploadRef}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) handleUploadNewVersion(e.target.files[0]);
          e.target.value = '';
        }}
      />

      {/* TOP HEADER BAR */}
      <header className={`min-h-16 px-3 sm:px-5 py-2.5 border-b ${borderSubtle} flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-4 shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            data-testid="drive-mobile-menu-btn"
            onClick={(e) => {
              e.stopPropagation();
              setShowMobileSidebar((v) => {
                const next = !v;
                if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
                  setShowDetailsDrawer(false);
                }
                return next;
              });
            }}
            className={`md:hidden p-2 rounded-xl border ${borderSubtle} ${hoverItem} min-h-[34px] min-w-[34px] flex items-center justify-center`}
            aria-label="Abrir menu lateral"
            title="Menu"
          >
            <Menu size={16} />
          </button>
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <GoogleIcons.Drive className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold tracking-[-0.02em] leading-none truncate">Google Drive</h1>
          </div>
        </div>

        {/* Search Input with Operator Support */}
        <div
          className={`order-3 sm:order-none w-full sm:w-auto sm:flex-1 sm:max-w-xl flex items-center gap-2 px-3.5 h-9 rounded-full border ${borderSubtle} ${
            isDarkMode ? 'bg-white/5' : 'bg-white shadow-xs'
          }`}
        >
          <Search size={14} className={`${textMuted} shrink-0`} />
          <input
            data-testid="drive-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar"
            className="bg-transparent text-xs outline-none w-full placeholder:text-gray-400 min-w-0"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="opacity-60 hover:opacity-100 p-0.5"
              aria-label="Limpar pesquisa"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Right Header Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            data-testid="drive-refresh-btn"
            onClick={handleRefreshDrive}
            disabled={syncing}
            className={`w-9 h-9 rounded-full border ${borderSubtle} ${hoverItem} transition-colors flex items-center justify-center disabled:opacity-60`}
            aria-label="Atualizar Google Drive"
            title="Atualizar Google Drive"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin text-[#1A73E8]' : ''} />
          </button>

          <div className={`flex items-center p-1 rounded-full border ${borderSubtle}`}>
            <button
              data-testid="drive-layout-list"
              onClick={() => setViewLayout('list')}
              className={`w-7 h-7 rounded-full transition-colors flex items-center justify-center ${
                viewLayout === 'list' ? 'bg-[#1A73E8] text-white' : textMuted
              }`}
              aria-label="Layout de lista"
              title="Layout de lista (Atalho: V)"
            >
              <List size={14} />
            </button>
            <button
              data-testid="drive-layout-grid"
              onClick={() => setViewLayout('grid')}
              className={`w-7 h-7 rounded-full transition-colors flex items-center justify-center ${
                viewLayout === 'grid' ? 'bg-[#1A73E8] text-white' : textMuted
              }`}
              aria-label="Layout de grade"
              title="Layout de grade (Atalho: V)"
            >
              <LayoutGrid size={14} />
            </button>
          </div>

          <button
            data-testid="drive-toggle-details-btn"
            onClick={() =>
              setShowDetailsDrawer((v) => {
                const next = !v;
                if (next) setShowMobileSidebar(false);
                return next;
              })
            }
            className={`w-9 h-9 rounded-full border ${borderSubtle} transition-colors flex items-center justify-center ${
              showDetailsDrawer ? 'bg-blue-500/15 text-blue-400 border-blue-500/40' : hoverItem
            }`}
            aria-label="Ver detalhes e atividade"
            title="Ver detalhes e atividade (Atalho: I)"
          >
            <Info size={15} />
          </button>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setShowSettingsPopover((v) => !v);
                setOpenFilterPopover(null);
              }}
              aria-label="Configurações e contas do Google Drive"
              title="Contas, Google Picker e atalhos"
              className={`w-9 h-9 rounded-full border ${borderSubtle} transition-colors flex items-center justify-center ${
                showSettingsPopover ? 'bg-[#1A73E8]/15 text-[#1A73E8] border-[#1A73E8]/40' : hoverItem
              }`}
            >
              <Settings size={15} />
            </button>

            {showSettingsPopover && (
              <div
                className={`absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border shadow-2xl z-50 p-3.5 space-y-3 ${
                  isDarkMode ? 'bg-[#1E2025] border-white/15 text-white' : 'bg-white border-gray-200 text-gray-900'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-semibold ${textMuted}`}>Contas conectadas</span>
                    <button
                      type="button"
                      onClick={async () => {
                        setShowSettingsPopover(false);
                        try {
                          await bridge.addGoogleAccount();
                          await handleRefreshDrive();
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : '';
                          if (!msg.includes('popup-closed')) toast(msg || 'Não foi possível conectar a conta.');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1A73E8] text-white hover:bg-[#1557B0] transition-colors"
                    >
                      <UserPlus size={11} />
                      <span>Conta</span>
                    </button>
                  </div>

                  <div data-testid="drive-account-pills" className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="drive-account-pill-all"
                      onClick={() => {
                        setSelectedAccountId('all');
                        setSelectedIds([]);
                        setShowSettingsPopover(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                        selectedAccountId === 'all'
                          ? isDarkMode
                            ? 'bg-blue-500/20 border-blue-400/50 text-blue-300'
                            : 'bg-[#E8F0FE] border-[#1A73E8]/35 text-[#174EA6]'
                          : `${borderSubtle} ${textMuted} ${hoverItem}`
                      }`}
                    >
                      <Users size={12} />
                      <span>Todas as contas</span>
                    </button>

                    {driveAccountPills.map((acc) => {
                      const active = selectedAccountId === acc.id;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          data-testid={`drive-account-pill-${acc.id}`}
                          onClick={() => {
                            setSelectedAccountId(active ? 'all' : acc.id);
                            setSelectedIds([]);
                            setShowSettingsPopover(false);
                          }}
                          title={`Filtrar Drive de ${acc.email}`}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            active
                              ? isDarkMode
                                ? 'bg-white/15 border-white/35 text-white'
                                : 'bg-gray-900 border-gray-900 text-white'
                              : `${borderSubtle} ${hoverItem}`
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                          <span className="truncate max-w-[140px]">{formatShortAccountTag(acc.email)}</span>
                          {acc.count > 0 && (
                            <span className="text-[10px] opacity-70 tabular-nums">{acc.count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`pt-2.5 border-t ${borderSubtle} space-y-1.5`}>
                  <button
                    type="button"
                    data-testid="drive-google-picker-btn"
                    onClick={() => {
                      setShowSettingsPopover(false);
                      void handleOpenGooglePicker();
                    }}
                    disabled={openingPicker}
                    className={`w-full px-3 py-2 rounded-full ${hoverItem} transition-colors flex items-center justify-between text-xs font-medium disabled:opacity-60`}
                  >
                    <span className="flex items-center gap-2">
                      {openingPicker ? (
                        <Loader2 size={14} className="animate-spin text-[#1A73E8]" />
                      ) : (
                        <FolderInput size={14} className="text-emerald-500 shrink-0" />
                      )}
                      <span>Google Picker</span>
                    </span>
                    <ChevronRight size={13} className="opacity-50" />
                  </button>

                  <button
                    type="button"
                    data-testid="drive-shortcuts-btn"
                    onClick={() => {
                      setShowSettingsPopover(false);
                      setShowShortcutsModal(true);
                    }}
                    className={`w-full px-3 py-2 rounded-full ${hoverItem} transition-colors flex items-center justify-between text-xs font-medium`}
                  >
                    <span className="flex items-center gap-2">
                      <HelpCircle size={14} className="opacity-70 shrink-0" />
                      <span>Atalhos de teclado</span>
                    </span>
                    <ChevronRight size={13} className="opacity-50" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={onClose}
            className={`w-9 h-9 rounded-full border ${borderSubtle} hover:bg-red-500/20 hover:text-red-400 transition-colors flex items-center justify-center`}
            aria-label="Fechar Google Drive"
            title="Fechar Google Drive"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* BODY: SIDEBAR + MAIN CONTENT + DETAILS DRAWER */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* DESKTOP LEFT SIDEBAR */}
        <aside className={`hidden md:flex w-60 lg:w-64 border-r ${bgSidebar} p-4 flex-col justify-between overflow-y-auto custom-scrollbar shrink-0`}>
          {renderSidebarContent()}
        </aside>

        {/* MOBILE SIDEBAR DRAWER OVERLAY */}
        {showMobileSidebar && (
          <div
            className="md:hidden absolute inset-0 z-40 flex bg-black/50 backdrop-blur-[1px]"
            onClick={() => setShowMobileSidebar(false)}
          >
            <aside
              data-testid="drive-mobile-sidebar"
              className={`w-64 max-w-[82vw] h-full border-r ${bgDrawerOverlay} p-4 flex flex-col justify-between overflow-y-auto custom-scrollbar shadow-2xl`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
                <span className="text-xs font-bold">Navegação</span>
                <button
                  onClick={() => setShowMobileSidebar(false)}
                  className={`p-1.5 rounded-lg ${hoverItem}`}
                  aria-label="Fechar menu lateral"
                >
                  <X size={15} />
                </button>
              </div>
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        {/* CENTER MAIN VIEWPORT */}
        <main
          className="flex-1 flex flex-col min-w-0 overflow-hidden"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              const droppedFiles = Array.from(e.dataTransfer.files);
              for (const file of droppedFiles) {
                await handleFileUpload(file);
              }
            }
          }}
        >
          {/* Active Account Dismissible Chip (Full account bar moved to Settings popover) */}
          {selectedAccountId !== 'all' && (() => {
            const activeAcc = driveAccountPills.find((a) => a.id === selectedAccountId);
            if (!activeAcc) return null;
            return (
              <div className={`px-3 sm:px-5 pt-2.5 flex items-center gap-2 shrink-0`}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccountId('all');
                    setSelectedIds([]);
                  }}
                  title={`Filtrando Drive de ${activeAcc.email} (clique para ver todas)`}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    isDarkMode
                      ? 'bg-white/10 hover:bg-white/15 border-white/20 text-white'
                      : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeAcc.color }} />
                  <span className="truncate max-w-[150px]">{formatShortAccountTag(activeAcc.email)}</span>
                  <X size={11} className="opacity-70 shrink-0" />
                </button>
              </div>
            );
          })()}

          {/* SUB-HEADER: Breadcrumbs + Pill Popover Filter Chips */}
          <div className={`px-3 sm:px-5 py-3 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2.5 shrink-0`}>
            {/* Breadcrumb Trail or Category Title */}
            <div className="flex items-center gap-1 text-sm font-semibold min-w-0 flex-wrap">
              {category === 'my-drive' ? (
                breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb.id || 'root'}>
                    {idx > 0 && <ChevronRight size={15} className={`${textMuted} shrink-0`} />}
                    <button
                      onClick={() => {
                        setCurrentFolderId(crumb.id);
                        setSelectedIds([]);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleItemDropOnFolder(e, crumb.id)}
                      className={`px-2 py-1 rounded-lg ${hoverItem} truncate max-w-[180px] sm:max-w-none ${
                        idx === breadcrumbs.length - 1 ? 'font-bold' : textMuted
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))
              ) : (
                <span className="px-2 py-1">
                  {navItems.find((n) => n.id === category)?.label || 'Google Drive'}
                </span>
              )}
            </div>

            {/* Contextual Action Toolbar when 1+ items are selected, or Filter Chips when none */}
            {selectedItems.length > 0 && selectedItem ? (
              <div
                data-testid="drive-selection-toolbar"
                className={`flex flex-wrap items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-2xl border ${cardSurface} shadow-sm text-xs max-w-full`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => setSelectedIds([])}
                  className={`p-1 rounded-lg ${hoverItem}`}
                  aria-label="Limpar seleção"
                  title="Limpar seleção (Esc)"
                >
                  <X size={13} />
                </button>
                <span className="font-semibold truncate max-w-[130px] sm:max-w-[180px] pr-2 border-r border-white/10">
                  {selectedItems.length > 1
                    ? `${selectedItems.length} selecionados`
                    : selectedItem.name}
                </span>

                {selectedItems.every((i) => i.trashed) ? (
                  <>
                    <button
                      onClick={() => handleBatchRestore(selectedItems.map((i) => i.id))}
                      className={`px-2.5 py-1 rounded-lg ${hoverItem} flex items-center gap-1 text-emerald-400 font-medium min-h-[28px]`}
                    >
                      <RotateCcw size={14} /> Restaurar
                    </button>
                    <button
                      onClick={() => handleBatchDeleteForever(selectedItems.map((i) => i.id))}
                      className={`px-2.5 py-1 rounded-lg ${hoverItem} flex items-center gap-1 text-red-400 font-medium min-h-[28px]`}
                    >
                      <Trash2 size={14} /> Excluir definitivamente
                    </button>
                  </>
                ) : selectedItems.every((i) => i.spam) ? (
                  <>
                    <button
                      data-testid="drive-not-spam-btn"
                      onClick={() => handleNotSpam(selectedItems.map((i) => i.id))}
                      className={`px-2.5 py-1 rounded-lg ${hoverItem} flex items-center gap-1 text-emerald-400 font-medium min-h-[28px]`}
                    >
                      <ShieldCheck size={14} /> Não é spam
                    </button>
                    <button
                      onClick={() => handleBatchDeleteForever(selectedItems.map((i) => i.id))}
                      className={`px-2.5 py-1 rounded-lg ${hoverItem} flex items-center gap-1 text-red-400 font-medium min-h-[28px]`}
                    >
                      <Trash2 size={14} /> Excluir definitivamente
                    </button>
                  </>
                ) : (
                  <>
                    {selectedItems.length === 1 && (
                      <button
                        data-testid="drive-toolbar-open-btn"
                        onClick={() => handleOpenItem(selectedItem)}
                        className="px-2.5 py-1 rounded-lg bg-[#1A73E8]/15 text-[#1A73E8] hover:bg-[#1A73E8]/25 flex items-center gap-1 font-semibold min-h-[28px]"
                        title="Abrir item (Enter)"
                      >
                        <ExternalLink size={13} /> Abrir
                      </button>
                    )}
                    {selectedItems.length === 1 && (
                      <>
                        <button
                          data-testid="drive-toolbar-share-btn"
                          onClick={() => setShareItem(selectedItem)}
                          className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                          aria-label="Compartilhar"
                          title="Compartilhar"
                        >
                          <Share2 size={15} />
                        </button>
                        <button
                          onClick={() => handleCopyShareLink(selectedItem)}
                          className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                          aria-label="Copiar link"
                          title="Copiar link"
                        >
                          <Link2 size={15} />
                        </button>
                      </>
                    )}
                    <button
                      onClick={() =>
                        selectedItems.length > 1
                          ? handleBatchStar(selectedItems)
                          : handleToggleStar(selectedItem)
                      }
                      className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                      aria-label={selectedItem.isStarred ? 'Remover estrela' : 'Adicionar estrela'}
                      title={selectedItem.isStarred ? 'Remover estrela' : 'Adicionar estrela'}
                    >
                      <Star
                        size={15}
                        className={selectedItem.isStarred ? 'text-amber-400 fill-amber-400' : ''}
                      />
                    </button>
                    <button
                      data-testid="drive-toolbar-move-btn"
                      onClick={() => {
                        setMoveItems(selectedItems);
                        setMoveDestFolderId(selectedItem.parentId || null);
                      }}
                      className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                      aria-label="Mover para..."
                      title="Mover para..."
                    >
                      <FolderInput size={15} />
                    </button>
                    {selectedItems.length === 1 && (
                      <>
                        <button
                          data-testid="drive-toolbar-rename-btn"
                          onClick={() => {
                            setModalTargetId(selectedItem.id);
                            setModalInput(selectedItem.name);
                            setModalMode('rename');
                          }}
                          className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                          aria-label="Renomear"
                          title="Renomear (F2)"
                        >
                          <Edit2 size={15} />
                        </button>
                        {selectedItem.type === 'folder' ? (
                          <div className="relative">
                            <button
                              onClick={() =>
                                setShowColorPickerForId((id) => (id === selectedItem.id ? null : selectedItem.id))
                              }
                              className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                              aria-label="Cor da pasta"
                              title="Cor da pasta"
                            >
                              <Palette size={15} />
                            </button>
                            {showColorPickerForId === selectedItem.id && (
                              <div
                                className={`absolute right-0 mt-2 p-2.5 rounded-2xl border ${cardSurface} shadow-xl z-40 grid grid-cols-5 gap-1.5 w-40`}
                              >
                                {DRIVE_FOLDER_COLORS.map((col) => (
                                  <button
                                    key={col.id}
                                    onClick={() => handleChangeFolderColor(selectedItem.id, col.hex)}
                                    title={col.name}
                                    aria-label={col.name}
                                    className="w-6 h-6 rounded-full flex items-center justify-center border border-white/20"
                                    style={{ backgroundColor: col.hex }}
                                  >
                                    {selectedItem.folderColor === col.hex && (
                                      <Check size={12} className="text-white" />
                                    )}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <button
                              onClick={() => handleDuplicate(selectedItem)}
                              className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                              aria-label="Fazer uma cópia"
                              title="Fazer uma cópia"
                            >
                              <Copy size={15} />
                            </button>
                            <button
                              data-testid="drive-toolbar-versions-btn"
                              onClick={() => setVersionItem(selectedItem)}
                              className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                              aria-label="Gerenciar versões"
                              title="Gerenciar versões"
                            >
                              <History size={15} />
                            </button>
                            <button
                              onClick={() => handleDownloadItem(selectedItem)}
                              className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                              aria-label="Fazer download"
                              title="Fazer download"
                            >
                              <Download size={15} />
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleCreateTaskFromFile(selectedItem)}
                          className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                          aria-label="Criar tarefa no Google Tarefas"
                          title="Criar tarefa no Google Tarefas"
                        >
                          <CheckSquare size={15} />
                        </button>
                      </>
                    )}
                    <button
                      data-testid="drive-toolbar-spam-btn"
                      onClick={() => handleReportSpam(selectedItems.map((i) => i.id))}
                      className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                      aria-label="Denunciar spam"
                      title="Denunciar spam"
                    >
                      <AlertOctagon size={15} />
                    </button>
                    <button
                      data-testid="drive-toolbar-trash-btn"
                      onClick={() => handleTrashItems(selectedItems.map((i) => i.id))}
                      className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-400 min-h-[28px] min-w-[28px] flex items-center justify-center"
                      aria-label="Mover para a lixeira"
                      title="Mover para a lixeira (Delete)"
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            ) : (
              /* Native Pill Popover Filter Chips Row */
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
                {/* Type Pill Popover */}
                <div className="relative">
                  <button
                    type="button"
                    data-testid="drive-type-filter"
                    aria-label="Filtrar por tipo"
                    onClick={() => setOpenFilterPopover((cur) => (cur === 'type' ? null : 'type'))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${borderSubtle} ${
                      typeFilter !== 'all'
                        ? isDarkMode
                          ? 'bg-blue-500/20 border-blue-400/50 text-blue-300 font-semibold'
                          : 'bg-[#E8F0FE] border-[#1A73E8]/35 text-[#174EA6] font-semibold'
                        : `${isDarkMode ? 'bg-[#20232B]' : 'bg-white'} ${hoverItem}`
                    }`}
                  >
                    <span>
                      {{
                        all: 'Tipo: Todos',
                        folder: 'Pastas',
                        doc: 'Documentos',
                        sheet: 'Planilhas',
                        slide: 'Apresentações',
                        pdf: 'PDFs',
                        image: 'Imagens',
                        video: 'Vídeos',
                      }[typeFilter] || 'Tipo'}
                    </span>
                    <ChevronDown size={12} className="opacity-65" />
                  </button>
                  {openFilterPopover === 'type' && (
                    <div
                      className={`absolute left-0 top-full mt-1.5 w-44 rounded-2xl border shadow-2xl z-40 p-1.5 space-y-0.5 ${
                        isDarkMode ? 'bg-[#20232B] border-white/15 text-white' : 'bg-white border-gray-200 text-gray-900'
                      }`}
                    >
                      {(
                        [
                          { id: 'all', label: 'Todos' },
                          { id: 'folder', label: 'Pastas' },
                          { id: 'doc', label: 'Documentos' },
                          { id: 'sheet', label: 'Planilhas' },
                          { id: 'slide', label: 'Apresentações' },
                          { id: 'pdf', label: 'PDFs' },
                          { id: 'image', label: 'Imagens' },
                          { id: 'video', label: 'Vídeos' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setTypeFilter(opt.id);
                            setOpenFilterPopover(null);
                          }}
                          className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center justify-between ${
                            typeFilter === opt.id
                              ? 'bg-[#1A73E8]/15 text-[#1A73E8] font-semibold'
                              : hoverItem
                          }`}
                        >
                          <span>{opt.label}</span>
                          {typeFilter === opt.id && <Check size={12} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Owner Pill Popover */}
                <div className="relative">
                  <button
                    type="button"
                    data-testid="drive-owner-filter"
                    aria-label="Filtrar por proprietário"
                    onClick={() => setOpenFilterPopover((cur) => (cur === 'owner' ? null : 'owner'))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${borderSubtle} ${
                      ownerFilter !== 'all'
                        ? isDarkMode
                          ? 'bg-blue-500/20 border-blue-400/50 text-blue-300 font-semibold'
                          : 'bg-[#E8F0FE] border-[#1A73E8]/35 text-[#174EA6] font-semibold'
                        : `${isDarkMode ? 'bg-[#20232B]' : 'bg-white'} ${hoverItem}`
                    }`}
                  >
                    <span>
                      {{
                        all: 'Pessoas: Todos',
                        me: 'Minha propriedade',
                        others: 'Compartilhados',
                      }[ownerFilter] || 'Pessoas'}
                    </span>
                    <ChevronDown size={12} className="opacity-65" />
                  </button>
                  {openFilterPopover === 'owner' && (
                    <div
                      className={`absolute left-0 top-full mt-1.5 w-48 rounded-2xl border shadow-2xl z-40 p-1.5 space-y-0.5 ${
                        isDarkMode ? 'bg-[#20232B] border-white/15 text-white' : 'bg-white border-gray-200 text-gray-900'
                      }`}
                    >
                      {(
                        [
                          { id: 'all', label: 'Todos' },
                          { id: 'me', label: 'De minha propriedade' },
                          { id: 'others', label: 'Compartilhados comigo' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setOwnerFilter(opt.id);
                            setOpenFilterPopover(null);
                          }}
                          className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center justify-between ${
                            ownerFilter === opt.id
                              ? 'bg-[#1A73E8]/15 text-[#1A73E8] font-semibold'
                              : hoverItem
                          }`}
                        >
                          <span>{opt.label}</span>
                          {ownerFilter === opt.id && <Check size={12} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Modified Pill Popover */}
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Filtrar por data de modificação"
                    onClick={() => setOpenFilterPopover((cur) => (cur === 'modified' ? null : 'modified'))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${borderSubtle} ${
                      modifiedFilter !== 'any'
                        ? isDarkMode
                          ? 'bg-blue-500/20 border-blue-400/50 text-blue-300 font-semibold'
                          : 'bg-[#E8F0FE] border-[#1A73E8]/35 text-[#174EA6] font-semibold'
                        : `${isDarkMode ? 'bg-[#20232B]' : 'bg-white'} ${hoverItem}`
                    }`}
                  >
                    <span>
                      {{
                        any: 'Modificado: Qualquer data',
                        today: 'Hoje',
                        week: 'Últimos 7 dias',
                        month: 'Últimos 30 dias',
                      }[modifiedFilter] || 'Modificado'}
                    </span>
                    <ChevronDown size={12} className="opacity-65" />
                  </button>
                  {openFilterPopover === 'modified' && (
                    <div
                      className={`absolute left-0 top-full mt-1.5 w-44 rounded-2xl border shadow-2xl z-40 p-1.5 space-y-0.5 ${
                        isDarkMode ? 'bg-[#20232B] border-white/15 text-white' : 'bg-white border-gray-200 text-gray-900'
                      }`}
                    >
                      {(
                        [
                          { id: 'any', label: 'Qualquer data' },
                          { id: 'today', label: 'Hoje' },
                          { id: 'week', label: 'Últimos 7 dias' },
                          { id: 'month', label: 'Últimos 30 dias' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setModifiedFilter(opt.id);
                            setOpenFilterPopover(null);
                          }}
                          className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center justify-between ${
                            modifiedFilter === opt.id
                              ? 'bg-[#1A73E8]/15 text-[#1A73E8] font-semibold'
                              : hoverItem
                          }`}
                        >
                          <span>{opt.label}</span>
                          {modifiedFilter === opt.id && <Check size={12} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`inline-flex items-center rounded-full border ${borderSubtle} overflow-hidden`}>
                  <button
                    data-testid="drive-sort-field-btn"
                    onClick={() => {
                      if (sortField === 'name') setSortField('date');
                      else if (sortField === 'date') setSortField('size');
                      else setSortField('name');
                    }}
                    className={`px-3 py-1.5 ${hoverItem} flex items-center gap-1 min-h-[30px]`}
                    title="Alternar critério de ordenação"
                  >
                    <ArrowUpDown size={13} />
                    <span>
                      Ordenar:{' '}
                      {sortField === 'name' ? 'Nome' : sortField === 'date' ? 'Modificação' : 'Tamanho'}
                    </span>
                  </button>
                  <button
                    data-testid="drive-sort-order-btn"
                    onClick={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                    className={`px-2.5 py-1.5 border-l ${borderSubtle} ${hoverItem} min-h-[30px] flex items-center justify-center`}
                    aria-label={sortOrder === 'asc' ? 'Ordem crescente' : 'Ordem decrescente'}
                    title={sortOrder === 'asc' ? 'Ordem crescente (A-Z / Mais antigo)' : 'Ordem decrescente (Z-A / Mais recente)'}
                  >
                    {sortOrder === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                  </button>
                </div>

                {hasActiveFilters && (
                  <button
                    data-testid="drive-clear-filters-btn"
                    onClick={handleClearFilters}
                    className="px-3 py-1.5 rounded-full bg-blue-500/15 text-[#1A73E8] hover:bg-blue-500/25 font-medium min-h-[30px] flex items-center gap-1"
                  >
                    <X size={12} /> Limpar filtros
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Trash Banner */}
          {category === 'trash' && (folders.length > 0 || files.length > 0) && (
            <div className="mx-3 sm:mx-5 mt-4 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>Os itens na lixeira podem ser restaurados ou excluídos permanentemente.</span>
              <button
                data-testid="drive-empty-trash-btn"
                onClick={handleEmptyTrash}
                className="px-3 py-1.5 rounded-xl bg-red-500/20 text-red-400 hover:bg-red-500/30 font-semibold transition-colors min-h-[30px]"
              >
                Esvaziar lixeira
              </button>
            </div>
          )}

          {/* Spam Banner */}
          {category === 'spam' && (folders.length > 0 || files.length > 0) && (
            <div className="mx-3 sm:mx-5 mt-4 p-3 rounded-2xl bg-red-500/10 border border-red-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>Arquivos marcados como spam ficam isolados do Meu Drive. Selecione para marcar como "Não é spam" ou excluir.</span>
            </div>
          )}

          {/* Storage Breakdown Banner */}
          {category === 'storage' && (
            <div className={`mx-3 sm:mx-5 mt-4 p-4 rounded-2xl border ${cardSurface} space-y-3`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">Uso detalhado do armazenamento</h3>
                  <p className={`text-xs ${textMuted}`}>
                    Total utilizado no armazenamento:{' '}
                    {storageBreakdown.usedBytes === 0 ? '0 B' : formatBytes(storageBreakdown.usedBytes)} de{' '}
                    {formatBytes(storageBreakdown.totalQuotaBytes)} ({storagePercentInfo.label})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Docs:{' '}
                    {formatBytes(storageBreakdown.byType.doc)}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Sheets:{' '}
                    {formatBytes(storageBreakdown.byType.sheet)}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Slides:{' '}
                    {formatBytes(storageBreakdown.byType.slide)}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500" /> PDFs & Mídia:{' '}
                    {formatBytes(storageBreakdown.byType.pdf + storageBreakdown.byType.image + storageBreakdown.byType.other)}
                  </span>
                </div>
              </div>
              {Object.keys(quotaByAccount).length > 1 && (
                <div className={`pt-3 border-t ${borderSubtle} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2`}>
                  {Object.values(quotaByAccount).map((qItem) => {
                    const pct = formatStoragePercent(qItem.usageBytes, qItem.limitBytes);
                    return (
                      <div
                        key={qItem.accountId}
                        className={`p-2.5 rounded-xl border ${borderSubtle} space-y-1.5 text-xs`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium truncate">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: qItem.color || '#1A73E8' }}
                            />
                            <span className="truncate">{qItem.email}</span>
                          </span>
                          <span className={`text-[11px] font-mono ${textMuted}`}>{pct.label}</span>
                        </div>
                        <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-white/10' : 'bg-black/10'}`}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct.barWidthPercent}%`, backgroundColor: qItem.color || '#1A73E8' }}
                          />
                        </div>
                        <div className={`text-[10px] ${textMuted}`}>
                          {formatBytes(qItem.usageBytes)} de {formatBytes(qItem.limitBytes)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* FILE & FOLDER CONTENT AREA */}
          <div
            className={`flex-1 overflow-y-auto p-3 sm:p-5 custom-scrollbar relative ${
              isDragOver && !dragOverFolderId ? 'bg-blue-500/10' : ''
            }`}
            onClick={() => setSelectedIds([])}
          >
            {loading ? (
              <div className="h-full flex items-center justify-center">
                <Loader2 size={28} className="animate-spin text-[#1A73E8]" />
              </div>
            ) : folders.length === 0 && files.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-16">
                <div className="w-16 h-16 rounded-3xl bg-blue-500/10 flex items-center justify-center mb-3 text-blue-400">
                  <HardDrive size={30} />
                </div>
                <h3 className="text-sm font-semibold">Nenhum arquivo ou pasta encontrado</h3>
                <p className={`text-xs ${textMuted} mt-1 max-w-xs`}>
                  Clique em &quot;+ Novo&quot; ou arraste arquivos para cá para fazer upload.
                </p>
              </div>
            ) : viewLayout === 'grid' ? (
              /* GRID LAYOUT */
              <div className="space-y-6">
                {folders.length > 0 && (
                  <section>
                    <h4 className={`text-xs font-semibold mb-3 ${textMuted}`}>
                      Pastas ({folders.length})
                    </h4>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 ${showDetailsDrawer ? 'xl:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-4'} gap-3`}>
                      {folders.map((fld) => {
                        const isSelected = selectedIdSet.has(fld.id);
                        const isDropTarget = dragOverFolderId === fld.id;
                        return (
                          <div
                            key={fld.id}
                            data-testid={`drive-folder-card-${fld.id}`}
                            draggable
                            onDragStart={(e) => handleDragStart(e, fld.id)}
                            onDragEnd={() => setDraggingItemId(null)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragOverFolderId(fld.id);
                            }}
                            onDragLeave={() => setDragOverFolderId(null)}
                            onDrop={(e) => handleItemDropOnFolder(e, fld.id)}
                            onClick={(e) => handleSelectItemClick(e, fld.id)}
                            onDoubleClick={() => handleOpenItem(fld)}
                            onContextMenu={(e) => handleContextMenu(e, fld)}
                            className={`group p-3.5 rounded-[20px] border flex items-center justify-between gap-2 cursor-pointer transition-all shadow-xs ${
                              isDropTarget
                                ? 'bg-blue-500/25 border-blue-400 scale-[1.02]'
                                : isSelected
                                ? 'bg-[#1A73E8]/15 border-[#1A73E8] ring-1 ring-[#1A73E8]'
                                : `${cardSurface} ${hoverItem}`
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative w-7 h-7 shrink-0 flex items-center justify-center">
                                <span className={isSelected ? 'opacity-0' : 'group-hover:opacity-0 transition-opacity'}>
                                  {renderItemIcon(fld, 'w-5 h-5')}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleItemCheckbox(e, fld.id)}
                                  aria-label={`Selecionar pasta ${fld.name}`}
                                  className={`absolute inset-0 w-7 h-7 rounded-md border flex items-center justify-center transition-opacity ${
                                    isSelected
                                      ? 'bg-[#1A73E8] border-[#1A73E8] text-white opacity-100'
                                      : `${borderSubtle} bg-white/80 dark:bg-black/40 opacity-0 group-hover:opacity-100 focus:opacity-100`
                                  }`}
                                >
                                  {isSelected && <Check size={12} />}
                                </button>
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">{fld.name}</div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  {(fld.accountEmail || fld.accountId) && (
                                    <span
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-medium border ${borderSubtle}`}
                                    >
                                      <span
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{ backgroundColor: resolveDriveAccountColor(fld) }}
                                      />
                                      <span className="truncate max-w-[90px]">
                                        {formatShortAccountTag(fld.accountEmail || fld.accountId || '')}
                                      </span>
                                    </span>
                                  )}
                                  <span className={`text-[10px] ${textMuted} truncate`}>{fld.date}</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {fld.isStarred && (
                                <Star size={12} className="text-amber-400 fill-amber-400" />
                              )}
                              <button
                                onClick={(e) => handleContextMenu(e, fld)}
                                aria-label={`Opções da pasta ${fld.name}`}
                                className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                              >
                                <MoreVertical size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {files.length > 0 && (
                  <section>
                    <h4 className={`text-xs font-semibold mb-3 ${textMuted}`}>
                      Arquivos ({files.length})
                    </h4>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 ${showDetailsDrawer ? 'xl:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-4'} gap-4`}>
                      {files.map((file) => {
                        const isSelected = selectedIdSet.has(file.id);
                        return (
                          <div
                            key={file.id}
                            data-testid={`drive-file-card-${file.id}`}
                            draggable
                            onDragStart={(e) => handleDragStart(e, file.id)}
                            onDragEnd={() => setDraggingItemId(null)}
                            onClick={(e) => handleSelectItemClick(e, file.id)}
                            onDoubleClick={() => handleOpenItem(file)}
                            onContextMenu={(e) => handleContextMenu(e, file)}
                            className={`group rounded-[20px] border overflow-hidden flex flex-col cursor-pointer transition-all shadow-xs ${
                              isSelected
                                ? 'bg-[#1A73E8]/15 border-[#1A73E8] ring-1 ring-[#1A73E8]'
                                : `${cardSurface} ${hoverItem}`
                            }`}
                          >
                            {/* File Preview Top Area */}
                            <div
                              className={`h-28 relative flex items-center justify-center overflow-hidden ${
                                file.type === 'doc'
                                  ? isDarkMode
                                    ? 'bg-blue-500/10'
                                    : 'bg-blue-50/70'
                                  : file.type === 'sheet'
                                  ? isDarkMode
                                    ? 'bg-emerald-500/10'
                                    : 'bg-emerald-50/70'
                                  : file.type === 'slide'
                                  ? isDarkMode
                                    ? 'bg-amber-500/10'
                                    : 'bg-amber-50/70'
                                  : file.type === 'pdf'
                                  ? isDarkMode
                                    ? 'bg-rose-500/10'
                                    : 'bg-rose-50/70'
                                  : isDarkMode
                                  ? 'bg-black/25'
                                  : 'bg-gray-100/80'
                              }`}
                            >
                              {file.thumbnail && !failedThumbIds[file.id] ? (
                                <img
                                  src={file.thumbnail}
                                  alt={file.name}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedThumbIds((prev) => ({ ...prev, [file.id]: true }))
                                  }
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                renderItemIcon(file, 'w-11 h-11 opacity-90')
                              )}

                              {/* Multi-select checkbox */}
                              <button
                                type="button"
                                onClick={(e) => handleToggleItemCheckbox(e, file.id)}
                                aria-label={`Selecionar arquivo ${file.name}`}
                                className={`absolute top-2 left-2 w-7 h-7 rounded-full border flex items-center justify-center transition-opacity ${
                                  isSelected
                                    ? 'bg-[#1A73E8] border-[#1A73E8] text-white opacity-100'
                                    : 'bg-black/45 border-white/40 text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
                                }`}
                              >
                                {isSelected && <Check size={13} />}
                              </button>

                              {/* Hover Quick Actions */}
                              <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadItem(file);
                                  }}
                                  className="w-7 h-7 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center"
                                  aria-label={`Fazer download de ${file.name}`}
                                  title="Download"
                                >
                                  <Download size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShareItem(file);
                                  }}
                                  className="w-7 h-7 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center"
                                  aria-label={`Compartilhar ${file.name}`}
                                  title="Compartilhar"
                                >
                                  <Share2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleStar(file);
                                  }}
                                  className="p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80"
                                  aria-label={`Estrela em ${file.name}`}
                                  title="Estrela"
                                >
                                  <Star
                                    size={12}
                                    className={file.isStarred ? 'text-amber-400 fill-amber-400' : ''}
                                  />
                                </button>
                              </div>
                            </div>

                            {/* File Footer */}
                            <div className={`p-3 border-t ${borderSubtle} flex items-center justify-between gap-2`}>
                              <div className="flex items-center gap-2.5 min-w-0">
                                {renderItemIcon(file, 'w-4 h-4 shrink-0')}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{file.name}</div>
                                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                    {(file.accountEmail || file.accountId) && (
                                      <span
                                        title={file.accountEmail || file.accountId}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-medium border shrink-0 ${borderSubtle}`}
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: resolveDriveAccountColor(file) }}
                                        />
                                        <span className="truncate max-w-[90px]">
                                          {formatShortAccountTag(file.accountEmail || file.accountId || '')}
                                        </span>
                                      </span>
                                    )}
                                    <span className={`text-[10px] ${textMuted} truncate`}>
                                      {file.size || file.date}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {file.offlineAvailable && (
                                  <span title="Disponível offline" className="shrink-0">
                                    <Check size={13} className="text-emerald-400" />
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => handleContextMenu(e, file)}
                                  aria-label={`Opções de ${file.name}`}
                                  className={`p-1 rounded-lg ${hoverItem} min-h-[26px] min-w-[26px] flex items-center justify-center`}
                                >
                                  <MoreVertical size={13} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              /* LIST (TABLE) LAYOUT */
              <div className={`rounded-2xl border ${cardSurface} overflow-x-auto`}>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className={`border-b ${borderSubtle} ${textMuted} text-[11px]`}>
                      <th className="py-3 pl-3 pr-1 w-8">
                        <input
                          type="checkbox"
                          aria-label="Selecionar todos os itens visíveis"
                          checked={
                            visibleItemsOrdered.length > 0 &&
                            visibleItemsOrdered.every((i) => selectedIdSet.has(i.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedIds(visibleItemsOrdered.map((i) => i.id));
                            } else {
                              setSelectedIds([]);
                            }
                          }}
                        />
                      </th>
                      <th className="py-3 px-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => handleHeaderSortClick('name')}
                          className="inline-flex items-center gap-1 hover:text-[#1A73E8]"
                        >
                          Nome
                          {sortField === 'name' &&
                            (sortOrder === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="hidden md:table-cell py-3 px-3 font-semibold">Conta / Proprietário</th>
                      <th className="hidden sm:table-cell py-3 px-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => handleHeaderSortClick('date')}
                          className="inline-flex items-center gap-1 hover:text-[#1A73E8]"
                        >
                          Última modificação
                          {sortField === 'date' &&
                            (sortOrder === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="hidden lg:table-cell py-3 px-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => handleHeaderSortClick('size')}
                          className="inline-flex items-center gap-1 hover:text-[#1A73E8]"
                        >
                          Tamanho
                          {sortField === 'size' &&
                            (sortOrder === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="py-3 px-3 text-right font-semibold">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItemsOrdered.map((item) => {
                      const isSelected = selectedIdSet.has(item.id);
                      return (
                        <tr
                          key={item.id}
                          onClick={(e) => handleSelectItemClick(e, item.id)}
                          onDoubleClick={() => handleOpenItem(item)}
                          onContextMenu={(e) => handleContextMenu(e, item)}
                          className={`border-b last:border-b-0 ${borderSubtle} cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#1A73E8]/15' : hoverItem
                          }`}
                        >
                          <td
                            className="py-2.5 pl-3 pr-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Selecionar ${item.name}`}
                              checked={isSelected}
                              onChange={() =>
                                setSelectedIds((prev) =>
                                  prev.includes(item.id)
                                    ? prev.filter((x) => x !== item.id)
                                    : [...prev, item.id]
                                )
                              }
                            />
                          </td>
                          <td className="py-2.5 px-3 font-medium">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderItemIcon(item, 'w-4 h-4 shrink-0')}
                              <span className="truncate max-w-[160px] sm:max-w-xs">{item.name}</span>
                              {item.isStarred && (
                                <Star size={12} className="text-amber-400 fill-amber-400 shrink-0" />
                              )}
                            </div>
                          </td>
                          <td className={`hidden md:table-cell py-2.5 px-3 ${textMuted}`}>
                            {item.accountEmail || item.accountId ? (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-current/15 text-[11px]">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: resolveDriveAccountColor(item) }}
                                />
                                <span className="truncate max-w-[140px]">
                                  {formatShortAccountTag(item.accountEmail || item.accountId || '')}
                                </span>
                              </span>
                            ) : isDriveItemOwnedByMe(item) ? (
                              'eu'
                            ) : (
                              item.owner
                            )}
                          </td>
                          <td className={`hidden sm:table-cell py-2.5 px-3 ${textMuted}`}>{item.date}</td>
                          <td className={`hidden lg:table-cell py-2.5 px-3 font-mono ${textMuted}`}>
                            {item.type === 'folder' ? '—' : item.size || formatBytes(item.sizeBytes)}
                          </td>
                          <td
                            className="py-2.5 px-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => setShareItem(item)}
                                className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                                aria-label={`Compartilhar ${item.name}`}
                                title="Compartilhar"
                              >
                                <Share2 size={13} />
                              </button>
                              <button
                                onClick={() => handleToggleStar(item)}
                                className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                                aria-label={`Estrela em ${item.name}`}
                                title="Estrela"
                              >
                                <Star
                                  size={13}
                                  className={item.isStarred ? 'text-amber-400 fill-amber-400' : ''}
                                />
                              </button>
                              <button
                                onClick={(e) => handleContextMenu(e, item)}
                                className={`p-1.5 rounded-lg ${hoverItem} min-h-[28px] min-w-[28px] flex items-center justify-center`}
                                aria-label={`Mais opções para ${item.name}`}
                                title="Mais opções"
                              >
                                <MoreVertical size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </main>

        {/* RIGHT DETAILS & ACTIVITY DRAWER (Overlay inside body on < xl, docked sidebar on xl+) */}
        {showDetailsDrawer && (
          <>
            <div
              className="xl:hidden absolute inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
              onClick={() => setShowDetailsDrawer(false)}
            />
            <aside
              data-testid="drive-details-drawer"
              className={`absolute inset-y-0 right-0 z-40 xl:static xl:z-auto w-80 max-w-[90vw] border-l ${bgDrawerOverlay} ${isDarkMode ? 'xl:bg-[#17181E]' : 'xl:bg-[#ECEEF2]/80'} flex flex-col overflow-hidden shrink-0 shadow-2xl xl:shadow-none`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={`px-4 pt-3 border-b ${borderSubtle} flex items-center justify-between`}>
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <button
                    onClick={() => setDetailsTab('details')}
                    className={`pb-2.5 border-b-2 transition-colors ${
                      detailsTab === 'details'
                        ? 'border-[#1A73E8] text-[#1A73E8]'
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    Detalhes
                  </button>
                  <button
                    data-testid="drive-drawer-activity-tab"
                    onClick={() => setDetailsTab('activity')}
                    className={`pb-2.5 border-b-2 transition-colors ${
                      detailsTab === 'activity'
                        ? 'border-[#1A73E8] text-[#1A73E8]'
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    Atividade
                  </button>
                  <button
                    data-testid="drive-drawer-comments-tab"
                    onClick={() => {
                      setDetailsTab('comments');
                      void handleLoadCommentsForItem(selectedItem);
                    }}
                    className={`pb-2.5 border-b-2 transition-colors ${
                      detailsTab === 'comments'
                        ? 'border-[#1A73E8] text-[#1A73E8]'
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    Comentários
                  </button>
                </div>
                <button
                  onClick={() => setShowDetailsDrawer(false)}
                  aria-label="Fechar painel de detalhes"
                  className={`p-1.5 rounded-lg ${hoverItem} mb-2 min-h-[28px] min-w-[28px] flex items-center justify-center`}
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar text-xs space-y-4">
                {!selectedItem ? (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2.5">
                      <HardDrive size={20} className="text-[#1A73E8]" />
                      <div>
                        <div className="font-bold">Meu Drive</div>
                        <div className={`text-[11px] ${textMuted}`}>
                          {allItems.filter((i) => !i.trashed && !i.spam).length} itens ativos
                        </div>
                      </div>
                    </div>
                    <p className={textMuted}>
                      Selecione qualquer arquivo ou pasta para inspecionar permissões, versão, disponibilidade offline e histórico de atividades.
                    </p>
                  </div>
                ) : detailsTab === 'details' ? (
                  <>
                    <div className={`p-4 rounded-2xl border ${cardSurface} flex flex-col items-center text-center gap-2`}>
                      {renderItemIcon(selectedItem, 'w-12 h-12')}
                      <div>
                        <div className="font-bold text-sm break-all">{selectedItem.name}</div>
                        <span className={`text-[11px] ${textMuted} mt-0.5 block`}>
                          {TYPE_LABEL_MAP[selectedItem.type] || selectedItem.type}
                        </span>
                      </div>
                      {!selectedItem.trashed && !selectedItem.spam && (
                        <button
                          onClick={() => {
                            handleOpenItem(selectedItem);
                            if (window.innerWidth < 1280) setShowDetailsDrawer(false);
                          }}
                          className="mt-1 px-4 py-1.5 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold text-xs flex items-center gap-1.5 min-h-[30px]"
                        >
                          <ExternalLink size={13} />
                          {selectedItem.type === 'folder' ? 'Abrir pasta' : 'Abrir arquivo'}
                        </button>
                      )}
                    </div>

                    {/* Who has access */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className={`font-semibold text-[11px] ${textMuted}`}>
                          Quem tem acesso
                        </span>
                        <button
                          onClick={() => setShareItem(selectedItem)}
                          className="text-[#1A73E8] font-medium hover:underline text-[11px]"
                        >
                          Gerenciar acesso
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-[#1A73E8] text-white font-bold flex items-center justify-center text-xs shrink-0">
                          {(data?.user?.name || 'Você')[0]?.toUpperCase() || 'V'}
                        </div>
                        <div className="text-[11px]">
                          <div className="font-medium">{data?.user?.name || 'Você'} (Proprietário)</div>
                          <div className={textMuted}>
                            {(selectedItem.sharedWith?.length || 0) > 0
                              ? `Compartilhado com +${selectedItem.sharedWith?.length} ${(selectedItem.sharedWith?.length || 0) === 1 ? 'pessoa' : 'pessoas'}`
                              : selectedItem.generalAccess === 'anyone_with_link'
                              ? 'Qualquer pessoa com o link'
                              : 'Particular para você'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* File properties */}
                    <div className={`pt-3 border-t ${borderSubtle} space-y-2`}>
                      <div className="flex justify-between">
                        <span className={textMuted}>Tamanho</span>
                        <span className="font-medium">
                          {selectedItem.type === 'folder'
                            ? '—'
                            : selectedItem.size || formatBytes(selectedItem.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className={textMuted}>Proprietário</span>
                        <span className="font-medium">{selectedItem.owner}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={textMuted}>Modificado</span>
                        <span className="font-medium">{selectedItem.date}</span>
                      </div>
                    </div>

                    {/* Offline toggle */}
                    {selectedItem.type !== 'folder' && (
                      <label
                        className={`flex items-center justify-between p-2.5 rounded-xl border ${borderSubtle} cursor-pointer`}
                      >
                        <span className="flex items-center gap-2">
                          <WifiOff size={14} className={textMuted} />
                          <span>Disponível offline</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedItem.offlineAvailable)}
                          onChange={() => handleToggleOffline(selectedItem)}
                        />
                      </label>
                    )}

                    {/* Editable Description (buffered draft, saves on blur or click) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="drive-description-input"
                          className={`block text-[11px] font-semibold ${textMuted}`}
                        >
                          Descrição
                        </label>
                        {descriptionDraft !== (selectedItem.description || '') && (
                          <button
                            type="button"
                            onClick={() => handleCommitDescription(selectedItem, descriptionDraft)}
                            className="text-[11px] font-semibold text-[#1A73E8] hover:underline"
                          >
                            Salvar
                          </button>
                        )}
                      </div>
                      <textarea
                        id="drive-description-input"
                        data-testid="drive-description-input"
                        rows={3}
                        value={descriptionDraft}
                        onChange={(e) => setDescriptionDraft(e.target.value)}
                        onBlur={() => handleCommitDescription(selectedItem, descriptionDraft)}
                        placeholder="Adicionar descrição a este arquivo..."
                        className={`w-full p-2.5 rounded-xl border ${borderSubtle} bg-transparent outline-none resize-none focus:border-[#1A73E8]`}
                      />
                    </div>
                  </>
                ) : detailsTab === 'comments' ? (
                  /* COMMENTS TAB */
                  <div className="space-y-3">
                    {selectedItem.type === 'folder' ? (
                      <p className={textMuted}>Comentários estão disponíveis para documentos e arquivos.</p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between">
                          <span className={`font-semibold text-[11px] ${textMuted}`}>
                            Comentários do arquivo
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleLoadCommentsForItem(selectedItem)}
                            className="text-[11px] text-[#1A73E8] hover:underline"
                          >
                            Atualizar
                          </button>
                        </div>

                        {loadingComments ? (
                          <div className="py-4 flex justify-center">
                            <Loader2 size={16} className="animate-spin text-[#1A73E8]" />
                          </div>
                        ) : itemComments.length === 0 ? (
                          <p className={`${textMuted} py-2`}>Nenhum comentário registrado neste arquivo.</p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar">
                            {itemComments.map((cmt) => (
                              <div key={cmt.id} className={`p-2.5 rounded-xl border ${borderSubtle} space-y-1`}>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold truncate flex items-center gap-1.5">
                                    <MessageSquare size={11} className="text-[#1A73E8] shrink-0" />
                                    {cmt.authorName}
                                  </span>
                                  {cmt.resolved && (
                                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-500">
                                      Resolvido
                                    </span>
                                  )}
                                </div>
                                <p className="leading-relaxed">{cmt.content}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 pt-2">
                          <input
                            type="text"
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleAddCommentForSelected(selectedItem);
                              }
                            }}
                            placeholder="Adicionar comentário..."
                            className={`flex-1 px-3 py-1.5 rounded-full border ${borderSubtle} bg-transparent text-xs outline-none focus:border-[#1A73E8]`}
                          />
                          <button
                            type="button"
                            disabled={!commentDraft.trim() || submittingComment}
                            onClick={() => void handleAddCommentForSelected(selectedItem)}
                            aria-label="Enviar comentário"
                            className="w-8 h-8 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white flex items-center justify-center shrink-0 disabled:opacity-45"
                          >
                            {submittingComment ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  /* ACTIVITY TAB */
                  <div className="space-y-3">
                    {(selectedItem.activityLog && selectedItem.activityLog.length > 0
                      ? selectedItem.activityLog
                      : [
                          {
                            id: 'default_act',
                            actor: selectedItem.owner === 'eu' ? (data?.user?.name || 'Você') : selectedItem.owner,
                            action: `Modificou ${selectedItem.name}`,
                            timestamp: selectedItem.date,
                          },
                        ]
                    ).map((act) => (
                      <div key={act.id} className={`p-3 rounded-xl border ${borderSubtle} space-y-1`}>
                        <div className="font-semibold">{act.actor}</div>
                        <div className={textMuted}>{act.action}</div>
                        <div className={`text-[10px] ${textMuted}`}>{act.timestamp}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </>
        )}
      </div>

      {/* UNDO TRASH FLOATING BANNER */}
      {undoTrashBanner && (
        <div
          data-testid="drive-undo-trash-banner"
          className={`absolute bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl border shadow-2xl text-xs ${cardSurface}`}
          onClick={(e) => e.stopPropagation()}
        >
          <span>{undoTrashBanner.label}</span>
          <button
            data-testid="drive-undo-trash-btn"
            onClick={handleUndoTrash}
            className="px-2.5 py-1 rounded-lg bg-[#1A73E8]/15 text-[#1A73E8] hover:bg-[#1A73E8]/25 font-semibold"
          >
            Desfazer
          </button>
          <button
            onClick={() => setUndoTrashBanner(null)}
            aria-label="Fechar aviso"
            className="opacity-60 hover:opacity-100"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* CONTEXT MENU */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
          isDarkMode={isDarkMode}
        />
      )}

      {/* UPLOAD TOAST */}
      {uploadStatus && (
        <div
          className={`fixed bottom-6 right-6 w-80 border rounded-2xl shadow-2xl z-50 overflow-hidden p-3 ${cardSurface}`}
        >
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-semibold truncate">{uploadStatus.fileName}</span>
            <span className="text-[#1A73E8] font-mono">{uploadStatus.progress}%</span>
          </div>
          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="bg-[#1A73E8] h-full transition-all"
              style={{ width: `${uploadStatus.progress}%` }}
            />
          </div>
        </div>
      )}

      {/* MODAL: CREATE FOLDER / RENAME / CREATE DOC */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setModalMode(null)}
        >
          <div
            data-testid="drive-action-modal"
            className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">
              {modalMode === 'create_folder'
                ? 'Nova pasta'
                : modalMode === 'create_doc'
                ? `Novo ${TYPE_LABEL_MAP[pendingDocType]}`
                : 'Renomear item'}
            </h3>

            <input
              data-testid="drive-modal-input"
              type="text"
              value={modalInput}
              onChange={(e) => setModalInput(e.target.value)}
              placeholder={
                modalMode === 'create_folder'
                  ? 'Título da pasta...'
                  : modalMode === 'create_doc'
                  ? 'Nome do documento...'
                  : 'Novo nome...'
              }
              className={`w-full px-3.5 py-2.5 rounded-xl border ${borderSubtle} bg-transparent text-sm outline-none focus:border-[#1A73E8]`}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (modalMode === 'create_folder') handleCreateFolder();
                  else if (modalMode === 'create_doc') handleCreateNativeDoc();
                  else handleRename();
                }
              }}
            />

            {modalMode === 'create_folder' && (
              <div>
                <label className={`block text-xs mb-1.5 ${textMuted}`}>Cor da pasta</label>
                <div className="flex items-center gap-2">
                  {DRIVE_FOLDER_COLORS.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setModalFolderColor(col.hex)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center ${
                        modalFolderColor === col.hex ? 'ring-2 ring-white scale-110' : 'opacity-80'
                      }`}
                      style={{ backgroundColor: col.hex }}
                    >
                      {modalFolderColor === col.hex && <Check size={12} className="text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setModalMode(null)}
                className={`px-4 py-2 rounded-xl text-xs font-medium ${hoverItem}`}
              >
                Cancelar
              </button>
              <button
                data-testid="drive-modal-save-btn"
                onClick={
                  modalMode === 'create_folder'
                    ? handleCreateFolder
                    : modalMode === 'create_doc'
                    ? handleCreateNativeDoc
                    : handleRename
                }
                className="px-5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SHARE & PERMISSIONS */}
      {shareItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShareItem(null)}
        >
          <div
            data-testid="drive-share-modal"
            className={`w-full max-w-lg rounded-3xl border ${cardSurface} p-5 sm:p-6 shadow-2xl space-y-4 text-xs max-h-[90vh] overflow-y-auto custom-scrollbar`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold truncate">Compartilhar &quot;{shareItem.name}&quot;</h3>
              <button
                onClick={() => setShareItem(null)}
                aria-label="Fechar modal de compartilhamento"
                className={`p-1.5 rounded-full ${hoverItem}`}
              >
                <X size={16} />
              </button>
            </div>

            {/* Add people input */}
            <div className="space-y-2">
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  data-testid="drive-share-email-input"
                  type="text"
                  value={shareEmailInput}
                  onChange={(e) => setShareEmailInput(e.target.value)}
                  placeholder="Adicionar pessoas ou grupos por e-mail..."
                  className={`flex-1 min-w-[180px] px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                />
                <select
                  aria-label="Papel do novo colaborador"
                  value={shareRoleInput}
                  onChange={(e) => setShareRoleInput(e.target.value as 'editor' | 'viewer')}
                  className={`px-2.5 py-2 rounded-xl border ${borderSubtle} ${
                    isDarkMode ? 'bg-[#20232B]' : 'bg-white'
                  }`}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Leitor</option>
                </select>
                <button
                  data-testid="drive-share-invite-btn"
                  onClick={() => handleAddCollaborator()}
                  className="px-4 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold"
                >
                  Compartilhar
                </button>
              </div>

              {contactSuggestions.length > 0 && (
                <div className={`rounded-xl border ${cardSurface} p-1 flex flex-wrap gap-1`}>
                  {contactSuggestions.map((c) => (
                    <button
                      key={c.email}
                      onClick={() => handleAddCollaborator(c.email)}
                      className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 font-medium"
                    >
                      + {c.name} ({c.email})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* People with access */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={`font-semibold text-[11px] ${textMuted}`}>
                  Pessoas com acesso
                </span>
                {loadingPermissions && <Loader2 size={12} className="animate-spin text-[#1A73E8]" />}
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto custom-scrollbar">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-[#1A73E8] text-white font-bold flex items-center justify-center shrink-0">
                      {(data?.user?.name || 'Você')[0]?.toUpperCase() || 'V'}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{data?.user?.name || 'Você'} (você)</div>
                      <div className={`text-[11px] ${textMuted} truncate`}>{data?.user?.email || 'Conta local'}</div>
                    </div>
                  </div>
                  <span className={`${textMuted} shrink-0`}>Proprietário</span>
                </div>

                {(shareItem.sharedWith || []).map((p) => (
                  <div key={p.email} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0">
                        {(p.name || p.email)[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{p.name}</div>
                        <div className={`text-[11px] ${textMuted} truncate`}>{p.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        data-testid={`drive-collab-role-${p.email}`}
                        aria-label={`Permissão de ${p.email}`}
                        value={p.role === 'viewer' ? 'viewer' : 'editor'}
                        onChange={(e) =>
                          handleChangeCollaboratorRole(p.email, e.target.value as 'editor' | 'viewer')
                        }
                        className={`px-2 py-1 rounded-lg border ${borderSubtle} ${
                          isDarkMode ? 'bg-[#20232B]' : 'bg-white'
                        } text-[11px]`}
                      >
                        <option value="editor">Editor</option>
                        <option value="viewer">Leitor</option>
                      </select>
                      <button
                        onClick={() => handleRemoveCollaborator(p.email)}
                        className="text-red-400 hover:underline text-[11px]"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* General Access */}
            <div className={`p-3 rounded-2xl border ${borderSubtle} flex flex-wrap items-center justify-between gap-2.5`}>
              <div className="flex items-center gap-2.5 min-w-0">
                {shareItem.generalAccess === 'anyone_with_link' ? (
                  <Globe size={16} className="text-emerald-400 shrink-0" />
                ) : (
                  <Lock size={16} className={`${textMuted} shrink-0`} />
                )}
                <div className="min-w-0">
                  <div className="font-semibold">Acesso geral</div>
                  <div className={`text-[11px] ${textMuted}`}>
                    {shareItem.generalAccess === 'anyone_with_link'
                      ? 'Qualquer pessoa com o link pode acessar'
                      : 'Restrito — somente as pessoas adicionadas'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <select
                  data-testid="drive-general-access-select"
                  aria-label="Acesso geral"
                  value={shareItem.generalAccess || 'restricted'}
                  onChange={guard(async (e: React.ChangeEvent<HTMLSelectElement>) => {
                    const val = e.target.value as 'restricted' | 'anyone_with_link';
                    const role = shareItem.generalRole || 'viewer';
                    const ok = await bridge.setDriveGeneralAccess(shareItem.id, val, role);
                    if (!ok) return;
                    setShareItem({ ...shareItem, generalAccess: val, generalRole: role });
                    await loadDriveItems();
                    toast(
                      val === 'anyone_with_link'
                        ? 'Acesso liberado para qualquer pessoa com o link.'
                        : 'Acesso alterado para restrito.'
                    );
                  })}
                  className={`px-2.5 py-1.5 rounded-xl border ${borderSubtle} ${
                    isDarkMode ? 'bg-[#20232B]' : 'bg-white'
                  }`}
                >
                  <option value="restricted">Restrito</option>
                  <option value="anyone_with_link">Qualquer pessoa com o link</option>
                </select>

                {shareItem.generalAccess === 'anyone_with_link' && (
                  <select
                    data-testid="drive-general-role-select"
                    aria-label="Papel do acesso geral"
                    value={shareItem.generalRole || 'viewer'}
                    onChange={guard(async (e: React.ChangeEvent<HTMLSelectElement>) => {
                      const role = e.target.value as 'viewer' | 'commenter' | 'editor';
                      const ok = await bridge.setDriveGeneralAccess(
                        shareItem.id,
                        'anyone_with_link',
                        role
                      );
                      if (!ok) return;
                      setShareItem({ ...shareItem, generalRole: role });
                      await loadDriveItems();
                    })}
                    className={`px-2.5 py-1.5 rounded-xl border ${borderSubtle} ${
                      isDarkMode ? 'bg-[#20232B]' : 'bg-white'
                    }`}
                  >
                    <option value="viewer">Leitor</option>
                    <option value="commenter">Comentador</option>
                    <option value="editor">Editor</option>
                  </select>
                )}
              </div>
            </div>

            {/* Footer buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleCopyShareLink(shareItem)}
                  className={`px-3.5 py-2 rounded-xl border ${borderSubtle} ${hoverItem} flex items-center gap-1.5 font-medium`}
                >
                  <Link2 size={14} /> Copiar link
                </button>
                <button
                  onClick={() => {
                    const target = shareItem;
                    setShareItem(null);
                    onOpenApp?.('mail', {
                      composeSubject: `Arquivo compartilhado no Drive: ${target.name}`,
                      composeBody: `<p>Olá,</p><p>Compartilhei o arquivo <strong>${escapeHtml(target.name)}</strong> com você no Google Drive.</p>`,
                    });
                  }}
                  className={`px-3.5 py-2 rounded-xl border ${borderSubtle} ${hoverItem} flex items-center gap-1.5 font-medium`}
                >
                  <Mail size={14} /> Enviar por Gmail
                </button>
              </div>
              <button
                onClick={() => setShareItem(null)}
                className="px-5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold"
              >
                Concluído
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MOVE TO FOLDER PICKER */}
      {moveItems.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setMoveItems([])}
        >
          <div
            data-testid="drive-move-modal"
            className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4 text-xs`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold truncate">
              {moveItems.length === 1
                ? `Mover "${moveItems[0].name}" para...`
                : `Mover ${moveItems.length} itens para...`}
            </h3>
            <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar">
              <button
                onClick={() => setMoveDestFolderId(null)}
                className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl ${
                  moveDestFolderId === null ? 'bg-[#1A73E8]/20 text-[#1A73E8] font-bold' : hoverItem
                }`}
              >
                <HardDrive size={15} />
                <span>Meu Drive (Raiz)</span>
              </button>
              {folderTreeNodes.map(({ folder: fld, depth }) => {
                const isBlocked = moveItems.some(
                  (m) => m.type === 'folder' && isDescendantFolder(allItems, m.id, fld.id)
                );
                return (
                  <button
                    key={fld.id}
                    disabled={isBlocked}
                    onClick={() => setMoveDestFolderId(fld.id)}
                    style={{ paddingLeft: `${10 + Math.min(depth, 4) * 14}px` }}
                    className={`w-full flex items-center justify-between gap-2.5 pr-2.5 py-2.5 rounded-xl transition-colors ${
                      isBlocked
                        ? 'opacity-40 cursor-not-allowed'
                        : moveDestFolderId === fld.id
                        ? 'bg-[#1A73E8]/20 text-[#1A73E8] font-bold'
                        : hoverItem
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Folder size={15} className="shrink-0" style={{ color: fld.folderColor || '#1A73E8' }} />
                      <span className="truncate">{fld.name}</span>
                    </span>
                    {isBlocked && <span className="text-[10px] shrink-0">(indisponível)</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setMoveItems([])} className={`px-4 py-2 rounded-xl ${hoverItem}`}>
                Cancelar
              </button>
              <button
                data-testid="drive-move-confirm-btn"
                onClick={handleMoveConfirm}
                className="px-5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold"
              >
                Mover para cá
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: VERSION HISTORY */}
      {versionItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setVersionItem(null)}
        >
          <div
            data-testid="drive-versions-modal"
            className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4 text-xs`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold truncate">Gerenciar versões — {versionItem.name}</h3>
              <button
                onClick={() => setVersionItem(null)}
                aria-label="Fechar histórico de versões"
                className={`p-1 rounded-full ${hoverItem}`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar">
              {loadingVersions && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 size={18} className="animate-spin text-[#1A73E8]" />
                </div>
              )}
              {(() => {
                const versionList =
                  versionItem.versions && versionItem.versions.length > 0
                    ? versionItem.versions
                    : [{ id: 'v1', date: versionItem.date, author: data?.user?.name || 'Você', size: versionItem.size || '1.2 MB' }];
                return versionList.map((ver, idx) => (
                  <div
                    key={ver.id}
                    className={`p-3 rounded-2xl border ${borderSubtle} flex items-center justify-between gap-2`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {idx === 0 ? 'Versão atual' : `Versão ${versionList.length - idx}`} · {ver.date}
                      </div>
                      <div className={`text-[11px] ${textMuted}`}>
                        Por {ver.author} · {ver.size}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {idx > 0 && canChangeVersions && (
                        <button
                          data-testid={`drive-restore-version-${ver.id}`}
                          onClick={() => handleRestoreVersion(ver)}
                          className="text-emerald-400 hover:underline font-medium"
                        >
                          Restaurar
                        </button>
                      )}
                      {idx === 0 && (
                        <button
                          onClick={() => handleDownloadItem(versionItem)}
                          className="text-[#1A73E8] hover:underline font-medium"
                        >
                          Baixar
                        </button>
                      )}
                    </div>
                  </div>
                ));
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {canChangeVersions ? (
                <button
                  onClick={() => versionUploadRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold flex items-center gap-1.5"
                >
                  <Upload size={14} /> Fazer upload de nova versão
                </button>
              ) : (
                <span className={textMuted}>
                  {bridge.isRemoteDriveFile(versionItem.id)
                    ? 'Restaure versões de arquivos do Google direto no Google.'
                    : 'Novas versões só para arquivos do Google Drive.'}
                </span>
              )}
              <button onClick={() => setVersionItem(null)} className={`px-4 py-2 rounded-xl ${hoverItem}`}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: FILE QUICK PREVIEW (LIGHTBOX) */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 sm:p-6"
          onClick={() => setPreviewItem(null)}
        >
          <div
            data-testid="drive-preview-modal"
            className={`w-full max-w-2xl rounded-3xl border ${cardSurface} overflow-hidden shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-4 sm:px-6 py-4 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2`}>
              <div className="flex items-center gap-2.5 min-w-0">
                {renderItemIcon(previewItem, 'w-5 h-5 shrink-0')}
                <span className="font-bold text-sm truncate">{previewItem.name}</span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                {(previewItem.type === 'doc' || previewItem.type === 'sheet' || previewItem.type === 'slide') && (
                  <button
                    onClick={() => {
                      const target = previewItem;
                      setPreviewItem(null);
                      onOpenApp?.(target.type, target);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#1A73E8] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <ExternalLink size={13} /> Abrir no editor
                  </button>
                )}
                <button
                  onClick={() => handleToggleStar(previewItem)}
                  className={`p-1.5 rounded-xl border ${borderSubtle} ${hoverItem}`}
                  aria-label="Alternar estrela"
                  title="Estrela"
                >
                  <Star size={14} className={previewItem.isStarred ? 'text-amber-400 fill-amber-400' : ''} />
                </button>
                <button
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    setShareItem(target);
                  }}
                  className={`p-1.5 rounded-xl border ${borderSubtle} ${hoverItem}`}
                  aria-label="Compartilhar"
                  title="Compartilhar"
                >
                  <Share2 size={14} />
                </button>
                <button
                  onClick={() => handleDownloadItem(previewItem)}
                  className={`px-3 py-1.5 rounded-xl border ${borderSubtle} ${hoverItem} text-xs flex items-center gap-1.5`}
                >
                  <Download size={14} /> Download
                </button>
                <button
                  onClick={() => setPreviewItem(null)}
                  aria-label="Fechar visualização"
                  className={`p-1.5 rounded-full ${hoverItem}`}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 flex flex-col items-center justify-center text-center min-h-[260px]">
              {previewItem.thumbnail && !failedThumbIds[previewItem.id] ? (
                <img
                  src={previewItem.thumbnail}
                  alt={previewItem.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedThumbIds((prev) => ({ ...prev, [previewItem.id]: true }))
                  }
                  className="max-h-72 rounded-2xl shadow-lg object-contain"
                />
              ) : (
                <div className="space-y-3 max-w-md">
                  <div className="w-16 h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center mx-auto">
                    {renderItemIcon(previewItem, 'w-10 h-10')}
                  </div>
                  <h4 className="font-bold text-base">{previewItem.name}</h4>
                  <p className={`text-xs ${textMuted}`}>
                    {previewItem.description || 'Documento armazenado com segurança no Google Drive.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GOOGLE PICKER AUTH / QUICK PICK */}
      {showPickerAuthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowPickerAuthModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="drive-picker-dialog-title"
            className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <GoogleIcons.Drive className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="drive-picker-dialog-title" className="text-base font-bold leading-snug">
                    Google Picker
                  </h3>
                  <p className={`text-xs ${textMuted}`}>
                    Selecione arquivos direto da sua conta Google Drive
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar diálogo do Google Picker"
                onClick={() => setShowPickerAuthModal(false)}
                className={`p-1.5 rounded-full ${hoverItem}`}
              >
                <X size={16} />
              </button>
            </div>

            <p className={`text-xs leading-relaxed ${textMuted}`}>
              Conecte sua conta Google para abrir o seletor oficial do Google Drive com suas pastas e documentos reais.
            </p>

            {allItems.filter((i) => !i.trashed && i.type !== 'folder').length > 0 && (
              <div className={`rounded-2xl border ${borderSubtle} p-3 space-y-2`}>
                <p className={`text-[11px] font-semibold ${textMuted}`}>
                  Ou selecionar um arquivo já disponível aqui
                </p>
                <div className="max-h-44 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                  {allItems
                    .filter((i) => !i.trashed && i.type !== 'folder')
                    .slice(0, 6)
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedIds([item.id]);
                          setShowDetailsDrawer(true);
                          setShowPickerAuthModal(false);
                          toast(`"${item.name}" selecionado.`);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs ${hoverItem} transition-colors`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {renderItemIcon(item, 'w-4 h-4 shrink-0')}
                          <span className="truncate font-medium">{item.name}</span>
                        </span>
                        <span className={`text-[11px] tabular-nums shrink-0 ${textMuted}`}>{item.size || '—'}</span>
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPickerAuthModal(false)}
                className={`px-3.5 py-2 rounded-xl border ${borderSubtle} ${hoverItem} text-xs font-medium min-h-[36px]`}
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="drive-picker-signin-btn"
                onClick={handleConnectGoogleForPicker}
                disabled={connectingPickerGoogle}
                className="px-4 py-2 rounded-xl bg-white text-[#1F1F1F] border border-zinc-300 hover:bg-zinc-50 text-xs font-semibold shadow-xs flex items-center gap-2 min-h-[36px] disabled:opacity-60"
              >
                {connectingPickerGoogle ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                )}
                <span>Conectar com Google</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: KEYBOARD SHORTCUTS (?) */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4 text-xs`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Atalhos de teclado do Google Drive</h3>
              <button onClick={() => setShowShortcutsModal(false)} className={`p-1 rounded-full ${hoverItem}`}>
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2">
              {[
                ['V', 'Alternar visualização em Grade / Lista'],
                ['I', 'Mostrar / ocultar painel de Detalhes e Atividade'],
                ['Enter', 'Abrir pasta ou documento selecionado'],
                ['F2 ou N', 'Renomear item selecionado'],
                ['S', 'Adicionar / remover estrela do item selecionado'],
                ['Delete', 'Mover item selecionado para a lixeira'],
                ['?', 'Abrir guia de atalhos'],
              ].map(([k, desc]) => (
                <div key={k} className={`flex items-center justify-between py-1.5 border-b ${borderSubtle}`}>
                  <span className={textMuted}>{desc}</span>
                  <kbd className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 font-mono font-semibold">
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}