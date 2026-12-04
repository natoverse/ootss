const PuzzleNotebook = (() => {
  class Workspace {
    constructor({ model, account, getSettings, renderDetails, renderTitle, screenshot, goToPuzzle, closeMapPopup, messageBoard }) {
      this.model = model;
      this.account = account;
      this.getSettings = getSettings;
      this.renderDetails = renderDetails;
      this.renderTitle = renderTitle;
      this.goToPuzzle = goToPuzzle;
      this.closeMapPopup = closeMapPopup;
      this.messageBoard = messageBoard;
      this.view = 'map';
      this.filter = 'working';
      this.page = 0;
      this.pageSize = 24;
      this.root = document.getElementById('puzzle-notebook');
      this.editorRoot = document.getElementById('puzzle-editor');
      this.list = this.root.querySelector('[data-notebook-list]');
      this.search = this.root.querySelector('[data-notebook-search]');
      this.messageHome = messageBoard.root.parentElement;
      this.editor = new NotebookEditor.Editor({
        root: this.editorRoot, account, screenshot,
        onMap: puzzle => this.goTo(puzzle.id, puzzle), onNotebook: () => this.show('notebook'),
      });
      document.querySelectorAll('[data-workspace]').forEach(button => {
        button.disabled = false;
        button.addEventListener('click', () => button.dataset.workspace === 'editor' && this.editor.puzzle
          ? this.edit(this.editor.puzzle.id) : this.show(button.dataset.workspace));
      });
      this.root.querySelectorAll('[data-notebook-filter]').forEach(button => button.addEventListener('click', () => {
        this.filter = button.dataset.notebookFilter;
        this.page = 0;
        this.render();
      }));
      this.search.addEventListener('input', () => { this.page = 0; this.render(); });
      this.root.querySelectorAll('[data-notebook-page]').forEach(button => button.addEventListener('click', () => {
        this.page += button.dataset.notebookPage === 'next' ? 1 : -1;
        this.render();
        this.root.scrollTo({ top: 0 });
      }));
      this.root.addEventListener('keydown', event => event.stopPropagation());
      this.editorRoot.querySelector('[data-editor-action="discussion"]').addEventListener('click', () => {
        if (this.editor.puzzle?.address) this.attachDiscussion(this.editor.puzzle.address);
      });
      window.addEventListener('popstate', () => this.restoreRoute());
      this.restoreRoute();
    }

    restoreRoute() {
      const puzzle = new URL(location.href).searchParams.get('notebook');
      if (puzzle && puzzle !== 'list') this.edit(puzzle, false);
      else this.show(puzzle === 'list' ? 'notebook' : 'map', false);
    }

    route(value) {
      const url = new URL(location.href);
      if (value) url.searchParams.set('notebook', value);
      else url.searchParams.delete('notebook');
      if (url.href !== location.href) history.pushState(null, '', url);
    }

    show(view, updateRoute = true) {
      if (!['map', 'notebook', 'editor'].includes(view)) throw new Error('Unknown notebook view.');
      if (view !== 'editor') {
        this.editor.hide();
        this.stopSolvers?.();
        this.stopSolvers = null;
        if (this.messageBoard.root.parentElement !== this.messageHome) {
          this.messageBoard.setOpen(false);
          this.messageHome.appendChild(this.messageBoard.root);
        }
      } else this.messageBoard.setOpen(false);
      this.view = view;
      if (view !== 'map') this.closeMapPopup();
      document.body.dataset.workspaceView = view;
      document.getElementById('map').hidden = view !== 'map';
      this.root.hidden = view !== 'notebook';
      this.editorRoot.hidden = view !== 'editor';
      document.querySelectorAll('[data-workspace]').forEach(button => {
        if (button.dataset.workspace === view) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
      if (view === 'notebook') this.render();
      if (view === 'map') window.dispatchEvent(new Event('resize'));
      if (updateRoute) this.route(view === 'map' ? null : view === 'notebook' ? 'list' : this.editor.puzzle?.id);
    }

    edit(id, updateRoute = true) {
      const puzzle = this.model.get(id, this.getSettings());
      if (!puzzle) {
        this.show('notebook', updateRoute);
        this.root.querySelector('[data-notebook-summary]').textContent = `Unknown notebook puzzle: ${id}`;
        return;
      }
      this.stopSolvers?.();
      this.stopSolvers = null;
      this.show('editor', false);
      this.editorRoot.querySelector('[data-editor-details]').innerHTML = this.renderDetails(puzzle, 'editor');
      this.editorRoot.querySelector('[data-editor-title]').innerHTML = this.renderTitle(puzzle);
      this.editor.open(puzzle);
      document.querySelector('[data-workspace="editor"]').hidden = false;
      if (updateRoute) this.route(id);
      const solvers = this.editorRoot.querySelector('.puzzle-solvers');
      if (solvers) this.stopSolvers = SolverAvatars.mount(solvers, this.account, puzzle.id);
      this.editorRoot.querySelector('[data-editor-action="discussion"]').disabled = !puzzle.address;
      if (puzzle.address) this.attachDiscussion(puzzle.address);
    }

    attachDiscussion(address) {
      document.getElementById('editor-discussion').appendChild(this.messageBoard.root);
      this.messageBoard.selectCell(address, true);
    }

    discuss(address) {
      if (this.view === 'editor') this.attachDiscussion(address);
      else {
        this.show('map');
        this.messageBoard.selectCell(address, true);
      }
    }

    goTo(id, puzzle = this.model.get(id, this.getSettings())) {
      if (!puzzle) throw new Error('This notebook puzzle is not on the map.');
      this.show('map');
      this.goToPuzzle(puzzle);
    }

    refresh() { if (this.view === 'notebook') this.render(); }

    render() {
      const puzzles = this.model.list(this.getSettings(), this.filter, this.search.value);
      const pages = Math.max(1, Math.ceil(puzzles.length / this.pageSize));
      this.page = Math.max(0, Math.min(this.page, pages - 1));
      const visible = puzzles.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize);
      this.root.querySelector('[data-notebook-summary]').textContent = puzzles.length
        ? `${puzzles.length} puzzles; showing ${this.page * this.pageSize + 1}-${this.page * this.pageSize + visible.length}.`
        : this.filter === 'working' ? 'No working puzzles yet. Check Working in a puzzle popup to add one.' : 'No puzzles match these filters.';
      this.root.querySelector('[data-notebook-page-label]').textContent = `Page ${this.page + 1} of ${pages}`;
      this.root.querySelector('[data-notebook-page="previous"]').disabled = this.page === 0;
      this.root.querySelector('[data-notebook-page="next"]').disabled = this.page + 1 >= pages;
      this.root.querySelectorAll('[data-notebook-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.notebookFilter === this.filter)));
      const signature = visible.map(puzzle => `${puzzle.id}:${puzzle.layer}:${puzzle.address}`).join('\n');
      if (signature === this.signature) return;
      this.signature = signature;
      this.list.replaceChildren();
      for (const puzzle of visible) {
        const card = document.createElement('article');
        card.className = 'notebook-card';
        card.setAttribute('aria-label', `Puzzle at ${puzzle.address || puzzle.layer}`);
        card.innerHTML = this.renderDetails(puzzle, 'notebook');
        const goTo = document.createElement('button');
        goTo.type = 'button';
        goTo.textContent = 'Go To Map';
        goTo.addEventListener('click', () => this.goTo(puzzle.id, puzzle));
        card.appendChild(goTo);
        this.list.appendChild(card);
      }
    }

    flush() { return this.editor.flush(); }
  }

  return { Workspace };
})();

if (typeof module !== 'undefined') module.exports = PuzzleNotebook;
