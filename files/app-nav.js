/* RoadFusion Pulse — mode conduite : guidage pas à pas, caméra, reroutage, alertes sur la route, simulation */
(function () {
  'use strict';
  const { $, $$, esc, hydrateIcons, fmtDist, fmtDur, fmtClock, toast, dialog, Back, Speech } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo, F = Fusion;
  let wakeLock = null, simTimer = 0;

  const volIcon = () => {
    const b = $('#nav-mute'), on = Speech.on;
    b.innerHTML = UI.icon(on ? 'volume' : 'volumeoff', 24); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  };

  RF.startNav = function () {
    const r = S.routes[S.routeIdx]; if (!r || !S.dest) return;
    if (!S.me && !settings.sim) { toast('Position GPS en attente… Réessayez dans un instant ou activez la simulation dans Réglages.', 4200); return; }
    const route = r;
    S.nav = { route, walk: !!S.walking, session: new Nav.Session(route, { walk: !!S.walking }), passedStops: 0, announced: {}, overview: false, rerouting: false, arrived: false, lastDraw: 0, lastAlong: -1, cache: {}, stats: { t0: Date.now() }, announcer: new Incidents.Announcer(), zoneIndex: [], live: null };
    S.nav.zoneIndex = Zones.indexRoute(route.path, RF.zones);
    RF.src.pickDatex && RF.src.pickDatex();
    RF.copilot && RF.copilot.start(route);
    RF.radarStart && RF.radarStart(route);
    try { RF.onNavStart7 && RF.onNavStart7(route); } catch (e) { RF.log('7.0', 'départ : ' + (e.message || e)); }
    try { window.AndroidNav && window.AndroidNav.setActive(true); } catch (e) { /* coque sans service */ }
    applyView(); RF.applyWalkUI && RF.applyWalkUI();
    RF.syncPip();
    RF.immersive(true);
    S.session = S.nav.session; S.eventIndex = route.index || Nav.indexEvents(route.path, S.fused);
    if (Back.has('preview')) Back.drop('preview');
    Back.push('nav', navBack);
    RF.setMode('nav');
    RF.hideSheet(); RF.hideBanner();
    MapView.setAlts([]);
    $('#hud').classList.remove('hidden'); $('#navbar').classList.remove('hidden'); $('#speedcluster').classList.remove('hidden');
    $('#pilltext').textContent = S.dest.name;
    volIcon(); $('#nav-overview').classList.remove('on'); $('#hud').classList.remove('reroute');
    S.follow = true; RF.updateLocateBtn(); RF.layout();
    acquireWakeLock();
    Nav.setLang(route.lang || 'fr-FR');                                   // 8.3 : phrases de guidage dans la langue des consignes
    setTimeout(() => { try { RF.tripAlerts && RF.tripAlerts(); } catch (e) { /* ignoré */ } }, 9000);   // 12.5.6 : grève ou manifestation là où l'on va
    Speech.speak(S.nav.session.startSpeech(), { localized: RF.navLocalized && RF.navLocalized(), fr: S.nav.session.startSpeechFr(), guide: true });
    if (settings.sim) { startSim(route); }
    else {
      const sn = G.snap(route.path, S.me.lat, S.me.lon);
      MapView.setMe({ lat: S.me.lat, lon: S.me.lon, heading: S.me.heading != null ? S.me.heading : sn.bearing, moving: true, snap: true });
      cameraTo(S.me.lat, S.me.lon, S.me.heading != null ? S.me.heading : sn.bearing, 17, true);
      RF.navUpdate(S.me);
    }
    drawRemaining(0, true);
  };

  /** Écran toujours allumé pendant le guidage (Wake Lock), réacquis au retour au premier plan. */
  async function acquireWakeLock() {
    try {
      if (!navigator.wakeLock || !S.nav) return;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener && wakeLock.addEventListener('release', () => { wakeLock = null; });
      RF.log('écran', 'wake lock actif');
    } catch (e) { RF.log('écran', 'wake lock refusé : ' + (e.message || e.name) + ' (l’APK garde de toute façon l’écran allumé)'); }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.nav && !wakeLock) acquireWakeLock(); });
  /** Plein écran immersif : l'APK masque déjà les barres système ; dans un navigateur, on demande le plein écran. */
  RF.immersive = function (on) {
    try {
      if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    } catch (e) { /* non pris en charge */ }
  };

  function navBack() {
    // le bouton Retour du téléphone : on demande confirmation, l'entrée d'historique a déjà été consommée
    dialog({ title: 'Arrêter la navigation ?', buttons: [{ label: 'Continuer', value: false, kind: 'primary' }, { label: 'Arrêter', value: true, kind: 'danger' }] })
      .then((stop) => { if (!S.nav) return; if (stop) RF.stopNav({ popped: true }); else Back.push('nav', navBack); });
  }

  RF.stopNav = function (opts) {
    try { RF.onNavEnd6 && RF.onNavEnd6(opts || {}); } catch (e) { /* ignoré */ }
    try { RF.guide7Stop && RF.guide7Stop(); RF.onNavEnd7 && RF.onNavEnd7(opts || {}, S.nav); } catch (e) { RF.log('7.0', 'fin de trajet : ' + (e.message || e)); }
    opts = opts || {};
    if (!S.nav) return;
    const wasSim = S.simActive;
    clearInterval(simTimer); simTimer = 0; S.simActive = false;
    try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignoré */ } wakeLock = null;
    if (!opts.popped && Back.has('nav')) Back.drop('nav');
    const dest = S.dest, N = S.nav;
    S.nav = null; S.session = null; S.eventIndex = []; S.routes = []; S.dest = null; S.stops = []; S.evPlan = null; S.evAdded = false;
    Speech.cancel(); MapView.setManeuver(null); MapView.setLane(null); RF.copilot && RF.copilot.stop(); MapView.setCar3D(false); RF.syncPip(); RF.radarStop && RF.radarStop();
    try { window.AndroidNav && window.AndroidNav.setActive(false); window.AndroidCar && window.AndroidCar.ended(); } catch (e) { /* ignoré */ }
    $('#hud').classList.add('hidden'); $('#navbar').classList.add('hidden'); $('#hud-then').classList.add('hidden'); $('#alertbanner').classList.add('hidden');
    MapView.setRoute(null); MapView.setAlts([]); MapView.setIncidents([]); MapView.setDest([]);
    $('#pilltext').textContent = 'Où allez-vous ?'; $('#searchpill').classList.remove('has-dest');
    RF.setMode('explore'); S.follow = true; RF.updateLocateBtn();
    const c = S.me || MapView.getCenter();
    MapView.easeTo({ center: [c.lon, c.lat], pitch: 0, bearing: 0, zoom: Math.min(MapView.getZoom(), 15.5), duration: 800, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    if (S.me) MapView.setMe({ lat: S.me.lat, lon: S.me.lon, heading: S.me.heading, moving: false, snap: true });
    if (wasSim) { S.me = null; if (RF.lastReal) RF.handleFix(Object.assign({}, RF.lastReal, { ts: Date.now() })); }   // retour à la vraie position
    if (opts.arrived && dest) arrivalCard(dest, N);
    RF.layout();
  };

  function arrivalCard(dest, N) {
    if (RF.renderTripCard && RF.renderTripCard(dest, N, true)) return;   // 7.0 : résumé de trajet complet
    RF.showPlace(dest, { noFly: true });
    const mins = Math.max(1, Math.round((Date.now() - N.stats.t0) / 60000)), km = N.route.dist / 1000;
    RF.showSheet(`<div class="grab"></div><div class="sheet-title">🏁 Vous êtes arrivé</div><div class="sheet-sub">${esc(dest.name)}${dest.sub ? ' · ' + esc(dest.sub) : ''}</div>
      <div class="sheet-sub" style="margin-top:6px">${fmtDist(N.route.dist)} parcourus${settings.sim ? ' (simulation)' : ' en ' + fmtDur(mins * 60)}</div>
      <div class="sheet-actions"><button class="btn" id="ar-park">🅿️ Parkings proches</button><button class="btn primary" id="ar-ok">Terminer</button></div>`);
    $('#ar-ok').onclick = () => RF.closePlace();
    $('#ar-park').onclick = () => { RF.closePlace(); RF.showCategory('parking'); };
  }

  $('#nav-stop').onclick = async () => {
    const stop = await dialog({ title: 'Arrêter la navigation ?', buttons: [{ label: 'Continuer', value: false, kind: 'primary' }, { label: 'Arrêter', value: true, kind: 'danger' }] });
    if (stop) RF.stopNav();
  };
  $('#nav-view').onclick = () => RF.setNavView(is3D() ? '2d' : '3d');
  $('#nav-mute').onclick = () => {
    const on = Speech.toggle();
    volIcon(); toast(on ? 'Voix activée' : 'Voix coupée');
    if (on) Speech.speak(RF.t ? RF.t('Voix activée.') : 'Voix activée.', { localized: true, fr: 'Voix activée.' });
  };
  $('#nav-overview').onclick = () => {
    const N = S.nav; if (!N) return;
    N.overview = !N.overview; $('#nav-overview').classList.toggle('on', N.overview);
    if (N.overview) {
      S.follow = false; RF.updateLocateBtn();
      const along = N.st ? N.st.along : 0;
      const pts = G.slice(N.route.path, along, N.route.path.length);
      MapView.fitBounds(G.bbox(pts.concat(S.me ? [[S.me.lat, S.me.lon]] : [])), { padding: { top: 150, bottom: 170, left: 40, right: 40 }, pitch: 0, bearing: 0 });
    } else { S.follow = true; RF.updateLocateBtn(); if (S.me) cameraTo(S.me.lat, S.me.lon, S.me.heading, 16.5, true); }
  };
  // le bouton « me centrer » reprend le suivi en navigation
  $('#btn-locate').addEventListener('click', () => { if (S.nav) { S.nav.overview = false; $('#nav-overview').classList.remove('on'); if (S.me) cameraTo(S.me.lat, S.me.lon, S.me.heading, 16.5, true); } });

  /* ---------- caméra ---------- */
  /** Vue de guidage : « 2d » (classique, plate, la plus stable) ou « 3d » (60°, relief, bâtiments, véhicule 3D). */
  const is3D = () => settings.navView === '3d';
  const pitchFor = () => (is3D() && !(S.nav && (S.nav.walk || S.nav.lastMeters)) ? 60 : 0);
  RF.applyNavView = () => applyView();
  function applyView() {
    const v3 = is3D();
    const walk = !!(S.nav && S.nav.walk) || !!S.walking;
    const eco = window.Perf ? Perf.effLevel() : 0;                  // 7.1 : économie d'énergie → 3D allégée
    MapView.setCar3D(v3 && !walk && settings.car3d !== false && eco < 2);
    // relief du terrain (MNT) : le plus gourmand → seulement en « Fluidité maximale » ; bâtiments 3D jusqu'au niveau normal
    MapView.setRelief(v3 && settings.relief !== false && eco < 0); MapView.setBuildings(v3 && settings.relief !== false && eco < 1);
    const b = $('#nav-view'); if (b) { b.innerHTML = `<b>${v3 ? '3D' : '2D'}</b>`; b.classList.toggle('on', v3); b.setAttribute('aria-pressed', v3 ? 'true' : 'false'); }
  }
  RF.setNavView = function (v) {
    settings.navView = v === '3d' ? '3d' : '2d'; RF.saveSettings();
    if (!S.nav) return;
    applyView();
    const me = S.me, st = S.nav.st;
    if (me && st) { const onRoad = st.onRoute && st.snap.dist < 40; cameraTo(onRoad ? st.snap.lat : me.lat, onRoad ? st.snap.lon : me.lon, onRoad ? st.snap.bearing : me.heading, zoomFor(st.speed * 3.6, st.distToStep), true); }
    toast(is3D() ? 'Vue 3D' : 'Vue 2D');
  };
  let lastKmh = 0, curvePenalty = 0;
  /** 11.5 : quand la fenêtre de manœuvre est affichée, la flèche remonte au-dessus d'elle (elle la cachait). */
  function turnpopPad(H) {
    const tp = document.getElementById('turnpop');
    if (!tp || !tp.classList.contains('show') || (MapView.map && MapView.map.getContainer().classList.contains('radar'))) return 0;
    const r = tp.getBoundingClientRect(); if (!r.height) return 0;
    return Math.round(Math.min(H * 0.5, Math.max(0, H - r.top + 36)));
  }
  RF.turnpopPad = turnpopPad;
  function cameraTo(lat, lon, heading, zoom, instant) {
    const H = window.innerHeight;
    const o = { center: [lon, lat], zoom: Math.max(zoom >= 15.6 ? 15.6 : zoom, zoom - curvePenalty), pitch: pitchFor(lastKmh), bearing: heading != null && !isNaN(heading) ? heading : MapView.getBearing(), padding: { top: Math.round(H * 0.34), bottom: turnpopPad(H), left: 0, right: 0 }, duration: instant ? 500 : 650, easing: (t) => t };
    navCam = { zoom: o.zoom, pitch: o.pitch, padding: o.padding, headingUp: heading != null && !isNaN(heading) };
    // 11.6 : en roulant, la caméra suit le curseur image par image (MapView._camStep) — pas d'animation saccadée de 650 ms par seconde
    if (instant || !MapView.meMoving || !MapView.meMoving() || !MapView.camFollow) MapView.easeTo(o);
  }
  let navCam = null;
  /** 11.6 : cible de la caméra « carte en mouvement », lue à chaque image par MapView (null = caméra libre). */
  function camTarget() {
    if (!S.follow || !S.me || (S.me.speed || 0) < 0.55) return null;     // 7.4 : à l'arrêt, la carte ne bouge pas
    const H = window.innerHeight, radar = RF.radarActive && RF.radarActive();
    let t = null;
    if (S.mode === 'nav' && S.nav && !S.nav.overview && navCam) t = Object.assign({}, navCam, { padding: { top: Math.round(H * 0.34), bottom: turnpopPad(H) } });
    else if (S.mode === 'explore') {
      const kmh = (S.me.speed || 0) * 3.6;
      // conduite libre (sans itinéraire) : dès 8 km/h, carte dans le sens de la marche, véhicule dans le tiers bas, zoom selon la vitesse
      if (kmh >= 8 && settings.driveCam !== false) t = { zoom: zoomFor(kmh, null), pitch: is3D() ? 55 : 0, headingUp: true, padding: { top: Math.round(H * 0.3), bottom: 0 } };
      else t = {};            // à pied / très lent / à l'arrêt : la carte suit sans tourner ni changer de cadrage
    }
    if (t && radar) t = Object.assign({}, t, { padding: { top: 0, bottom: 0 }, pitch: 0, zoom: Math.min(t.zoom != null ? t.zoom : 15, 15.2) - 0.8 });
    return t;
  }
  RF.camTarget = camTarget;
  MapView.camFollow = camTarget;
  const zoomFor = (kmh, dStep) => {
    // 9.5 : vue plus rapprochée (on voit sa chaussée et son côté) ; jamais en dessous de 15,6 même sur autoroute
    let z = kmh < 15 ? 17.8 : kmh < 40 ? 17.4 : kmh < 70 ? 16.9 : kmh < 100 ? 16.4 : 16.0;
    if (dStep != null && dStep < 220 && kmh < 70) z += 0.5;
    if (S.nav && S.nav.lastMeters) return 18;   // derniers mètres : vue piétonne
    if (S.nav && S.nav.walk) return dStep != null && dStep < 60 ? 18.3 : 17.8;   // à pied : vue rapprochée, comme un plan de ville
    return is3D() ? Math.min(18.6, z + 0.5) : z;          // 3D : un demi-cran de plus pour voir les voies
  };

  /* ---------- tracé restant ---------- */
  function drawRemaining(along, force) {
    const N = S.nav; if (!N) return;
    const now = Date.now();
    // 7.1 : le tracé restant n'est réécrit que toutes les 3 s ou tous les 80 m (avant : 1,2 s / 20 m) — la partie parcourue
    // reste sous le curseur entre deux mises à jour ; chaque réécriture relance le découpage en tuiles (processeur)
    if (!force && now - N.lastDraw < 3000 && Math.abs(along - N.lastAlong) < 80) return;
    if (!force && Math.abs(along - N.lastAlong) < 25) return;
    N.lastDraw = now; N.lastAlong = along;
    const path = N.route.path, near = G.slice(path, along, Math.min(path.length, along + 3500));
    const tail = path.length > along + 3500 ? RF.simplify(G.slice(path, along + 3500, path.length), path.length > 100000 ? 40 : 12) : [];
    MapView.setRoute(near.concat(tail));
    const segs = Nav.incidentSegments(path, S.eventIndex).filter((s) => s.to > along).map((s) => ({ sev: s.sev, pts: G.slice(path, Math.max(s.from, along), s.to) }));
    MapView.setIncidents(segs);
  }
  RF.navEventsChanged = function () {
    const N = S.nav; if (!N) return;
    N.route.index = S.eventIndex = Nav.indexEvents(N.route.path, S.fused);
    drawRemaining(N.st ? N.st.along : 0, true);
  };

  /* ---------- mise à jour à chaque position ---------- */
  let hudKey = '';
  RF.navUpdate = function (me) {
    const N = S.nav; if (!N || !me) return;
    const st = N.st = N.session.update({ lat: me.lat, lon: me.lon, speed: me.speed, heading: me.heading, acc: me.acc, ts: me.ts });
    const kmh = Math.round((st.speed || 0) * 3.6);

    // position affichée : recalée sur la route quand on y est
    const onRoad = st.onRoute && st.snap.dist < (N.walk || N.lastMeters ? 12 : Math.min(60, Math.max(40, (me.acc || 0) * 1.2)));   // à pied : on montre la vraie position (jardin, place, raccourci)   // GPS imprécis : on se recale plus franchement sur la route
    let dispLat = onRoad ? st.snap.lat : me.lat, dispLon = onRoad ? st.snap.lon : me.lon;
    // 9.5 : sur la route, le curseur est posé du côté droit de la chaussée, comme le tracé (on roule à droite)
    if (onRoad && !N.walk && st.speed > 1) { const p = G.destination(dispLat, dispLon, (st.snap.bearing + 90) % 360, window.RF_SIDE_M || 2); if (p) { dispLat = p.lat; dispLon = p.lon; } }
    const hd = st.speed > 1.5 ? (onRoad ? st.snap.bearing : me.heading) : (me.heading != null ? me.heading : st.snap.bearing);
    MapView.setMe({ lat: dispLat, lon: dispLon, heading: hd, moving: st.speed > 1.2 });

    st.speech.forEach((t, i) => Speech.speak(t, { interrupt: false, localized: RF.navLocalized && RF.navLocalized(), fr: st.speechFr && st.speechFr[i], guide: true }));
    if (st.waypoint) N.passedStops = Math.min(S.stops.length, N.passedStops + 1);

    // bandeau supérieur
    const step = st.step;
    const key = [st.idx, Math.round(st.distToStep / 10), st.off ? 1 : 0, N.rerouting ? 1 : 0, st.then && st.then.kind, Math.round((st.thenGap || 0) / 50)].join('|');
    if (key !== hudKey) {
      hudKey = key;
      $('#hud-icon').innerHTML = UI.maneuverSvg(step, 60);
      $('#hud-dist').textContent = step.kind === 'arrive' && st.distToStep < 25 ? 'Arrivée' : fmtDist(st.distToStep);
      $('#hud-street').textContent = N.rerouting ? 'Recalcul de l’itinéraire…' : (step.text || step.name || '');
      const th = $('#hud-then');
      if (st.then && st.then.kind !== 'arrive' && st.thenGap != null && st.thenGap < 600 && st.distToStep < 800) { th.innerHTML = `Puis ${UI.maneuverSvg(st.then, 24)} <span>dans ${fmtDist(st.thenGap)}</span>`; th.classList.remove('hidden'); }
      else th.classList.add('hidden');
    }

    // barre du bas : arrivée / durée / distance (retards des incidents inclus)
    const delay = Nav.delayAhead(S.eventIndex, st.along, 45), dur = st.remDur + delay;
    // 10.2 : « Arrivée 15:32 · 7 min » puis « Il est 15:25 · 4,5 km » (heure actuelle réécrite seulement quand la minute change)
    const tt = (x) => (RF.t ? RF.t(x) : x), now = new Date(), nowS = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const arrH = `<i class="lbl">${tt('Arrivée')}</i>${fmtClock(dur)}`;
    if (etaHtml !== arrH) { etaHtml = arrH; $('#nav-arrival').innerHTML = arrH; }
    const subT = `${fmtDur(dur)} · ${fmtDist(st.remDist)}${delay >= 60 ? ` · +${Math.round(delay / 60)} min` : ''}`;
    const nowT = `${tt('Il est')} ${nowS}`;
    if (etaNow !== nowT) { etaNow = nowT; const n = $('#nav-now'); if (n) n.textContent = nowT; }
    if (etaSub !== subT) { etaSub = subT; $('#nav-sub').textContent = subT; }

    drawRemaining(st.along, false);
    drawManeuver(st);
    if (!N.walk) updateLanes(st, kmh);
    if (!N.walk) { RF.renderZones(st.along); navAlerts(st, kmh); }
    lastKmh = kmh;
    // anticipation des virages : à vitesse élevée, on dézoome un peu avant une courbe marquée
    const look = Math.max(250, (st.speed || 0) * 12);
    const turn = Math.abs(G.turnAngleAt(N.route.path, Math.min(N.route.path.length, st.along + look * 0.6), look * 0.5) || 0);
    curvePenalty = kmh > 70 && turn > 35 ? 0.4 : kmh > 50 && turn > 60 ? 0.3 : 0;
    if (!N.walk) { RF.copilot && RF.copilot.tick(st, me); RF.radarTick && RF.radarTick(st, kmh, me); }
    RF.modeNavTick && RF.modeNavTick(st, me);
    RF.guide7Tick && RF.guide7Tick(st, me);
    RF.nav95Tick && RF.nav95Tick(st, me, kmh);
    RF.extrasTick && RF.extrasTick(me, st);
    RF.features6Tick && RF.features6Tick(me, st);

    // caméra
    if (!S.follow && !N.overview && RF.lastInteract && Date.now() - RF.lastInteract > 12000) { S.follow = true; RF.updateLocateBtn(); }
    // 7.4 : véhicule arrêté (< 2 km/h, < 3 m) et cap inchangé → la carte ne bouge pas (aucun rendu)
    const camStill = kmh < 2 && N.camLast && G.haversine(N.camLast.lat, N.camLast.lon, dispLat, dispLon) < 3 && Math.abs(G.diff180((hd || 0) - (N.camLast.hd || 0))) < 8;
    if (S.follow && !N.overview && !camStill) { cameraTo(dispLat, dispLon, hd, zoomFor(kmh, st.distToStep)); N.camLast = { lat: dispLat, lon: dispLon, hd }; }

    if (st.rerouteNeeded && !N.rerouting) reroute(me, st);
    if (st.arrived && !N.arrived) {
      N.arrived = true; Speech.speak(RF.t ? RF.t('Vous êtes arrivé à destination.') : 'Vous êtes arrivé à destination.', { localized: !!RF.t, fr: 'Vous êtes arrivé à destination.' });
      // 7.0 : si l'entrée du lieu est encore à quelques dizaines de mètres, le compas des derniers mètres prend le relais
      if (!(RF.lastMetersStart && RF.lastMetersStart(N))) setTimeout(() => { if (S.nav === N) RF.stopNav({ arrived: true }); }, 900);
    }
  };

  /** Fenêtre « voies » (à la manière des navigateurs embarqués) : nombre de voies, flèches au sol, voie(s) à prendre.
   *  Visible dans les 800 m avant la manœuvre ; annonce vocale une fois (« Sur 3 voies, prenez la voie de droite »). */
  let laneKey = '';
  let etaHtml = '', etaSub = '', etaNow = '';                                        // 10.2 : réécrits seulement s'ils changent
  function updateLanes(st, kmh) {
    const N = S.nav, step = st.step, pop = $('#lanepop');
    const hide = () => { if (laneKey) { laneKey = ''; pop.classList.add('hidden'); $('#app').classList.remove('lanes-on'); } };
    if (settings.lanesOn === false || !step || ['arrive', 'depart', 'waypoint'].includes(step.kind) || st.off || st.distToStep > 800 || st.distToStep < 8) return hide();
    N.laneCache = N.laneCache || {}; N.laneSaid = N.laneSaid || {};
    let L = N.laneCache[st.idx];
    if (L === undefined) {
      let raw = step.lanes && step.lanes.length > 1 ? step.lanes : null;
      if (!raw) { const p = G.pointAt(N.route.path, Math.max(0, step.along - 45)); raw = S.limits.lanesAt(p.lat, p.lon, p.bearing); }
      L = raw ? Lanes.recommend(raw, step) : null;
      if (L || st.distToStep < 450) N.laneCache[st.idx] = L;       // sinon : nouvel essai quand les données OSM arrivent
    }
    if (!L || L.length < 2) return hide();
    const ph = Lanes.phrase(L);
    const which = ph ? ph.replace(/^Sur \d+ voies, prenez /, '').replace(/\.$/, '') : 'toutes les voies conviennent';
    const key = st.idx + '|' + Math.round(st.distToStep / 10);
    if (key !== laneKey) {
      laneKey = key;
      const sortie = step.exitRef ? `<span class="lp-exit">Sortie ${esc(step.exitRef)}</span>` : '';
      pop.innerHTML = `<div class="lp-head"><b>${L.length} voies</b><span>${esc(which.charAt(0).toUpperCase() + which.slice(1))}</span></div>`
        + `<div class="lp-lanes">${Lanes.html(L, step)}</div>`
        + `<div class="lp-foot">${sortie}${step.toward ? `<span>→ ${esc(step.toward)}</span>` : ''}<span class="lp-d">${fmtDist(st.distToStep)}</span>${L.some((l) => l.guess) ? '<span class="lp-guess">estimé</span>' : ''}</div>`;
      if (pop.classList.contains('hidden')) RF.log('voies', `${L.length} voies — ${which}`);
      pop.classList.remove('hidden'); $('#app').classList.add('lanes-on');
    }
    if (ph && !N.laneSaid[st.idx] && st.distToStep <= Math.max(450, kmh / 3.6 * 22) && st.distToStep > 60) {
      N.laneSaid[st.idx] = true; Speech.speak(ph, { interrupt: false });
    }
  }

  /** Flèche blanche posée sur la route à l'approche d'une manœuvre (< 400 m). */
  function drawManeuver(st) {
    const step = st.step;
    if (!step || step.kind === 'arrive' || st.distToStep > 400 || st.off) { MapView.setManeuver(null); MapView.setLane(null); return; }
    const path = S.nav.route.path;
    // voie conseillée : côté du virage (droite > 15°, gauche < −15°) sur les 250 m qui précèdent
    const side = step.kind === 'roundabout' ? 1 : (step.angle || 0) > 15 ? 1 : (step.angle || 0) < -15 ? -1 : 0;
    MapView.setLane(side ? G.slice(path, Math.max(0, step.along - 250), Math.max(0, step.along - 30)) : null, side);
    MapView.setManeuver(G.slice(path, Math.max(0, step.along - 35), Math.min(path.length, step.along + 28)));
  }

  /** Incidents confirmés et zones de danger de l'itinéraire : annonce anticipée, une fois, avec compte à rebours visuel. */
  function navAlerts(st, kmh) {
    const N = S.nav;
    // compte à rebours de l'alerte en cours
    if (N.live) {
      const d = N.live.at - st.along;
      if (d < -30) { N.live = null; RF.hideBanner(); }
      else if (N.live.kind === 'event') $('#alertbanner span:last-child') && ($('#alertbanner span:last-child').textContent = Incidents.visual(N.live.ev, d, N.live.rel));
      else if (d > 0) $('#alertbanner span:last-child') && ($('#alertbanner span:last-child').textContent = 'Zone de danger dans ' + fmtDist(d));
    }
    const out = N.announcer.step(S.eventIndex, N.zoneIndex, st.along, { kmh, now: Date.now(), onRoute: !!st.onRoute });
    if (!out.length) return;
    const a = out[0];
    const icon = a.kind === 'zone' ? '⚠️' : (F.TYPES[a.ev.type] || {}).icon || '⚠️';
    const bad = a.kind === 'event' && !a.other && ['accident', 'closure'].includes(a.ev.type);   // 7.6 : l'autre sens n'est pas en rouge
    RF.banner(`<span style="font-size:24px">${icon}</span><span>${esc(a.visual)}</span>`, bad, 0);
    N.live = { kind: a.kind, ev: a.ev, rel: a.rel, at: st.along + a.d };
    if (!a.other) Speech.beep(a.kind === 'zone' ? 740 : 880); Speech.speak(a.text, { interrupt: false }); if (!a.other) Speech.vibrate(a.kind === 'zone' ? 60 : [120, 80, 120]);
    RF.log('annonce', a.text);
  }
  RF.navZonesChanged = function () { const N = S.nav; if (N) { N.zoneIndex = Zones.indexRoute(N.route.path, RF.zones); RF.renderZones(); } };

  async function reroute(me, st) {
    const N = S.nav; if (!N) return;
    N.rerouting = true; N.session.markRerouteRequested(Date.now()); hudKey = '';
    $('#hud').classList.add('reroute'); $('#hud-street').textContent = 'Recalcul de l’itinéraire…';
    Speech.speak(RF.t ? RF.t('Recalcul de l’itinéraire.') : 'Recalcul de l’itinéraire.', { localized: !!RF.t, fr: 'Recalcul de l’itinéraire.' });
    try {
      const res = await Router.getRoutes({ from: { lat: me.lat, lon: me.lon, heading: me.heading, speed: me.speed }, to: { lat: S.dest.lat, lon: S.dest.lon }, via: S.stops.slice(N.passedStops).map((s) => ({ lat: s.lat, lon: s.lon })), avoid: S.avoid, alternatives: false, costing: S.walking ? 'pedestrian' : 'auto' });
      if (S.nav !== N) return;
      const r = res.routes[0];
      r.index = Nav.indexEvents(r.path, S.fused);
      Nav.setLang(r.lang || 'fr-FR');
      N.route = r; N.session = S.session = new Nav.Session(r, { walk: !!S.walking }); N.walk = !!S.walking; N.session.markRerouteRequested(Date.now());
      N.announced = {}; N.lastAlong = -1; S.eventIndex = r.index; S.routes = [r]; S.routeIdx = 0;
      N.zoneIndex = Zones.indexRoute(r.path, RF.zones); N.live = null; RF.radarStart && RF.radarStart(r); RF.src.pickDatex && RF.src.pickDatex();
      drawRemaining(0, true);
      const first = r.steps[Math.min(1, r.steps.length - 1)];
      const nv = RF.t ? RF.t('Nouvel itinéraire.') : 'Nouvel itinéraire.', loc = RF.navLocalized ? RF.navLocalized(r) : false;
      if (first && first.kind !== 'arrive') Speech.speak(loc ? `${nv} ${first.spoken || first.text}` : `Nouvel itinéraire. ${first.spoken || first.text}.`, { interrupt: false, localized: loc, fr: first.spokenFr != null ? `Nouvel itinéraire. ${first.spokenFr}.` : null });
      else Speech.speak(nv, { interrupt: false, localized: !!RF.t, fr: 'Nouvel itinéraire.' });
    } catch (e) {
      toast('Recalcul impossible pour le moment (' + (e.message || e) + ')', 3500);
    } finally { if (S.nav === N) { N.rerouting = false; $('#hud').classList.remove('reroute'); hudKey = ''; } }
  }

  RF.rerouteNow = function () { const N = S.nav; if (N && S.me && !N.rerouting) return reroute(S.me, N.st); };
  /** Étape ajoutée par la voix en cours de route : on l'insère avant l'arrivée puis on recalcule. */
  RF.addStopDuringNav = async function (p) { S.stops.push(p); RF.drawDest(); await RF.rerouteNow(); };

  /* ---------- simulation de conduite ---------- */
  function startSim(route) {
    S.simActive = true;
    let along = 0; const speedMs = RF.simSpeed || 20; let prev = null;
    const tick = () => {
      const N = S.nav; if (!N) { clearInterval(simTimer); return; }
      along = Math.min(route.path.length, along + speedMs);
      const p = G.pointAt(route.path, along);
      RF.handleFix({ lat: p.lat, lon: p.lon, speed: speedMs, heading: p.bearing, acc: 5, ts: Date.now() });
      prev = p;
      if (along >= route.path.length) clearInterval(simTimer);
    };
    const p0 = G.pointAt(route.path, 0);
    S.hasFix = true;
    RF.handleFix({ lat: p0.lat, lon: p0.lon, speed: speedMs, heading: p0.bearing, acc: 5, ts: Date.now() });
    MapView.setMe({ lat: p0.lat, lon: p0.lon, heading: p0.bearing, moving: true, snap: true });
    cameraTo(p0.lat, p0.lon, p0.bearing, 17, true);
    simTimer = setInterval(tick, 1000);
  }
})();
