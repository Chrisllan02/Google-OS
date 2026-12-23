import { useSyncExternalStore } from 'react';
import { bridge, CHAT_DRAFTS_KEY_PREFIX, type ChatSpace, type GoogleChatMessage } from '../../utils/GASBridge';
import { normalizeAccountId } from '../../utils/accountsStore';

export const MAX_ATTACHMENT_BYTES = 200 * 1024 * 1024;

export interface OutboxItem {
  /** Também é o requestId enviado ao Google: repetir o envio não duplica a mensagem. */
  id: string;
  key: string;
  spaceId: string;
  text: string;
  files: File[];
  fileNames: string[];
  threadName?: string;
  status: 'sending' | 'failed';
  error?: string;
  /** Os anexos não sobrevivem a recarregar a página: não dá para repetir o envio. */
  lost?: boolean;
}

export interface SentPayload {
  spaceId: string;
  spaces: ChatSpace[];
  messages: GoogleChatMessage[];
}

type StoredItem = Omit<OutboxItem, 'files' | 'lost'>;
interface Bucket {
  drafts: Record<string, string>;
  outbox: StoredItem[];
}

// O texto fica no armazenamento (uma chave por conta), que o app limpa ao sair ou remover a conta.
// Arquivos ficam só na memória.
const NO_FILES: File[] = [];
const draftFiles = new Map<string, File[]>();
const itemFiles = new Map<string, File[]>();
const inFlight = new Set<string>();
const volatile = new Map<string, string>();
const listeners = new Set<() => void>();
const sentListeners = new Set<(p: SentPayload) => void>();
const queues = new Map<string, Promise<unknown>>();

const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function bucketKeys(): string[] {
  const keys = new Set(volatile.keys());
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k?.startsWith(CHAT_DRAFTS_KEY_PREFIX)) keys.add(k);
    }
  } catch {
    // armazenamento indisponível
  }
  return Array.from(keys).sort();
}

function readRaw(key: string): string {
  const memory = volatile.get(key);
  if (memory !== undefined) return memory;
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function readBucket(key: string): Bucket {
  try {
    const parsed = JSON.parse(readRaw(key) || '{}') as Partial<Bucket>;
    return { drafts: parsed.drafts || {}, outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [] };
  } catch {
    return { drafts: {}, outbox: [] };
  }
}

function writeBucket(key: string, bucket: Bucket) {
  const empty = !Object.keys(bucket.drafts).length && !bucket.outbox.length;
  const raw = JSON.stringify(bucket);
  try {
    if (empty) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
    volatile.delete(key);
  } catch {
    if (empty) volatile.delete(key);
    else volatile.set(key, raw);
  }
}

const accountBucket = (accountId: string) => CHAT_DRAFTS_KEY_PREFIX + normalizeAccountId(accountId);
const itemBucket = (spaceId: string) => accountBucket(spaceId.split('::')[0]);

export const draftKeyFor = (key: string, threadName?: string) => (threadName ? `${key}#${threadName}` : key);

export function getDraft(key: string): string {
  for (const bucket of bucketKeys()) {
    const value = readBucket(bucket).drafts[key];
    if (value) return value;
  }
  return '';
}

/** `accountId` é a conta em que o texto foi escrito. */
export function setDraft(key: string, value: string, accountId: string) {
  const target = accountBucket(accountId);
  for (const name of new Set([...bucketKeys(), target])) {
    const bucket = readBucket(name);
    if (name === target && value) bucket.drafts[key] = value;
    else if (key in bucket.drafts) delete bucket.drafts[key];
    else continue;
    writeBucket(name, bucket);
  }
  emit();
}

export const getDraftFiles = (key: string) => draftFiles.get(key) || NO_FILES;
export function setDraftFiles(key: string, files: File[]) {
  if (files.length) draftFiles.set(key, files);
  else draftFiles.delete(key);
  emit();
}
export function addDraftFiles(key: string, incoming: File[]): string | null {
  const ok = incoming.filter((f) => f.size <= MAX_ATTACHMENT_BYTES);
  if (ok.length) setDraftFiles(key, [...getDraftFiles(key), ...ok]);
  return ok.length < incoming.length ? 'Arquivo acima do limite de 200 MB não foi anexado.' : null;
}

let snapshot: { raw: string; items: OutboxItem[] } = { raw: '', items: [] };
function getOutbox(): OutboxItem[] {
  const keys = bucketKeys();
  // Só o que está na fila: digitar um rascunho não pode redesenhar quem observa os envios.
  const raw = JSON.stringify(keys.map((k) => readBucket(k).outbox)) + Array.from(inFlight).join();
  if (raw !== snapshot.raw) {
    const items = keys
      .flatMap((k) => readBucket(k).outbox)
      .map((stored): OutboxItem => {
        const files = itemFiles.get(stored.id) || NO_FILES;
        const lost = files.length < stored.fileNames.length;
        // "Enviando" sem um envio em andamento: a página foi recarregada no meio.
        const interrupted = stored.status === 'sending' && !inFlight.has(stored.id);
        return {
          ...stored,
          files,
          lost,
          status: interrupted ? 'failed' : stored.status,
          error: lost
            ? 'O anexo se perdeu ao recarregar. Anexe de novo.'
            : interrupted
              ? 'Envio interrompido.'
              : stored.error,
        };
      });
    snapshot = { raw, items };
  }
  return snapshot.items;
}

export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => getDraft(key));
export const useDraftFiles = (key: string) => useSyncExternalStore(subscribe, () => getDraftFiles(key));
export const useOutbox = () => useSyncExternalStore(subscribe, getOutbox);

export function onSent(fn: (p: SentPayload) => void) {
  sentListeners.add(fn);
  return () => {
    sentListeners.delete(fn);
  };
}

function updateOutbox(spaceId: string, change: (list: StoredItem[]) => StoredItem[]) {
  const name = itemBucket(spaceId);
  const bucket = readBucket(name);
  writeBucket(name, { ...bucket, outbox: change(bucket.outbox) });
}

export function discardOutbox(item: OutboxItem) {
  itemFiles.delete(item.id);
  updateOutbox(item.spaceId, (list) => list.filter((o) => o.id !== item.id));
  emit();
}

function deliver(item: OutboxItem): Promise<boolean> {
  inFlight.add(item.id);
  const run = async () => {
    try {
      const result = await bridge.sendChatMessage(item.spaceId, item.text, {
        threadName: item.threadName,
        attachments: item.files.length ? item.files : undefined,
        requestId: item.id,
      });
      if (!result.success) throw new Error('A mensagem não foi enviada.');
      sentListeners.forEach((fn) => fn({ spaceId: item.spaceId, spaces: result.spaces, messages: result.messages }));
      inFlight.delete(item.id);
      discardOutbox(item);
      return true;
    } catch (err) {
      inFlight.delete(item.id);
      const error = err instanceof Error ? err.message : 'Não foi possível enviar.';
      // Se a conta foi removida no meio, o item já não existe e não é recriado.
      updateOutbox(item.spaceId, (list) => list.map((o) => (o.id === item.id ? { ...o, status: 'failed', error } : o)));
      emit();
      return false;
    }
  };
  // Envios da mesma conversa saem em ordem.
  const next = (queues.get(item.spaceId) || Promise.resolve()).then(run, run);
  queues.set(item.spaceId, next);
  return next;
}

export function sendMessage(input: Pick<OutboxItem, 'key' | 'spaceId' | 'text' | 'files' | 'threadName'>): Promise<boolean> {
  // O Google Chat leva um arquivo por mensagem: cada um vira um envio, e "Tentar de novo" repete só o que falhou.
  const parts = input.files.length > 1 ? input.files.map((file, i) => ({ text: i ? '' : input.text, files: [file] })) : [input];
  const items = parts.map((part): OutboxItem => ({
    ...input,
    text: part.text,
    files: part.files,
    fileNames: part.files.map((f) => f.name),
    id: `gos-${crypto.randomUUID()}`,
    status: 'sending',
  }));
  items.forEach((item) => {
    if (item.files.length) itemFiles.set(item.id, item.files);
  });
  updateOutbox(input.spaceId, (list) => [...list, ...items.map(({ files: _files, ...stored }) => stored)]);
  const sends = items.map(deliver);
  emit();
  return Promise.all(sends).then((results) => results.every(Boolean));
}

export function retryMessage(item: OutboxItem) {
  if (inFlight.has(item.id) || item.lost) return;
  updateOutbox(item.spaceId, (list) => list.map((o) => (o.id === item.id ? { ...o, status: 'sending', error: undefined } : o)));
  void deliver(item);
  emit();
}
