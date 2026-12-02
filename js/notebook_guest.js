const GuestNotebooks = (() => {
  function create() {
    let database;
    function open() {
      if (!database) database = new Promise((resolve, reject) => {
        const request = indexedDB.open('ootss-guest-notebooks', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('notebooks');
          request.result.createObjectStore('images');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Guest notebook storage is blocked. Close other OOTSS tabs and retry.'));
      }).catch(error => { database = null; throw error; });
      return database;
    }
    async function read(store, key) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).get(key);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    }
    async function write(puzzle, values, deleted = [], image) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(['notebooks', 'images'], 'readwrite');
        if (values) transaction.objectStore('notebooks').put(values, puzzle);
        for (const id of deleted) transaction.objectStore('images').delete([puzzle, id]);
        if (image) transaction.objectStore('images').put(image.data, [puzzle, image.id]);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error || new Error('Guest notebook changes could not be saved.'));
      });
    }
    return {
      read: puzzle => read('notebooks', puzzle).then(values => values ? SettingsStorage.decode(values) : null),
      write,
      async readImage(puzzle, id) {
        const image = await read('images', [puzzle, id]);
        if (!image) throw new Error('This guest notebook image is missing from this browser.');
        return image;
      },
      writeImage: (puzzle, id, data) => write(puzzle, null, [], { id, data }),
    };
  }
  return { create };
})();

if (typeof module !== 'undefined') module.exports = GuestNotebooks;
