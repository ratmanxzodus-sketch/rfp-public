/* RoadFusion Pulse 12.7 — Itinéraire en transports en commun (départ → arrivée, comme Île-de-France Mobilités / SNCF Connect).
 *  • Calcul : Transitous (https://transitous.org, moteur MOTIS, logiciel libre, sans clé), qui utilise les données officielles
 *    des transporteurs : SNCF (TER, Intercités, TGV), Île-de-France Mobilités (métro, RER, Transilien, tram, bus), Rémi, etc.,
 *    avec leurs flux temps réel quand ils existent. Conditions : application non commerciale et code sous licence libre
 *    (GPL-3.0, fichier LICENSE). Usage personnel : très loin du seuil de 720 calculs par jour.
 *  • Double vérification : pour les trains qui passent par Toury, Voves, Étampes, Paris Austerlitz ou Montparnasse,
 *    les retards et suppressions du flux SNCF officiel (robot du dépôt public) sont recoupés et affichés.
 *  • Vie privée : départ et arrivée ne partent vers Transitous qu'au moment où l'on demande un itinéraire. Rien d'autre.
 *  • Option « 🚗 en voiture jusqu'à la gare » (rabattement voiture), utile depuis Janville (Toury à 5 km).
 */
(function (root) {
  'use strict';
  const API = 'https://api.transitous.org/api/v5/plan';
  const MIN = 60e3;
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();

  /** Polyligne encodée (format Google, précision 5 à 7) → [[lon, lat], …] */
  function decodePolyline(str, precision) {
    const f = Math.pow(10, precision || 6), out = [];
    let i = 0, lat = 0, lon = 0;
    while (i < (str || '').length) {
      for (const k of [0, 1]) {
        let b, shift = 0, res = 0;
        do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < str.length);
        const d = res & 1 ? ~(res >> 1) : res >> 1;
        if (k === 0) lat += d; else lon += d;
      }
      out.push([lon / f, lat / f]);
    }
    return out;
  }

  function buildUrl(q) {
    const p = new URLSearchParams();
    p.set('fromPlace', q.from.lat.toFixed(5) + ',' + q.from.lon.toFixed(5));
    p.set('toPlace', q.to.lat.toFixed(5) + ',' + q.to.lon.toFixed(5));
    p.set('time', new Date(q.time || Date.now()).toISOString().replace(/\.\d+Z$/, 'Z'));
    if (q.arriveBy) p.set('arriveBy', 'true');
    if (q.car) { p.set('preTransitModes', 'CAR'); p.set('maxPreTransitTime', '1800'); }
    p.set('language', 'fr');
    p.set('detailedLegs', 'false');                     // sans le détail rue par rue : ≈ 16 Ko au lieu de 80 Ko
    if (q.cursor) p.set('pageCursor', q.cursor);
    return API + '?' + p.toString();
  }

  const KIND = { WALK: 'walk', CAR: 'car', BIKE: 'bike', SUBWAY: 'metro', METRO: 'metro', TRAM: 'tram', BUS: 'bus', COACH: 'bus', FERRY: 'boat', FUNICULAR: 'metro', CABLE_CAR: 'metro' };
  function kindOf(l) {
    if (KIND[l.mode]) return KIND[l.mode];
    if (/RAIL|TRAIN/.test(l.mode || '')) return /^[A-E]$/.test(l.displayName || l.routeShortName || '') && /RER/i.test(l.agencyName || 'RER') ? 'rer' : 'train';
    return 'bus';
  }
  const ICON = { walk: '🚶', car: '🚗', bike: '🚲', metro: '🚇', tram: '🚊', bus: '🚌', boat: '⛴️', rer: '🚆', train: '🚆' };
  const KNAME = { metro: 'Métro', tram: 'Tram', bus: 'Bus', rer: 'RER', train: 'Train', boat: 'Bateau' };
  const alive = (a, now) => !a.communicationPeriod || !a.communicationPeriod.length || a.communicationPeriod.some((p) => (!p.start || Date.parse(p.start) <= now + 3 * 3600e3) && (!p.end || Date.parse(p.end) >= now));

  /** Réponse MOTIS → trajets lisibles ; on écarte ce qui est déjà parti et, en « arriver à », ce qui arrive trop tard. */
  function parsePlan(j, o) {
    o = o || {}; const now = o.now || Date.now();
    const out = [];
    for (const it of (j && j.itineraries) || []) {
      const legs = (it.legs || []).map((l) => {
        const k = kindOf(l);
        let head = l.headsign || '';
        if (/^[A-Z]{4}$/.test(head) || !head) head = (l.tripTo && l.tripTo.name) || head;         // RER : « LULU » → vraie destination
        const line = k === 'walk' || k === 'car' ? ''
          : k === 'train' ? String(l.displayName || l.routeShortName || 'Train').replace(/\s*\d{4,}$/, '').replace(/^SNCF\s*/i, '') || 'Train'   // « TER », « TGV INOUI », « Intercités »
          : (l.displayName && !/^(RER)$/i.test(l.displayName) ? l.displayName : l.routeShortName || l.displayName || '');
        return {
          k, line: String(line || '').trim(), net: l.agencyName || '', color: l.routeColor ? '#' + l.routeColor : '', tcolor: l.routeTextColor ? '#' + l.routeTextColor : '',
          from: l.from && l.from.name && !/^(START|END)$/.test(l.from.name) ? l.from.name : '', to: l.to && l.to.name && !/^(START|END)$/.test(l.to.name) ? l.to.name : '',
          dep: Date.parse(l.startTime), arr: Date.parse(l.endTime), sdep: Date.parse(l.scheduledStartTime || l.startTime), sarr: Date.parse(l.scheduledEndTime || l.endTime),
          rt: !!l.realTime, x: !!l.cancelled, track: (l.from && (l.from.track || l.from.scheduledTrack)) || '', head, n: l.tripShortName || '',
          nstops: (l.intermediateStops || []).length, dist: l.distance || 0, cat: l.category && l.category.name || '',
          alerts: (l.alerts || []).filter((a) => alive(a, now)).map((a) => String(a.headerText || a.descriptionText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2),
          geom: l.legGeometry && l.legGeometry.points ? { p: l.legGeometry.points, pr: l.legGeometry.precision || 6 } : null,
        };
      }).filter((l) => !(l.k === 'walk' && l.arr - l.dep < 60e3 && !l.dist));
      const dep = Date.parse(it.startTime), arr = Date.parse(it.endTime);
      if (dep < now - 2 * MIN && !o.keepPast) continue;
      if (o.arriveBy && o.target && arr > o.target + MIN) continue;
      out.push({ dep, arr, dur: Math.round((arr - dep) / MIN), transfers: it.transfers || 0, legs, rt: legs.some((l) => l.rt), x: legs.some((l) => l.x), alerts: legs.some((l) => l.alerts.length) });
    }
    out.sort((a, b) => (o.arriveBy ? b.arr - a.arr : a.dep - b.dep));
    return out;
  }

  /** Recoupement avec le flux temps réel SNCF du robot (transports.json) : même numéro de train, même gare de départ. */
  const GARE_KEYS = [['toury', /^toury/], ['voves', /^voves/], ['etampes', /^etampes/], ['austerlitz', /austerlitz/], ['montparnasse', /montparnasse/]];
  function crossCheck(js, data) {
    if (!data || !data.gares) return js;
    for (const j of js) for (const l of j.legs) {
      if ((l.k !== 'train' && l.k !== 'rer') || !l.n) continue;
      const g = GARE_KEYS.find(([, re]) => re.test(norm(l.from)));
      const lst = g && data.gares[g[0]] && data.gares[g[0]].deps; if (!lst) continue;
      const d = lst.find((x) => String(x.n || '') === String(l.n) && Math.abs(Date.parse(x.t.length === 16 ? x.t + ':00' : x.t) - l.sdep) < 90 * MIN);
      if (!d) continue;
      l.sncf = true;
      if (d.x) { l.x = true; j.x = true; }
      if (d.dly && !l.rt) { l.dly = d.dly; }
      if (d.voie && !l.track) l.track = d.voie;
    }
    return js;
  }

  const hm = (t) => { const d = new Date(t); return d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0'); };
  const hhmm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const dur = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min');
  const legName = (l) => (l.k === 'train' ? l.line || 'Train' : (KNAME[l.k] || '') + (l.line ? ' ' + l.line : ''));
  const dayWord = (t, now) => { const a = new Date(t), b = new Date(now); const d = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5); return d === 0 ? '' : d === 1 ? 'demain, ' : a.toLocaleDateString('fr-FR', { weekday: 'long' }) + ', '; };

  /** Phrase lue à voix haute pour un trajet. */
  function summary(j, now) {
    const ride = j.legs.filter((l) => l.k !== 'walk');
    const parts = ride.map((l) => (l.k === 'car' ? 'voiture jusqu’à ' + (l.to || 'la gare') : legName(l) + ' jusqu’à ' + l.to + (l.dly ? ' (' + l.dly + ' minutes de retard)' : '') + (l.x ? ' (supprimé !)' : '')));
    const first = j.legs.find((l) => l.k !== 'walk' && l.k !== 'car');
    const s0 = `${dayWord(j.dep, now || Date.now())}départ à ${hm(j.dep)}, arrivée à ${hm(j.arr)}, ${dur(j.dur)}, ${j.transfers ? j.transfers + ' correspondance' + (j.transfers > 1 ? 's' : '') : 'direct'}. ${parts.join(', puis ').replace(/^./, (c) => c.toUpperCase())}.` + (first && first.track ? ` Voie ${first.track}.` : '') + (j.x ? ' Attention : un train de ce trajet est supprimé.' : '');
    return s0.charAt(0).toUpperCase() + s0.slice(1);
  }

  /** « itinéraire en transports pour Châtelet », « comment aller à la tour Eiffel en transports depuis Toury » → { to, from } */
  function parseVoice(text) {
    const t = String(text || '').replace(/^🎤\s*/, '').trim(), n = norm(t);
    const pt = /\b(transports?(?: en commun)?|en train|en metro|en rer|en bus|itineraire transports?)\b/.test(n);
    if (!pt) return null;
    if (!/\b(aller|itineraire|trajet|rendre|comment|pour|jusqu|vers|me rendre|rejoindre)\b/.test(n)) return null;
    let m = /(?:aller|me rendre|rejoindre|jusqu[’'] ?(?:à|a|au)|pour aller (?:à|a|au)|pour|vers|vers la|à destination de)\s+(?:à |a |au |aux |la |le |l['’])?(.+?)(?:\s+(?:depuis|en partant de|au départ de|de chez)\s+(.+?))?(?:\s+en (?:transports?(?: en commun)?|train|métro|metro|rer|bus))?\s*[?.!]*$/i.exec(t);
    if (!m) return null;
    let to = m[1].replace(/\s+en (?:transports?(?: en commun)?|train|métro|metro|rer|bus)\b.*$/i, '').replace(/^(?:en transports?(?: en commun)?\s+)?(?:pour aller\s+)?(?:à|a|au|aux)\s+/i, '').trim();
    let from = m[2] ? m[2].replace(/\s+en (?:transports?(?: en commun)?|train|métro|metro|rer|bus)\b.*$/i, '').trim() : null;
    const f2 = /\s+(?:depuis|en partant de|au départ de)\s+(.+)$/i.exec(to); if (f2) { from = from || f2[1]; to = to.slice(0, f2.index); }
    if (!to || to.length < 2) return null;
    return { to, from };
  }

  const api = { API, decodePolyline, buildUrl, parsePlan, crossCheck, summary, parseVoice, legName, ICON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Itineraire = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ---------------- application ---------------- */
  const RF = window.RF, { store, esc, toast } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  const S = () => RF.S || {};
  const st = Object.assign({ from: null, to: null, when: 'now', time: '', car: null }, store.get('iti.q', {}));
  let res = null, sel = -1, busy = false, err = '', cursor = null, lastQ = null;
  const me = () => { const m = S().me; return m && m.lat ? { name: 'Ma position', lat: m.lat, lon: m.lon, me: true } : null; };
  const farFromParis = (p) => p && Math.hypot((p.lat - 48.857) * 111, (p.lon - 2.35) * 73) > 35;
  const save = () => store.set('iti.q', { from: st.from && !st.from.me ? st.from : null, to: st.to, when: st.when, car: st.car });

  async function plan(more) {
    const from = st.from || me() || (RF.settings && RF.settings.home);
    if (!from || !st.to) { err = !st.to ? T('Choisissez une arrivée.') : T('Position inconnue : choisissez un départ.'); return refresh(); }
    const car = st.car == null ? farFromParis(from) : st.car;
    let time = Date.now();
    if (st.when !== 'now' && st.time) { const t = new Date(st.time).getTime(); if (t) time = t; }
    const q = { from, to: st.to, time, arriveBy: st.when === 'arrive', car, cursor: more ? cursor : null };
    busy = true; err = ''; if (!more) { res = null; sel = -1; } refresh();
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(buildUrl(q), { signal: ctl.signal }); clearTimeout(tm);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      cursor = j.nextPageCursor || null; lastQ = q;
      let list = parsePlan(j, { now: Date.now(), arriveBy: q.arriveBy, target: q.arriveBy ? time : 0 });
      list = crossCheck(list, RF.transports && RF.transports.data());
      res = more && res ? res.concat(list.filter((x) => !res.some((y) => y.dep === x.dep && y.arr === x.arr))) : list;
      if (!res.length) err = T('Aucun trajet trouvé à cette heure. Essayez « Trajets plus tard » ou une autre heure.');
      if (root.RFP_meter) root.RFP_meter('itineraire', 16000);
    } catch (e) { err = navigator.onLine === false ? T('Pas de réseau.') : T('Le calcul d’itinéraire ne répond pas. Réessayez dans un instant.'); }
    busy = false; refresh();
    return res;
  }
  function refresh() { if (document.querySelector('.tr') && RF.transports) RF.transports.open('iti'); }

  const badge = (l) => (l.k === 'walk' || l.k === 'car' ? `<span class="it-ic">${ICON[l.k]}</span>`
    : `<span class="it-b" style="${l.color ? 'background:' + esc(l.color) + ';border-color:' + esc(l.color) + ';' : ''}${l.tcolor ? 'color:' + esc(l.tcolor) : ''}">${ICON[l.k]} ${esc(l.k === 'train' ? l.line : (l.k === 'rer' ? 'RER ' : l.k === 'metro' ? 'M ' : '') + (l.line || ''))}</span>`);
  function cardHtml(j, i, now) {
    const ride = j.legs.filter((l) => l.k !== 'walk' || l.arr - l.dep > 4 * MIN);
    return `<div class="it-card${i === sel ? ' on' : ''}" data-it="${i}"><div class="it-top"><b>${hhmm(j.dep)} → ${hhmm(j.arr)}</b><span>${esc(dur(j.dur))} · ${j.transfers ? j.transfers + ' ' + esc(T(j.transfers > 1 ? 'correspondances' : 'correspondance')) : esc(T('direct'))}</span></div>
      <div class="it-legs">${ride.map(badge).join('<span class="it-sep">›</span>')}</div>
      <div class="it-meta">${esc(dayWord(j.dep, now))}${j.x ? '<em class="tr-x">⛔ ' + esc(T('train supprimé')) + '</em> ' : ''}${j.legs.some((l) => l.dly) ? '<em class="tr-dly">⏱ ' + esc(T('retard annoncé')) + '</em> ' : ''}${j.rt || j.legs.some((l) => l.sncf) ? '<span class="it-rt">● ' + esc(T('temps réel')) + '</span>' : '<span class="it-sch">' + esc(T('horaires prévus')) + '</span>'}${j.alerts ? ' · ⚠️ ' + esc(T('info trafic')) : ''}</div></div>`;
  }
  function detailHtml(j, now) {
    return `<div class="it-detail">` + j.legs.map((l) => {
      if (l.k === 'walk') return `<div class="it-step walk">🚶 ${esc(T('Marche'))} ${Math.max(1, Math.round((l.arr - l.dep) / MIN))} min${l.dist ? ' (' + Math.round(l.dist) + ' m)' : ''}${l.to ? ' → ' + esc(l.to) : ''}</div>`;
      if (l.k === 'car') return `<div class="it-step walk">🚗 ${esc(T('Voiture'))} ${Math.round((l.arr - l.dep) / MIN)} min${l.dist ? ' (' + (l.dist / 1000).toFixed(0) + ' km)' : ''} → ${esc(l.to || T('la gare'))}</div>`;
      const late = l.dly || (l.rt && l.dep - l.sdep > MIN ? Math.round((l.dep - l.sdep) / MIN) : 0);
      return `<div class="it-step"><div class="it-h">${badge(l)} <span>${esc(T('direction'))} ${esc(l.head || l.to)}</span></div>
        <div class="it-tl"><b>${hhmm(l.dep)}</b> ${esc(l.from)}${l.track ? ' · <b>' + esc(T('voie')) + ' ' + esc(l.track) + '</b>' : ''}${late ? ' <em class="tr-dly">+' + late + ' min</em>' : ''}${l.x ? ' <em class="tr-x">' + esc(T('SUPPRIMÉ')) + '</em>' : ''}</div>
        <div class="it-mid">${l.nstops ? l.nstops + ' ' + esc(T(l.nstops > 1 ? 'arrêts' : 'arrêt')) + ' · ' : ''}${Math.round((l.arr - l.dep) / MIN)} min${l.n && l.k === 'train' ? ' · n° ' + esc(l.n) : ''}${l.rt ? ' · ● ' + esc(T('temps réel')) : l.sncf ? ' · ● ' + esc(T('vérifié SNCF temps réel')) : ''}</div>
        <div class="it-tl"><b>${hhmm(l.arr)}</b> ${esc(l.to)}</div>${l.alerts.map((a) => `<p class="tr-al">⚠️ ${esc(a)}</p>`).join('')}</div>`;
    }).join('') + `<div class="sheet-actions"><button class="btn primary" id="it-map">🗺️ ${esc(T('Voir sur la carte'))}</button><button class="btn" id="it-say">🔊 ${esc(T('Écouter'))}</button></div></div>`;
  }

  RF.itiBody = function (now) {
    now = now || Date.now();
    const f = st.from ? st.from.name : (me() ? T('Ma position') : (RF.settings && RF.settings.home ? RF.settings.home.name : ''));
    const car = st.car == null ? farFromParis(st.from || me() || (RF.settings && RF.settings.home)) : st.car;
    const dt = st.time || new Date(now - new Date(now).getTimezoneOffset() * MIN).toISOString().slice(0, 16);
    let h = `<div class="it-form">
      <div class="it-f"><span>🟢</span><input id="it-from" autocomplete="off" placeholder="${esc(T('Départ'))}" value="${esc(f)}"><button class="chip" id="it-me" title="${esc(T('Ma position'))}">📍</button></div>
      <div class="it-f"><span>🔴</span><input id="it-to" autocomplete="off" placeholder="${esc(T('Arrivée (gare, adresse, lieu…)'))}" value="${esc(st.to ? st.to.name : '')}"><button class="chip" id="it-swap" title="${esc(T('Inverser'))}">⇅</button></div>
      <div id="it-sug"></div>
      <div class="ev-filters">${[['now', 'Maintenant'], ['depart', 'Partir à'], ['arrive', 'Arriver à']].map(([k, l]) => `<button class="chip ${st.when === k ? 'on' : ''}" data-when="${k}">${esc(T(l))}</button>`).join('')}</div>
      ${st.when !== 'now' ? `<input type="datetime-local" id="it-time" value="${esc(dt)}">` : ''}
      <label class="it-car"><input type="checkbox" id="it-car" ${car ? 'checked' : ''}> 🚗 ${esc(T('En voiture jusqu’à la gare'))}</label>
      <div class="ev-filters">${[['🏠', 'home'], ['💼', 'work']].filter(([, k]) => RF.settings && RF.settings[k]).map(([i, k]) => `<button class="chip" data-quick="${k}">${i} ${esc(RF.settings[k].name.slice(0, 18))}</button>`).join('')}${[['Gare de Toury', 48.1950, 1.9383], ['Paris Austerlitz', 48.8424, 2.3653], ['Paris Montparnasse', 48.8412, 2.3200], ['Châtelet', 48.8586, 2.3470]].map(([n, la, lo]) => `<button class="chip" data-st="${esc(n)}" data-lat="${la}" data-lon="${lo}">🚉 ${esc(n)}</button>`).join('')}</div>
      <button class="btn primary" id="it-go" ${busy ? 'disabled' : ''}>${busy ? '⏳ ' + esc(T('Calcul…')) : '🔎 ' + esc(T('Rechercher les trajets'))}</button></div>`;
    if (err) h += `<p class="note">${esc(err)}</p>`;
    if (res && res.length) {
      h += res.map((j, i) => cardHtml(j, i, now) + (i === sel ? detailHtml(j, now) : '')).join('');
      if (cursor) h += `<button class="btn" id="it-more">${esc(T('Trajets plus tard'))}</button>`;
    }
    h += `<p class="note">${esc(T('Calcul : Transitous (logiciel libre) avec les données officielles SNCF, Île-de-France Mobilités et Rémi ; trains de Toury, Voves, Étampes et Paris recoupés avec le temps réel SNCF.'))} <a href="https://transitous.org/sources/" target="_blank" rel="noopener">transitous.org/sources</a></p>`;
    return h;
  };

  let sugT = null, sugFor = null;
  RF.itiBind = function (el) {
    const $ = (s) => el.querySelector(s);
    const sug = $('#it-sug');
    const pick = (which, p) => { st[which] = p; save(); sug.innerHTML = ''; refresh(); };
    ['from', 'to'].forEach((which) => {
      const inp = $('#it-' + which); if (!inp) return;
      inp.addEventListener('focus', () => { if (which === 'from' && !st.from) inp.select(); });
      inp.addEventListener('input', () => {
        clearTimeout(sugT); const q = inp.value.trim(); sugFor = which;
        if (q.length < 3) { sug.innerHTML = ''; return; }
        sugT = setTimeout(async () => {
          try {
            const list = await root.Places.suggest(q, me() || (RF.settings && RF.settings.home) || null);
            if (sugFor !== which) return;
            sug.innerHTML = list.slice(0, 6).map((p, i) => `<div class="it-s" data-i="${i}">${esc(p.icon || '📍')} <b>${esc(p.name)}</b> <small>${esc(p.sub || '')}</small></div>`).join('');
            sug.querySelectorAll('.it-s').forEach((d) => { d.onclick = () => { const p = list[+d.dataset.i]; pick(which, { name: p.name + (p.sub ? ', ' + p.sub.split(',')[0] : ''), lat: p.lat, lon: p.lon }); }; });
          } catch (e) { sug.innerHTML = ''; }
        }, 350);
      });
    });
    const m = $('#it-me'); if (m) m.onclick = () => { st.from = null; save(); refresh(); };
    const sw = $('#it-swap'); if (sw) sw.onclick = () => { const a = st.from || me(); st.from = st.to; st.to = a; save(); res = null; refresh(); };
    el.querySelectorAll('[data-when]').forEach((b) => { b.onclick = () => { st.when = b.dataset.when; if (st.when !== 'now' && !st.time) st.time = ''; save(); refresh(); }; });
    const ti = $('#it-time'); if (ti) ti.onchange = () => { st.time = ti.value; };
    const c = $('#it-car'); if (c) c.onchange = () => { st.car = c.checked; save(); };
    el.querySelectorAll('[data-quick]').forEach((b) => { b.onclick = () => { const p = RF.settings[b.dataset.quick]; pick(st.to ? 'from' : 'to', { name: p.name, lat: p.lat, lon: p.lon }); }; });
    el.querySelectorAll('[data-st]').forEach((b) => { b.onclick = () => pick(st.to && !st.from ? 'from' : 'to', { name: b.dataset.st, lat: +b.dataset.lat, lon: +b.dataset.lon }); });
    const go = $('#it-go'); if (go) go.onclick = () => { if (ti) st.time = ti.value; plan(false); };
    const more = $('#it-more'); if (more) more.onclick = () => plan(true);
    el.querySelectorAll('[data-it]').forEach((d) => { d.onclick = () => { sel = sel === +d.dataset.it ? -1 : +d.dataset.it; refresh(); }; });
    const sm = $('#it-map'); if (sm) sm.onclick = () => showOnMap(res[sel]);
    const sy = $('#it-say'); if (sy) sy.onclick = () => { window.Speech && Speech.speak(summary(res[sel]), { interrupt: true }); };
  };

  /* --- carte : le trajet en couleurs (marche en pointillés) --- */
  function showOnMap(j) {
    const MV = typeof MapView !== 'undefined' ? MapView : root.MapView, map = MV && MV.map; if (!map || !j) return;
    const feats = [];
    let w = 180, e = -180, s = 90, n = -90;
    for (const l of j.legs) {
      if (!l.geom) continue;
      const c = decodePolyline(l.geom.p, l.geom.pr); if (c.length < 2) continue;
      c.forEach(([x, y]) => { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); });
      feats.push({ type: 'Feature', properties: { c: l.k === 'walk' ? '#64748b' : l.k === 'car' ? '#2563eb' : (l.color && l.color !== '#aaaaaa' ? l.color : '#7c3aed'), d: l.k === 'walk' ? 1 : 0 }, geometry: { type: 'LineString', coordinates: c } });
    }
    try {
      if (!map.getSource('rf-pt')) {
        map.addSource('rf-pt', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'rf-pt-casing', type: 'line', source: 'rf-pt', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 8 } });
        map.addLayer({ id: 'rf-pt-line', type: 'line', source: 'rf-pt', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 5 } });
        map.addLayer({ id: 'rf-pt-walk', type: 'line', source: 'rf-pt', filter: ['==', ['get', 'd'], 1], paint: { 'line-color': '#64748b', 'line-width': 4, 'line-dasharray': [1, 1.5] } });
      }
      map.getSource('rf-pt').setData({ type: 'FeatureCollection', features: feats });
      map.setFilter('rf-pt-line', ['==', ['get', 'd'], 0]);
    } catch (er) { /* style en cours de chargement */ }
    if (feats.length) { RF.hideSheet && RF.hideSheet(); MV.fitBounds({ w, e, s, n }, { padding: 60 }); toast && toast(T('Trajet affiché sur la carte. Touchez 🚆 Transports pour revenir.'), 3500); }
  }
  RF.itiClearMap = () => { try { MapView.map.getSource('rf-pt').setData({ type: 'FeatureCollection', features: [] }); } catch (e) { /* rien */ } };

  /* --- fiche d'un lieu : bouton « 🚆 En transports » --- */
  function hookPlace() {
    if (!RF.showPlace || RF.showPlace._pt) return !!RF.showPlace;
    const sp = RF.showPlace;
    RF.showPlace = function (p) {
      const r = sp.apply(this, arguments);
      try {
        const a = document.querySelector('#sheet .sheet-actions');
        if (a && p && p.lat && !a.querySelector('#pl-pt') && p.cat !== 'fuel' && p.cat !== 'charger') {
          const b = document.createElement('button'); b.className = 'btn'; b.id = 'pl-pt'; b.textContent = '🚆 ' + T('En transports'); b.style.flex = '.9';
          b.onclick = () => { st.to = { name: p.name, lat: p.lat, lon: p.lon }; st.from = null; st.when = 'now'; save(); RF.closePlace && RF.closePlace(); RF.transports.open('iti'); plan(false); };
          a.insertBefore(b, a.children[1] || null);
        }
      } catch (e) { /* fiche différente */ }
      return r;
    };
    RF.showPlace._pt = true; return true;
  }
  if (!hookPlace()) { let n = 0; const iv = setInterval(() => { if (hookPlace() || ++n > 40) clearInterval(iv); }, 250); }

  /* --- voix : « itinéraire en transports pour Châtelet » --- */
  RF.itiCommand = async function (text) {
    const v = parseVoice(text); if (!v) return false;
    const near = me() || (RF.settings && RF.settings.home) || null;
    const geo = async (q) => {
      const nq = norm(q);
      if (/^(la )?maison$|^chez moi$|^domicile$/.test(nq) && RF.settings && RF.settings.home) return RF.settings.home;
      if (/^(le )?travail$|^bureau$/.test(nq) && RF.settings && RF.settings.work) return RF.settings.work;
      const p = await root.Places.geocode(q, near); return { name: p.name + (p.sub ? ', ' + String(p.sub).split(',')[0] : ''), lat: p.lat, lon: p.lon };
    };
    try {
      st.to = await geo(v.to); st.from = v.from ? await geo(v.from) : null; st.when = 'now'; save();
    } catch (e) { const s = 'Je n’ai pas trouvé « ' + v.to + ' ».'; window.Speech && Speech.speak(s, { interrupt: true }); return { text: s }; }
    RF.transports && RF.transports.open('iti');
    const list = await plan(false);
    const s = list && list.length ? 'En transports vers ' + st.to.name + ' : ' + summary(list[0]) : (err || 'Aucun trajet trouvé.');
    if (list && list.length) { sel = 0; refresh(); }
    window.Speech && Speech.speak(s, { interrupt: true });
    return { text: s };
  };
  RF.itineraire = { plan, state: st, results: () => res, showOnMap };
})(typeof window !== 'undefined' ? window : globalThis);
