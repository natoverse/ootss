const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

function fixture(user = { uid: 'a' }) {
  function element(tag) {
    return {
      tag, children: [], attributes: {}, listeners: {}, textContent: '',
      appendChild(child) { this.children.push(child); },
      replaceChildren() { this.children = []; },
      setAttribute(key, value) { this.attributes[key] = value; },
      addEventListener(event, callback) { this.listeners[event] = callback; },
    };
  }
  const context = vm.createContext({ URL, document: { createElement: element }, console: { error() {} } });
  const avatars = vm.runInContext(fs.readFileSync(require.resolve('../js/solver_avatars.js'), 'utf8') + '\nSolverAvatars;', context);
  const callbacks = [];
  let stops = 0;
  const account = { user, client: { solvers: {
    listen(id, update, error) { callbacks.push({ id, update, error }); return () => { stops++; }; },
  } } };
  const root = element('div');
  return { avatars, account, root, callbacks, stops: () => stops };
}

test('solver avatars use Google photos and full-name hover labels, with safe initials fallbacks', () => {
  const f = fixture();
  const stop = f.avatars.mount(f.root, f.account, 'canonical-puzzle');
  assert.equal(f.callbacks[0].id, 'canonical-puzzle');
  f.callbacks[0].update([
    { displayName: 'Full Google Name', photoURL: 'https://lh3.googleusercontent.com/a/photo' },
    { displayName: 'No Photo', photoURL: '' },
    { displayName: '<img onerror=alert(1)>', photoURL: 'https://googleusercontent.com.evil.test/photo' },
  ], false);
  const [, avatar, missing, unsafe] = f.root.children;
  assert.equal(avatar.title, 'Full Google Name');
  assert.equal(avatar.attributes['aria-label'], 'Full Google Name');
  assert.equal(avatar.children[0].src, 'https://lh3.googleusercontent.com/a/photo');
  assert.equal(avatar.children[0].alt, 'Full Google Name');
  assert.equal(missing.textContent, 'NP');
  assert.equal(unsafe.children.length, 0);
  assert.equal(unsafe.title, '<img onerror=alert(1)>');
  avatar.children[0].listeners.error();
  assert.equal(avatar.textContent, 'FG');
  stop();
  assert.equal(f.stops(), 1);
  const original = f.root.children;
  f.callbacks[0].update([], false);
  assert.equal(f.root.children, original, 'closed popups ignore late updates');
});

test('guests, cached empty results and errors are explicit; retry replaces the subscription', () => {
  const guest = fixture(null);
  guest.avatars.mount(guest.root, guest.account, 'puzzle');
  assert.match(guest.root.children[0].textContent, /Sign in with Google/);
  assert.equal(guest.callbacks.length, 0);
  const f = fixture();
  f.avatars.mount(f.root, f.account, 'puzzle');
  f.callbacks[0].update([], true);
  assert.match(f.root.children[0].textContent, /No cached solvers/);
  f.callbacks[0].update([], false);
  assert.equal(f.root.children[0].textContent, 'No solvers yet.');
  f.callbacks[0].error(new Error('permission-denied'));
  assert.match(f.root.children[0].textContent, /permission-denied/);
  f.root.children[1].listeners.click();
  assert.equal(f.stops(), 1);
  assert.equal(f.callbacks.length, 2);
});
