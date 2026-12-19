/* RoadFusion Pulse — cœur de l'application : état, réglages, thème, GPS, sources, rendu des alertes */
(function () {
  'use strict';
  const { $, $$, esc, hydrateIcons, fmtDist, fmtDur, ageText, toast, Speech, store } = UI;
  const F = Fusion, G = Geo;
  const RF = window.RF = { VERSION: '12.5.15' };

  /* ---------- réglages ---------- */
  const defaults = {
    tomtom: '', here: '', datexOn: true, datexUrl: '', lanesOn: true, navView: '2d', fatigue: true, walkDetect: true, syncOn: true, highContrast: false, potholes: true, convoyVoice: true, convoyDb: '', convoyServer: 'https://ntfy.sh', convoyName: '', deepseek: { key: '', model: 'deepseek-chat' }, narrVoice: 'auto', lang: 'fr-FR', aiEco: true, perfMode: 'auto', fuelCheapest: true, irveOn: true, musicDuck: 'pause', pipMode: 'always', junctionView: true, lastMeters: true, haptics: true, glassBar: true, nightHi: true, discovery: true, ttsVoice: 'Despina', ttsOpenaiVoice: 'marin', deviceVoice: '', autoPark: true, zonesOn: true, zonesAlways: false, radarZones: true, pip: true, car3d: true, carColor: '#2f7cf6', audioguide: true, weatherOn: true, culture: true, cultureMin: 5, cultureDetail: 'court', tips: true, relief: true, contacts: [], waze: '', custom: '', parking: '', ocmKey: '', radius: 1000, voice: true, france: true, demo: false, sim: false,
    theme: 'auto', skin: 'auto', avoidTolls: false, avoidHighways: false, fuelType: 'Gazole', speakAnswers: true,
    gemini: { key: '', model: 'gemini-3.5-flash-lite', custom: '' }, openai: { key: '', model: 'gpt-4o-mini' },
    home: null, work: null, favorites: [], onboarded: false,
    vehicle: { enabled: true, name: 'Peugeot e-2008', cap: 51, soc: 80, cons: 15.5, maxKw: 100, acKw: 11, connectors: ['ccs', 'type2'], preset: 'e2008' },
  };
  const saved = store.get('settings', {});
  const settings = RF.settings = Object.assign({}, defaults, saved, {
    gemini: Object.assign({}, defaults.gemini, saved.gemini), openai: Object.assign({}, defaults.openai, saved.openai), vehicle: Object.assign({}, defaults.vehicle, saved.vehicle),
  });
  RF.saveSettings = () => store.set('settings', settings);
  Speech.setEnabled(settings.voice !== false);
  // état vocal unique : le bouton de la barre de guidage, le réglage et l'interface restent synchronisés
  Speech.onChange((on) => {
    if (settings.voice !== Speech.enabled) { settings.voice = Speech.enabled; RF.saveSettings(); }
    const b = document.getElementById('nav-mute');
    if (b) { b.innerHTML = UI.icon(on ? 'volume' : 'volumeoff', 24); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    const c = document.getElementById('s-voice'); if (c) c.checked = Speech.enabled;
  });
  // journal structuré (écran de diagnostic)
  const LOG = [];
  RF.log = (cat, msg) => { LOG.push({ t: Date.now(), cat, msg: String(msg).slice(0, 300) }); if (LOG.length > 200) LOG.shift(); };
  RF.logs = () => LOG.slice();
  window.addEventListener('error', (e) => RF.log('erreur', e.message));

  const savedVisible = store.get('visible', {});
  const visible = RF.visible = Object.assign({ accident: 1, police: 1, hazard: 1, stopped: 1, jam: 1, roadwork: 1, closure: 1, weather: 1, charger: 1, fuel: 0, parking: 0 }, savedVisible);
  delete visible.camera;   // 4.0 : aucune donnée de radar
  // Migration 2.1 : les anciennes versions masquaient les bornes par défaut.
  // On les active une fois après mise à jour, puis le choix de l'utilisateur est respecté.
  // 9.7 : récits très courts pour tout le monde (l'utilisateur peut repasser en « Détaillé » dans les réglages)
  if (!store.get('migration.storyShort97', false)) { settings.cultureDetail = 'court'; store.set('settings', settings); store.set('migration.storyShort97', true); }
  if (!store.get('migration.chargerLayerDefaultV1', false)) {
    visible.charger = 1;
    store.set('visible', visible);
    store.set('migration.chargerLayerDefaultV1', true);
  }

  /* ---------- état ---------- */
  const S = RF.S = {
    mode: 'explore', tab: 'map', me: null, follow: true, hasFix: false, fused: [], simActive: false,
    place: null, dest: null, routeToken: 0, catList: null, eventSel: null, aiText: {}, evAdded: false, stops: [], routes: [], routeIdx: 0, engine: '', avoid: { tolls: settings.avoidTolls, highways: settings.avoidHighways },
    session: null, nav: null, eventIndex: [], evPlan: null, limits: new Limits.Store(), curLimit: null, alerted: {},
    ignored: store.get('ignored', {}), places: [], aiSummary: '',
  };

  /* ---------- carte ---------- */
  const TYPE_COLOR = { closure: '#ff4d5e', accident: '#ff4d5e', police: '#ffb020', hazard: '#ffb020', stopped: '#ffb020', jam: '#ff8a3d', roadwork: '#ffb020', weather: '#3d9bff', camera: '#ffb020', charger: '#3ddc97', fuel: '#8fa0c2', parking: '#6f8fd8' };
  const PRIORITY = { closure: 7, accident: 6, police: 5, hazard: 4, stopped: 4, roadwork: 3, jam: 2, camera: 1, charger: 1, fuel: 1, parking: 1 };
  RF.TYPE_COLOR = TYPE_COLOR;

  /* ---------- thème ---------- */
  function resolveTheme() {
    if (settings.theme === 'day' || settings.theme === 'night') return settings.theme;
    const c = S.me || (RF.mapReady ? MapView.getCenter() : { lat: 48.85, lon: 2.35 });
    return G.isNight(c.lat, c.lon, new Date()) ? 'night' : 'day';
  }
  // 9.9 : thème « Futur » pour tout le monde (une fois) ; « Classique » reste dans les réglages
  if (!store.get('migration.skinFutur99', false)) { settings.skin = 'futur'; store.set('settings', settings); store.set('migration.skinFutur99', true); }
  // 10.7 : trois apparences (Futur, Sunset, Classique) + « Auto » : Sunset la nuit ; le jour, Sunset ou Futur tiré au sort (un par jour).
  if (!store.get('migration.skinAuto107', false)) { settings.skin = 'auto'; store.set('settings', settings); store.set('migration.skinAuto107', true); }
  const SKINS = ['futur', 'sunset', 'neon', 'classique', 'auto'];
  function dayPick() {
    const d = new Date(), key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(), cur = store.get('skin.dayPick', null);
    if (cur && cur.d === key && (cur.v === 'sunset' || cur.v === 'futur')) return cur.v;
    const v = Math.random() < 0.5 ? 'sunset' : 'futur'; store.set('skin.dayPick', { d: key, v }); return v;
  }
  function effectiveSkin(th) {
    const s = SKINS.includes(settings.skin) ? settings.skin : 'auto';
    if (s !== 'auto') return s;
    return th === 'night' ? 'sunset' : dayPick();
  }
  RF.effectiveSkin = () => effectiveSkin(resolveTheme());
  RF.applyTheme = function () {
    const sk = effectiveSkin(resolveTheme()), th = sk === 'neon' ? 'night' : resolveTheme();   // 11.2 : « Néon » toujours sombre
    document.documentElement.dataset.theme = th;
    document.documentElement.dataset.skin = sk === 'classique' ? 'classique' : 'futur';
    document.documentElement.dataset.look = sk === 'sunset' || sk === 'neon' ? sk : '';   // « Sunset » / « Néon » = structure Futur + leurs couleurs
    const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = sk === 'sunset' ? (th === 'night' ? '#120a22' : '#fbefe6') : th === 'night' ? '#0b1220' : '#f3f5fa';
    if (RF.mapReady) MapView.setLook(sk, th);
  };

  const last = store.get('lastview', { lat: 46.6, lon: 2.4, zoom: 5.2 });
  { const sk0 = effectiveSkin(resolveTheme()); MapView.init('map', { lat: last.lat, lon: last.lon, zoom: last.zoom, theme: sk0 === 'neon' ? 'night' : resolveTheme(), skin: sk0 }); }
  /** 9.9 : change l'apparence (carte + interface) sans recharger. */
  RF.applySkin = function (skin) {
    settings.skin = SKINS.includes(skin) ? skin : 'auto'; RF.saveSettings && RF.saveSettings();
    RF.applyTheme();
  };
  RF.mapReady = true;
  RF.applyTheme();
  setInterval(RF.applyTheme, 5 * 60e3);

  MapView.on('styleready', () => { RF.renderMap(); RF.renderRouteLayers && RF.renderRouteLayers(); if (S.me) MapView.setMe({ lat: S.me.lat, lon: S.me.lon, heading: S.me.heading, moving: S.me.speed > 1.5, snap: true }); });
  MapView.on('offline', () => toast('Fond de carte indisponible (hors ligne). Le guidage continue.', 4000));
  MapView.on('userinteract', () => { RF.lastInteract = Date.now(); if (S.follow) { S.follow = false; RF.updateLocateBtn(); } });
  MapView.on('bearing', (b) => { const c = $('#btn-compass'); const off = Math.abs(((b + 540) % 360) - 180) > 2; c.classList.toggle('hidden', !off); const svg = c.querySelector('svg'); if (svg) svg.style.transform = `rotate(${-b}deg)`; });
  let mvT, saveT;
  MapView.on('moveend', () => {
    RF.renderZones();
    clearTimeout(mvT); mvT = setTimeout(() => { if (settings.demo) RF.fuseAll(); if (S.mode !== 'nav') src.refreshAll(); }, 1400);
    clearTimeout(saveT); saveT = setTimeout(() => { const c = MapView.getCenter(); store.set('lastview', { lat: c.lat, lon: c.lon, zoom: MapView.getZoom() }); }, 1500);
  });

  RF.updateLocateBtn = function () { $('#btn-locate').classList.toggle('on', S.follow && !!S.me); };
  $('#btn-locate').onclick = () => {
    Speech.unlock();
    S.follow = true; RF.updateLocateBtn();
    if (S.me) MapView.flyTo({ center: [S.me.lon, S.me.lat], zoom: Math.max(MapView.getZoom(), 15), duration: 600 });
    else toast('Position GPS indisponible pour le moment');
  };
  $('#btn-compass').onclick = () => MapView.resetNorth();

  /* ---------- géolocalisation ---------- */
  let gpsWatch = null, gpsLastOk = 0;
  function gpsWarn(msg) { const w = $('#gpswarn'); if (msg) { w.textContent = msg; w.classList.remove('hidden'); } else w.classList.add('hidden'); }
  RF.startGps = function () {
    if (!navigator.geolocation) { gpsWarn('GPS indisponible sur cet appareil'); return; }
    if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = navigator.geolocation.watchPosition(onFix, (err) => {
      gpsWarn(err.code === 1 ? 'Localisation refusée : autorisez-la dans les réglages Android' : 'Recherche du signal GPS…');
      setTimeout(RF.startGps, 5000);
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  };
  function onFix(pos) {
    const c = pos.coords;
    const fix = { lat: c.latitude, lon: c.longitude, speed: c.speed != null && !isNaN(c.speed) ? c.speed : null, heading: c.heading != null && !isNaN(c.heading) ? c.heading : null, acc: c.accuracy, ts: Date.now() };
    RF.lastReal = fix;                       // dernière vraie position (la simulation ne doit pas la remplacer)
    if (S.simActive) return;
    RF.handleFix(fix);
  }

  /** Point d'entrée unique pour toute position (GPS réel ou simulation). */
  /* 7.4 : au plus une mise à jour par seconde (temps de la position GPS). Les positions plus rapprochées sont
     regroupées : la plus récente est traitée à la seconde suivante. La simulation n'est pas concernée. */
  let fixLastTs = 0, fixPending = null, fixTimer = 0;
  RF.handleFix = function (fix) {
    if (S.simActive || !fix) return handleFixNow(fix);
    const ts = fix.ts || Date.now();
    if (!fixLastTs || ts - fixLastTs >= 900 || ts < fixLastTs) { fixLastTs = ts; fixPending = null; clearTimeout(fixTimer); return handleFixNow(fix); }
    fixPending = fix;
    if (!fixTimer) fixTimer = setTimeout(() => { fixTimer = 0; const f = fixPending; fixPending = null; if (f) { fixLastTs = f.ts || Date.now(); handleFixNow(f); } }, Math.max(50, 1000 - (ts - fixLastTs)));
  };
  function handleFixNow(fix) {
    const prev = S.me;
    // filtre GPS : positions très imprécises ignorées (si une bonne position est récente), sauts impossibles écartés,
    // lissage d'autant plus fort que la précision annoncée est mauvaise
    if (prev && !S.simActive) {
      const dt0 = Math.max(0.2, (fix.ts - prev.ts) / 1000), d0 = G.haversine(prev.lat, prev.lon, fix.lat, fix.lon);
      if (fix.acc > 60 && prev.acc != null && prev.acc < 40 && dt0 < 8) { RF.log && RF.log('gps', `position ignorée (±${Math.round(fix.acc)} m)`); return; }
      if (d0 / dt0 > 75 && dt0 < 10) { RF.log && RF.log('gps', `saut ignoré (${Math.round(d0)} m)`); return; }
      const acc = fix.acc || 15, a = acc <= 8 ? 1 : acc <= 15 ? 0.75 : acc <= 30 ? 0.55 : 0.35;
      if (a < 1 && d0 < 80) fix = Object.assign({}, fix, { lat: prev.lat + (fix.lat - prev.lat) * a, lon: prev.lon + (fix.lon - prev.lon) * a });
      if (fix.heading != null && (fix.speed == null || fix.speed < 2)) fix = Object.assign({}, fix, { heading: null });   // cap GPS peu fiable à l'arrêt
    }
    let heading = fix.heading, speed = fix.speed;
    if (prev) {
      const dt = Math.max(0.2, (fix.ts - prev.ts) / 1000), d = G.haversine(prev.lat, prev.lon, fix.lat, fix.lon);
      if (speed == null) speed = d / dt;
      if ((heading == null || isNaN(heading)) && d > 6) heading = G.bearing(prev.lat, prev.lon, fix.lat, fix.lon);
    }
    if (speed == null) speed = 0;
    if (heading == null || isNaN(heading)) heading = prev ? prev.heading : null;
    S.me = { lat: fix.lat, lon: fix.lon, speed, heading, acc: fix.acc, ts: fix.ts };
    gpsLastOk = fix.ts; gpsWarn(null);
    if (!S.hasFix) {
      S.hasFix = true;
      if (S.mode === 'explore' && !S.simActive) MapView.jumpTo({ center: [fix.lon, fix.lat], zoom: 14.5 });
      MapView.setMe({ lat: fix.lat, lon: fix.lon, heading, moving: speed > 1.5, snap: true });
      RF.applyTheme(); RF.updateLocateBtn(); src.refreshAll(); RF.updatePillHint && RF.updatePillHint();
    } else if (S.mode !== 'nav') {
      MapView.setMe({ lat: fix.lat, lon: fix.lon, heading, moving: speed > 1.5 });
      // 7.4 : carte en pause à l'arrêt (< 2 km/h et moins de 3 m de déplacement) : aucune animation, aucun rendu
      const still = (fix.speed == null || fix.speed < 0.55) && prev && G.haversine(prev.lat, prev.lon, fix.lat, fix.lon) < 3;
      if (S.follow && S.mode === 'explore' && !still && !MapView.camFollow) MapView.easeTo({ center: [fix.lon, fix.lat], duration: 900, easing: (t) => t });   // 11.6 : sinon caméra image par image
    }
    // bulle de vitesse en conduite
    const kmh = Math.round(speed * 3.6);
    $('#speedv').textContent = kmh;
    const show = S.mode === 'nav' || kmh >= 8;
    $('#speedcluster').classList.toggle('hidden', !show);
    RF.activityFeed && RF.activityFeed(S.me);
    try { RF.discoveryFeed && RF.discoveryFeed(S.me); } catch (e) { RF.log('découverte', String(e.message || e)); }
    RF.updateLimit && RF.updateLimit(kmh);
    RF.extrasTick && RF.extrasTick(S.me, null);
    RF.copilot8Tick && RF.copilot8Tick(S.me);
    RF.markersTick && RF.markersTick(S.me);
    RF.autonomousTick && RF.autonomousTick(S.me);                         // 9.0 : module autonome (sans caméra)
    if (S.mode === 'nav') RF.zenTick && RF.zenTick();                       // 9.4 : météo sur l'itinéraire, parking à destination
    if (S.mode !== 'nav') RF.features6Tick && RF.features6Tick(S.me, null);
    if (S.mode === 'nav') RF.navUpdate && RF.navUpdate(S.me);
    else { RF.checkProximity(); RF.radarExploreTick && RF.radarExploreTick(S.me); RF.copilot && RF.copilot.exploreTick(S.me); }
  }
  setInterval(() => { if (S.me && !S.simActive && Date.now() - gpsLastOk > 12000 && S.mode === 'nav') gpsWarn('Signal GPS perdu…'); }, 4000);

  /* ---------- sources ---------- */
  const src = RF.src = Sources.create({
    settings: () => settings, center: () => MapView.getCenter(), bounds: () => MapView.getBounds(), zoom: () => MapView.getZoom(), me: () => S.me,
    onStatus: () => RF.renderSources && RF.renderSources(), onRefreshed: () => RF.fuseAll(),
    routePath: () => (S.nav ? S.nav.route.path : (S.routes[S.routeIdx] && S.routes[S.routeIdx].path) || null),
    onWorks: (works) => { RF.works = works; RF.recomputeZones(); },
  });

  /* ---------- zones de danger : accidentologie ONISR + chantiers DATEX II (aucune donnée de radar) ---------- */
  RF.works = []; RF.zones = [];
  let accGrid = store.get('zones.grid', null);
  RF.zonesMeta = () => Object.assign({ zones: RF.zones.length, works: RF.works.length }, store.get('zones.meta', {}));
  RF.recomputeZones = function () {
    if (!settings.zonesOn) { RF.zones = []; RF.renderZones(); return; }
    RF.zones = Zones.compute(accGrid || {}, RF.works);
    RF.log('zones', `${RF.zones.length} zones (${RF.works.length} chantiers, grille ${accGrid ? Object.keys(accGrid).length : 0} cellules)`);
    RF.renderZones();
    if (S.nav && RF.navZonesChanged) RF.navZonesChanged();
  };
  /** Zones dessinées :
   *  • carte seule : aucune (sauf réglage « Afficher les zones de danger en permanence ») ;
   *  • aperçu d'un trajet : seulement celles qui croisent l'itinéraire choisi (cercle à moins de 500 m du tracé) ;
   *  • guidage : seulement la zone qui arrive dans les 3 km ou dans laquelle on se trouve ; elle disparaît une fois passée. */
  let zonesKey = '';
  RF.renderZones = function (along) {
    if (!RF.mapReady) return;
    let list = [];
    if (settings.zonesOn && !(RF.isWalking && RF.isWalking())) {   // à pied : pas de zones de danger routières
      if (S.mode === 'nav' && S.nav) {
        const a = along != null ? along : (S.nav.st ? S.nav.st.along : 0);
        list = (S.nav.zoneIndex || []).filter((it) => it.enter - a <= 3000 && it.exit >= a).map((it) => it.zone);
      } else if (S.mode === 'preview' && S.routes[S.routeIdx]) {
        const r = S.routes[S.routeIdx];
        if (!r.zoneIdx) r.zoneIdx = Zones.indexRoute(r.path, RF.zones);
        list = r.zoneIdx.map((it) => it.zone);
      } else if (settings.zonesAlways && MapView.getZoom() >= 9) {
        list = Zones.inBounds(RF.zones, MapView.getBounds());
      }
    }
    const key = S.mode + '|' + list.map((z) => z.id).join(',');
    if (key === zonesKey && S.mode !== 'explore') return;
    zonesKey = key;
    MapView.setZones(list);
  };
  /** (Re)télécharge l'accidentologie ONISR depuis data.gouv.fr ; onProgress reçoit des messages. */
  RF.loadAccidents = async function (onProgress) {
    const r = await Sources.loadAccidentGrid(onProgress);
    accGrid = r.grid; store.set('zones.grid', accGrid);
    store.set('zones.meta', { years: r.years, accidents: r.count, at: Date.now(), cells: Object.keys(accGrid).length });
    RF.recomputeZones();
    return r;
  };
  /** Import manuel d'un ou plusieurs fichiers caract-AAAA.csv (sans réseau). */
  RF.importAccidents = async function (files) {
    let pts = [];
    for (const f of files) pts = pts.concat(Zones.parseBaac(await f.text()));
    if (!pts.length) throw new Error('Aucun accident lisible dans ce fichier');
    accGrid = Zones.accidentGrid(pts); store.set('zones.grid', accGrid);
    store.set('zones.meta', { years: ['import'], accidents: pts.length, at: Date.now(), cells: Object.keys(accGrid).length });
    RF.recomputeZones();
    return pts.length;
  };
  setTimeout(() => {
    const meta = store.get('zones.meta', null);
    if (settings.zonesOn && (!accGrid || !meta || Date.now() - meta.at > 120 * 86400e3)) RF.loadAccidents((m) => RF.log('zones', m)).catch((e) => RF.log('zones', 'ONISR indisponible : ' + (e.message || e)));
  }, 6000);
  // 8.6 : plus de téléchargement toutes les minutes — l'agrégateur (aggregator.js) rafraîchit au démarrage, toutes les 30 min et tous les 5 km
  setInterval(() => { if (!RF.aggregatorRefresh) src.refreshAll(); }, 60000);

  const userReports = () => {
    const now = Date.now(); const all = store.get('reports', []).filter((r) => now - r.ts < 90 * 60e3);
    store.set('reports', all);
    return all.filter((r) => !(r.type === 'police' && RF.markEphemeral)).map((r) => ({ id: 'u' + r.ts, source: 'user', type: r.type, lat: r.lat, lon: r.lon, ts: r.ts, text: r.sub === 'roadbad' ? 'Route dégradée (nid-de-poule) — mon signalement' : 'Mon signalement', meta: { heading: r.heading != null ? r.heading : null, sub: r.sub || null } }));
  };
  function demoEvents() {
    const c = MapView.getCenter(), now = Date.now(), m = (dx, dy) => [c.lat + dy / 110540, c.lon + dx / (111320 * Math.cos(c.lat * Math.PI / 180))];
    const mk = (id, type, dx, dy, ago, extra) => { const [lat, lon] = m(dx, dy); return Object.assign({ id: 'demo' + id, source: 'demo', type, lat, lon, ts: now - ago * 60e3 }, extra); };
    return [
      mk('a1', 'accident', 400, 300, 12, { text: 'Accident (démo, source A)' }),
      Object.assign(mk('a2', 'jam', 440, 330, 9, { delaySec: 840, lengthM: 4200, text: 'Ralentissement (démo, source B)' }), { source: 'tomtom' }),
      Object.assign(mk('a3', 'hazard', 460, 280, 5, { text: 'Danger (démo, source C)' }), { source: 'waze' }),
      Object.assign(mk('a4', 'accident', 420, 310, 3, {}), { source: 'user' }),
      mk('p1', 'police', -600, 200, 20, { text: 'Contrôle (démo)' }),
      mk('r1', 'roadwork', -300, -500, 60, { text: 'Travaux voie de droite (démo)', delaySec: 240 }),
      Object.assign(mk('s1', 'stopped', 100, -700, 8, { text: 'Véhicule en panne (démo)' }), { source: 'waze' }),
      Object.assign(mk('w1', 'closure', 900, 600, 30, { text: 'Bretelle fermée (démo)' }), { source: 'datex' }),
    ];
  }
  RF.fuseAll = function () {
    let all = src.collect().concat(userReports(), RF.sharedEvents ? RF.sharedEvents() : [], RF.aggregatorEvents ? RF.aggregatorEvents() : []);
    if (settings.demo) all = all.concat(demoEvents());
    const now = Date.now();
    S.fused = F.fuse(all).filter((e) => !(S.ignored[e.id] > now));
    RF.renderMap(); RF.renderAlerts(); RF.onEventsChanged && RF.onEventsChanged();
    RF.checkProximity();
  };

  /* ---------- libellés ---------- */
  RF.label = function (ev) {
    const T = F.TYPES[ev.type];
    if (settings.france && ev.type === 'police') return 'Vigilance';
    return T.label;
  };
  const SRC_NAME = { datex: 'Bison Futé (DATEX II)', here: 'HERE', community: 'Communauté', osm: 'OpenStreetMap', tomtom: 'TomTom', waze: 'Waze', custom: 'Flux perso', user: 'Signalement', meteo: 'Open-Meteo', demo: 'Démo', carburants: 'Prix carburants (gouv.fr)', ocm: 'Open Charge Map', parkingville: 'Open data ville' };
  RF.SRC_NAME = SRC_NAME;
  const confClass = (c) => (c >= 75 ? 'hi' : c >= 45 ? 'mid' : 'lo');
  RF.confClass = confClass;

  /* ---------- rendu carte ---------- */
  RF.renderMap = function () {
    if (!RF.mapReady) return;
    const dyn = [], stat = [];
    const cheapId = RF.cheapestFuelId ? RF.cheapestFuelId() : null;
    S.fused.forEach((ev) => {
      // En mode France, ne pas placer de repère sur la position exacte d'un radar ou contrôle.
      if (!F.TYPES[ev.type] || !visible[ev.type] || ev.type === 'weather' || (settings.france && ev.type === 'police')) return;
      const T = F.TYPES[ev.type], isDyn = T.dynamic;
      // confirmation croisée : un événement non confirmé n'est pas affiché (sauf son propre signalement)
      const mine = ev.sources.length === 1 && ev.sources[0] === 'user';
      if (isDyn && !mine && !Incidents.isShown(ev)) return;
      const ring = isDyn ? (ev.confidence >= 75 ? '#3ddc97' : ev.confidence >= 45 ? '#ffb020' : '#8a96b3') : '#ffffff';
      let col = TYPE_COLOR[ev.type] || '#8fa0c2';
      if (ev.type === 'fuel' && cheapId && (ev.members || [ev]).some((m) => m.id === cheapId)) col = '#2e9d5b';   // 7.2 : la moins chère à 5 km
      if (ev.type === 'charger') {
        // 7.2 : couleur selon la puissance ; rouge si la borne est signalée hors service (Open Charge Map)
        const ms = ev.members || [ev], kw = Math.max(0, ...ms.map((m) => (m.meta && m.meta.kw) || 0));
        col = ms.some((m) => m.meta && m.meta.down) ? '#e03131' : kw >= 100 ? '#c2255c' : kw >= 50 ? '#f08c00' : kw > 0 ? '#2563eb' : '#7d8aa3';
      }
      const img = MapView.pin(T.icon, col, ring);
      (isDyn ? dyn : stat).push({ id: ev.id, lat: ev.lat, lon: ev.lon, img, sort: PRIORITY[ev.type] || 0, kind: ev.type });
    });
    MapView.setEvents(dyn, stat);
  };

  /* ---------- filtres de calques ---------- */
  RF.renderFilters = function () {
    ['#filters', '#layerfilters'].forEach((sel) => {
      const box = $(sel); box.innerHTML = '';
      Object.keys(F.TYPES).forEach((t) => {
        const b = document.createElement('button'); b.className = visible[t] ? 'on' : ''; b.textContent = F.TYPES[t].icon + ' ' + (t === 'police' && settings.france ? 'Vigilance' : F.TYPES[t].label);
        b.onclick = () => { visible[t] = visible[t] ? 0 : 1; store.set('visible', visible); RF.renderFilters(); RF.renderMap(); RF.renderAlerts(); };
        box.appendChild(b);
      });
    });
  };
  $('#btn-layers').onclick = () => { $('#layersheet').classList.remove('hidden'); UI.Back.push('modal', () => $('#layersheet').classList.add('hidden')); };
  $('#closelayers').onclick = () => { $('#layersheet').classList.add('hidden'); UI.Back.drop('modal'); };

  /* ---------- liste d'alertes ----------
   * En haut : incidents récents (accidents, bouchons, dangers, fermetures nouvelles…), triés par distance.
   * En bas, repliés : chantiers et fermetures de longue durée (date de fin connue ou en place depuis plus de 24 h).
   * Pastille de l'onglet : seulement les incidents récents à moins de 20 km. */
  function alertCard(e) {
    const dyn = F.TYPES[e.type].dynamic, generalized = settings.france && e.type === 'police', d = document.createElement('div'); d.className = 'card';
    const long = Incidents.isLongTerm(e);
    const meta = generalized ? 'Secteur' : long ? fmtDist(e.d) : (dyn ? e.confidence + ' %' : fmtDist(e.d));
    const detail = generalized ? 'Signalement de vigilance routière dans ce secteur.' : `${esc(e.text || F.TYPES[e.type].label)}${e.delaySec ? ` · +${fmtDur(e.delaySec)}` : ''}${e.lengthM ? ` · ${fmtDist(e.lengthM)}` : ''}`;
    const when = long ? (e.meta && e.meta.until ? UI.untilText(e.meta.until) : (e.ts ? 'chantier ' + ageText(e.ts) : '')) : (e.ts ? ageText(e.ts) : '');
    d.innerHTML = `<div class="t"><span>${F.TYPES[e.type].icon} ${esc(RF.label(e))}</span><span class="conf ${long ? 'mid' : confClass(e.confidence)}">${meta}</span></div>
      <div class="m">${detail}</div>
      <div class="m">${!generalized && !long && dyn && e.type !== 'weather' ? fmtDist(e.d) + ' · ' : ''}${esc(when)}</div>
      <div>${e.sources.map((s2) => `<span class="badge2">${esc(SRC_NAME[s2] || s2)}</span>`).join('')}${e.members.length > 1 ? `<span class="badge2">${e.members.length} signaux fusionnés</span>` : ''}</div>`;
    d.onclick = () => {
      RF.showTab('map');
      if (generalized) { toast('Vigilance routière signalée dans ce secteur.'); return; }
      S.follow = false; RF.updateLocateBtn(); MapView.flyTo({ center: [e.lon, e.lat], zoom: 16, duration: 600 }); RF.showEventSheet && RF.showEventSheet(e);
    };
    return d;
  }
  RF.renderAlerts = function () {
    const ref = S.me || MapView.getCenter(), now = Date.now();
    const all = S.fused.filter((e) => F.TYPES[e.type] && visible[e.type] && (!F.TYPES[e.type].dynamic || e.type === 'weather' || Incidents.isShown(e, now)))
      .map((e) => Object.assign({ d: G.haversine(ref.lat, ref.lon, e.lat, e.lon) }, e)).filter((e) => e.d < 60000);
    const byDist = (a, b) => {
      const ag = settings.france && a.type === 'police', bg = settings.france && b.type === 'police';
      if (ag && bg) return 0; if (ag) return 1; if (bg) return -1;   // ne pas classer les positions protégées par proximité
      return a.d - b.d;
    };
    const recent = all.filter((e) => !Incidents.isLongTerm(e, now)).sort(byDist).slice(0, 50);
    const longTerm = all.filter((e) => Incidents.isLongTerm(e, now)).sort(byDist).slice(0, 60);
    const urgent = recent.filter((e) => F.TYPES[e.type].dynamic && e.type !== 'weather' && e.d < 20000).length;
    $('#alertcount').textContent = recent.length + longTerm.length;
    const badge = $('#tabbadge'); badge.textContent = urgent; badge.classList.toggle('hidden', !urgent);
    if (S.tab !== 'alerts') return;
    const box = $('#alertlist'); box.innerHTML = '';
    if (!recent.length) box.innerHTML = '<div class="card"><div class="m">Aucun incident récent à proximité.' + (longTerm.length ? '' : ' Vérifiez les sources dans Réglages › Sources de données.') + '</div></div>';
    recent.forEach((e) => box.appendChild(alertCard(e)));
    if (longTerm.length) {
      const det = document.createElement('details'); det.className = 'adv'; det.open = !!S.longOpen;
      det.innerHTML = `<summary>🚧 Chantiers et fermetures de longue durée (${longTerm.length})</summary>`;
      det.ontoggle = () => { S.longOpen = det.open; };
      longTerm.forEach((e) => det.appendChild(alertCard(e)));
      box.appendChild(det);
    }
    $('#alertlead').textContent = 'Incidents confirmés (1 source officielle, 2 sources ou 3 signalements), mis à jour il y a moins de 4 h. Les chantiers de longue durée sont regroupés en bas.' + (settings.france ? ' Mode France : contrôles affichés comme « vigilance ».' : '');
  };

  /* ---------- bannière + alertes de proximité (hors guidage) ---------- */
  let bannerT;
  RF.banner = function (html, bad, ms) {
    const b = $('#alertbanner'); b.innerHTML = html; b.className = bad ? 'bad' : ''; b.classList.remove('hidden');
    clearTimeout(bannerT); if (ms !== 0) bannerT = setTimeout(() => b.classList.add('hidden'), ms || 9000);
  };
  RF.hideBanner = () => { clearTimeout(bannerT); $('#alertbanner').classList.add('hidden'); };

  RF.checkProximity = function () {
    const me = S.me; if (!me || S.mode === 'nav') return;
    const rad = settings.radius || 1000, moving = me.speed > 2.2, now = Date.now();
    for (const e of S.fused) {
      if (!visible[e.type] || ['charger', 'fuel', 'parking', 'weather'].includes(e.type)) continue;
      if (!F.TYPES[e.type] || (F.TYPES[e.type].dynamic && (e.confidence < 40 || !Incidents.isShown(e, now)))) continue;
      if (Incidents.isLongTerm(e, now)) continue;          // chantiers installés : annoncés seulement s'ils sont sur l'itinéraire
      if (e.sources.length === 1 && e.sources[0] === 'user') continue;
      const d = G.haversine(me.lat, me.lon, e.lat, e.lon);
      const generalized = settings.france && ['police'].includes(e.type);
      if (d > (generalized ? Math.max(rad, 2000) : rad)) continue;
      if (moving && me.heading != null) { const diff = Math.abs(G.diff180(G.bearing(me.lat, me.lon, e.lat, e.lon) - me.heading)); if (diff > 70) continue; }
      if (S.alerted[e.id] && now - S.alerted[e.id] < 5 * 60e3) continue;
      S.alerted[e.id] = now;
      const txt = generalized
        ? 'Zone de vigilance routière à proximité.'
        : `${RF.label(e)} dans ${fmtDist(d)}${e.delaySec ? `, retard ${fmtDur(e.delaySec)}` : ''}`;
      RF.banner(`<span style="font-size:22px">${F.TYPES[e.type].icon}</span><span>${esc(txt)}</span>`, e.type === 'accident');
      Speech.beep(); Speech.speak(txt, { interrupt: false }); Speech.vibrate([200, 100, 200]);
      return;
    }
    // zones de danger : annoncées uniquement en guidage, sur l'itinéraire (voir Incidents.Announcer)
  };

  /* ---------- signalement ---------- */
  const REPORT_TYPES = [['noentry', '⛔', 'Sens interdit'], ['police', '👮', 'Contrôle / vigilance'], ['accident', '💥', 'Accident'], ['hazard', '⚠️', 'Danger chaussée'], ['hazard:roadbad', '🕳️', 'Route dégradée'], ['stopped', '🚗', 'Véhicule arrêté'], ['jam', '🚦', 'Bouchon'], ['roadwork', '🚧', 'Travaux']];
  $('#reportgrid').innerHTML = REPORT_TYPES.map(([t, e, l]) => `<button data-rt="${t}"><span>${e}</span>${l}</button>`).join('')
    // 8.5 : marqueur persistant (30 jours) ; 9.8 : aussi en roulant
    + '<button data-rt="pin" class="rt-pin"><span>📌</span><span data-i18n="Épingler (30 jours)">Épingler (30 jours)</span><small id="rt-pin-sub"></small></button>';
  $('#btn-report').onclick = () => { Speech.unlock(); $('#reportsheet').classList.remove('hidden'); UI.Back.push('modal', () => $('#reportsheet').classList.add('hidden')); };
  $('#closereport').onclick = () => { $('#reportsheet').classList.add('hidden'); UI.Back.drop('modal'); };
  /** 8.2 : mode Contraste Élevé (plein soleil). Effet immédiat, sans recharger. */
  RF.applyContrast = function () {
    const on = !!settings.highContrast;
    $('#app').classList.toggle('hc', on);
    const mt = document.querySelector('meta[name="theme-color"]');
    if (mt) { mt.dataset.base = mt.dataset.base || mt.getAttribute('content'); mt.setAttribute('content', on ? '#ffffff' : mt.dataset.base); }
  };
  RF.applyContrast();
  /** extra (8.1) : { sub: 'roadbad', lat, lon, heading } — « hazard:roadbad » = route dégradée (nid-de-poule). */
  RF.report = function (type, extra) {
    extra = extra || {};
    if (String(type).includes(':')) { const p = String(type).split(':'); type = p[0]; extra.sub = extra.sub || p[1]; }
    const c = extra.lat != null ? extra : S.me || MapView.getCenter(), ts = Date.now();
    const hd = extra.heading != null ? extra.heading : S.me && S.me.heading;
    const rec = { type, sub: extra.sub || undefined, lat: c.lat, lon: c.lon, ts, heading: hd != null && !isNaN(hd) ? Math.round(hd) : null };
    const all = store.get('reports', []); all.push(rec); store.set('reports', all);
    RF.shareQueue && RF.shareQueue(rec);                                   // 8.4 : partagé aux autres téléphones (si durable)
    RF.livePublishReport && RF.livePublishReport(rec);                     // 10.4 : et tout de suite, sur le canal direct
    RF.fuseAll(); RF.log('signalement', type);
    return ts;
  };
  RF.undoReport = function (ts) { store.set('reports', store.get('reports', []).filter((r) => r.ts !== ts)); RF.fuseAll(); };
  /** Bandeau « Annuler » pendant 3 s après un signalement. */
  RF.undoBar = (label, ts) => undoBar(label, ts);
  function undoBar(label, ts) {
    let bar = document.getElementById('undobar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'undobar'; (document.getElementById('bstack') || document.getElementById('app')).appendChild(bar); }
    bar.innerHTML = `<span>${esc(label)} : signalé</span><button class="btn small" id="undobtn">Annuler</button>`;
    // 7.5.1 : confirmation brève (3 s), au-dessus des onglets / de la barre de guidage, puis elle disparaît complètement
    RF.layout && RF.layout();
    bar.classList.remove('bye'); bar.classList.add('show'); clearTimeout(bar._t); clearTimeout(bar._t2);
    bar._t = setTimeout(() => { bar.classList.add('bye'); bar._t2 = setTimeout(() => { bar.classList.remove('show', 'bye'); }, 250); }, 3000);
    document.getElementById('undobtn').onclick = () => { RF.undoReport(ts); bar.classList.remove('show'); toast('Signalement annulé'); };
  }
  // ordre contextuel : à l'arrêt ou au pas → bouchon d'abord ; sur voie rapide → danger / véhicule arrêté d'abord
  function orderReportGrid() {
    const kmh = S.me ? S.me.speed * 3.6 : 0, grid = $('#reportgrid');
    const pb = grid.querySelector('[data-rt="pin"]'), ps = $('#rt-pin-sub');
    if (pb) {
      const pol = RF.radarPolicy ? RF.radarPolicy() : 'zones', T = (x) => (RF.t ? RF.t(x) : x);
      pb.disabled = pol === 'none'; pb.classList.toggle('off', pb.disabled);
      if (ps) ps.textContent = pol === 'none' ? T('interdit dans ce pays') : pol === 'exact' ? T('radar fixe / zone de contrôle') : T('zone de danger');
    }
    const pref = S.me && kmh < 15 ? ['jam', 'accident', 'roadwork'] : kmh > 80 ? ['hazard', 'stopped', 'accident'] : [];
    pref.slice().reverse().forEach((t) => { const b = grid.querySelector(`[data-rt="${t}"]`); if (b) grid.prepend(b); });
  }
  $('#btn-report').addEventListener('click', orderReportGrid);
  $$('#reportgrid [data-rt]').forEach((b) => (b.onclick = () => {
    if (b.dataset.rt === 'pin') { $('#reportsheet').classList.add('hidden'); UI.Back.drop('modal'); if (RF.pinMarker && RF.pinMarker()) Speech.vibrate(30); return; }
    if (b.dataset.rt === 'noentry') {                                      // 10.3 : ce passage ne sera plus jamais proposé
      $('#reportsheet').classList.add('hidden'); UI.Back.drop('modal');
      const ts = RF.markNoEntry && RF.markNoEntry(); if (!ts) return;
      undoBar(RF.t ? RF.t('Sens interdit') : 'Sens interdit', ts); Speech.vibrate(30);
      const ub = document.getElementById('undobtn'); if (ub) ub.onclick = () => { RF.undoNoEntry(ts); document.getElementById('undobar').classList.remove('show'); toast('Signalement annulé'); };
      return;
    }
    const t = b.dataset.rt, ts = RF.report(t); $('#reportsheet').classList.add('hidden'); UI.Back.drop('modal');
    if (t === 'police' && RF.markEphemeral) RF.markEphemeral(ts);          // 8.5 : signalement en direct (2 h), partagé tout de suite
    undoBar((REPORT_TYPES.find((x) => x[0] === t) || [0, 0, 'Événement'])[2], ts); Speech.vibrate(30);
    Speech.speak('Signalement enregistré', { interrupt: false });
  }));
  /** « Plus là » : masque une alerte pendant 2 h sur cet appareil. */
  RF.ignoreEvent = function (id) { S.ignored[id] = Date.now() + 2 * 3600e3; store.set('ignored', S.ignored); RF.fuseAll(); };

  /* ---------- vitesse limite (OpenStreetMap) ---------- */
  let limLoading = false, limLast = 0;
  RF.updateLimit = function (kmh) {
    const me = S.me; if (!me) return;
    if ((kmh >= 8 || S.mode === 'nav') && S.limits.needs(me.lat, me.lon) && !limLoading && Date.now() - limLast > 20000) {
      limLoading = true; limLast = Date.now();
      Sources.overpass(Limits.overpassQuery(me.lat, me.lon, 1500)).then((j) => S.limits.load(Limits.parseWays(j), me.lat, me.lon, 1500)).catch(() => {}).finally(() => { limLoading = false; });
    }
    if (RF.isWalking && RF.isWalking()) {           // à pied : ni panneau de limitation ni alerte de vitesse
      S.curLimit = null; $('#limit').classList.add('hidden'); $('#speedbubble').classList.remove('over'); return;
    }
    const lim = S.limits.at(me.lat, me.lon, me.heading);
    S.curLimit = lim;
    // brume de tunnel (OSM tunnel=yes)
    const inTunnel = S.limits.tunnelAt(me.lat, me.lon, me.heading);
    if (inTunnel !== !!S.inTunnel) { S.inTunnel = inTunnel; $('#app').classList.toggle('in-tunnel', inTunnel); MapView.setTunnel(inTunnel); RF.log('tunnel', inTunnel ? 'entrée' : 'sortie'); }
    const el = $('#limit'); el.classList.toggle('hidden', !lim); if (lim) $('#limitv').textContent = lim;
    // bulle rouge dès +5 km/h ; alerte sonore et vocale au-delà de +10 km/h, au plus une fois toutes les 2 min
    $('#speedbubble').classList.toggle('over', !!(lim && kmh > lim + 4));
    if (lim && kmh > lim + 10 && Date.now() - (RF._lastOver || 0) > 120000) {
      RF._lastOver = Date.now(); Speech.beep(660, 0.3);
      Speech.speak('Attention, vous dépassez la limitation de vitesse.', { interrupt: false });
    }
  };

  /* ---------- démarrage ---------- */
  /* ---------- petite fenêtre (image dans l'image Android, vue pop-up Samsung, écran partagé) ---------- */
  RF.setPip = (on) => { try { if (window.AndroidTTS && window.AndroidTTS.pip) window.AndroidTTS.pip(!!on); } catch (e) { /* coque ancienne */ } };
  /** Petite fenêtre en quittant l'appli : toujours (par défaut) ou seulement pendant un guidage. */
  RF.syncPip = () => RF.setPip(settings.pip !== false && (!!S.nav || (settings.pipMode || 'always') === 'always'));
  setTimeout(() => RF.syncPip(), 1500);
  let miniPrev = null;
  function checkMini() {
    const mini = RF._miniForce != null ? RF._miniForce : (window.innerWidth < 500 && window.innerHeight < 500 || window.innerHeight < 300 || window.innerWidth < 300);   // (_miniForce : tests)
    if (mini === miniPrev) return;
    miniPrev = mini; $('#app').classList.toggle('mini', mini);
    RF.log('fenêtre', mini ? `petite fenêtre ${window.innerWidth}×${window.innerHeight}` : 'plein écran');
    if (RF.mapReady) setTimeout(() => MapView.resize(), 50);
  }
  window.addEventListener('resize', checkMini); checkMini();
  setInterval(checkMini, 1000);            // filet de sécurité : certains passages en image dans l'image n'émettent pas « resize »

  hydrateIcons(document);
  RF.renderFilters();
  RF.recomputeZones();
  MapView.opts3d.relief = settings.relief !== false;
  if (window.Car3D) Car3D.color = settings.carColor || '#2f7cf6';
  MapView.startFpsGuard((what) => RF.log('rendu', ({ relief: 'relief 3D coupé', buildings: 'bâtiments 3D coupés', car3d: 'véhicule 3D remplacé par le curseur' })[what] + ' (économie d’énergie)'));
  if (window.Perf) {
    Perf.onLevel.push((l, why) => {
      RF.log('économie', `niveau ${Perf.LEVELS[l].name} : ${Perf.LEVELS[l].fps} i/s, définition ×${Perf.LEVELS[l].dpr} (${why})`);
      if (l > 0) UI.toast('🌡️ Le téléphone peine : affichage allégé pour qu’il refroidisse', 3500);
    });
  }
})();
