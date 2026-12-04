const PuzzleTitles = (() => {
  const canonical = name => (name || '').split('@')[0];
  const escape = text => String(text).replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function html(name, settings) {
    const id = canonical(name);
    const visible = settings.revealedPuzzleTitles?.[id] === true;
    return `<span class="puzzle-title" data-puzzle-title="${escape(id)}"><b class="puzzle-title-text${visible ? ' copyable' : ' puzzle-title-hidden'}"${visible ? ' title="Click to copy name to clipboard"' : ''}>${visible ? escape(id) : 'Puzzle title hidden'}</b> <button type="button" class="puzzle-title-toggle" data-puzzle-title-toggle="${escape(id)}" aria-label="${visible ? 'Hide' : 'Reveal'} puzzle title" aria-pressed="${visible}"><i class="fa ${visible ? 'fa-eye-slash' : 'fa-eye'}" aria-hidden="true"></i></button></span>`;
  }

  function toggle(settings, name) {
    const id = canonical(name);
    settings.revealedPuzzleTitles ??= {};
    if (settings.revealedPuzzleTitles[id] === true) delete settings.revealedPuzzleTitles[id];
    else settings.revealedPuzzleTitles[id] = true;
  }

  function refresh(root, settings) {
    root.querySelectorAll('[data-puzzle-title]').forEach(element => {
      const id = element.dataset.puzzleTitle;
      const visible = settings.revealedPuzzleTitles?.[id] === true;
      const text = element.querySelector('.puzzle-title-text');
      text.textContent = visible ? id : 'Puzzle title hidden';
      text.classList.toggle('puzzle-title-hidden', !visible);
      text.classList.toggle('copyable', visible);
      if (visible) text.setAttribute('title', 'Click to copy name to clipboard');
      else text.removeAttribute('title');
      const button = element.querySelector('.puzzle-title-toggle');
      button.setAttribute('aria-label', `${visible ? 'Hide' : 'Reveal'} puzzle title`);
      button.setAttribute('aria-pressed', String(visible));
      button.querySelector('i').className = `fa ${visible ? 'fa-eye-slash' : 'fa-eye'}`;
    });
  }

  return { html, toggle, refresh };
})();

if (typeof module !== 'undefined') module.exports = PuzzleTitles;
