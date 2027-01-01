/* RoadFusion Pulse — limitations de vitesse (OpenStreetMap, tag maxspeed) — indépendant du DOM */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /** "50" → 50 ; "30 mph" → 48 ; "FR:urban" → 50 ; "none"/"signals" → null. */
  function parseMaxspeed(v) {
    if (v == null) return null;
    let s = String(v).split(';')[0].trim().toLowerCase();
    const named = { 'fr:urban': 50, 'fr:rural': 80, 'fr:motorway': 130, 'fr:trunk': 110 };
    if (named[s]) return named[s];
    let m = /^(\d{1,3})\s*mph$/.exec(s);
    if (m) return Math.round(parseInt(m[1], 10) * 1.609);
    m = /^(\d{1,3})(\s*km\/h)?$/.exec(s);
    if (m) { const n = parseInt(m[1], 10); return n >= 5 && n <= 140 ? n : null; }
    return null;
  }

  function overpassQuery(lat, lon, radius) {
    const ar = `around:${radius || 1500},${lat.toFixed(5)},${lon.toFixed(5)}`;
    return `[out:json][timeout:20];(way(${ar})["highway"]["maxspeed"];way(${ar})["highway"]["tunnel"="yes"];way(${ar})["highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"]["lanes"];way(${ar})["highway"]["turn:lanes"];way(${ar})["highway"]["turn:lanes:forward"];);out tags geom;`;
  }

  function parseWays(json) {
    const out = [];
    for (const e of (json && json.elements) || []) {
      if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
      const limit = parseMaxspeed(e.tags && e.tags.maxspeed);
      const tunnel = !!(e.tags && e.tags.tunnel === 'yes');
      const t = e.tags || {};
      const lanes = !!(t.lanes || t['turn:lanes'] || t['turn:lanes:forward'] || t['turn:lanes:backward']);
      if (limit == null && !tunnel && !lanes) continue;
      const pts = e.geometry.map((g) => [g.lat, g.lon]);
      const bb = G.bbox(pts);
      out.push({ id: e.id, hw: t.highway || '', limit, tunnel, lanes, tags: lanes ? t : null, path: G.makePath(pts), bb });
    }
    return out;
  }

  class Store {
    constructor() { this.ways = []; this.center = null; this.radius = 0; }
    load(ways, lat, lon, radius) { this.ways = ways; this.center = { lat, lon }; this.radius = radius || 1500; }
    /** Faut-il (re)charger autour de cette position ? */
    needs(lat, lon) { return !this.center || G.haversine(lat, lon, this.center.lat, this.center.lon) > this.radius * 0.55; }
    /** Limite de la route la plus proche (≤ 25 m), en privilégiant celle dont l'orientation colle au cap. */
    at(lat, lon, heading) { const w = this.best(lat, lon, heading, (x) => x.limit != null); return w ? w.limit : null; }
    /** Est-on dans un tunnel (route OSM tunnel=yes la plus proche, ≤ 25 m, orientée comme le cap) ? */
    /** Voies de la route en approche (attributs OSM), dans le sens de circulation donné par le cap. */
    lanesAt(lat, lon, heading) {
      const w = this.best(lat, lon, heading, (x) => x.lanes);
      if (!w || !w.way) return null;
      const L = root.Lanes || (typeof require !== 'undefined' ? require('./lanes.js') : null);
      const forward = heading == null || Math.abs(G.diff180(heading - w.segBearing)) < 90;
      return L ? L.fromOsmTags(w.way.tags, forward) : null;
    }
    tunnelAt(lat, lon, heading) { const w = this.best(lat, lon, heading, () => true); return !!(w && w.tunnel); }
    best(lat, lon, heading, filter) {
      if (!this.ways.length) return null;
      const m = 25 / 111320 * 1.5; // marge de boîte englobante en degrés
      let best = null;
      for (const w of this.ways) {
        if (!filter(w)) continue;
        if (lat < w.bb.s - m || lat > w.bb.n + m || lon < w.bb.w - m * 2 || lon > w.bb.e + m * 2) continue;
        const sn = G.snap(w.path, lat, lon);
        if (sn.dist > 25) continue;
        let penalty = 0;
        if (heading != null && !isNaN(heading)) {
          const d = Math.abs(G.diff180(heading - sn.bearing));
          const aligned = d < 40 || d > 140;
          if (!aligned) penalty = 40;
        }
        const score = sn.dist + penalty;
        if (!best || score < best.score) best = { score, limit: w.limit, tunnel: w.tunnel, dist: sn.dist, hw: w.hw, way: w, segBearing: sn.bearing };
      }
      return best;
    }
  }

  const api = { parseMaxspeed, overpassQuery, parseWays, Store };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Limits = api;
})(typeof window !== 'undefined' ? window : globalThis);
