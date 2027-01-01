/* RoadFusion Pulse 12.0 — mises à jour automatiques sans réinstaller l'APK (comme Budget Duo).
 * Toutes les 6 h (et au démarrage), si Internet : lit manifest.json du dépôt public GitHub « rfp-maj ».
 * Version plus récente → télécharge les fichiers modifiés (empreinte SHA-256 vérifiée), les garde dans le téléphone
 * (IndexedDB), puis la nouvelle version s'ouvre au prochain démarrage (ou tout de suite avec « Redémarrer »).
 * Les images, polices et la bibliothèque de carte restent ceux de l'APK ; une mise à jour qui en exige de nouveaux
 * demande une nouvelle APK (minApk). En cas de plantage au démarrage, retour automatique à la version de l'APK. */
(function (root) {
  'use strict';
  // 12.5.7 : dépôt PUBLIC rfp-public : aucune clé à entrer (les mises à jour restent signées : une fausse est refusée)
  const BASE = 'https://raw.githubusercontent.com/ratmanxzodus-sketch/rfp-public/main/';
  // 12.2 : dépôt PRIVÉ possible — lecture par l'API GitHub avec une clé en lecture seule (gardée dans le téléphone)
  const API = 'https://api.github.com/repos/ratmanxzodus-sketch/rfp-maj/contents/';
  /** compare deux versions « 12.0.3 » → -1 / 0 / 1 */
  function cmp(a, b) {
    const x = String(a || '0').split(/[.-]/).map((n) => parseInt(n, 10) || 0), y = String(b || '0').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  async function sha256(text) {
    if (!(root.crypto && crypto.subtle)) return null;
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const api = { cmp, sha256, BASE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OTA = api;
  if (typeof window === 'undefined' || !window.RF) return;

  const RF = window.RF, UI = window.UI || {};
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* ignoré */ } return null; };
  const idb = () => new Promise((ok, ko) => { const rq = indexedDB.open('rfp-ota', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('f'); rq.onsuccess = () => ok(rq.result); rq.onerror = () => ko(rq.error); });
  async function getBundle() { const db = await idb(); return new Promise((ok) => { const g = db.transaction('f').objectStore('f').get('bundle'); g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null); }); }
  async function putBundle(b) { const db = await idb(); return new Promise((ok, ko) => { const tx = db.transaction('f', 'readwrite'); tx.objectStore('f').put(b, 'bundle'); tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); }); }

  const state = { last: '', checking: false };
  const token = () => (ls('rf.ota.key') || '').trim();
  /** lit un fichier du dépôt : dépôt privé (clé) par l'API GitHub, sinon dépôt public */
  async function get(path, bust) {
    // 12.5.7 : d'abord le dépôt public (sans clé) ; l'ancien dépôt privé (avec la clé, si elle est là) en secours
    let r = null;
    try { r = await fetch(BASE + path + '?' + bust, { cache: 'no-store' }); } catch (e) { r = null; }
    if (r && r.ok) { state.src = 'public'; return r; }
    const k = token();
    if (k) { const p = await fetch(API + path + '?ref=main&t=' + Date.now(), { cache: 'no-store', headers: { Authorization: 'Bearer ' + k, Accept: 'application/vnd.github.raw', 'X-GitHub-Api-Version': '2022-11-28' } }); if (p.ok) state.src = 'privé'; return p; }
    if (r) return r;
    throw new Error('serveur de mise à jour injoignable');
  }
  RF.otaGet = get;
  RF.otaVerify = verify;   // 12.5.4 : vérification de signature (testée)   // 12.4.6 : le pack audio des contes est lu dans le même dépôt
  RF.otaInfo = () => (window.__RFP_OTA ? 'mise à jour ' + window.__RFP_OTA + ' (APK ' + (window.__RFP_APK_VER || '?') + ')' : 'version de l’APK');

  /** cherche et prépare une mise à jour ; renvoie un message lisible */
  /* 12.5.4 : seules les mises à jour signées par la clé de RoadFusion Pulse sont acceptées.
     La clé privée n'est ni dans l'APK ni dans le dépôt ; un dépôt piraté ne peut donc pas envoyer de code. */
  const OTA_PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEYxz7T6gPh0867Rr+cUodzrL1qgfEAWw3zx6XRIsXyV+bqMpdONybTFl46ITDTS5H4qUYjGCbVxDKUPBrvZyENA==';
  const signedText = (m) => [String(m.version), String(m.minApk || 0)].concat(Object.keys(m.files || {}).map((k) => k + ':' + m.files[k]).sort()).join('\n');
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function verify(m) {
    try {
      if (!m || !m.sig || !m.files || !crypto || !crypto.subtle) return false;
      const key = await crypto.subtle.importKey('spki', b64(OTA_PUB), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64(m.sig), new TextEncoder().encode(signedText(m)));
    } catch (e) { return false; }
  }
  /** Annonce du pack des contes : contes-pack/pack.json (quelques Ko), gardé comme donnée ; le pack lui-même attend l'accord. */
  async function packInfo() {
    const r = await get('contes-pack/pack.json', 't=' + Date.now());
    if (!r.ok) return;
    const p = await r.json();
    if (UI.store) UI.store.set('pk.checkAt', Date.now());
    jeux().catch(() => {});
    voixHmong().catch(() => {});
    if (p && p.complete && p.version && p.count > 0 && UI.store) UI.store.set('pk.remote', { version: String(p.version), count: +p.count, bytes: +p.bytes || 0 });
  }
  /** 12.5.5 : nouveaux mots écrits par le robot (donnée vérifiée : seulement des textes courts). */
  async function jeux() {
    if (!UI.store) return;
    // 12.5.16 : d'abord la petite fiche (quelques octets) : la liste complète seulement si le robot l'a changée
    try {
      const ri = await get('contes-pack/jeux-info.json', 't=' + Date.now());
      if (ri.ok) { const inf = await ri.json(); if (inf && inf.at && inf.at === UI.store.get('jeux.infoAt', 0) && UI.store.get('jeux.remote', null)) { UI.store.set('jeux.at', Date.now()); return; } UI.store.set('jeux.infoNext', inf && inf.at); }
    } catch (e) { /* pas de fiche : liste complète */ }
    const r = await get('contes-pack/jeux.json', 't=' + Date.now());
    if (!r.ok) return;
    const j = await r.json(), mots = {};
    Object.keys((j && j.mots) || {}).forEach((lv) => {
      if (!/^\d{1,2}$/.test(lv) || !Array.isArray(j.mots[lv])) return;
      mots[lv] = j.mots[lv].filter((w) => w && ['m', 'e', 'x'].every((k) => typeof w[k] === 'string' && w[k].length > 0 && w[k].length < 300)).slice(0, 400).map((w) => ({ m: w.m, e: w.e, x: w.x }));
    });
    // 12.5.11 : devinettes renouvelées par le robot (premier entré, premier sorti)
    const devinettes = {};
    ['enfants', 'adultes'].forEach((c) => {
      const l = ((j && j.devinettes) || {})[c];
      if (Array.isArray(l)) devinettes[c] = l.filter((d) => d && ['q', 'h', 'a'].every((k) => typeof d[k] === 'string' && d[k].length > 0 && d[k].length < 300)).slice(-400).map((d) => Object.assign({ q: d.q, h: d.h, a: d.a, at: +d.at || 0 }, +d.lv > 0 && +d.lv < 15 ? { lv: +d.lv } : {}));
    });
    UI.store.set('jeux.remote', { mots, devinettes });
    UI.store.set('jeux.at', Date.now()); UI.store.set('jeux.infoAt', UI.store.get('jeux.infoNext', 0));
  }
  /** 12.5.6 : voix hmong du guidage enregistrée par le robot (sur un téléphone réglé en hmong) : téléchargée une fois,
   *  puis seulement quand le robot l'a changée ; une voix enregistrée par une personne n'est jamais remplacée. */
  async function voixHmong(force) {
    const S = RF.settings || {}, st = UI.store; if (!st || !RF.hmnImportRobot) return 0;
    if (S.lang !== 'hmn' && !force) return 0;
    const ri = await get('voix-pack/hmn-info.json', 't=' + Date.now()); if (!ri.ok) return 0;
    const inf = await ri.json();
    if (!inf || !(inf.at > 0) || (!force && inf.at <= st.get('hmn.robot.at', 0))) return 0;
    const r = await get('voix-pack/hmn.json', 't=' + Date.now()); if (!r.ok) return 0;
    const p = await r.json();
    if (!p || p.fmt !== 'rfp-hmnvoice' || !p.clips) return 0;
    const clips = {};
    Object.keys(p.clips).slice(0, 400).forEach((k) => { const d = p.clips[k]; if (typeof k === 'string' && k.length < 120 && typeof d === 'string' && /^data:audio\/(ogg|webm|mpeg|wav)[;,]/.test(d) && d.length < 400000) clips[k] = d; });
    const n = await RF.hmnImportRobot({ fmt: 'rfp-hmnvoice', v: 1, at: p.at, clips });
    st.set('hmn.robot.at', inf.at); st.set('hmn.robot.count', Object.keys(clips).length);
    RF.log && RF.log('voix', 'voix hmong du robot : ' + n + ' morceaux');
    return n;
  }
  RF.otaVoixHmong = voixHmong;
  async function check(manual) {
    if (state.checking) return state.last;
    if (!navigator.onLine) return (state.last = 'Pas de réseau.');
    state.checking = true;
    try {
      const r = await get('manifest.json', 't=' + Date.now());
      if (!r.ok) return (state.last = r.status === 401 || r.status === 403 ? 'Clé de mise à jour refusée par GitHub : vérifiez-la.' : r.status === 404 ? 'Aucun serveur de mise à jour pour l’instant.' : 'Serveur de mise à jour injoignable (' + r.status + ').');
      const m = await r.json();
      packInfo().catch(() => {});   // 12.5.4 : nouveaux contes annoncés par une simple donnée (jamais du code)
      if (!(await verify(m))) return (state.last = 'Mise à jour refusée : signature absente ou invalide.');   // 12.5.4
      if (!m || !m.version || !m.files || !m.files['index.html']) return (state.last = 'Fichier de mise à jour invalide.');
      if (cmp(m.version, RF.VERSION) <= 0) { ls('rf.ota.lastCheck', String(Date.now())); return (state.last = 'RFP est à jour (' + RF.VERSION + ').'); }
      if (m.minApk && window.__RFP_APK_CODE && m.minApk > window.__RFP_APK_CODE) return (state.last = 'La version ' + m.version + ' demande une nouvelle APK : installez-la une dernière fois.');
      const old = (await getBundle()) || { files: {}, shas: {} }, files = {}, shas = {};
      for (const [p, sha] of Object.entries(m.files)) {
        if (old.shas && old.shas[p] === sha && old.files[p] != null) { files[p] = old.files[p]; shas[p] = sha; continue; }
        const f = await get('files/' + p, 'v=' + encodeURIComponent(m.version));
        if (!f.ok) throw new Error(p + ' : ' + f.status);
        const t = await f.text(), h = await sha256(t);
        if (!h || h !== sha) throw new Error(p + ' : empreinte différente (téléchargement abîmé)');   // 12.5.4 : empreinte obligatoire
        files[p] = t; shas[p] = sha;
      }
      await putBundle({ ver: m.version, files, shas, at: Date.now(), notes: m.notes || '' });
      ls('rf.ota.ver', m.version); ls('rf.ota.bad', null); ls('rf.ota.tries', '0'); ls('rf.ota.lastCheck', String(Date.now()));
      RF.log && RF.log('maj', 'mise à jour ' + m.version + ' prête');
      if (UI.toast) UI.toast('Mise à jour ' + m.version + ' prête : elle s’ouvrira au prochain démarrage.' + (m.notes ? ' ' + m.notes : ''), 7000);
      return (state.last = 'Mise à jour ' + m.version + ' prête. Elle s’ouvrira au prochain démarrage (ou « Redémarrer »).');
    } catch (e) {
      RF.log && RF.log('maj', 'échec : ' + (e.message || e));
      return (state.last = 'Échec de la mise à jour : ' + String(e.message || e).slice(0, 100));
    } finally { state.checking = false; try { ls('rf.ota.lastMsg', String(state.last || '').slice(0, 200)); ls('rf.ota.lastAt', String(Date.now())); } catch (e) { /* ignoré */ } }
  }
  RF.otaCheck = check;
  /** 12.5.6 : « État de RFP » : tout ce qui doit marcher tout seul, en une liste [ok (true/false/null), titre, détail]. */
  function status(now) {
    now = now || Date.now();
    const st = UI.store, ago = (t) => { if (!t) return 'jamais'; const h = (now - t) / 3600e3; return h < 1 ? 'il y a ' + Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? 'il y a ' + Math.round(h) + ' h' : 'il y a ' + Math.round(h / 24) + ' jours'; };
    const rows = [], msg = ls('rf.ota.lastMsg') || '', at = +ls('rf.ota.lastAt') || 0;
    rows.push([state.src === 'public' ? true : token() ? true : null, 'Accès aux mises à jour', state.src === 'public' ? 'dépôt public, aucune clé nécessaire' : state.src === 'privé' ? 'ancien dépôt privé (avec la clé)' : 'pas encore vérifié']);
    rows.push([!msg ? null : /à jour|prête/.test(msg), 'Mises à jour', (msg || 'pas encore vérifiées') + ' (' + ago(at) + ')']);
    rows.push([true, 'Version', RF.VERSION + (window.__RFP_APK_CODE ? ' · APK ' + window.__RFP_APK_CODE : '')]);
    const pk = RF.contesPack && RF.contesPack.progress && RF.contesPack.progress();
    if (pk) rows.push([pk.embedded || pk.have >= pk.total ? true : null, 'Pack des contes', pk.embedded ? pk.total + ' contes intégrés' : pk.have + ' / ' + pk.total + ' téléchargés']);
    if (st) {
      const nr = st.get('news.lastRun', 0), src = st.get('news.src', '');
      rows.push([nr && now - nr < 12 * 3600e3 ? true : nr ? null : false, 'Actualités', (src === 'dossier' ? 'dossier du robot GitHub' : src === 'sites' ? 'lues sur les sites' : 'pas encore lues') + ' · ' + ago(nr)]);
    }
    if (RF.hmnRecCount && (RF.settings || {}).lang === 'hmn') rows.push([RF.hmnRecCount() >= RF.hmnRecTotal * 0.9, 'Voix hmong du guidage', RF.hmnRecCount() + ' / ' + RF.hmnRecTotal + ' morceaux']);
    if (st) { const ht = st.get('hmong.told', {}) || {}; rows.push([true, 'Contes hmong', Object.keys(ht).length + ' écouté(s) ; 2 nouveaux un dimanche sur deux']); }
    return rows;
  }
  RF.status = status;
  RF.otaRestart = () => location.replace(location.pathname);
  RF.otaReset = async () => { ls('rf.ota.ver', null); ls('rf.ota.trying', null); ls('rf.ota.tries', null); try { await putBundle(null); } catch (e) { /* ignoré */ } location.replace(location.pathname + '?noota=1'); };

  // démarrage réussi (10 s sans plantage) : la version est validée
  setTimeout(() => { if (window.__RFP_OTA) { ls('rf.ota.ok', window.__RFP_OTA); ls('rf.ota.tries', '0'); } }, 10000);
  // vérification : 25 s après le démarrage, puis toutes les 6 h
  const due = () => Date.now() - (+ls('rf.ota.lastCheck') || 0) > 6 * 3600e3;
  setTimeout(() => { if (due()) check(false); }, 25000);
  setInterval(() => { if (due()) check(false); }, 30 * 60e3);

  // Réglages : bouton « Rechercher une mise à jour »
  (function ui(n) {
    // 12.5.6 : rubrique visible « Mises à jour et état » (avant « Sources de données »), plus cachée dans « Avancé »
    const anchor = document.getElementById('s-otasec') || document.getElementById('s-logs');
    if (!anchor) { if (n < 30) setTimeout(() => ui(n + 1), 1000); return; }
    if (document.getElementById('s-ota')) return;
    const box = document.createElement('div'); box.id = 's-ota'; box.style.margin = '8px 0';
    box.innerHTML = '<button class="btn small" id="s-otacheck"><span data-i18n="Rechercher une mise à jour">Rechercher une mise à jour</span></button> '
      + '<button class="btn small hidden" id="s-otarestart"><span data-i18n="Redémarrer">Redémarrer</span></button><div class="m" id="s-otanote" style="margin-top:6px"></div>'
      + '<label style="display:block;margin-top:6px"><span data-i18n="Ancienne clé de mise à jour (plus nécessaire)">Ancienne clé de mise à jour (plus nécessaire)</span> <input id="s-otakey" type="password" placeholder="github_pat_…" autocomplete="off" spellcheck="false"></label>'
      + '<button class="btn small" id="s-status" style="margin-top:6px"><span data-i18n="🩺 État de RFP">🩺 État de RFP</span></button><div id="s-statusbox" class="m hidden" style="margin-top:6px"></div>';
    anchor.before(box);
    const note = document.getElementById('s-otanote'), rs = document.getElementById('s-otarestart');
    note.textContent = 'Version ' + RF.VERSION + ' · ' + RF.otaInfo();
    document.getElementById('s-otacheck').onclick = async () => {
      note.textContent = 'Recherche…';
      const msg = await check(true); note.textContent = msg;
      rs.classList.toggle('hidden', !/prête/.test(msg));
    };
    rs.onclick = RF.otaRestart;
    // 12.5.7 : dépôt public : plus de clé à créer ; la case reste visible seulement si une ancienne clé est enregistrée
    const drawMake = () => { const lab = document.getElementById('s-otakey'); if (lab && lab.closest('label')) lab.closest('label').style.display = token() ? '' : 'none'; };
    setTimeout(drawMake, 0);
    const sb = document.getElementById('s-statusbox');
    document.getElementById('s-status').onclick = () => {
      sb.classList.toggle('hidden'); if (sb.classList.contains('hidden')) return;
      const rows = status();
      sb.innerHTML = rows.map(([ok, t, v]) => '<div style="margin:3px 0">' + (ok === true ? '🟢' : ok === false ? '🔴' : '🟡') + ' <b>' + t + '</b> : ' + String(v).replace(/[<>&]/g, '') + '</div>').join('');
    };
    const kin = document.getElementById('s-otakey'); kin.value = token();
    kin.addEventListener('change', () => { ls('rf.ota.key', kin.value.trim() || null); ls('rf.ota.lastCheck', null); note.textContent = kin.value.trim() ? 'Clé enregistrée sur ce téléphone. Vérification…' : 'Clé effacée.'; drawMake();
      // 12.5.6 : la clé est essayée tout de suite (le résultat s'affiche, et dans « État de RFP »)
      if (kin.value.trim()) check(true).then((msg) => { note.textContent = /refusée/.test(msg) ? msg : '✓ Clé acceptée par GitHub. ' + msg; }); });
  })(0);
})(typeof window !== 'undefined' ? window : globalThis);
