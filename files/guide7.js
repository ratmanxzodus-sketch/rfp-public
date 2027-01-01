/* RoadFusion Pulse 7.0 — assistance visuelle au guidage (style Amap / Naver).
 *  • Encart d'intersection : schéma vectoriel SVG zoomé (< 300 m d'une manœuvre), construit à partir du tracé de
 *    l'itinéraire et des routes OSM autour du carrefour (Overpass, une requête légère par carrefour, mise en cache).
 *    Pas de seconde carte WebGL : le GPU reste disponible pour la carte principale.
 *  • Bandeau de voies (déplacé en bas de l'écran par la feuille de style) : barre de progression jusqu'à la manœuvre.
 *  • Derniers mètres : à moins de 80 m de la destination, vue piétonne (zoom 18, vue de dessus) et compas vers
 *    l'entrée du lieu (nœud OSM « entrance » le plus proche, sinon le point de destination). À l'arrivée en voiture,
 *    le compas reste affiché jusqu'à l'entrée.
 *  • Haptique : micro-vibration à l'approche de chaque manœuvre importante (motif différent à gauche / à droite).
 * La partie géométrique (projection, schéma SVG) est indépendante du DOM et testée.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /* ---------------- géométrie du schéma ---------------- */
  /** Projette [lat, lon] dans un repère local (mètres) centré sur c, tourné pour que `up` (cap en degrés) pointe vers le haut. */
  function projector(c, up) {
    const kx = 111320 * Math.cos(c.lat * Math.PI / 180), ky = 110540, a = up * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    return (lat, lon) => {
      const x = (lon - c.lon) * kx, y = (lat - c.lat) * ky;           // y vers le nord
      return [x * ca - y * sa, -(x * sa + y * ca)];                    // écran : y vers le bas
    };
  }
  const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const pathD = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1])).join('');

  /**
   * Schéma SVG d'un carrefour.
   *  route : liste [lat, lon] de l'itinéraire autour de la manœuvre (≈ 130 m avant → 90 m après)
   *  c : point de manœuvre { lat, lon } ; up : cap d'approche ; ways : [[lat, lon]...] routes OSM voisines ; opts.roundabout
   * Le carré visible fait 2 × R mètres (R = 75 par défaut) ; la route d'approche arrive par le bas.
   */
  function schema(route, c, up, ways, opts) {
    opts = opts || {};
    const R = opts.radius || 75, P = projector(c, up), W = 320, s = W / (2 * R), k = (p) => [W / 2 + p[0] * s, W / 2 + p[1] * s];
    const pr = (pts) => pts.map((q) => k(P(q[0], q[1])));
    const roads = (ways || []).filter((w) => w.length > 1).map((w) => pathD(pr(w)));
    const rt = pr(route);
    // flèche : la fin du tracé ; tête orientée selon le dernier segment
    let head = '';
    if (rt.length > 1) {
      const a = rt[rt.length - 2], b = rt[rt.length - 1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const L = 20, Wd = 15, bx = b[0] + Math.cos(ang) * 6, by = b[1] + Math.sin(ang) * 6;
      const p1 = [bx + Math.cos(ang) * L, by + Math.sin(ang) * L], p2 = [bx + Math.cos(ang + Math.PI / 2) * Wd, by + Math.sin(ang + Math.PI / 2) * Wd], p3 = [bx + Math.cos(ang - Math.PI / 2) * Wd, by + Math.sin(ang - Math.PI / 2) * Wd];
      head = `<path class="jv-head" d="M${f1(p1[0])} ${f1(p1[1])}L${f1(p2[0])} ${f1(p2[1])}L${f1(p3[0])} ${f1(p3[1])}Z"/>`;
    }
    const ring = opts.roundabout ? `<circle class="jv-ring" cx="${W / 2}" cy="${W / 2}" r="${f1(16 * s)}"/><circle class="jv-island" cx="${W / 2}" cy="${W / 2}" r="${f1(9 * s)}"/>` : '';
    return `<svg viewBox="0 0 ${W} ${W}" class="jv-svg" aria-hidden="true"><rect class="jv-bg" width="${W}" height="${W}"/>`
      + roads.map((d) => `<path class="jv-road-case" d="${d}"/>`).join('') + roads.map((d) => `<path class="jv-road" d="${d}"/>`).join('')
      + ring + (rt.length > 1 ? `<path class="jv-route-case" d="${pathD(rt)}"/><path class="jv-route" d="${pathD(rt)}"/>` : '') + head
      + `<circle class="jv-me" cx="${W / 2}" cy="${W - 18}" r="7"/></svg>`;
  }

  /** Une manœuvre mérite-t-elle l'encart ? (rond-point, bretelle, sortie, fourche, virage net, voies multiples) */
  function complex(step) {
    if (!step) return false;
    if (['roundabout', 'ramp', 'exit', 'fork', 'merge', 'uturn'].includes(step.kind)) return true;
    if (step.lanes && step.lanes.length > 1) return true;
    return Math.abs(step.angle || 0) >= 35 && step.kind !== 'arrive' && step.kind !== 'depart';
  }

  /** Cap boussole (0 = nord) depuis un événement deviceorientation(absolute). */
  function compassHeading(e, screenAngle) {
    if (!e) return null;
    if (typeof e.webkitCompassHeading === 'number') return e.webkitCompassHeading;
    if (e.alpha == null || (!e.absolute && e.type !== 'deviceorientationabsolute')) return null;
    return ((360 - e.alpha + (screenAngle || 0)) % 360 + 360) % 360;
  }

  /** Motif de vibration selon la manœuvre (discret ; « maintenant » un peu plus marqué). */
  function hapticPattern(step, phase) {
    const a = step ? step.angle || 0 : 0, left = a < -15 || step && step.kind === 'uturn';
    if (phase === 'now') return left ? [40, 60, 40, 60, 90] : [90, 60, 40];
    return left ? [25, 50, 25] : [45];
  }

  const api = { projector, schema, complex, compassHeading, hapticPattern };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Guide7 = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, fmtDist, Speech } = UI;

  /* --- encart d'intersection --- */
  const jv = document.createElement('div');
  jv.id = 'junction'; jv.className = 'hidden'; jv.setAttribute('aria-hidden', 'true');
  $('#app').appendChild(jv);
  const waysCache = new Map();                       // clé carrefour → routes OSM (ou [] si indisponible)
  let jvKey = '';
  function fetchWays(key, c) {
    if (waysCache.has(key)) return;
    waysCache.set(key, null);                        // en cours
    const q = `[out:json][timeout:10];way(around:90,${c.lat.toFixed(6)},${c.lon.toFixed(6)})[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|road)$"];out geom 60;`;
    Sources.overpass(q).then((j) => {
      waysCache.set(key, (j.elements || []).filter((e) => e.geometry).map((e) => e.geometry.map((g) => [g.lat, g.lon])));
      if (jvKey === key) jvKey = '';                 // redessiner avec les routes
    }).catch(() => waysCache.set(key, []));
    if (waysCache.size > 60) waysCache.delete(waysCache.keys().next().value);
  }
  /** Sous la barre d'état (ou le panneau de guidage) et sous un éventuel bandeau d'alerte. */
  function placeJunction() {
    let y = 0;
    for (const id of ['#hud', '#alertbanner']) { const el = $(id); if (el && !el.classList.contains('hidden') && el.offsetParent !== null) y = Math.max(y, el.getBoundingClientRect().bottom); }
    const gl = $('#glass7');                         // la barre d'état se place juste sous ces éléments
    if (gl && !gl.classList.contains('hidden')) y += 6 + gl.offsetHeight;
    jv.style.top = Math.round(y + 8) + 'px';
  }
  setInterval(() => { if (!document.hidden && !jv.classList.contains('hidden')) placeJunction(); }, 1000);
  function hideJunction() { if (!jv.classList.contains('hidden')) { jv.classList.add('hidden'); $('#app').classList.remove('jv-on'); } jvKey = ''; }
  function updateJunction(st) {
    const N = S.nav, step = st.step;
    if (settings.junctionView === false || !N || N.walk || N.lastMeters || st.off || !complex(step) || st.distToStep > 300 || st.distToStep < 5 || $('#app').classList.contains('mini')) return hideJunction();
    const path = N.route.path, c = G.pointAt(path, step.along);
    const key = Math.round(c.lat * 1e4) + ':' + Math.round(c.lon * 1e4);
    fetchWays(key, c);
    placeJunction();
    const tag = key + '|' + Math.round(st.distToStep / 25);
    if (tag === jvKey) { const d = jv.querySelector('.jv-d'); if (d) d.textContent = fmtDist(st.distToStep); return; }
    jvKey = tag;
    const before = G.pointAt(path, Math.max(0, step.along - 60));
    const up = G.bearing(before.lat, before.lon, c.lat, c.lon);
    const route = G.slice(path, Math.max(0, step.along - 140), Math.min(path.length, step.along + (step.kind === 'roundabout' ? 70 : 45)));
    jv.innerHTML = schema(route, c, up, waysCache.get(key) || [], { roundabout: step.kind === 'roundabout' })
      + `<div class="jv-cap">${UI.maneuverSvg ? UI.maneuverSvg(step, 22) : ''}<b class="jv-d">${esc(fmtDist(st.distToStep))}</b>${step.exitRef ? `<span class="jv-exit">Sortie ${esc(step.exitRef)}</span>` : ''}</div>`;
    if (jv.classList.contains('hidden')) { jv.classList.remove('hidden'); $('#app').classList.add('jv-on'); RF.log && RF.log('intersection', `encart ${step.kind} à ${Math.round(st.distToStep)} m`); }
  }

  /* --- bandeau de voies : progression jusqu'à la manœuvre --- */
  function updateLaneProgress(st) {
    const pop = $('#lanepop'); if (!pop || pop.classList.contains('hidden')) return;
    const p = Math.max(0, Math.min(1, 1 - st.distToStep / 800));
    pop.style.setProperty('--lps', p.toFixed(3));                 // barre de progression en transform (GPU)
    pop.classList.toggle('near', st.distToStep < 150);
  }

  /* --- haptique --- */
  function haptics(st) {
    const N = S.nav, step = st.step;
    if (settings.haptics === false || !N || !step || st.off || ['arrive', 'depart', 'waypoint', 'continue'].includes(step.kind)) return;
    if (!complex(step) && Math.abs(step.angle || 0) < 25) return;
    N.hapt = N.hapt || {};
    const kmh = (st.speed || 0) * 3.6, prep = Math.max(180, kmh / 3.6 * 12);
    const vib = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignoré */ } };
    if (st.distToStep < prep && st.distToStep > 40 && !N.hapt[st.idx + 'p']) { N.hapt[st.idx + 'p'] = 1; vib(hapticPattern(step, 'prep')); }
    if (st.distToStep <= 30 && !N.hapt[st.idx + 'n']) { N.hapt[st.idx + 'n'] = 1; vib(hapticPattern(step, 'now')); }
  }

  /* --- derniers mètres : compas vers l'entrée --- */
  const cp = document.createElement('div');
  cp.id = 'compass7'; cp.className = 'hidden'; cp.setAttribute('role', 'status');
  cp.innerHTML = `<div class="c7-dial"><div class="c7-rose"><span class="c7-n">N</span></div><div class="c7-arrow"><svg viewBox="0 0 40 40" width="64" height="64"><path d="M20 3 L31 33 L20 26 L9 33 Z" fill="currentColor" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg></div></div>
    <div class="c7-txt"><b class="c7-d">—</b><span class="c7-l">vers l’entrée</span></div><button class="btn small" id="c7-end">Terminer</button>`;
  ($('#bstack') || $('#app')).appendChild(cp);
  let devHeading = null, devAt = 0;
  const onOri = (e) => { const h = compassHeading(e, (screen.orientation && screen.orientation.angle) || window.orientation || 0); if (h != null) { devHeading = h; devAt = Date.now(); } };
  let oriOn = false;
  function orientation(on) {
    if (on === oriOn) return; oriOn = on;
    try {
      if (on) { window.addEventListener('deviceorientationabsolute', onOri); window.addEventListener('deviceorientation', onOri); }
      else { window.removeEventListener('deviceorientationabsolute', onOri); window.removeEventListener('deviceorientation', onOri); }
    } catch (e) { /* capteur absent */ }
  }
  function findEntrance(N) {
    if (N.entranceAsked || !S.dest) return;
    N.entranceAsked = true;
    const d = S.dest;
    N.target = { lat: d.lat, lon: d.lon, label: d.name || 'destination' };
    Sources.overpass(`[out:json][timeout:10];node(around:120,${d.lat.toFixed(6)},${d.lon.toFixed(6)})["entrance"];out 30;`).then((j) => {
      const e = (j.elements || []).map((x) => ({ lat: x.lat, lon: x.lon, main: /main|yes/.test((x.tags || {}).entrance || ''), name: (x.tags || {}).name, dd: G.haversine(d.lat, d.lon, x.lat, x.lon) }))
        .sort((a, b) => (b.main - a.main) || a.dd - b.dd)[0];
      if (e && S.nav === N) { N.target = { lat: e.lat, lon: e.lon, label: e.name ? 'entrée ' + e.name : 'entrée' }; RF.log && RF.log('derniers mètres', `entrée trouvée à ${Math.round(e.dd)} m du point de destination`); }
    }).catch(() => { /* hors ligne : le point de destination suffit */ });
  }
  function showCompass(N, me) {
    const t = N.target || (S.dest && { lat: S.dest.lat, lon: S.dest.lon, label: 'destination' }); if (!t || !me) return;
    const d = G.haversine(me.lat, me.lon, t.lat, t.lon), brg = G.bearing(me.lat, me.lon, t.lat, t.lon);
    const head = devHeading != null && Date.now() - devAt < 5000 ? devHeading : (me.heading != null && (me.speed || 0) > 0.8 ? me.heading : (RF.mapReady ? MapView.map.getBearing() : 0));
    cp.querySelector('.c7-arrow').style.transform = `rotate(${((brg - head) % 360 + 360) % 360}deg)`;
    cp.querySelector('.c7-rose').style.transform = `rotate(${-head}deg)`;
    cp.querySelector('.c7-d').textContent = d < 3 ? 'Vous y êtes' : fmtDist(d);
    cp.querySelector('.c7-l').textContent = d < 3 ? t.label : /^entrée/.test(t.label) ? 'vers l’' + t.label : t.label === 'destination' ? 'vers la destination' : 'vers ' + t.label;
    if (cp.classList.contains('hidden')) { cp.classList.remove('hidden'); $('#app').classList.add('compass-on'); }
    return d;
  }
  function hideCompass() { if (!cp.classList.contains('hidden')) { cp.classList.add('hidden'); $('#app').classList.remove('compass-on'); } orientation(false); }
  $('#c7-end').onclick = () => { if (S.nav) RF.stopNav({ arrived: !!S.nav.arrived }); };

  /** Passage en « derniers mètres » (vue piétonne + compas). */
  function enterLastMeters(N, why) {
    if (N.lastMeters) return;
    N.lastMeters = true; findEntrance(N); orientation(true);
    RF.applyNavView && RF.applyNavView();
    try { MapView.map.easeTo({ pitch: 0, zoom: 18, duration: 600 }); } catch (e) { /* carte pas prête */ }   // tout de suite, sans attendre la prochaine position
    RF.log && RF.log('derniers mètres', why);
  }

  /** Appelé par app-nav à l'arrivée : true si les derniers mètres prennent le relais (la navigation reste ouverte). */
  RF.lastMetersStart = function (N) {
    if (settings.lastMeters === false || !N || !S.me || !S.dest || S.simActive || settings.sim) return false;   // simulation : fin immédiate
    enterLastMeters(N, 'arrivée : guidage jusqu’à l’entrée');
    const t = N.target || S.dest, d = G.haversine(S.me.lat, S.me.lon, t.lat, t.lon);
    if (d < 15) return false;
    N.lastSince = Date.now();
    return true;
  };

  RF.guide7Tick = function (st, me) {
    const N = S.nav; if (!N || !st) return;
    updateJunction(st); updateLaneProgress(st); haptics(st);
    if (settings.lastMeters !== false) {
      if (st.remDist < 1500) findEntrance(N);
      if (!N.lastMeters && st.remDist < 80) enterLastMeters(N, `à ${Math.round(st.remDist)} m de la destination : vue piétonne`);
    }
    if (N.lastMeters) {
      const d = showCompass(N, me);
      // arrivé à l'entrée (ou 4 min sans y arriver) : fin du guidage
      if (N.arrived && N.lastSince && (d != null && d < 10 || Date.now() - N.lastSince > 4 * 60e3)) { N.lastSince = 0; Speech.speak('Vous êtes à l’entrée.', { interrupt: false }); setTimeout(() => { if (S.nav === N) RF.stopNav({ arrived: true }); }, 900); }
    } else hideCompass();
  };
  RF.guide7Stop = function () { hideJunction(); hideCompass(); };
})(typeof window !== 'undefined' ? window : globalThis);
