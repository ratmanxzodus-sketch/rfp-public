/* RoadFusion Pulse 8.6 — reprise du dernier trajet et conversation mains libres avec l'assistant.
 *
 *  1. Reprise du trajet : pendant un guidage, la destination et les étapes restantes sont gardées sur le téléphone.
 *     Si l'application est fermée ou redémarre en plein trajet, elle demande au retour : « Reprendre votre trajet vers
 *     X ? » — boutons Reprendre / Arrêter, ou réponse à voix haute (« oui », « reprends », « non », « arrête »).
 *     En roulant, sans réponse, le trajet reprend tout seul au bout de 12 s (rien à toucher). Après un arrêt manuel
 *     du guidage loin de l'arrivée, un bouton « Reprendre » reste proposé 15 s (en cas de fausse manœuvre).
 *  2. Conversation : le bouton micro de la carte (🎙️, « bouton réveil ») lance une vraie conversation : RoadFusion Pulse
 *     écoute, répond à voix haute, puis réécoute tout seul, sans retoucher l'écran. Elle s'arrête quand on dit
 *     « merci », « c'est tout », « stop »…, après deux silences, au bout de 12 échanges, ou en touchant « Terminer ».
 *     Pas de mot de réveil permanent (« Dis RoadFusion Pulse ») : sans la reconnaissance vocale native d'Android, il
 *     faudrait écouter et envoyer le son en continu à l'IA (batterie, chaleur, coût, vie privée).
 * La décision « oui / non » est une fonction pure testée (answerIntent).
 */
(function (root) {
  'use strict';
  /** Réponse à la question de reprise : 'yes', 'no' ou null (incompris). 4 langues. */
  function answerIntent(t) {
    const s = String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!s.trim()) return null;
    if (/\b(non|no|nope|stop|arrete|arreter|annule|annuler|termine|pas besoin|laisse tomber|cancel)\b|いいえ|やめ|止め|中止|tsis/.test(s)) return 'no';
    if (/\b(oui|ouais|ok|okay|d'?accord|reprends?|reprendre|continue|continuer|vas[- ]y|on y va|go|yes|yeah|sure|resume)\b|はい|再開|続け|お願い|yog|txuas/.test(s)) return 'yes';
    return null;
  }
  const RESUME_MAX_AGE = 12 * 3600e3;
  /** Faut-il proposer la reprise ? (trajet récent, pas déjà arrivé) */
  function shouldOffer(trip, me, now, dist) {
    if (!trip || !trip.dest || !isFinite(trip.dest.lat)) return false;
    if ((now || Date.now()) - (trip.seen || trip.t0 || 0) > RESUME_MAX_AGE) return false;
    if (me && dist != null && dist < 150) return false;          // déjà sur place
    return true;
  }
  const api = { answerIntent, shouldOffer, RESUME_MAX_AGE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Convo = api;

  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, store, Speech } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);
  const G = root.Geo;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hasKey = () => root.AI && AI.hasAnyKey(RF.geminiOpts ? RF.geminiOpts() : {});

  /* =================== 1) reprise du dernier trajet =================== */
  const pick = (p) => (p ? { name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, icon: p.icon || '' } : null);
  function saveTrip() {
    if (!S.nav || !S.dest) return;
    const prev = store.get('trip.active', null);
    store.set('trip.active', {
      dest: pick(S.dest), stops: (S.stops || []).slice(S.nav.passedStops || 0).map(pick), walk: !!S.walking,
      t0: prev && prev.t0 && prev.dest && prev.dest.lat === S.dest.lat ? prev.t0 : Date.now(), seen: Date.now(),
    });
  }
  const start0 = RF.startNav;
  RF.startNav = function () {
    const r = start0.apply(this, arguments);
    if (S.nav && !settings.sim) saveTrip();
    return r;
  };
  const stop0 = RF.stopNav;
  RF.stopNav = function (opts) {
    const had = S.nav && !settings.sim && !S.nav.arrived ? store.get('trip.active', null) : null, me = S.me;
    const r = stop0.apply(this, arguments);
    store.set('trip.active', null);
    // arrêt manuel loin de l'arrivée : « Reprendre » proposé 15 s (fausse manœuvre)
    if (had && !(opts && (opts.arrived || opts.silent)) && (!me || G.haversine(me.lat, me.lon, had.dest.lat, had.dest.lon) > 300)) undoStop(had);
    return r;
  };
  setInterval(() => { if (S.nav && !settings.sim) saveTrip(); }, 30e3);
  window.addEventListener('pagehide', () => { if (S.nav && !settings.sim) saveTrip(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.nav && !settings.sim) saveTrip(); });

  function resume(trip) {
    store.set('trip.active', null);
    S.stops = (trip.stops || []).filter(Boolean);
    toast('▶️ ' + T('Reprise du trajet') + ' : ' + trip.dest.name, 2500);
    return Promise.resolve(RF.previewTo(trip.dest, { keepStops: true, walk: !!trip.walk })).then(() => {
      if (S.routes && S.routes.length && S.mode === 'preview') RF.startNav();
      else setTimeout(() => { if (S.routes && S.routes.length && S.mode === 'preview') RF.startNav(); }, 1500);
    }).catch(() => toast(T('Impossible de recalculer le trajet (réseau ?)'), 3500));
  }
  RF.resumeTrip = resume;

  function undoStop(trip) {
    let el = $('#resumebar');
    if (!el) { el = document.createElement('div'); el.id = 'resumebar'; ($('#bstack') || $('#app')).appendChild(el); }
    el.innerHTML = `<span>⏹️ ${esc(T('Guidage arrêté'))}</span><button class="btn small primary" id="rs-go">▶️ ${esc(T('Reprendre'))}</button>`;
    el.classList.add('show'); RF.layout && RF.layout();
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 15000);
    $('#rs-go').onclick = () => { el.classList.remove('show'); resume(trip); };
  }

  let offered = false, autoT = 0;
  async function offer(force) {
    if (force) offered = false;
    if (offered || S.nav || S.mode === 'nav') return;
    const trip = store.get('trip.active', null); if (!trip) return;
    const me = S.me, dist = me ? G.haversine(me.lat, me.lon, trip.dest.lat, trip.dest.lon) : null;
    if (!shouldOffer(trip, me, Date.now(), dist)) { store.set('trip.active', null); return; }
    offered = true;
    const mins = Math.max(1, Math.round((Date.now() - (trip.seen || trip.t0)) / 60e3));
    const km = dist != null ? ` · ${dist >= 1000 ? (Math.round(dist / 100) / 10).toString().replace('.', ',') + ' km' : Math.round(dist) + ' m'}` : '';
    const moving = me && (me.speed || 0) * 3.6 > 10;
    RF.showSheet(`<div class="grab"></div><div class="sheet-title">🧭 ${esc(T('Reprendre votre dernier trajet ?'))}</div>
      <div class="sheet-sub">${esc(T('Vers'))} <b>${esc(trip.dest.name)}</b>${esc(km)} · ${esc(T('interrompu il y a'))} ${mins >= 60 ? Math.round(mins / 60) + ' h' : mins + ' min'}${trip.stops && trip.stops.length ? ' · ' + trip.stops.length + ' ' + esc(T('étape(s)')) : ''}</div>
      <div class="sheet-actions"><button class="btn primary" id="tr-go">▶️ ${esc(T('Reprendre le trajet'))}</button><button class="btn" id="tr-stop">⏹️ ${esc(T('Arrêter ce trajet'))}</button></div>
      <p class="note" id="tr-note">${moving ? esc(T('Reprise automatique dans')) + ' <b id="tr-count">12</b> s' : ''}${moving ? ' · ' : ''}🎤 ${esc(T('Ou touchez le micro et dites « oui » ou « non ».'))}</p>`);
    let done = false;
    const finish = (yes) => {
      if (done) return; done = true; clearInterval(autoT); RF.pendingYesNo = null;
      try { root.Assistant && Assistant.stopRecording(); } catch (e) { /* ignoré */ }
      RF.hideSheet();
      if (yes) resume(trip); else { store.set('trip.active', null); toast(T('Trajet arrêté'), 1800); Speech.speak(T('D’accord, trajet arrêté.'), { interrupt: false }); }
    };
    $('#tr-go').onclick = () => finish(true);
    $('#tr-stop').onclick = () => finish(false);
    RF.pendingYesNo = (yes) => finish(yes);                                // 9.4 : réponse par le bouton micro (push-to-talk)
    if (moving) { let n = 12; autoT = setInterval(() => { n--; const c = $('#tr-count'); if (c) c.textContent = n; if (n <= 0) finish(true); }, 1000); }
    Speech.speak(`${T('Voulez-vous reprendre votre trajet vers')} ${trip.dest.name} ?`, { interrupt: true });
    // 9.4 : pas d'écoute automatique — réponse par les boutons, ou en appuyant sur le micro puis « oui » / « non »
  }
  RF.offerResume = offer;
  // au démarrage : on attend la première position (20 s au plus) pour savoir si l'on est déjà arrivé
  (async () => { await sleep(3500); for (let i = 0; i < 33 && !S.me; i++) await sleep(500); offer(); })();

  /* =================== 2) conversation mains libres =================== */
  const C = { on: false, turns: 0, silent: 0 };
  function bar(state) {
    let el = $('#convobar');
    if (!state) { if (el) el.classList.remove('show'); $('#btn-assist') && $('#btn-assist').classList.remove('convo', 'rec'); return; }
    if (!el) { el = document.createElement('div'); el.id = 'convobar'; ($('#bstack') || $('#app')).appendChild(el); }
    const lbl = { listen: '🎙️ ' + T('Je vous écoute…'), think: '✨ ' + T('Réflexion…'), speak: '🔊 ' + T('Je réponds…') }[state];
    el.innerHTML = `<span class="cv-dot ${state}"></span><span class="cv-l">${esc(lbl)}</span><small>${esc(T('Dites « merci » pour terminer'))}</small><button class="btn small" id="cv-end">${esc(T('Terminer'))}</button>`;
    el.classList.add('show'); RF.layout && RF.layout();
    $('#cv-end').onclick = () => stop();
    const b = $('#btn-assist'); if (b) { b.classList.add('convo'); b.classList.toggle('rec', state === 'listen'); }
  }
  async function waitQuiet(maxMs) {
    const t0 = Date.now(); await sleep(700);
    while (C.on && Date.now() - t0 < (maxMs || 40000) && ((RF.narrating && RF.narrating()) || (root.speechSynthesis && speechSynthesis.speaking))) await sleep(250);
    await sleep(300);
  }
  async function start(o) {
    o = o || {};
    if (C.on) return stop();
    if (!hasKey()) { toast(T('Ajoutez une clé Gemini (Réglages) pour parler avec l’assistant.'), 3800); return; }
    if (!root.Assistant || !Assistant.record) return;
    C.on = true; C.turns = 0; C.silent = 0;
    Speech.unlock && Speech.unlock();
    if (o.afterSpeech) { bar('speak'); await waitQuiet(); if (!C.on) return; }      // 9.1 : on laisse finir la réponse (« Je lance le guidage ? »)
    else { RF.stopNarration && RF.stopNarration(); Speech.cancel && Speech.cancel(); }
    RF.log && RF.log('conversation', 'début');
    try {
      while (C.on && C.turns < 12) {
        bar('listen'); Speech.beep && Speech.beep(988);
        let r;
        try { r = await Assistant.record(12000); } catch (e) { toast(e.message || String(e), 4200); break; }
        if (!C.on) break;
        if (!r.heard) { if (++C.silent >= 2) break; continue; }
        C.silent = 0; C.turns++;
        bar('think');
        const ans = await Assistant.exchange([{ inlineData: { mimeType: 'audio/wav', data: Assistant.wavB64(r) } }], '🎤 ' + T('Message vocal'), { banner: true, speak: true, voice: true });
        if (!C.on || ans == null) break;
        bar('speak'); await waitQuiet();
        if (Assistant.lastEnd) break;
      }
    } finally { stop(true); }
  }
  function stop(quiet) {
    const was = C.on; C.on = false;
    try { Assistant.stopRecording(); } catch (e) { /* ignoré */ }
    bar(null);
    if (was && !quiet) Speech.beep && Speech.beep(660);
    if (was) RF.log && RF.log('conversation', 'fin');
  }
  RF.conversation = { start, stop, toggle: () => (C.on ? stop() : start()), active: () => C.on };
})(typeof window !== 'undefined' ? window : globalThis);
