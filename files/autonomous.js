/* RoadFusion Pulse 9.0 — MODULE 1 : fonctions autonomes, SANS CAMÉRA.
 * Ce fichier n'appelle jamais la caméra (aucun getUserMedia, aucun flux vidéo : vérifié par un test).
 *
 *  • Centrale de capteurs (accéléromètre) : écoutée seulement au-dessus de 5 km/h, écran allumé ; analyse 5 fois par
 *    seconde (5 Hz) à partir du maximum de chaque fenêtre de 200 ms (aucun pic perdu, aucun calcul à 60 Hz).
 *    Elle alimente : nids-de-poule (copilot8), freinage violent, boîte noire, Éco-Score.
 *  • Freinage violent (> 0,4 g pendant au moins 0,6 s ET vitesse GPS en baisse) : signal anonyme « Ralentissement »
 *    envoyé aux autres téléphones RoadFusion Pulse (canal direct ntfy.sh, chiffré) ; affiché chez eux seulement s'ils sont
 *    à moins de 2 km, et annoncé s'il est devant eux. 1 envoi toutes les 2 min au plus.
 *  • Boîte noire : choc > 4 g alors qu'on roulait à plus de 20 km/h → compte à rebours de 5 s « Je vais bien ».
 *    Sans réponse : SMS d'urgence prérempli (position GPS + lien carte) vers le numéro d'urgence s'il est renseigné,
 *    sinon vers le choix du destinataire ; bouton « Appeler le 112 ». (Android ne laisse pas une appli web envoyer un
 *    SMS seule : il reste à toucher « Envoyer ».)
 *  • Éco-Score (0–100), calculé sur le téléphone : freinages et accélérations brusques, excès de vitesse.
 *  • Copilote proactif : au plus un conseil de l'IA toutes les 15 min, seulement s'il y a matière (descente, pluie,
 *    batterie juste, freinages répétés) ; situations semblables → conseil repris du cache (aucun nouvel appel).
 * Les décisions sont des fonctions pures testées (HardBrake, CrashDetector, EcoScore, situationKey).
 */
(function (root) {
  'use strict';
  const G0 = 9.81;
  /** Freinage violent : fenêtres de 200 ms au-dessus de `g` (0,4 g) pendant `n` fenêtres consécutives, vitesse en baisse. */
  class HardBrake {
    constructor(o) { this.o = Object.assign({ g: 0.4, n: 3, cooldownMs: 120e3 }, o); this.run = 0; this.last = -Infinity; }
    push(peak, t, speedDropping) {
      if (peak >= this.o.g * G0 && speedDropping) this.run++; else this.run = 0;
      if (this.run >= this.o.n && t - this.last > this.o.cooldownMs) { this.last = t; this.run = 0; return true; }
      return false;
    }
  }
  /** Choc violent : pic > 4 g alors que la vitesse des 5 dernières secondes dépassait 20 km/h. */
  class CrashDetector {
    constructor(o) { this.o = Object.assign({ g: 4, minKmh: 20 }, o); }
    test(peak, recentMaxKmh) { return peak >= this.o.g * G0 && recentMaxKmh >= this.o.minKmh; }
  }
  /** Éco-Score : 100 au départ ; pénalités par kilomètre (freinages / accélérations brusques, excès de vitesse). */
  class EcoScore {
    constructor() { this.km = 0; this.brakes = 0; this.accels = 0; this.overS = 0; this.drivenS = 0; }
    move(m) { this.km += m / 1000; }
    second(over) { this.drivenS++; if (over) this.overS++; }
    brake() { this.brakes++; }
    accel() { this.accels++; }
    get score() {
      const per100 = (n) => (n / Math.max(1, this.km)) * 100;
      const p = per100(this.brakes) * 1.6 + per100(this.accels) * 1.0 + (this.overS / Math.max(60, this.drivenS)) * 60;
      return Math.max(0, Math.min(100, Math.round(100 - p)));
    }
  }
  /** Clé de situation pour le cache des conseils (des situations proches réutilisent le même conseil). */
  function situationKey(s) {
    return [s.descent ? 'desc' : '', s.climb ? 'mont' : '', s.wet ? 'pluie' : s.fog ? 'brouillard' : s.snow ? 'neige' : '', s.socBand || '', s.brakesBand || '', s.speedBand || ''].filter(Boolean).join('+');
  }
  const api = { HardBrake, CrashDetector, EcoScore, situationKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Autonomous = api;

  /* ======================= intégration ======================= */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, store, Speech } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);
  const G = root.Geo;

  /* ---------- centrale de capteurs : 5 Hz, coupée sous 5 km/h ---------- */
  const subs = new Set();
  let listening = false, winMax = 0, tick = 0, lastTouch = 0;
  const onMotion = (e) => {                                   // O(1) : on garde seulement le maximum de la fenêtre
    const a = e.acceleration, g = e.accelerationIncludingGravity;
    const m = a && a.x != null ? Math.hypot(a.x, a.y, a.z) : g && g.x != null ? Math.abs(Math.hypot(g.x, g.y, g.z) - G0) : 0;
    if (m > winMax) winMax = m;
  };
  document.addEventListener('touchstart', () => { lastTouch = Date.now(); }, { passive: true, capture: true });
  function sample() {                                         // 5 fois par seconde
    const peak = winMax; winMax = 0;
    const handled = Date.now() - lastTouch < 3000;            // téléphone en main : on ignore
    subs.forEach((fn) => { try { fn(handled ? 0 : peak, Date.now()); } catch (e) { /* abonné suivant */ } });
  }
  function arm() {
    const kmh = S.me ? (S.me.speed || 0) * 3.6 : 0;
    const want = subs.size && kmh >= 5 && !document.hidden && 'DeviceMotionEvent' in window;
    if (want && !listening) { window.addEventListener('devicemotion', onMotion, { passive: true }); tick = setInterval(sample, 200); listening = true; }
    else if (!want && listening) { window.removeEventListener('devicemotion', onMotion); clearInterval(tick); listening = false; winMax = 0; }
  }
  RF.sensors = { subscribe(fn) { subs.add(fn); arm(); return () => { subs.delete(fn); arm(); }; }, arm, listening: () => listening, _sample: sample, _inject: (m) => { if (m > winMax) winMax = m; } };
  document.addEventListener('visibilitychange', arm);

  /* ---------- vitesse récente (GPS) ---------- */
  const hist = [];                                            // [ts, km/h] des 10 dernières secondes
  let lastFix = null;
  const eco = new EcoScore();
  RF.ecoScore = () => eco.score;
  function onFix(me) {
    const now = Date.now(), kmh = (me.speed || 0) * 3.6;
    hist.push([now, kmh]); while (hist.length && now - hist[0][0] > 10e3) hist.shift();
    if (lastFix) {
      const dt = (now - lastFix.t) / 1000;
      if (dt > 0.5 && dt < 5) {
        const dv = (me.speed - lastFix.v) / dt;                // m/s²
        if (dv > 2.5 && kmh > 10) eco.accel();
        eco.move(G.haversine(lastFix.lat, lastFix.lon, me.lat, me.lon));
        if (kmh > 5) eco.second(S.curLimit && kmh > S.curLimit + 5);
      }
    }
    lastFix = { t: now, v: me.speed || 0, lat: me.lat, lon: me.lon };
    arm();
  }
  const recentMax = () => hist.reduce((m, h) => Math.max(m, h[1]), 0);
  const speedDropping = () => { if (hist.length < 2) return false; const a = hist[Math.max(0, hist.length - 3)], b = hist[hist.length - 1]; return b[1] < a[1] - 3; };

  /* ---------- freinage violent → signal « Ralentissement » ---------- */
  const brake = new HardBrake();
  let lastBrakeT = 0;
  RF.sensors.subscribe((peak, t) => {
    if (peak >= 0.3 * G0 && speedDropping() && t - lastBrakeT > 3000) { lastBrakeT = t; eco.brake(); }   // Éco-Score
    if (!brake.push(peak, t, speedDropping())) return;
    RF.log && RF.log('capteurs', 'freinage violent détecté');
    if (RF.signalSlowdown) RF.signalSlowdown();
  });

  /* ---------- boîte noire ---------- */
  const crash = new CrashDetector();
  let sos = null;
  RF.sensors.subscribe((peak) => { if (!sos && settings.blackbox !== false && crash.test(peak, recentMax())) RF.blackBox(); });
  RF.blackBox = function () {
    if (sos) return;
    if (RF.dashcam && RF.dashcam.active()) RF.dashcam.save('choc');      // 9.1 : les 15 dernières secondes sont gardées
    const me = S.me || {}, at = Date.now();
    let n = 5;                                                 // 5 secondes (demande de l'utilisateur)
    const el = document.createElement('div'); el.id = 'sosview';
    el.innerHTML = `<div class="sos-box"><div class="sos-t">🛑 ${esc(T('Choc violent détecté'))}</div><div class="sos-n" id="sos-n">${n}</div>
      <button class="btn primary sos-ok" id="sos-ok">✅ ${esc(T('Je vais bien'))}</button>
      <div class="sos-sub">${esc(T('Sans réponse, un SMS d’urgence avec votre position est préparé.'))}</div></div>`;
    document.getElementById('app').appendChild(el);
    Speech.beep && Speech.beep(1200, 0.25); Speech.vibrate && Speech.vibrate([300, 150, 300, 150, 300]);
    Speech.speak(T('Choc violent détecté. Touchez « Je vais bien » si tout va bien.'), { interrupt: true });
    sos = { el, timer: setInterval(() => { n--; const c = $('#sos-n'); if (c) c.textContent = Math.max(0, n); if (n <= 0) { clearInterval(sos.timer); emergency(me, at); } }, 1000) };
    $('#sos-ok').onclick = () => { clearInterval(sos.timer); el.remove(); sos = null; toast(T('D’accord, bonne route.'), 2000); };
    RF.log && RF.log('boîte noire', 'choc détecté, compte à rebours de 5 s');
  };
  function emergency(me, at) {
    const lat = me.lat != null ? me.lat.toFixed(5) : '?', lon = me.lon != null ? me.lon.toFixed(5) : '?';
    const body = `${T('URGENCE : choc violent détecté par RoadFusion Pulse à')} ${new Date(at).toLocaleTimeString()}. ${T('Position')} : ${lat}, ${lon} — https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
    const num = String(settings.sosNumber || '').replace(/[^+0-9]/g, '');
    const href = `sms:${num}?body=${encodeURIComponent(body)}`;
    sos.el.innerHTML = `<div class="sos-box"><div class="sos-t">🆘 ${esc(T('SMS d’urgence prêt'))}</div>
      <div class="sos-sub">${esc(body)}</div>
      <a class="btn primary sos-ok" id="sos-sms" href="${esc(href)}">📩 ${esc(T('Envoyer le SMS'))}</a>
      <a class="btn danger sos-ok" href="tel:112">📞 ${esc(T('Appeler le 112'))}</a>
      <button class="btn" id="sos-close">${esc(T('Fermer'))}</button></div>`;
    $('#sos-close').onclick = () => { sos.el.remove(); sos = null; };
    store.set('blackbox.last', { at, lat: me.lat, lon: me.lon, speedBefore: recentMax() });
    try { location.href = href; } catch (e) { /* le bouton reste */ }
    RF.log && RF.log('boîte noire', 'SMS d’urgence préparé');
  }

  /* ---------- copilote proactif (IA, 15 min au plus) ---------- */
  let lastTip = store.get('tip.last', 0);
  async function proactive(st) {
    if (settings.proactive === false || !S.nav || !st || Date.now() - lastTip < 15 * 60e3) return;
    if (RF.narrating && RF.narrating()) return;
    const o = RF.geminiOpts ? RF.geminiOpts() : {};
    const trip = RF.copilot && RF.copilot.getTrip ? RF.copilot.getTrip() : null;
    const w = S.weather || {}, kmh = (S.me && S.me.speed || 0) * 3.6;
    const desc = trip && trip.desc ? trip.desc.find((d) => d.from > st.along && d.from - st.along < 3000) : null;
    let climb = false;
    if (trip && trip.prof) { const a = trip.prof.find((p) => p.a >= st.along), b = trip.prof.find((p) => p.a >= st.along + 3000); climb = !!(a && b && b.h - a.h > 60); }
    const v = RF.vehicle ? RF.vehicle() : null, soc = trip && trip.arriveSoc != null ? trip.arriveSoc : null;
    const sit = {
      descent: !!desc, climb, wet: [61, 63, 65, 80, 81, 82].includes(w.code) || w.precip >= 1, fog: [45, 48].includes(w.code), snow: [71, 73, 75, 77, 85, 86].includes(w.code),
      socBand: settings.vehicle && settings.vehicle.enabled && soc != null ? (soc < 10 ? 'batt-critique' : soc < 20 ? 'batt-juste' : '') : '',
      brakesBand: eco.brakes >= 4 && eco.score < 70 ? 'freinages' : '', speedBand: kmh > 100 ? 'autoroute' : '',
    };
    const key = situationKey(sit);
    if (!key || key === 'autoroute') return;                 // rien à dire : pas d'appel
    lastTip = Date.now(); store.set('tip.last', lastTip);   // au plus un conseil toutes les 15 min
    const ck = { kind: 'conseil', q: key + (RF.energy && RF.energy() !== 'ev' ? '+' + RF.energy() : ''), poi: key };
    let tip = await AI.SemCache.get(ck, 1);
    if (!tip && AI.hasAnyKey(o) && navigator.onLine && !(AI.Usage && AI.Usage.quotaToday('texte'))) {
      try {
        const j = await AI.generate(Object.assign({}, o, { timeoutMs: 15000, kind: 'conseil' }), {
          systemInstruction: { parts: [{ text: 'Tu es le copilote d’' + (RF.energyLabel ? RF.energyLabel() : 'une voiture électrique Peugeot e-2008') + '. Donne UN conseil de conduite concret pour la situation décrite, en une phrase de 20 mots au plus, à dire à voix haute. Sans préambule, sans markdown.' }] },
          contents: [{ role: 'user', parts: [{ text: 'Situation : ' + key.replace(/\+/g, ', ') + (sit.descent ? ` (descente de ${desc.drop} m sur ${Math.round((desc.to - desc.from) / 100) / 10} km)` : '') }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 60 },
        });
        const c = j && j.candidates && j.candidates[0];
        tip = AI.cutSentence(((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim());
        if (tip && tip.length > 10) AI.SemCache.put(ck, tip, true);
      } catch (e) { tip = null; }
    }
    if (!tip) tip = sit.descent ? T('Longue descente : relâchez l’accélérateur, la récupération recharge la batterie.') : sit.wet ? T('Chaussée mouillée : augmentez les distances de sécurité.') : sit.brakesBand ? T('Anticipez davantage : levez le pied plus tôt plutôt que de freiner.') : '';
    if (!tip) return;
    RF.banner(`<span style="font-size:22px">🧠</span><span>${esc(tip)}</span>`, false, 9000);
    Speech.speak(tip, { interrupt: false });
    RF.log && RF.log('copilote', key + ' → ' + tip);
  }

  /* ---------- rythme : une fois par position GPS (1 Hz) ---------- */
  RF.autonomousTick = function (me) {
    if (!me) return;
    onFix(me);
    if (S.nav && S.nav.st) proactive(S.nav.st).catch(() => {});
    RF.scifiUpdate && RF.scifiUpdate(me);
  };
  RF.ecoReset = () => { Object.assign(eco, new EcoScore()); };
})(typeof window !== 'undefined' ? window : globalThis);
