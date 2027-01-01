/* RoadFusion Pulse — couche carte (MapLibre GL + tuiles vectorielles OpenFreeMap)
 * Tous les éléments dynamiques (alertes, itinéraire, position) sont des couches GeoJSON : fluide même carte inclinée.
 */
(function (root) {
  'use strict';

  const STYLES = {
    day: ['https://tiles.openfreemap.org/styles/liberty', 'https://tiles.openfreemap.org/styles/positron'],
    night: ['https://tiles.openfreemap.org/styles/dark', 'https://tiles.openfreemap.org/styles/fiord'],
  };
  const BG = { day: '#e9edf3', night: '#0d1626' };
  /* 9.9 : thème « Futur » — mêmes tuiles, repeintes UNE fois au chargement du style (aucun coût continu).
     Nuit : bleu nuit profond, routes en cyan selon leur importance, peu d'étiquettes. Jour : clair, net, lisible au soleil.
     Pas de flou, pas d'animation, pas de relief en plus : la chauffe reste celle du thème classique (un peu moins : POI masqués). */
  const FUT_STYLES = {
    day: ['https://tiles.openfreemap.org/styles/positron', 'https://tiles.openfreemap.org/styles/liberty'],
    night: ['https://tiles.openfreemap.org/styles/dark', 'https://tiles.openfreemap.org/styles/fiord'],
  };
  const SKIN = {
    night: {
      bg: '#050b18', water: '#071d38', waterLine: '#0b2b52', land: '#060f22', farm: '#071226', park: '#061a1f', wood: '#06161c', build: '#0b1a33', buildLine: '#12305a',
      extr: '#0f2347', extrOp: 0.55, rail: '#22355a', bound: '#3a2d6e', aero: '#0a1730',
      road: { motorway: '#19e3ff', trunk: '#20b5ff', primary: '#2a8cf0', secondary: '#2a66c4', tertiary: '#25539c', minor: '#1b3a6a', service: '#152d52', path: '#1a2f4f' },
      casing: '#02060f', text: '#9cc4ff', textMajor: '#e3f0ff', roadText: '#7fb3ff', halo: '#030812', tunnelOp: 0.45,
    },
    day: {
      // 10.1 : fond gris-bleu plus soutenu, routes blanches bien détourées (comme une carte routière moderne, lisible au soleil)
      bg: '#dde3eb', water: '#9fc6f5', waterLine: '#86b6ee', land: '#dde3eb', farm: '#e2e8dc', park: '#cfe5d4', wood: '#c5ddca', build: '#cdd5e0', buildLine: '#bcc6d4',
      extr: '#d3dae5', extrOp: 0.75, rail: '#a3aec0', bound: '#8b80c8', aero: '#d6dce6',
      road: { motorway: '#5d9cff', trunk: '#82b4ff', primary: '#ffffff', secondary: '#ffffff', tertiary: '#ffffff', minor: '#ffffff', service: '#f4f6fa', path: '#eef1f6' },
      casing: '#9eadc2', text: '#1f2d45', textMajor: '#0b1730', roadText: '#2c3e5e', halo: '#ffffff', tunnelOp: 0.5,
    },
  };
  /* 10.7 : « Sunset » — ambiance de jeu de course en Floride (couchers de soleil rose/orange, eau turquoise), style original. */
  const SKIN_SUNSET = {
    night: {
      bg: '#120a22', water: '#0b3550', waterLine: '#14557a', land: '#120a22', farm: '#140c27', park: '#0f2127', wood: '#0d1b22', build: '#1e1338', buildLine: '#3b2468',
      extr: '#2b1852', extrOp: 0.6, rail: '#4a3470', bound: '#ff8a3d', aero: '#1a1030',
      road: { motorway: '#2ee6d6', trunk: '#27b9c9', primary: '#ffb347', secondary: '#e58a4e', tertiary: '#9a5fb0', minor: '#3d2b5e', service: '#2c2046', path: '#2a1f44' },
      casing: '#07030f', text: '#f2b8ff', textMajor: '#fff1fb', roadText: '#ffcf8a', halo: '#0a0414', tunnelOp: 0.45,
    },
    day: {
      bg: '#f7e8dc', water: '#62d2e4', waterLine: '#3fbfd6', land: '#f7e8dc', farm: '#f3e6cf', park: '#bfe6c4', wood: '#ade0b6', build: '#f0d6c8', buildLine: '#e2bba8',
      extr: '#f3d4c4', extrOp: 0.8, rail: '#c7a4b6', bound: '#ff5fa2', aero: '#f1ddd2',
      road: { motorway: '#ff5fa2', trunk: '#ff8f6b', primary: '#ffffff', secondary: '#ffffff', tertiary: '#ffffff', minor: '#ffffff', service: '#fff7f2', path: '#fbeee6' },
      casing: '#e7a99a', text: '#3d1848', textMajor: '#24072e', roadText: '#5a2a5e', halo: '#ffffff', tunnelOp: 0.5,
    },
  };
  const PAL_SUNSET = {
    night: { route: '#ff3fd2', casing: '#16021a', glow: '#ff3fd2', alt: '#8f6bd6', altCase: '#120a22', arrow: '#16021a' },
    day: { route: '#8a2cff', casing: '#ffffff', glow: '#8a2cff', alt: '#c49be8', altCase: '#ffffff', arrow: '#ffffff' },
  };
  /* 11.2 : « Néon » — HUD de jeu en monde ouvert (style original) : anthracite, accents cyan et violet, jamais de blanc pur ; toujours sombre. */
  const NEON_N = {
    bg: '#111317', water: '#0c1e2a', waterLine: '#123247', land: '#121418', farm: '#13161a', park: '#101b1c', wood: '#0f191b', build: '#1b1e24', buildLine: '#2a2f38',
    extr: '#20242c', extrOp: 0.6, rail: '#3a3f4b', bound: '#a64dff', aero: '#16191e',
    road: { motorway: '#1aa7bd', trunk: '#178fa3', primary: '#4a505c', secondary: '#3d424d', tertiary: '#343943', minor: '#2a2e36', service: '#23272e', path: '#22252c' },
    casing: '#08090b', text: '#aab3c0', textMajor: '#dfe5ee', roadText: '#9fe9f5', halo: '#0a0b0d', tunnelOp: 0.45,
  };
  const SKIN_NEON = { night: NEON_N, day: NEON_N };
  const PAL_NEON_N = { route: '#b45cff', casing: '#0a0612', glow: '#b45cff', alt: '#5e6675', altCase: '#111317', arrow: '#0a0612' };
  const PAL_NEON = { night: PAL_NEON_N, day: PAL_NEON_N };
  const isFut = (s) => s === 'futur' || s === 'sunset' || s === 'neon';
  const skinTable = (s) => (s === 'sunset' ? SKIN_SUNSET : s === 'neon' ? SKIN_NEON : SKIN);
  const PAL_FUT = {
    night: { route: '#19e3ff', casing: '#021226', glow: '#19e3ff', alt: '#7a6cff', altCase: '#050b18', arrow: '#021226' },
    day: { route: '#0a66ff', casing: '#ffffff', glow: '#0a66ff', alt: '#8d84e6', altCase: '#ffffff', arrow: '#ffffff' },
  };
  const ROAD_EXPR = (r) => ['match', ['get', 'class'], 'motorway', r.motorway, 'trunk', r.trunk, 'primary', r.primary, 'secondary', r.secondary, 'tertiary', r.tertiary,
    ['minor', 'residential', 'unclassified', 'living_street', 'street'], r.minor, ['service', 'track'], r.service, ['path', 'pedestrian', 'footway', 'cycleway'], r.path, r.minor];
  /** Repeint les couches du style OpenMapTiles chargé (une seule fois par style). */
  function applySkin(m, theme, table) {
    const T = table || SKIN, k = T[theme] || T.night, layers = (m.getStyle() && m.getStyle().layers) || [];
    const set = (id, prop, v) => { try { m.setPaintProperty(id, prop, v); } catch (e) { /* propriété absente */ } };
    const hide = (id) => { try { m.setLayoutProperty(id, 'visibility', 'none'); } catch (e) { /* ignoré */ } };
    for (const l of layers) {
      if (/^rf-/.test(l.id)) continue;
      const sl = l['source-layer'] || '', id = l.id.toLowerCase(), t = l.type;
      if (t === 'background') { set(l.id, 'background-color', k.bg); continue; }
      if (t === 'hillshade') { hide(l.id); continue; }
      if (t === 'symbol') {
        if (/^(poi|housenumber|aerodrome_label|mountain_peak)$/.test(sl)) { hide(l.id); continue; }   // moins d'étiquettes = moins de travail
        const major = sl === 'place' && /city|town|country|state/.test(id);
        set(l.id, 'text-color', sl === 'transportation_name' ? k.roadText : major ? k.textMajor : k.text);
        set(l.id, 'text-halo-color', k.halo); set(l.id, 'text-halo-width', 1.2); set(l.id, 'text-halo-blur', 0);
        continue;
      }
      if (t === 'fill') {
        set(l.id, 'fill-pattern', undefined);
        const c = sl === 'water' ? k.water : sl === 'building' ? k.build : sl === 'park' || /park|grass|garden|cemetery/.test(id) ? k.park
          : /wood|forest|scrub/.test(id) ? k.wood : sl === 'aeroway' ? k.aero : /farm|field|crop|meadow/.test(id) ? k.farm || k.land : sl === 'landcover' || sl === 'landuse' ? k.land : null;
        if (c) { set(l.id, 'fill-color', c); set(l.id, 'fill-opacity', sl === 'landuse' || sl === 'landcover' ? 0.9 : 1); if (sl === 'building') set(l.id, 'fill-outline-color', k.buildLine); }
        continue;
      }
      if (t === 'fill-extrusion') { set(l.id, 'fill-extrusion-color', k.extr); set(l.id, 'fill-extrusion-opacity', k.extrOp); continue; }
      if (t === 'line') {
        set(l.id, 'line-blur', 0);
        if (sl === 'waterway' || sl === 'water') { set(l.id, 'line-color', k.waterLine); continue; }
        if (sl === 'boundary') { set(l.id, 'line-color', k.bound); continue; }
        if (sl === 'transportation' || sl === 'aeroway') {
          if (/rail|transit|ferry/.test(id)) { set(l.id, 'line-color', k.rail); continue; }
          if (/casing|outline/.test(id)) set(l.id, 'line-color', k.casing);
          else set(l.id, 'line-color', ROAD_EXPR(k.road));
          if (/tunnel/.test(id)) set(l.id, 'line-opacity', k.tunnelOp);
        }
      }
    }
  }
  const blank = (theme) => ({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': BG[theme] } }] });
  const EMPTY = () => ({ type: 'FeatureCollection', features: [] });
  const PAL = {
    night: { route: '#3ea8ff', casing: '#e8f3ff', glow: '#3ea8ff', alt: '#6f7f9f', altCase: '#0a1020', arrow: '#ffffff' },
    day: { route: '#1a73e8', casing: '#ffffff', glow: '#0b3d91', alt: '#8e9bb5', altCase: '#ffffff', arrow: '#ffffff' },
  };
  const W = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 8, a, 14, b, 18, c];
  /* 9.5 : tracé décalé de ~2 m vers la droite (on roule à droite) à fort zoom : on voit de quel côté de la chaussée on est.
     Mètres → pixels à la latitude de la France : ≈ 0,8 m/px au zoom 17, ×2 à chaque cran. */
  const SIDE_M = 2.0;
  const OFFSET = ['interpolate', ['exponential', 2], ['zoom'], 14, 0, 15, SIDE_M / 3.2, 16, SIDE_M / 1.6, 17, SIDE_M / 0.8, 18, SIDE_M / 0.4, 19, SIDE_M / 0.2];
  root.RF_SIDE_M = SIDE_M;

  /* ---------- images dessinées en canvas ---------- */
  const SMALL = new Set(['noentry', 'walk', 'lane', 'man', 'manhead', 'me', 'dz', 'cams', 'sel', 'dest', 'parked', 'heritage', 'inc']);
  function canvas(w, h, ratio, draw) {
    const c = document.createElement('canvas'); c.width = w * ratio; c.height = h * ratio;
    const x = c.getContext('2d'); x.scale(ratio, ratio); draw(x, w, h);
    return { data: x.getImageData(0, 0, w * ratio, h * ratio), ratio };
  }
  const PIN_PATH = 'M17 2C9 2 2 8.8 2 17c0 10.5 15 25 15 25s15-14.5 15-25C32 8.8 25 2 17 2Z';
  function drawPin(emoji, color, ring, big) {
    return (x, w, h) => {
      const s = big ? 1.25 : 1; x.translate(w / 2 - 17 * s, h - 44 * s); x.scale(s, s);
      const p = new Path2D(PIN_PATH);
      x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 5; x.shadowOffsetY = 2;
      x.fillStyle = color; x.fill(p); x.shadowColor = 'transparent';
      x.lineWidth = 3; x.strokeStyle = ring; x.stroke(p);
      x.beginPath(); x.arc(17, 17, 11, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
      x.font = '15px system-ui, "Noto Color Emoji", "Apple Color Emoji", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#000';
      x.fillText(emoji, 17, 18);
    };
  }
  function drawPuck(withArrow, style) {
    if (style && style.startsWith('neon')) return drawPuckNeon(withArrow);
    if (style && style.startsWith('sunset')) return drawPuckSunset(withArrow, style === 'sunset-day');
    if (style && style.startsWith('fut')) return drawPuckFut(withArrow, style === 'fut-day');
    return (x, w, h) => {
      const cx = w / 2, cy = h / 2;
      x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 6; x.shadowOffsetY = 1;
      x.beginPath(); x.arc(cx, cy, 15, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); x.shadowColor = 'transparent';
      x.beginPath(); x.arc(cx, cy, 12, 0, Math.PI * 2); x.fillStyle = '#2563eb'; x.fill();
      if (withArrow) {
        x.beginPath(); x.moveTo(cx, cy - 8); x.lineTo(cx + 6.5, cy + 6); x.lineTo(cx, cy + 2.5); x.lineTo(cx - 6.5, cy + 6); x.closePath(); x.fillStyle = '#fff'; x.fill();
      } else { x.beginPath(); x.arc(cx, cy, 4.5, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); }
    };
  }
  /** 9.9 : curseur « Futur » — flèche néon nette sur disque sombre, anneau fin (dessiné une seule fois). */
  function drawPuckFut(withArrow, day) {
    const neon = day ? '#0a66ff' : '#19e3ff', core = day ? '#ffffff' : '#041226', ring = day ? '#0a66ff' : '#19e3ff';
    return (x, w, h) => {
      const cx = w / 2, cy = h / 2;
      x.beginPath(); x.arc(cx, cy, 16, 0, Math.PI * 2); x.fillStyle = core; x.fill();
      x.lineWidth = 2; x.strokeStyle = ring; x.stroke();
      x.beginPath(); x.arc(cx, cy, 19.5, 0, Math.PI * 2); x.lineWidth = 1; x.strokeStyle = day ? 'rgba(10,102,255,.35)' : 'rgba(25,227,255,.35)'; x.stroke();
      if (withArrow) {
        x.beginPath(); x.moveTo(cx, cy - 10); x.lineTo(cx + 7.5, cy + 7.5); x.lineTo(cx, cy + 3.5); x.lineTo(cx - 7.5, cy + 7.5); x.closePath();
        x.fillStyle = neon; x.fill(); x.lineWidth = 1; x.strokeStyle = day ? '#003a99' : '#b8f6ff'; x.stroke();
      } else { x.beginPath(); x.arc(cx, cy, 5, 0, Math.PI * 2); x.fillStyle = neon; x.fill(); }
    };
  }
  /** 10.7 : curseur « Sunset » — flèche blanche bien détourée sur disque violet, anneau rose (dessiné une seule fois). */
  function drawPuckNeon(withArrow) {
    return (x, w, h) => {
      const cx = w / 2, cy = h / 2;
      x.beginPath(); x.arc(cx, cy, 17, 0, Math.PI * 2); x.fillStyle = '#1a1030'; x.fill();
      x.lineWidth = 2.5; x.strokeStyle = '#22e6ff'; x.stroke();
      if (withArrow) { x.beginPath(); x.moveTo(cx, cy - 12); x.lineTo(cx + 9, cy + 9); x.lineTo(cx, cy + 4); x.lineTo(cx - 9, cy + 9); x.closePath(); x.fillStyle = '#e6f6ff'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#a64dff'; x.stroke(); }
      else { x.beginPath(); x.arc(cx, cy, 5.5, 0, Math.PI * 2); x.fillStyle = '#e6f6ff'; x.fill(); }
    };
  }
  function drawPuckSunset(withArrow, day) {
    const ring = day ? '#8a2cff' : '#ff3fd2', core = day ? '#8a2cff' : '#2a0b3d';
    return (x, w, h) => {
      const cx = w / 2, cy = h / 2;
      x.beginPath(); x.arc(cx, cy, 17, 0, Math.PI * 2); x.fillStyle = core; x.fill();
      x.lineWidth = 2.5; x.strokeStyle = ring; x.stroke();
      if (withArrow) {
        x.beginPath(); x.moveTo(cx, cy - 12); x.lineTo(cx + 9, cy + 9); x.lineTo(cx, cy + 4); x.lineTo(cx - 9, cy + 9); x.closePath();
        x.fillStyle = '#ffffff'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#16021a'; x.stroke();
      } else { x.beginPath(); x.arc(cx, cy, 5.5, 0, Math.PI * 2); x.fillStyle = '#ffffff'; x.fill(); }
    };
  }
  function drawChevron() {
    return (x, w, h) => {
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.lineCap = 'round'; x.lineJoin = 'round';
      x.beginPath(); x.moveTo(w / 2 - 3.5, h / 2 - 5); x.lineTo(w / 2 + 3.5, h / 2); x.lineTo(w / 2 - 3.5, h / 2 + 5); x.stroke();
    };
  }

  const MapView = {
    map: null, theme: 'night', styleIdx: 0, _styleOk: false, _listeners: {}, _images: {}, state: {},
    _sig: {}, _me: null, _disp: null, _tw: null, _raf: 0, _lpTimer: 0, _suppress: 0,

    on(evt, fn) { (this._listeners[evt] = this._listeners[evt] || []).push(fn); },
    emit(evt, data) { (this._listeners[evt] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); },

    skin: 'futur',
    styleFor() {
      if (root.RF_STYLE) return root.RF_STYLE;
      const list = (isFut(this.skin) ? FUT_STYLES : STYLES)[this.theme];
      return this.styleIdx < list.length ? list[this.styleIdx] : blank(this.theme);
    },

    init(container, opts) {
      opts = opts || {};
      this.theme = opts.theme || 'night';
      if (opts.skin) this.skin = opts.skin;
      ['noentry', 'zones', 'dz', 'cams', 'heritage', 'parked', 'walk', 'lane', 'man', 'manhead', 'events', 'static', 'route', 'alts', 'inc', 'me', 'dest', 'places', 'sel'].forEach((k) => { this.state[k] = EMPTY(); });
      const m = this.map = new maplibregl.Map({
        container, style: this.styleFor(), center: [opts.lon || 2.3522, opts.lat || 48.8566], zoom: opts.zoom || 12,
        attributionControl: false, pitchWithRotate: true, dragRotate: true, touchPitch: true, maxPitch: 60, fadeDuration: 0, antialias: false,   // 7.4 : moins de travail GPU
        // 7.1 : définition plafonnée (≤ 2 pixels par point au lieu de ~3) → bien moins de travail GPU et de chaleur
        pixelRatio: root.Perf ? root.Perf.dpr() : Math.min(2, root.devicePixelRatio || 1),
      });
      // définition ajustée selon le niveau d'économie et la petite fenêtre
      setInterval(() => {
        if (!root.Perf || document.hidden || !m.setPixelRatio) return;
        const want = root.Perf.dpr();
        if (Math.abs(m.getPixelRatio() - want) > 0.05) { try { m.setPixelRatio(want); } catch (e) { /* ignoré */ } }
      }, 2000);
      m.on('style.load', () => this.installLayers());
      m.on('error', (e) => {
        const err = e && e.error; if (!err) return;
        // l'erreur d'un style indisponible (hors ligne, serveur HS) : on passe au style suivant, puis à un fond uni
        if (!this._styleOk && !root.RF_STYLE) {
          this.styleIdx++;
          const L = (isFut(this.skin) ? FUT_STYLES : STYLES)[this.theme];
          if (this.styleIdx > L.length) return;
          if (this.styleIdx === L.length) this.emit('offline', err);
          try { this.dropCustom(); m.setStyle(this.styleFor(), { diff: false }); } catch (x) { /* ignoré */ }
        }
      });
      m.on('rotate', () => this.emit('bearing', m.getBearing()));
      m.on('pitch', () => this.emit('pitch', m.getPitch()));
      m.on('dragstart', () => this.emit('userinteract', 'drag'));
      m.on('rotatestart', (e) => { if (e.originalEvent) this.emit('userinteract', 'rotate'); });
      m.on('pitchstart', (e) => { if (e.originalEvent) this.emit('userinteract', 'pitch'); });
      m.on('zoomstart', (e) => { if (e.originalEvent) this.emit('userinteract', 'zoom'); });
      m.on('moveend', () => this.emit('moveend'));
      m.on('click', (e) => this.onClick(e));
      m.on('contextmenu', (e) => { this._suppress = Date.now() + 500; this.emit('longpress', { lat: e.lngLat.lat, lon: e.lngLat.lng }); });
      this.bindLongPress(m.getCanvasContainer());
      return m;
    },

    /** Appui long tactile (le « contextmenu » n'est pas déclenché de façon fiable sur tous les WebView). */
    bindLongPress(el) {
      let sx = 0, sy = 0;
      const cancel = () => { clearTimeout(this._lpTimer); this._lpTimer = 0; };
      el.addEventListener('touchstart', (e) => {
        cancel(); if (e.touches.length !== 1) return;
        const t = e.touches[0]; sx = t.clientX; sy = t.clientY;
        this._lpTimer = setTimeout(() => {
          const r = el.getBoundingClientRect(); const ll = this.map.unproject([sx - r.left, sy - r.top]);
          this._suppress = Date.now() + 600; this._lpTimer = 0;
          try { navigator.vibrate && navigator.vibrate(25); } catch (x) { /* ignoré */ }
          this.emit('longpress', { lat: ll.lat, lon: ll.lng });
        }, 550);
      }, { passive: true });
      el.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t && Math.hypot(t.clientX - sx, t.clientY - sy) > 9) cancel(); }, { passive: true });
      el.addEventListener('touchend', cancel, { passive: true });
      el.addEventListener('touchcancel', cancel, { passive: true });
    },

    onClick(e) {
      if (Date.now() < this._suppress) return;
      const m = this.map, p = e.point;
      const have = (ids) => ids.filter((id) => m.getLayer(id));
      const her = have(['rf-heritage']).length ? m.queryRenderedFeatures([[p.x - 16, p.y - 16], [p.x + 16, p.y + 16]], { layers: ['rf-heritage'] }) : [];
      if (her.length && root.RF && root.RF.showHeritage) { root.RF.showHeritage(her[0].properties.id); return; }
      const hit = m.queryRenderedFeatures([[p.x - 20, p.y - 38], [p.x + 20, p.y + 10]], { layers: have(['rf-dest', 'rf-sel', 'rf-places', 'rf-events', 'rf-static']) });
      if (hit.length) { const f = hit[0]; this.emit('feature', { layer: f.layer.id, props: f.properties, lat: e.lngLat.lat, lon: e.lngLat.lng }); return; }
      const alt = m.queryRenderedFeatures([[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]], { layers: have(['rf-alt-hit']) });
      if (alt.length) { this.emit('alt', alt[0].properties.id); return; }
      // 7.0 : un lieu du fond de carte (monument, musée, commerce…) ouvre sa fiche
      try {
        const poi = m.queryRenderedFeatures([[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]]).find((f) => f.sourceLayer === 'poi' && f.properties && (f.properties['name:fr'] || f.properties.name));
        if (poi && root.RF && root.RF.openPlace) {
          const c = poi.geometry && poi.geometry.type === 'Point' ? poi.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat];
          root.RF.openPlace({ title: poi.properties['name:fr'] || poi.properties.name, lat: c[1], lon: c[0], kind: poi.properties.subclass || poi.properties.class });
          return;
        }
      } catch (err) { /* style sans couche poi */ }
      this.emit('mapclick', { lat: e.lngLat.lat, lon: e.lngLat.lng });
    },

    /* ---------- images ---------- */
    registerImage(name, w, h, ratio, draw) { this._images[name] = { w, h, ratio, draw }; this._addImage(name); },
    _addImage(name) {
      const m = this.map, spec = this._images[name];
      if (!m || !spec || !m.isStyleLoaded() && !this._styleOk) return;
      try { if (m.hasImage(name)) return; const c = canvas(spec.w, spec.h, spec.ratio, spec.draw); m.addImage(name, c.data, { pixelRatio: c.ratio }); } catch (e) { /* style en cours de remplacement */ }
    },
    /** Nom d'image d'une épingle (créée à la demande). */
    pin(emoji, color, ring, big) {
      const name = `pin|${emoji}|${color}|${ring}|${big ? 1 : 0}`;
      if (!this._images[name]) this.registerImage(name, big ? 44 : 34, big ? 56 : 44, 2, drawPin(emoji, color, ring, big));
      else this._addImage(name);
      return name;
    },

    installLayers() {
      this._styleGen = (this._styleGen || 0) + 1;
      const m = this.map; this._styleOk = true;
      const fut = isFut(this.skin), sun = this.skin === 'sunset', neon = this.skin === 'neon', pal = (neon ? PAL_NEON : sun ? PAL_SUNSET : fut ? PAL_FUT : PAL)[this.theme];
      if (fut) { try { applySkin(m, this.theme, skinTable(this.skin)); } catch (e) { /* style inattendu : on garde ses couleurs */ } }
      this._puckStyle = neon ? 'neon-night' : sun ? 'sunset-' + this.theme : fut ? 'fut-' + this.theme : 'classic';
      if (this._mk && this._mkStyle !== this._puckStyle) { try { this._mk.remove(); } catch (e) { /* ignoré */ } this._mk = null; this._mkEl = null; }
      this.registerImage('puck', 44, 44, 2, drawPuck(true, this._puckStyle));
      this.registerImage('puck-dot', 44, 44, 2, drawPuck(false, this._puckStyle));
      this.registerImage('chevron', 16, 16, 2, drawChevron());
      this.registerImage('manhead', 40, 40, 2, (c) => { c.fillStyle = '#ffffff'; c.strokeStyle = '#0a1020'; c.lineWidth = 2; c.beginPath(); c.moveTo(20, 3); c.lineTo(37, 30); c.lineTo(20, 23); c.lineTo(3, 30); c.closePath(); c.fill(); c.stroke(); });
      Object.keys(this._images).forEach((n) => this._addImage(n));
      Object.keys(this.state).forEach((k) => { if (!m.getSource('rf-' + k)) m.addSource('rf-' + k, { type: 'geojson', data: this.state[k] }); });
      const first = (m.getStyle().layers || []).find((l) => l.type === 'symbol');
      const before = first && first.id;
      const add = (layer, b) => { if (!m.getLayer(layer.id)) m.addLayer(layer, b); };
      const round = { 'line-cap': 'round', 'line-join': 'round' };
      // zones de danger (cercles de 4 km) : sous l'itinéraire
      add({ id: 'rf-zones-fill', type: 'fill', source: 'rf-zones', paint: { 'fill-color': '#ff8a3d', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.10, 12, 0.12, 15, 0.035] } }, before);   // 9.9 : presque transparent quand on est dedans
      add({ id: 'rf-zones-line', type: 'line', source: 'rf-zones', paint: { 'line-color': '#ff8a3d', 'line-width': 1.6, 'line-dasharray': [3, 2], 'line-opacity': 0.75 } }, before);
      this.install3D(before);
      // zones de danger le long de l'itinéraire (segments de route, sans point précis)
      add({ id: 'rf-dz-case', type: 'line', source: 'rf-dz', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ff8a3d', 'line-opacity': 0.45, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 8, 14, 18, 18, 34] } });
      add({ id: 'rf-dz', type: 'line', source: 'rf-dz', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ff8a3d', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 14, 4, 18, 7], 'line-dasharray': [2, 1.5] } });
      // voiture garée
      add({ id: 'rf-parked', type: 'circle', source: 'rf-parked', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 6, 16, 12], 'circle-color': '#1f6feb', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
      try { if ((m.getStyle() || {}).glyphs) add({ id: 'rf-parked-label', type: 'symbol', source: 'rf-parked', minzoom: 12, layout: { 'text-field': 'P', 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff' } }); } catch (e) { /* pas de polices */ }
      // patrimoine local (fiches historiques)
      // 10.3 : sens interdits signalés — petit disque rouge à barre blanche (dessiné comme le panneau)
      add({ id: 'rf-noentry', type: 'circle', source: 'rf-noentry', minzoom: 12, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 5, 17, 10], 'circle-color': '#d62839', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } }, before);
      add({ id: 'rf-heritage', type: 'circle', source: 'rf-heritage', minzoom: 10.5, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 11], 'circle-color': '#7c4dff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
      try { if ((m.getStyle() || {}).glyphs) add({ id: 'rf-heritage-label', type: 'symbol', source: 'rf-heritage', minzoom: 12, layout: { 'text-field': ['get', 'title'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-max-width': 10 }, paint: { 'text-color': '#4a2bb5', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } }); } catch (e) { /* pas de polices */ }
      // radars à position exacte : pays où c'est autorisé seulement
      add({ id: 'rf-cams', type: 'circle', source: 'rf-cams', minzoom: 9, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 15, 9], 'circle-color': '#ffffff', 'circle-stroke-color': '#e0323e', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 15, 4] } });
      add({ id: 'rf-alt-case', type: 'line', source: 'rf-alts', layout: round, paint: { 'line-color': pal.altCase, 'line-width': W(5, 11, 20), 'line-opacity': 0.9 } }, before);
      add({ id: 'rf-alt', type: 'line', source: 'rf-alts', layout: round, paint: { 'line-color': pal.alt, 'line-width': W(3, 7, 13) } }, before);
      add({ id: 'rf-alt-hit', type: 'line', source: 'rf-alts', layout: round, paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 26 } }, before);
      // 9.5 : tracé large et lisible — halo, liseré clair, trait plein, décalé du côté où l'on roule à fort zoom
      add({ id: 'rf-route-glow', type: 'line', source: 'rf-route', layout: round, paint: { 'line-color': pal.glow, 'line-opacity': 0.28, 'line-width': W(12, 24, 44), 'line-offset': OFFSET } }, before);
      add({ id: 'rf-route-case', type: 'line', source: 'rf-route', layout: round, paint: { 'line-color': pal.casing, 'line-width': W(8, 17, 32), 'line-offset': OFFSET } }, before);
      add({ id: 'rf-route', type: 'line', source: 'rf-route', layout: round, paint: { 'line-color': pal.route, 'line-width': W(5.5, 12, 24), 'line-offset': OFFSET } }, before);
      add({ id: 'rf-route-inc', type: 'line', source: 'rf-inc', layout: round, paint: { 'line-color': ['match', ['get', 'sev'], 2, '#ff4d5e', '#ffb020'], 'line-width': W(5.5, 12, 24), 'line-offset': OFFSET } }, before);
      // à pied : liaison en pointillés entre la position réelle (jardin, place) et le chemin à suivre
      add({ id: 'rf-walk', type: 'line', source: 'rf-walk', layout: round, paint: { 'line-color': pal.route, 'line-width': W(2, 4, 7), 'line-dasharray': [0.1, 2], 'line-opacity': 0.85 } }, before);
      add({ id: 'rf-route-arrows', type: 'symbol', source: 'rf-route', minzoom: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'chevron', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.8, 17, 1.25], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-offset': ['interpolate', ['exponential', 2], ['zoom'], 14, ['literal', [0, 0]], 17, ['literal', [0, 2]], 19, ['literal', [0, 8]]] } }, before);
      const up = { 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-pitch-alignment': 'viewport', 'icon-rotation-alignment': 'viewport' };
      const sz = ['interpolate', ['linear'], ['zoom'], 9, 0.6, 13, 0.85, 16, 1];
      // voie à prendre avant la manœuvre : liseré cyan du côté du virage (gauche/droite)
      add({ id: 'rf-lane', type: 'line', source: 'rf-lane', layout: round, paint: { 'line-color': '#22d3ee', 'line-opacity': 0.9, 'line-width': W(2, 5, 10),
        'line-offset': ['interpolate', ['linear'], ['zoom'], 13, ['*', ['get', 's'], 4], 16, ['*', ['get', 's'], 9], 19, ['*', ['get', 's'], 20]] } }, before);
      // flèche de la prochaine manœuvre, posée sur la chaussée
      add({ id: 'rf-man-case', type: 'line', source: 'rf-man', layout: round, paint: { 'line-color': '#0a1020', 'line-width': W(6, 14, 26), 'line-opacity': 0.55 } }, before);
      add({ id: 'rf-man', type: 'line', source: 'rf-man', layout: round, paint: { 'line-color': '#ffffff', 'line-width': W(3, 8, 15) } }, before);
      add({ id: 'rf-manhead', type: 'symbol', source: 'rf-manhead', layout: { 'icon-image': 'manhead', 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 18, 1.6], 'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, before);
      add({ id: 'rf-static', type: 'symbol', source: 'rf-static', minzoom: 12.5, layout: Object.assign({ 'icon-image': ['get', 'img'], 'icon-size': sz, 'symbol-sort-key': ['get', 'sort'] }, up) });
      add({ id: 'rf-events', type: 'symbol', source: 'rf-events', layout: Object.assign({ 'icon-image': ['get', 'img'], 'icon-size': sz, 'symbol-sort-key': ['get', 'sort'] }, up) });
      add({ id: 'rf-places', type: 'symbol', source: 'rf-places', layout: Object.assign({ 'icon-image': ['get', 'img'], 'icon-size': 1 }, up) });
      add({ id: 'rf-dest', type: 'symbol', source: 'rf-dest', layout: Object.assign({ 'icon-image': ['get', 'img'], 'icon-size': 1 }, up) });
      add({ id: 'rf-sel', type: 'symbol', source: 'rf-sel', layout: Object.assign({ 'icon-image': ['get', 'img'], 'icon-size': 1 }, up) });
      this.setWalkStyle(this._walk);
      add({ id: 'rf-me-halo', type: 'circle', source: 'rf-me', paint: { 'circle-radius': 26, 'circle-color': '#4aa3ff', 'circle-opacity': 0.18, 'circle-pitch-alignment': 'map' } });
      add({ id: 'rf-me', type: 'symbol', source: 'rf-me', layout: { 'icon-image': ['get', 'img'], 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      // couche 3D personnalisée ajoutée seulement quand la projection du nouveau style est prête (sinon MapLibre plante)
      const addCar = () => { if (root.Car3D && m.style && m.style.projection && !m.getLayer(root.Car3D.id)) { try { m.addLayer(root.Car3D.layer(this)); this.setCar3D(this._car3d); } catch (e) { /* WebGL indisponible */ } } };
      m.once('idle', addCar);
      this.setCar3D(this._car3d);
      if (this._parked) this.setParked(this._parked);
      this.emit('styleready', this.theme);
    },

    /* ---------- 3D : bâtiments extrudés, relief, ciel/brume ---------- */
    opts3d: { relief: true, buildings: true, wet: false },
    install3D(before) {
      const m = this.map, st = m.getStyle() || {}, srcs = st.sources || {};
      const vec = Object.keys(srcs).find((k) => srcs[k].type === 'vector' && /openmaptiles|openfreemap/i.test(k + (srcs[k].url || '')));
      const hasExtr = (st.layers || []).some((l) => l.type === 'fill-extrusion');
      // bâtiments 3D à partir du zoom 15
      (st.layers || []).filter((l) => l.type === 'fill-extrusion').forEach((l) => { try { m.setLayerZoomRange(l.id, 15, 24); } catch (e) { /* ignoré */ } });
      if (vec && !hasExtr && this.opts3d.buildings && !m.getLayer('rf-buildings')) {
        try {
          m.addLayer({ id: 'rf-buildings', type: 'fill-extrusion', source: vec, 'source-layer': 'building', minzoom: 15,
            paint: { 'fill-extrusion-color': isFut(this.skin) ? skinTable(this.skin)[this.theme].extr : this.theme === 'night' ? '#1c2a44' : '#d9dee8', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.82 } }, before);
        } catch (e) { /* style sans couche « building » */ }
      }
      this.setRelief(this.opts3d.relief);
      this.setAtmosphere();
    },
    setRelief(on) {
      this.opts3d.relief = !!on; const m = this.map; if (!m || !this._styleOk) return;
      try {
        if (on) {
          if (!m.getSource('rf-dem')) m.addSource('rf-dem', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Relief : Mapzen Terrain Tiles (AWS Open Data)' });
          m.setTerrain({ source: 'rf-dem', exaggeration: 1.15 });
        } else if (m.getTerrain && m.getTerrain()) m.setTerrain(null);
      } catch (e) { /* relief non pris en charge */ }
    },
    setBuildings(on) { this.opts3d.buildings = !!on; try { if (this.map.getLayer('rf-buildings')) this.map.setLayoutProperty('rf-buildings', 'visibility', on ? 'visible' : 'none'); } catch (e) { /* ignoré */ } },
    /** Ciel et brume selon le thème et la météo (pluie : horizon gris, chaussée « mouillée » plus sombre). */
    setAtmosphere(wet) {
      if (wet != null) this.opts3d.wet = !!wet;
      const m = this.map; if (!m || !m.setSky) return;
      const night = this.theme === 'night', w = this.opts3d.wet, fut = isFut(this.skin), sun = this.skin === 'sunset';
      try {
        m.setSky({ 'sky-color': night ? (sun ? '#14061f' : fut ? '#02060f' : '#0a1222') : w ? '#9aa6b5' : sun ? '#ffb38a' : fut ? '#cfe2ff' : '#7fb6ff', 'horizon-color': night ? (sun ? '#5a1450' : fut ? '#0b1d3f' : '#1d2b45') : w ? '#c3cad3' : sun ? '#ffe0c2' : '#dbe9ff', 'fog-color': night ? (sun ? '#120a22' : fut ? '#050b18' : '#0d1626') : w ? '#b8c0ca' : sun ? '#fbeadf' : '#eef3fa', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': w ? 0.35 : 0.6, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0.4, 15, 0] });
      } catch (e) { /* ignoré */ }
      try { if (m.getLayer('rf-route')) m.setPaintProperty('rf-route', 'line-opacity', w ? 0.92 : 1); } catch (e) { /* ignoré */ }
    },
    /** Retire la couche WebGL personnalisée avant un changement de style. */
    dropCustom() { try { if (root.Car3D && this.map && this.map.getLayer(root.Car3D.id)) this.map.removeLayer(root.Car3D.id); } catch (e) { /* ignoré */ } },
    /** Véhicule 3D à la place du curseur plat (guidage). */
    setCar3D(on) {
      this._car3d = !!on; const m = this.map;
      if (root.Car3D) root.Car3D.show(on);
      ['rf-me', 'rf-me-halo'].forEach((id) => { try { if (m && m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible'); } catch (e) { /* ignoré */ } });
      if (this._mkEl) this._mkEl.style.display = on || !this._disp ? 'none' : '';
    },
    /** Tunnel : brume dense et horizon sombre (en plus du voile CSS #tunnelfog). */
    setTunnel(on) {
      this.opts3d.tunnel = !!on; const m = this.map; if (!m || !m.setSky) return;
      if (!on) { this.setAtmosphere(); return; }
      try { m.setSky({ 'sky-color': '#1b1d22', 'horizon-color': '#2a2c31', 'fog-color': '#3a3d44', 'sky-horizon-blend': 1, 'horizon-fog-blend': 1, 'fog-ground-blend': 0.05, 'atmosphere-blend': 0 }); } catch (e) { /* ignoré */ }
    },
    /** Rendu adaptatif : coupe le relief puis les bâtiments si l'image tombe sous 45 i/s pendant plusieurs secondes. */
    startFpsGuard(onDegrade) {
      // 7.1 : plus de boucle requestAnimationFrame permanente ; le régulateur de perf.js décide du niveau d'économie
      if (!root.Perf) return;
      root.Perf.onLevel.push((l) => {
        if (l >= 1) { if (this.opts3d.relief) { this.setRelief(false); onDegrade && onDegrade('relief'); } if (this.opts3d.buildings) { this.setBuildings(false); onDegrade && onDegrade('buildings'); } }
        if (l >= 2 && this._car3d) { this.setCar3D(false); onDegrade && onDegrade('car3d'); }
      });
    },

    /* ---------- données ---------- */
    setZones(list) {
      const Z = root.Zones;
      this._set('zones', { type: 'FeatureCollection', features: (list || []).slice(0, 400).map((z) => ({ type: 'Feature', properties: { id: z.id }, geometry: { type: 'Polygon', coordinates: [Z.circle(z, 40)] } })) });
    },
    /** pts : [[lat,lon]…] de la flèche de manœuvre ; null pour l'effacer. */
    setDangerSegments(list) {
      this._set('dz', { type: 'FeatureCollection', features: (list || []).filter((p) => p && p.length > 1).map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.map((q) => [q[1], q[0]]) } })) });
    },
    /** Itinéraire piéton : trait en pointillés ronds (style plan de ville), sans flèches de voiture. */
    setWalkStyle(on) {
      // 7.1 : n'agir que si l'état change (changer line-dasharray recalcule les tuiles de l'itinéraire : coûteux)
      if (this._walkApplied === !!on && this._walkStyleGen === this._styleGen) { this._walk = !!on; return; }
      this._walk = !!on; const m = this.map; if (!m || !m.getLayer || !m.getLayer('rf-route')) return;
      this._walkApplied = !!on; this._walkStyleGen = this._styleGen;
      try {
        m.setPaintProperty('rf-route', 'line-dasharray', on ? [0.01, 1.6] : null);
        m.setPaintProperty('rf-route-case', 'line-opacity', on ? 0 : 1);
        if (m.getLayer('rf-route-glow')) m.setPaintProperty('rf-route-glow', 'line-opacity', on ? 0 : 0.28);
        m.setLayoutProperty('rf-route', 'line-cap', 'round');
        ['rf-route', 'rf-route-case', 'rf-route-glow', 'rf-route-inc'].forEach((id) => { if (m.getLayer(id)) m.setPaintProperty(id, 'line-offset', on ? 0 : OFFSET); });   // à pied : pas de côté de chaussée
        if (m.getLayer('rf-route-arrows')) m.setLayoutProperty('rf-route-arrows', 'visibility', on ? 'none' : 'visible');
      } catch (e) { /* ignoré */ }
    },
    setWalkLink(a, b) {
      if (!(a && b) && this.state.walk && !this.state.walk.features.length) return;   // déjà vide : pas de setData inutile
      this._set('walk', { type: 'FeatureCollection', features: a && b ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } }] : [] });
    },
    setParked(c) {
      this._parked = c;
      this._set('parked', { type: 'FeatureCollection', features: c ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } }] : [] });
    },
    setHeritage(list) {
      this._set('heritage', { type: 'FeatureCollection', features: (list || []).map((p) => ({ type: 'Feature', properties: { id: p.id, title: p.title }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    },
    setNoEntry(fc) { this._set('noentry', fc); },
    setCams(list) {
      this._set('cams', { type: 'FeatureCollection', features: (list || []).map((c) => ({ type: 'Feature', properties: { v: c.vma || '' }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) });
    },
    setLane(pts, side) {
      this._set('lane', { type: 'FeatureCollection', features: pts && pts.length > 1 && side ? [{ type: 'Feature', properties: { s: side }, geometry: { type: 'LineString', coordinates: pts.map((p) => [p[1], p[0]]) } }] : [] });
    },
    setManeuver(pts) {
      if (!pts || pts.length < 2) { this._set('man', EMPTY()); this._set('manhead', EMPTY()); return; }
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const brg = root.Geo ? root.Geo.bearing(a[0], a[1], b[0], b[1]) : 0;
      this._set('man', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map((p) => [p[1], p[0]]) } }] });
      this._set('manhead', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { b: brg }, geometry: { type: 'Point', coordinates: [b[1], b[0]] } }] });
    },
    _set(name, fc) {
      // 7.1 : petites couches mises à jour souvent (manœuvre, voie, liaisons…) → pas de setData si rien n'a changé
      if (SMALL.has(name)) { let sig = ''; try { sig = JSON.stringify(fc); } catch (e) { /* ignoré */ } if (sig && this._sig[name] === sig && this.state[name]) return; this._sig[name] = sig; }
      this.state[name] = fc; const s = this.map && this.map.getSource && this.map.getSource('rf-' + name); if (s) s.setData(fc);
    },
    setEvents(dynamicList, staticList) {
      const f = (l) => ({ type: 'FeatureCollection', features: l.map((e) => ({ type: 'Feature', properties: { id: e.id, img: e.img, sort: e.sort || 0, kind: e.kind || '' }, geometry: { type: 'Point', coordinates: [e.lon, e.lat] } })) });
      this._set('events', f(dynamicList)); this._set('static', f(staticList || []));
    },
    setPlaces(list) {
      this._set('places', { type: 'FeatureCollection', features: (list || []).map((p, i) => ({ type: 'Feature', properties: { id: p.id || 'p' + i, img: p.img, idx: i }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    },
    setSelected(p) {
      this._set('sel', { type: 'FeatureCollection', features: p ? [{ type: 'Feature', properties: { id: 'sel', img: p.img }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }] : [] });
    },
    setDest(list) {
      this._set('dest', { type: 'FeatureCollection', features: (list || []).map((p, i) => ({ type: 'Feature', properties: { id: 'd' + i, img: p.img, idx: i }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    },
    setRoute(pts) {
      this._set('route', { type: 'FeatureCollection', features: pts && pts.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map((p) => [p[1], p[0]]) } }] : [] });
    },
    setAlts(list) {
      this._set('alts', { type: 'FeatureCollection', features: (list || []).map((r) => ({ type: 'Feature', properties: { id: r.id }, geometry: { type: 'LineString', coordinates: r.pts.map((p) => [p[1], p[0]]) } })) });
    },
    setIncidents(list) {
      this._set('inc', { type: 'FeatureCollection', features: (list || []).filter((s) => s.pts.length > 1).map((s) => ({ type: 'Feature', properties: { sev: s.sev }, geometry: { type: 'LineString', coordinates: s.pts.map((p) => [p[1], p[0]]) } })) });
    },

    /* ---------- position (animée) ---------- */
    setMe(p) {
      if (!p) { this._me = null; this._disp = null; this._set('me', EMPTY()); this._drawMe(); return; }
      const to = { lat: p.lat, lon: p.lon, heading: p.heading == null || isNaN(p.heading) ? (this._disp ? this._disp.heading : 0) : p.heading, img: p.moving ? 'puck' : 'puck-dot' };
      if (!this._disp) { this._disp = Object.assign({}, to); this._drawMe(); this._me = to; return; }
      // 11.6 : « carte en mouvement » — le curseur glisse en continu d'un point GPS au suivant (1 s), et, en roulant,
      // la durée du glissement suit l'intervalle réel entre deux points pour ne jamais marquer d'arrêt ; la caméra le suit image par image.
      const dd = this._disp, still = !p.snap && !this._tw && Math.abs(dd.lat - to.lat) < 5e-6 && Math.abs(dd.lon - to.lon) < 7e-6 && Math.abs(((to.heading - dd.heading + 540) % 360) - 180) < 1;
      if (still && dd.img === to.img) { this._me = to; return; }                     // 7.4 / 11.6 : à l'arrêt, rien ne bouge (aucun rendu)
      const tn = performance.now(); if (this._lastSet) { const gap = tn - this._lastSet; if (gap > 500 && gap < 2500) this._gap = this._gap ? this._gap * 0.7 + gap * 0.3 : gap; } this._lastSet = tn;
      this._tw = { from: Object.assign({}, this._disp), to, t0: tn, dur: p.snap ? 0 : Math.max(800, Math.min(1300, (this._gap || 1000) + 30)), still };
      this._me = to;
      if (!this._raf) this._raf = requestAnimationFrame(() => this._tick());
    },
    _tick() {
      const tw = this._tw; this._raf = 0; if (!tw) return;
      const now = performance.now();
      if (this._lastFrame && now - this._lastFrame < 31 && tw.dur) { this._raf = requestAnimationFrame(() => this._tick()); return; }   // 30 images/s au plus
      this._lastFrame = now;
      const raw = tw.dur ? (now - tw.t0) / tw.dur : 1, kmax = 1, k = Math.min(1, raw), kh = k;
      let dh = ((tw.to.heading - tw.from.heading + 540) % 360) - 180;
      this._disp = { lat: tw.from.lat + (tw.to.lat - tw.from.lat) * k, lon: tw.from.lon + (tw.to.lon - tw.from.lon) * k, heading: (tw.from.heading + dh * kh + 360) % 360, img: tw.to.img };
      this._drawMe();
      if (!tw.still) this._camStep(raw >= kmax);            // à l'arrêt (seul le curseur change d'aspect) : la carte ne bouge pas
      if (raw < kmax) this._raf = requestAnimationFrame(() => this._tick()); else this._tw = null;
    },
    /** 11.6 : caméra verrouillée sur le véhicule (comme la mini-carte de GTA) : centre = curseur affiché, carte tournée
     *  dans le sens de la marche ; zoom, inclinaison et marges rejoignent leur cible en douceur. camFollow() est fourni par l'app. */
    camFollow: null,
    _camStep(last) {
      const d = this._disp, f = this.camFollow && this.camFollow(), m = this.map;
      if (!f || !d || !m) { this._cam = null; return; }
      try {
        const c = this._cam || (this._cam = { z: m.getZoom(), p: m.getPitch(), b: m.getBearing(), pt: (m.getPadding && m.getPadding().top) || 0, pb: (m.getPadding && m.getPadding().bottom) || 0 });
        const a = last ? 1 : 0.14, lerp = (x, y) => x + (y - x) * a;
        if (f.zoom != null) c.z = lerp(c.z, f.zoom);
        if (f.pitch != null) c.p = lerp(c.p, f.pitch);
        if (f.headingUp && d.heading != null) { const db = ((d.heading - c.b + 540) % 360) - 180; c.b = (c.b + db * (last ? 1 : 0.3) + 360) % 360; }
        if (f.padding) { c.pt = lerp(c.pt, f.padding.top || 0); c.pb = lerp(c.pb, f.padding.bottom || 0); }
        const key = [d.lon.toFixed(7), d.lat.toFixed(7), c.z.toFixed(3), c.p.toFixed(1), c.b.toFixed(1), Math.round(c.pt), Math.round(c.pb)].join();
        if (key === this._camKey) return; this._camKey = key;
        m.jumpTo({ center: [d.lon, d.lat], zoom: c.z, pitch: c.p, bearing: c.b, padding: { top: Math.round(c.pt), bottom: Math.round(c.pb), left: 0, right: 0 } });
      } catch (e) { this._cam = null; }
    },
    /** l'utilisateur a touché la carte ou une autre animation a pris la main : la caméra relira l'état réel */
    camReset() { this._cam = null; },
    meMoving() { return !!this._tw; },
    /** 7.1 : curseur en marqueur DOM (déplacé par transform CSS) au lieu d'une source GeoJSON réécrite à chaque image. */
    _puck() {
      if (this._mk || !this.map || !root.maplibregl || !root.maplibregl.Marker) return this._mk;
      const el = document.createElement('div'); el.className = 'rf-puck'; el.setAttribute('aria-hidden', 'true');
      const halo = document.createElement('div'); halo.className = 'rf-puck-halo'; el.appendChild(halo);
      const mk = (arrow) => { const c = document.createElement('canvas'); c.width = 88; c.height = 88; c.className = 'rf-puck-img'; const x = c.getContext('2d'); x.scale(2, 2); drawPuck(arrow, this._puckStyle)(x, 44, 44); return c; };
      el.classList.toggle('fut', !!(this._puckStyle && /^(fut|sunset|neon)/.test(this._puckStyle))); el.classList.toggle('sunset', !!(this._puckStyle && this._puckStyle.startsWith('sunset'))); el.classList.toggle('day', /-day$/.test(this._puckStyle || ''));
      this._mkStyle = this._puckStyle;
      this._puckImg = { puck: mk(true), 'puck-dot': mk(false) };
      el.appendChild(this._puckImg.puck); this._puckCur = 'puck';
      this._mk = new root.maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([0, 0]).addTo(this.map);
      this._mkEl = el;
      return this._mk;
    },
    _drawMe() {
      const d = this._disp, mk = this._puck();
      if (!mk) { if (d) this._set('me', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { img: d.img, heading: d.heading }, geometry: { type: 'Point', coordinates: [d.lon, d.lat] } }] }); return; }
      this._mkEl.style.display = !d || this._car3d ? 'none' : '';
      if (!d) return;
      if (d.img !== this._puckCur && this._puckImg[d.img]) { this._mkEl.replaceChild(this._puckImg[d.img], this._puckImg[this._puckCur]); this._puckCur = d.img; }
      mk.setLngLat([d.lon, d.lat]); mk.setRotation(d.heading || 0);
      if (this._car3d && this.map) this.map.triggerRepaint();       // le véhicule 3D lit _disp
    },

    /* ---------- caméra ---------- */
    easeTo(o) { this.map.easeTo(Object.assign({ essential: true }, o)); },
    jumpTo(o) { this.map.jumpTo(o); },
    flyTo(o) { this.map.flyTo(Object.assign({ essential: true }, o)); },
    fitBounds(bb, o) { try { this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); } catch (e) { /* ignoré */ } this.map.fitBounds([[bb.w, bb.s], [bb.e, bb.n]], Object.assign({ maxZoom: 17, duration: 700, essential: true }, o)); },
    setPadding0() { try { this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); } catch (e) { /* ignoré */ } },
    resetNorth() { this.map.easeTo({ bearing: 0, pitch: 0, duration: 400, essential: true }); },
    getCenter() { const c = this.map.getCenter(); return { lat: c.lat, lon: c.lng }; },
    getBounds() { const b = this.map.getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; },
    getZoom() { return this.map.getZoom(); },
    getBearing() { return this.map.getBearing(); },
    resize() { if (this.map) this.map.resize(); },

    /** 9.9 : 'futur' ou 'classique' — recharge le style (une fois) et redessine le curseur. */
    setSkin(skin) {
      if (skin === this.skin) return;
      this.skin = skin; this.styleIdx = 0; this._styleOk = false;
      if (this._mk) { try { this._mk.remove(); } catch (e) { /* ignoré */ } this._mk = null; this._mkEl = null; }
      if (this.map) { this.dropCustom(); this.map.setStyle(this.styleFor(), { diff: false }); }
    },
    /** 10.7 : thème et apparence ensemble — un seul rechargement du style. */
    setLook(skin, theme) {
      if (skin === this.skin && theme === this.theme) return;
      if (skin !== this.skin && this._mk) { try { this._mk.remove(); } catch (e) { /* ignoré */ } this._mk = null; this._mkEl = null; }
      this.skin = skin; this.theme = theme; this.styleIdx = 0; this._styleOk = false;
      if (this.map) { this.dropCustom(); this.map.setStyle(this.styleFor(), { diff: false }); }
    },
    setTheme(theme) {
      if (theme === this.theme) return;
      this.theme = theme; this.styleIdx = 0; this._styleOk = false;   // installLayers réapplique 3D, ciel et zones
      if (this.map) { this.dropCustom(); this.map.setStyle(this.styleFor(), { diff: false }); }
    },
  };

  MapView._applySkin = applySkin; MapView._SKIN = SKIN; MapView._SKIN_SUNSET = SKIN_SUNSET; MapView._SKIN_NEON = SKIN_NEON; MapView._PAL_NEON = PAL_NEON; MapView._PAL_SUNSET = PAL_SUNSET; MapView._PAL_FUT = PAL_FUT; MapView._FUT_STYLES = FUT_STYLES;   // tests
  root.MapView = MapView;
})(typeof window !== 'undefined' ? window : globalThis);
