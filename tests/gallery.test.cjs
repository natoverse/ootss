const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

function gallery(open) {
  const classes = new Set(open ? ['open'] : []);
  let listener;
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const start = html.indexOf('function isGalleryOpen()');
  const end = html.indexOf('//----------------------------------------', start);
  vm.runInNewContext(html.slice(start, end), {
    document: {
      getElementById: () => ({ classList: {
        contains: name => classes.has(name), remove: name => classes.delete(name),
      } }),
      addEventListener(type, handler, capture) { listener = { type, handler, capture }; },
    },
  });
  return {
    open: () => classes.has('open'),
    press(key) {
      const event = { key, prevented: false, stopped: false,
        preventDefault() { this.prevented = true; },
        stopPropagation() { this.stopped = true; },
      };
      assert.equal(listener.type, 'keydown');
      assert.equal(listener.capture, true, 'Escape must run before notebook inputs stop bubbling');
      listener.handler(event);
      return event;
    },
  };
}

test('Escape closes the full-screen puzzle image before focused notebook controls handle it', () => {
  const view = gallery(true);
  const event = view.press('Escape');
  assert.equal(view.open(), false);
  assert.equal(event.prevented, true);
  assert.equal(event.stopped, true);
});

test('Escape never opens a closed gallery or intercepts unrelated keyboard actions', () => {
  const closed = gallery(false);
  assert.equal(closed.press('Escape').prevented, false);
  assert.equal(closed.open(), false);
  const open = gallery(true);
  assert.equal(open.press('Enter').stopped, false);
  assert.equal(open.open(), true);
});
