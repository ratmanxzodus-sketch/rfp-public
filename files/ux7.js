/* RoadFusion Pulse 7.0 — ergonomie (style coréen / japonais) et carnet de bord.
 *  • Barre d'état translucide (glassmorphism) en haut : vitesse GPS réelle, limitation, récit en cours,
 *    bouton Lecture / Pause des récits. Toujours visible, placée sous la recherche ou sous le panneau de guidage.
 *  • Nuit haute lisibilité : le thème suit le lever / coucher du soleil (app-core, toutes les 5 min) ; la nuit,
 *    étiquettes plus claires avec un halo marqué. Les calques RoadFusion Pulse sont réinjectés à chaque changement de style
 *    (MapView.installLayers sur « style.load ») : vérification et journal ici.
 *  • Carnet de bord : distance réellement parcourue, temps, vitesse moyenne, lieux découverts ; carte récapitulative
 *    à l'arrivée avec « Partager » (navigator.share, sinon WhatsApp / SMS / e-mail / copie) ; 50 derniers trajets gardés.
 * Calculs (statistiques, texte de partage) indépendants du DOM et testés.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /* ---------------- calculs (purs) ---------------- */
  class TripStats {
    constructor(t0) { this.t0 = t0 != null ? t0 : Date.now(); this.dist = 0; this.last = null; this.vmax = 0; this.places = []; this.moving = 0; }
    /** Ajoute une position { lat, lon, speed, acc, ts } ; ignore les points imprécis et les sauts impossibles. */
    add(p) {
      if (!p || p.lat == null || (p.acc != null && p.acc > 50)) return;
      const ts = p.ts != null ? p.ts : Date.now();
      if (this.last) {
        const d = G.haversine(this.last.lat, this.last.lon, p.lat, p.lon), dt = Math.max(0.001, (ts - this.last.ts) / 1000);
        if (dt <= 0 || d / dt > 70) return;                       // saut GPS
        if (d < 2 && (p.speed || 0) < 0.5) return;                // immobile : on ne cumule pas le bruit
        this.dist += d;
        if ((p.speed || 0) > 1) this.moving += dt;
      }
      this.vmax = Math.max(this.vmax, (p.speed || 0) * 3.6);
      this.last = { lat: p.lat, lon: p.lon, ts };
    }
    addPlace(p) { if (p && p.id && !this.places.some((x) => x.id === p.id)) this.places.push({ id: p.id, title: p.title }); }
    summary(now) {
      const sec = Math.max(1, ((now || Date.now()) - this.t0) / 1000);
      return { km: this.dist / 1000, minutes: sec / 60, avgKmh: this.dist / 1000 / (sec / 3600), maxKmh: this.vmax, places: this.places.slice() };
    }
  }
  const fmtKm = (km) => (km < 10 ? km.toFixed(1).replace('.', ',') : String(Math.round(km))) + ' km';
  const fmtMin = (m) => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
  function shareMessage(s, dest) {
    const lieux = s.places.length ? `\n🏛️ ${s.places.length} lieu${s.places.length > 1 ? 'x' : ''} découvert${s.places.length > 1 ? 's' : ''} : ${s.places.slice(0, 6).map((p) => p.title).join(', ')}${s.places.length > 6 ? '…' : ''}` : '';
    return `🚗 Trajet RoadFusion Pulse${dest ? ' vers ' + dest : ''}\n📏 ${fmtKm(s.km)} · ⏱️ ${fmtMin(s.minutes)} · ⌀ ${Math.round(s.avgKmh || 0)} km/h${lieux}`;
  }
  /** Calques de texte d'un style à éclaircir la nuit. */
  const labelLayers = (style) => ((style && style.layers) || []).filter((l) => l.type === 'symbol' && l.layout && l.layout['text-field'] && !/^rf-/.test(l.id)).map((l) => l.id);

  const api = { TripStats, shareMessage, fmtKm, fmtMin, labelLayers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UX7 = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, dialog, store, Speech } = UI;

  /* --- partage --- */
  RF.shareText = async function (text, title) {
    try {
      if (navigator.share) { await navigator.share({ title: title || 'RoadFusion Pulse', text }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    const v = await dialog({ title: '📤 Partager', html: `<p class="note" style="white-space:pre-line">${esc(text)}</p>`, buttons: [{ label: 'Copier', value: 'copy' }, { label: 'E-mail', value: 'mail' }, { label: 'SMS', value: 'sms' }, { label: 'WhatsApp', value: 'wa', kind: 'primary' }] });
    const t = encodeURIComponent(text);
    if (v === 'wa') location.href = 'https://wa.me/?text=' + t;
    else if (v === 'sms') location.href = 'sms:?body=' + t;
    else if (v === 'mail') location.href = 'mailto:?subject=' + encodeURIComponent(title || 'RoadFusion Pulse') + '&body=' + t;
    else if (v === 'copy') { try { await navigator.clipboard.writeText(text); toast('Copié'); } catch (e) { toast('Copie impossible'); } }
    return !!v;
  };

  /* --- barre d'état translucide --- */
  const gb = document.createElement('div');
  gb.id = 'glass7'; gb.className = 'hidden'; gb.setAttribute('role', 'status');
  gb.innerHTML = `<div class="g7-speed"><b id="g7-v">0</b><small>km/h</small></div>
    <div class="g7-lim hidden" id="g7-lim" aria-label="Limitation"><span id="g7-limv"></span></div>
    <div class="g7-mid" id="g7-mid"></div>
    <button class="g7-btn" id="g7-audio" aria-label="Récits : lecture / pause">🎧</button>`;
  $('#app').appendChild(gb);
  let vSmooth = 0, placedAt = 0, lastMode = '';
  function placeGlass() {
    const app = $('#app'), hud = $('#hud'), top = $('#top');
    let y = 8;
    const vis = (el) => el && !el.classList.contains('hidden') && el.offsetParent !== null;
    if (S.mode === 'nav' && vis(hud)) y = hud.getBoundingClientRect().bottom + 6;
    else if (vis(top)) y = top.getBoundingClientRect().bottom + 6;        // sous la recherche et les raccourcis
    const ab = $('#alertbanner'); if (vis(ab)) y = Math.max(y, ab.getBoundingClientRect().bottom + 6);
    gb.style.top = Math.round(y) + 'px';
    app.classList.toggle('glass-on', !gb.classList.contains('hidden'));
  }
  function updateGlass() {
    const app = $('#app');
    const show = settings.glassBar !== false && !app.classList.contains('mini') && (S.mode === 'nav' || S.mode === 'explore') && !!S.me && !($('#search') && !$('#search').classList.contains('hidden'));
    gb.classList.toggle('hidden', !show);
    app.classList.toggle('glass-on', show);
    if (!show) return;
    const me = S.me, kmh = Math.max(0, (me.speed || 0) * 3.6);
    vSmooth = vSmooth * 0.5 + kmh * 0.5;
    $('#g7-v').textContent = vSmooth < 3 ? '0' : String(Math.round(vSmooth));
    const walking = RF.isWalking && RF.isWalking();
    const lim = !walking && S.curLimit;
    $('#g7-lim').classList.toggle('hidden', !lim);
    if (lim) $('#g7-limv').textContent = lim;
    gb.classList.toggle('over', !!lim && vSmooth > lim + 3);
    const st = RF.narrationState ? RF.narrationState() : 'idle';
    const q = RF.discoveryQueue ? RF.discoveryQueue.length : 0;
    const now = RF._narrator && RF._narrator.last;
    const btn = $('#g7-audio');
    btn.textContent = st === 'playing' ? '⏸' : st === 'paused' ? '▶' : (settings.audioguide === false && settings.culture === false ? '🔇' : '🎧');
    btn.classList.toggle('on', st !== 'idle');
    btn.setAttribute('aria-label', st === 'playing' ? 'Mettre le récit en pause' : st === 'paused' ? 'Reprendre le récit' : 'Récits automatiques : activer / couper');
    const mid = $('#g7-mid');
    if (st !== 'idle' && now) mid.innerHTML = `<span class="g7-now">${st === 'paused' ? '⏸ ' : '🔊 '}${esc(now.split(/[.,:;!?]/)[0].slice(0, 42))}</span>`;
    else mid.innerHTML = `<span class="g7-clock">${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>${walking ? '<span class="g7-q">· 🚶</span>' : ''}`;
    placeGlass();
  }

  /* --- 7.4 : pile des bandeaux du bas = conteneur CSS #bstack (flex, espacement 8 px), sans calcul périodique ---
     Le bandeau des voies (créé dans le panneau du haut) y est déplacé une fois pour toutes. */
  (function () { const bs = document.getElementById('bstack'), lp = document.getElementById('lanepop'); if (bs && lp && lp.parentNode !== bs) bs.appendChild(lp); })();
  RF.layoutBottom = () => RF.layout && RF.layout();
  $('#g7-audio').onclick = (e) => {
    e.stopPropagation();
    const st = RF.narrationState ? RF.narrationState() : 'idle';
    if (st === 'playing') { RF.pauseNarration(); toast('Récit en pause', 1200); }
    else if (st === 'paused') { RF.resumeNarration(); }
    else {
      const off = settings.audioguide === false && settings.culture === false;
      settings.audioguide = off; settings.culture = off; settings.heritage = off ? true : settings.heritage;
      RF.saveSettings(); toast(off ? '🎧 Récits automatiques activés' : '🔇 Récits automatiques coupés', 1800);
    }
    updateGlass();
  };
  setInterval(() => { if (!document.hidden) updateGlass(); }, 1000);   // 1 fois par seconde suffit (le GPS aussi)

  /* --- nuit haute lisibilité + vérification des calques après changement de style --- */
  function nightLegibility() {
    const m = RF.mapReady && MapView.map; if (!m) return;
    const night = MapView.theme === 'night' && settings.nightHi !== false;
    let n = 0;
    try {
      for (const id of labelLayers(m.getStyle())) {
        const L = m.getLayer(id); if (!L) continue;
        if (night) {
          if (L._rfDay == null) L._rfDay = { c: m.getPaintProperty(id, 'text-color'), h: m.getPaintProperty(id, 'text-halo-color'), w: m.getPaintProperty(id, 'text-halo-width') };
          m.setPaintProperty(id, 'text-color', '#eef3ff'); m.setPaintProperty(id, 'text-halo-color', 'rgba(2,6,16,0.95)'); m.setPaintProperty(id, 'text-halo-width', 1.8); n++;
        }
      }
    } catch (e) { /* style en cours de remplacement */ }
    if (night && n) RF.log && RF.log('nuit', `haute lisibilité : ${n} calques de texte éclaircis`);
  }
  function checkLayers() {
    const m = RF.mapReady && MapView.map; if (!m) return;
    const need = ['rf-route', 'rf-heritage', 'rf-me-halo'];
    const missing = need.filter((id) => !m.getLayer(id));
    if (missing.length && MapView.installLayers) { try { MapView.installLayers(); } catch (e) { /* ignoré */ } RF.log && RF.log('carte', 'calques réinjectés après changement de style : ' + missing.join(', ')); }
    // données de l'itinéraire et des lieux : redessinées si la source a été recréée vide
    try {
      RF.renderDiscovery && RF.renderDiscovery();
    } catch (e) { /* ignoré */ }
  }
  MapView.on && MapView.on('styleready', () => { setTimeout(() => { checkLayers(); nightLegibility(); }, 50); });

  /* --- carnet de bord --- */
  let trip = null;
  const T = {
    start() { trip = new TripStats(Date.now()); },
    addPlace(p) { if (trip) trip.addPlace(p); },
    get current() { return trip; },
  };
  RF.trip7 = T;
  let lastTs = 0;
  setInterval(() => { if (trip && S.nav && S.me && S.me.ts !== lastTs) { lastTs = S.me.ts; trip.add(S.me); } }, 1000);
  const prevStart = RF.onNavStart7;
  RF.onNavStart7 = function (route) { if (prevStart) prevStart(route); T.start(); };
  RF.onNavEnd7 = function (opts, N) {
    if (!trip || !N) return;
    const s = trip.summary(), dest = S.dest ? S.dest.name : '';
    if (settings.sim && N.route && s.km < 0.05) s.km = N.route.dist / 1000;     // simulation : distance de l'itinéraire
    RF.lastTrip = { s, dest, t: Date.now(), arrived: !!opts.arrived };
    trip = null;
    if (s.km >= 0.2 || s.places.length) {
      const j = store.get('journal7', []); j.unshift({ t: Date.now(), dest, km: +s.km.toFixed(2), min: Math.round(s.minutes), avg: Math.round(s.avgKmh || 0), places: s.places.map((p) => p.title) });
      store.set('journal7', j.slice(0, 50));
    }
    // arrêt manuel d'un vrai trajet : carte récapitulative aussi (l'arrivée passe par arrivalCard → renderTripCard)
    if (!opts.arrived && !opts.popped && s.km >= 0.5) setTimeout(() => RF.renderTripCard({ name: dest || 'Trajet' }, null, false), 400);
  };

  /** Carte récapitulative (bottom sheet existant). */
  RF.renderTripCard = function (dest, N, arrived) {
    const L = RF.lastTrip; if (!L || Date.now() - L.t > 60e3) return false;
    const s = L.s, msg = shareMessage(s, L.dest || (dest && dest.name));
    RF.showSheet(`<div class="grab"></div><div class="trip7">
      <div class="t7-title">${arrived ? '🏁 Vous êtes arrivé' : '🧭 Trajet terminé'}</div>
      <div class="t7-dest">${esc((dest && dest.name) || L.dest || '')}</div>
      <div class="t7-stats">
        <div><b>${esc(fmtKm(s.km))}</b><span>Distance parcourue</span></div>
        <div><b>${esc(fmtMin(s.minutes))}</b><span>Temps</span></div>
        <div><b>${Math.round(s.avgKmh || 0)}</b><span>km/h de moyenne</span></div>
      </div>
      <div class="t7-places"><div class="lbl">🏛️ LIEUX DÉCOUVERTS · ${s.places.length}</div>${s.places.length ? s.places.map((p) => `<button class="chip" data-pid="${esc(p.id)}">${esc(p.title)}</button>`).join('') : '<span class="note">Aucun récit pendant ce trajet.</span>'}</div>
      <div class="sheet-actions"><button class="btn" id="t7-park">🅿️ Parkings</button><button class="btn" id="t7-share">📤 Partager</button><button class="btn primary" id="t7-ok">Terminer</button></div></div>`);
    document.querySelectorAll('.t7-places [data-pid]').forEach((b) => (b.onclick = () => RF.openPlace(b.dataset.pid)));
    $('#t7-share').onclick = () => RF.shareText(msg, 'Mon trajet RoadFusion Pulse');
    $('#t7-ok').onclick = () => RF.closePlace();
    $('#t7-park').onclick = () => { RF.closePlace(); RF.showCategory('parking'); };
    if (arrived) Speech.speak(`Trajet terminé : ${fmtKm(s.km).replace(',', ' virgule ')} en ${fmtMin(s.minutes).replace(' h ', ' heure ')}${s.places.length ? ', ' + s.places.length + ' lieu' + (s.places.length > 1 ? 'x' : '') + ' découvert' + (s.places.length > 1 ? 's' : '') : ''}.`, { interrupt: false });
    return true;
  };

  /** Carnet de bord (Réglages). */
  RF.showJournal = function () {
    const j = store.get('journal7', []);
    dialog({ title: '📒 Carnet de bord', html: j.length ? `<div class="journal7">${j.map((t) => `<div class="j7"><b>${esc(t.dest || 'Trajet')}</b><span>${new Date(t.t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${esc(fmtKm(t.km))} · ${esc(fmtMin(t.min))}${t.places.length ? ' · 🏛️ ' + t.places.length : ''}</span>${t.places.length ? `<small>${esc(t.places.slice(0, 5).join(', '))}</small>` : ''}</div>`).join('')}</div>` : '<p class="note">Aucun trajet enregistré pour l’instant.</p>', buttons: [{ label: 'Fermer', value: false, kind: 'primary' }] });
  };
})(typeof window !== 'undefined' ? window : globalThis);
