/* RoadFusion Pulse 12.4.6 — « pack audio » des contes (Opus compressé, ≈ 1 Mo par conte).
   Deux sources, sans clé Gemini :
   - pack intégré à l'APK : www/contes-pack/pack.js (window.RFP_PACK) + www/contes-pack/audio/… → rien à télécharger ;
   - pack publié dans le dépôt de mise à jour (contes-pack/…) : annoncé par window.RFP_PACK_REMOTE (contes-pack-info.js),
     téléchargé une seule fois, après un choix explicite (Wi-Fi seul, ou aussi 4G/5G), puis rangé dans BigStore.
   Rien ne part sur le réseau sans accord. Pause et reprise automatiques quand le réseau change.
   12.4.7 : renouvellement. Avec l'accord donné, la liste du pack est revérifiée tous les 3 jours (quelques Ko) ;
   seuls les nouveaux contes sont téléchargés, ceux retirés du pack sont effacés. Un pack intégré à l'APK peut aussi
   recevoir les nouveaux contes. */
(function (root) {
  'use strict';
  const RF = window.RF, { store } = UI;
  const REFRESH_MS = 3 * 86400e3, KEY_OK = 'pk.consent', MAN = 'pk:man', TOLD = 'conte.told', KEY_DAY = 'cc.day', PER_DAY = 4, WEEK = 7 * 86400e3;
  let busy = false, timer = 0, retryAt = 0, lastWork = 0, pauseWhy = '', man = null;

  const embedded = () => root.RFP_PACK && root.RFP_PACK.contes && root.RFP_PACK.contes.length ? root.RFP_PACK : null;
  const remote = () => root.RFP_PACK_REMOTE || store.get('pk.remote', null) || null;   // 12.5.4 : annonce lue comme donnée par la mise à jour
  const consent = () => store.get(KEY_OK, null);
  const audioKey = (c) => 'pk:a:' + c.cat + ':' + c.id;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };

  /** Manifeste du pack téléchargé (gardé dans BigStore), ou null. */
  async function loadMan() {
    if (man) return man;
    man = await root.BigStore.get(MAN).catch(() => null);
    return man;
  }
  const sig = (c) => c.cat + ':' + c.id + ':' + c.bytes;
  /** Conte déjà présent dans le pack intégré (même fichier) : rien à télécharger. */
  const inApk = (c) => { const e = embedded(); return !!e && e.contes.some((x) => sig(x) === sig(c)); };
  /** Contes écoutables tout de suite : ceux du pack à jour (téléchargés ou intégrés), sinon le pack intégré. */
  async function available() {
    const e = embedded(), m = await loadMan();
    if (m && m.contes.some((c) => c.have)) return m.contes.filter((c) => c.have).map((c) => Object.assign({ src: inApk(c) ? 'apk' : 'dl' }, c));
    return e ? e.contes.map((c) => Object.assign({ src: 'apk' }, c)) : [];
  }

  /** Réseau autorisé par l'accord donné (même règle que pour la voix IA). */
  function netOk() {
    const k = consent();
    if (!k || (k.mode !== 'wifi' && k.mode !== 'all')) { pauseWhy = 'accord'; return false; }
    if (!navigator.onLine) { pauseWhy = 'hors ligne'; return false; }
    const c = navigator.connection || {};
    if (c.saveData) { pauseWhy = 'économiseur de données'; return false; }
    if (c.type === 'wifi' || c.type === 'ethernet' || k.mode === 'all') { pauseWhy = ''; return true; }
    pauseWhy = 'en attente du Wi-Fi'; return false;
  }

  /** Une étape : le manifeste, puis un fichier audio à la fois (reprise sans rien perdre). */
  async function step() {
    if (busy || !remote() || Date.now() < retryAt || !netOk() || !RF.otaGet) return false;
    busy = true;
    try {
      let m = await loadMan();
      if (!m || Date.now() - (m.checked || 0) > REFRESH_MS) {         // première fois, puis tous les 3 jours
        const r = await RF.otaGet('contes-pack/pack.json', Date.now());
        if (!r.ok) throw new Error('pack introuvable (' + r.status + ')');
        const j = await r.json();
        const had = {};
        (m ? m.contes : []).forEach((c) => { if (c.have) had[sig(c)] = true; });
        j.contes.forEach((c) => { c.have = !!had[sig(c)] || inApk(c); });
        const keep = new Set(j.contes.map((c) => c.cat + ':' + c.id));
        for (const c of m ? m.contes : []) if (c.have && !keep.has(c.cat + ':' + c.id)) await root.BigStore.del(audioKey(c));   // conte retiré du pack
        j.checked = Date.now();
        man = m = j;
        await root.BigStore.set(MAN, m);
        lastWork = Date.now();
        return true;
      }
      const c = m.contes.find((x) => !x.have);
      if (!c) return false;
      const r = await RF.otaGet('contes-pack/' + c.file, m.version);
      if (!r.ok) throw new Error('fichier ' + c.file + ' : ' + r.status);
      const blob = await r.blob();
      await root.BigStore.set(audioKey(c), blob.type ? blob : new Blob([blob], { type: 'audio/ogg' }));
      c.have = true;
      await root.BigStore.set(MAN, m);
      lastWork = Date.now();
      return true;
    } catch (e) {
      retryAt = Date.now() + (navigator.onLine ? 60e3 : 10e3);
      pauseWhy = navigator.onLine ? 'erreur, nouvel essai dans 1 min' : 'connexion perdue';
      RF.log && RF.log('contes', 'pack : ' + (e.message || e));
      return false;
    } finally { busy = false; }
  }

  function progress() {
    const e = embedded();
    if (e && !(man && man.contes.some((c) => !c.have))) return { have: e.contes.length, total: e.contes.length, mb: e.bytes / 1e6, frac: 1, embedded: true, why: '' };
    const r = remote();
    if (!r) return null;
    const list = man ? man.contes : [];
    const total = list.length || r.count || 0, have = list.filter((c) => c.have).length;
    const bytes = list.reduce((a, c) => a + (c.have ? c.bytes : 0), 0), all = list.reduce((a, c) => a + c.bytes, 0) || r.bytes || 1;
    return { have, total, left: total - have, mb: (all || 0) / 1e6, frac: Math.min(1, bytes / all), why: pauseWhy };
  }
  const complete = () => { const p = progress(); return !!p && p.total > 0 && p.have >= p.total; };

  async function loop() {
    timer = 0;
    const did = await step();
    bar();
    if (!timer) timer = setTimeout(loop, did ? 300 : complete() ? 3600e3 : 20e3);   // complet : revérifie toutes les heures si les 3 jours sont passés
  }
  function kick() {
    if (navigator.webdriver) return;
    if (navigator.onLine) retryAt = 0;
    clearTimeout(timer); timer = setTimeout(loop, 600);
  }

  /* barre de progression discrète, sans clic ni fond bloquant */
  function bar() {
    if (typeof document.getElementById !== 'function') return;
    const p = progress(), k = consent();
    let el = document.getElementById('pk-bar');
    const show = p && !p.embedded && k && (k.mode === 'wifi' || k.mode === 'all') && p.have < p.total;
    if (!show) { if (el) el.style.display = 'none'; return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'pk-bar';
      el.style.cssText = 'position:fixed;left:10px;bottom:calc(var(--bottom-ui,64px) + 10px);z-index:900;pointer-events:none;width:200px;padding:6px 9px;border-radius:10px;background:rgba(10,8,30,.78);color:#cfe9ff;font:600 11px/1.3 system-ui,sans-serif';
      el.innerHTML = '<div class="t"></div><div style="height:4px;margin-top:4px;border-radius:2px;background:rgba(255,255,255,.15)"><div class="f" style="height:100%;border-radius:2px;background:linear-gradient(90deg,#22e6ff,#c9a8ff);transform-origin:left;transition:transform .4s"></div></div>';
      document.body.appendChild(el);
    }
    el.style.display = 'block';
    el.querySelector('.t').textContent = 'Pack des contes : ' + p.have + '/' + p.total + ' · ' + p.left + ' restant(s)' + (p.why && Date.now() - lastWork > 25e3 ? ' · ' + p.why : '');
    el.querySelector('.f').style.transform = 'scaleX(' + p.frac.toFixed(3) + ')';
  }

  /* ---------- écran simple : un bouton, une case pour la 4G/5G ---------- */
  function needOnboard() {
    const e = embedded(), r = remote();
    if (!r) return false;
    if (e && (e.version === r.version || consent())) return false;   // pack intégré : écran seulement si le dépôt a des nouveautés
    if (!e && complete()) return false;
    const k = consent();
    return !k || (k.mode === 'none' && Date.now() - (k.at || 0) > 3 * 86400e3);
  }
  function setConsent(mode) {
    store.set(KEY_OK, { mode, at: Date.now() });
    if (mode === 'wifi' || mode === 'all') kick(); else bar();
  }
  function onboard() {
    const r = remote(); if (!r) return Promise.resolve('none');
    const mb = Math.max(1, Math.round((r.bytes || 0) / 1e6)), n = r.count || 40;
    return new Promise((done) => {
      const el = document.createElement('div');
      el.id = 'pk-onboard'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483200;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(4,3,14,.8)';
      const k = consent() || {};
      el.innerHTML = '<div style="width:min(430px,100%);border-radius:18px;padding:20px;background:linear-gradient(160deg,#1d1047,#0b0823);border:1px solid rgba(127,233,255,.25);color:#eef;font:500 14px/1.45 system-ui,sans-serif;text-align:center">' +
        '<h2 style="margin:0 0 6px;font:800 19px/1.2 system-ui,sans-serif;color:#e9fbff">Pack des ' + n + ' contes : ~' + mb + ' Mo</h2>' +
        '<p style="margin:0 0 12px;color:#9fb0e6;font-size:13px">Belle voix, sans Internet en voiture, sans clé. Ensuite, seuls les nouveaux contes sont téléchargés (≈ 6 par semaine, ≈ 6 Mo).</p>' +
        '<label style="display:flex;gap:8px;align-items:center;justify-content:center;margin:0 0 6px;font-size:13px"><input type="checkbox" class="pk-cell"' + (k.mode === 'all' ? ' checked' : '') + '> Autoriser aussi la 4G/5G (~' + mb + ' Mo du forfait)</label>' +
        '<button class="pk-go" style="display:block;width:100%;margin-top:8px;padding:14px;border-radius:12px;border:0;font:700 16px/1 system-ui,sans-serif;cursor:pointer;background:linear-gradient(90deg,#22e6ff,#c9a8ff);color:#06040f">Télécharger le pack</button>' +
        '<button class="pk-later" style="display:block;width:100%;margin-top:6px;padding:10px;border:0;background:none;color:#7f8cc7;font:600 14px/1 system-ui,sans-serif;cursor:pointer">Plus tard (voix du téléphone)</button></div>';
      document.body.appendChild(el);
      const end = (mode) => { setConsent(mode); el.remove(); done(mode); };
      el.querySelector('.pk-go').addEventListener('click', () => end(el.querySelector('.pk-cell').checked ? 'all' : 'wifi'));
      el.querySelector('.pk-later').addEventListener('click', () => end('none'));
    });
  }

  /* ---------- lecture ---------- */
  function remainingToday() {
    const c = store.get(KEY_DAY, {}) || {};
    return c.d === today() ? Math.max(0, PER_DAY - c.n) : PER_DAY;
  }
  /** Raconte un conte du pack : pas de redite avant 7 jours (sinon le plus ancien), 4 par jour. */
  async function play(cat) {
    let list = (await available()).filter((c) => c.cat === cat);
    // 12.5.5 : version douce ou classique ; un conte sans version classique est le même dans les deux cas
    const classic = store.get('conte.version', 'douce') === 'classique', ids = new Set(list.map((c) => c.id));
    list = list.filter((c) => (c.id.endsWith('~classique') ? classic : !(classic && ids.has(c.id + '~classique'))))
      .map((c) => Object.assign({}, c, { base: c.id.replace(/~classique$/, '') }));
    if (!list.length) return { ok: false, reason: 'nopack' };
    const left = remainingToday();
    if (left <= 0) return { ok: false, reason: 'day' };
    const told = store.get(TOLD, {}) || {}, now = Date.now(), at = (c) => told[cat + ':' + c.base] || 0;
    const fresh = list.filter((c) => now - at(c) >= WEEK);
    let pool = fresh.length ? fresh : [list.slice().sort((a, b) => at(a) - at(b))[0]];
    // 12.5.6 : en guidage, un conte qui se termine avant l'arrivée (une minute de marge), s'il y en a un
    const rem = RF.S && RF.S.nav && RF.S.nav.st && RF.S.nav.st.remDur, fits = rem > 180 ? (fresh.length ? fresh : list).filter((c) => c.secs > 0 && c.secs <= rem - 60) : [];
    if (fits.length) pool = fits;
    const c = pool[Math.floor(Math.random() * pool.length)];
    told[cat + ':' + c.base] = now;
    const te = Object.entries(told); store.set(TOLD, te.length > 300 ? Object.fromEntries(te.sort((x, y) => y[1] - x[1]).slice(0, 300)) : told);   // 12.5.15 : mémoire bornée
    const d = store.get(KEY_DAY, {}) || {};
    store.set(KEY_DAY, { d: today(), n: (d.d === today() ? d.n : 0) + 1 });
    if (RF.stopNarration) RF.stopNarration();
    const get = c.src === 'apk' ? () => 'contes-pack/' + c.file : () => root.BigStore.get(audioKey(c));
    RF.playBlobs(1, get, { conte: true });
    return { ok: true, title: c.title, min: Math.max(1, Math.round(c.secs / 60)), remaining: left - 1, fits: fits.length > 0 };
  }

  /** 12.5.6 : joue un conte précis du pack (conte hmong de la semaine), sans toucher à la limite du jour. */
  function playOne(c) {
    if (!c || !c.file) return false;
    if (RF.stopNarration) RF.stopNarration();
    const get = c.src === 'apk' ? () => 'contes-pack/' + c.file : () => root.BigStore.get(audioKey(c));
    return RF.playBlobs(1, get, { conte: true }) !== false;
  }

  function start() {
    if (navigator.webdriver) return;   // tests automatisés : pas de téléchargement en arrière-plan
    window.addEventListener('online', kick);
    window.addEventListener('offline', kick);
    try { if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', kick); } catch (e) { /* ignoré */ }
    loadMan().then(() => { bar(); timer = setTimeout(loop, 2500); });   // rien ne part sans accord : voir netOk
  }

  RF.contesPack = { embedded, remote, available, play, playOne, step, progress, complete, needOnboard, onboard, setConsent, consent, netOk, kick, remainingToday };
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})(window);
