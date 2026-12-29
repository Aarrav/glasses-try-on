// On-device storage. Nothing here leaves the phone.
let opening;
function db() {
  opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('find-your-frames', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => {
      r.result.onclose = () => { opening = null; };
      resolve(r.result);
    };
    r.onerror = () => { opening = null; reject(r.error); };
  });
  return opening;
}

async function run(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const photos = {
  add: (p) => run('photos', 'readwrite', (s) => s.add({ createdAt: Date.now(), ...p })),
  all: async () => (await run('photos', 'readonly', (s) => s.getAll())).reverse(),
  remove: (id) => run('photos', 'readwrite', (s) => s.delete(id)),
};
const slot = (key) => ({
  get: () => run('kv', 'readonly', (s) => s.get(key)),
  set: (v) => run('kv', 'readwrite', (s) => s.put(v, key)),
  clear: () => run('kv', 'readwrite', (s) => s.delete(key)),
});
export const profile = slot('profile');
export const scan = slot('scan');
