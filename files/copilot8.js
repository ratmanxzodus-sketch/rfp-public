/* RoadFusion Pulse 8.1 — « copilote ultime » : radar de pluie animé (RainViewer), détection des nids-de-poule
 * (accéléromètre), mode convoi (positions chiffrées, relais WebSocket ntfy) et sobriété.
 *
 *  • Radar de pluie : RainViewer, API gratuite (usage personnel), images des 2 dernières heures toutes les 10 min,
 *    zoom 7 au plus, palette « Universal Blue » (seule autorisée depuis le 1er janvier 2026), 100 requêtes/min par IP.
 *    Animation lente (1 image/s) à l'arrêt ; en roulant, seulement la dernière image (pas de redessin continu).
 *  • Nids-de-poule : capteur de mouvement écouté seulement au-dessus de 20 km/h ; un pic bref (> 0,8 g alors que le
 *    reste de la fenêtre est calme) propose « Signaler route dégradée » pendant 10 s. Rien n'est envoyé seul.
 *  • Convoi : « Créer un convoi » génère un code unique (sujet aléatoire + clé AES-GCM 128 bits). Les positions sont
 *    chiffrées sur le téléphone puis relayées par un serveur ntfy (ntfy.sh par défaut, modifiable) : le serveur ne voit
 *    que du texte chiffré. Les membres apparaissent sur la carte ; la voix annonce arrivées, écarts et arrêts.
 * Les fonctions de décision sont pures et testées (BumpDetector, convoyCode, parseCode, relative, gapAlert).
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /* ---------------- décisions (pures) ---------------- */
  /** Détecteur de choc : pic bref au milieu d'une fenêtre calme. push(magnitude m/s², t ms) → true si choc. */
  class BumpDetector {
    constructor(o) { this.o = Object.assign({ peak: 8, calm: 2.5, win: 24, cooldownMs: 45000 }, o); this.buf = []; this.last = -Infinity; }
    push(m, t) {
      const o = this.o;
      this.buf.push(m); if (this.buf.length > o.win) this.buf.shift();
      if (this.buf.length < o.win || m < o.peak || t - this.last < o.cooldownMs) return false;
      const s = this.buf.slice(0, -1).slice().sort((a, b) => a - b), med = s[Math.floor(s.length / 2)];
      if (med > o.calm) return false;                                  // secousses continues (pavés, chemin) : pas un nid-de-poule
      this.last = t; return true;
    }
  }
  /** Magnitude de l'accélération hors gravité (m/s²) à partir d'un DeviceMotionEvent. */
  function motionMag(e) {
    const a = e && e.acceleration;
    if (a && a.x != null) return Math.hypot(a.x, a.y, a.z);
    const g = e && e.accelerationIncludingGravity;
    if (g && g.x != null) return Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
    return 0;
  }

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64url(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 3) { const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0); s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : ''); } return s; }
  function unb64url(s) { const out = []; let buf = 0, bits = 0; for (const ch of s) { const v = B64.indexOf(ch); if (v < 0) return null; buf = (buf << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); } } return new Uint8Array(out); }
  /** Code de convoi : « RFC-<sujet 16>-<clé 22> » (sujet = canal du relais, clé = chiffrement, jamais envoyée). */
  function convoyCode(rand) {
    const r = rand || ((n) => { const a = new Uint8Array(n); (root.crypto || require('crypto').webcrypto).getRandomValues(a); return a; });
    const topic = b64url(r(12)).replace(/[-_]/g, 'x'), key = b64url(r(16));
    return `RFC-${topic}-${key}`;
  }
  /** Retrouve { topic, key } dans un code ou dans un message partagé qui le contient. */
  function parseCode(text) {
    const m = /RFC-([A-Za-z0-9]{16})-([A-Za-z0-9_-]{22})/.exec(String(text || ''));
    if (!m) return null;
    const key = unb64url(m[2]);
    return key && key.length === 16 ? { topic: 'rfconvoi' + m[1], key, code: m[0] } : null;
  }
  /** Position d'un membre par rapport à moi : { d, ahead (true/false/null), text } */
  function relative(me, o) {
    const d = G.haversine(me.lat, me.lon, o.lat, o.lon);
    let ahead = null;
    if (me.heading != null && !isNaN(me.heading) && (me.speed || 0) > 2 && d > 60) ahead = Math.abs(G.diff180(G.bearing(me.lat, me.lon, o.lat, o.lon) - me.heading)) < 90;
    const dist = d < 950 ? `${Math.max(50, Math.round(d / 50) * 50)} mètres` : `${String(Math.round(d / 100) / 10).replace('.', ',')} kilomètre${d >= 1950 ? 's' : ''}`;
    return { d, ahead, text: `${dist}${ahead == null ? '' : ahead ? ' devant vous' : ' derrière vous'}` };
  }
  /** Annonce d'écart : seuils 2, 5, 10 km (une fois chacun, réarmés quand l'écart redescend sous la moitié). */
  function gapAlert(state, d) {
    const S = [2000, 5000, 10000];
    state.done = state.done || {};
    S.forEach((s) => { if (state.done[s] && d < s / 2) delete state.done[s]; });
    const hit = S.filter((s) => d >= s && !state.done[s]).pop();
    if (hit == null) return null;
    S.filter((s) => s <= hit).forEach((s) => { state.done[s] = true; });
    return hit;
  }
  /** URL d'une image du radar (RainViewer, palette Universal Blue = 2, lissage, neige). */
  const rainTile = (host, path) => `${host}${path}/256/{z}/{x}/{y}/2/1_1.png`;

  const api = { BumpDetector, motionMag, convoyCode, parseCode, relative, gapAlert, rainTile, b64url, unb64url };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Copilot8 = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, store, Speech } = UI;
  const moving = () => S.me && (S.me.speed || 0) * 3.6 > 30;

  /* ======== 1) radar de pluie ======== */
  const Rain = { on: false, frames: [], idx: 0, timer: 0, t: 0, ids: [] };
  async function rainLoad() {
    const r = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const past = ((j.radar && j.radar.past) || []).slice(-6);          // la dernière heure : 6 images (peu de tuiles, peu de requêtes)
    if (!past.length) throw new Error('aucune image');
    Rain.host = j.host || 'https://tilecache.rainviewer.com'; Rain.frames = past; Rain.t = Date.now();
  }
  function rainRemove() {
    const m = MapView.map; if (!m) return;
    Rain.ids.forEach((id) => { try { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); } catch (e) { /* ignoré */ } });
    Rain.ids = [];
  }
  function rainInstall() {
    const m = MapView.map; if (!m || !Rain.frames.length) return;
    rainRemove();
    const before = (m.getStyle().layers || []).find((l) => /^rf-/.test(l.id));
    Rain.frames.forEach((f, i) => {
      const id = 'rf-rain-' + i;
      m.addSource(id, { type: 'raster', tiles: [rainTile(Rain.host, f.path)], tileSize: 256, maxzoom: 7, attribution: 'Radar de pluie : <a href="https://www.rainviewer.com">RainViewer</a>' });
      m.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': i === Rain.frames.length - 1 ? 0.6 : 0, 'raster-fade-duration': 0 } }, before && before.id);
      Rain.ids.push(id);
    });
    Rain.idx = Rain.frames.length - 1;
    const f = Rain.frames[Rain.idx], el = $('#rain-time');
    if (el && f) el.textContent = new Date(f.time * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  function rainStep() {
    const m = MapView.map; if (!m || !Rain.on || !Rain.ids.length) return;
    // en roulant ou en petite fenêtre : la dernière image seulement (anti-surchauffe)
    const still = !moving() && !document.hidden && !($('#app') && $('#app').classList.contains('mini'));
    const next = still ? (Rain.idx + 1) % Rain.ids.length : Rain.ids.length - 1;
    if (next !== Rain.idx) {
      try { m.setPaintProperty(Rain.ids[Rain.idx], 'raster-opacity', 0); m.setPaintProperty(Rain.ids[next], 'raster-opacity', 0.6); } catch (e) { /* style en cours de changement */ }
      Rain.idx = next;
      const f = Rain.frames[next], el = $('#rain-time');
      if (el && f) el.textContent = new Date(f.time * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    if (Date.now() - Rain.t > 10 * 60e3) { rainLoad().then(rainInstall).catch(() => {}); }   // nouvelles images toutes les 10 min
  }
  RF.setRain = async function (on) {
    Rain.on = on; clearInterval(Rain.timer);
    const b = $('#btn-rain'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    let tag = $('#rain-tag');
    if (!on) { rainRemove(); if (tag) tag.remove(); return; }
    try {
      if (!Rain.frames.length || Date.now() - Rain.t > 10 * 60e3) await rainLoad();
      if (!tag) { tag = document.createElement('div'); tag.id = 'rain-tag'; tag.innerHTML = '🌧️ Pluie · <span id="rain-time"></span>'; $('#app').appendChild(tag); }
      rainInstall();
      Rain.timer = setInterval(rainStep, 1000);
      RF.log && RF.log('météo', `radar de pluie : ${Rain.frames.length} images (RainViewer)`);
    } catch (e) { Rain.on = false; if (b) b.classList.remove('on'); toast('Radar de pluie indisponible (réseau ou RainViewer).', 3500); }
  };
  MapView.on && MapView.on('styleready', () => { if (Rain.on) setTimeout(rainInstall, 60); });

  /* ======== 2) nids-de-poule ======== */
  const bump = new BumpDetector();
  let motionOn = false, lastTouch = 0, bumpAt = null;
  const onTouch = () => { lastTouch = Date.now(); };
  document.addEventListener('touchstart', onTouch, { passive: true, capture: true });
  function onMotion(e) {
    if (Date.now() - lastTouch < 3000) return;                       // téléphone manipulé : pas une secousse de la route
    if (bump.push(motionMag(e), Date.now())) bumpFound();
  }
  // 9.0 : passe par la centrale de capteurs (5 Hz, coupée à l'arrêt) quand elle existe — un seul écouteur pour tout
  let hubSub = null;
  function armMotion() {
    if (RF.sensors) {
      if (!hubSub && settings.potholes !== false) hubSub = RF.sensors.subscribe((peak, t) => { if ((S.me && (S.me.speed || 0) * 3.6 >= 20) && bump.push(peak, t)) bumpFound(); });
      else if (hubSub && settings.potholes === false) { hubSub(); hubSub = null; }
      return;
    }
    const want = settings.potholes !== false && S.me && (S.me.speed || 0) * 3.6 >= 20 && !document.hidden;
    if (want && !motionOn && 'DeviceMotionEvent' in window) { window.addEventListener('devicemotion', onMotion, { passive: true }); motionOn = true; }
    else if (!want && motionOn) { window.removeEventListener('devicemotion', onMotion); motionOn = false; }
  }
  function bumpFound() {
    if (!S.me) return;
    bumpAt = { lat: S.me.lat, lon: S.me.lon, heading: S.me.heading, t: Date.now() };
    let el = $('#bumpbar');
    if (!el) { el = document.createElement('div'); el.id = 'bumpbar'; ($('#bstack') || $('#app')).appendChild(el); }
    el.innerHTML = '<span>🕳️ Choc détecté</span><button class="btn small primary" id="bump-yes">Signaler route dégradée</button><button class="round small" id="bump-no" aria-label="Ignorer">✕</button>';
    el.classList.add('show'); RF.layout && RF.layout();
    Speech.vibrate && Speech.vibrate(40);
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 10000);
    $('#bump-yes').onclick = () => {
      el.classList.remove('show');
      const ts = RF.report('hazard', { sub: 'roadbad', lat: bumpAt.lat, lon: bumpAt.lon, heading: bumpAt.heading });
      RF.undoBar ? RF.undoBar('Route dégradée', ts) : toast('Route dégradée signalée');
      Speech.speak('Route dégradée signalée', { interrupt: false });
    };
    $('#bump-no').onclick = () => el.classList.remove('show');
    RF.log && RF.log('chaussée', 'choc détecté (proposition de signalement)');
  }
  RF._bumpTest = bumpFound;                                           // crochet de test

  /* ======== 3) convoi ========
   * Deux relais possibles (positions toujours chiffrées avant l'envoi) :
   *  • Firebase Realtime Database (recommandé) : adresse de votre base dans Réglages (offre gratuite Spark).
   *    Écriture : PUT <base>/rfconvoi/<sujet>/<membre>.json ; écoute : EventSource (flux temps réel de Firebase).
   *  • ntfy.sh (sans compte, par défaut) : WebSocket ; serveur public limité en nombre de messages, donc envois
   *    espacés (20 s en roulant) — pour un long trajet, ajoutez une base Firebase. */
  const C = { code: null, topic: null, key: null, ws: null, es: null, id: null, name: '', members: {}, markers: {}, lastPub: 0, lastPos: null, retry: 0, gap: {}, said: {}, limited: false };
  const server = () => String(settings.convoyServer || 'https://ntfy.sh').replace(/\/+$/, '');
  const fbase = () => String(settings.convoyDb || '').trim().replace(/\/+$/, '');
  const relay = () => (fbase() ? 'firebase' : 'ntfy');
  const relayName = () => (relay() === 'firebase' ? 'votre base Firebase' : server().replace(/^https?:\/\//, ''));
  const pubGap = () => (relay() === 'firebase' ? 5000 : 20000);
  async function cryptoKey() { if (!C.ck) C.ck = await crypto.subtle.importKey('raw', C.key, 'AES-GCM', false, ['encrypt', 'decrypt']); return C.ck; }
  async function seal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(), new TextEncoder().encode(JSON.stringify(obj))));
    return 'rf1.' + b64url(iv) + '.' + b64url(ct);
  }
  async function unseal(txt) {
    const p = String(txt || '').split('.'); if (p[0] !== 'rf1' || p.length !== 3) return null;
    try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(p[1]) }, await cryptoKey(), unb64url(p[2])))); } catch (e) { return null; }
  }
  async function publish(kind) {
    if (!C.topic || !S.me) return;
    const me = S.me;
    C.lastPub = Date.now(); C.lastPos = { lat: me.lat, lon: me.lon };
    try {
      if (kind === 'bye' && relay() === 'firebase') { await fetch(`${fbase()}/rfconvoi/${C.topic}/${C.id}.json`, { method: 'PUT', body: 'null' }); return; }
      const msg = await seal({ id: C.id, n: C.name, k: kind || 'pos', lat: +me.lat.toFixed(5), lon: +me.lon.toFixed(5), h: me.heading != null && !isNaN(me.heading) ? Math.round(me.heading) : null, v: Math.round((me.speed || 0) * 3.6), dest: S.dest ? S.dest.name : null, t: Date.now() });
      const r = relay() === 'firebase'
        ? await fetch(`${fbase()}/rfconvoi/${C.topic}/${C.id}.json`, { method: 'PUT', body: JSON.stringify(msg) })
        : await fetch(`${server()}/${C.topic}?cache=no`, { method: 'POST', body: msg });           // requête simple (pas d'en-tête ajouté)
      if (r.status === 429 && !C.limited) { C.limited = true; toast('Convoi : le relais public ntfy.sh limite les envois. Pour un long trajet, ajoutez une base Firebase (Réglages › Convoi).', 6000); }
      if ((r.status === 401 || r.status === 403) && relay() === 'firebase') toast('Convoi : Firebase refuse l’écriture (règles de la base).', 5000);
    } catch (e) { /* hors réseau : la prochaine position partira */ }
  }
  async function receive(m) {
    if (!m || !m.id || m.id === C.id) return;
    const known = C.members[m.id];
    if (m.k === 'bye') { if (known) { say(`${known.n || 'Un membre'} a quitté le convoi.`); removeMember(m.id); } return; }
    C.members[m.id] = Object.assign(known || {}, m, { seen: Date.now(), still: m.v < 3 ? (known && known.still) || Date.now() : 0 });
    if (!known) { say(`${m.n || 'Un nouveau membre'} a rejoint le convoi.`); if (Date.now() - C.lastPub > 3000) publish('pos'); }
    drawMember(C.members[m.id]); renderConvoy();
  }
  function connect() {
    if (!C.topic) return;
    try { if (C.ws) C.ws.close(); if (C.es) C.es.close(); } catch (e) { /* ignoré */ }
    C.ws = C.es = null;
    if (relay() === 'firebase') {
      const es = new EventSource(`${fbase()}/rfconvoi/${C.topic}.json`);
      C.es = es;
      const onData = async (ev) => {
        let j; try { j = JSON.parse(ev.data); } catch (e) { return; }
        if (!j) return;
        const path = String(j.path || '/');
        if (path === '/') { const all = j.data || {}; for (const id of Object.keys(all)) { if (all[id] == null) { if (C.members[id]) removeMember(id); } else await receive(await unseal(all[id])); } }
        else { const id = path.split('/')[1]; if (j.data == null) { if (C.members[id]) { say(`${C.members[id].n || 'Un membre'} a quitté le convoi.`); removeMember(id); } } else await receive(await unseal(j.data)); }
      };
      es.addEventListener('put', onData); es.addEventListener('patch', onData);
      es.onopen = () => { C.retry = 0; publish('hello'); renderConvoy(); };
      es.onerror = () => renderConvoy();                                   // EventSource se reconnecte tout seul
      return;
    }
    const ws = new WebSocket(server().replace(/^http/, 'ws') + `/${C.topic}/ws`);
    C.ws = ws;
    ws.onopen = () => { C.retry = 0; publish('hello'); renderConvoy(); };
    ws.onmessage = async (ev) => { let j; try { j = JSON.parse(ev.data); } catch (e) { return; } if (j.event === 'message') await receive(await unseal(j.message)); };
    ws.onclose = () => { if (C.ws !== ws || !C.topic) return; C.retry = Math.min(6, C.retry + 1); setTimeout(connect, 2000 * Math.pow(2, C.retry)); };
  }
  function say(t) { if (settings.convoyVoice === false) return; Speech.speak(t, { interrupt: false }); RF.log && RF.log('convoi', t); }
  function drawMember(m) {
    if (!MapView.map || !root.maplibregl || !root.maplibregl.Marker) return;
    let mk = C.markers[m.id];
    if (!mk) {
      const el = document.createElement('div'); el.className = 'convoy-pin';
      el.innerHTML = `<span>🚗</span><b>${esc((m.n || '?').slice(0, 12))}</b>`;
      el.onclick = (e) => { e.stopPropagation(); RF.showConvoy(m.id); };
      mk = C.markers[m.id] = new root.maplibregl.Marker({ element: el }).setLngLat([m.lon, m.lat]).addTo(MapView.map);
    } else mk.setLngLat([m.lon, m.lat]);
  }
  function removeMember(id) { if (C.markers[id]) { C.markers[id].remove(); delete C.markers[id]; } delete C.members[id]; delete C.gap[id]; renderConvoy(); }
  function startConvoy(code, name) {
    const p = parseCode(code); if (!p) return false;
    leaveConvoy(true);
    Object.assign(C, { code: p.code, topic: p.topic, key: p.key, ck: null, name: (name || settings.convoyName || 'Moi').slice(0, 20), id: (store.get('convoy.id', null) || b64url(crypto.getRandomValues(new Uint8Array(6)))) });
    store.set('convoy.id', C.id); store.set('convoy.code', C.code); settings.convoyName = C.name; RF.saveSettings && RF.saveSettings();
    connect(); renderConvoy();
    return true;
  }
  function leaveConvoy(silent) {
    if (C.topic && !silent) publish('bye');
    try { if (C.ws) { const w = C.ws; C.ws = null; w.close(); } if (C.es) { const e2 = C.es; C.es = null; e2.close(); } } catch (e) { /* ignoré */ }
    Object.keys(C.markers).forEach(removeMember);
    Object.assign(C, { code: null, topic: null, key: null, ck: null, members: {}, gap: {}, said: {} });
    if (!silent) store.set('convoy.code', null);
    renderConvoy();
  }
  RF.convoy = { start: startConvoy, leave: leaveConvoy, state: C, publish, seal, unseal, receive };
  /** Toutes les secondes (avec la position) : envoi de ma position et annonces du convoi. */
  function convoyTick(me) {
    if (!C.topic || !me) return;
    const now = Date.now(), v = (me.speed || 0) * 3.6;
    const moved = C.lastPos ? G.haversine(C.lastPos.lat, C.lastPos.lon, me.lat, me.lon) : 1e9;
    if ((v > 5 && now - C.lastPub > pubGap() && moved > 25) || now - C.lastPub > (relay() === 'firebase' ? 30000 : 90000)) publish('pos');
    for (const id of Object.keys(C.members)) {
      const m = C.members[id];
      if (now - m.seen > 180e3) { say(`${m.n || 'Un membre'} n’envoie plus sa position.`); removeMember(id); continue; }
      const r = relative(me, m);
      const g = C.gap[id] = C.gap[id] || {};
      const hit = gapAlert(g, r.d);
      if (hit && now - (C.said[id + 'gap'] || 0) > 120e3) { C.said[id + 'gap'] = now; say(`${m.n || 'Votre convoi'} est maintenant à ${r.text}.`); }
      if (m.still && now - m.still > 120e3 && !C.said[id + 'still' + m.still]) { C.said[id + 'still' + m.still] = true; say(`${m.n || 'Un membre'} est arrêté depuis deux minutes, à ${r.text}.`); }
    }
  }
  function renderConvoy() {
    const b = $('#btn-convoy'); if (b) b.classList.toggle('on', !!C.topic);
    const box = $('#cv-members'); if (!box) return;
    const me = S.me;
    const list = Object.values(C.members);
    box.innerHTML = list.length ? list.map((m) => `<div class="cv-row"><span>🚗 <b>${esc(m.n || '?')}</b>${me ? ' · ' + esc(relative(me, m).text) : ''}${m.v != null ? ' · ' + m.v + ' km/h' : ''}</span><button class="linkbtn" data-cvgo="${esc(m.id)}">Rejoindre</button></div>`).join('')
      : `<div class="note">${(C.ws && C.ws.readyState === 1) || (C.es && C.es.readyState === 1) ? 'Connecté. En attente des autres téléphones…' : 'Connexion au relais…'}</div>`;
    box.querySelectorAll('[data-cvgo]').forEach((x) => (x.onclick = () => { const m = C.members[x.dataset.cvgo]; if (m) { RF.hideSheet(); RF.previewTo({ name: m.n || 'Convoi', sub: 'Membre du convoi', lat: m.lat, lon: m.lon, icon: '🚗' }); } }));
  }
  /** 8.2 : copie dans le presse-papiers (navigator.clipboard, sinon ancienne méthode de la WebView). */
  async function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); return true; } } catch (e) { /* refusé : méthode de secours */ }
    try {
      const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;left:0;top:0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }
  RF.copyText = copyText;
  RF.showConvoy = function () {
    const shareTxt = () => `Rejoins mon convoi RoadFusion Pulse : ouvre RoadFusion Pulse › Calques › 🚐 Convoi › « Rejoindre », puis colle ce message (le code y est) : ${C.code}`;
    RF.showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">🚐 Convoi</div><button class="round" id="cv-x" aria-label="Fermer" data-icon="close"></button></div>
      ${C.topic ? `<div class="sheet-sub">Convoi actif · vous êtes « ${esc(C.name)} »</div>
        <div class="cv-code"><code id="cv-codetxt">${esc(C.code)}</code><button class="btn small" id="cv-copy">📋 Copier le code</button></div><div id="cv-members"></div>
        <div class="sheet-actions"><button class="btn primary" id="cv-share">📤 Partager le lien</button><button class="btn" id="cv-leave">Quitter</button></div>`
      : `<div class="form"><label>Mon nom dans le convoi <input id="cv-name" maxlength="20" value="${esc(settings.convoyName || '')}" placeholder="Ex. : Kou"></label>
        <label>Code reçu (pour rejoindre) <input id="cv-code" placeholder="RFC-…" autocomplete="off" spellcheck="false"></label></div>
        <div class="sheet-actions"><button class="btn primary" id="cv-new">Créer un convoi</button><button class="btn" id="cv-join">Rejoindre</button></div>`}
      <div class="form"><label>Relais Firebase (facultatif, recommandé pour les longs trajets) <input id="cv-db" value="${esc(settings.convoyDb || '')}" placeholder="https://mon-projet-default-rtdb.europe-west1.firebasedatabase.app" autocomplete="off" spellcheck="false"></label></div>
      <p class="note">Positions chiffrées sur le téléphone (AES-GCM) puis relayées par ${esc(relayName())} : le relais ne peut pas les lire. Tous les membres doivent utiliser le même relais. ${relay() === 'firebase' ? 'Envoi toutes les 5 s en roulant.' : 'Relais public ntfy.sh : envoi toutes les 20 s (limite du serveur gratuit).'} La voix annonce les arrivées, les écarts (2, 5, 10 km) et les arrêts.<br>Firebase : créez une base « Realtime Database » (offre gratuite), règles : <code>{"rules":{"rfconvoi":{"$c":{".read":true,".write":true}}}}</code>.</p>`);
    $('#cv-db').onchange = () => { settings.convoyDb = $('#cv-db').value.trim(); RF.saveSettings && RF.saveSettings(); if (C.topic) connect(); RF.showConvoy(); };
    $('#cv-x').onclick = () => RF.hideSheet();
    if (C.topic) {
      renderConvoy();
      $('#cv-copy').onclick = async () => {
        const ok = await copyText(C.code);
        $('#cv-copy').textContent = ok ? '✅ Copié' : '📋 Copier le code';
        toast(ok ? 'Code copié : collez-le dans un SMS.' : 'Copie impossible : sélectionnez le code à la main.', 2600);
        if (!ok) { const r = document.createRange(); r.selectNodeContents($('#cv-codetxt')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      };
      $('#cv-share').onclick = () => (RF.shareText ? RF.shareText(shareTxt(), 'Convoi RoadFusion Pulse') : navigator.clipboard && navigator.clipboard.writeText(shareTxt()));
      $('#cv-leave').onclick = () => { leaveConvoy(false); RF.showConvoy(); };
    } else {
      $('#cv-new').onclick = () => { startConvoy(convoyCode(), $('#cv-name').value.trim()); RF.showConvoy(); };
      $('#cv-join').onclick = () => { if (!startConvoy($('#cv-code').value, $('#cv-name').value.trim())) { toast('Code de convoi introuvable dans ce texte.', 3000); return; } RF.showConvoy(); };
    }
  };
  // reprise automatique du convoi en cours après un redémarrage de l'application
  setTimeout(() => { const c = store.get('convoy.code', null); if (c && !C.topic) startConvoy(c, settings.convoyName); }, 2500);
  window.addEventListener('pagehide', () => { if (C.topic) publish('pos'); });

  /* ======== boutons et rythme ======== */
  function buttons() {
    const fabs = $('#fabs');
    if (false && fabs && !$('#btn-rain')) {                            // 11.0 : plus de bouton radar (pastille météo + Calques)
      const b = document.createElement('button'); b.className = 'fab'; b.id = 'btn-rain'; b.setAttribute('aria-label', 'Météo : radar de pluie'); b.title = 'Météo'; b.innerHTML = '<span style="font-size:22px">🌧️</span>';
      b.onclick = () => RF.setRain(!Rain.on);
      fabs.insertBefore(b, $('#btn-camera') || fabs.firstChild);
    }
    const ls = $('#layersheet .box');
    if (ls && !$('#lay-copilot')) {
      const d = document.createElement('div'); d.id = 'lay-copilot'; d.className = 'lay-extra';
      d.innerHTML = '<button class="btn" id="lay-rain">🌧️ Radar de pluie</button><button class="btn" id="btn-convoy">🚐 Convoi</button>';
      ls.insertBefore(d, $('#closelayers'));
      $('#lay-rain').onclick = () => { $('#closelayers').click(); RF.setRain(!Rain.on); };
      $('#btn-convoy').onclick = () => { $('#closelayers').click(); RF.showConvoy(); };
    }
  }
  buttons();
  RF.copilot8Tick = function (me) {
    armMotion();
    try { convoyTick(me); } catch (e) { RF.log && RF.log('convoi', String(e.message || e)); }
  };
  document.addEventListener('visibilitychange', () => { armMotion(); });
})(typeof window !== 'undefined' ? window : globalThis);
