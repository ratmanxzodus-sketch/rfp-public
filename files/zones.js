/* RoadFusion Pulse 4 — Zones de danger (indépendant du DOM, testable sous Node)
 *
 * Une zone de danger est un cercle de 4 km de diamètre (rayon 2 km) placé là où la densité d'accidents corporels
 * officiels (ONISR, fichiers BAAC « caractéristiques » publiés sur data.gouv.fr) et de chantiers en cours (DATEX II
 * Bison Futé / DIR) est la plus forte. Aucune position de radar n'est utilisée, stockée ni déduite.
 *
 *   accidents (CSV BAAC) ─┐
 *                         ├─► grille ~1 km (poids) ─► lissage 3×3 ─► maxima locaux ─► cercles 4 km
 *   travaux (DATEX II) ───┘
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  const CFG = {
    cellDeg: 0.009,          // ≈ 1 km en latitude
    radiusM: 2000,           // cercle de 4 km de diamètre
    minScore: 7,             // score lissé minimal pour créer une zone
    minGapM: 4000,           // deux zones ne se chevauchent pas
    maxZones: 6000,
    wAccident: 1,            // accident en agglomération
    wAccidentRural: 1.6,     // accident hors agglomération (vitesses plus élevées)
    wWorks: 2.5,             // chantier en cours
    wClosure: 3.5,           // fermeture / basculement de chaussée
    approachM: 3000,         // « Zone de danger dans 3 km »
  };

  /* ---------- lecture des fichiers BAAC « caractéristiques » ---------- */
  function splitLine(line, sep) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === sep && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }
  function num(s) {
    if (s == null) return NaN;
    const t = String(s).replace(/\s/g, '').replace(',', '.');
    return t === '' ? NaN : +t;
  }

  /**
   * Analyse un fichier « caract-AAAA.csv » (séparateur ; ou ,). Compatible avec les formats 2005-2018 (coordonnées
   * en entiers ×100 000) et 2019+ (décimales avec virgule). Retourne [{lat, lon, rural}].
   */
  function parseBaac(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
    if (!lines.length) return [];
    const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
    const head = splitLine(lines[0], sep).map((h) => h.toLowerCase().replace(/"/g, ''));
    const iLat = head.indexOf('lat'), iLon = head.indexOf('long') >= 0 ? head.indexOf('long') : head.indexOf('lon'), iAgg = head.indexOf('agg');
    if (iLat < 0 || iLon < 0) throw new Error('Colonnes lat/long introuvables : ce n’est pas un fichier « caractéristiques » BAAC');
    const out = [];
    for (let k = 1; k < lines.length; k++) {
      const ln = lines[k]; if (!ln) continue;
      const c = splitLine(ln, sep);
      let lat = num(c[iLat]), lon = num(c[iLon]);
      if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)) continue;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { lat /= 1e5; lon /= 1e5; }
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
      out.push({ lat, lon, rural: iAgg >= 0 ? c[iAgg] === '1' : false });
    }
    return out;
  }

  /* ---------- grille de densité ---------- */
  const keyOf = (i, j) => i + ':' + j;
  function cellOf(lat, lon) {
    const i = Math.floor(lat / CFG.cellDeg);
    const kx = Math.max(0.2, Math.cos(lat * Math.PI / 180));
    return [i, Math.floor(lon * kx / CFG.cellDeg)];
  }
  function cellCenter(i, j) {
    const lat = (i + 0.5) * CFG.cellDeg;
    const kx = Math.max(0.2, Math.cos(lat * Math.PI / 180));
    return { lat, lon: (j + 0.5) * CFG.cellDeg / kx };
  }

  /** Accidents → grille compacte {clé: [poids, Σlat·poids, Σlon·poids]} à mettre en cache (quelques centaines de Ko). */
  function accidentGrid(points) {
    const g = {};
    for (const p of points) {
      const w = p.rural ? CFG.wAccidentRural : CFG.wAccident;
      const [i, j] = cellOf(p.lat, p.lon), k = keyOf(i, j);
      const c = g[k] || (g[k] = [0, 0, 0]);
      c[0] += w; c[1] += p.lat * w; c[2] += p.lon * w;
    }
    // arrondi pour le stockage
    Object.keys(g).forEach((k) => { const c = g[k]; g[k] = [Math.round(c[0] * 10) / 10, +(c[1] / c[0]).toFixed(5), +(c[2] / c[0]).toFixed(5)]; });
    return g;
  }

  /**
   * Calcule les zones à partir de la grille d'accidents et des chantiers en cours.
   * works : [{lat, lon, type: 'roadwork'|'closure', text?}]
   * → [{id, lat, lon, radiusM, score, accidents, works, reasons:[...]}]
   */
  function compute(accGrid, works, opts) {
    const cfg = Object.assign({}, CFG, opts);
    const cells = {};
    const add = (k, w, lat, lon, kind) => {
      const c = cells[k] || (cells[k] = { w: 0, slat: 0, slon: 0, acc: 0, wk: 0 });
      c.w += w; c.slat += lat * w; c.slon += lon * w;
      if (kind === 'acc') c.acc += w; else c.wk += 1;
    };
    Object.keys(accGrid || {}).forEach((k) => { const v = accGrid[k]; add(k, v[0], v[1], v[2], 'acc'); });
    (works || []).forEach((e) => {
      if (!isFinite(e.lat) || !isFinite(e.lon)) return;
      const [i, j] = cellOf(e.lat, e.lon);
      add(keyOf(i, j), e.type === 'closure' ? cfg.wClosure : cfg.wWorks, e.lat, e.lon, 'works');
    });
    // lissage 3×3
    const scored = [];
    Object.keys(cells).forEach((k) => {
      const [i, j] = k.split(':').map(Number);
      let w = 0, slat = 0, slon = 0, acc = 0, wk = 0;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const c = cells[keyOf(i + di, j + dj)]; if (!c) continue;
        w += c.w; slat += c.slat; slon += c.slon; acc += c.acc; wk += c.wk;
      }
      if (w >= cfg.minScore) scored.push({ i, j, w, lat: slat / w, lon: slon / w, acc, wk });
    });
    scored.sort((a, b) => b.w - a.w);
    // sélection gloutonne des maxima, sans chevauchement (grille d'accélération de 4 km)
    const zones = [], bucket = {}, B = 0.04;
    const bk = (lat, lon) => Math.floor(lat / B) + ':' + Math.floor(lon / B);
    for (const s of scored) {
      if (zones.length >= cfg.maxZones) break;
      const bi = Math.floor(s.lat / B), bj = Math.floor(s.lon / B);
      let clash = false;
      for (let di = -1; di <= 1 && !clash; di++) for (let dj = -1; dj <= 1 && !clash; dj++) {
        for (const z of bucket[(bi + di) + ':' + (bj + dj)] || []) if (G.haversine(z.lat, z.lon, s.lat, s.lon) < cfg.minGapM) { clash = true; break; }
      }
      if (clash) continue;
      const reasons = [];
      if (s.acc >= 1) reasons.push('accidents');
      if (s.wk >= 1) reasons.push('travaux');
      const z = { id: 'z' + s.i + '_' + s.j, lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), radiusM: cfg.radiusM, score: Math.round(s.w), accidents: Math.round(s.acc), works: s.wk, reasons };
      zones.push(z);
      (bucket[bk(z.lat, z.lon)] = bucket[bk(z.lat, z.lon)] || []).push(z);
    }
    return zones;
  }

  /** Zones dans un rectangle (pour l'affichage). */
  function inBounds(zones, b, marginDeg) {
    const m = marginDeg || 0.03;
    return (zones || []).filter((z) => z.lat >= b.s - m && z.lat <= b.n + m && z.lon >= b.w - m && z.lon <= b.e + m);
  }

  /**
   * Rattache les zones traversées par un itinéraire : abscisse d'entrée et de sortie (m).
   * path : Geo.makePath. → [{zone, enter, exit}] trié par entrée.
   */
  function indexRoute(path, zones, opts) {
    const margin = (opts && opts.marginM != null) ? opts.marginM : 500;   // zone retenue si son cercle passe à moins de 500 m du tracé
    if (!path || !path.length || !zones || !zones.length) return [];
    const bb = G.bbox(path.pts || path), m = 0.05;
    const cand = zones.filter((z) => z.lat >= bb.s - m && z.lat <= bb.n + m && z.lon >= bb.w - m && z.lon <= bb.e + m);
    if (!cand.length) return [];
    const step = 150, out = [];
    for (const z of cand) {
      let enter = -1, exit = -1;
      // pré-filtre rapide : distance du centre au tracé
      const sn = G.snap(path, z.lat, z.lon);
      const R = z.radiusM + margin;
      if (sn.dist > R) continue;
      const from = Math.max(0, sn.along - R * 2.5), to = Math.min(path.length, sn.along + R * 2.5);
      for (let a = from; a <= to; a += step) {
        const p = G.pointAt(path, a);
        const inside = G.haversine(p.lat, p.lon, z.lat, z.lon) <= R;
        if (inside && enter < 0) enter = a;
        if (inside) exit = a;
      }
      if (enter >= 0) out.push({ zone: z, enter, exit: Math.max(exit, enter) });
    }
    return out.sort((a, b) => a.enter - b.enter);
  }

  /** Raison lisible d'une zone (« accidents fréquents et travaux »). */
  function reasonText(z) {
    const r = [];
    if (z.reasons.includes('accidents')) r.push('accidents fréquents');
    if (z.reasons.includes('travaux')) r.push('travaux en cours');
    return r.join(' et ') || 'secteur accidentogène';
  }

  /** Cercle GeoJSON (pour MapLibre). */
  function circle(z, n) {
    n = n || 48; const ring = [];
    for (let k = 0; k <= n; k++) { const p = G.destination(z.lat, z.lon, (k / n) * 360, z.radiusM); ring.push([+p.lon.toFixed(5), +p.lat.toFixed(5)]); }
    return ring;
  }

  const api = { CFG, parseBaac, splitLine, accidentGrid, compute, inBounds, indexRoute, reasonText, circle, cellOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Zones = api;
})(typeof window !== 'undefined' ? window : globalThis);
