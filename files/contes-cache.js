/* RoadFusion Pulse 12.4 — 20 contes par catégorie, enregistrés sur le téléphone.
   12.4.5 : rien n'est téléchargé sans accord explicite (écran d'accueil : Wi-Fi seul / Wi-Fi et 4G-5G / pas maintenant),
   estimation du poids avant accord, confirmation au-delà de 500 Mo, barre de progression discrète,
   pause et reprise automatiques quand le réseau change, son en 16 kHz (un tiers de données en moins).
   - Le téléphone enregistre les contes un morceau à la fois (voix IA, quand Internet et la clé sont là).
   - Une fois raconté, un conte est supprimé ; l’IA en écrit un nouveau, que le téléphone enregistre à son tour.
   - Lecture : au plus 4 histoires par jour, sans Internet, avec la même voix à chaque fois.
   Les enregistrements sont dans BigStore (IndexedDB) ; la liste des contes est sauvée avec eux. */
(function (root) {
  'use strict';
  const RF = window.RF, { store } = UI;
  const POOL = 20, PER_DAY = 4, STEP_MS = 20e3, FAST_MS = 1500, COOL_MS = 5 * 60e3, TOPUP_MS = 60e3;
  const CATS = ['enfants', 'adultes'];
  const KEY_DAY = 'cc.day', POOL_KEY = 'cc:pool';
  let pool = null, loading = null, busy = false, cooldown = 0, lastTop = 0, timer = 0, lastWork = 0, pauseWhy = '';
  const KEY_OK = 'cc.consent', BIG_MB = 500, RATE = 16000, WPS = 130 / 60;   // 130 mots par minute

  const THEMES = {
    enfants: ['un conte africain (Anansi, la tortue, le lièvre)', 'une fable avec une morale sur l’amitié', 'une histoire originale de petit animal courageux', 'un conte du domaine public (Perrault, Grimm, Andersen) raconté autrement', 'une histoire de forêt, de magie douce et de partage', 'une histoire d’étoile, de rêve ou de mer'],
    adultes: ['un conte africain ou akan avec une morale', 'une fable de sagesse (Ésope, La Fontaine, domaine public)', 'un récit original de voyage, de choix et de conséquences', 'une légende du domaine public (Homère, Hamelin, contes populaires)', 'une histoire tendre sur le temps, la mémoire ou la transmission', 'un conte mystérieux et philosophique, sans contenu explicite'],
  };
  const PROMPT = (cat, theme) => 'Écris un conte en français ' +
    (cat === 'enfants' ? 'pour des enfants de 5 à 9 ans, joyeux et rassurant' : 'pour des adultes, posé, avec une vraie morale, sans contenu explicite') +
    '. Thème : ' + theme + '.\n' +
    'Contraintes : environ 750 mots, 10 à 12 paragraphes, les répliques des personnages entre guillemets français « comme ceci ». ' +
    'Histoire originale ou conte du domaine public ; ne reproduis aucun texte ni personnage protégé (Disney, etc.).\n' +
    'Réponds uniquement avec un objet JSON valide, sans texte autour, de cette forme :\n' +
    '{"titre": "...", "paragraphes": ["...", "..."], "personnages": [{"noms": ["nom du personnage"], "ton": "consigne de voix courte"}]}';

  const S = () => RF.settings || {};
  const hasVoiceKey = () => !!((S().gemini || {}).key || (S().openai || {}).key);
  const voiceSig = () => [S().ttsVoice, S().ttsOpenaiVoice, S().narrVoice].join('|');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  /** 12.4.4 : réseau autorisé. Par défaut Wi-Fi seulement (un conte ≈ 23 Mo) ; 4G/5G si l'utilisateur l'a coché.
   *  Type de réseau inconnu (navigateur sans l'API) : on considère que c'est du mobile, par prudence. */
  const consent = () => store.get(KEY_OK, null);
  /** 12.4.5 : téléchargement permis seulement avec l'accord donné, et sur le réseau accepté. */
  function netOk() {
    const k = consent();
    if (!k || (k.mode !== 'wifi' && k.mode !== 'all')) { pauseWhy = 'accord'; return false; }
    if (!navigator.onLine) { pauseWhy = 'hors ligne'; return false; }
    const c = navigator.connection || {};
    if (c.saveData) { pauseWhy = 'économiseur de données'; return false; }        // économiseur de données d'Android
    if (c.type === 'wifi' || c.type === 'ethernet') { pauseWhy = ''; return true; }
    if (k.mode === 'all') { pauseWhy = ''; return true; }
    pauseWhy = 'en attente du Wi-Fi'; return false;                                 // réseau mobile ou inconnu : on attend le Wi-Fi
  }
  /** Octets par seconde de voix téléchargée : Gemini 16 kHz 16 bits en base64 ; OpenAI MP3 ≈ 128 kbit/s. */
  const bps = () => ((S().gemini || {}).key ? RATE * 2 * 4 / 3 : 16000);
  const secsOf = (r) => (r && r.paras ? r.paras.join(' ').split(/\s+/).length : 750) / WPS;
  /** Estimation de ce qui reste à télécharger (Mo), pour 20 contes par catégorie. */
  function estimate() {
    let secs = 0, todo = 0;
    for (const cat of CATS) {
      const list = pool ? pool[cat] : RF.contes.LIB[cat]().map((c) => ({ paras: c.paras, done: 0 }));
      list.filter((r) => !r.ready).forEach((r) => { todo++; secs += secsOf(r) * (1 - (r.n ? r.done / r.n : 0)); });
      const miss = Math.max(0, POOL - list.length); todo += miss; secs += miss * secsOf(null);
    }
    return { mb: Math.round(secs * bps() / 1e6), perMb: Math.round(secsOf(null) * bps() / 1e6), todo, usd: Math.round(secs * 25 * 10 / 1e6 * 100) / 100 };
  }
  const keyOf = (r, i) => 'cc:' + r.cat + ':' + r.id + ':' + i;

  /** Lit la réponse de l’IA : un conte valide (titre, au moins 8 paragraphes, 550 mots) ou rien. */
  function parseStory(raw, cat) {
    const t = String(raw || '').replace(/^\s*```(json)?/i, '').replace(/```\s*$/, '').trim();
    const i = t.indexOf('{'), j = t.lastIndexOf('}');
    if (i < 0 || j < i) return null;
    let o;
    try { o = JSON.parse(t.slice(i, j + 1)); } catch (e) { return null; }
    const title = String(o.titre || o.title || '').trim();
    const paras = (o.paragraphes || o.paragraphs || []).map((p) => String(p).trim()).filter(Boolean);
    if (!title || paras.length < 8 || paras.join(' ').split(/\s+/).length < 550) return null;
    const cast = (o.personnages || []).filter((p) => p && Array.isArray(p.noms) && p.noms.length).map((p) => ({
      n: p.noms.map((x) => RF.contes.NORM(String(x)).trim()).filter(Boolean),
      s: String(p.ton || 'personnage expressif').slice(0, 200),
    })).filter((p) => p.n.length);
    return { id: 'ai' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cat, title: title.slice(0, 120), paras, cast, src: 'ai', ready: false, done: 0 };
  }

  /** Demande à l’IA un nouveau conte (même clé que l’assistant). */
  async function generateStory(cat) {
    if (!hasVoiceKey()) return null;
    const theme = THEMES[cat][Math.floor(Math.random() * THEMES[cat].length)];
    const r = await root.AI.ask({
      kind: 'histoire', key: (S().gemini || {}).key, openaiKey: (S().openai || {}).key,
      system: 'Tu es un conteur francophone. Tu réponds uniquement avec du JSON valide.',
      parts: [{ text: PROMPT(cat, theme) }], contents: [], maxTokens: 4000,
    });
    return parseStory(r.text, cat);
  }

  async function save() { if (pool) await root.BigStore.set(POOL_KEY, pool); }

  /** Charge la liste ; au premier lancement, les 10 contes livrés par catégorie. Un changement de voix repart à zéro. */
  async function load() {
    if (pool) return pool;
    if (!loading) loading = (async () => {
      const v = await root.BigStore.get(POOL_KEY).catch(() => null);
      pool = v && v.enfants && v.adultes ? v : { enfants: [], adultes: [] };
      for (const cat of CATS) {
        if (!pool[cat].length) pool[cat] = RF.contes.LIB[cat]().map((c) => ({ id: c.id, cat, title: c.title, paras: c.paras, src: 'lib', ready: false, done: 0 }));
      }
      if (pool.sig !== voiceSig()) {
        pool.sig = voiceSig();
        for (const cat of CATS) pool[cat].forEach((r) => { r.ready = false; r.done = 0; });
      }
      await save();
      return pool;
    })();
    return loading;
  }

  /** Prochain conte à enregistrer, ou null. */
  function nextToFill() {
    for (const cat of CATS) { const r = pool[cat].find((x) => !x.ready); if (r) return r; }
    return null;
  }

  /** Une étape : un seul morceau synthétisé et sauvé (tout reste reprenable après un arrêt). */
  async function step() {
    if (busy || Date.now() < cooldown || !netOk() || !hasVoiceKey()) return;   // 12.4.4 : Wi-Fi seulement, sauf si 4G/5G autorisée
    busy = true;
    try {
      await load();
      const short = CATS.some((c) => pool[c].length < POOL);
      if (short && Date.now() - lastTop > TOPUP_MS) {
        lastTop = Date.now();
        const cat = CATS.find((c) => pool[c].length < POOL);
        const rec = await generateStory(cat);
        if (rec) { pool[cat].push(rec); await save(); }
        return;
      }
      const r = nextToFill();
      if (!r) return;
      const segs = RF.contes.segments(r, r.cat);
      r.n = segs.length;
      if (r.done < segs.length) {
        const blob = await RF.synthSegment(segs[r.done].text, Object.assign({}, segs[r.done].vo, { rate: RATE }));
        lastWork = Date.now();
        if (blob) await root.BigStore.set(keyOf(r, r.done), blob);
        r.done += 1;
      }
      if (r.done >= segs.length) r.ready = true;
      await save();
    } catch (e) {
      const net = !navigator.onLine || /fetch|network|réseau|abort|timeout|délai/i.test(String(e && (e.message || e)));
      cooldown = Date.now() + (net ? 15e3 : COOL_MS);                              // coupure réseau : on réessaie vite
      pauseWhy = net ? 'connexion perdue' : 'quota ou erreur, reprise dans 5 min';
      RF.log && RF.log('contes', 'enregistrement en pause : ' + (e.message || e));
    } finally { busy = false; }
  }

  function remainingToday() {
    const c = store.get(KEY_DAY, {}) || {};
    return c.d === today() ? Math.max(0, PER_DAY - c.n) : PER_DAY;
  }

  /** Raconte un conte enregistré de la catégorie. Renvoie { ok, title, min, remaining } ou { ok:false, reason }. */
  async function play(cat) {
    await load();
    const left = remainingToday();
    if (left <= 0) return { ok: false, reason: 'day' };
    const ready = (pool[cat] || []).filter((x) => x.ready);
    if (!ready.length) return { ok: false, reason: 'notready' };
    const r = ready[Math.floor(Math.random() * ready.length)];
    const segs = RF.contes.segments(r, cat);
    const c = store.get(KEY_DAY, {}) || {};
    store.set(KEY_DAY, { d: today(), n: (c.d === today() ? c.n : 0) + 1 });
    if (RF.stopNarration) RF.stopNarration();
    RF.playBlobs(segs.length, (i) => root.BigStore.get(keyOf(r, i)), { conte: true, onDone: () => finish(r) });
    return { ok: true, title: r.title, min: RF.contes.minutes(r), remaining: left - 1 };
  }

  /** Conte entièrement raconté : on efface ses enregistrements ; l’IA en fournira un autre. */
  async function finish(r) {
    const segs = RF.contes.segments(r, r.cat);
    for (let i = 0; i < segs.length; i++) await root.BigStore.del(keyOf(r, i));
    pool[r.cat] = pool[r.cat].filter((x) => x.id !== r.id);
    await save();
  }

  /** 12.4.3 : progression (contes prêts / total) ; 12.4.5 : avec la part déjà enregistrée. */
  function progress() {
    if (!pool) return null;
    const all = CATS.reduce((a, c) => a.concat(pool[c]), []);
    const target = POOL * CATS.length;
    const part = all.reduce((a, r) => a + (r.ready ? 1 : r.n ? r.done / r.n : 0), 0);
    return { ready: all.filter((r) => r.ready).length, total: all.length, target, left: target - all.filter((r) => r.ready).length,
      frac: Math.min(1, part / target), enfants: pool.enfants.filter((r) => r.ready).length, adultes: pool.adultes.filter((r) => r.ready).length, why: pauseWhy };
  }
  /** Enchaîne les morceaux (1,5 s entre deux) tant qu'il en reste ; sinon vérifie toutes les 20 s. Un seul minuteur. */
  async function loop() {
    timer = 0;
    await step();
    bar();
    const p = progress(), left = p && (p.ready < p.total || CATS.some((c) => pool[c].length < POOL));
    if (!timer) timer = setTimeout(loop, left && Date.now() >= cooldown && netOk() ? FAST_MS : STEP_MS);
  }
  /** Le réseau a changé (Wi-Fi ↔ 4G, coupure, retour) : on réévalue tout de suite, sans rien perdre. */
  function kick() {
    if (navigator.webdriver) return;
    if (navigator.onLine && cooldown - Date.now() <= 15e3) cooldown = 0;
    clearTimeout(timer); timer = setTimeout(loop, 800);
  }

  /* ---------- barre de progression discrète (ne bloque rien : pas de clic, pas de fond) ---------- */
  function bar() {
    if (typeof document.getElementById !== 'function') return;
    const p = progress(), k = consent();
    let el = document.getElementById('cc-bar');
    const show = p && k && (k.mode === 'wifi' || k.mode === 'all') && p.ready < p.target && Date.now() - lastWork < 60e3;
    if (!show) { if (el) el.style.display = 'none'; return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'cc-bar';
      el.style.cssText = 'position:fixed;left:10px;bottom:calc(var(--bottom-ui,64px) + 10px);z-index:900;pointer-events:none;width:190px;padding:6px 9px;border-radius:10px;background:rgba(10,8,30,.78);color:#cfe9ff;font:600 11px/1.3 system-ui,sans-serif';
      el.innerHTML = '<div class="t"></div><div style="height:4px;margin-top:4px;border-radius:2px;background:rgba(255,255,255,.15)"><div class="f" style="height:100%;border-radius:2px;background:linear-gradient(90deg,#22e6ff,#c9a8ff);transform-origin:left;transition:transform .4s"></div></div>';
      document.body.appendChild(el);
    }
    el.style.display = 'block';
    el.querySelector('.t').textContent = 'Contes : ' + p.ready + '/' + p.target + ' · ' + p.left + ' restant(s)';
    el.querySelector('.f').style.transform = 'scaleX(' + p.frac.toFixed(3) + ')';
  }

  /* ---------- écran d'accord avant tout téléchargement ---------- */
  /** À montrer : clé de voix IA présente et aucun choix, ou « pas maintenant » datant de plus de 3 jours. */
  function needOnboard() {
    if (!hasVoiceKey()) return false;
    const k = consent();
    return !k || (k.mode === 'none' && Date.now() - (k.at || 0) > 3 * 86400e3);
  }
  function setConsent(mode, mb) {
    store.set(KEY_OK, { mode, at: Date.now(), mb: mb || 0 });
    if (mode === 'wifi' || mode === 'all') kick(); else { clearTimeout(timer); timer = setTimeout(loop, STEP_MS); bar(); }
  }
  /** Affiche l'écran ; renvoie une promesse résolue avec le choix ('wifi' | 'all' | 'none'). */
  async function onboard() {
    await load().catch(() => null);
    const e = estimate(), go = Math.max(1, Math.ceil(e.mb / 1000 * 1.2));
    return new Promise((done) => {
      const el = document.createElement('div');
      el.id = 'cc-onboard'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483200;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(4,3,14,.8)';
      const btn = 'display:block;width:100%;margin-top:9px;padding:13px;border-radius:12px;border:0;font:700 15px/1.2 system-ui,sans-serif;cursor:pointer;';
      const card = (html) => { el.innerHTML = '<div style="width:min(450px,100%);max-height:92vh;overflow:auto;border-radius:18px;padding:20px;background:linear-gradient(160deg,#1d1047,#0b0823);border:1px solid rgba(127,233,255,.25);color:#eef;font:500 14px/1.45 system-ui,sans-serif">' + html + '</div>'; };
      const first = () => {
        card('<h2 style="margin:0 0 8px;font:800 19px/1.2 system-ui,sans-serif;color:#e9fbff">Enregistrer les contes sur ce téléphone ?</h2>' +
          '<p style="margin:0 0 8px">Pour écouter les contes avec une belle voix, sans Internet en voiture, le téléphone peut les enregistrer à l’avance.</p>' +
          '<p style="margin:0 0 8px;color:#9fe9ff"><b>' + e.todo + ' contes à enregistrer · environ ' + e.mb + ' Mo</b> (≈ ' + e.perMb + ' Mo par conte).</p>' +
          '<p style="margin:0 0 8px;color:#9fb0e6;font-size:13px">En 4G/5G, il faut au moins <b>' + go + ' Go</b> de données disponibles sur votre forfait. En Wi-Fi, rien n’est décompté.</p>' +
          '<p style="margin:0 0 4px;color:#9fb0e6;font-size:13px">Voix Gemini : gratuite dans la limite du quota de Google (plusieurs jours pour tout enregistrer). Avec la facturation Google activée : environ ' + e.usd.toFixed(2).replace('.', ',') + ' $ en tout.</p>' +
          '<button data-m="wifi" style="' + btn + 'background:linear-gradient(90deg,#22e6ff,#c9a8ff);color:#06040f">Wi-Fi uniquement (recommandé)</button>' +
          '<button data-m="all" style="' + btn + 'background:rgba(127,233,255,.12);color:#cfe9ff;border:1px solid rgba(127,233,255,.3)">Wi-Fi et réseau mobile (4G/5G)</button>' +
          '<button data-m="none" style="' + btn + 'background:none;color:#9fb0e6;border:1px solid rgba(255,255,255,.15)">Pas maintenant (voix du téléphone)</button>');
      };
      const confirm = (mode) => {
        card('<h2 style="margin:0 0 8px;font:800 19px/1.2 system-ui,sans-serif;color:#e9fbff">Confirmer ' + e.mb + ' Mo ?</h2>' +
          '<p style="margin:0 0 8px">Le téléchargement dépasse ' + BIG_MB + ' Mo. ' + (mode === 'all' ? 'En 4G/5G, il sera décompté de votre forfait.' : 'Il se fera seulement en Wi-Fi.') + '</p>' +
          '<p style="margin:0 0 4px;color:#9fb0e6;font-size:13px">Vous pourrez changer d’avis depuis la fenêtre des contes.</p>' +
          '<button data-c="' + mode + '" style="' + btn + 'background:linear-gradient(90deg,#22e6ff,#c9a8ff);color:#06040f">Oui, lancer le téléchargement</button>' +
          '<button data-back="1" style="' + btn + 'background:none;color:#9fb0e6;border:1px solid rgba(255,255,255,.15)">Retour</button>');
      };
      const finishWith = (mode) => { setConsent(mode, e.mb); el.remove(); done(mode); };
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest && ev.target.closest('button'); if (!b) return;
        if (b.dataset.back) return first();
        if (b.dataset.c) return finishWith(b.dataset.c);
        const m = b.dataset.m;
        if (m === 'none') return finishWith('none');
        if (e.mb > BIG_MB) return confirm(m);
        finishWith(m);
      });
      first();
      document.body.appendChild(el);
    });
  }

  function start() {
    if (navigator.webdriver) return;   // tests automatisés : pas de synthèse en arrière-plan
    window.addEventListener('online', kick);
    window.addEventListener('offline', kick);
    try { if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', kick); } catch (e) { /* ignoré */ }
    timer = setTimeout(loop, 3000);     // 12.4.3 : dès l'ouverture (rien ne part sans accord : voir netOk)
  }

  RF.contesCache = { netOk, estimate, needOnboard, onboard, setConsent, consent, step, kick, BIG_MB, progress, play, remainingToday, parseStory, load, start, pool: () => pool, PER_DAY, POOL };
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})(window);
