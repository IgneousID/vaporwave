// Saved maps live in this browser's IndexedDB: a light list for the menu and the full packs beside it.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('topo-drive', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('list', { keyPath: 'id' }); r.result.createObjectStore('packs', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; no(r.error); };
});
async function tx(mode, fn) {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(['list', 'packs'], mode), r = fn(t.objectStore('list'), t.objectStore('packs'));
    t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error);
  });
}
export const list = () => tx('readonly', l => l.getAll()).then(a => a.sort((x, y) => x.saved - y.saved));
export const load = id => tx('readonly', (_, p) => p.get(id));
export const remove = id => tx('readwrite', (l, p) => { l.delete(id); p.delete(id); });
export async function save(pack) {
  const { id, meta: { title, place, lat, lon, partial } } = pack;
  const old = (await list()).find(m => m.id === id);
  await tx('readwrite', (l, p) => { l.put({ id, title, place, lat, lon, partial, saved: old?.saved || Date.now() }); p.put(pack); });
  navigator.storage?.persist?.().catch(() => {});
}
