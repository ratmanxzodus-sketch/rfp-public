/* RoadFusion Pulse 6.1 — à pied ou en voiture ?
 * 1) Détecteur d'activité (indépendant du DOM, testé) : fenêtre glissante de ~90 s de vitesses GPS.
 *    Marche : médiane 0,4–2,3 m/s et 90e centile < 3,3 m/s (≈ 1,5–8 km/h, pointes < 12 km/h).
 *    Voiture : médiane > 5,5 m/s ou 90e centile > 8,5 m/s (≈ 20–30 km/h).
 *    À l'arrêt : on garde l'état précédent (feu rouge, pause sur un banc).
 *    Un changement d'état n'est validé qu'après 25 s de constance (bouchon à 5 km/h ≠ marche immédiate).
 * 2) Intégration : pastille « 🚶 À pied », itinéraire piéton proposé par défaut, et pendant un guidage,
 *    proposition de basculer (piéton ⇄ voiture) quand l'activité ne correspond plus au mode choisi.
 */
(function (root) {
  'use strict';

  const quant = (arr, q) => { if (!arr.length) return 0; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))]; };

  class Detector {
    constructor(opts) {
      opts = opts || {};
      this.win = opts.window || 90e3; this.confirm = opts.confirm != null ? opts.confirm : 25e3;
      this.samples = []; this.state = opts.initial || 'unknown'; this.cand = null; this.candSince = 0; this.since = 0;
    }
    /** v en m/s ; acc en m (positions trop imprécises ignorées). */
    push(t, v, acc) {
      if (v == null || isNaN(v) || v < 0 || v > 70) return this.state;
      if (acc != null && acc > 40) return this.state;
      this.samples.push({ t, v });
      while (this.samples.length && t - this.samples[0].t > this.win) this.samples.shift();
      const c = this.classify();
      if (!c || c === this.state) { this.cand = null; return this.state; }
      if (c !== this.cand) { this.cand = c; this.candSince = t; }
      // premier état connu : validation rapide ; ensuite, il faut que ça dure
      const need = this.state === 'unknown' ? 0 : this.confirm;
      if (t - this.candSince >= need) { this.state = c; this.since = t; this.cand = null; }
      return this.state;
    }
    /** 'walk' | 'car' | null (indécis / à l'arrêt). */
    classify() {
      const s = this.samples; if (s.length < 6 || s[s.length - 1].t - s[0].t < 20e3) return null;
      const v = s.map((x) => x.v), med = quant(v, 0.5), p90 = quant(v, 0.9);
      if (med > 5.5 || p90 > 8.5) return 'car';
      if (med >= 0.4 && med <= 2.3 && p90 < 3.3) return 'walk';
      return null;
    }
    stats() { const v = this.samples.map((x) => x.v); return { n: v.length, med: quant(v, 0.5), p90: quant(v, 0.9) }; }
  }

  const api = { Detector, quant };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Activity = api;

  /* ---------------- intégration dans l'application ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, toast, Speech } = UI, G = Geo;
  const det = new Detector();
  RF.activity = 'unknown';
  RF.activityDetector = det;

  /** Mode piéton effectif : guidage piéton, aperçu piéton, ou marche détectée hors guidage. */
  RF.isWalking = () => (S.nav ? !!S.nav.walk : S.mode === 'preview' ? !!S.walking : RF.activity === 'walk');

  function applyClass() {
    const w = RF.isWalking();
    $('#app').classList.toggle('walking', w);
    const pill = $('#actpill');
    if (pill) {
      const show = settings.walkDetect !== false && (w || (S.nav && RF.activity === 'walk'));
      pill.classList.toggle('hidden', !show);
      pill.innerHTML = '🚶 <span>À pied</span>';
    }
    MapView.setWalkStyle && MapView.setWalkStyle(!!(S.nav ? S.nav.walk : S.mode === 'preview' && S.walking));
    if (!S.nav || !S.nav.walk) MapView.setWalkLink && MapView.setWalkLink(null);
  }
  RF.applyWalkUI = applyClass;

  RF.activityFeed = function (me) {
    if (!me || settings.walkDetect === false) return;
    const prev = RF.activity;
    RF.activity = det.push(me.ts || Date.now(), me.speed, me.acc);
    if (RF.activity !== prev) {
      RF.log && RF.log('activité', `${prev} → ${RF.activity} (${JSON.stringify(det.stats(), (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v))})`);
      if (RF.activity === 'walk' && prev === 'car' && !S.nav) toast('🚶 Vous semblez être à pied : les itinéraires seront calculés pour la marche.', 3800);
    }
    applyClass();
  };

  /** Proposition de bascule pendant un guidage (barre du bas, comme l'annulation). */
  let offerShown = 0, offerFor = '';
  function hideOffer() { const b = $('#modebar'); if (b) b.classList.remove('show'); offerFor = ''; }
  function offer(toWalk) {
    const key = toWalk ? 'walk' : 'car';
    if (offerFor === key || Date.now() - offerShown < 5 * 60e3) return;
    offerShown = Date.now(); offerFor = key;
    let b = $('#modebar');
    if (!b) { b = document.createElement('div'); b.id = 'modebar'; b.setAttribute('role', 'status'); ($('#bstack') || $('#app')).appendChild(b); }
    b.innerHTML = `<span>${toWalk ? '🚶 Vous semblez être à pied.' : '🚗 Vous semblez rouler.'}</span><span style="display:flex;gap:8px"><button class="btn" id="mb-no">Non</button><button class="btn primary" id="mb-yes">${toWalk ? 'Itinéraire piéton' : 'Itinéraire voiture'}</button></span>`;
    b.classList.add('show'); RF.layoutBottom && RF.layoutBottom();
    $('#mb-no').onclick = hideOffer;
    $('#mb-yes').onclick = () => { hideOffer(); RF.setWalking(toWalk); };
    Speech.speak(toWalk ? 'Vous semblez être à pied. Voulez-vous un itinéraire piéton ?' : 'Vous semblez être en voiture. Voulez-vous un itinéraire routier ?', { interrupt: false });
    setTimeout(() => { if (offerFor === key) hideOffer(); }, 20000);
  }

  /** Change le mode (aperçu : recalcule les itinéraires ; guidage : recalcule depuis la position actuelle). */
  RF.setWalking = function (on) {
    on = !!on; S.walking = on;
    if (S.nav) {
      S.nav.walk = on;
      RF.rerouteNow && RF.rerouteNow();
      RF.applyNavView && RF.applyNavView();
      toast(on ? '🚶 Guidage piéton' : '🚗 Guidage voiture', 2200);
    } else if (S.mode === 'preview' && S.dest) RF.loadRoutes(false);
    applyClass();
  };

  /** À chaque position pendant un guidage. */
  RF.modeNavTick = function (st, me) {
    const N = S.nav; if (!N || !st || !me) return;
    // à pied hors du chemin (jardin, parvis, place) : pointillés jusqu'au chemin, position réelle affichée
    if (N.walk && st.snap && st.snap.dist > 12 && st.snap.dist < 400) MapView.setWalkLink({ lat: me.lat, lon: me.lon }, { lat: st.snap.lat, lon: st.snap.lon });
    else MapView.setWalkLink(null);
    if (settings.walkDetect === false) return;   // (le détecteur ne change d'état qu'après 25 s de constance)
    if (!N.walk && RF.activity === 'walk' && (st.speed || 0) < 3) offer(true);
    else if (N.walk && RF.activity === 'car') offer(false);
    else if ((N.walk && RF.activity === 'walk') || (!N.walk && RF.activity === 'car')) { if (offerFor) hideOffer(); }
  };

  // point d'entrée appelé par app-core à chaque position, et quand le mode d'écran change
  setInterval(applyClass, 2000);
  setTimeout(applyClass, 0);
})(typeof window !== 'undefined' ? window : globalThis);
