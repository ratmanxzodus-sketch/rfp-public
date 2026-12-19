/* RoadFusion Pulse 8.6 — agrégateur 100 % automatique, sans compte ni clé.
 *
 *  Sources (rien à configurer) :
 *   • Open Data gouvernemental : flux DATEX II Bison Futé / DIR (réseau routier national : accidents, travaux,
 *     fermetures), téléchargé au démarrage puis toutes les 30 min (avant : toutes les 5 min).
 *   • Open Data Ville de Paris : « chantiers perturbants la circulation » (API publique Opendatasoft, sans clé),
 *     seulement à moins de 25 km de Paris, toutes les 30 min.
 *   • Communauté RoadFusion Pulse (ntfy.sh, chiffré) : signalements et marqueurs des autres téléphones, récupérés au
 *     démarrage puis toutes les 30 min (en plus du canal direct et des 3 synchronisations du jour).
 *   Les sources qui exigent une clé (Waze partenaire, TomTom, HERE…) sont ignorées sans rien demander.
 *   Forums et réseaux sociaux : pas d'accès public sans compte — non utilisés.
 *  Sobriété : tout est asynchrone ; rafraîchissement complet au démarrage, puis toutes les 30 min, ou quand on a
 *  parcouru 5 km (les stations et bornes suivent le trajet), ou au retour dans l'appli après 30 min d'absence.
 *  Le parseur Paris est pur et testé (parseParis).
 */
(function (root) {
  'use strict';
  const PERIOD = 30 * 60e3, MOVE_M = 5000;
  const PARIS = { lat: 48.8566, lon: 2.3522 };

  /** Chantiers perturbants (Opendatasoft v2.1 : { results: [ { geo_point_2d: {lat, lon}, objet, voie, date_fin, impact_circulation… } ] }). */
  function parseParis(j, now) {
    now = now || Date.now();
    const out = [];
    for (const r of (j && (j.results || j.records)) || []) {
      const f = r.fields || r;
      const g = f.geo_point_2d || f.geo_point || null;
      let lat, lon;
      if (g && isFinite(g.lat)) { lat = +g.lat; lon = +g.lon; } else if (Array.isArray(g)) { lat = +g[0]; lon = +g[1]; } else continue;
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat - 48.86) > 0.5 || Math.abs(lon - 2.35) > 0.8) continue;
      const end = f.date_fin ? Date.parse(f.date_fin) : NaN;
      if (isFinite(end) && end < now - 86400e3) continue;                  // chantier terminé
      const start = f.date_debut ? Date.parse(f.date_debut) : NaN;
      if (isFinite(start) && start > now + 86400e3) continue;              // pas encore commencé
      const impact = String(f.impact_circulation || f.impact_circulation_detail || '').trim();
      const closed = /barr|ferm|interdi/i.test(impact);
      const text = [f.objet, f.voie, impact].filter((x) => x && String(x).trim()).map((x) => String(x).trim()).join(' — ').slice(0, 220);
      out.push({ id: 'pa' + (f.identifiant || f.id || f.num_emprise || out.length) + '_' + lat.toFixed(5), source: 'paris', type: closed ? 'closure' : 'roadwork', lat, lon,
        ts: isFinite(start) ? start : now, text: text || 'Chantier perturbant la circulation', meta: { until: isFinite(end) ? new Date(end).toISOString() : '', road: f.voie || '' } });
    }
    return out;
  }
  const api = { parseParis, PERIOD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Aggregator = api;

  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, { store } = UI;
  const G = root.Geo;
  const A = { lastFull: 0, lastPos: null, paris: store.get('agg.paris', { t: 0, list: [] }), community: 0, running: false };

  async function fetchParis(c) {
    if (!c || G.haversine(c.lat, c.lon, PARIS.lat, PARIS.lon) > 25000) return;
    if (Date.now() - A.paris.t < PERIOD && A.paris.list.length) return;
    const base = 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/chantiers-perturbants/records';
    const near = `within_distance(geo_point_2d, geom'POINT(${c.lon.toFixed(4)} ${c.lat.toFixed(4)})', 8km)`;
    const urls = [`${base}?limit=100&where=${encodeURIComponent(near)}`, `${base}?limit=100`];
    for (const u of urls) {
      try {
        const j = await Sources.jfetch(u, {}, 15000);
        const list = parseParis(j);
        A.paris = { t: Date.now(), list }; store.set('agg.paris', A.paris);
        RF.log && RF.log('agrégateur', `Paris open data : ${list.length} chantier(s)`);
        return;
      } catch (e) { /* essai suivant */ }
    }
  }
  /** Événements open data de l'agrégateur (en plus des sources existantes). */
  RF.aggregatorEvents = () => (A.paris.list || []).filter((e) => !e.meta || !e.meta.until || Date.parse(e.meta.until) > Date.now() - 86400e3);

  async function full(reason) {
    if (A.running || !navigator.onLine) return;
    A.running = true;
    try {
      const c = S.me || MapView.getCenter();
      A.lastFull = Date.now(); A.lastPos = c ? { lat: c.lat, lon: c.lon } : null;
      await Promise.all([
        RF.src.refreshAll().catch(() => {}),                               // DATEX II (cache 30 min) + sources de proximité
        fetchParis(c).catch(() => {}),
        RF.syncPull ? RF.syncPull().catch(() => {}) : null,                // communauté RoadFusion Pulse (lecture seule)
      ]);
      RF.fuseAll && RF.fuseAll();
      store.set('agg.state', { t: A.lastFull, reason });
      RF.renderAggStatus && RF.renderAggStatus();
    } finally { A.running = false; }
  }
  RF.aggregatorRefresh = full;
  setTimeout(() => full('démarrage'), 2500);
  setInterval(() => {
    const me = S.me;
    if (Date.now() - A.lastFull >= PERIOD) full('30 min');
    else if (me && A.lastPos && G.haversine(me.lat, me.lon, A.lastPos.lat, A.lastPos.lon) > MOVE_M) full('5 km parcourus');
  }, 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - A.lastFull >= PERIOD) setTimeout(() => full('retour'), 2000); });
  RF.renderAggStatus = function () {
    const el = document.getElementById('agg-status'); if (!el) return;
    const st = store.get('agg.state', null), T = RF.t || ((x) => x);
    el.textContent = `${T('Sources de trafic : Open Data (Gouvernement) + Communauté RoadFusion Pulse')}${st ? ' · ' + T('mis à jour à') + ' ' + new Date(st.t).toLocaleTimeString(document.documentElement.lang || 'fr', { hour: '2-digit', minute: '2-digit' }) : ''}`;
  };
  setTimeout(() => RF.renderAggStatus(), 600);
})(typeof window !== 'undefined' ? window : globalThis);
