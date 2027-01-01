/* RoadFusion Pulse 4.5 — intégration des radars fixes selon le pays (voir radars.js pour les règles). */
(function () {
  'use strict';
  const { $, esc, fmtDist, toast, Speech, store } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  // graine propre à cette installation : la position du radar dans sa zone n'est pas reproductible d'un téléphone à l'autre
  let seed = store.get('radars.seed', 0);
  if (!seed) { seed = Math.floor(Math.random() * 2 ** 31) || 7; store.set('radars.seed', seed); }

  RF.country = store.get('radars.country', 'FR');
  RF.radarPolicy = () => (settings.radarZones === false ? 'none' : Radars.policy(RF.country));
  let frList = (store.get('radars.fr', null) || {}).list || [];
  let osmCams = [];

  /* ---------- données : liste officielle française (data.gouv.fr), rafraîchie tous les 30 jours ---------- */
  RF.loadRadarsFR = async function (force) {
    const meta = store.get('radars.fr', null);
    if (!force && meta && meta.list && meta.list.length && Date.now() - meta.at < 30 * 86400e3) return meta.list.length;
    let url = Radars.FALLBACK_URL;
    try {
      const ds = await Sources.jfetch(Radars.DATASET, {}, 15000);
      const csv = (ds.resources || []).filter((r) => /csv/i.test((r.format || '') + (r.url || ''))).sort((a, b) => Date.parse(b.last_modified || 0) - Date.parse(a.last_modified || 0))[0];
      if (csv) url = csv.latest || csv.url;
    } catch (e) { RF.log('radars', 'catalogue data.gouv.fr indisponible, lien direct utilisé'); }
    const list = Radars.parseCsv(await Sources.tfetch(url, 30000));
    if (!list.length) throw new Error('Liste vide');
    // stockage compact
    frList = list.map((r) => ({ id: r.id, lat: +r.lat.toFixed(5), lon: +r.lon.toFixed(5), vma: r.vma }));
    store.set('radars.fr', { at: Date.now(), list: frList });
    RF.log('radars', `${frList.length} points de contrôle fixes chargés (data.gouv.fr)`);
    return frList.length;
  };

  /* ---------- pays courant (Photon, au plus toutes les 10 min ou 30 km) ---------- */
  let lastCc = { t: 0, lat: 0, lon: 0 };
  async function updateCountry(me) {
    if (!me) return;
    const now = Date.now();
    if (now - lastCc.t < 10 * 60e3 && G.haversine(me.lat, me.lon, lastCc.lat, lastCc.lon) < 30000) return;
    lastCc = { t: now, lat: me.lat, lon: me.lon };
    try {
      const j = await Sources.jfetch(`https://photon.komoot.io/reverse?lat=${me.lat.toFixed(4)}&lon=${me.lon.toFixed(4)}&lang=fr`, {}, 8000);
      const cc = (((j.features || [])[0] || {}).properties || {}).countrycode;
      if (cc && cc.toUpperCase() !== RF.country) {
        RF.country = cc.toUpperCase(); store.set('radars.country', RF.country);
        const p = RF.radarPolicy();
        RF.log('radars', `pays : ${RF.country} → ${p === 'exact' ? 'radars affichés' : p === 'zones' ? 'zones de danger' : 'aucune information (interdit)'}`);
        if (p === 'none') toast('Dans ce pays, les avertisseurs de radars sont interdits : RoadFusion Pulse n’affiche aucune information de contrôle.', 6000);
        if (S.nav) RF.radarStart(S.nav.route);
        refreshExplore();
      }
    } catch (e) { /* hors ligne : on garde le dernier pays connu */ }
  }

  /* ---------- radars OSM (pays autorisés seulement) ---------- */
  let lastOsm = { t: 0, lat: 0, lon: 0 };
  async function loadOsmCams(me) {
    if (RF.radarPolicy() !== 'exact' || !me) { osmCams = []; return; }
    if (Date.now() - lastOsm.t < 15 * 60e3 && G.haversine(me.lat, me.lon, lastOsm.lat, lastOsm.lon) < 40000) return;
    lastOsm = { t: Date.now(), lat: me.lat, lon: me.lon };
    const d = 0.35, bb = `${(me.lat - d).toFixed(3)},${(me.lon - d * 1.5).toFixed(3)},${(me.lat + d).toFixed(3)},${(me.lon + d * 1.5).toFixed(3)}`;
    try {
      const j = await Sources.overpass(`[out:json][timeout:25];node["highway"="speed_camera"](${bb});out 800;`);
      osmCams = (j.elements || []).map((e) => ({ id: 'osm' + e.id, lat: e.lat, lon: e.lon, vma: parseInt((e.tags || {}).maxspeed, 10) || null }));
      RF.log('radars', `${osmCams.length} radars OSM (pays autorisé)`);
      refreshExplore();
    } catch (e) { RF.log('radars', 'radars OSM indisponibles'); }
  }

  function refreshExplore() {
    if (S.mode === 'nav') return;
    MapView.setCams(RF.radarPolicy() === 'exact' ? osmCams : []);
    if (S.mode === 'preview') RF.renderRadarPreview();
  }

  /* ---------- aperçu d'itinéraire ---------- */
  function zonesFor(route) {
    const p = RF.radarPolicy();
    if (p !== 'zones') return [];
    return Radars.routeZones(route.path, frList, seed);
  }
  const segs = (path, zs) => zs.map((z) => G.slice(path, z.enter, z.exit));
  RF.renderRadarPreview = function () {
    const r = S.routes[S.routeIdx];
    if (S.mode !== 'preview' || !r) { MapView.setDangerSegments([]); return; }
    r.dz = zonesFor(r);
    MapView.setDangerSegments(segs(r.path, r.dz));
    MapView.setCams(RF.radarPolicy() === 'exact' ? Radars.exactOnRoute(r.path, osmCams).map((x) => x.radar) : []);
  };

  /* ---------- guidage ---------- */
  RF.radarStart = function (route) {
    if (!S.nav) return;
    S.nav.dz = zonesFor(route);
    S.nav.cams = RF.radarPolicy() === 'exact' ? Radars.exactOnRoute(route.path, osmCams) : [];
    S.nav.dzSaid = S.nav.dzSaid || {};
    S.nav.dzKey = '';
    MapView.setCams([]);
  };
  RF.radarStop = function () { MapView.setDangerSegments([]); MapView.setCams([]); refreshExplore(); };

  RF.radarTick = function (st, kmh, me) {
    updateCountry(me); loadOsmCams(me);
    const N = S.nav; if (!N || !N.dz) return;
    const along = st.along, said = N.dzSaid;
    // affichage : seulement la zone qui arrive dans les 3 km ou en cours ; effacée une fois passée
    const vis = N.dz.filter((z) => z.enter - along <= 3000 && z.exit >= along);
    const key = vis.map((z) => z.id).join(',');
    if (key !== N.dzKey) { N.dzKey = key; MapView.setDangerSegments(segs(N.route.path, vis)); }
    if (!st.onRoute) return;                                    // annonces uniquement sur l'itinéraire
    const lead = Math.max(400, kmh / 3.6 * 25);
    for (const z of N.dz) {
      const d = z.enter - along;
      if (d > 0 && d <= lead && !said[z.id + ':a']) {
        said[z.id + ':a'] = true;
        RF.banner(`<span style="font-size:22px">⚠️</span><span>Zone de danger dans ${esc(fmtDist(d))} · ${esc(fmtDist(z.length))}</span>`, false, 9000);
        Speech.beep(740); Speech.speak(`Zone de danger dans ${Nav.spokenDist(d)}.`, { interrupt: false }); Speech.vibrate(60);
        return;
      }
      if (d <= 0 && along <= z.exit && !said[z.id + ':in']) {
        said[z.id + ':in'] = true; said[z.id + ':a'] = true;
        const lim = S.curLimit ? `, limitée à ${S.curLimit}` : '';
        RF.banner(`<span style="font-size:22px">⚠️</span><span>Zone de danger${S.curLimit ? ' · ' + S.curLimit + ' km/h' : ''}</span>`, false, 0);
        Speech.beep(740); Speech.speak(`Zone de danger. Respectez la vitesse${lim}.`, { interrupt: false });
        return;
      }
      if (along > z.exit && said[z.id + ':in'] && !said[z.id + ':out']) {
        said[z.id + ':out'] = true; RF.hideBanner(); Speech.beep(520, 0.15);
        return;
      }
    }
    // pays autorisés : radar à sa position exacte
    for (const c of N.cams || []) {
      const d = c.along - along;
      if (d > 0 && d <= lead && !said['cam' + c.radar.id]) {
        said['cam' + c.radar.id] = true;
        const v = c.radar.vma ? `, limité à ${c.radar.vma}` : '';
        RF.banner(`<span style="font-size:22px">📷</span><span>Radar dans ${esc(fmtDist(d))}${c.radar.vma ? ' · ' + c.radar.vma + ' km/h' : ''}</span>`, false, 9000);
        Speech.beep(880); Speech.speak(`Radar dans ${Nav.spokenDist(d)}${v}.`, { interrupt: false });
        return;
      }
    }
  };

  // démarrage : liste française en arrière-plan, pays au premier point GPS
  setTimeout(() => { if (settings.radarZones !== false) RF.loadRadarsFR().catch((e) => RF.log('radars', 'liste officielle indisponible : ' + (e.message || e))); }, 4000);
  RF.radarExploreTick = (me) => { updateCountry(me); loadOsmCams(me); };
  RF.radarsInfo = () => `${frList.length} points fixes (France, data.gouv.fr) · pays ${RF.country} : ${({ exact: 'radars affichés', zones: 'zones de danger', none: 'interdit, rien n’est affiché' })[RF.radarPolicy()]}`;
})();
