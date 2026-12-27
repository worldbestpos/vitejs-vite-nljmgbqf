export type PendingOfflineSale = {
  clientTransactionId: string;
  companyId: string;
  branchId: string;
  customerId: string | null;
  items: { product_id: string; quantity: number; color_option_id?: string | null }[];
  paidAmount: number;
  paymentMethod: string;
  createdAt: string;
  billNumber: string;
  totalAmount: number;
};
const DB_NAME = 'ladybug-pos-local';
const DB_VERSION = 1;
const STORE = 'pending-sales';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'clientTransactionId' });
      if (!db.objectStoreNames.contains('catalogue')) db.createObjectStore('catalogue', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local POS storage.'));
  });
}
export async function savePendingSale(sale: PendingOfflineSale): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(sale);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save offline sale.'));
    tx.onabort = () => reject(tx.error || new Error('Offline sale save was interrupted.'));
  });
  db.close();
}
export async function getPendingSales(): Promise<PendingOfflineSale[]> {
  const db = await openDb();
  const result = await new Promise<PendingOfflineSale[]>((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result || []).sort((a,b) => a.createdAt.localeCompare(b.createdAt)));
    request.onerror = () => reject(request.error);
  });
  db.close(); return result;
}
export async function removePendingSale(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve,reject) => {
    const tx=db.transaction(STORE,'readwrite'); tx.objectStore(STORE).delete(id);
    tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error);
  });
  db.close();
}
export async function cacheCatalogue(key: string, value: unknown): Promise<void> {
  const db=await openDb();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('catalogue','readwrite'); tx.objectStore('catalogue').put({key,value,savedAt:new Date().toISOString()});
    tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error);
  }); db.close();
}
export async function readCatalogue<T>(key: string): Promise<T|null> {
  const db=await openDb();
  const value=await new Promise<T|null>((resolve,reject)=>{
    const request=db.transaction('catalogue','readonly').objectStore('catalogue').get(key);
    request.onsuccess=()=>resolve(request.result?.value??null); request.onerror=()=>reject(request.error);
  }); db.close(); return value;
}
