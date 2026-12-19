/* RoadFusion Pulse 8.4 — synchronisation communautaire entre tous les téléphones RoadFusion Pulse, 3 fois par jour.
 *
 *  Rien à configurer : activée par défaut. À 7 h, 13 h et 19 h (heure du téléphone) — ou à la première ouverture
 *  de l'application après l'une de ces heures —, chaque téléphone :
 *    1. récupère ce que les autres ont publié depuis la dernière fois (12 h au plus) ;
 *    2. publie ce qu'il a de nouveau.
 *  Ce qui est partagé (rien d'autre) :
 *    • ses signalements durables : route dégradée / nid-de-poule (gardé 7 jours), travaux (3 jours), danger sur la
 *      chaussée (24 h). Les accidents, bouchons, véhicules arrêtés et contrôles ne sont PAS partagés : ils sont
 *      périmés bien avant la synchronisation suivante (et les contrôles relèvent de règles légales strictes) ;
 *    • les récits de lieux et traductions déjà générés par l'IA → les autres n'ont plus à payer ces requêtes.
 *  Transport : relais public ntfy.sh (sans compte), messages chiffrés AES-GCM et compressés ; un identifiant
 *  aléatoire par téléphone (aucun nom, aucune trace de trajet). Tout ce qui arrive est vérifié (types, tailles,
 *  coordonnées) et traité comme une source communautaire : un danger n'est affiché qu'avec 2 téléphones
 *  différents ou une autre source ; une route dégradée ou des travaux le sont dès un signalement.
 *  Limite : sans code natif, la synchronisation se fait quand l'application est ouverte (ou en petite fenêtre).
 */
(function (root) {
  'use strict';
  const SLOTS = [7, 13, 19];
  const SHARE_TTL = { roadbad: 7 * 86400e3, roadwork: 3 * 86400e3, hazard: 86400e3, noentry: 90 * 86400e3, accident: 3 * 3600e3, jam: 3600e3, stopped: 2 * 3600e3 };   // 10.4 : accident, bouchon, véhicule arrêté aussi   // 10.3 : sens interdits 90 jours
  const MAX_MSG = 3500, MAX_MSGS = 8, MAX_V = 1500;

  /* ---------- décisions (pures, testées) ---------- */
  /** Heure (ms) du dernier créneau passé (7 h, 13 h, 19 h, heure locale) à l'instant `now`. */
  function lastSlot(now) {
    const d = new Date(now);
    for (let back = 0; back < 2; back++) {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
      for (let i = SLOTS.length - 1; i >= 0; i--) { const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), SLOTS[i]).getTime(); if (t <= now) return t; }
    }
    return now - 86400e3;
  }
  /** Synchronisation due ? (jamais faite, ou faite avant le dernier créneau) */
  const isDue = (last, now) => !last || last < lastSlot(now);
  /** Prochain créneau (pour l'affichage). */
  function nextSlot(now) { const d = new Date(now); for (let k = 0; k < 2; k++) for (const h of SLOTS) { const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, h).getTime(); if (t > now) return t; } return now + 86400e3; }
  const kindOf = (r) => (r.sub === 'roadbad' || r.sub === 'noentry' ? r.sub : r.type);
  const shareable = (r) => !!SHARE_TTL[kindOf(r)];
  const clean = (s, n) => String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+/gi, '').replace(/[<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  /** Valide un signalement reçu ; renvoie la version propre ou null. */
  function validReport(r, now) {
    if (!r || typeof r !== 'object') return null;
    const type = ['hazard', 'roadwork', 'accident', 'jam', 'stopped'].includes(r.type) ? r.type : null; if (!type) return null;
    const sub = r.sub === 'roadbad' || r.sub === 'noentry' ? r.sub : null;
    const lat = +r.lat, lon = +r.lon, ts = +r.ts;
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180 || !isFinite(ts)) return null;
    const ttl = SHARE_TTL[sub || type];
    if (ts > now + 600e3 || now - ts > ttl) return null;
    return { type, sub, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, ts, heading: isFinite(+r.heading) && r.heading != null ? Math.round(+r.heading) % 360 : null, by: clean(r.by, 16) || '?' };
  }
  /** Valide une entrée de cache IA reçue (récit ou traduction). */
  function validCache(c) {
    if (!c || typeof c !== 'object' || !['recit', 'trad'].includes(c.kind)) return null;
    const v = clean(c.v, MAX_V), q = clean(c.q, 600);
    if (v.length < 2 || !q) return null;
    return { kind: c.kind, lang: ['fr-FR', 'en-US', 'ja-JP', 'hmn'].includes(c.lang) ? c.lang : 'fr-FR', q, poi: clean(c.poi, 200), v };
  }
  /** Découpe une liste en paquets dont le JSON tient sous `max` octets (avant chiffrement). */
  function packs(items, max) {
    const out = []; let cur = [], size = 2;
    for (const it of items) {
      const n = JSON.stringify(it).length + 1;
      if (n > max) continue;
      if (size + n > max && cur.length) { out.push(cur); cur = []; size = 2; }
      cur.push(it); size += n;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  /* ---------- chiffrement + compression ---------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 3) { const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0); s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : ''); } return s; }
  function unb64(s) { const out = []; let buf = 0, bits = 0; for (const ch of s) { const v = B64.indexOf(ch); if (v < 0) return null; buf = (buf << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); } } return new Uint8Array(out); }
  const KEY_B64 = 'Uk9BREZVU0lPTi1DT01NVU5BVVRFLTIwMjYtdjE';   // clé commune de l'application (16 premiers octets)
  const crypto_ = () => root.crypto || (typeof require !== 'undefined' ? require('crypto').webcrypto : null);
  let ckey = null;
  async function key() { if (!ckey) ckey = await crypto_().subtle.importKey('raw', unb64(KEY_B64).slice(0, 16), 'AES-GCM', false, ['encrypt', 'decrypt']); return ckey; }
  async function streamBytes(bytes, Ctor, fmt) { const s = new Blob([bytes]).stream().pipeThrough(new Ctor(fmt)); return new Uint8Array(await new Response(s).arrayBuffer()); }
  async function seal(obj) {
    let data = new TextEncoder().encode(JSON.stringify(obj)), z = 0;
    if (typeof CompressionStream !== 'undefined') { data = await streamBytes(data, CompressionStream, 'deflate-raw'); z = 1; }
    const iv = crypto_().getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto_().subtle.encrypt({ name: 'AES-GCM', iv }, await key(), data));
    return `rfs1.${z}.${b64(iv)}.${b64(ct)}`;
  }
  async function unseal(txt) {
    const p = String(txt || '').split('.'); if (p[0] !== 'rfs1' || p.length !== 4) return null;
    try {
      let data = new Uint8Array(await crypto_().subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[2]) }, await key(), unb64(p[3])));
      if (p[1] === '1') { if (typeof DecompressionStream === 'undefined') return null; data = await streamBytes(data, DecompressionStream, 'deflate-raw'); }
      if (data.length > 200000) return null;
      return JSON.parse(new TextDecoder().decode(data));
    } catch (e) { return null; }
  }

  const api = { SLOTS, SHARE_TTL, lastSlot, isDue, nextSlot, shareable, validReport, validCache, packs, seal, unseal };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RFSync = api;

  /* ---------- intégration ---------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, settings = RF.settings, { store, $, esc, toast } = UI;
  const SERVER = 'https://ntfy.sh', TOPIC = 'roadfusion-communaute-v1-7q2k9x4m8w3z';
  const me = store.get('sync.id', null) || (() => { const id = b64(crypto_().getRandomValues(new Uint8Array(9))); store.set('sync.id', id); return id; })();
  let busy = false;

  /** Un signalement de l'utilisateur à partager à la prochaine synchronisation. */
  RF.shareQueue = function (r) {
    if (settings.syncOn === false || !shareable(r)) return;
    const q = store.get('sync.out', []);
    q.push({ type: r.type, sub: r.sub || null, lat: r.lat, lon: r.lon, ts: r.ts, heading: r.heading, by: me });
    store.set('sync.out', q.slice(-200));
  };
  /** Récits et traductions générés ici : partagés aux autres (ils n'auront pas à payer la requête). */
  if (root.AI && AI.SemCache && !AI.SemCache._syncWrapped) {
    const put0 = AI.SemCache.put.bind(AI.SemCache);
    AI.SemCache.put = async function (o, v, permanent) {
      const r = await put0(o, v, permanent);
      if (permanent && o && ['recit', 'trad'].includes(o.kind) && !o._fromSync && settings.syncOn !== false) {
        const q = store.get('sync.cache', []);
        q.push({ kind: o.kind, lang: o.lang || AI.curLang(), q: String(o.q || '').slice(0, 600), poi: String(o.poi || '').slice(0, 200), v: String(v).slice(0, MAX_V) });
        store.set('sync.cache', q.slice(-150));
      }
      return r;
    };
    AI.SemCache._syncWrapped = true;
  }

  /** Signalements reçus encore valables, en événements pour la fusion (source « rfshare »). */
  RF.sharedEvents = function () {
    const now = Date.now();
    const list = store.get('sync.in', []).map((r) => validReport(r, now)).filter((r) => r && r.sub !== 'noentry');   // sens interdits : pour l'itinéraire, pas des alertes
    return list.map((r) => ({
      id: 'rs' + r.by + r.ts, source: 'rfshare', type: r.type, lat: r.lat, lon: r.lon, ts: r.ts,
      text: r.sub === 'roadbad' ? 'Route dégradée (nid-de-poule) — utilisateur RoadFusion Pulse' : ({ roadwork: 'Travaux', accident: 'Accident', jam: 'Bouchon', stopped: 'Véhicule arrêté' }[r.type] || 'Danger sur la chaussée') + ' — utilisateur RoadFusion Pulse',
      meta: { heading: r.heading, sub: r.sub, by: r.by, shared: true },
    }));
  };

  async function pull(since) {
    const r = await fetch(`${SERVER}/${TOPIC}/json?poll=1&since=${since}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('relais HTTP ' + r.status);
    const lines = (await r.text()).split('\n').filter(Boolean).slice(-400);
    const now = Date.now(), inList = store.get('sync.in', []), seen = new Set(inList.map((x) => x.by + ':' + x.ts));
    let reports = 0, stories = 0;
    for (const l of lines) {
      let j; try { j = JSON.parse(l); } catch (e) { continue; }
      if (j.event !== 'message' || typeof j.message !== 'string' || j.message.length > 6000) continue;
      const m = await unseal(j.message); if (!m || m.v !== 1 || m.a === me) continue;
      if ((m.p || m.d) && RF.markersIngest) RF.markersIngest({ p: Array.isArray(m.p) ? m.p.slice(0, 300) : [], d: Array.isArray(m.d) ? m.d.slice(0, 300) : [] });   // 8.5 : marqueurs
      for (const x of (Array.isArray(m.r) ? m.r : []).slice(0, 100)) { const v = validReport(x, now); if (v && !seen.has(v.by + ':' + v.ts)) { seen.add(v.by + ':' + v.ts); inList.push(v); reports++; } }
      for (const x of (Array.isArray(m.c) ? m.c : []).slice(0, 60)) {
        const c = validCache(x); if (!c || !root.AI) continue;
        const o = { kind: c.kind, lang: c.lang, q: c.q, poi: c.poi, _fromSync: true };
        if (!(await AI.SemCache.get(o, 1))) { await AI.SemCache.put(o, c.v, true); stories++; }
      }
    }
    store.set('sync.in', inList.filter((x) => validReport(x, now)).slice(-800));
    return { reports, stories };
  }
  async function push() {
    const now = Date.now();
    const out = store.get('sync.out', []).filter((x) => validReport(x, now));
    const cache = store.get('sync.cache', []);
    // 8.5 : marqueurs épinglés et en direct encore valables + suppressions, republiés à chaque créneau (relais : 12 h de mémoire)
    const g = RF.markersGossip ? RF.markersGossip() : { p: [], d: [] };
    const items = out.map((x) => ({ r: x })).concat(cache.map((x) => ({ c: x })), g.p.map((x) => ({ p: x })), g.d.map((x) => ({ d: x })));
    if (!items.length) return 0;
    let sent = 0;
    for (const p of packs(items, MAX_MSG).slice(0, MAX_MSGS)) {
      const msg = await seal({ v: 1, a: me, t: now, r: p.filter((x) => x.r).map((x) => x.r), c: p.filter((x) => x.c).map((x) => x.c), p: p.filter((x) => x.p).map((x) => x.p), d: p.filter((x) => x.d).map((x) => x.d) });
      if (msg.length > 4000) continue;
      const r = await fetch(`${SERVER}/${TOPIC}`, { method: 'POST', body: msg });
      if (r.status === 429) break;                                    // relais saturé : le reste partira au prochain créneau
      if (!r.ok) throw new Error('relais HTTP ' + r.status);
      sent += p.length;
      p.forEach((x) => { if (x.r) { const i = out.indexOf(x.r); if (i >= 0) out.splice(i, 1); } else if (x.c) { const i = cache.indexOf(x.c); if (i >= 0) cache.splice(i, 1); } });
    }
    store.set('sync.out', out); store.set('sync.cache', cache);
    return sent;
  }
  /** Synchronisation maintenant (force = même hors créneau). */
  RF.syncNow = async function (force) {
    if (busy || settings.syncOn === false || !navigator.onLine) return null;
    const st = store.get('sync.state', {});
    if (!force && !isDue(st.last, Date.now())) return null;
    busy = true;
    try {
      const since = st.lastPull ? Math.max(Math.floor(st.lastPull / 1000) - 120, Math.floor(Date.now() / 1000) - 12 * 3600) : '12h';
      const got = await pull(since);
      const sent = await push();
      const now = Date.now();
      Object.assign(st, { last: now, lastPull: now, got, sent, err: '' }); store.set('sync.state', st);
      RF.log && RF.log('synchro', `reçu ${got.reports} signalement(s), ${got.stories} récit(s) ; envoyé ${sent} élément(s)`);
      if (got.reports) RF.fuseAll && RF.fuseAll();
      renderStatus();
      return { got, sent };
    } catch (e) {
      st.err = String(e.message || e); store.set('sync.state', st); renderStatus();
      RF.log && RF.log('synchro', 'échec : ' + st.err);
      return null;
    } finally { busy = false; }
  };
  function renderStatus() {
    const el = $('#sync-status'); if (!el) return;
    const st = store.get('sync.state', {}), f = (t) => new Date(t).toLocaleString(document.documentElement.lang || 'fr', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const T = RF.t || ((x) => x);
    el.textContent = settings.syncOn === false ? '—'
      : `${T('Dernière synchronisation')} : ${st.last ? f(st.last) : '—'}${st.got ? ` · ↓ ${st.got.reports + st.got.stories}` : ''}${st.sent ? ` · ↑ ${st.sent}` : ''} · ${T('Prochaine')} : ${f(nextSlot(Date.now()))}${st.err ? ' · ⚠️ ' + st.err : ''}`;
  }
  RF.renderSyncStatus = renderStatus;
  /** 8.6 : lecture seule (agrégateur : au démarrage et toutes les 30 min), sans attendre le créneau. */
  RF.syncPull = async function () {
    if (busy || settings.syncOn === false || !navigator.onLine) return null;
    const st = store.get('sync.state', {});
    busy = true;
    try {
      const since = st.lastPull ? Math.max(Math.floor(st.lastPull / 1000) - 120, Math.floor(Date.now() / 1000) - 12 * 3600) : '12h';
      const got = await pull(since); st.lastPull = Date.now(); store.set('sync.state', st);
      if (got.reports) RF.fuseAll && RF.fuseAll();
      return got;
    } catch (e) { return null; } finally { busy = false; }
  };
  // rythme : vérification au démarrage, toutes les 5 min et au retour dans l'application
  setTimeout(() => RF.syncNow(false), 15000);
  setInterval(() => RF.syncNow(false), 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => RF.syncNow(false), 3000); });
  window.addEventListener('online', () => setTimeout(() => RF.syncNow(false), 5000));
  setTimeout(renderStatus, 500);
})(typeof window !== 'undefined' ? window : globalThis);
