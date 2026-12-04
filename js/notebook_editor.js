const NotebookEditor = (() => {
  function point(event, bounds) {
    return [event.clientX - bounds.left, event.clientY - bounds.top]
      .map((value, index) => Math.round(Math.max(0, Math.min(1, value / (index ? bounds.height : bounds.width))) * 10000) / 10000);
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      if (/^https?:/.test(url)) image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The image could not load for drawing. Reconnect and retry, or upload a screenshot.'));
      image.src = url;
    });
  }

  function blob(canvas, type = 'image/png', quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('The image could not be encoded.')), type, quality);
    });
  }

  async function encodeImage(source) {
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    if (!width || !height || width * height > 40000000) throw new Error('Images must contain at most 40 megapixels.');
    const canvas = document.createElement('canvas');
    let scale = Math.min(1, 2048 / Math.max(width, height));
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      const encoded = await blob(canvas, 'image/webp', attempt ? 0.8 : 0.9);
      if (encoded.size <= NotebookData.maxImageBytes) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(encoded);
        });
        return NotebookData.validateImage({ dataUrl, width: canvas.width, height: canvas.height });
      }
      scale *= 0.85;
    }
    throw new Error('This image could not fit the 600 KiB limit. Try a smaller or simpler image.');
  }

  class Sketch {
    constructor(canvas, onStroke, onError) {
      this.canvas = canvas;
      this.onStroke = onStroke;
      this.onError = onError;
      this.color = NotebookData.colors[0];
      this.width = 4;
      this.enabled = true;
      this.strokes = [];
      canvas.addEventListener('pointerdown', event => {
        if (!this.enabled || !this.image || event.button !== 0 || this.pending) return;
        event.preventDefault();
        this.pointer = event.pointerId;
        canvas.setPointerCapture(event.pointerId);
        this.pending = { color: this.color, width: this.width, points: [point(event, canvas.getBoundingClientRect())] };
        this.render();
      });
      canvas.addEventListener('pointermove', event => {
        if (!this.pending || this.pointer !== event.pointerId) return;
        const next = point(event, canvas.getBoundingClientRect());
        const previous = this.pending.points.at(-1);
        if (Math.hypot(next[0] - previous[0], next[1] - previous[1]) < 0.001) return;
        if (this.pending.points.length >= 10000) {
          this.finish();
          onError(new Error('This line is too long. Start another line.'));
          return;
        }
        this.pending.points.push(next);
        this.render();
      });
      canvas.addEventListener('pointerup', event => { if (this.pointer === event.pointerId) this.finish(); });
      canvas.addEventListener('pointercancel', () => { this.pending = null; this.render(); });
      canvas.addEventListener('lostpointercapture', () => this.finish());
    }

    finish() {
      if (!this.pending) return;
      const stroke = this.pending;
      this.pending = null;
      try { this.onStroke(stroke); }
      catch (error) { this.onError(error); }
      this.render();
    }

    setImage(image, strokes = []) {
      this.pending = null;
      this.image = image;
      this.strokes = strokes;
      this.canvas.width = image ? image.naturalWidth || image.width : 1;
      this.canvas.height = image ? image.naturalHeight || image.height : 1;
      this.canvas.hidden = !image;
      this.render();
    }

    render() {
      const canvas = this.canvas;
      const context = canvas.getContext('2d');
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!this.image) return;
      context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
      for (const stroke of [...this.strokes, ...(this.pending ? [this.pending] : [])]) {
        context.strokeStyle = context.fillStyle = stroke.color;
        context.lineWidth = stroke.width * Math.max(canvas.width, canvas.height) / 1000;
        context.lineCap = context.lineJoin = 'round';
        context.beginPath();
        stroke.points.forEach(([x, y], index) => context[index ? 'lineTo' : 'moveTo'](x * canvas.width, y * canvas.height));
        context.stroke();
        if (stroke.points.length === 1) {
          context.beginPath();
          context.arc(stroke.points[0][0] * canvas.width, stroke.points[0][1] * canvas.height, context.lineWidth / 2, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
  }

  class Editor {
    constructor({ root, account, screenshot, onMap, onNotebook }) {
      this.root = root;
      this.account = account;
      this.screenshot = screenshot;
      this.sessions = new Map();
      this.loaded = new Set();
      this.operations = new Set();
      this.generation = 0;
      this.imageGeneration = 0;
      this.notes = root.querySelector('[data-editor-notes]');
      this.status = root.querySelector('[data-editor-status]');
      this.imageStatus = root.querySelector('[data-editor-image-status]');
      this.gallery = root.querySelector('[data-editor-gallery]');
      this.upload = root.querySelector('[data-editor-upload]');
      this.communityStatus = root.querySelector('[data-editor-community-status]');
      this.canvas = root.querySelector('canvas');
      this.sketch = new Sketch(this.canvas, stroke => {
        const strokes = [...(this.session.state.drawings[this.imageId] || []), stroke];
        this.changeDrawing(strokes);
      }, error => this.error(error));
      const guest = GuestNotebooks.create();
      const uid = account.user?.uid;
      const cloud = account.client?.notebooks;
      this.shared = cloud;
      this.store = uid ? {
        read: puzzle => cloud.read(uid, puzzle),
        write: (puzzle, values, deleted) => cloud.write(uid, puzzle, values, deleted),
        readImage: (puzzle, id) => cloud.readImage(uid, puzzle, id),
        writeImage: (puzzle, id, data) => cloud.writeImage(uid, puzzle, id, data),
      } : guest;
      this.notes.addEventListener('input', () => {
        if (!this.session) return;
        this.session.state.notes = this.notes.value;
        this.save();
      });
      root.querySelector('[data-editor-draw]').addEventListener('change', event => {
        this.sketch.finish();
        this.sketch.enabled = event.target.checked && !this.imageId?.startsWith('shared:');
        this.canvas.classList.toggle('drawing-disabled', !event.target.checked);
      });
      root.querySelector('[data-editor-width]').addEventListener('change', event => { this.sketch.width = Number(event.target.value); });
      const colors = root.querySelector('[data-editor-colors]');
      const names = ['Red', 'Blue', 'Green', 'Orange', 'Black', 'White'];
      NotebookData.colors.forEach((color, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.style.backgroundColor = color;
        button.setAttribute('aria-label', names[index]);
        button.setAttribute('aria-pressed', String(index === 0));
        button.addEventListener('click', () => {
          this.sketch.color = color;
          colors.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
        });
        colors.appendChild(button);
      });
      const action = (name, callback) => root.querySelector(`[data-editor-action="${name}"]`).addEventListener('click', callback);
      action('map', () => onMap(this.puzzle));
      action('notebook', onNotebook);
      action('retry', () => this.session ? this.persist(true) : this.open(this.puzzle));
      action('save', () => this.persist(Boolean(this.session?.sync.status().error)));
      action('undo', () => this.changeDrawing((this.session.state.drawings[this.imageId] || []).slice(0, -1)));
      action('clear', () => { if (confirm('Clear lines on this image?')) this.changeDrawing([]); });
      action('duplicate', () => this.operation(() => this.duplicate()));
      action('remove', () => this.operation(() => this.remove()));
      action('copy', () => this.copy());
      action('download', () => this.download());
      action('reload-image', () => this.selectImage(this.imageId));
      action('reload-shared', () => this.loadShared(this.session));
      action('more-shared', () => this.loadShared(this.session, true));
      this.upload.addEventListener('change', () => {
        const files = [...this.upload.files];
        this.upload.value = '';
        this.operation(() => this.importFiles(files));
      });
      root.addEventListener('paste', event => {
        const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
        if (files.length && this.session) {
          event.preventDefault();
          this.operation(() => this.importFiles(files));
        }
      });
      root.addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          this.persist(Boolean(this.session?.sync.status().error));
        }
        event.stopPropagation();
      });
      window.addEventListener('beforeunload', event => {
        this.sketch.finish();
        for (const session of this.loaded) session.sync.send();
        if (this.operations.size || [...this.loaded].some(session => {
          const status = session.sync.status();
          return session.invalid || status.dirty || status.pending || status.error;
        })) {
          event.preventDefault();
          event.returnValue = '';
        }
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.sketch.finish();
          for (const session of this.loaded) session.sync.send();
        }
      });
    }

    error(error, retry = false) {
      console.error('Notebook error:', error);
      this.status.textContent = `Notebook: ${error.message || String(error)}`;
      this.status.classList.add('notebook-error');
      this.root.querySelector('[data-editor-action="retry"]').hidden = !retry;
    }

    showStatus() {
      if (!this.active || !this.session) return;
      const status = this.session.sync.status();
      if (status.error) { this.error(status.error, true); return; }
      if (this.session.invalid) return;
      this.status.classList.remove('notebook-error');
      this.root.querySelector('[data-editor-action="retry"]').hidden = true;
      this.status.textContent = this.operations.size ? 'Saving image changes. Keep this page open...'
        : status.dirty || status.pending ? 'Saving notebook...'
          : this.account.user ? 'Private notebook saved to your Google account.' : 'Guest notebook saved only in this browser.';
    }

    async sessionFor(puzzle) {
      if (!this.sessions.has(puzzle.id)) {
        const promise = this.store.read(puzzle.id).then(data => {
          const state = NotebookData.validate(data || NotebookData.empty());
          const session = { puzzle, state, images: new Map(), deleted: new Set(), invalid: false, shared: new Map(), sharedCursor: null, sharedMore: false, sharedLoading: false, sharedRevision: 0 };
          session.sync = new SettingsStorage.Sync({
            initial: state,
            write: async values => {
              const next = NotebookData.validate(SettingsStorage.decode(values));
              const deleted = [...session.deleted].filter(id => !next.images.some(image => image.id === id));
              await this.store.write(puzzle.id, values, deleted);
              for (const id of deleted) session.deleted.delete(id);
            },
            onStatus: () => { if (this.session === session) this.showStatus(); },
          });
          this.loaded.add(session);
          return session;
        }).catch(error => { this.sessions.delete(puzzle.id); throw error; });
        this.sessions.set(puzzle.id, promise);
      }
      return this.sessions.get(puzzle.id);
    }

    async open(puzzle) {
      this.hide();
      const generation = ++this.generation;
      this.active = true;
      this.puzzle = puzzle;
      this.session = null;
      this.status.classList.remove('notebook-error');
      this.root.querySelector('[data-editor-action="retry"]').hidden = true;
      this.status.textContent = 'Loading private notebook...';
      this.notes.value = '';
      this.notes.disabled = true;
      this.gallery.replaceChildren();
      this.communityStatus.textContent = '';
      this.sketch.setImage(null);
      this.updateControls();
      try {
        const session = await this.sessionFor(puzzle);
        if (generation !== this.generation) return;
        this.session = session;
        this.notes.value = session.state.notes;
        this.notes.disabled = false;
        this.renderGallery();
        this.showStatus();
        this.loadShared(session);
        await this.selectImage(this.screenshot(puzzle) ? 'screenshot' : session.state.images[0]?.id || 'screenshot');
      } catch (error) { if (generation === this.generation) this.error(error, true); }
    }

    hide() {
      this.sketch.finish();
      this.active = false;
      this.generation++;
      this.imageGeneration++;
    }

    save(session = this.session) {
      if (!session) return;
      try {
        NotebookData.validate(session.state);
        session.sync.save(session.state);
        session.invalid = false;
        if (session === this.session) this.showStatus();
      } catch (error) {
        session.invalid = true;
        if (session === this.session) this.error(error);
        else console.error('Notebook draft is invalid:', error);
      }
    }

    async persist(retry = false) {
      if (!this.session) return;
      this.sketch.finish();
      const session = this.session;
      this.save(session);
      if (session.invalid) return;
      if (retry) session.sync.retry();
      try { await session.sync.flush(); }
      catch (error) { if (this.session === session) this.error(error, true); }
    }

    async flush() {
      this.sketch.finish();
      await Promise.all([...this.operations]);
      if ([...this.loaded].some(session => session.invalid)) throw new Error('A notebook has unsaved invalid changes. Resolve its error before signing out.');
      await Promise.all([...this.loaded].map(session => session.sync.flush()));
    }

    changeDrawing(strokes) {
      if (!this.session || !this.sketch.image || this.imageId?.startsWith('shared:')) return;
      const state = { ...this.session.state, drawings: { ...this.session.state.drawings, [this.imageId]: strokes } };
      NotebookData.validate(state);
      this.session.state = state;
      this.sketch.strokes = strokes;
      this.sketch.render();
      this.save();
      this.updateControls();
    }

    renderGallery() {
      this.gallery.replaceChildren();
      const images = [...(this.screenshot(this.puzzle) ? [{ id: 'screenshot', name: 'Puzzle Screenshot' }] : []), ...this.session.state.images,
        ...[...this.session.shared.values()].map(image => ({ id: `shared:${image.id}`, name: `Community: ${image.name}`, authorName: image.authorName }))];
      for (const image of images) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = image.name;
        if (image.authorName) button.title = `Shared by ${image.authorName}. Duplicate to draw privately.`;
        button.setAttribute('aria-pressed', String(this.imageId === image.id));
        button.dataset.imageId = image.id;
        button.addEventListener('click', () => this.selectImage(image.id));
        this.gallery.appendChild(button);
      }
      this.updateControls();
    }

    async selectImage(id) {
      if (!this.session) return;
      this.sketch.finish();
      const generation = ++this.imageGeneration;
      const session = this.session;
      this.imageId = id;
      this.sketch.enabled = false;
      this.sketch.setImage(null);
      this.imageStatus.hidden = false;
      this.imageStatus.textContent = 'Loading image...';
      this.gallery.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.imageId === id)));
      this.updateControls();
      try {
        let url;
        if (id === 'screenshot') url = this.screenshot(session.puzzle);
        else {
          let image = session.images.get(id);
          if (!image) {
            const data = id?.startsWith('shared:')
              ? await this.shared.readSharedImage(session.puzzle.id, id.slice(7))
              : await this.store.readImage(session.puzzle.id, id);
            image = NotebookData.validateImage(data);
            session.images.set(id, image);
          }
          url = image.dataUrl;
        }
        if (!url) {
          if (generation === this.imageGeneration) this.imageStatus.textContent = 'No bundled screenshot is available. Upload an image to start drawing.';
          return;
        }
        const image = await loadImage(url);
        if (generation !== this.imageGeneration || !this.active) return;
        const shared = id.startsWith('shared:');
        this.sketch.setImage(image, shared ? [] : session.state.drawings[id] || []);
        this.sketch.enabled = !shared && this.root.querySelector('[data-editor-draw]').checked;
        this.imageStatus.hidden = !shared;
        if (shared) this.imageStatus.textContent = 'Community screenshot: duplicate this image to draw on your own private copy.';
        this.updateControls();
        this.showStatus();
      } catch (error) {
        if (generation === this.imageGeneration) {
          this.imageStatus.textContent = error.message || String(error);
          this.error(error);
          this.updateControls();
        }
      }
    }

    updateControls() {
      const ready = Boolean(this.session);
      const image = Boolean(this.sketch.image);
      const busy = this.operations.size > 0;
      const shared = this.imageId?.startsWith('shared:');
      const sharedImage = shared ? this.session?.shared.get(this.imageId.slice(7)) : null;
      this.upload.disabled = !ready || busy;
      for (const name of ['duplicate', 'copy', 'download', 'undo', 'clear']) {
        this.root.querySelector(`[data-editor-action="${name}"]`).disabled = !image || busy;
      }
      for (const name of ['undo', 'clear']) {
        this.root.querySelector(`[data-editor-action="${name}"]`).disabled ||= shared || !(this.session?.state.drawings[this.imageId]?.length);
      }
      this.root.querySelector('[data-editor-draw]').disabled = Boolean(shared);
      this.root.querySelector('[data-editor-action="remove"]').disabled = !ready || busy || (shared
        ? !sharedImage || sharedImage.authorUid !== this.account.user?.uid
        : !this.session.state.images.some(image => image.id === this.imageId));
      this.root.querySelector('[data-editor-action="save"]').disabled = !ready;
      this.root.querySelector('[data-editor-action="reload-image"]').disabled = !ready || busy;
      this.root.querySelector('[data-editor-action="reload-shared"]').disabled = !ready || !this.account.user || this.session.sharedLoading;
      this.root.querySelector('[data-editor-action="more-shared"]').hidden = !this.session?.sharedMore;
      this.root.querySelector('[data-editor-action="more-shared"]').disabled = !ready || this.session.sharedLoading;
    }

    async loadShared(session, more = false) {
      if (!session) return;
      if (!this.account.user) {
        this.communityStatus.textContent = 'Sign in with Google to view or share community screenshots.';
        return;
      }
      if (session.sharedLoading) return;
      const revision = session.sharedRevision;
      session.sharedLoading = true;
      if (this.session === session && this.active) {
        this.communityStatus.textContent = 'Loading community screenshots...';
        this.updateControls();
      }
      try {
        const page = await this.shared.listShared(session.puzzle.id, more ? session.sharedCursor : null);
        if (revision !== session.sharedRevision) return;
        if (!more) {
          session.shared.clear();
          for (const id of session.images.keys()) if (id.startsWith('shared:')) session.images.delete(id);
        }
        for (const image of page.images) session.shared.set(image.id, image);
        session.sharedCursor = page.cursor;
        session.sharedMore = page.hasMore;
        if (this.session === session && this.active) {
          this.communityStatus.textContent = `${session.shared.size} community screenshots${page.fromCache ? ' (cached; reconnect and reload for updates)' : ''}. Shared originals stay unchanged; duplicate to draw privately.`;
          this.renderGallery();
          if (this.imageId?.startsWith('shared:') && !session.shared.has(this.imageId.slice(7))) await this.selectImage('screenshot');
        }
      } catch (error) {
        console.error('Community screenshots failed:', error);
        if (this.session === session && this.active) this.communityStatus.textContent = `Community screenshots: ${error.message || String(error)}. Use Reload Community Screenshots to retry.`;
      } finally {
        session.sharedLoading = false;
        if (this.session === session && this.active) this.updateControls();
      }
    }

    confirmUpload() {
      const dialog = document.getElementById('image-upload-dialog');
      const share = dialog.querySelector('[name="share"]');
      share.checked = false;
      share.disabled = !this.account.user;
      dialog.querySelector('[data-upload-guest]').hidden = Boolean(this.account.user);
      dialog.returnValue = 'cancel';
      return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'upload' ? share.checked : null), { once: true });
        dialog.showModal();
      });
    }

    async operation(callback) {
      if (!this.session || this.operations.size) return;
      let operation;
      operation = Promise.resolve().then(callback);
      this.operations.add(operation);
      this.updateControls();
      this.showStatus();
      try { await operation; }
      catch (error) { this.error(error, Boolean(this.session?.sync.status().error)); }
      finally {
        this.operations.delete(operation);
        this.updateControls();
        if (!this.status.classList.contains('notebook-error')) this.showStatus();
      }
    }

    async addImage(session, data, name) {
      if (session.state.images.length >= NotebookData.maxImages) throw new Error('A puzzle gallery can contain at most 40 personal images. Remove an image first.');
      const id = crypto.randomUUID();
      await this.store.writeImage(session.puzzle.id, id, data);
      session.images.set(id, data);
      session.state.images.push({ id, name: name.slice(0, 120) });
      this.save(session);
      if (this.session === session && this.active) {
        this.renderGallery();
        await this.selectImage(id);
      }
    }

    async importFiles(files) {
      const session = this.session;
      if (!files.length) return;
      const shared = await this.confirmUpload();
      if (shared === null) return;
      if (!shared && session.state.images.length + files.length > NotebookData.maxImages) throw new Error('A puzzle gallery can contain at most 40 personal images.');
      for (const file of files) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
          throw new Error('Upload PNG, JPEG, or WebP files no larger than 20 MiB each.');
        }
        const url = URL.createObjectURL(file);
        try {
          const data = await encodeImage(await loadImage(url));
          const name = file.name || 'Pasted image';
          if (shared) {
            const id = crypto.randomUUID();
            await this.shared.shareImage(this.account.user.uid, session.puzzle.id, id, data, name);
            session.sharedRevision++;
            session.shared.set(id, { id, name: name.slice(0, 120), authorUid: this.account.user.uid, authorName: this.account.user.displayName });
            session.images.set(`shared:${id}`, data);
            if (this.session === session && this.active) {
              this.renderGallery();
              await this.selectImage(`shared:${id}`);
              this.communityStatus.textContent = 'Uploaded screenshot shared with all signed-in users.';
            }
          } else await this.addImage(session, data, name);
        }
        finally { URL.revokeObjectURL(url); }
      }
    }

    async duplicate() {
      this.sketch.finish();
      const session = this.session;
      await this.addImage(session, await encodeImage(this.canvas), `Copy ${session.state.images.length + 1}`);
    }

    async remove() {
      const session = this.session;
      const id = this.imageId;
      if (id?.startsWith('shared:')) {
        const shared = session.shared.get(id.slice(7));
        if (!shared || shared.authorUid !== this.account.user?.uid) throw new Error('Only the uploader can remove a community screenshot.');
        if (!confirm('Remove this community screenshot for ALL users? Private copies already made by other users will remain.')) return;
        await this.shared.deleteSharedImage(this.account.user.uid, session.puzzle.id, shared.id);
        session.sharedRevision++;
        session.shared.delete(shared.id);
        session.images.delete(id);
        if (this.session === session && this.active) {
          this.renderGallery();
          await this.selectImage('screenshot');
        }
        return;
      }
      const image = session.state.images.find(image => image.id === id);
      if (!image || !confirm(`Remove "${image.name}" and its lines from your gallery?`)) return;
      this.sketch.finish();
      session.deleted.add(id);
      session.state.images = session.state.images.filter(image => image.id !== id);
      delete session.state.drawings[id];
      this.save(session);
      this.renderGallery();
      await this.selectImage(this.screenshot(this.puzzle) ? 'screenshot' : session.state.images[0]?.id || 'screenshot');
      await session.sync.flush();
      session.images.delete(id);
    }

    async copy() {
      this.sketch.finish();
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('Image copying is unavailable in this browser. Use Download Image instead.');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob(this.canvas) })]);
        this.status.textContent = 'Image with lines copied to the clipboard.';
      } catch (error) { this.error(error); }
    }

    async download() {
      this.sketch.finish();
      try {
        const url = URL.createObjectURL(await blob(this.canvas));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${this.puzzle.id.replace(/[^A-Za-z0-9_-]/g, '_')}-${this.imageId}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) { this.error(error); }
    }
  }

  return { point, Sketch, Editor, encodeImage };
})();

if (typeof module !== 'undefined') module.exports = NotebookEditor;
