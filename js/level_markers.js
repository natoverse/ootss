const LevelMarkers = (() => {
  function starPoints(style) {
    const points = style === 'SIXTEEN_POINTS' ? 16 : 8;
    return Array.from({ length: points * 2 }, (_, index) => {
      const angle = Math.PI * index / points - Math.PI / 2;
      const radius = index % 2 ? (points === 16 ? 8 : 5) : 11;
      return `${(12 + Math.cos(angle) * radius).toFixed(2)},${(12 + Math.sin(angle) * radius).toFixed(2)}`;
    }).join(' ');
  }

  function cellSize(map, latlng) {
    const center = map.project(latlng);
    const right = map.project({ lat: latlng.lat, lng: latlng.lng + 1 });
    const top = map.project({ lat: latlng.lat + 1, lng: latlng.lng });
    const width = Math.hypot(right.x - center.x, right.y - center.y);
    const height = Math.hypot(top.x - center.x, top.y - center.y);
    return Math.min(width, height);
  }

  function layout(map, latlng, style) {
    const scale = style === 'SIXTEEN_POINTS' ? 1.5 * 1.25 * 0.95 : 1.1;
    const size = cellSize(map, latlng) * 0.9 * scale;
    return {
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2],
      tooltipAnchor: [0, -size / 2],
    };
  }

  function resize(marker, map) {
    const options = layout(map, marker.getLatLng(), marker.feature?.properties.style);
    Object.assign(marker.options.icon.options, options);
    const element = marker.getElement();
    if (!element) return;
    const size = options.iconSize[0];
    Object.assign(element.style, {
      width: `${size}px`,
      height: `${size}px`,
      marginLeft: `${-size / 2}px`,
      marginTop: `${-size / 2}px`,
    });
    if (marker.isPopupOpen()) marker.getPopup().update();
  }

  return { starPoints, cellSize, layout, resize };
})();

if (typeof module !== 'undefined') module.exports = LevelMarkers;
