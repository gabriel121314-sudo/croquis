// Croquis guardados en el dispositivo (IndexedDB), uno por registro:
// { id, name (cliente), date, updated, doc }.
let opening = null;
function open() {
  opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('croquis', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('sketches', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  });
  return opening;
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sketches', mode);
    const q = fn(tx.objectStore('sketches'));
    tx.oncomplete = () => resolve(q.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const putSketch = (s) => run('readwrite', (t) => t.put(s));
export const getSketch = (id) => run('readonly', (t) => t.get(id));
export const deleteSketch = (id) => run('readwrite', (t) => t.delete(id));
export const listSketches = async () => (await run('readonly', (t) => t.getAll())).sort((a, b) => b.updated - a.updated);
