/* RoadFusion Pulse 4.7 — guidage sur voie : nombre de voies, flèches au sol, voie(s) à prendre.
 * Sources, par ordre de préférence : le moteur d'itinéraire (Valhalla « lanes », OSRM « intersections[].lanes »),
 * puis les attributs OpenStreetMap de la route en approche (turn:lanes, lanes). Indépendant du DOM.
 * Une voie = { dirs: ['left'|'slight_left'|'through'|'slight_right'|'right'|'sharp_left'|'sharp_right'|'reverse'|'merge_to_left'|'merge_to_right'|'none'], ok: bool }
 * La liste est ordonnée de gauche à droite.
 */
(function (root) {
  'use strict';
  // masque de bits Valhalla (baldr::TurnLanes)
  const VAL_BITS = [[1, 'none'], [2, 'through'], [4, 'sharp_left'], [8, 'left'], [16, 'slight_left'], [32, 'slight_right'], [64, 'right'], [128, 'sharp_right'], [256, 'reverse'], [512, 'merge_to_left'], [1024, 'merge_to_right']];
  const norm = (d) => String(d || 'none').trim().toLowerCase().replace(/ /g, '_').replace(/^straight$/, 'through').replace(/^uturn$/, 'reverse') || 'none';

  function fromValhalla(arr) {
    if (!Array.isArray(arr) || !arr.length) return null;
    return arr.map((l) => {
      const dirs = VAL_BITS.filter(([b]) => (l.directions || 0) & b).map(([, n]) => n);
      return { dirs: dirs.length ? dirs : ['none'], ok: !!(l.valid || l.active), given: l.valid != null || l.active != null };
    });
  }
  function fromOsrm(arr) {
    if (!Array.isArray(arr) || !arr.length) return null;
    return arr.map((l) => ({ dirs: (l.indications || ['none']).map(norm), ok: !!l.valid, given: l.valid != null }));
  }
  /** Attributs OSM d'une voie dans le sens de circulation (forward = même sens que la géométrie de la voie OSM). */
  function fromOsmTags(t, forward) {
    if (!t) return null;
    const oneway = t.oneway === 'yes' || t.oneway === '1' || /motorway|_link$/.test(t.highway || '') && t.oneway !== 'no' || t.junction === 'roundabout';
    let turn = oneway ? (t['turn:lanes'] || t['turn:lanes:forward']) : forward ? t['turn:lanes:forward'] : t['turn:lanes:backward'];
    if (turn) return turn.split('|').map((s) => ({ dirs: (s || 'none').split(';').map(norm), ok: false, given: false }));
    let n = oneway ? +t.lanes : forward ? +t['lanes:forward'] : +t['lanes:backward'];
    if (!n && !oneway && +t.lanes >= 2) n = Math.floor(+t.lanes / 2);
    if (!n || n < 2 || n > 8) return null;
    return Array.from({ length: n }, () => ({ dirs: ['none'], ok: false, given: false, unknown: true }));
  }

  const RIGHTS = ['right', 'slight_right', 'sharp_right', 'merge_to_right'], LEFTS = ['left', 'slight_left', 'sharp_left', 'merge_to_left', 'reverse'];
  /** Sens voulu d'après la manœuvre : 'left' | 'right' | 'through'. */
  function wanted(step) {
    const a = step.angle || 0;
    if (step.kind === 'uturn') return 'left';
    if (['ramp', 'exit', 'fork'].includes(step.kind)) return a < -8 ? 'left' : a > 8 ? 'right' : 'through';
    if (step.kind === 'roundabout') return a < -30 ? 'left' : a > 30 ? 'right' : 'through';
    return a <= -20 ? 'left' : a >= 20 ? 'right' : 'through';
  }
  /** Complète `ok` quand la source ne le donne pas (indications de l'OSM, sinon côté du virage). */
  function recommend(lanes, step) {
    if (!lanes || !lanes.length) return null;
    if (lanes.some((l) => l.given && l.ok)) return lanes;
    const w = wanted(step);
    const match = (l) => (w === 'right' ? l.dirs.some((d) => RIGHTS.includes(d)) : w === 'left' ? l.dirs.some((d) => LEFTS.includes(d)) : l.dirs.some((d) => d === 'through' || d === 'none'));
    let out = lanes.map((l) => Object.assign({}, l, { ok: match(l) }));
    if (!out.some((l) => l.ok) || out.every((l) => l.unknown)) {
      // pas d'indication au sol : voie la plus à droite / à gauche, ou toutes sauf les extrêmes en ligne droite
      const n = out.length;
      out = out.map((l, i) => Object.assign({}, l, { ok: w === 'right' ? i === n - 1 : w === 'left' ? i === 0 : n <= 2 || (i > 0 && i < n - 1), guess: true }));
    }
    return out;
  }
  /** « Sur 3 voies, prenez la voie de droite. » — null si rien d'utile (une seule voie, ou toutes conviennent). */
  function phrase(lanes) {
    if (!lanes || lanes.length < 2) return null;
    const n = lanes.length, ok = lanes.map((l, i) => (l.ok ? i : -1)).filter((i) => i >= 0);
    if (!ok.length || ok.length === n) return null;
    const k = ok.length, first = ok[0], last = ok[ok.length - 1];
    let which;
    if (last === n - 1 && first > 0) which = k === 1 ? 'la voie de droite' : `les ${k} voies de droite`;
    else if (first === 0 && last < n - 1) which = k === 1 ? 'la voie de gauche' : `les ${k} voies de gauche`;
    else if (k === 1 && n === 3 && first === 1) which = 'la voie du milieu';
    else if (k === 1) which = `la ${['première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième'][first] || (first + 1) + 'e'} voie en partant de la gauche`;
    else which = 'les voies du milieu';
    return `Sur ${n} voies, prenez ${which}.`;
  }

  /** Pictogramme SVG d'une flèche de voie (24×32), blanc si conseillée, gris sinon. */
  const ANG = { through: 0, none: 0, slight_right: 35, right: 90, sharp_right: 135, slight_left: -35, left: -90, sharp_left: -135, merge_to_right: 25, merge_to_left: -25 };
  function laneSvg(l, picked) {
    const col = l.ok ? '#ffffff' : 'rgba(255,255,255,.32)';
    const dirs = l.dirs.filter((d) => d !== 'none');
    const draw = (d) => {
      if (d === 'reverse') return `<path d="M12 30V14a6 6 0 0 0-12 0v6" fill="none" stroke="${col}" stroke-width="3.2" stroke-linecap="round"/><path d="M-4 17l4 6 4-6z" fill="${col}"/>`;
      const a = (ANG[d] || 0) * Math.PI / 180, x = 12 + Math.sin(a) * 9, y = 12 - Math.cos(a) * 9;
      const hx = Math.sin(a), hy = -Math.cos(a), px = -hy, py = hx;
      return `<path d="M12 30V16 L${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="${col}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="M${(x + hx * 5).toFixed(1)} ${(y + hy * 5).toFixed(1)} L${(x + px * 4.5).toFixed(1)} ${(y + py * 4.5).toFixed(1)} L${(x - px * 4.5).toFixed(1)} ${(y - py * 4.5).toFixed(1)}Z" fill="${col}"/>`;
    };
    const body = (dirs.length ? dirs : [picked && l.ok ? picked : 'through']).map(draw).join('');
    return `<svg viewBox="-6 -2 36 34" width="26" height="30" aria-hidden="true">${body}</svg>`;
  }
  function html(lanes, step) {
    if (!lanes || lanes.length < 2) return '';
    const w = wanted(step), picked = w === 'right' ? 'right' : w === 'left' ? 'left' : 'through';
    return lanes.map((l) => `<span class="lane${l.ok ? ' ok' : ''}">${laneSvg(l, picked)}</span>`).join('');
  }

  const api = { fromValhalla, fromOsrm, fromOsmTags, recommend, phrase, wanted, html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Lanes = api;
})(typeof window !== 'undefined' ? window : globalThis);
