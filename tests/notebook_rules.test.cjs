const assert = require('node:assert/strict');
const { test } = require('node:test');
const Notebook = require('../js/notebook_data.js');
const Settings = require('../js/settings_sync.js');

test('Firestore notebooks and image payloads are owner-only and bounded', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST,
}, async t => {
  function emulator(host) {
    const url = new URL(`http://${host}`);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use loopback emulators, never a live project.');
    return url.origin;
  }
  const auth = emulator(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const firestore = emulator(process.env.FIRESTORE_EMULATOR_HOST);
  const nameRoot = 'projects/demo-ootss/databases/(default)/documents';
  const root = `${firestore}/v1/${nameRoot}`;
  async function account(email) {
    const response = await fetch(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'emulator-test-only', returnSecureToken: true }),
    });
    assert.equal(response.status, 200);
    const user = await response.json();
    const name = email.split('@')[0];
    const update = await fetch(`${auth}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: user.idToken, displayName: name, returnSecureToken: true }),
    });
    assert.equal(update.status, 200);
    const signin = await fetch(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'emulator-test-only', returnSecureToken: true }),
    });
    assert.equal(signin.status, 200);
    return { ...user, ...await signin.json(), name };
  }
  const owner = await account('notebook-owner@example.test');
  const other = await account('notebook-other@example.test');
  async function request(path, method, user, body) {
    return fetch(`${root}${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.idToken}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  const path = `/users/${owner.localId}/notebooks/puzzle-a`;
  const imagePath = `${path}/notebookImages/image-1`;
  const fields = data => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, typeof value === 'string' ? { stringValue: value } : { integerValue: String(value) }]));
  function stateWrite(values = Settings.encode(Notebook.empty())) {
    return {
      update: { name: `${nameRoot}${path}`, fields: { values: { mapValue: { fields: fields(values) } } } },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    };
  }
  const image = { dataUrl: 'data:image/webp;base64,AAAA', width: 2048, height: 1000 };
  const sharedPath = '/puzzleImages/puzzle-a/sharedImages/shared-1';
  const sharedDataPath = '/puzzleImages/puzzle-a/sharedImageData/shared-1';
  function sharedWrites(overrides = {}, dataOverrides = {}) {
    return [{
      update: { name: `${nameRoot}${sharedPath}`, fields: fields({ name: 'Updated puzzle', authorUid: owner.localId, authorName: owner.name, ...overrides }) },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    }, {
      update: { name: `${nameRoot}${sharedDataPath}`, fields: fields({ ...image, authorUid: owner.localId, ...dataOverrides }) },
    }];
  }
  await t.test('sharing is explicit, atomic, attributed to the authenticated user, and validates image limits', async () => {
    for (const writes of [
      sharedWrites().slice(0, 1), sharedWrites().slice(1),
      sharedWrites({ authorUid: other.localId }), sharedWrites({ authorName: 'Someone else' }),
      sharedWrites({}, { authorUid: other.localId }), sharedWrites({}, { width: 2049 }),
      sharedWrites({}, { dataUrl: 'data:image/svg+xml;base64,AAAA' }),
      sharedWrites({ extra: 'unexpected' }),
    ]) assert.equal((await request(':commit', 'POST', owner, { writes })).status, 403);
    assert.equal((await request(':commit', 'POST', null, { writes: sharedWrites() })).status, 403);
    const response = await request(':commit', 'POST', owner, { writes: sharedWrites() });
    assert.equal(response.status, 200, await response.text());
  });
  await t.test('other signed-in users can browse shared screenshots but cannot edit or remove them', async () => {
    for (const target of [sharedPath, sharedDataPath]) {
      assert.equal((await request(target, 'GET', other)).status, 200);
      assert.equal((await request(target, 'GET', null)).status, 403);
      assert.equal((await request(target, 'DELETE', other)).status, 403);
      assert.equal((await request(target, 'DELETE', owner)).status, 403, 'Removing just half of a shared image must fail');
    }
    assert.equal((await request(':commit', 'POST', owner, { writes: sharedWrites() })).status, 403, 'Shared originals cannot be overwritten');
    const query = limit => ({ structuredQuery: {
      from: [{ collectionId: 'sharedImages' }], orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit,
    } });
    assert.equal((await request('/puzzleImages/puzzle-a:runQuery', 'POST', other, query(20))).status, 200);
    assert.equal((await request('/puzzleImages/puzzle-a:runQuery', 'POST', other, query(21))).status, 403);
    assert.equal((await request('/puzzleImages/puzzle-a:runQuery', 'POST', null, query(20))).status, 403);
    assert.equal((await request('/puzzleImages/puzzle-a/sharedImageData', 'GET', other)).status, 403, 'Payloads must be loaded individually');
    const writes = [{ delete: `${nameRoot}${sharedPath}` }, { delete: `${nameRoot}${sharedDataPath}` }];
    assert.equal((await request(':commit', 'POST', other, { writes })).status, 403);
    assert.equal((await request(':commit', 'POST', owner, { writes })).status, 200);
  });
  await t.test('owners save, reopen, and remove their own notebooks and images', async () => {
    const response = await request(':commit', 'POST', owner, { writes: [stateWrite()] });
    assert.equal(response.status, 200, await response.text());
    assert.equal((await request(path, 'GET', owner)).status, 200);
    assert.equal((await request(imagePath, 'PATCH', owner, { fields: fields(image) })).status, 200);
    assert.equal((await request(imagePath, 'GET', owner)).status, 200);
  });
  await t.test('another account and anonymous users cannot read, overwrite, delete, or list private data', async () => {
    for (const user of [other, null]) {
      for (const target of [path, imagePath]) {
        assert.equal((await request(target, 'GET', user)).status, 403);
        assert.equal((await request(target, 'DELETE', user)).status, 403);
      }
      assert.equal((await request(':commit', 'POST', user, { writes: [stateWrite()] })).status, 403);
      assert.equal((await request(imagePath, 'PATCH', user, { fields: fields(image) })).status, 403);
      assert.equal((await request(`${path}/notebookImages`, 'GET', user)).status, 403);
      assert.equal((await request(':runQuery', 'POST', user, { structuredQuery: {
        from: [{ collectionId: 'notebookImages', allDescendants: true }], limit: 10,
      } })).status, 403);
    }
  });
  await t.test('invalid notebook shapes and over-limit payloads are rejected', async () => {
    const valid = Settings.encode(Notebook.empty());
    for (const values of [
      { ...valid, extra: 'private' }, { ...valid, notes: 'x'.repeat(150001) },
      { ...valid, images: 'x'.repeat(20001) }, { ...valid, drawings: 'x'.repeat(600001) },
      { notes: '"missing fields"' },
    ]) assert.equal((await request(':commit', 'POST', owner, { writes: [stateWrite(values)] })).status, 403);
    for (const invalid of [
      { ...image, extra: 'private' }, { ...image, width: 2049 }, { ...image, height: 0 },
      { ...image, dataUrl: 'data:image/svg+xml;base64,AAAA' },
      { ...image, dataUrl: `data:image/png;base64,${'A'.repeat(850000)}` },
    ]) assert.equal((await request(imagePath, 'PATCH', owner, { fields: fields(invalid) })).status, 403);
  });
  await t.test('deleting an image and updating its gallery succeeds in one owner batch', async () => {
    const response = await request(':commit', 'POST', owner, { writes: [stateWrite(), { delete: `${nameRoot}${imagePath}` }] });
    assert.equal(response.status, 200, await response.text());
    assert.equal((await request(imagePath, 'GET', owner)).status, 404);
    assert.equal((await request(path, 'DELETE', owner)).status, 200);
  });
});
