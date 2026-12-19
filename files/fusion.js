/* RoadFusion Pulse — moteur de fusion (indépendant du DOM, testable sous Node) */
(function (root) {
  'use strict';

  const TYPES = {
    accident: { icon: '⚠️', label: 'Accident', dynamic: true },            // 8.6 : ⚠️ travaux / accidents, 🚨 alertes
    police:   { icon: '🚨', label: 'Contrôle', dynamic: true },
    hazard:   { icon: '⚠️', label: 'Danger chaussée', dynamic: true },
    stopped:  { icon: '🚨', label: 'Véhicule arrêté', dynamic: true },
    jam:      { icon: '🚦', label: 'Ralentissement', dynamic: true },
    roadwork: { icon: '⚠️', label: 'Travaux', dynamic: true },
    weather:  { icon: '🌧️', label: 'Météo', dynamic: true },
    closure:  { icon: '⛔', label: 'Route fermée', dynamic: true },
    charger:  { icon: '🔋', label: 'Borne de recharge', dynamic: false },
    fuel:     { icon: '⛽', label: 'Station-service', dynamic: false },
    parking:  { icon: '🅿️', label: 'Parking', dynamic: false },
  };

  // fiabilité de base par source (0..1)
  const SOURCE_WEIGHT = { datex: 0.95, here: 0.85, community: 0.5, osm: 0.9, tomtom: 0.8, waze: 0.6, custom: 0.6, user: 0.5, meteo: 0.85, demo: 0.6,
    carburants: 0.97, ocm: 0.85, parkingville: 0.75, irve: 0.97, rfshare: 0.6, paris: 0.95 };

  // familles d'événements pouvant décrire le même fait
  const FAMILY = { accident: 'A', jam: 'A', hazard: 'H', stopped: 'H', roadwork: 'W', closure: 'W' };
  const PRIORITY = { closure: 6, accident: 5, police: 4, hazard: 3, stopped: 3, roadwork: 2, jam: 1 };

  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  function haversine(aLat, aLon, bLat, bLon) {
    const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(aLat, aLon, bLat, bLon) {
    const y = Math.sin(rad(bLon - aLon)) * Math.cos(rad(bLat));
    const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLon - aLon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function compatible(a, b) {
    if (a.type === b.type) return true;
    const fa = FAMILY[a.type], fb = FAMILY[b.type];
    return !!fa && fa === fb;
  }

  const DYN_RADIUS = 200;      // m (regroupement à 200 m)
  const STATIC_RADIUS = 35;    // m
  const WINDOW_MS = 60 * 60e3; // 60 min
  const HALF_LIFE_MS = 40 * 60e3;

  // chantiers et fermetures : valides jusqu'à leur date de fin (gérée par la source), pas de demi-vie
  const LONG_LIVED = { roadwork: 1, closure: 1 };
  function freshness(ev, now) {
    if (!TYPES[ev.type] || !TYPES[ev.type].dynamic || LONG_LIVED[ev.type]) return 1;
    if (ev.source === 'rfshare') return 0.8;                             // 8.4 : partagé entre téléphones, durée de vie gérée à la réception
    const age = Math.max(0, now - (ev.ts || now));
    // un signalement communautaire vieillit vite ; un événement officiel encore publié dans le flux reste fiable plus longtemps
    return Math.pow(0.5, age / (ev.source === 'datex' || ev.source === 'tomtom' || ev.source === 'here' ? 3 * HALF_LIFE_MS * 1.5 : HALF_LIFE_MS));
  }

  /**
   * events : [{id, source, type, lat, lon, ts, delaySec?, lengthM?, text?}]
   * retourne des événements consolidés triés par confiance.
   */
  function fuse(events, now) {
    now = now || Date.now();
    const clusters = [];
    // 7.2.1 : grille spatiale (cases de ~220 m) — avec 2 000+ bornes à Paris, la comparaison de tous avec tous chauffait
    const grid = new Map(), CELL = 0.002;
    const cellKey = (la, lo) => Math.floor(la / CELL) + ':' + Math.floor(lo / CELL);
    const near = (la, lo) => { const out = [], i0 = Math.floor(la / CELL), j0 = Math.floor(lo / CELL); for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 2; j <= j0 + 2; j++) { const g = grid.get(i + ':' + j); if (g) out.push(...g); } return out; };
    const sorted = events.slice().sort((a, b) => (PRIORITY[b.type] || 0) - (PRIORITY[a.type] || 0) || (b.ts || 0) - (a.ts || 0));
    for (const ev of sorted) {
      if (!TYPES[ev.type] || !isFinite(ev.lat) || !isFinite(ev.lon)) continue;
      const dyn = TYPES[ev.type].dynamic;
      if (dyn && !LONG_LIVED[ev.type] && ev.ts && now - ev.ts > 6 * 3600e3) continue; // trop vieux
      let hit = null, best = Infinity;
      for (const c of near(ev.lat, ev.lon)) {
        if (c.dynamic !== dyn || !compatible(c.head, ev)) continue;
        const d = haversine(c.lat, c.lon, ev.lat, ev.lon);
        const lim = dyn ? DYN_RADIUS : STATIC_RADIUS;
        if (d > lim) continue;
        if (dyn && !LONG_LIVED[ev.type] && Math.abs((c.head.ts || now) - (ev.ts || now)) > WINDOW_MS) continue;
        if (d < best) { best = d; hit = c; }
      }
      if (hit) {
        hit.members.push(ev);
        const n = hit.members.length;
        hit.lat += (ev.lat - hit.lat) / n;
        hit.lon += (ev.lon - hit.lon) / n;
      } else {
        const c = { head: ev, type: ev.type, dynamic: dyn, lat: ev.lat, lon: ev.lon, members: [ev] };
        clusters.push(c);
        const k = cellKey(ev.lat, ev.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c);
      }
    }
    return clusters.map((c) => finalize(c, now)).sort((a, b) => b.confidence - a.confidence);
  }

  function finalize(c, now) {
    // meilleur score par source distincte
    const bySource = {};
    for (const m of c.members) {
      const w = (SOURCE_WEIGHT[m.source] || 0.5) * freshness(m, now);
      if (!bySource[m.source] || w > bySource[m.source]) bySource[m.source] = w;
    }
    let miss = 1;
    for (const k in bySource) miss *= 1 - Math.min(0.97, bySource[k]);
    const confidence = Math.round((1 - miss) * 100);
    // type dominant : le plus prioritaire
    let type = c.members.reduce((t, m) => ((PRIORITY[m.type] || 0) > (PRIORITY[t] || 0) ? m.type : t), c.members[0].type);
    const delaySec = Math.max(0, ...c.members.map((m) => m.delaySec || 0));
    const lengthM = Math.max(0, ...c.members.map((m) => m.lengthM || 0));
    const ts = Math.max(...c.members.map((m) => m.ts || 0)) || null;
    const text = c.members.map((m) => m.text).filter(Boolean).sort((a, b) => b.length - a.length)[0] || '';
    const members = c.members.map((m) => Object.assign({ source: m.source, type: m.type, ts: m.ts || null }, m.source === 'rfshare' && m.meta ? { by: m.meta.by, sub: m.meta.sub } : {}));   // 8.4 : auteur (anonyme) des signalements partagés
    // données structurées (prix, puissance de borne…) : on conserve celles du membre le plus fiable pour chaque clé
    const meta = {};
    c.members.slice().sort((a, b) => (SOURCE_WEIGHT[a.source] || 0.5) - (SOURCE_WEIGHT[b.source] || 0.5)).forEach((m) => { if (m.meta) Object.assign(meta, m.meta); });
    ['kw', 'ports'].forEach((k) => { const v = Math.max(0, ...c.members.map((m) => (m.meta && +m.meta[k]) || 0)); if (v) meta[k] = v; });
    return {
      id: c.members.map((m) => m.id).sort()[0],
      type, lat: c.lat, lon: c.lon, ts, delaySec, lengthM, text, meta,
      sources: Object.keys(bySource), members, confidence,
    };
  }

  /* géométrie d'itinéraire : distance au tracé et abscisse curviligne */
  function project(route, lat, lon) {
    // route: [[lat,lon],...]. Approximation locale équirectangulaire.
    let best = { dist: Infinity, along: 0 }, acc = 0;
    const kx = Math.cos(rad(lat)) * 111320, ky = 110540;
    for (let i = 0; i < route.length - 1; i++) {
      const [aLat, aLon] = route[i], [bLat, bLon] = route[i + 1];
      const ax = (aLon - lon) * kx, ay = (aLat - lat) * ky;
      const bx = (bLon - lon) * kx, by = (bLat - lat) * ky;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = ax + t * dx, py = ay + t * dy;
      const dist = Math.hypot(px, py), seg = Math.sqrt(len2);
      if (dist < best.dist) best = { dist, along: acc + t * seg };
      acc += seg;
    }
    return best;
  }

  const api = { TYPES, SOURCE_WEIGHT, haversine, bearing, fuse, project, compatible };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Fusion = api;
})(typeof window !== 'undefined' ? window : globalThis);
