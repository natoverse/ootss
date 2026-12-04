export function createNotebookClient(db, auth, sdk, decodeSettings) {
  function owner(uid) {
    if (auth.currentUser?.uid !== uid) throw new Error('The Google account changed. Reload before editing this notebook.');
  }
  const notebook = (uid, puzzle) => sdk.doc(db, 'users', uid, 'notebooks', encodeURIComponent(puzzle));
  const image = (uid, puzzle, id) => sdk.doc(db, 'users', uid, 'notebooks', encodeURIComponent(puzzle), 'notebookImages', id);
  const sharedImage = (puzzle, collection, id) => sdk.doc(db, 'puzzleImages', encodeURIComponent(puzzle), collection, id);
  function signedIn() {
    if (!auth.currentUser) throw new Error('Sign in with Google to view or share community screenshots.');
    return auth.currentUser;
  }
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
    async listShared(puzzle, cursor = null) {
      signedIn();
      const constraints = [sdk.orderBy(sdk.documentId())];
      if (cursor) constraints.push(sdk.startAfter(cursor));
      constraints.push(sdk.limit(20));
      const snapshot = await sdk.getDocs(sdk.query(
        sdk.collection(db, 'puzzleImages', encodeURIComponent(puzzle), 'sharedImages'), ...constraints));
      const images = snapshot.docs.map(document => {
        const data = document.data();
        if (typeof data.name !== 'string' || typeof data.authorUid !== 'string' || typeof data.authorName !== 'string') {
          throw new Error('A community screenshot has invalid details.');
        }
        return { id: document.id, name: data.name, authorUid: data.authorUid, authorName: data.authorName };
      });
      return { images, cursor: snapshot.docs.at(-1) || null, hasMore: images.length === 20, fromCache: snapshot.metadata.fromCache };
    },
    async readSharedImage(puzzle, id) {
      signedIn();
      const snapshot = await sdk.getDoc(sharedImage(puzzle, 'sharedImageData', id));
      if (!snapshot.exists()) throw new Error('This community screenshot was removed or is unavailable. Reload community screenshots and retry.');
      return snapshot.data();
    },
    async shareImage(uid, puzzle, id, data, name) {
      owner(uid);
      const user = signedIn();
      if (!user.displayName?.trim() || user.displayName.length > 100) throw new Error('Your Google profile needs a display name to share screenshots.');
      const batch = sdk.writeBatch(db);
      batch.set(sharedImage(puzzle, 'sharedImages', id), {
        name: name.slice(0, 120), authorUid: uid, authorName: user.displayName, createdAt: sdk.serverTimestamp(),
      });
      batch.set(sharedImage(puzzle, 'sharedImageData', id), { ...data, authorUid: uid });
      await batch.commit();
    },
    async deleteSharedImage(uid, puzzle, id) {
      owner(uid);
      const batch = sdk.writeBatch(db);
      batch.delete(sharedImage(puzzle, 'sharedImages', id));
      batch.delete(sharedImage(puzzle, 'sharedImageData', id));
      await batch.commit();
    },
    flush: () => sdk.waitForPendingWrites(db),
  };
}
