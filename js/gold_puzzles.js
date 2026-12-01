const GoldPuzzles = (() => {
  const disciplines = new Set(['HEROES', 'MIRRORS', 'PROMESST', 'SKIPPING']);

  function pair(flags) {
    const values = [...new Set((flags || '').split('|'))]
      .filter(value => value !== 'UPSTAIRS' && value !== 'DOWNSTAIRS');
    return values.length === 2 && values.every(value => disciplines.has(value))
      ? values.sort().join('|') : null;
  }

  class Index {
    constructor(features, completionId = name => name, layerForFeature = () => null) {
      this.groups = new Map();
      this.members = new Map();
      const golds = features.map(feature => feature.properties)
        .filter(properties => properties.type === 'Level_Entry' && properties.achievement?.startsWith('GOLD_'))
        .sort((a, b) => a.achievement.localeCompare(b.achievement));
      golds.forEach((properties, index) => {
        const key = pair(properties.tower_flags);
        if (!key || this.groups.has(key)) throw new Error('Gold puzzles must have unique two-discipline tower flags.');
        this.groups.set(key, { number: index + 1, name: properties.name });
        this.members.set(index + 1, new Map());
      });
      for (const feature of features) {
        const { properties } = feature;
        const group = this.groupFor(properties);
        if (group && !properties.achievement?.startsWith('GOLD_')) {
          const layers = this.members.get(group.number);
          const layer = layerForFeature(feature);
          if (!layers.has(layer)) layers.set(layer, new Set());
          layers.get(layer).add(completionId(properties.name));
        }
      }
    }

    groupFor(properties) {
      if (properties.type !== 'Level_Entry' || properties.style !== 'SIXTEEN_POINTS') return null;
      return this.groups.get(pair(properties.tower_flags)) || null;
    }

    progressFor(properties, markedItems, layer) {
      const group = this.groupFor(properties);
      if (!group || !properties.achievement?.startsWith('GOLD_')) return null;
      const layers = this.members.get(group.number);
      const ids = layer === undefined
        ? new Set([...layers.values()].flatMap(puzzles => [...puzzles]))
        : layers.get(layer) || new Set();
      return { solved: [...ids].filter(id => markedItems[id] === true).length, total: ids.size };
    }
  }

  return { Index };
})();

if (typeof module !== 'undefined') module.exports = GoldPuzzles;
