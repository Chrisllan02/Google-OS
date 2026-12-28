export interface OfflineCachedFile {
  id: string;
  name: string;
  mimeType: string;
  content: string;
  cachedAt: string;
  sizeBytes: number;
}

const DB_NAME = 'workspace_os_offline_v1';
const STORE_NAME = 'files';
const memoryFallback = new Map<string, OfflineCachedFile>();
// O que não chegou ao banco e só existe nesta aba.
const memoryOnly = new Set<string>();

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineFile(entry: Omit<OfflineCachedFile, 'cachedAt' | 'sizeBytes'>): Promise<OfflineCachedFile> {
  const sizeBytes = new TextEncoder().encode(entry.content || '').length;
  const record: OfflineCachedFile = {
    ...entry,
    cachedAt: new Date().toISOString(),
    sizeBytes,
  };
  memoryFallback.set(record.id, record);
  memoryOnly.add(record.id);

  const db = await openOfflineDb();
  if (!db) return record;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        memoryOnly.delete(record.id);
        db.close();
        resolve(record);
      };
      // Sem espaço, o navegador só avisa por aqui.
      tx.onabort = () => {
        db.close();
        resolve(record);
      };
      tx.onerror = () => {
        db.close();
        resolve(record);
      };
    } catch {
      db.close();
      resolve(record);
    }
  });
}

/** `fresh` lê do banco, e não da memória desta aba: outra aba pode ter mudado o arquivo. */
export async function getOfflineFile(id: string, options?: { fresh?: boolean }): Promise<OfflineCachedFile | null> {
  if (memoryFallback.has(id) && (!options?.fresh || memoryOnly.has(id))) {
    return memoryFallback.get(id) || null;
  }
  const db = await openOfflineDb();
  if (!db) return memoryFallback.get(id) || null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        const res = (req.result as OfflineCachedFile | undefined) || null;
        if (res) memoryFallback.set(id, res);
        else memoryFallback.delete(id);
        db.close();
        resolve(res);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function removeOfflineFile(id: string): Promise<void> {
  memoryFallback.delete(id);
  memoryOnly.delete(id);
  const db = await openOfflineDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function listOfflineFileIds(): Promise<string[]> {
  const db = await openOfflineDb();
  if (!db) return Array.from(memoryFallback.keys());

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => {
        const keys = (req.result || []).map(String);
        db.close();
        resolve(keys);
      };
      req.onerror = () => {
        db.close();
        resolve(Array.from(memoryFallback.keys()));
      };
    } catch {
      db.close();
      resolve(Array.from(memoryFallback.keys()));
    }
  });
}

export async function clearOfflineCache(): Promise<void> {
  memoryFallback.clear();
  memoryOnly.clear();
  const db = await openOfflineDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
