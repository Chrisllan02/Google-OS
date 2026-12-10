import type { EnrichedDriveItem } from './driveLogic';
import { formatBytes } from './driveLogic';

export interface GooglePickerDocument {
  id: string;
  name?: string;
  mimeType?: string;
  url?: string;
  iconUrl?: string;
  sizeBytes?: number;
  lastEditedUtc?: number;
  description?: string;
}

export interface GooglePickerCallbackData {
  action?: string;
  docs?: GooglePickerDocument[];
}

interface GooglePickerBuilderInstance {
  addView(view: unknown): GooglePickerBuilderInstance;
  enableFeature(feature: unknown): GooglePickerBuilderInstance;
  setOAuthToken(token: string): GooglePickerBuilderInstance;
  setOrigin(origin: string): GooglePickerBuilderInstance;
  setCallback(cb: (data: GooglePickerCallbackData) => void): GooglePickerBuilderInstance;
  setTitle(title: string): GooglePickerBuilderInstance;
  build(): { setVisible(visible: boolean): void };
}

interface GooglePickerGlobal {
  picker?: {
    Action: { PICKED: string; CANCEL: string };
    Feature?: { MULTISELECT_ENABLED?: unknown };
    ViewId: { DOCS: unknown; FOLDERS?: unknown; DOCS_IMAGES?: unknown };
    PickerBuilder: new () => GooglePickerBuilderInstance;
  };
}

interface GapiGlobal {
  load(api: string, callback: () => void): void;
}

interface PickerWindow extends Window {
  gapi?: GapiGlobal;
  google?: GooglePickerGlobal;
}

function getPickerWindow(): PickerWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as PickerWindow) : null;
}

export interface PickerLocationLike {
  origin: string;
  ancestorOrigins?: ArrayLike<string>;
}

export function resolvePickerOrigin(loc?: PickerLocationLike): string {
  const target = loc ?? (typeof window !== 'undefined' ? window.location : undefined);
  if (!target) return '';
  if (target.ancestorOrigins && target.ancestorOrigins.length > 0) {
    const topAncestor = target.ancestorOrigins[target.ancestorOrigins.length - 1];
    if (typeof topAncestor === 'string' && topAncestor.trim()) {
      return topAncestor;
    }
  }
  return target.origin || '';
}

function sanitizeHttpsUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function mapPickerMimeTypeToDriveType(mimeType?: string): EnrichedDriveItem['type'] {
  const mime = (mimeType || '').toLowerCase();
  if (mime === 'application/vnd.google-apps.folder') return 'folder';
  if (mime === 'application/vnd.google-apps.spreadsheet' || mime.includes('spreadsheet') || mime.includes('excel')) {
    return 'sheet';
  }
  if (mime === 'application/vnd.google-apps.presentation' || mime.includes('presentation') || mime.includes('powerpoint')) {
    return 'slide';
  }
  if (mime === 'application/vnd.google-apps.document' || mime.includes('wordprocessingml')) {
    return 'doc';
  }
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}

export function mapPickedDocToDriveItem(
  doc: GooglePickerDocument,
  options?: { ownerLabel?: string; nowIso?: string },
): EnrichedDriveItem | null {
  const id = String(doc?.id || '').trim();
  if (!id) return null;

  const name = (doc.name || 'Arquivo selecionado').trim().slice(0, 240);
  const type = mapPickerMimeTypeToDriveType(doc.mimeType);
  const sizeBytes = typeof doc.sizeBytes === 'number' && Number.isFinite(doc.sizeBytes) && doc.sizeBytes >= 0
    ? doc.sizeBytes
    : 0;
  const modifiedDate =
    typeof doc.lastEditedUtc === 'number' && Number.isFinite(doc.lastEditedUtc) && doc.lastEditedUtc > 0
      ? new Date(doc.lastEditedUtc)
      : null;
  const modifiedIso = modifiedDate && !Number.isNaN(modifiedDate.getTime())
    ? modifiedDate.toISOString()
    : options?.nowIso || new Date().toISOString();

  const safeUrl = sanitizeHttpsUrl(doc.url);
  const ownerLabel = options?.ownerLabel || 'eu';

  return {
    id,
    name,
    type,
    mimeType: doc.mimeType || undefined,
    owner: ownerLabel,
    date: 'Importado via Google Picker',
    modifiedIso,
    size: sizeBytes > 0 ? formatBytes(sizeBytes) : type === 'folder' ? undefined : '—',
    sizeBytes,
    isStarred: false,
    description: (doc.description || '').trim() || undefined,
    webViewLink: safeUrl,
    url: safeUrl,
    activityLog: [
      {
        id: `picker_${id}_${Date.now()}`,
        actor: ownerLabel === 'eu' ? 'Você' : ownerLabel,
        action: `Selecionou "${name}" via Google Picker`,
        timestamp: 'Agora',
      },
    ],
  };
}

export function mergePickedDriveItems(
  existing: EnrichedDriveItem[],
  picked: EnrichedDriveItem[],
): EnrichedDriveItem[] {
  if (picked.length === 0) return existing;
  const byId = new Map<string, EnrichedDriveItem>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  const orderedPicked: EnrichedDriveItem[] = [];
  for (const item of picked) {
    const prev = byId.get(item.id);
    if (prev) {
      orderedPicked.push({
        ...prev,
        name: item.name || prev.name,
        mimeType: item.mimeType || prev.mimeType,
        webViewLink: item.webViewLink || prev.webViewLink,
        url: item.url || prev.url,
        trashed: false,
      });
    } else {
      orderedPicked.push(item);
    }
    byId.delete(item.id);
  }
  return [...orderedPicked, ...existing.filter((item) => byId.has(item.id))];
}

const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';
let pickerLoadPromise: Promise<void> | null = null;

export function loadGooglePickerApi(timeoutMs = 12_000): Promise<void> {
  const win = getPickerWindow();
  if (!win || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Picker disponível apenas no navegador.'));
  }
  if (win.google?.picker?.PickerBuilder) {
    return Promise.resolve();
  }
  if (pickerLoadPromise) return pickerLoadPromise;

  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    const timer = win.setTimeout(() => {
      pickerLoadPromise = null;
      reject(new Error('Tempo esgotado ao carregar o Google Picker.'));
    }, timeoutMs);

    const finishLoad = () => {
      if (!win.gapi?.load) {
        win.clearTimeout(timer);
        pickerLoadPromise = null;
        reject(new Error('Biblioteca Google API indisponível.'));
        return;
      }
      win.gapi.load('picker', () => {
        win.clearTimeout(timer);
        if (win.google?.picker?.PickerBuilder) {
          resolve();
        } else {
          pickerLoadPromise = null;
          reject(new Error('Módulo Google Picker não foi inicializado.'));
        }
      });
    };

    if (win.gapi?.load) {
      finishLoad();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${GAPI_SCRIPT_SRC}"]`);
    if (existingScript) {
      existingScript.addEventListener('load', finishLoad, { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          win.clearTimeout(timer);
          pickerLoadPromise = null;
          reject(new Error('Falha ao carregar script da API do Google Picker.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = finishLoad;
    script.onerror = () => {
      win.clearTimeout(timer);
      pickerLoadPromise = null;
      reject(new Error('Falha ao carregar script da API do Google Picker.'));
    };
    document.head.appendChild(script);
  });

  return pickerLoadPromise;
}

export interface OpenGooglePickerOptions {
  accessToken: string;
  multiSelect?: boolean;
  title?: string;
}

export async function openGoogleDrivePicker(
  options: OpenGooglePickerOptions,
): Promise<GooglePickerDocument[] | null> {
  const token = options.accessToken.trim();
  if (!token) {
    throw new Error('Conecte uma conta Google para abrir o Google Picker.');
  }

  await loadGooglePickerApi();

  const win = getPickerWindow();
  const pickerNs = win?.google?.picker;
  if (!win || !pickerNs?.PickerBuilder) {
    throw new Error('Google Picker não disponível neste navegador.');
  }

  const pickerOrigin = resolvePickerOrigin(win.location);

  return new Promise<GooglePickerDocument[] | null>((resolve) => {
    let settled = false;
    const builder = new pickerNs.PickerBuilder()
      .addView(pickerNs.ViewId.DOCS)
      .setOAuthToken(token)
      .setOrigin(pickerOrigin)
      .setCallback((data: GooglePickerCallbackData) => {
        if (settled) return;
        if (data?.action === pickerNs.Action.PICKED) {
          settled = true;
          resolve(Array.isArray(data.docs) ? data.docs : []);
        } else if (data?.action === pickerNs.Action.CANCEL) {
          settled = true;
          resolve(null);
        }
      });

    if (options.title) {
      builder.setTitle(options.title);
    }
    if (options.multiSelect && pickerNs.Feature?.MULTISELECT_ENABLED) {
      builder.enableFeature(pickerNs.Feature.MULTISELECT_ENABLED);
    }

    const picker = builder.build();
    picker.setVisible(true);
  });
}
