let database;
function openDB() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open('pc110-atlas-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('media', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = null; reject(request.error); };
    request.onblocked = () => { database = null; reject(new Error('Close other Atlas tabs to open media storage.')); };
  });
  return database;
}
async function transaction(mode, operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('media', mode);
    const request = operation(tx.objectStore('media'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Local media storage failed.'));
  });
}
export const media = {
  putMany: items => transaction('readwrite', store => {
    let request;
    for (const item of items) request = store.put({...item, updated: Date.now()});
    return request;
  }),
  list: () => transaction('readonly', store => store.getAll()),
  get: id => transaction('readonly', store => store.get(id)),
  remove: id => transaction('readwrite', store => store.delete(id)),
  put: item => transaction('readwrite', store => store.put({...item, updated: Date.now()})),
};
export function download(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], {type}));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
