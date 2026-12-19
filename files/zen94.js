/* RoadFusion Pulse 9.4 — « zéro stress » (sans caméra, sans écoute permanente).
 *  • Péages : coût estimé d'après les kilomètres à péage de l'itinéraire (manœuvres Valhalla « toll ») ×
 *    tarif moyen des autoroutes françaises pour une voiture (classe 1, ≈ 0,115 €/km — estimation, pas un devis).
 *  • « Arriver à… » : heure de départ conseillée = heure voulue − durée − incidents connus − marge (10 min ou 10 %).
 *  • Bilan d'arrivée dit à voix haute : distance, Éco-Score, énergie économisée estimée, péages.
 *  • Météo hyperlocale : Open-Meteo (gratuit, sans clé) interrogé en une requête sur des points de l'itinéraire
 *    tous les 4 km jusqu'à 20 km devant, toutes les 10 min ; pluie, neige, orage ou brouillard devant → alerte vocale.
 *  • Parking à destination : à 500 m de l'arrivée, parkings publics OSM autour de la destination ; « Y aller » → on
 *    se gare puis l'itinéraire à pied vers la destination est proposé.
 *  • Ghost & sommeil : en mode Ghost, téléphone saisi ou tourné (inclinaison > 25°, analysée 5 fois/s) → l'écran
 *    se rallume ; les vibrations de la route ne suffisent pas.
 * Les calculs sont purs et testés (tollCost, departureFor, savedPct, wxAlongRoute, tilted).
 */
(function (root) {
  'use strict';
  const TOLL_EUR_KM = 0.115;
  function tollCost(r) {
    if (!r || !r.tolls) return null;
    const km = (r.steps || []).filter((s) => s.toll).reduce((n, s) => n + (s.dist || 0), 0) / 1000;
    return km > 0.5 ? { km: Math.round(km), eur: Math.round(km * TOLL_EUR_KM * 10) / 10 } : { km: 0, eur: null };
  }
  const hhmm = (t) => { const d = new Date(t); return `${d.getHours()}h${String(d.getMinutes()).padStart(2, '0')}`; };
  /** Départ conseillé pour arriver à h:mm (aujourd'hui, ou demain si l'heure est passée). */
  function departureFor(h, m, durSec, delaySec, now) {
    const n = new Date(now || Date.now());
    let arrive = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m || 0).getTime();
    if (arrive < n.getTime() - 60e3) arrive += 86400e3;
    const travel = (durSec || 0) + (delaySec || 0), margin = Math.max(600, travel * 0.1);
    const depart = arrive - travel * 1000 - margin * 1000;
    return { departTs: depart, departText: hhmm(depart), arriveText: hhmm(arrive), marginMin: Math.round(margin / 60), late: depart < n.getTime() };
  }
  /** Énergie économisée estimée grâce à l'éco-conduite, en % (0 à 8) — repère simple, pas une mesure. */
  function savedPct(eco) { return Math.max(0, Math.min(8, Math.round((eco - 60) / 5))); }
  /** Points de l'itinéraire tous les `step` m jusqu'à `ahead` m devant (pour la météo). */
  function sampleAhead(path, along, ahead, step, pointAt) {
    const out = [];
    for (let a = along + step; a <= Math.min(path.length, along + ahead); a += step) { const p = pointAt(path, a); out.push({ lat: p.lat, lon: p.lon, d: a - along }); }
    return out;
  }
  /** Premier point devant avec pluie / neige / orage / brouillard (codes WMO), ou null. */
  function wxAlongRoute(points, codes, precip) {
    for (let i = 0; i < points.length; i++) {
      const c = codes[i], p = precip ? precip[i] || 0 : 0;
      const kind = [45, 48].includes(c) ? 'brouillard' : [71, 73, 75, 77, 85, 86].includes(c) ? 'neige' : [95, 96, 99].includes(c) ? 'orage' : ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(c) || p >= 0.5) ? 'pluie' : null;
      if (kind) return { kind, d: points[i].d, i };
    }
    return null;
  }
  /** Téléphone saisi : angle entre deux vecteurs gravité > 25°. */
  function tilted(g0, g1, deg) {
    const dot = g0.x * g1.x + g0.y * g1.y + g0.z * g1.z, n = Math.hypot(g0.x, g0.y, g0.z) * Math.hypot(g1.x, g1.y, g1.z);
    if (!n) return false;
    return (Math.acos(Math.max(-1, Math.min(1, dot / n))) * 180) / Math.PI > (deg || 25);
  }
  const api = { tollCost, departureFor, savedPct, sampleAhead, wxAlongRoute, tilted, TOLL_EUR_KM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Zen = api;

  /* ======================= intégration ======================= */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, store, Speech, fmtDist } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);
  const G = root.Geo;
  const nb = (x) => String(x).replace('.', ',');

  /* --- « Arriver à… » dans l'aperçu d'itinéraire --- */
  RF.departPlanner = function () {
    const act = document.querySelector('#sheet .sheet-actions'); if (!act || $('#pv-arrive')) return;
    const box = document.createElement('div'); box.className = 'ev-card dp-card';
    box.innerHTML = `<div class="lbl">🕒 ${esc(T('ARRIVER À…'))}</div><div class="dp-row"><input type="time" id="pv-arrive" aria-label="${esc(T('Heure d’arrivée voulue'))}"><span id="pv-depart" class="dp-out"></span></div>`;
    act.before(box);
    $('#pv-arrive').onchange = () => {
      const v = $('#pv-arrive').value, r = S.routes[S.routeIdx]; if (!v || !r) return;
      const [h, m] = v.split(':').map(Number), p = departureFor(h, m, r.dur, r.delay || 0, Date.now());
      $('#pv-depart').innerHTML = p.late ? `⚠️ ${esc(T('Partez maintenant : vous serez en retard'))}` : `${esc(T('Partez à'))} <b>${p.departText}</b> (${esc(T('marge'))} ${p.marginMin} min)`;
      Speech.speak(p.late ? T('Partez maintenant, vous risquez d’être en retard.') : `${T('Pour arriver à')} ${p.arriveText}, ${T('partez à')} ${p.departText}.`, { interrupt: true });
    };
  };

  /* --- bilan d'arrivée (voix + carte) --- */
  const end0 = RF.renderTripCard;
  RF.renderTripCard = function (dest, N, arrived) {
    const r = end0 ? end0.apply(this, arguments) : false;
    const L = RF.lastTrip; if (!L) return r;
    const eco = RF.ecoScore ? RF.ecoScore() : null, tc = L.tolls;
    const card = document.querySelector('#sheet .trip7');
    if (card && !card.querySelector('.t7-zen')) {
      const d = document.createElement('div'); d.className = 't7-stats t7-zen';
      d.innerHTML = `${eco != null ? `<div><b>${eco} %</b><span>Éco-score</span></div>` : ''}${eco != null ? `<div><b>≈ ${savedPct(eco)} %</b><span>${esc(T('énergie économisée (estim.)'))}</span></div>` : ''}${tc && tc.eur ? `<div><b>≈ ${nb(tc.eur.toFixed(2))} €</b><span>${esc(T('péages (estim.)'))}</span></div>` : ''}`;
      const st = card.querySelector('.t7-stats'); if (st) st.after(d);
    }
    if (arrived && !L.said) {
      L.said = true;
      const km = L.s && L.s.km ? Math.round(L.s.km) : 0;
      const parts = [`${T('Trajet terminé')}. ${km} ${T('kilomètres parcourus')}.`];
      if (eco != null) parts.push(`${T('Éco-score')} : ${eco} %. ${savedPct(eco) ? `${T('Grâce à votre conduite, vous avez économisé environ')} ${savedPct(eco)} % ${T('d’énergie')}.` : ''}`);
      if (tc && tc.eur) parts.push(`${T('Péages estimés')} : ${nb(Math.round(tc.eur))} euros.`);
      setTimeout(() => (RF.narrate || Speech.speak.bind(Speech))(parts.join(' '), { interrupt: false }), 1800);
    }
    return r;
  };
  const start0 = RF.startNav;
  RF.startNav = function () {
    const out = start0.apply(this, arguments);
    if (S.nav) { S.nav.zen = { tolls: tollCost(S.nav.route), wxAt: 0, wxSaid: {}, parkAsked: false }; RF.ecoReset && RF.ecoReset(); }
    return out;
  };
  const stop0 = RF.stopNav;
  RF.stopNav = function (opts) {
    const z = S.nav && S.nav.zen, park = S.nav && S.nav.afterPark;
    const out = stop0.apply(this, arguments);
    if (RF.lastTrip && z) RF.lastTrip.tolls = z.tolls;
    if (opts && opts.arrived && park) setTimeout(() => walkOffer(park), 2500);
    return out;
  };

  /* --- météo hyperlocale le long de l'itinéraire --- */
  async function wxTick(st) {
    const z = S.nav && S.nav.zen; if (!z || settings.weatherOn === false || !navigator.onLine) return;
    if (Date.now() - z.wxAt < 10 * 60e3) return;
    z.wxAt = Date.now();
    const pts = sampleAhead(S.nav.route.path, st.along, 20000, 4000, G.pointAt);
    if (!pts.length) return;
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map((p) => p.lat.toFixed(3)).join(',')}&longitude=${pts.map((p) => p.lon.toFixed(3)).join(',')}&current=weather_code,precipitation&timezone=auto`;
      const j = await Sources.jfetch(u, {}, 12000);
      const arr = Array.isArray(j) ? j : [j];
      const hit = wxAlongRoute(pts, arr.map((x) => x.current && x.current.weather_code), arr.map((x) => x.current && x.current.precipitation));
      const here = S.weather;
      if (!hit || z.wxSaid[hit.kind] || (here && wxAlongRoute([{ d: 0 }], [here.code], [here.precip]) && wxAlongRoute([{ d: 0 }], [here.code], [here.precip]).kind === hit.kind)) return;
      z.wxSaid[hit.kind] = Date.now();
      const km = Math.max(1, Math.round(hit.d / 1000));
      const txt = `${T('Attention, zone de')} ${T(hit.kind)} ${T('à')} ${km} km. ${T('Réduisez votre vitesse.')}`;
      RF.banner(`<span style="font-size:22px">${hit.kind === 'brouillard' ? '🌫️' : hit.kind === 'neige' ? '🌨️' : hit.kind === 'orage' ? '⛈️' : '🌧️'}</span><span>${esc(txt)}</span>`, true, 9000);
      Speech.beep(660); Speech.speak(txt, { interrupt: false });
      RF.log && RF.log('météo', `${hit.kind} à ${km} km devant`);
    } catch (e) { /* hors ligne : prochain essai dans 10 min */ }
  }

  /* --- parking à destination --- */
  async function parkTick(st) {
    const z = S.nav && S.nav.zen; if (!z || z.parkAsked || S.nav.walk || !S.dest || st.remDist > 500 || st.remDist < 60) return;
    z.parkAsked = true;
    const dest = S.dest;
    let list = [];
    try { list = await Places.searchPois('parking', { lat: dest.lat, lon: dest.lon }, 600); } catch (e) { return; }
    list = (list || []).filter((p) => !/priv|customers|client/i.test(JSON.stringify(p.tags || {}))).map((p) => Object.assign(p, { dd: G.haversine(p.lat, p.lon, dest.lat, dest.lon) })).sort((a, b) => a.dd - b.dd).slice(0, 3);
    if (!list.length || !S.nav) return;
    const best = list[0];
    RF.banner(`<span style="font-size:22px">🅿️</span><span>${list.length} ${esc(T('parking(s) près de l’arrivée'))} — ${esc(best.name || 'Parking')} ${esc(T('à'))} ${esc(fmtDist(best.dd))} ${esc(T('de la destination'))}</span><button class="btn small primary" id="park-go">${esc(T('Y aller'))}</button>`, false, 20000);
    Speech.speak(`${T('Parking public à')} ${Math.round(best.dd / 10) * 10} ${T('mètres de votre destination. Touchez « Y aller » pour vous y garer.')}`, { interrupt: false });
    const b = $('#park-go'); if (b) b.onclick = () => goPark(best, dest);
  }
  function goPark(p, dest) {
    if (!S.nav) return;
    RF.hideBanner && RF.hideBanner();
    RF.stopNav({ silent: true });
    RF.previewTo({ name: p.name || 'Parking', sub: T('Parking public'), lat: p.lat, lon: p.lon, icon: '🅿️' }, { walk: false }).then(() => {
      RF.startNav(); if (S.nav) S.nav.afterPark = dest;
    });
  }
  RF.parkNear = goPark;
  function walkOffer(dest) {
    RF.showSheet(`<div class="grab"></div><div class="sheet-title">🚶 ${esc(T('Itinéraire à pied vers'))} ${esc(dest.name)}</div><div class="sheet-actions"><button class="btn primary" id="wk-go">${esc(T('Y aller à pied'))}</button><button class="btn" id="wk-no">${esc(T('Fermer'))}</button></div>`);
    $('#wk-go').onclick = () => { RF.hideSheet(); RF.previewTo(Object.assign({}, dest), { walk: true }).then(() => RF.startNav()); };
    $('#wk-no').onclick = () => RF.hideSheet();
    Speech.speak(`${T('Vous êtes garé. Itinéraire à pied vers')} ${dest.name} ?`, { interrupt: false });
  }

  /* --- Ghost : réveil quand on saisit le téléphone --- */
  let g0 = null, wakeSub = null, lastG = null;
  const onGrav = (e) => { const g = e.accelerationIncludingGravity; if (g && g.x != null) lastG = { x: g.x, y: g.y, z: g.z }; };
  let wakeT = 0;
  function ghostWatch(on) {
    clearInterval(wakeT); window.removeEventListener('devicemotion', onGrav);
    if (!on || !('DeviceMotionEvent' in window)) return;
    g0 = null; lastG = null;
    window.addEventListener('devicemotion', onGrav, { passive: true });
    wakeT = setInterval(() => {                                  // 5 fois par seconde
      if (!lastG) return;
      if (!g0) { g0 = lastG; return; }
      if (tilted(g0, lastG, 25)) { RF.ghost(false); RF.log && RF.log('ghost', 'téléphone saisi : réveil'); }
    }, 200);
  }
  const ghost0 = RF.ghost;
  if (ghost0) RF.ghost = function (on) { const r = ghost0.apply(this, arguments); ghostWatch(!!r); return r; };
  RF._ghostTilt = (g) => { lastG = g; };                          // crochet de test

  /* --- rythme : une fois par position pendant le guidage --- */
  RF.zenTick = function () {
    const st = S.nav && S.nav.st; if (!st) return;
    wxTick(st).catch(() => {}); parkTick(st).catch(() => {});
  };
})(typeof window !== 'undefined' ? window : globalThis);
