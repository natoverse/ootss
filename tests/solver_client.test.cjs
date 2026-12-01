const assert = require('node:assert/strict');
const { test } = require('node:test');
const SettingsStorage = require('../js/settings_sync.js');

test('solver profiles atomically follow saved completion, import and reset without sharing private settings', async () => {
  const { createSolverClient } = await import('../js/solver_client.mjs');
  const writes = [];
  let commits = 0;
  let fail = false;
  const auth = { currentUser: { uid: 'a', displayName: 'Full Google Name', photoURL: 'https://lh3.googleusercontent.com/a/avatar' } };
  const sdk = {
    doc: (_, ...path) => path.join('/'),
    serverTimestamp: () => 'server-time',
    writeBatch: () => ({
      set: (path, data) => writes.push({ path, data }),
      async commit() { commits++; if (fail) throw new Error('permission-denied'); },
    }),
  };
  const client = createSolverClient({}, auth, sdk, SettingsStorage.decode);
  const settings = { markedItems: { puzzleA: true, puzzleB: false }, fogOfWar: true, center: [1, 2] };
  const values = SettingsStorage.encode(settings);
  await client.writeSettings('a', values);
  assert.equal(commits, 1);
  assert.deepEqual(writes, [
    { path: 'users/a/settings/ootss', data: { values, updatedAt: 'server-time' } },
    { path: 'puzzleSolvers/a', data: { displayName: auth.currentUser.displayName, photoURL: auth.currentUser.photoURL, solved: ['puzzleA'] } },
  ]);
  await client.writeSettings('a', SettingsStorage.encode({ markedItems: { puzzleB: true } }));
  assert.deepEqual(writes.at(-1).data.solved, ['puzzleB']);
  await client.writeSettings('a', SettingsStorage.encode({}));
  assert.deepEqual(writes.at(-1).data.solved, []);
  fail = true;
  await assert.rejects(client.writeSettings('a', values), /permission-denied/);
  auth.currentUser = { uid: 'b' };
  assert.throws(() => client.writeSettings('a', values), /account changed/);
  auth.currentUser = null;
  assert.throws(() => client.profile({}), /Sign in/);
});

test('solver subscriptions filter by the canonical puzzle ID, report errors, and unsubscribe', async () => {
  const { createSolverClient } = await import('../js/solver_client.mjs');
  let callback;
  let query;
  let stopped = false;
  const sdk = {
    collection: (_, name) => name,
    where: (...where) => ({ where }), limit: limit => ({ limit }),
    query: (...args) => args,
    onSnapshot(source, options, update) { query = source; callback = update; return () => { stopped = true; }; },
  };
  const client = createSolverClient({}, {}, sdk);
  let result;
  let error;
  const stop = client.listen('puzzleA', (users, fromCache) => { result = { users, fromCache }; }, failure => { error = failure; });
  assert.deepEqual(query, ['puzzleSolvers', { where: ['solved', 'array-contains', 'puzzleA'] }, { limit: 10000 }]);
  const document = (id, displayName) => ({ id, data: () => ({ displayName, photoURL: '' }) });
  callback({ docs: [document('b', 'Zoe Smith'), document('a', 'Alice Smith')], metadata: { fromCache: true } });
  assert.deepEqual(result, { users: [
    { uid: 'a', displayName: 'Alice Smith', photoURL: '' },
    { uid: 'b', displayName: 'Zoe Smith', photoURL: '' },
  ], fromCache: true });
  callback({ docs: [{ data: () => ({ displayName: 7 }) }], metadata: {} });
  assert.match(error.message, /invalid format/);
  callback({ docs: Array(10000), metadata: {} });
  assert.match(error.message, /display limit/);
  stop();
  assert.equal(stopped, true);
});

test('publishing restored progress does not overwrite unchanged private settings, including on retry', async () => {
  const { createSolverClient } = await import('../js/solver_client.mjs');
  const paths = [];
  let fail = true;
  const sdk = {
    doc: (_, ...path) => path.join('/'), serverTimestamp: () => 'server-time',
    writeBatch: () => ({
      set: path => paths.push(path),
      async commit() { if (fail) throw new Error('permission-denied'); },
    }),
  };
  const client = createSolverClient({}, { currentUser: { uid: 'a', displayName: 'Player' } }, sdk, SettingsStorage.decode);
  const initial = client.restore('a', { markedItems: { old: true } });
  const values = SettingsStorage.encode(initial);
  await assert.rejects(client.writeSettings('a', values), /permission-denied/);
  fail = false;
  await client.writeSettings('a', values);
  assert.deepEqual(paths, ['puzzleSolvers/a', 'puzzleSolvers/a']);
  paths.length = 0;
  await client.writeSettings('a', SettingsStorage.encode({ markedItems: { changed: true } }));
  await client.writeSettings('a', values);
  assert.deepEqual(paths, ['users/a/settings/ootss', 'puzzleSolvers/a', 'users/a/settings/ootss', 'puzzleSolvers/a']);
});
