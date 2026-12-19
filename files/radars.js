/* RoadFusion Pulse 4.5 — radars fixes, selon la loi du pays où l'on roule.
 *
 *  • France (et pays où seules les « zones de danger » sont admises ou tolérées) : la liste publique des radars fixes
 *    (Ministère de l'Intérieur, data.gouv.fr) sert à construire des ZONES DE DANGER le long de l'itinéraire, à la
 *    manière de Coyote / Waze : 500 m en agglomération, 2 km sur route, 4 km sur voie rapide. Le radar est placé à un
 *    endroit aléatoire de la zone (entre 20 % et 80 % de sa longueur, tirage propre à chaque installation) : ni sa
 *    position exacte, ni son type, ni le mot « radar » ne sont jamais affichés ou prononcés (article R413-15).
 *  • Pays où les avertisseurs sont autorisés (liste ALLOWED) : radars fixes OpenStreetMap affichés à leur position.
 *  • Pays où ils sont interdits (Allemagne, Suisse, Autriche…) : aucune information issue des radars.
 * Ce module est indépendant du DOM (testable sous Node) sauf le chargement réseau.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  // Statut légal des avertisseurs de radars (source : Moniteur Automobile, 2025 ; à revérifier avant un voyage).
  const ALLOWED = ['BE', 'FI', 'HU', 'IT', 'LT', 'LU', 'NL', 'PL', 'GB', 'CZ', 'ES', 'MA'];
  const FORBIDDEN = ['DE', 'BA', 'CY', 'IE', 'LI', 'MK', 'AT', 'SK', 'CH', 'TR'];
  /** 'exact' | 'zones' | 'none' */
  function policy(cc) {
    cc = String(cc || 'FR').toUpperCase();
    if (ALLOWED.includes(cc)) return 'exact';
    if (FORBIDDEN.includes(cc)) return 'none';
    return 'zones';                               // France et pays « tolérés » : zones de danger uniquement
  }

  /* ---------- lecture du CSV du Ministère (colonnes reconnues par leur nom, séparateur ; ou ,) ---------- */
  function parseCsv(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return [];
    const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
    const split = root.Zones ? root.Zones.splitLine : (l) => l.split(sep);
    const head = split(lines[0], sep).map((h) => h.toLowerCase().replace(/"/g, '').trim());
    const col = (re) => head.findIndex((h) => re.test(h));
    const iLat = col(/^lat|latitude/), iLon = col(/^lon|^lng|longitude/), iV = col(/vma|vitesse|vit_|speed/), iId = col(/^id|ident|numero|num_/);
    if (iLat < 0 || iLon < 0) throw new Error('Colonnes latitude/longitude introuvables');
    const num = (s) => +String(s || '').replace(/"/g, '').replace(',', '.').trim();
    const out = [];
    for (let k = 1; k < lines.length; k++) {
      const c = split(lines[k], sep);
      const lat = num(c[iLat]), lon = num(c[iLon]);
      if (!isFinite(lat) || !isFinite(lon) || !lat || !lon || Math.abs(lat) > 90) continue;
      const v = iV >= 0 ? parseInt(String(c[iV]).replace(/\D+/g, ' ').trim().split(' ')[0], 10) : NaN;
      out.push({ id: iId >= 0 ? String(c[iId]).replace(/"/g, '') : `${lat.toFixed(5)},${lon.toFixed(5)}`, lat, lon, vma: isFinite(v) ? v : null });
    }
    return out;
  }

  /** Nombre pseudo-aléatoire stable dans [0,1) à partir d'un texte et d'une graine propre à l'installation. */
  function hash01(s, seed) {
    let h = 2166136261 ^ (seed >>> 0);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
  }
  /** Longueur de zone selon la vitesse maximale autorisée (convention Coyote) : 500 m / 2 km / 4 km. */
  function zoneLength(vma) {
    if (vma != null && vma <= 50) return 500;
    if (vma != null && vma >= 110) return 4000;
    return 2000;
  }

  /**
   * Zones de danger le long d'un itinéraire, construites à partir des radars situés sur le tracé (≤ 35 m).
   * → [{ id, enter, exit, length }] triées, fusionnées si elles se chevauchent. Aucune position de radar n'en sort.
   */
  function routeZones(path, radars, seed) {
    if (!path || !path.length || !radars || !radars.length) return [];
    const bb = G.bbox(path.pts || path), m = 0.01;
    const raw = [];
    for (const r of radars) {
      if (r.lat < bb.s - m || r.lat > bb.n + m || r.lon < bb.w - m || r.lon > bb.e + m) continue;
      const sn = G.snap(path, r.lat, r.lon);
      if (sn.dist > 35) continue;
      const L = zoneLength(r.vma), u = 0.2 + 0.6 * hash01(r.id, seed || 1);
      raw.push({ enter: Math.max(0, sn.along - u * L), exit: Math.min(path.length, sn.along + (1 - u) * L) });
    }
    raw.sort((a, b) => a.enter - b.enter);
    const out = [];
    for (const z of raw) {
      const last = out[out.length - 1];
      if (last && z.enter <= last.exit + 200) last.exit = Math.max(last.exit, z.exit);
      else out.push({ enter: z.enter, exit: z.exit });
    }
    return out.map((z, k) => Object.assign(z, { id: 'dz' + k + '_' + Math.round(z.enter), length: Math.round(z.exit - z.enter) }));
  }

  /** Radars à afficher à leur position exacte (pays autorisés uniquement). */
  function exactOnRoute(path, radars) {
    const out = [];
    for (const r of radars || []) { const sn = G.snap(path, r.lat, r.lon); if (sn.dist <= 35) out.push({ radar: r, along: sn.along }); }
    return out.sort((a, b) => a.along - b.along);
  }

  const api = { ALLOWED, FORBIDDEN, policy, parseCsv, zoneLength, routeZones, exactOnRoute, hash01,
    DATASET: 'https://www.data.gouv.fr/api/1/datasets/liste-des-radars-fixes-en-france/',
    FALLBACK_URL: 'https://www.data.gouv.fr/api/1/datasets/r/17f7cfd9-a5fe-4b6a-9f5d-3625feaa396e' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Radars = api;
})(typeof window !== 'undefined' ? window : globalThis);
