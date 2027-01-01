/**
 * 存在本机的大件：导入的图片和资料包。图片加起来可能有几百 MB，放不进 chrome.storage，所以用 IndexedDB。
 */
const NAME = 'gbf-practice';
const VERSION = 1;
const TABLES = ['images', 'packs'];

const settled = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

function tableOf(db, name) {
  const write = async (work) => {
    const transaction = db.transaction(name, 'readwrite');
    work(transaction.objectStore(name));
    await finished(transaction);
  };
  const read = (ask) => settled(ask(db.transaction(name).objectStore(name)));
  return {
    keys: () => read((table) => table.getAllKeys()),
    values: () => read((table) => table.getAll()),
    /** 没有时是 undefined。 @param {string} key */
    get: (key) => read((table) => table.get(key)),
    /** @param {[string, any][]} entries */
    put: (entries) => write((table) => entries.forEach(([key, value]) => table.put(value, key))),
    /** @param {string} key */
    remove: (key) => write((table) => table.delete(key)),
    clear: () => write((table) => table.clear()),
  };
}

let opened = null;

/** @returns {Promise<Record<'images'|'packs', ReturnType<typeof tableOf>>>} */
export function openDatabase() {
  opened ??= (async () => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => TABLES.forEach((table) => request.result.createObjectStore(table));
    const db = await settled(request);
    return Object.fromEntries(TABLES.map((name) => [name, tableOf(db, name)]));
  })();
  return opened;
}
