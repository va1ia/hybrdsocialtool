const DATABASE = 'hybrd-social-studio';
let connection;
async function db() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('local');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
  return connection;
}
export async function readRecord(key) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const request = database.transaction('local').objectStore('local').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function writeRecord(key, value) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('local', 'readwrite');
    transaction.objectStore('local').put(value, key);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function deleteRecord(key) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('local', 'readwrite');
    transaction.objectStore('local').delete(key);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}
