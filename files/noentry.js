/* RoadFusion Pulse 10.3 — « ⛔ Sens interdit » : un passage signalé n'est plus jamais proposé.
 *  • Le point signalé : en guidage, la rue où l'on vient d'être envoyé (≈ 25 m après la dernière manœuvre, si elle
 *    date de moins de 800 m) ; sinon la position d'il y a ≈ 3 s (on signale juste après avoir vu le panneau).
 *  • Gardé dans le téléphone (définitivement, annulable), partagé aux autres RoadFusion Pulse (90 jours) par la synchronisation.
 *  • Chaque calcul d'itinéraire exclut ces points (Valhalla « exclude_locations ») ; avec le serveur de secours (OSRM),
 *    les itinéraires qui y passent sont relégués en dernier. Recalcul immédiat si on est en guidage.
 * La partie pure (spotFrom, near, dedupe, forRequest) est testée sous Node.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /** Point du sens interdit à partir de l'état du guidage, ou null. */
  function spotFrom(nav, me) {
    if (nav && nav.route && nav.st && G) {
      const steps = nav.route.steps || [], idx = nav.st.idx, prev = steps[idx - 1], along = nav.st.along;
      if (prev && prev.kind !== 'depart' && along - prev.along < 800 && along - prev.along > -5) {
        const p = G.pointAt(nav.route.path, Math.min(prev.along + 25, along));
        if (p) return { lat: p.lat, lon: p.lon, heading: Math.round(p.bearing), street: (steps[idx - 1].name || '').split(/\s*[\/;]\s*/)[0] };
      }
    }
    if (!me) return null;
    const v = me.speed || 0;
    if (G && v * 3.6 > 10 && me.heading != null) { const q = G.destination(me.lat, me.lon, (me.heading + 180) % 360, Math.min(60, v * 3)); return { lat: q.lat, lon: q.lon, heading: Math.round(me.heading) }; }
    return { lat: me.lat, lon: me.lon, heading: me.heading != null ? Math.round(me.heading) : null };
  }
  const near = (a, b, m) => G.haversine(a.lat, a.lon, b.lat, b.lon) <= (m || 25);
  /** Fusionne des listes de points (doublons à moins de 25 m retirés). */
  function dedupe(list) { const out = []; for (const p of list) if (p && isFinite(p.lat) && isFinite(p.lon) && !out.some((q) => near(p, q))) out.push(p); return out; }
  /** Points à exclure pour une demande d'itinéraire : dans la zone du trajet (± 0,3°), pas à moins de 150 m du départ, 40 au plus. */
  function forRequest(spots, req) {
    if (!req || !req.from || !req.to || req.costing === 'pedestrian') return [];
    const pts = [req.from, req.to].concat(req.via || []);
    const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon), m = 0.3;
    const box = [Math.min(...la) - m, Math.max(...la) + m, Math.min(...lo) - m, Math.max(...lo) + m];
    return spots.filter((s) => s.lat >= box[0] && s.lat <= box[1] && s.lon >= box[2] && s.lon <= box[3] && !near(s, req.from, 150) && !near(s, req.to, 60))
      .slice(0, 40).map((s) => ({ lat: Math.round(s.lat * 1e6) / 1e6, lon: Math.round(s.lon * 1e6) / 1e6 }));
  }
  /** Le tracé passe-t-il par un point interdit (secours OSRM) ? */
  function pathHits(path, spots) {
    if (!path || !path.pts || !spots.length) return false;
    for (const s of spots) for (let i = 0; i < path.pts.length; i += 1) { const p = path.pts[i]; if (Math.abs(p[0] - s.lat) < 0.0006 && Math.abs(p[1] - s.lon) < 0.0009 && G.haversine(p[0], p[1], s.lat, s.lon) < 20) return true; }
    return false;
  }

  const api = { spotFrom, dedupe, forRequest, pathHits };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NoEntry = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  const RF = window.RF, S = RF.S, { store, toast } = UI;
  const tt = (x) => (RF.t ? RF.t(x) : x);
  const mine = () => store.get('noentry', []);
  /** Tous les points connus : les miens + ceux partagés par les autres RoadFusion Pulse. */
  function all() {
    const shared = (window.RFSync && RFSync.validReport ? store.get('sync.in', []).map((r) => RFSync.validReport(r, Date.now())).filter((r) => r && r.sub === 'noentry') : []);
    return dedupe(mine().concat(shared));
  }
  RF.noEntrySpots = all;
  root.RF_NOENTRY = (req) => forRequest(all(), req);                   // lu par Router.getRoutes
  root.RF_NOENTRY_HITS = (path) => pathHits(path, all());

  /** Signale un sens interdit ici (ou dans la rue où l'on vient d'entrer). Renvoie l'horodatage (pour « Annuler »). */
  RF.markNoEntry = function () {
    const sp = spotFrom(S.nav, S.me); if (!sp) { toast(tt('Position inconnue : impossible de signaler.'), 3000); return null; }
    const ts = Date.now(), rec = { lat: sp.lat, lon: sp.lon, heading: sp.heading, street: sp.street || '', ts };
    store.set('noentry', mine().concat([rec]).slice(-500));
    const sh = { type: 'hazard', sub: 'noentry', lat: rec.lat, lon: rec.lon, ts, heading: rec.heading };
    RF.shareQueue && RF.shareQueue(sh);
    RF.livePublishReport && RF.livePublishReport(sh);                    // 10.4 : partagé tout de suite
    RF.log && RF.log('sens interdit', `${rec.lat.toFixed(5)}, ${rec.lon.toFixed(5)}${rec.street ? ' · ' + rec.street : ''}`);
    window.Speech && Speech.speak(tt('Sens interdit enregistré. Je ne reprendrai plus ce passage.'), { interrupt: false });
    if (S.nav && RF.rerouteNow) setTimeout(() => RF.rerouteNow(), 300);    // nouvel itinéraire tout de suite
    RF.drawNoEntry && RF.drawNoEntry();
    return ts;
  };
  RF.undoNoEntry = function (ts) {
    store.set('noentry', mine().filter((r) => r.ts !== ts));
    if (RF.shareQueue && store.get('sync.out', null)) store.set('sync.out', store.get('sync.out', []).filter((r) => !(r.sub === 'noentry' && r.ts === ts)));
    RF.drawNoEntry && RF.drawNoEntry();
  };
  /** Petits panneaux ⛔ sur la carte (couche légère, redessinée seulement quand la liste change). */
  RF.drawNoEntry = function () {
    if (!window.MapView || !MapView.map) return;
    const fc = { type: 'FeatureCollection', features: all().map((s) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) };
    try { MapView.setNoEntry(fc); } catch (e) { /* carte pas prête */ }
  };
  setTimeout(() => RF.drawNoEntry(), 3000);
  setInterval(() => RF.drawNoEntry(), 120e3);                          // nouveaux points partagés (redessinés seulement s'ils changent)
})(typeof window !== 'undefined' ? window : globalThis);
