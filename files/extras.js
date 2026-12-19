/* RoadFusion Pulse 4.6 — météo en direct, compteur kilométrique, audioguide IA. */
(function () {
  'use strict';
  const { $, esc, toast, Speech, store } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  /* ---------- 1. Météo en temps réel (Open-Meteo, sans clé) ----------
   * Widget discret (icône + température), rafraîchi toutes les 10 min ou 15 km.
   * Annonce vocale si conditions dangereuses, au plus toutes les 30 min. */
  const WX = {
    0: ['☀️', 'ciel dégagé'], 1: ['🌤️', 'peu nuageux'], 2: ['⛅', 'partiellement nuageux'], 3: ['☁️', 'couvert'],
    45: ['🌫️', 'brouillard'], 48: ['🌫️', 'brouillard givrant'],
    51: ['🌦️', 'bruine'], 53: ['🌦️', 'bruine'], 55: ['🌧️', 'bruine dense'], 56: ['🌧️', 'bruine verglaçante'], 57: ['🌧️', 'bruine verglaçante'],
    61: ['🌦️', 'pluie faible'], 63: ['🌧️', 'pluie'], 65: ['🌧️', 'pluie forte'], 66: ['🌧️', 'pluie verglaçante'], 67: ['🌧️', 'pluie verglaçante forte'],
    71: ['🌨️', 'neige faible'], 73: ['🌨️', 'neige'], 75: ['❄️', 'neige forte'], 77: ['🌨️', 'grains de neige'],
    80: ['🌦️', 'averses'], 81: ['🌧️', 'averses fortes'], 82: ['⛈️', 'averses violentes'], 85: ['🌨️', 'averses de neige'], 86: ['❄️', 'fortes averses de neige'],
    95: ['⛈️', 'orage'], 96: ['⛈️', 'orage avec grêle'], 99: ['⛈️', 'orage avec forte grêle'],
  };
  /** Message de danger pour un code météo WMO (ou null). */
  function danger(code, precip) {
    if ([45, 48].includes(code)) return 'Attention, brouillard sur votre trajet, allumez vos feux et réduisez votre vitesse.';
    if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Attention, neige sur votre trajet, réduisez votre vitesse.';
    if ([56, 57, 66, 67].includes(code)) return 'Attention, risque de verglas sur votre trajet, réduisez votre vitesse.';
    if ([65, 81, 82].includes(code) || precip >= 4) return 'Attention, pluie forte sur votre trajet, réduisez votre vitesse.';
    if ([95, 96, 99].includes(code)) return 'Attention, orage sur votre trajet, réduisez votre vitesse.';
    return null;
  }
  RF.WX = WX;
  let wxLast = { t: 0, lat: 0, lon: 0 }, wxBusy = false;
  function weatherAnnounce(me) {
    const w = S.weather; if (!w) return;
    const msg = danger(w.code, w.precip), now = Date.now();
    const moving = S.mode === 'nav' || (me.speed || 0) * 3.6 > 20;
    if (!msg || !moving || now - store.get('wx.lastSaid', 0) <= 30 * 60e3) return;
    store.set('wx.lastSaid', now);
    const [ico] = WX[w.code] || ['🌧️'];
    RF.banner(`<span style="font-size:22px">${ico}</span><span>${esc(w.label.charAt(0).toUpperCase() + w.label.slice(1))} — réduisez votre vitesse</span>`, true, 9000);
    Speech.beep(660); Speech.speak(msg, { interrupt: false });
  }
  async function weatherTick(me) {
    if (settings.weatherOn === false || !me) return;
    weatherAnnounce(me);
    if (wxBusy) return;
    const now = Date.now();
    if (now - wxLast.t < 10 * 60e3 && G.haversine(me.lat, me.lon, wxLast.lat, wxLast.lon) < 15000) return;
    wxBusy = true; wxLast = { t: now, lat: me.lat, lon: me.lon };
    try {
      const j = await Sources.jfetch(`https://api.open-meteo.com/v1/forecast?latitude=${me.lat.toFixed(3)}&longitude=${me.lon.toFixed(3)}&current_weather=true&current=precipitation`, {}, 12000);
      const cw = j.current_weather || {}, code = +cw.weathercode, temp = Math.round(cw.temperature), precip = (j.current && +j.current.precipitation) || 0;
      const [ico, label] = WX[code] || ['🌡️', ''];
      S.weather = { code, temp, precip, label, at: now };
      if (RF.renderWx) RF.renderWx(); else { const el = $('#wx'); el.textContent = `${ico} ${isFinite(temp) ? temp + '°C' : ''}`; el.title = label; el.classList.remove('hidden'); }
      weatherAnnounce(me);
    } catch (e) { RF.log('météo', 'Open-Meteo indisponible'); } finally { wxBusy = false; }
  }

  /* ---------- 2. Compteur kilométrique (GPS) ---------- */
  const today = () => new Date().toISOString().slice(0, 10);
  const odo = Object.assign({ total: 0, day: today(), dayKm: 0 }, store.get('odo', {}));
  let prev = null, odoSaved = 0;
  function odoTick(me) {
    if (!me || S.simActive || (RF.isWalking && RF.isWalking())) { prev = null; return; }   // compteur kilométrique : voiture seulement
    if (odo.day !== today()) { odo.day = today(); odo.dayKm = 0; }
    if (me.acc != null && me.acc > 30) return;                       // position trop imprécise
    if (prev) {
      const d = G.haversine(prev.lat, prev.lon, me.lat, me.lon), dt = Math.max(0.5, ((me.ts || Date.now()) - prev.ts) / 1000);
      const v = d / dt;
      if (d >= 5 && d < 3000 && v < 70 && ((me.speed || 0) > 1.2 || v > 1.5)) { odo.total += d / 1000; odo.dayKm += d / 1000; prev = { lat: me.lat, lon: me.lon, ts: me.ts || Date.now() }; }
      else if (d >= 3000) prev = { lat: me.lat, lon: me.lon, ts: me.ts || Date.now() };   // saut (tunnel, GPS perdu) : non compté
    } else prev = { lat: me.lat, lon: me.lon, ts: me.ts || Date.now() };
    if (Date.now() - odoSaved > 15000) { odoSaved = Date.now(); store.set('odo', odo); renderOdo(); }
  }
  const km = (v) => v.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
  function renderOdo() {
    if (!$('#odo-day')) return;
    if (odo.day !== today()) { odo.day = today(); odo.dayKm = 0; }
    $('#odo-day').textContent = km(odo.dayKm); $('#odo-total').textContent = km(odo.total);
  }
  $('#odo-reset').onclick = async () => {
    const ok = await UI.dialog({ title: 'Remettre le compteur à zéro ?', text: 'Le kilométrage total et celui du jour repartiront de 0.', buttons: [{ label: 'Annuler', value: false }, { label: 'Remettre à zéro', value: true, kind: 'danger' }] });
    if (!ok) return;
    odo.total = 0; odo.dayKm = 0; store.set('odo', odo); renderOdo(); toast('Compteur remis à zéro');
  };
  renderOdo();
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.set('odo', odo); });

  /* ---------- 3. Audioguide IA : un fait marquant toutes les 15 min ou 20 km de guidage ---------- */
  const AG_PROMPT = 'Tu es un guide qui parle à un conducteur. En UNE phrase courte (25 mots au plus), donne l’anecdote la plus amusante, surprenante ou insolite sur cette commune. Pas de cours d’histoire, pas de liste de dates. Ne cite jamais de source (pas de « selon Wikipédia »), pas de liste de dates.';
  const agCache = { all: () => store.get('audioguide', []), put(e) { const l = this.all(); l.push(e); store.set('audioguide', l.slice(-500)); } };
  let ag = null, agBusy = false;
  async function placeName(lat, lon) {
    try {
      const j = await Sources.jfetch(`https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&lang=fr`, {}, 8000);
      const p = ((j.features || [])[0] || {}).properties || {};
      return { city: p.city || p.town || p.village || p.name || '', county: p.county || p.state || '', street: p.street || '' };
    } catch (e) { return { city: '', county: '', street: '' }; }
  }
  async function audioguideTick(st, me) {
    if (settings.audioguide === false || !S.nav || !me || agBusy) return;
    const o = RF.geminiOpts(); if (!AI.hasAnyKey(o)) return;
    const now = Date.now();
    if (!ag || ag.route !== S.nav.route) ag = { route: S.nav.route, t: now - 13 * 60e3, along: st.along };   // 1er récit ~2 min après le départ
    const agGap = settings.aiEco !== false ? 30 * 60e3 : 15 * 60e3;          // 7.5 : économie d'IA → un récit IA toutes les 30 min au plus
    if (now - ag.t < agGap && st.along - ag.along < (settings.aiEco !== false ? 40000 : 20000)) return;
    if (AI.Usage && AI.Usage.quotaToday('texte')) return;
    if (st.distToStep < 1500 || (S.nav.live) || (document.getElementById('alertbanner') && !document.getElementById('alertbanner').classList.contains('hidden'))) return;
    agBusy = true; ag.t = now; ag.along = st.along;
    try {
      // 8.6 : on parle de la commune QUI ARRIVE : point du trajet ~1 min devant (1,2 à 2 km), pas de celle qu'on quitte
      const path = S.nav.route.path, ahead = Math.min(path.length, st.along + Math.max(1200, Math.min(2000, (me.speed || 15) * 60)));
      const tgt = G.pointAt(path, ahead);
      if (agCache.all().some((e) => G.haversine(e.lat, e.lon, tgt.lat, tgt.lon) < 3000)) return;
      const pl = await placeName(tgt.lat, tgt.lon);
      const toldC = store.get('ag.told', {});
      if (pl.city && Date.now() - (toldC[pl.city] || 0) < 7 * 86400e3) { RF.log('audioguide', pl.city + ' : déjà racontée il y a moins de 7 jours'); return; }
      // 10.0 : une commune déjà racontée revient avec un autre angle ; l'histoire s'appuie sur son article (rien d'inventé)
      const agN = store.get('ag.n', {}), CP = RF.copilot || {}, ANG = CP.ANGLES || [['insolite', 'l’anecdote la plus amusante ou surprenante']], ang = (agN[pl.city] || 0) % ANG.length;
      let ref = '';
      if (pl.city && CP.articleText) { try { const a = await CP.articleText(pl.city); ref = (a.intro.slice(0, 1200) + (a.hist ? '\nHistoire : ' + a.hist.slice(0, 2500) : '') + (a.more ? '\n' + a.more.slice(0, 2000) : '')).trim(); } catch (e) { /* hors ligne */ } }
      if (!ref && ANG[ang][0] === 'crime') { RF.log('audioguide', 'fait divers sans source : on passe'); return; }
      if (!RF.storyRelevant || !RF.storyRelevant(tgt)) return;
      const road = pl.street || (st.step && st.step.street) || '';
      const where = `Position GPS : ${tgt.lat.toFixed(4)}, ${tgt.lon.toFixed(4)}${pl.city ? ` — prochaine commune sur la route : ${pl.city}` : ''}${pl.county ? ` (${pl.county})` : ''}${road ? ` — route : ${road}` : ''}.`;
      // 8.1 : cache sémantique par commune (30 jours) — un récit déjà obtenu pour cette commune ne coûte plus rien
      const ck = { kind: 'audioguide97', q: pl.city || where, poi: (pl.city || '') + '#' + ANG[ang][0], lat: pl.city ? null : tgt.lat, lon: pl.city ? null : tgt.lon, prec: 0.05 };
      let text = await AI.SemCache.get(ck);
      if (!text) {
        // instructions fixes d'abord (mises en cache par le fournisseur), position et commune à la fin ; 150 jetons au plus
        const j = await AI.generate(Object.assign({}, o, { timeoutMs: 25000, kind: 'audioguide' }), {
          systemInstruction: { parts: [{ text: `${AG_PROMPT.replace('l’anecdote la plus amusante, surprenante ou insolite', ANG[ang][1])}${ref ? ' Uniquement à partir du texte de référence : n’invente rien ; si rien ne correspond, prends le fait le plus surprenant du texte.' : ''}\nN’affirme rien dont tu n’es pas sûr : si tu ne connais pas d’événement précis à cet endroit, donne un fait historique avéré sur la commune. Ne parle pas d’autres communes. En français, sans markdown.` }] },
          contents: [{ role: 'user', parts: [{ text: where + (ref ? '\nTexte de référence (Wikipédia) :\n' + ref : '') }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 70 },
        });
        const c = j && j.candidates && j.candidates[0];
        text = AI.cutSentence(((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim());
        if (text.length < 30) return;
        AI.SemCache.put(ck, text, true);                          // 9.6 : récit d’un lieu → gardé définitivement
      }
      if (!RF.storyRelevant(tgt)) { RF.log('audioguide', 'commune dépassée pendant la préparation : abandon'); return; }
      if (RF.storyTold && RF.storyTold(text)) { RF.log('audioguide', 'même récit déjà entendu cette semaine : on passe'); agN[pl.city] = (agN[pl.city] || 0) + 1; store.set('ag.n', agN); return; }
      agCache.put({ lat: tgt.lat, lon: tgt.lon, place: pl.city, text, t: now });
      if (pl.city) { toldC[pl.city] = Date.now(); agN[pl.city] = (agN[pl.city] || 0) + 1; store.set('ag.n', agN); Object.keys(toldC).forEach((k) => { if (Date.now() - toldC[k] > 7 * 86400e3) delete toldC[k]; }); store.set('ag.told', toldC); }
      RF.banner(`<span style="font-size:22px">🎧</span><span>${esc(text.length > 230 ? text.slice(0, 227) + '…' : text)}</span>`, false, Math.min(25000, 6000 + text.length * 50));
      (RF.narrate || Speech.speak.bind(Speech))(text, { interrupt: false, story: true, key: 'commune:' + (pl.city || tgt.lat.toFixed(2) + ',' + tgt.lon.toFixed(2)), at: { lat: tgt.lat, lon: tgt.lon } });
      RF.log('audioguide', (pl.city ? pl.city + ' : ' : '') + text);
    } catch (e) { RF.log('audioguide', 'IA indisponible : ' + (e.message || e)); } finally { agBusy = false; }
  }

  /* ---------- branchements ---------- */
  RF.extrasTick = function (me, st) {
    weatherTick(me); odoTick(me);
    if (settings.audioguide !== false && RF.heritageTick) RF.heritageTick(me);   // fiches locales lues à l'approche
    if (st) audioguideTick(st, me);
  };
  RF.renderOdo = renderOdo;
  RF.weatherDanger = danger;
})();
