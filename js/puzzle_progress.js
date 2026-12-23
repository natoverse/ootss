const PuzzleProgress = (() => {
  const coordinates = typeof module === 'undefined' ? GridCoordinates : require('./grid_coordinates.js');
  const fog = typeof module === 'undefined' ? FogOfWar : require('./fog_of_war.js');
  const objectTypes = new Set(['Level_Entry', 'Freezer', 'Teleporter', 'Marker', 'Voice_Log', 'Treasure', 'Sign']);

  function setPuzzleSolved(settings, id, solved) {
    settings.markedItems ??= {};
    if (solved) {
      settings.markedItems[id] = true;
      settings.revealedPuzzleTitles ??= {};
      settings.revealedPuzzleTitles[id] = true;
      if (settings.workingItems) delete settings.workingItems[id];
    } else {
      delete settings.markedItems[id];
    }
  }

  class Index {
    constructor({ configs, features, layerForFeature, completionId }) {
      this.cells = new Map();
      this.screens = new Map();
      this.objects = new Set();
      this.puzzleIds = new Set();
      const teleportTargets = new Set(features.filter(feature => feature.properties.type === 'Teleporter' && feature.properties.target_id)
        .map(feature => String(feature.properties.target_id)));
      for (const feature of features) {
        if (!objectTypes.has(feature.properties.type)) continue;
        if (feature.properties.type === 'Marker' && !teleportTargets.has(String(feature.properties.id))) continue;
        const isPuzzle = feature.properties.type === 'Level_Entry';
        const id = isPuzzle ? completionId(feature.properties.name) : null;
        if (isPuzzle) this.puzzleIds.add(id);
        const conf = configs[layerForFeature(feature)];
        const [lng, lat] = feature.geometry.coordinates;
        const address = coordinates.address(conf, { lat, lng });
        if (!address) continue;
        this.objects.add(address);
        if (!isPuzzle) continue;
        const screen = address.slice(0, -2);
        for (const [index, key] of [[this.cells, address], [this.screens, screen]]) {
          if (!index.has(key)) index.set(key, new Set());
          index.get(key).add(id);
        }
      }
    }

    screenState(screen, markedItems) {
      const ids = this.screens.get(screen) || new Set();
      const solved = [...ids].filter(id => markedItems[id] === true).length;
      return {
        count: ids.size,
        solved,
        checked: ids.size > 0 && solved === ids.size,
        indeterminate: solved > 0 && solved < ids.size,
      };
    }

    visibleState(conf, settings) {
      const ids = new Set();
      for (const [screen, puzzles] of this.screens) {
        if ((screen.startsWith(`${conf.addressPrefix}+`) || screen.startsWith(`${conf.addressPrefix}-`))
          && !fog.isObscured(settings, screen)) {
          for (const id of puzzles) ids.add(id);
        }
      }
      return {
        count: ids.size,
        solved: [...ids].filter(id => settings.markedItems?.[id] === true).length,
      };
    }

    totalSolved(markedItems) {
      let solved = 0;
      for (const id of this.puzzleIds) {
        if (markedItems[id] === true) solved++;
      }
      return solved;
    }

    unsolvedCells(conf, settings) {
      const result = [];
      for (const [address, ids] of this.cells) {
        const cell = coordinates.resolve(conf, address);
        if (cell && !fog.isObscured(settings, cell.screen)
          && [...ids].some(id => settings.markedItems?.[id] !== true)) {
          result.push(cell);
        }
      }
      return result;
    }

    setScreenSolved(screen, settings, solved) {
      const ids = this.screens.get(screen);
      if (!ids?.size) throw new Error('This screen has no puzzles to mark.');
      for (const id of ids) setPuzzleSolved(settings, id, solved);
    }
  }

  return { Index, setPuzzleSolved };
})();

if (typeof module !== 'undefined') module.exports = PuzzleProgress;
