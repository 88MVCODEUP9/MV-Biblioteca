export interface SavedBook { id: string; url: string; title: string; data: ArrayBuffer }
export type Status = { saved?: boolean; progress?: number; error?: string };

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('mv-biblioteca-offline', 2);
    open.onupgradeneeded = () => {
      if (open.result.objectStoreNames.contains('books')) open.result.deleteObjectStore('books');
      open.result.createObjectStore('books', { keyPath: 'id' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('books', mode), req = op(tx.objectStore('books'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export const getSaved = (id: string) => run<SavedBook | undefined>('readonly', s => s.get(id));

let state: Record<string, Status> = {};
let loaded = false;
const listeners = new Set<() => void>();
const running = new Map<string, AbortController>();
const set = (id: string, value: Status) => { state = { ...state, [id]: value }; listeners.forEach(f => f()); };
export const snapshot = () => state;
export function subscribe(f: () => void) {
  listeners.add(f);
  if (!loaded && typeof indexedDB !== 'undefined') {
    loaded = true;
    run('readonly', s => s.getAllKeys()).then(keys => keys.forEach(k => set(String(k), { saved: true }))).catch(() => {});
  }
  return () => { listeners.delete(f); };
}

export const cancel = (id: string) => running.get(id)?.abort();

export async function download(id: string, url: string, title: string) {
  if (running.has(id)) return;
  const ctrl = new AbortController();
  running.set(id, ctrl);
  set(id, { progress: -1 });
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader(), parts: BlobPart[] = [];
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      set(id, { progress: total ? Math.min(99, Math.round(got / total * 100)) : -1 });
    }
    const data = await new Response(new Blob(parts)).arrayBuffer();
    const magic = /\.pdf$/i.test(url.split(/[?#]/)[0]) ? '%PDF' : 'PK';
    if (new TextDecoder().decode(data.slice(0, magic.length)) !== magic) throw new Error('Arquivo inválido');
    await navigator.storage?.persist?.();
    await run('readwrite', s => s.put({ id, url, title, data }));
    set(id, { saved: true });
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    set(id, ctrl.signal.aborted ? {} : { error: name === 'QuotaExceededError' ? 'Armazenamento cheio' : 'Falha no download' });
  } finally { running.delete(id); }
}

export async function remove(id: string) { await run('readwrite', s => s.delete(id)); set(id, {}); }
