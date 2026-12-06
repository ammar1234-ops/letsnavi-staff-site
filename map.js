/* Staff Map: LetsNavi's places as heat and 3D pins, by market and category.
   MapLibre and the place data load only when the page opens. The places come
   from the staff-checked /api/staff/map/places route, never a static file, and
   are dropped from memory on sign-out. */
'use strict';
const NaviMap = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {const n = document.createElement(tag); n.textContent = value; if (className) n.className = className; return n;};
  const VENDOR = 'vendor/maplibre-gl-5.6.0/';
  // OpenStreetMap vector tiles from OpenFreeMap (free, no key), restyled to
  // LetsNavi's black and red. The staff site's CSP allows exactly this host.
  const TILES = 'https://tiles.openfreemap.org';
  const US = {w:-125.5, e:-66, s:24, n:49.8};
  // Where a city flight lands: downtown, where the map holds the most places.
  const LAND = {'houston-tx':[-95.3698,29.7589,15.6,62,-28], 'new-york-ny':[-74.0093,40.7105,15.4,64,32]};
  const ALIAS = {nyc:'new-york-ny', manhattan:'new-york-ny', brooklyn:'new-york-ny', la:'los-angeles-ca', sf:'san-francisco-ca', dc:'washington-dc', vegas:'las-vegas-nv', nola:'new-orleans-la', okc:'oklahoma-city-ok', atx:'austin-tx', htx:'houston-tx'};
  const KIND = {'Food and Drink':'food', Nightlife:'night', Shopping:'shop', 'Arts and Culture':'art', Outdoor:'tree', Travel:'plane', Entertainment:'star', Comedy:'star', Gaming:'star', Festivals:'star', Music:'music', Fitness:'fit', Sports:'fit'};
  const nice = slug => slug.replace(/-[a-z]{2}$/, '').replace(/-/g, ' ').toUpperCase();
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let person = null, epoch = 0, active = false, data = null, map = null, loading = null, library = null;
  let picked = new Set(), current = null, display = 'utc', clock = 0, weatherKey = '', weatherTimer = 0, locatedAt = 0;

  function loadLibrary() {
    // A script cannot be unloaded, so MapLibre loads once per page; a failed
    // load is forgotten so the next open retries it.
    if (window.maplibregl) return Promise.resolve();
    if (!library) library = new Promise((resolve, reject) => {
      const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = VENDOR + 'maplibre-gl.css';
      const script = document.createElement('script'); script.src = VENDOR + 'maplibre-gl-csp.js'; script.async = true;
      script.onload = () => {maplibregl.setWorkerUrl(VENDOR + 'maplibre-gl-csp-worker.js'); resolve();};
      script.onerror = () => {library = null; script.remove(); reject(new Error('The map library could not load. Retry.'));};
      document.head.append(style, script);
    });
    return library;
  }
  function prepare(payload) {
    if (!payload || !Array.isArray(payload.markets) || !Array.isArray(payload.places?.features)) throw new Error('The map data was not in the expected shape.');
    const markets = [...payload.markets].sort((a, b) => b.places - a.places);
    const categories = {}, mapped = {};
    for (const f of payload.places.features) {
      f.properties.k = KIND[f.properties.c] || 'dot';
      categories[f.properties.c] = (categories[f.properties.c] || 0) + 1;
      mapped[f.properties.m] = (mapped[f.properties.m] || 0) + 1;
    }
    return {snapshot: payload.snapshot_date, markets, places: payload.places, mapped, categories: Object.entries(categories).sort((a, b) => b[1] - a[1])};
  }

  /* Panels: markets, categories, the strongest places and the place card. */
  function renderPanels() {
    const total = data.markets.reduce((sum, m) => sum + m.places, 0), top = data.markets[0]?.places || 1;
    el('mapTotal').textContent = total.toLocaleString();
    el('mapTotalNote').textContent = `across ${data.markets.length} markets`;
    el('mapMarkets').replaceChildren(...data.markets.map(m => {
      const button = node('button', '', 'map-market'); button.type = 'button'; button.dataset.market = m.slug;
      button.setAttribute('aria-pressed', 'false');
      const bar = node('span', '', 'map-bar'), fill = node('i', '');
      fill.style.width = `${(m.places / top * 100).toFixed(1)}%`; bar.append(fill);
      button.append(node('span', nice(m.slug), 'map-market-name'), node('span', m.places.toLocaleString(), 'map-count'), bar);
      button.setAttribute('aria-label', `${nice(m.slug)}: ${m.places.toLocaleString()} places. Fly there.`);
      button.addEventListener('click', () => fly(m.slug));
      return button;
    }));
    el('mapMarketNames').replaceChildren(...data.markets.map(m => {const o = document.createElement('option'); o.value = nice(m.slug); return o;}));
    picked = new Set(data.categories.map(([c]) => c));
    el('mapCategories').replaceChildren(...data.categories.map(([c, n]) => {
      const chip = node('button', '', 'map-chip'); chip.type = 'button'; chip.dataset.category = c; chip.setAttribute('aria-pressed', 'true');
      chip.append(node('span', c), node('span', n.toLocaleString(), 'map-count'));
      chip.addEventListener('click', () => {picked.has(c) ? picked.delete(c) : picked.add(c); chip.setAttribute('aria-pressed', String(picked.has(c))); filter();});
      return chip;
    }));
    const mappedTotal = data.places.features.length;
    el('mapCoverage').textContent = `Source: a read-only snapshot of production from ${data.snapshot}. Market counts are every place LetsNavi held in that market. The map draws the ${mappedTotal.toLocaleString()} strongest places by reviews (most in Houston and New York, ${Math.min(...Object.values(data.mapped)).toLocaleString()} or more in every other market); category counts and the strongest list count those. Reviews are a public signal, not LetsNavi visits.`;
    filter();
  }
  function setAll(on) {
    picked = on ? new Set(data.categories.map(([c]) => c)) : new Set();
    for (const chip of el('mapCategories').children) chip.setAttribute('aria-pressed', String(on));
    filter();
  }
  function visible() {return data.places.features.filter(f => picked.has(f.properties.c));}
  function filter() {
    const shown = visible();
    el('mapShown').textContent = `${shown.length.toLocaleString()} shown`;
    if (map?.getLayer('heat')) {
      const rule = ['in', ['get', 'c'], ['literal', [...picked]]];
      for (const layer of ['heat', 'pins3d', 'pin-labels']) map.setFilter(layer, rule);
    }
    strongest(shown);
  }
  function strongest(shown) {
    const pool = current ? shown.filter(f => f.properties.m === current) : shown;
    el('mapTopScope').textContent = current ? nice(current) : 'All markets';
    const top = [...pool].sort((a, b) => b.properties.r - a.properties.r).slice(0, 8);
    el('mapTop').replaceChildren(...top.map((f, i) => {
      const item = document.createElement('li'), button = node('button', '', 'map-top-row'); button.type = 'button';
      button.append(node('span', String(i + 1), 'map-rank'), node('span', f.properties.n, 'map-top-name'), node('span', `${f.properties.r.toLocaleString()} reviews`, 'map-count'));
      button.addEventListener('click', () => {card(f.properties, f.geometry.coordinates); map?.flyTo({center: f.geometry.coordinates, zoom: 16.4, pitch: 62, speed: 0.9});});
      item.append(button); return item;
    }));
    if (!top.length) el('mapTop').append(node('li', 'No places match these categories here.', 'map-empty'));
  }
  function card(p, xy) {
    const signal = Math.max(1, Math.min(10, Math.round(Math.log1p(p.r))));
    el('mapCardCategory').textContent = p.c; el('mapCardName').textContent = p.n; el('mapCardMarket').textContent = nice(p.m);
    el('mapCardReviews').textContent = Number(p.r).toLocaleString();
    el('mapCardSignal').textContent = '▮'.repeat(signal) + '▯'.repeat(10 - signal);
    el('mapCardSignal').setAttribute('aria-label', `Signal ${signal} of 10`);
    el('mapCardPosition').textContent = xy.map(v => Number(v).toFixed(4)).join(', ');
    el('mapCard').hidden = false;
  }
  function marketFor(query) {
    const q = query.toLowerCase().trim(); if (!q) return null;
    const byLength = [...data.markets].sort((a, b) => nice(b.slug).length - nice(a.slug).length);
    const hit = byLength.find(m => q.includes(nice(m.slug).toLowerCase())) || byLength.find(m => nice(m.slug).toLowerCase().startsWith(q));
    if (hit) return hit.slug;
    for (const [word, slug] of Object.entries(ALIAS)) if (new RegExp(`\\b${word}\\b`).test(q)) return slug;
    return null;
  }
  function search(event) {
    if (!data) return;
    const q = el('mapSearch').value.toLowerCase().trim();
    for (const button of el('mapMarkets').children) button.hidden = Boolean(q) && !button.textContent.toLowerCase().includes(q) && marketFor(q) !== button.dataset.market;
    // Enter flies to the best match; picking a suggested market name flies at once.
    const chosen = event.type === 'input' && data.markets.find(m => nice(m.slug).toLowerCase() === q);
    if (chosen) {fly(chosen.slug); return;}
    if (event.type !== 'keydown' || event.key !== 'Enter') return;
    event.preventDefault();
    const slug = marketFor(q);
    if (slug) fly(slug); else if (q) el('mapStatus').textContent = 'No market matches that search.';
  }
  function fly(slug) {
    const market = data.markets.find(m => m.slug === slug); if (!market) return;
    current = slug;
    for (const button of el('mapMarkets').children) button.setAttribute('aria-pressed', String(button.dataset.market === slug));
    el('mapStatus').textContent = `${nice(slug)}: ${market.places.toLocaleString()} places tracked.`;
    strongest(visible());
    if (!map) return;
    const [x, y, zoom, pitch, bearing] = LAND[slug] || [...market.center, 13.4, 56, -18];
    map.flyTo({center: [x, y], zoom, pitch, bearing, speed: 0.7, curve: 1.6});
    map.once('moveend', sweep);
  }
  function sweep() {const s = el('mapSweep'); s.classList.remove('go'); void s.offsetWidth; if (!reduced()) s.classList.add('go');}
  function home() {
    if (!data) return;
    current = null;
    for (const button of el('mapMarkets').children) button.setAttribute('aria-pressed', 'false');
    strongest(visible());
    map?.flyTo({center: [-97, 38.6], zoom: 2.8, pitch: 0, bearing: 0, speed: 0.9});
  }

  /* The map itself: heat at every zoom, white 3D pins from zoom 13, buildings, metro on demand. */
  function style() {
    const markets = {type: 'FeatureCollection', features: data.markets.map(m => ({type: 'Feature', geometry: {type: 'Point', coordinates: m.center}, properties: {n: m.places, label: nice(m.slug)}}))};
    return {version: 8, glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
      sources: {omt: {type: 'vector', url: `${TILES}/planet`}, places: {type: 'geojson', data: data.places}, markets: {type: 'geojson', data: markets}},
      sky: {'sky-color': '#000000', 'horizon-color': '#3a0812', 'fog-color': '#090205', 'fog-ground-blend': 0.6, 'horizon-fog-blend': 0.55, 'sky-horizon-blend': 0.6, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 6, 0.8, 9, 0]},
      layers: [
        {id: 'bg', type: 'background', paint: {'background-color': '#0d0d11'}},
        {id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: {'fill-color': '#020203'}},
        {id: 'land-park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: {'fill-color': '#0c100d', 'fill-opacity': 0.8}},
        {id: 'landuse', type: 'fill', source: 'omt', 'source-layer': 'landuse', paint: {'fill-color': '#0f0f14'}},
        {id: 'country', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['==', ['get', 'admin_level'], 2], paint: {'line-color': '#ff1238', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.25], 'line-width': 1}},
        {id: 'state', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['==', ['get', 'admin_level'], 4], paint: {'line-color': '#ff1238', 'line-opacity': 0.16, 'line-width': 0.6, 'line-dasharray': [2, 2]}},
        {id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12, filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'street', 'residential']]], paint: {'line-color': '#26262c', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.4, 17, 3]}},
        {id: 'roads-major', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 6, filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk']]], paint: {'line-color': '#3a3a42', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 0.3, 17, 6]}},
        {id: 'roads-motor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 5, filter: ['==', ['get', 'class'], 'motorway'], paint: {'line-color': '#6a1424', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 5, 0.5, 17, 9], 'line-blur': 0.5}},
        // Quiet places count toward the heat too, not only the busiest.
        {id: 'heat', type: 'heatmap', source: 'places', paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['ln', ['+', 1, ['get', 'r']]], 0, 0.3, 9, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.9, 10, 1.8, 13, 2.4, 17, 3.2],
          'heatmap-radius': ['interpolate', ['exponential', 1.7], ['zoom'], 3, 8, 9, 22, 13, 38, 16, 70, 18, 110],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.95, 13, 0.92, 17, 0.7],
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.15, 'rgba(90,0,18,0.55)', 0.4, 'rgba(200,10,45,0.8)', 0.7, '#ff1238', 1, '#ffd3dc']}},
        {id: 'buildings', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 10], 0, '#0f0f13', 60, '#17171d', 200, '#202029', 400, '#2b1820'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 10]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.92, 'fill-extrusion-vertical-gradient': true}},
        {id: 'pins3d', type: 'symbol', source: 'places', minzoom: 12.6, layout: {'icon-image': ['concat', 'pin-', ['get', 'k']], 'icon-anchor': 'bottom', 'icon-size': ['interpolate', ['linear'], ['zoom'], 12.6, 0.5, 15, 0.75, 17.5, 1.05], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-pitch-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'symbol-z-order': 'viewport-y'}, paint: {'icon-opacity': ['interpolate', ['linear'], ['zoom'], 12.6, 0, 13, 1]}},
        {id: 'pin-labels', type: 'symbol', source: 'places', minzoom: 16, layout: {'text-field': ['upcase', ['get', 'n']], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-letter-spacing': 0.12, 'text-offset': [0, 0.5], 'text-anchor': 'top', 'text-max-width': 10, 'text-optional': true}, paint: {'text-color': '#e9e6e7', 'text-halo-color': '#000', 'text-halo-width': 1.4}},
        {id: 'market-ring', type: 'circle', source: 'markets', maxzoom: 9, paint: {'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1000, 8, 100000, 26], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ff1238', 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.7}},
        {id: 'market-core', type: 'circle', source: 'markets', maxzoom: 9, paint: {'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 2.2, 8, 4], 'circle-color': '#ff1238', 'circle-blur': 0.2}},
        {id: 'market-labels', type: 'symbol', source: 'markets', minzoom: 3, maxzoom: 9, layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-letter-spacing': 0.18, 'text-offset': [0, 1.5], 'text-anchor': 'top'}, paint: {'text-color': '#ffb3c0', 'text-halo-color': '#000', 'text-halo-width': 1.2}},
        // Metro: rail, subway, light rail and tram from the map's own data, shown only when the display is Metro.
        {id: 'metro-lines', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 9, layout: {visibility: 'none'}, filter: ['any', ['==', ['get', 'class'], 'transit'], ['all', ['==', ['get', 'class'], 'rail'], ['in', ['get', 'subclass'], ['literal', ['subway', 'light_rail', 'tram', 'monorail']]]]], paint: {'line-color': '#ff4d6a', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 16, 3.4], 'line-opacity': 0.9, 'line-blur': 0.4}},
        {id: 'metro-stations', type: 'circle', source: 'omt', 'source-layer': 'poi', minzoom: 11, layout: {visibility: 'none'}, filter: ['==', ['get', 'class'], 'railway'], paint: {'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 17, 7], 'circle-color': '#000', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.6}},
        {id: 'metro-labels', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 13, layout: {visibility: 'none', 'text-field': ['upcase', ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-letter-spacing': 0.1, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true}, filter: ['==', ['get', 'class'], 'railway'], paint: {'text-color': '#ffd3dc', 'text-halo-color': '#000', 'text-halo-width': 1.4}},
        // The live place name: invisible labels the bar reads, never drawn.
        {id: 'loc-probe', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['in', ['get', 'class'], ['literal', ['state', 'city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter']]], layout: {'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 8, 'text-allow-overlap': true, 'text-ignore-placement': true}, paint: {'text-opacity': 0}},
        {id: 'city-labels', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 9, filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'neighbourhood']]], layout: {'text-field': ['upcase', ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 15, 13], 'text-letter-spacing': 0.25}, paint: {'text-color': '#77707a', 'text-halo-color': '#000', 'text-halo-width': 1}},
      ]};
  }
  /* Each category's pin, drawn once: a white teardrop with a dark outline, a red disc and a white icon. */
  const ICONS = {
    food: c => {c.beginPath(); c.moveTo(-5, -8); c.lineTo(-5, 8); c.moveTo(-8, -8); c.lineTo(-8, -2); c.quadraticCurveTo(-5, 1, -2, -2); c.lineTo(-2, -8); c.moveTo(5, 8); c.lineTo(5, -8); c.quadraticCurveTo(9, -5, 7, 1); c.lineTo(5, 1); c.stroke();},
    night: c => {c.beginPath(); c.moveTo(-8, -7); c.lineTo(8, -7); c.lineTo(0, 2); c.closePath(); c.moveTo(0, 2); c.lineTo(0, 8); c.moveTo(-4, 8); c.lineTo(4, 8); c.stroke(); c.beginPath(); c.arc(5, -9, 2, 0, 7); c.fill();},
    shop: c => {c.beginPath(); c.rect(-7, -3, 14, 11); c.moveTo(-3.5, -3); c.arc(0, -3, 3.5, Math.PI, 0); c.stroke();},
    art: c => {c.beginPath(); c.moveTo(-9, -3); c.lineTo(0, -9); c.lineTo(9, -3); c.closePath(); c.moveTo(-6, -1); c.lineTo(-6, 6); c.moveTo(0, -1); c.lineTo(0, 6); c.moveTo(6, -1); c.lineTo(6, 6); c.moveTo(-9, 8); c.lineTo(9, 8); c.stroke();},
    tree: c => {c.beginPath(); c.moveTo(0, -9); c.lineTo(8, 4); c.lineTo(-8, 4); c.closePath(); c.moveTo(0, 4); c.lineTo(0, 9); c.stroke();},
    plane: c => {c.beginPath(); c.moveTo(0, -9); c.lineTo(0, 9); c.moveTo(-9, 2); c.lineTo(0, -2); c.lineTo(9, 2); c.moveTo(-4, 8); c.lineTo(0, 6); c.lineTo(4, 8); c.stroke();},
    star: c => {c.beginPath(); for (let i = 0; i < 10; i++) {const r = i % 2 ? 4 : 9, a = -Math.PI / 2 + i * Math.PI / 5; c.lineTo(Math.cos(a) * r, Math.sin(a) * r);} c.closePath(); c.stroke();},
    music: c => {c.beginPath(); c.moveTo(3, 6); c.lineTo(3, -9); c.lineTo(8, -6); c.stroke(); c.beginPath(); c.ellipse(0, 6, 3.5, 2.6, -0.4, 0, 7); c.fill();},
    fit: c => {c.beginPath(); c.moveTo(-6, 0); c.lineTo(6, 0); c.moveTo(-6, -5); c.lineTo(-6, 5); c.moveTo(-9, -3); c.lineTo(-9, 3); c.moveTo(6, -5); c.lineTo(6, 5); c.moveTo(9, -3); c.lineTo(9, 3); c.stroke();},
    dot: c => {c.beginPath(); c.arc(0, 0, 4, 0, 7); c.fill();},
  };
  function pinImage(kind) {
    const W = 64, H = 84, cx = 32, cy = 28, R = 22, tip = 72, canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const c = canvas.getContext('2d');
    const shadow = c.createRadialGradient(cx, tip + 3, 0, cx, tip + 3, 14); shadow.addColorStop(0, 'rgba(0,0,0,.8)'); shadow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = shadow; c.beginPath(); c.ellipse(cx, tip + 3, 14, 5, 0, 0, 7); c.fill();
    c.beginPath(); c.arc(cx, cy, R, Math.PI * 0.80, Math.PI * 0.20); c.quadraticCurveTo(cx + R * 0.55, cy + R * 1.35, cx, tip); c.quadraticCurveTo(cx - R * 0.55, cy + R * 1.35, cx - R * Math.cos(Math.PI * 0.2), cy + R * Math.sin(Math.PI * 0.2)); c.closePath();
    const body = c.createLinearGradient(cx - R, cy - R, cx + R, tip); body.addColorStop(0, '#ffffff'); body.addColorStop(0.55, '#ece8ea'); body.addColorStop(1, '#b9b2b5');
    c.fillStyle = body; c.fill(); c.lineWidth = 2.4; c.strokeStyle = '#0b0b0e'; c.stroke();
    const disc = c.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 15); disc.addColorStop(0, '#ff3d5c'); disc.addColorStop(1, '#d00d2f');
    c.beginPath(); c.arc(cx, cy, 15, 0, 7); c.fillStyle = disc; c.fill(); c.lineWidth = 2; c.strokeStyle = '#7a0a1c'; c.stroke();
    c.save(); c.translate(cx, cy); c.strokeStyle = '#ffffff'; c.fillStyle = '#ffffff'; c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round'; (ICONS[kind] || ICONS.dot)(c); c.restore();
    c.beginPath(); c.ellipse(cx - 13, cy - 12, 4, 2.4, -0.7, 0, 7); c.fillStyle = 'rgba(255,255,255,.95)'; c.fill();
    return c.getImageData(0, 0, W, H);
  }
  function draw() {
    try {
      map = new maplibregl.Map({container: 'mapCanvas', style: style(), center: [-98.5, 38.5], zoom: 2.1, maxPitch: 80, minZoom: 1.6, maxZoom: 17.8, attributionControl: {compact: true}, canvasContextAttributes: {antialias: true}});
    } catch {
      // No WebGL (an old device, a locked-down browser): the counts still work.
      map = null; el('mapCanvasNote').hidden = false; return;
    }
    el('mapCanvasNote').hidden = true;
    map.addControl(new maplibregl.NavigationControl({visualizePitch: true}), 'top-right');
    map.on('style.load', () => {
      map.setProjection({type: 'globe'});
      for (const kind of Object.keys(ICONS)) if (!map.hasImage('pin-' + kind)) map.addImage('pin-' + kind, pinImage(kind), {pixelRatio: 2});
    });
    map.on('load', () => {
      filter(); setDisplay(display);
      if (current) fly(current); else map.easeTo({center: [-97, 38.6], zoom: 3.1, duration: reduced() ? 0 : 4200, easing: t => 1 - Math.pow(1 - t, 3)});
    });
    // Basemap tile failures are reported once, quietly; the places still draw.
    map.on('error', event => {if (event.sourceId === 'omt' || /openfreemap/.test(String(event.error?.url || event.error?.message))) el('mapCanvasNote').hidden = false;});
    map.on('click', 'pins3d', event => {const f = event.features[0]; card(f.properties, f.geometry.coordinates); map.easeTo({center: f.geometry.coordinates, duration: 900});});
    map.on('mouseenter', 'pins3d', () => {map.getCanvas().style.cursor = 'pointer';});
    map.on('mouseleave', 'pins3d', () => {map.getCanvas().style.cursor = '';});
    // United States only: the camera never settles outside the country.
    map.on('moveend', () => {
      const c = map.getCenter();
      if (map.getZoom() > 3.4 && (c.lng < US.w || c.lng > US.e || c.lat < US.s || c.lat > US.n)) map.easeTo({center: [Math.min(US.e, Math.max(US.w, c.lng)), Math.min(US.n, Math.max(US.s, c.lat))], duration: 900});
      if (display === 'weather') {clearTimeout(weatherTimer); weatherTimer = setTimeout(weather, 600);}
      locate();
    });
    map.on('move', () => {const t = performance.now(); if (t - locatedAt > 250) {locatedAt = t; locate();}});
    map.on('idle', () => {locate(); if (display === 'metro') metro();});
  }

  /* The live place name: the nearest neighbourhood and city to the centre, or the state. */
  function locate() {
    if (!map?.getLayer('loc-probe')) return;
    const features = map.queryRenderedFeatures({layers: ['loc-probe']});
    if (!features.length) {el('mapPlace').textContent = map.getZoom() < 4 ? 'UNITED STATES' : '--'; return;}
    const canvas = map.getCanvas(), cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2;
    const near = classes => {let best = null, distance = Infinity; for (const f of features) {if (!classes.includes(f.properties.class) || !f.properties.name) continue; const p = map.project(f.geometry.coordinates), d = Math.hypot(p.x - cx, p.y - cy); if (d < distance) {distance = d; best = f;}} return best && {name: best.properties.name, distance};};
    const fine = map.getZoom() >= 12 ? near(['neighbourhood', 'quarter', 'suburb']) : null, town = near(['city', 'town', 'village']), state = near(['state']);
    const parts = []; if (fine && fine.distance < canvas.clientWidth * 0.35) parts.push(fine.name); if (town && map.getZoom() >= 6) parts.push(town.name);
    el('mapPlace').textContent = (parts.length ? parts.join(' · ') : state ? state.name : 'UNITED STATES').toUpperCase();
  }

  /* The display, chosen by the viewer: UTC, local time, weather, metro, or off. Kept in memory only. */
  const sky = code => code === 0 ? 'CLEAR' : code <= 2 ? 'PARTLY CLOUDY' : code === 3 ? 'CLOUDY' : code <= 48 ? 'FOG' : code <= 57 ? 'DRIZZLE' : code <= 67 ? 'RAIN' : code <= 77 ? 'SNOW' : code <= 82 ? 'SHOWERS' : code <= 86 ? 'SNOW SHOWERS' : 'STORM';
  function weather() {
    if (!map) {el('mapDisplayValue').textContent = 'NEEDS THE MAP'; return;}
    const c = map.getCenter(), key = c.lat.toFixed(1) + ',' + c.lng.toFixed(1); if (key === weatherKey) return; weatherKey = key;
    el('mapDisplayValue').textContent = 'READING…';
    const ticket = epoch;
    // Only the map centre is sent (Open-Meteo, free, no key); nothing about the viewer.
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat.toFixed(3)}&longitude=${c.lng.toFixed(3)}&current=temperature_2m,weather_code,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph`, {credentials: 'omit', referrerPolicy: 'no-referrer'})
      .then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))))
      .then(d => {if (ticket !== epoch || display !== 'weather' || key !== weatherKey) return; const w = d.current; el('mapDisplayValue').textContent = `${Math.round(w.temperature_2m)}°F ${sky(w.weather_code)} · ${Math.round(w.wind_speed_10m)} MPH`;})
      .catch(() => {if (ticket === epoch && display === 'weather') {el('mapDisplayValue').textContent = 'NO SIGNAL'; weatherKey = '';}});
  }
  function metro() {
    if (!map || map.getZoom() < 11) {el('mapDisplayValue').textContent = 'ZOOM INTO A CITY'; return;}
    const stations = map.queryRenderedFeatures({layers: ['metro-stations']}).filter(f => f.properties.name);
    if (!stations.length) {el('mapDisplayValue').textContent = 'NO STATIONS IN VIEW'; return;}
    const c = map.getCenter(), miles = p => {const r = Math.PI / 180, dl = (p[1] - c.lat) * r, dn = (p[0] - c.lng) * r, h = Math.sin(dl / 2) ** 2 + Math.cos(c.lat * r) * Math.cos(p[1] * r) * Math.sin(dn / 2) ** 2; return 2 * 3958.8 * Math.asin(Math.sqrt(h));};
    let best = stations[0], distance = Infinity; for (const f of stations) {const d = miles(f.geometry.coordinates); if (d < distance) {distance = d; best = f;}}
    el('mapDisplayValue').textContent = `◆ ${best.properties.name.toUpperCase()} · ${distance < 0.1 ? 'HERE' : distance.toFixed(1) + ' MI'} · ${new Set(stations.map(f => f.properties.name)).size} IN VIEW`;
  }
  function tick() {
    if (display === 'utc') el('mapDisplayValue').textContent = new Date().toISOString().slice(11, 19);
    else if (display === 'local') el('mapDisplayValue').textContent = new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}).toUpperCase();
  }
  function setDisplay(value) {
    display = value; el('mapDisplay').value = value; el('mapDisplayValue').hidden = value === 'off';
    if (map?.getLayer('metro-lines')) for (const layer of ['metro-lines', 'metro-stations', 'metro-labels']) map.setLayoutProperty(layer, 'visibility', value === 'metro' ? 'visible' : 'none');
    weatherKey = ''; clearInterval(clock);
    if (value === 'weather') weather(); else if (value === 'metro') metro(); else if (value !== 'off') {tick(); if (active) clock = setInterval(tick, 1000);}
  }

  /* Page lifecycle, called by NaviHQ. */
  function configure(next, available) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next; el('hqMapNav').hidden = !available;
  }
  async function open() {
    if (!person) return;
    active = true;
    if (data) {el('mapShell').hidden = false; map?.resize(); setDisplay(display); return;}
    if (loading) return loading;
    const ticket = epoch;
    el('mapStatus').textContent = 'Loading the map…';
    loading = (async () => {
      try {
        const [payload] = await Promise.all([request('/api/staff/map/places'), loadLibrary()]);
        if (ticket !== epoch) return;
        data = prepare(payload);
        renderPanels();
        el('mapShell').hidden = false;
        draw();
        setDisplay(display);
        el('mapStatus').textContent = `Snapshot of ${data.snapshot} loaded.`;
      } catch (error) {
        if (ticket !== epoch) return;
        el('mapStatus').textContent = error.message || 'The map could not load. Retry.';
        if (error.status === 401 || error.status === 403) failed(error);
      } finally {if (ticket === epoch) loading = null;}
    })();
    return loading;
  }
  function leave() {active = false; clearInterval(clock);}
  function reset() {
    epoch++; person = null; active = false; loading = null; current = null; picked = new Set(); weatherKey = '';
    clearInterval(clock); clearTimeout(weatherTimer);
    if (map) {map.remove(); map = null;}
    data = null;
    el('hqMap').hidden = true; el('hqMapNav').hidden = true; el('mapShell').hidden = true; el('mapCard').hidden = true; el('mapCanvasNote').hidden = true;
    for (const id of ['mapStatus', 'mapMarkets', 'mapMarketNames', 'mapCategories', 'mapTop', 'mapTotal', 'mapTotalNote', 'mapShown', 'mapCoverage', 'mapPlace', 'mapDisplayValue', 'mapTopScope']) el(id).replaceChildren();
    el('mapSearch').value = '';
  }
  el('mapSearch').addEventListener('input', search);
  el('mapSearch').addEventListener('keydown', search);
  el('mapDisplay').addEventListener('change', event => setDisplay(event.target.value));
  el('mapReset').addEventListener('click', home);
  el('mapAll').addEventListener('click', () => setAll(true));
  el('mapNone').addEventListener('click', () => setAll(false));
  el('mapCardClose').addEventListener('click', () => {el('mapCard').hidden = true;});
  return {configure, open, leave, reset};
})();
