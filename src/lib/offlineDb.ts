// IndexedDB offline storage for approved inventory snapshots & queued offline mutations.
// Never stores passwords, auth tokens, or private secrets.

const DB_NAME = 'dukaflow_offline_v1';
const DB_VERSION = 1;

export interface OfflineQueuedOp {
  id: string;
  businessId: string;
  type: 'sale' | 'expense';
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: 'queued' | 'conflict' | 'error';
  errorMessage?: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('catalogCache')) {
        db.createObjectStore('catalogCache', { keyPath: 'businessId' });
      }
      if (!db.objectStoreNames.contains('pendingQueue')) {
        const store = db.createObjectStore('pendingQueue', { keyPath: 'id' });
        store.createIndex('byBusiness', 'businessId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineCatalog(
  businessId: string,
  products: unknown[],
  customers: unknown[]
): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('catalogCache', 'readwrite');
      tx.objectStore('catalogCache').put({
        businessId,
        products,
        customers,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful no-op if IndexedDB is unavailable
  }
}

export async function getOfflineCatalog(businessId: string): Promise<{
  products: unknown[];
  customers: unknown[];
  updatedAt?: string;
} | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('catalogCache', 'readonly');
      const req = tx.objectStore('catalogCache').get(businessId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function enqueueOfflineOp(op: OfflineQueuedOp): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('pendingQueue', 'readwrite');
    tx.objectStore('pendingQueue').put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedOps(businessId: string): Promise<OfflineQueuedOp[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('pendingQueue', 'readonly');
      const idx = tx.objectStore('pendingQueue').index('byBusiness');
      const req = idx.getAll(businessId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeQueuedOp(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('pendingQueue', 'readwrite');
    tx.objectStore('pendingQueue').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateQueuedOpStatus(
  id: string,
  status: OfflineQueuedOp['status'],
  errorMessage?: string
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('pendingQueue', 'readwrite');
    const store = tx.objectStore('pendingQueue');
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineQueuedOp | undefined;
      if (existing) {
        store.put({ ...existing, status, errorMessage });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
