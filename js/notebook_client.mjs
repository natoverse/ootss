export function createNotebookClient(db, auth, sdk, decodeSettings) {
  function owner(uid) {
    if (auth.currentUser?.uid !== uid) throw new Error('The Google account changed. Reload before editing this notebook.');
  }
  const notebook = (uid, puzzle) => sdk.doc(db, 'users', uid, 'notebooks', encodeURIComponent(puzzle));
  const image = (uid, puzzle, id) => sdk.doc(db, 'users', uid, 'notebooks', encodeURIComponent(puzzle), 'notebookImages', id);
  return {
    async read(uid, puzzle) {
      owner(uid);
      const snapshot = await sdk.getDoc(notebook(uid, puzzle));
      if (!snapshot.exists()) {
        if (snapshot.metadata.fromCache) throw new Error('No cached notebook is available. Reconnect and retry.');
        return null;
      }
      return decodeSettings(snapshot.data().values);
    },
    async write(uid, puzzle, values, deleted = []) {
      owner(uid);
      const batch = sdk.writeBatch(db);
      batch.set(notebook(uid, puzzle), { values, updatedAt: sdk.serverTimestamp() });
      for (const id of deleted) batch.delete(image(uid, puzzle, id));
      await batch.commit();
    },
    async readImage(uid, puzzle, id) {
      owner(uid);
      const snapshot = await sdk.getDoc(image(uid, puzzle, id));
      if (!snapshot.exists()) throw new Error('This notebook image is unavailable. Reconnect and retry.');
      return snapshot.data();
    },
    async writeImage(uid, puzzle, id, data) {
      owner(uid);
      await sdk.setDoc(image(uid, puzzle, id), data);
    },
    flush: () => sdk.waitForPendingWrites(db),
  };
}
