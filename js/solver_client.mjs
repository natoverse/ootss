export function createSolverClient(db, auth, sdk, decodeSettings) {
  let restored = null;
  return {
    restore(uid, settings) {
      restored = { uid, snapshot: JSON.stringify(settings) };
      return settings;
    },
    writeSettings(uid, values) {
      if (auth.currentUser?.uid !== uid) throw new Error('The Google account changed before settings could be saved.');
      const settings = decodeSettings(values);
      const unchanged = restored?.uid === uid && restored.snapshot === JSON.stringify(settings);
      if (!unchanged) restored = null;
      const profile = this.profile(settings);
      const batch = sdk.writeBatch(db);
      // Publishing an unchanged restored profile must not overwrite newer cloud settings with an offline cache.
      if (!unchanged) batch.set(sdk.doc(db, 'users', uid, 'settings', 'ootss'), { values, updatedAt: sdk.serverTimestamp() });
      batch.set(sdk.doc(db, 'puzzleSolvers', uid), profile);
      return batch.commit();
    },
    profile(settings) {
      const user = auth.currentUser;
      if (!user) throw new Error('Sign in with Google to share solved puzzles.');
      if (!user.displayName?.trim() || user.displayName.length > 100) {
        throw new Error('Your Google profile needs a display name of 1 to 100 characters.');
      }
      return {
        displayName: user.displayName,
        photoURL: user.photoURL || '',
        solved: Object.keys(settings.markedItems || {}).filter(id => settings.markedItems[id] === true),
      };
    },
    listen(puzzleId, onUpdate, onError) {
      const query = sdk.query(sdk.collection(db, 'puzzleSolvers'),
        sdk.where('solved', 'array-contains', puzzleId), sdk.limit(10000));
      return sdk.onSnapshot(query, { includeMetadataChanges: true }, snapshot => {
        try {
          if (snapshot.docs.length === 10000) throw new Error('The solver list reached its display limit.');
          const users = snapshot.docs.map(document => {
            const data = document.data();
            if (typeof data.displayName !== 'string' || !data.displayName.trim() || typeof data.photoURL !== 'string') {
              throw new Error('A saved solver profile has an invalid format.');
            }
            return { uid: document.id, displayName: data.displayName, photoURL: data.photoURL };
          });
          users.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.uid.localeCompare(b.uid));
          onUpdate(users, snapshot.metadata.fromCache);
        } catch (error) { onError(error); }
      }, onError);
    },
  };
}
