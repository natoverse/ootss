const SolverAvatars = (() => {
  function googlePhoto(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password
        && (parsed.hostname === 'googleusercontent.com' || parsed.hostname.endsWith('.googleusercontent.com'));
    } catch { return false; }
  }

  function mount(root, account, puzzleId) {
    let unsubscribe = null;
    let active = true;
    function status(message) {
      root.replaceChildren();
      const text = document.createElement('span');
      text.setAttribute('role', 'status');
      text.textContent = message;
      root.appendChild(text);
    }
    function load() {
      unsubscribe?.();
      if (!account.user) {
        status('Sign in with Google to see who solved this puzzle.');
        return;
      }
      status('Loading solvers...');
      function failure(error) {
        if (!active) return;
        console.error('Puzzle solvers failed:', error);
        status(`Could not load solvers: ${error.message || String(error)}`);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Retry Solvers';
        retry.addEventListener('click', load);
        root.appendChild(retry);
      }
      try {
        unsubscribe = account.client.solvers.listen(puzzleId, (users, fromCache) => {
          if (!active) return;
          status(users.length ? `Solved by${fromCache ? ' (cached)' : ''}:` : fromCache ? 'No cached solvers. Connect to load the solver list.' : 'No solvers yet.');
          for (const user of users) {
            const avatar = document.createElement('span');
            avatar.className = 'solver-avatar';
            avatar.title = user.displayName;
            avatar.tabIndex = 0;
            avatar.setAttribute('aria-label', user.displayName);
            const initials = () => { avatar.textContent = user.displayName.trim().split(/\s+/).map(part => [...part][0]).slice(0, 2).join(''); };
            if (googlePhoto(user.photoURL)) {
              const image = document.createElement('img');
              image.alt = user.displayName;
              image.src = user.photoURL;
              image.referrerPolicy = 'no-referrer';
              image.addEventListener('error', initials, { once: true });
              avatar.appendChild(image);
            } else initials();
            root.appendChild(avatar);
          }
        }, failure);
      } catch (error) { failure(error); }
    }
    load();
    return () => { active = false; unsubscribe?.(); };
  }

  return { mount };
})();

if (typeof module !== 'undefined') module.exports = SolverAvatars;
