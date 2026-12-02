const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const Notebook = require('../js/notebook_data.js');
const Settings = require('../js/settings_sync.js');

const configs = {
  top: { grid: [2, 2], size: [4, 2], corner: [0, 0], addressPrefix: 'O', addressOrigin: [0, 0] },
  lower: { grid: [2, 2], size: [4, 2], corner: [0, 0], addressPrefix: 'OL', addressOrigin: [0, 0] },
};
const puzzle = (name, x, layer = 'top') => ({ properties: { type: 'Level_Entry', name, layer }, geometry: { coordinates: [x, 0] } });

test('notebook filters share canonical solved/working flags and visibility across map layers', () => {
  const model = new Notebook.Model({
    features: [puzzle('alpha@one', 0), puzzle('alpha@two', 1), puzzle('beta', 2), puzzle('gamma', 0, 'lower')],
    configs, completionId: name => name.split('@')[0], layerForFeature: feature => feature.properties.layer,
  });
  const settings = { fogOfWar: true, workingItems: { alpha: true, beta: true }, markedItems: { alpha: true }, revealedScreens: { 'O+00+00': true, 'OL+00+00': true } };
  const ids = filter => model.list(settings, filter).map(puzzle => puzzle.id);
  assert.equal(model.puzzles.size, 3);
  assert.deepEqual(ids('working'), ['alpha', 'beta']);
  assert.deepEqual(ids('solved'), ['alpha']);
  assert.deepEqual(ids('unsolved'), ['gamma']);
  assert.deepEqual(ids('all'), ['alpha', 'gamma']);
  assert.deepEqual(model.list(settings, 'all', ' LOWER ').map(puzzle => puzzle.id), ['gamma']);
  settings.fogOfWar = false;
  assert.deepEqual(ids('unsolved'), ['beta', 'gamma']);
  assert.throws(() => model.list(settings, 'invalid'), /Unknown notebook filter/);
  assert.deepEqual(Settings.decode(Settings.encode(settings)).workingItems, settings.workingItems);
  assert.throws(() => Settings.validate({ workingItems: { alpha: 1 } }), /boolean/);
});

test('notebooks preserve private notes and normalized colored lines through cloud encoding', () => {
  const state = { notes: 'Try red first\nthen blue.', images: [{ id: 'my-copy', name: 'Step 1' }], drawings: {
    screenshot: [{ color: Notebook.colors[0], width: 4, points: [[0, 0], [1, 0.5]] }],
    'my-copy': [{ color: Notebook.colors[1], width: 2, points: [[0.2, 0.3]] }],
  } };
  assert.deepEqual(Notebook.validate(Settings.decode(Settings.encode(state))), state);
  for (const invalid of [
    { ...state, notes: 'x'.repeat(20001) },
    { ...state, images: [{ id: 'screenshot', name: 'reserved' }] },
    { ...state, images: [{ id: '../other', name: 'bad path' }] },
    { ...state, images: [...state.images, ...state.images] },
    { ...state, drawings: { missing: [] } },
    { ...state, drawings: { screenshot: [{ color: 'javascript:bad', width: 4, points: [[0, 0]] }] } },
    { ...state, drawings: { screenshot: [{ color: Notebook.colors[0], width: 4, points: [[Infinity, 0]] }] } },
    { ...state, drawings: { screenshot: Array.from({ length: 1001 }, () => state.drawings.screenshot[0]) } },
    { ...state, extra: true },
  ]) assert.throws(() => Notebook.validate(invalid));
});

test('a puzzle with multiple entrances stays visible if any entrance is revealed', () => {
  const model = new Notebook.Model({
    features: [puzzle('alpha@hidden', 2), puzzle('alpha@visible', 0)], configs,
    completionId: name => name.split('@')[0], layerForFeature: feature => feature.properties.layer,
  });
  const settings = { fogOfWar: true, revealedScreens: { 'O+00+00': true } };
  assert.equal(model.list(settings, 'unsolved').length, 1);
  assert.equal(model.get('alpha', settings).feature.properties.name, 'alpha@visible');
});

test('personal image payloads reject non-raster URLs and over-limit dimensions or document sizes', () => {
  const image = { dataUrl: 'data:image/webp;base64,AAAA', width: 2048, height: 1024 };
  assert.equal(Notebook.validateImage(image), image);
  for (const invalid of [
    { ...image, dataUrl: 'data:image/svg+xml;base64,AAAA' },
    { ...image, dataUrl: `data:image/png;base64,${'A'.repeat(850000)}` },
    { ...image, width: 2049 }, { ...image, height: 0 }, { ...image, width: 12.5 },
  ]) assert.throws(() => Notebook.validateImage(invalid));
});

test('cloud notebook paths are private and image removal is atomic with gallery updates', async () => {
  const { createNotebookClient } = await import('../js/notebook_client.mjs');
  const auth = { currentUser: { uid: 'owner' } };
  const writes = [];
  let commits = 0;
  let failure = false;
  let exists = false;
  let fromCache = false;
  const values = Settings.encode(Notebook.empty());
  const sdk = {
    doc: (_, ...path) => path.join('/'), serverTimestamp: () => 'server-time',
    getDoc: async path => ({ exists: () => exists, metadata: { fromCache }, data: () => path.endsWith('image-1') ? { dataUrl: 'test' } : { values } }),
    setDoc: async (path, data) => writes.push({ path, data }),
    writeBatch: () => ({
      set: (path, data) => writes.push({ path, data }),
      delete: path => writes.push({ deleted: path }),
      async commit() { commits++; if (failure) throw new Error('permission-denied'); },
    }),
  };
  const client = createNotebookClient({}, auth, sdk, Settings.decode);
  assert.equal(await client.read('owner', 'a/b'), null);
  fromCache = true;
  await assert.rejects(client.read('owner', 'a/b'), /Reconnect/);
  exists = true;
  assert.deepEqual(await client.read('owner', 'a/b'), Notebook.empty());
  await client.write('owner', 'a/b', values, ['image-1']);
  assert.equal(commits, 1);
  assert.deepEqual(writes, [
    { path: 'users/owner/notebooks/a%2Fb', data: { values, updatedAt: 'server-time' } },
    { deleted: 'users/owner/notebooks/a%2Fb/notebookImages/image-1' },
  ]);
  await client.writeImage('owner', 'a/b', 'image-1', { dataUrl: 'test' });
  assert.equal(writes.at(-1).path, 'users/owner/notebooks/a%2Fb/notebookImages/image-1');
  failure = true;
  await assert.rejects(client.write('owner', 'a/b', values), /permission-denied/);
  auth.currentUser = { uid: 'other' };
  await assert.rejects(client.write('owner', 'a/b', values), /account changed/);
  await assert.rejects(client.read('owner', 'a/b'), /account changed/);
  await assert.rejects(client.readImage('owner', 'a/b', 'image-1'), /account changed/);
  await assert.rejects(client.writeImage('owner', 'a/b', 'image-1', {}), /account changed/);
});

test('guest storage can recover after its initial IndexedDB open fails', async () => {
  let attempts = 0;
  const context = {
    SettingsStorage: Settings,
    indexedDB: {
      open() {
        const request = {};
        const fail = ++attempts === 1;
        queueMicrotask(() => {
          if (fail) { request.error = new Error('storage-denied'); request.onerror(); }
          else {
            request.result = { transaction: () => ({ objectStore: () => ({
              get() { const read = {}; queueMicrotask(() => read.onsuccess()); return read; },
            }) }) };
            request.onsuccess();
          }
        });
        return request;
      },
    },
  };
  const store = vm.runInNewContext(fs.readFileSync(require.resolve('../js/notebook_guest.js'), 'utf8') + '\nGuestNotebooks.create();', context);
  await assert.rejects(store.read('puzzle-a'), /storage-denied/);
  assert.equal(await store.read('puzzle-a'), null);
  assert.equal(attempts, 2);
});
