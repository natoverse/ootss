const NotebookData = (() => {
  const colors = ['#ef4444', '#2563eb', '#16a34a', '#f59e0b', '#171717', '#ffffff'];
  const maxImages = 40;
  const maxImageBytes = 600 * 1024;
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const imageId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

  function empty() { return { notes: '', images: [], drawings: {} }; }

  function validate(state) {
    if (!record(state) || typeof state.notes !== 'string' || state.notes.length > 20000
      || !Array.isArray(state.images) || state.images.length > maxImages || !record(state.drawings)
      || Object.keys(state).some(key => !['notes', 'images', 'drawings'].includes(key))) {
      throw new Error('Invalid notebook: use up to 20,000 note characters and 40 images per puzzle.');
    }
    const ids = new Set(['screenshot']);
    for (const image of state.images) {
      if (!record(image) || !imageId(image.id) || ids.has(image.id) || typeof image.name !== 'string'
        || image.name.length > 120 || Object.keys(image).some(key => !['id', 'name'].includes(key))) {
        throw new Error('The notebook contains an invalid gallery image.');
      }
      ids.add(image.id);
    }
    let points = 0;
    let strokes = 0;
    for (const [id, drawing] of Object.entries(state.drawings)) {
      if (!ids.has(id) || !Array.isArray(drawing)) throw new Error('The notebook contains an invalid drawing.');
      strokes += drawing.length;
      for (const stroke of drawing) {
        if (!record(stroke) || !colors.includes(stroke.color) || ![2, 4, 8].includes(stroke.width)
          || !Array.isArray(stroke.points) || !stroke.points.length
          || Object.keys(stroke).some(key => !['color', 'width', 'points'].includes(key))) {
          throw new Error('The notebook contains an invalid drawing stroke.');
        }
        points += stroke.points.length;
        for (const point of stroke.points) {
          if (!Array.isArray(point) || point.length !== 2 || point.some(value => !Number.isFinite(value) || value < 0 || value > 1)) {
            throw new Error('Drawing points must stay inside the image.');
          }
        }
      }
    }
    if (strokes > 1000 || points > 20000 || new TextEncoder().encode(JSON.stringify(state.drawings)).length > 600000) {
      throw new Error('This notebook has too much drawing data. Duplicate a finished image to flatten its lines, then clear the original lines.');
    }
    return state;
  }

  function validateImage(image) {
    if (!record(image) || typeof image.dataUrl !== 'string' || image.dataUrl.length > 850000
      || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image.dataUrl)
      || !Number.isInteger(image.width) || !Number.isInteger(image.height)
      || image.width < 1 || image.height < 1 || image.width > 2048 || image.height > 2048) {
      throw new Error('Invalid notebook image. Upload a PNG, JPEG, or WebP image within the gallery limits.');
    }
    return image;
  }

  class Model {
    constructor({ features, completionId, layerForFeature, configs }) {
      this.puzzles = new Map();
      this.locations = new Map();
      for (const feature of features) {
        if (feature.properties.type !== 'Level_Entry') continue;
        const id = completionId(feature.properties.name);
        const layer = layerForFeature(feature);
        const [lng, lat] = feature.geometry.coordinates;
        const coordinates = typeof module === 'undefined' ? GridCoordinates : require('./grid_coordinates.js');
        const address = coordinates.address(configs[layer], { lat, lng });
        const puzzle = { id, feature, layer, address };
        if (!this.puzzles.has(id)) this.puzzles.set(id, puzzle);
        if (!this.locations.has(id)) this.locations.set(id, []);
        this.locations.get(id).push(puzzle);
      }
    }

    get(id, settings) {
      const fog = typeof module === 'undefined' ? FogOfWar : require('./fog_of_war.js');
      const locations = this.locations.get(id) || [];
      return locations.find(puzzle => puzzle.address && !fog.isObscured(settings, puzzle.address.slice(0, -2))) || locations[0];
    }

    list(settings, filter = 'working', search = '') {
      const fog = typeof module === 'undefined' ? FogOfWar : require('./fog_of_war.js');
      if (!['working', 'solved', 'unsolved', 'all'].includes(filter)) throw new Error('Unknown notebook filter.');
      const query = search.trim().toLowerCase();
      return [...this.puzzles.keys()].map(id => this.get(id, settings)).filter(puzzle => {
        const solved = settings.markedItems?.[puzzle.id] === true;
        const visible = puzzle.address && !fog.isObscured(settings, puzzle.address.slice(0, -2));
        const matches = filter === 'working' ? settings.workingItems?.[puzzle.id] === true
          : filter === 'solved' ? solved : filter === 'unsolved' ? visible && !solved : visible;
        return matches && `${puzzle.id} ${puzzle.layer} ${puzzle.address || ''}`.toLowerCase().includes(query);
      }).sort((a, b) => a.id.localeCompare(b.id));
    }
  }

  return { colors, maxImages, maxImageBytes, empty, validate, validateImage, Model };
})();

if (typeof module !== 'undefined') module.exports = NotebookData;
