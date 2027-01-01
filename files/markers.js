/* RoadFusion Pulse 8.5 — deux sortes de marqueurs partagés entre téléphones RoadFusion Pulse.
 *
 *  1. Signalement en direct (éphémère, 2 h) : « Contrôle / vigilance » du bouton Signaler. Rouge, compte à rebours.
 *     Publié tout de suite sur le canal direct (ntfy.sh, chiffré) ; les téléphones ouverts le reçoivent en quelques
 *     secondes (WebSocket), les autres en ouvrant l'application (relecture des 2 dernières heures).
 *  2. Marqueur épinglé (persistant, 30 jours) : « 📌 Épingler (30 jours) » dans Signaler, seulement à l'arrêt.
 *     Orange, icône d'épingle. Partagé tout de suite, puis republié par chaque téléphone à chaque synchronisation
 *     (7 h, 13 h, 19 h) tant qu'il est valable. À 30 jours il disparaît ; son auteur se voit proposer de le renouveler.
 *     « Supprimer ce marqueur » l'efface pour tout le monde (avis de suppression partagé, gardé 31 jours).
 *
 *  Loi du pays (même règle que les radars fixes, radars.js) :
 *   • France et pays « zones » : jamais de position exacte ni le mot « radar ». Le marqueur épinglé devient une
 *     ZONE DE DANGER (500 m, 2 km ou 4 km selon la vitesse autorisée), dont le centre est déplacé au hasard au moment
 *     de l'épinglage : la position exacte ne quitte jamais le téléphone. Le signalement en direct devient une
 *     « zone de vigilance » (2 km). Un marqueur exact reçu d'un autre pays est affiché en zone.
 *   • Pays où l'affichage exact est autorisé : position exacte.
 *   • Pays où c'est interdit : rien n'est affiché, et l'épinglage est refusé.
 * Les fonctions de décision sont pures et testées (zoneFor, makePin, validMarker, merge, remaining…).
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);
  const EPH_TTL = 2 * 3600e3, PIN_TTL = 30 * 86400e3, TOMB_TTL = 31 * 86400e3, SLOW_TTL = 10 * 60e3;   // 9.0 : « Ralentissement » (freinage violent) 10 min
  const RADII = [0, 500, 2000, 4000];

  /** Longueur de zone selon la vitesse autorisée (comme les zones de danger des radars fixes). */
  function zoneRadius(limitKmh) { return limitKmh && limitKmh <= 50 ? 500 : limitKmh && limitKmh >= 110 ? 4000 : 2000; }
  /** Centre de zone déplacé au hasard (20 à 60 % du rayon) : la position exacte n'est pas déductible. */
  function zoneFor(lat, lon, radius, rnd) {
    rnd = rnd || Math.random;
    const d = radius * (0.2 + 0.4 * rnd()), b = rnd() * 360;
    const p = G.offset ? G.offset(lat, lon, b, d) : (() => { const R = 6371000, br = b * Math.PI / 180, la = lat * Math.PI / 180, lo = lon * Math.PI / 180, a = d / R;
      const la2 = Math.asin(Math.sin(la) * Math.cos(a) + Math.cos(la) * Math.sin(a) * Math.cos(br));
      const lo2 = lo + Math.atan2(Math.sin(br) * Math.sin(a) * Math.cos(la), Math.cos(a) - Math.sin(la) * Math.sin(la2));
      return { lat: la2 * 180 / Math.PI, lon: lo2 * 180 / Math.PI }; })();
    return { lat: Math.round(p.lat * 1e5) / 1e5, lon: Math.round(p.lon * 1e5) / 1e5, r: radius };
  }
  /** Nouveau marqueur. kind : 'eph' (signalement en direct) ou 'pin' (épinglé 30 jours). policy : 'exact' | 'zones' | 'none'. */
  function makeMarker(kind, pos, o) {
    o = o || {};
    if (o.policy === 'none' && kind !== 'slow') return null;
    const now = o.now || Date.now(), id = (kind === 'pin' ? 'p' : kind === 'slow' ? 's' : 'e') + (o.id || Math.random().toString(36).slice(2, 12));
    if (kind === 'slow') return { id, kind, lat: Math.round(pos.lat * 1e5) / 1e5, lon: Math.round(pos.lon * 1e5) / 1e5, r: 0, cc: o.cc || 'FR', ts: now, exp: now + SLOW_TTL, by: o.by || '?', heading: o.heading != null && isFinite(o.heading) ? Math.round(o.heading) % 360 : null };
    let lat = pos.lat, lon = pos.lon, r = 0;
    if (o.policy !== 'exact') { const z = zoneFor(pos.lat, pos.lon, kind === 'pin' ? zoneRadius(o.limit) : 2000, o.rnd); lat = z.lat; lon = z.lon; r = z.r; }
    else { lat = Math.round(lat * 1e5) / 1e5; lon = Math.round(lon * 1e5) / 1e5; }
    return { id, kind, lat, lon, r, cc: o.cc || 'FR', ts: now, exp: now + (kind === 'pin' ? PIN_TTL : EPH_TTL), by: o.by || '?', heading: o.heading != null && isFinite(o.heading) ? Math.round(o.heading) % 360 : null };
  }
  /** Validation de ce qui arrive des autres téléphones. */
  function validMarker(m, now) {
    now = now || Date.now();
    if (!m || typeof m !== 'object' || !['eph', 'pin', 'slow'].includes(m.kind)) return null;
    const lat = +m.lat, lon = +m.lon, ts = +m.ts, exp = +m.exp, r = +m.r || 0;
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180 || !isFinite(ts) || !isFinite(exp)) return null;
    if (!RADII.includes(r)) return null;
    const ttl = m.kind === 'pin' ? PIN_TTL : m.kind === 'slow' ? SLOW_TTL : EPH_TTL;
    if (exp <= now || exp - ts > ttl + 60e3 || ts > now + 600e3 || exp > now + ttl + 600e3) return null;
    const id = String(m.id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24); if (id.length < 4) return null;
    return { id, kind: m.kind, lat, lon, r, cc: String(m.cc || 'FR').replace(/[^A-Z]/g, '').slice(0, 2) || 'FR', ts, exp, by: String(m.by || '?').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16), heading: m.heading != null && isFinite(+m.heading) ? Math.round(+m.heading) % 360 : null };
  }
  const validTomb = (d, now) => (d && typeof d.id === 'string' && isFinite(+d.ts) && (now || Date.now()) - d.ts < TOMB_TTL ? { id: d.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 24), ts: +d.ts } : null);
  /** Fusionne des marqueurs reçus dans l'état { m: {id: marqueur}, d: {id: date de suppression} }. Renvoie le nombre de changements. */
  function merge(state, markers, tombs, now) {
    now = now || Date.now(); let n = 0;
    for (const t0 of tombs || []) { const t = validTomb(t0, now); if (!t) continue; if (!state.d[t.id]) { state.d[t.id] = t.ts; n++; } if (state.m[t.id]) { delete state.m[t.id]; n++; } }
    for (const m0 of markers || []) {
      const m = validMarker(m0, now); if (!m || state.d[m.id]) continue;
      const cur = state.m[m.id];
      if (!cur || m.exp > cur.exp) { state.m[m.id] = Object.assign({}, cur || {}, m); n++; }        // renouvellement : la date la plus lointaine gagne
    }
    for (const id of Object.keys(state.m)) if (state.m[id].exp <= now) { if (state.m[id].mine && state.m[id].kind === 'pin' && !state.m[id].asked) continue; delete state.m[id]; n++; }
    for (const id of Object.keys(state.d)) if (now - state.d[id] > TOMB_TTL) delete state.d[id];
    return n;
  }
  /** « 1 h 42 », « 12 min », « 29 j » */
  function remaining(m, now) {
    const ms = Math.max(0, m.exp - (now || Date.now()));
    if (ms >= 86400e3) return Math.ceil(ms / 86400e3) + ' j';
    const min = Math.ceil(ms / 60e3);
    return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
  }
  /** Comment afficher un marqueur ici (selon la loi du pays où l'on est) : null (rien), { zone: rayon } ou { exact: true }. */
  function display(m, policy) {
    if (m.kind === 'slow') return { exact: true };                     // trafic : ni radar ni contrôle, position exacte partout
    if (policy === 'none') return null;
    if (policy === 'exact' && !m.r) return { exact: true };
    return { zone: m.r || (m.kind === 'pin' ? 2000 : 2000) };
  }
  function circle(lat, lon, r, n) {
    const pts = []; n = n || 40;
    for (let i = 0; i <= n; i++) { const b = (i / n) * 2 * Math.PI, dLat = (r / 111320) * Math.cos(b), dLon = (r / (111320 * Math.cos(lat * Math.PI / 180))) * Math.sin(b); pts.push([lon + dLon, lat + dLat]); }
    return pts;
  }

  const api = { EPH_TTL, PIN_TTL, TOMB_TTL, SLOW_TTL, zoneRadius, zoneFor, makeMarker, validMarker, merge, remaining, display, circle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Markers = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, store, Speech } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);
  const SERVER = 'https://ntfy.sh', LIVE = 'roadfusion-direct-v1-4h8n2r6t9c1v';
  const state = { m: store.get('mk.m', {}), d: store.get('mk.d', {}) };
  const me = () => store.get('sync.id', 'moi');
  const policy = () => (RF.radarPolicy ? RF.radarPolicy() : 'zones');
  const france = () => policy() !== 'exact';
  const save = () => { store.set('mk.m', state.m); store.set('mk.d', state.d); };

  /* --- canal direct --- */
  async function publish(obj) {
    if (settings.syncOn === false || !root.RFSync) return false;
    try { const msg = await RFSync.seal(Object.assign({ v: 1, a: me(), t: Date.now() }, obj)); const r = await fetch(`${SERVER}/${LIVE}`, { method: 'POST', body: msg }); return r.ok; } catch (e) { return false; }
  }
  async function ingestRaw(txt) {
    const j = await RFSync.unseal(txt); if (!j || j.v !== 1) return 0;
    // 9.0 : un « Ralentissement » ne concerne que les téléphones à moins de 2 km
    const ps = (j.p || []).filter((m) => !(m && m.kind === 'slow' && S.me && G.haversine(S.me.lat, S.me.lon, +m.lat, +m.lon) > 2000));
    // 10.4 : signalements (danger, travaux, route dégradée, sens interdit) reçus en direct, comme les marqueurs
    if (Array.isArray(j.r) && j.a !== me() && root.RFSync) {
      const now = Date.now(), inList = store.get('sync.in', []), seen = new Set(inList.map((x) => x.by + ':' + x.ts));
      let n = 0;
      for (const r0 of j.r.slice(0, 20)) { const r = RFSync.validReport(Object.assign({}, r0, { by: j.a }), now); if (r && !seen.has(r.by + ':' + r.ts)) { inList.push(r); seen.add(r.by + ':' + r.ts); n++; } }
      if (n) { store.set('sync.in', inList.slice(-1500)); RF.fuseAll && RF.fuseAll(); RF.drawNoEntry && RF.drawNoEntry(); RF.log && RF.log('partage', n + ' signalement(s) reçu(s) en direct'); }
    }
    return ingest(ps, j.d || []);
  }
  /** 10.4 : publie aussitôt un signalement partageable sur le canal direct (en plus du lot des créneaux). */
  RF.livePublishReport = (rec) => (root.RFSync && RFSync.shareable(rec) ? publish({ r: [{ type: rec.type, sub: rec.sub, lat: rec.lat, lon: rec.lon, ts: rec.ts, heading: rec.heading }] }) : Promise.resolve(false));
  function ingest(ps, ds) {
    const n = merge(state, ps, ds); if (n) { save(); render(); }
    return n;
  }
  RF.markersIngest = (m) => ingest(m.p || [], m.d || []);
  /** Pour la synchronisation des créneaux : tous les marqueurs connus encore valables + avis de suppression. */
  RF.markersGossip = () => { const now = Date.now(); return { p: Object.values(state.m).filter((m) => m.exp > now).map(({ mine, asked, ...m }) => m), d: Object.keys(state.d).map((id) => ({ id, ts: state.d[id] })) }; };
  let ws = null, wsRetry = 0;
  async function catchUp() {
    try {
      const r = await fetch(`${SERVER}/${LIVE}/json?poll=1&since=12h`, { cache: 'no-store' }); if (!r.ok) return;
      const lines = (await r.text()).split('\n').filter(Boolean).slice(-300);
      for (const l of lines) { let j; try { j = JSON.parse(l); } catch (e) { continue; } if (j.event === 'message' && typeof j.message === 'string' && j.message.length < 6000) await ingestRaw(j.message); }
    } catch (e) { /* hors ligne */ }
  }
  function connect() {
    if (settings.syncOn === false || document.hidden || ws) return;
    try {
      ws = new WebSocket(SERVER.replace(/^http/, 'ws') + `/${LIVE}/ws`);
      ws.onopen = () => { wsRetry = 0; };
      ws.onmessage = (ev) => { let j; try { j = JSON.parse(ev.data); } catch (e) { return; } if (j.event === 'message' && typeof j.message === 'string' && j.message.length < 6000) ingestRaw(j.message); };
      ws.onclose = () => { ws = null; if (!document.hidden && settings.syncOn !== false) { wsRetry = Math.min(6, wsRetry + 1); setTimeout(connect, 3000 * Math.pow(2, wsRetry)); } };
      ws.onerror = () => {};
    } catch (e) { ws = null; }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (ws) { const w = ws; ws = null; try { w.close(); } catch (e) { /* ignoré */ } } } else { catchUp(); connect(); } });
  setTimeout(() => { catchUp(); connect(); }, 4000);

  /* --- création --- */
  function base() { const c = S.me || MapView.getCenter(); return { lat: c.lat, lon: c.lon, heading: S.me && S.me.heading }; }
  /** Signalement en direct (2 h) : appelé par le bouton « Contrôle / vigilance ». */
  RF.markEphemeral = function (ts) {
    const p = base(), m = makeMarker('eph', p, { policy: policy(), cc: RF.country, by: me(), heading: p.heading, now: ts, id: ts ? 'r' + ts.toString(36) : undefined });
    if (!m) return null;
    m.mine = true; state.m[m.id] = m; save(); render();
    publish({ p: [Object.assign({}, m, { mine: undefined })] });
    return m;
  };
  /** 9.0 : freinage violent détecté par les capteurs → signal anonyme « Ralentissement » (10 min) aux téléphones proches. */
  RF.signalSlowdown = function () {
    if (!S.me) return null;
    const m = makeMarker('slow', { lat: S.me.lat, lon: S.me.lon }, { by: me(), heading: S.me.heading });
    m.mine = true; state.m[m.id] = m; save(); render();
    publish({ p: [Object.assign({}, m, { mine: undefined })] });
    return m;
  };
  /** Marqueur épinglé (30 jours). 9.8 : possible aussi en roulant — le point est reculé d'≈ 3 s de trajet
   *  (on épingle d'habitude juste après avoir vu le contrôle) ; en France, seule une zone décalée est partagée. */
  function pinBase() {
    const p = base(), v = S.me ? S.me.speed || 0 : 0;
    if (v * 3.6 > 15 && p.heading != null && window.Geo) { const q = Geo.destination(p.lat, p.lon, (p.heading + 180) % 360, Math.min(150, v * 3)); return { lat: q.lat, lon: q.lon, heading: p.heading }; }
    return p;
  }
  RF.pinMarker = function () {
    if (policy() === 'none') { toast(T('Interdit dans ce pays : aucun marqueur de ce type.'), 3500); return null; }
    const p = pinBase(), m = makeMarker('pin', p, { policy: policy(), cc: RF.country, by: me(), limit: typeof S.curLimit === 'number' ? S.curLimit : null, heading: p.heading });
    m.mine = true; state.m[m.id] = m; save(); render();
    publish({ p: [Object.assign({}, m, { mine: undefined })] });
    toast(france() ? T('📌 Zone de danger épinglée pour 30 jours') : T('📌 Marqueur épinglé pour 30 jours'), 2600);
    return m;
  };
  /** Supprime un marqueur pour tout le monde. */
  RF.deleteMarker = function (id) {
    const m = state.m[id]; if (!m) return false;
    delete state.m[id]; state.d[id] = Date.now(); save(); render();
    publish({ d: [{ id, ts: state.d[id] }] });
    toast(T('Marqueur supprimé pour tout le monde'), 2200);
    return true;
  };
  function renew(id) {
    const m = state.m[id]; if (!m) return;
    m.exp = Date.now() + PIN_TTL; m.asked = false; save(); render();
    publish({ p: [Object.assign({}, m, { mine: undefined, asked: undefined })] });
    toast(T('Marqueur renouvelé pour 30 jours'), 2200);
  }
  // annulation d'un signalement « Contrôle » : le marqueur en direct est retiré aussi (pour tout le monde)
  const undo0 = RF.undoReport;
  RF.undoReport = function (ts) { const id = 'er' + Number(ts).toString(36); if (state.m[id]) RF.deleteMarker(id); return undo0 ? undo0(ts) : undefined; };

  /* --- renouvellement à 30 jours (marqueurs dont je suis l'auteur) --- */
  function askRenew() {
    if (S.mode === 'nav' || document.hidden) return;
    const now = Date.now(), m = Object.values(state.m).find((x) => x.mine && x.kind === 'pin' && x.exp <= now && !x.asked);
    if (!m) return;
    m.asked = true; save();
    RF.showSheet(`<div class="grab"></div><div class="sheet-title">📌 ${esc(T('Voulez-vous renouveler ce marqueur ?'))}</div>
      <div class="sheet-sub">${esc(T('Votre marqueur épinglé a atteint 30 jours.'))} (${esc(new Date(m.ts).toLocaleDateString())})</div>
      <div class="sheet-actions"><button class="btn primary" id="mk-renew">${esc(T('Renouveler (30 jours)'))}</button><button class="btn" id="mk-drop">${esc(T('Laisser expirer'))}</button></div>`);
    try { MapView.flyTo({ center: [m.lon, m.lat], zoom: 13 }); } catch (e) { /* carte pas prête */ }
    $('#mk-renew').onclick = () => { RF.hideSheet(); renew(m.id); };
    $('#mk-drop').onclick = () => { RF.hideSheet(); delete state.m[m.id]; save(); render(); };
    Speech.speak(T('Voulez-vous renouveler ce marqueur ?'), { interrupt: false });
  }
  RF.markersAskRenew = askRenew;
  RF._markersState = state;                                             // crochet de test

  /* --- carte --- */
  const dom = {};
  function ensureLayers() {
    const map = MapView.map; if (!map || !map.getStyle) return false;
    if (!map.getSource('rf-mk')) {
      try {
        map.addSource('rf-mk', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        const before = (map.getStyle().layers || []).find((l) => /^rf-(route|nav)/.test(l.id));
        map.addLayer({ id: 'rf-mk-fill', type: 'fill', source: 'rf-mk', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.16, 12, 0.12, 15, 0.04] } }, before && before.id);
        map.addLayer({ id: 'rf-mk-line', type: 'line', source: 'rf-mk', paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-dasharray': [2, 1.5] } }, before && before.id);
      } catch (e) { return false; }
    }
    return true;
  }
  function render() {
    if (!MapView.map || !root.maplibregl) return;
    const now = Date.now(), pol = policy(), feats = [], keep = {};
    for (const m of Object.values(state.m)) {
      if (m.exp <= now) continue;
      const how = display(m, pol); if (!how) continue;
      const pin = m.kind === 'pin', color = pin ? '#ff8f00' : '#e53935';
      if (m.kind === 'slow' && m.mine) continue;                       // mon propre freinage : rien à afficher
      if (how.zone) feats.push({ type: 'Feature', properties: { c: color }, geometry: { type: 'Polygon', coordinates: [circle(m.lat, m.lon, how.zone)] } });
      const txt = m.kind === 'slow' ? `🚨 ${T('Ralentissement')} · ${remaining(m, now)}` : pin ? (how.exact ? '📌' : `📌 ${T('Zone de danger')}`) : `${how.exact ? '🚨' : '🚨 ' + T('Vigilance')} · ${remaining(m, now)}`;
      let mk = dom[m.id];
      if (!mk) {
        const el = document.createElement('button'); el.className = 'mk7 ' + (pin ? 'mk-pin' : 'mk-eph'); el.type = 'button';
        el.onclick = (e) => { e.stopPropagation(); RF.showMarker(m.id); };
        mk = dom[m.id] = new root.maplibregl.Marker({ element: el }).setLngLat([m.lon, m.lat]).addTo(MapView.map);
      }
      const el = mk.getElement(); if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('zone', !!how.zone);
      keep[m.id] = 1;
    }
    Object.keys(dom).forEach((id) => { if (!keep[id]) { dom[id].remove(); delete dom[id]; } });
    if (ensureLayers()) { try { MapView.map.getSource('rf-mk').setData({ type: 'FeatureCollection', features: feats }); } catch (e) { /* style en cours */ } }
  }
  RF.renderMarkers = render;
  MapView.on && MapView.on('styleready', () => setTimeout(render, 80));
  setInterval(() => { const n = merge(state, [], []); if (n) save(); render(); askRenew(); }, 60e3);   // compte à rebours (minute) et expirations

  /** Fiche d'un marqueur : type, durée restante, « Supprimer ce marqueur ». */
  RF.showMarker = function (id) {
    const m = state.m[id]; if (!m) return;
    const how = display(m, policy()) || {}, pin = m.kind === 'pin';
    const title = pin ? (how.exact ? T('📌 Radar fixe / zone de contrôle (épinglé)') : T('📌 Zone de danger (épinglée)')) : (how.exact ? T('👮 Contrôle signalé (en direct)') : T('⚠️ Zone de vigilance (en direct)'));
    RF.showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">${esc(title)}</div><button class="round" id="mk-x" aria-label="${esc(T('Fermer'))}" data-icon="close"></button></div>
      <div class="sheet-sub">${esc(T('Expire dans'))} ${esc(remaining(m))} · ${m.mine ? esc(T('mon marqueur')) : esc(T('partagé par un utilisateur RoadFusion Pulse'))}${how.zone ? ' · ' + esc(T('zone de')) + ' ' + (how.zone >= 1000 ? how.zone / 1000 + ' km' : how.zone + ' m') : ''}</div>
      <div class="sheet-actions">${m.mine && pin ? `<button class="btn" id="mk-renew">${esc(T('Renouveler (30 jours)'))}</button>` : ''}<button class="btn danger" id="mk-del">🗑️ ${esc(T('Supprimer ce marqueur'))}</button></div>
      <p class="note">${esc(T('La suppression vaut pour tous les téléphones RoadFusion Pulse.'))}</p>`);
    $('#mk-x').onclick = () => RF.hideSheet();
    $('#mk-del').onclick = () => { RF.hideSheet(); RF.deleteMarker(id); };
    if ($('#mk-renew')) $('#mk-renew').onclick = () => { RF.hideSheet(); renew(id); };
  };

  /* --- annonce à l'approche (une fois par marqueur) --- */
  const said = {};
  RF.markersTick = function (me0) {
    if (!me0) return;
    const now = Date.now(), pol = policy();
    for (const m of Object.values(state.m)) {
      if (m.exp <= now || said[m.id] || m.mine) continue;
      const how = display(m, pol); if (!how) continue;
      const d = G.haversine(me0.lat, me0.lon, m.lat, m.lon), lim = how.zone ? how.zone + 300 : 800;
      if (d > lim) continue;
      if (how.exact && me0.heading != null && (me0.speed || 0) > 3 && Math.abs(G.diff180(G.bearing(me0.lat, me0.lon, m.lat, m.lon) - me0.heading)) > 70) continue;
      if (m.kind === 'slow' && m.heading != null && me0.heading != null && Math.abs(G.diff180(m.heading - me0.heading)) > 60) continue;   // autre sens
      said[m.id] = now;
      const txt = m.kind === 'slow' ? `${T('Ralentissement signalé devant')}, ${Math.round(d / 50) * 50} m` : m.kind === 'pin' ? (how.exact ? `${T('Radar fixe signalé')}, ${Math.round(d / 50) * 50} m` : T('Zone de danger.')) : (how.exact ? `${T('Contrôle signalé')}, ${Math.round(d / 50) * 50} m` : T('Zone de vigilance à proximité.'));
      RF.banner(`<span style="font-size:22px">${m.kind === 'pin' ? '📌' : how.exact ? '👮' : '⚠️'}</span><span>${esc(txt)}</span>`, m.kind !== 'pin', 6000);
      Speech.beep(); Speech.speak(txt, { interrupt: false });
      return;
    }
  };
  setTimeout(() => { render(); askRenew(); }, 2500);
})(typeof window !== 'undefined' ? window : globalThis);
