/* RoadFusion Pulse 12.3 — « Une histoire pour commencer ? » à chaque démarrage.
   Enfants ou adultes, un conte d’environ 5 à 6 minutes.
   12.3.1 : chaque personnage a sa voix et son ton (voix IA) ; le narrateur garde la voix choisie.
   Pas de redite avant 7 jours pour un même conte. Ne s’affiche pas pendant les tests automatisés. */
(function (root) {
  'use strict';
  const RF = window.RF, { store } = UI;
  const prune = (m, n) => { const e = Object.entries(m || {}); if (e.length <= n) return m; return Object.fromEntries(e.sort((a, b) => b[1] - a[1]).slice(0, n)); };   // 12.5.15 : mémoire bornée
  const KEY = 'conte.told', WEEK = 7 * 86400e3, WPM = 130;
  const LIB = { enfants: () => root.RFP_CONTES_ENFANTS || [], adultes: () => root.RFP_CONTES_ADULTES || [], hmong: () => root.RFP_CONTES_HMONG || [] };
  const NARR_STYLE = {
    enfants: 'Une conteuse chaleureuse qui raconte une histoire aux enfants : voix douce et joyeuse, rythme vivant, pauses dans les moments de suspense, intonation qui suit l’action, français de France.',
    hmong: 'Une conteuse chaleureuse qui raconte un conte traditionnel hmong aux enfants : voix douce et apaisante, rythme calme, un peu de mystère, intonation qui suit l’action, français de France ; les noms hmong (Nraug Ntsuag, Nkauj Zaj, Zaj Laug) dits lentement et clairement.',
    adultes: 'Un conteur posé et chaleureux, voix grave et veloutée, rythme varié, pauses de réflexion, intonation qui suit le récit, français de France.',
  };
  const ATTR = /^[\s,.;:!?-]*(dit|disai|repond|demande|crie|murmure|ajoute|s'ecri|lance|grogne|hurle|expliqu|souffle|soupir|chuchot|reprend|sourit|avoue|conclut)/;

  /** 12.5.5 : version des contes : « douce » (par défaut) ou « classique » (texte d'origine, ex. le loup dans la marmite). */
  const version = () => (store.get('conte.version', 'douce') === 'classique' ? 'classique' : 'douce');
  function variantOf(c) {
    if (version() !== 'classique' || !c.classique) return c;
    return Object.assign({}, c, { paras: c.paras.map((p, i) => c.classique[i] || p) });
  }
  const minutes = (c) => Math.max(1, Math.round(c.paras.join(' ').split(/\s+/).length / WPM));
  /** Minuscules, sans accents, apostrophe droite : même longueur que le texte d’origine (positions alignées). */
  const NORM = (s) => String(s).toLowerCase().replace(/’/g, "'").normalize('NFD').replace(/[̀-ͯ]/g, '');
  const esc = (a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Choisit au hasard un conte pas raconté depuis 7 jours ; sinon le plus ancien. */
  function pick(cat) {
    const list = LIB[cat] ? LIB[cat]() : [];
    if (!list.length) return null;
    const told = store.get(KEY, {}) || {}, now = Date.now();
    const at = (c) => told[cat + ':' + c.id] || 0;
    const fresh = list.filter((c) => now - at(c) >= WEEK);
    const pool = fresh.length ? fresh : [list.slice().sort((a, b) => at(a) - at(b))[0]];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** Cherche le personnage nommé dans une fenêtre de texte : le premier ou le dernier nom trouvé. */
  function find(str, cast, which) {
    let best = null;
    cast.forEach((ch, idx) => ch.n.forEach((a) => {
      const re = new RegExp('(^|[^a-z])' + esc(a) + '([^a-z]|$)', 'g');
      let m;
      while ((m = re.exec(str))) {
        const pos = m.index;
        if (!best || (which === 'first' ? pos < best.pos : pos > best.pos)) best = { idx, pos };
      }
    }));
    return best;
  }

  /** Découpe un conte en segments { text, vo } : narration (vo.slot 0) et répliques (une voix par personnage). */
  function segments(c, cat) {
    const cast = c.cast || (root.RFP_CASTS && root.RFP_CASTS[c.id]) || [];
    const narr = { slot: 0, style: NARR_STYLE[cat] || NARR_STYLE.adultes };
    const vos = {}; let next = 1;
    const voOf = (idx) => {
      const k = idx < 0 ? 'autre' : idx;
      if (!vos[k]) vos[k] = { slot: next++, style: idx < 0 ? 'personnage, voix expressive et naturelle' : cast[idx].s };
      return vos[k];
    };
    const out = []; let last = null, prevTail = '';
    for (const p of c.paras) {
      const n = NORM(p), re = /«\s*([^»]*?)\s*»/g;
      let pos = 0, m;
      while ((m = re.exec(p))) {
        if (p.slice(pos, m.index).trim()) out.push({ text: p.slice(pos, m.index), vo: narr });
        const afterN = n.slice(re.lastIndex, re.lastIndex + 80);
        let ch = null;
        if (ATTR.test(afterN)) ch = find(afterN.slice(0, 60), cast, 'first');                 // « … » dit le loup
        if (!ch) {                                                                             // le loup dit : « … »
          const from = Math.max(pos, m.index - 160);
          const ctx = NORM((pos === 0 ? prevTail : '') + p.slice(from, m.index));
          ch = find(ctx, cast, 'last');
        }
        if (!ch) ch = last;                                                                    // même personnage que la réplique précédente
        if (m[1].split(/\s+/).length < 3) {                                                  // « cheval de Troie » : un mot cité, pas une réplique
          out.push({ text: p.slice(pos, re.lastIndex), vo: narr });
        } else {
          out.push({ text: m[1], vo: voOf(ch ? ch.idx : -1) });
          last = ch;
        }
        pos = re.lastIndex;
      }
      if (p.slice(pos).trim()) out.push({ text: p.slice(pos), vo: narr });
      prevTail = p.slice(-160);
    }
    return out;
  }

  /** Lit le conte : une voix par personnage quand la voix IA est disponible. */
  function play(cat, c) {
    const told = store.get(KEY, {}) || {};
    told[cat + ':' + c.id] = Date.now();
    store.set(KEY, prune(told, 300));
    if (RF.stopNarration) RF.stopNarration();
    const key = 'conte:' + cat + ':' + c.id;
    c = variantOf(c);
    if (RF.narrateCast) return !!RF.narrateCast(segments(c, cat), { key, conte: true });
    return c.paras.every((p) => !!RF.narrate(p, { key }));
  }

  const CSS = '#conte-ask{position:fixed;inset:0;z-index:2147483100;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(4,3,14,.72);opacity:0;transition:opacity .35s ease}' +
    '#conte-ask.in{opacity:1}' +
    '#conte-ask .cb{width:min(440px,100%);border-radius:18px;padding:22px 20px;background:linear-gradient(160deg,#1d1047,#0b0823);border:1px solid rgba(127,233,255,.25);color:#eef;box-shadow:0 0 30px rgba(255,63,210,.25);font:500 15px/1.4 system-ui,sans-serif;text-align:center}' +
    '#conte-ask h2{margin:0 0 6px;font:800 20px/1.2 "Roboto Condensed","sans-serif-condensed",system-ui,sans-serif;color:#e9fbff}' +
    '#conte-ask p{margin:0 0 16px;color:#9fb0e6;font-size:13px}' +
    '#conte-ask .cbtns{display:flex;flex-direction:column;gap:10px}' +
    '#conte-ask button{font:700 16px/1 system-ui,sans-serif;padding:14px;border-radius:12px;border:0;cursor:pointer;color:#06040f;background:linear-gradient(90deg,#22e6ff,#c9a8ff)}' +
    '#conte-ask button.alt{background:rgba(127,233,255,.12);color:#cfe9ff;border:1px solid rgba(127,233,255,.3)}' +
    '#conte-ask button.ghost{background:none;color:#7f8cc7;font-weight:600;padding:8px;border:0}' +
    '#conte-ask .cnote{min-height:18px;margin-top:12px;font-size:13px;color:#7fe9ff}';

  let shown = false;
  function close(el) {
    el.classList.remove('in');
    setTimeout(() => el.remove(), 400);
  }

  async function choose(cat, el) {
    const note = el.querySelector('.cnote');
    if (cat === 'dev-enfants' || cat === 'dev-adultes' || cat === 'dev-mots') {   // 12.5.4 : devinettes ; 12.5.5 : les mots
      const ok = RF.devinettes && RF.devinettes.start(cat.slice(4));
      note.textContent = !ok ? 'Indisponible pour le moment.' : cat === 'dev-mots' ? 'Dix mots à apprendre, niveau ' + RF.kids.label() + '.' : 'Dix devinettes : prends ton temps pour réfléchir !';
      setTimeout(() => close(el), 1600); return;
    }
    if (cat === 'hmong') { await playHmong(note); setTimeout(() => close(el), 3200); return; }
    if (cat === 'recap') {
      note.textContent = 'Voici ton récap…';
      if (RF.journal) RF.journal.recap(true).catch(() => {});
      setTimeout(() => close(el), 1400); return;
    }
    if (cat === 'journal') {   // 12.5 : le journal RFP
      note.textContent = 'Préparation du journal…';
      const j = RF.journal ? await RF.journal.play().catch(() => ({ ok: false })) : { ok: false };
      note.textContent = j.ok ? 'Votre journal : ' + j.items + ' infos · environ ' + j.min + ' minutes.' : j.reason === 'vide' ? 'Pas encore d’actualités : il faut une connexion pour la première édition.' : 'La voix est désactivée : activez-la dans les réglages.';
      setTimeout(() => close(el), 2600); return;
    }
    // 12.4.6 : d'abord le pack audio (intégré ou téléchargé, sans clé), puis les contes enregistrés avec la voix IA
    const pk = RF.contesPack ? await RF.contesPack.play(cat).catch(() => ({ ok: false, reason: 'error' })) : { ok: false, reason: 'none' };
    if (pk.ok) { note.textContent = '« ' + pk.title + ' » · environ ' + pk.min + ' minutes' + (pk.fits ? ', fini avant l’arrivée' : '') + '. Bon trajet ! Il vous reste ' + pk.remaining + ' histoire(s) aujourd’hui.'; setTimeout(() => close(el), 2600); return; }
    if (pk.reason === 'day') { note.textContent = 'Vous avez déjà écouté vos histoires d’aujourd’hui. Revenez demain !'; setTimeout(() => close(el), 3000); return; }
    const r = RF.contesCache ? await RF.contesCache.play(cat).catch(() => ({ ok: false, reason: 'error' })) : { ok: false, reason: 'none' };
    if (r.ok) { note.textContent = '« ' + r.title + ' » · environ ' + r.min + ' minutes. Bon trajet ! Il vous reste ' + r.remaining + ' histoire(s) aujourd’hui.'; setTimeout(() => close(el), 2600); return; }
    if (r.reason === 'day') { note.textContent = 'Vous avez déjà écouté vos histoires d’aujourd’hui. Revenez demain !'; setTimeout(() => close(el), 3000); return; }
    // pas encore de conte enregistré : lecture en direct (voix IA, peut varier)
    const c = pick(cat);
    if (!c) { note.textContent = 'Aucune histoire disponible pour le moment.'; return; }
    const ok = play(cat, c);
    if (!ok) { note.textContent = 'La voix est désactivée : activez-la dans les réglages pour écouter l’histoire.'; setTimeout(() => close(el), 3500); return; }
    note.textContent = '« ' + c.title + ' » · environ ' + minutes(c) + ' minutes. Bon trajet !';
    setTimeout(() => close(el), 2600);
  }

  /** 12.5.6 : contes hmong : trois au plus (les plus récents), un nouveau par semaine ; la même semaine, on réécoute celui de la semaine. */
  async function hmongList() {
    const all = {};
    LIB.hmong().forEach((t, i) => { all[t.id] = { id: t.id, title: t.title, added: i + 1, text: t }; });
    const av = RF.contesPack ? await RF.contesPack.available().catch(() => []) : [];
    av.filter((a) => a.cat === 'hmong').forEach((a) => { const o = all[a.id] || { id: a.id, title: a.title, added: 0 }; o.audio = a; o.added = Math.max(o.added, a.added || 0); all[a.id] = o; });
    return Object.values(all).sort((a, b) => b.added - a.added).slice(0, 5);   // 12.5.14 : 5 contes hmong
  }
  /** 12.5.13 : à chaque fois un conte hmong différent : d'abord ceux jamais écoutés (le plus ancien d'abord),
   *  puis celui écouté il y a le plus longtemps. (Avant : le même toute la semaine.) */
  async function hmongWeek(now) {
    now = now || Date.now();
    const list = await hmongList(); if (!list.length) return null;
    const told = store.get('hmong.told', {}) || {};
    const untold = list.filter((x) => !told[x.id]);
    const cur = untold.length ? untold[untold.length - 1] : list.slice().sort((a, b) => (told[a.id] || 0) - (told[b.id] || 0))[0];
    const again = !!told[cur.id];
    told[cur.id] = now; store.set('hmong.told', prune(told, 100));
    return { c: cur, again, fresh: untold.length - 1, count: list.length };
  }
  async function playHmong(note) {
    const h = await hmongWeek(); if (!h) { note.textContent = 'Aucun conte hmong pour le moment.'; return false; }
    const c = h.c;
    let ok = false;
    if (c.audio && RF.contesPack && RF.contesPack.playOne) ok = RF.contesPack.playOne(c.audio);
    else if (c.text) ok = play('hmong', c.text);
    if (!ok) { note.textContent = 'La voix est désactivée : activez-la dans les réglages pour écouter l’histoire.'; return false; }
    note.textContent = 'Conte hmong : « ' + c.title + ' »' + (h.again ? ' (déjà écouté : de nouveaux contes hmong arrivent toutes les deux semaines).' : h.fresh > 0 ? ' · encore ' + h.fresh + ' jamais écouté' + (h.fresh > 1 ? 's' : '') + '.' : '.');
    return true;
  }

  /** 12.5.10 : bibliothèque : toutes les histoires, à choisir quand on veut (et par la voix). */
  async function library() {
    const av = RF.contesPack ? await RF.contesPack.available().catch(() => []) : [];
    const told = store.get(KEY, {}) || {}, out = [];
    for (const cat of ['enfants', 'adultes']) {
      const map = {};
      LIB[cat]().forEach((t) => { map[t.id] = { id: t.id, cat, title: t.title, min: minutes(t), text: t }; });
      av.filter((a) => a.cat === cat && !/~classique$/.test(a.id)).forEach((a) => {
        const o = map[a.id] || { id: a.id, cat, title: a.title };
        o.audio = a; o.min = Math.max(1, Math.round((a.secs || 0) / 60)) || o.min; map[a.id] = o;
      });
      av.filter((a) => a.cat === cat && /~classique$/.test(a.id)).forEach((a) => { const o = map[a.id.replace(/~classique$/, '')]; if (o) o.classic = a; });
      Object.values(map).forEach((o) => { o.told = told[cat + ':' + o.id] || 0; out.push(o); });
    }
    // contes hmong (12.5.13) : tous disponibles, « nouveau » sur ceux jamais écoutés
    const H = await hmongList(), ht = store.get('hmong.told', {}) || {};
    H.forEach((h) => out.push({ id: h.id, cat: 'hmong', title: h.title, audio: h.audio, text: h.text, min: h.audio ? Math.max(1, Math.round((h.audio.secs || 0) / 60)) : (h.text ? minutes(h.text) : 5), told: ht[h.id] || 0, locked: 0, isNew: !ht[h.id] }));
    return out;
  }
  /** Joue une histoire précise de la bibliothèque (version douce ou classique selon le réglage). */
  async function playStory(e) {
    if (!e) return false;
    if (e.cat === 'hmong') {
      if (e.locked) return false;
      const ht = store.get('hmong.told', {}) || {};
      ht[e.id] = Date.now(); store.set('hmong.told', ht);
      if (e.audio && RF.contesPack && RF.contesPack.playOne) return RF.contesPack.playOne(e.audio);
      return e.text ? play('hmong', e.text) : false;
    }
    const told = store.get(KEY, {}) || {}; told[e.cat + ':' + e.id] = Date.now(); store.set(KEY, prune(told, 300));
    const a = version() === 'classique' && e.classic ? e.classic : e.audio;
    if (a && RF.contesPack && RF.contesPack.playOne) return RF.contesPack.playOne(a);
    return e.text ? play(e.cat, e.text) : false;
  }
  /** 12.5.16 : contes favoris (épinglés sur ce téléphone, gardés dans la sauvegarde). */
  const favKey = (e) => e.cat + ':' + e.id;
  const favs = () => store.get('conte.fav', {}) || {};
  function toggleFav(e) { const f = favs(), k = favKey(e); if (f[k]) delete f[k]; else f[k] = Date.now(); store.set('conte.fav', f); return !!f[k]; }
  /** Trouve une histoire par son titre (même approximatif : « le haricot magique », « hansel »). */
  function findStory(list, words) {
    const W = (s) => NORM(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(les|des|une|qui|avec|dans|pour|sur|conte|histoire|version)$/.test(w));
    const q = W(words); if (!q.length) return null;
    let best = null, bs = 0;
    for (const e of list) {
      const t = W(e.title + ' ' + e.id.replace(/-/g, ' '));
      const n = q.filter((w) => t.some((x) => x === w || (w.length > 4 && (x.startsWith(w) || w.startsWith(x))))).length;
      const s = n / q.length + n / Math.max(4, t.length) * 0.01;
      if (n && s > bs) { bs = s; best = e; }
    }
    return bs >= 0.5 ? best : null;
  }
  const STORY_CMD = /^(?:🎤\s*)?(?:(?:ok|dis|hey)\s+\w+\s*,?\s*)?(?:lis|lit|lire|raconte|racontes|joue|mets|je veux|je voudrais)(?:[- ]?moi)?\s+(?:(?:l['’]|la |le |une )?(?:histoire|conte)s?\s*)?(?:de |du |des |d['’]|sur |intitulée? )?(.*?)\s*[?.!]*$/i;
  /** Commande vocale : « raconte-moi Jack et le haricot magique », « lis le conte du coq », « raconte une histoire ». */
  async function storyCommand(text) {
    const t = String(text || '').trim();
    // 12.5.16 : « mon conte favori », « mon histoire préférée »
    if (/\b(?:mon|ma|notre)\s+(?:conte|histoire)\s+(?:favori|favorite|pr[ée]f[ée]r[ée]e?)\b/i.test(t)) {
      const f = favs(), L = await library(), mine = L.filter((e) => f[favKey(e)]);
      if (!mine.length) { openLibrary(); return { open: true, noFav: true }; }
      const e = mine.sort((a, b) => (a.told || 0) - (b.told || 0))[0];   // celui écouté il y a le plus longtemps
      return playStory(e) ? { played: e } : false;
    }
    const m = STORY_CMD.exec(t); if (!m) return false;
    const named = /\b(?:histoires?|contes?)\b/i.test(t);   // « raconte » ne compte pas
    const rest = m[1] || '';
    if (named && (!rest || /^(?:une?|pour (?:les )?(?:enfants|adultes)|au hasard|n['’]importe laquelle|(?:la )?liste)$/i.test(rest))) { ask(true); return { open: true }; }
    if (!rest) return false;
    const e = findStory(await library(), rest);
    // pas une de nos histoires (« raconte-moi une blague », « l'histoire de Chartres ») : l'assistant répond
    if (!e) return false;
    if (e.locked) return { locked: e };
    return playStory(e) ? { played: e } : false;
  }
  function openLibrary(cat) { try { ask(true); } catch (e) { return; } setTimeout(() => { const b = document.querySelector('#conte-ask .clib'); if (b) b.click(); if (cat) setTimeout(() => { const t = document.querySelector('#conte-ask .ctab[data-c="' + cat + '"]'); if (t) t.click(); }, 50); }, 60); }
  async function showLibrary(el, cat) {
    const list = await library(), note = el.querySelector('.cnote');
    const cats = [['enfants', '🧸 Enfants'], ['adultes', '📖 Adultes'], ['hmong', '🌄 Hmong']];
    cat = cat || 'enfants';
    const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    const box = el.querySelector('.clist');
    const draw = () => {
      const fav = favs();
      // 12.5.16 : les favoris (★) en tête
      const items = list.filter((e) => e.cat === cat).sort((a, b) => (fav[favKey(b)] ? 1 : 0) - (fav[favKey(a)] ? 1 : 0) || NORM(a.title).localeCompare(NORM(b.title)));
      box.innerHTML = '<div class="ctabs">' + cats.map(([k, l]) => '<button type="button" class="ctab' + (k === cat ? ' on' : '') + '" data-c="' + k + '">' + l + '</button>').join('') + '</div>' +
        '<div class="citems">' + (items.length ? items.map((e, i) => '<div role="button" tabindex="0" class="citem" data-i="' + list.indexOf(e) + '"><span class="cfav" role="button" aria-label="' + (fav[favKey(e)] ? 'Retirer des favoris' : 'Ajouter aux favoris') + '">' + (fav[favKey(e)] ? '★' : '☆') + '</span><b>' + esc(e.title) + '</b><small>' +
          (e.isNew ? '✨ jamais écouté · ' : '') + (e.locked ? '🔒 le ' + new Date(e.locked).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '≈ ' + (e.min || 5) + ' min' + (e.told ? ' · ✓ déjà écoutée' : '')) + '</small></div>').join('') : '<p class="m">Aucune histoire ici pour le moment.</p>') + '</div>';
    };
    draw();
    el.querySelector('.ctiles').classList.add('hidden'); box.classList.remove('hidden');
    el.querySelector('h2').textContent = 'Choisis une histoire';
    note.textContent = '★ = favori. Tu peux aussi dire à l’assistant : « Raconte-moi Hansel et Gretel » ou « Mon conte favori ».';
    box.onclick = (ev) => {
      ev.stopPropagation();
      const t = ev.target.closest('.ctab'); if (t) { cat = t.dataset.c; draw(); return; }
      const st = ev.target.closest('.cfav');
      if (st) { const e0 = list[+st.closest('.citem').dataset.i]; toggleFav(e0); draw(); return; }
      const b = ev.target.closest('.citem'); if (!b) return;
      const e = list[+b.dataset.i];
      Promise.resolve(playStory(e)).then((ok) => {
        note.textContent = ok ? '« ' + e.title + ' » · environ ' + (e.min || 5) + ' minutes. Bonne écoute !' : 'La voix est désactivée : activez-la dans les réglages pour écouter l’histoire.';
        if (ok) setTimeout(() => close(el), 1800);
      });
    };
  }

  /** Affiche la question une seule fois par lancement. */
  /** 12.5.4 : un seul menu clair « Que veux-tu écouter ? » ; réouvrable avec le bouton casque de la carte. */
  const TILES = [
    ['enfants', '🧸', 'Conte', 'pour enfants'], ['adultes', '📖', 'Conte', 'pour adultes'],
    ['dev-enfants', '🧩', 'Devinettes', 'pour enfants'], ['dev-adultes', '🎯', 'Devinettes', 'pour adultes'],
    ['dev-mots', '🔤', 'Les mots', 'apprendre en jouant'], ['journal', '📰', 'Le journal', 'actualités'],
    ['recap', '☀️', 'Mon récap', 'météo, agenda'], ['hmong', '🌄', 'Conte hmong', 'un différent à chaque fois'],
  ];
  function ask(force) {
    if ((shown && !force) || document.getElementById('conte-ask')) return;
    shown = true;
    if (!document.getElementById('conte-css')) { const st = document.createElement('style'); st.id = 'conte-css'; st.textContent = CSS + TCSS; document.head.appendChild(st); }
    const el = document.createElement('div');
    el.id = 'conte-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="cb"><h2>Que veux-tu écouter ?</h2>' +
      '<div class="ctiles">' + TILES.map(([k, ic, t, sub]) => '<button type="button" class="ctile" data-cat="' + k + '"><span class="ci">' + ic + '</span><b>' + t + '</b><small>' + sub + '</small></button>').join('') + '</div>' +
      '<div class="cnote" aria-live="polite"></div><p class="cprog" style="margin:8px 0 0;font-size:12px"></p>' +
      '<div class="clist hidden"></div>' +
      '<div class="cfoot"><button type="button" class="ghost" data-cat="none">Plus tard</button><button type="button" class="ghost clib">📚 Choisir une histoire</button><button type="button" class="ghost cset">Réglages…</button></div>' +
      '<div class="cmenu hidden"><button type="button" class="ghost cdl">Pack des contes</button><button type="button" class="ghost cgem">Nouveaux contes avec ma clé Gemini</button><button type="button" class="ghost cjr">Journal, agenda et radio</button><button type="button" class="ghost cage"></button><button type="button" class="ghost cver"></button><button type="button" class="ghost cerr"></button></div></div>';
    document.body.appendChild(el);
    const pr = RF.contesCache && RF.contesCache.progress && RF.contesCache.progress();
    const pk = RF.contesPack, cc = RF.contesCache;
    const bdl = el.querySelector('.cdl'), bgm = el.querySelector('.cgem');
    if (!pk || !pk.remote()) bdl.style.display = 'none';
    if (!cc || !(RF.settings && ((RF.settings.gemini || {}).key || (RF.settings.openai || {}).key))) bgm.style.display = 'none';
    el.querySelector('.clib').addEventListener('click', (ev) => { ev.stopPropagation(); showLibrary(el); });
    el.querySelector('.cset').addEventListener('click', (ev) => { ev.stopPropagation(); el.querySelector('.cmenu').classList.toggle('hidden'); });
    bdl.addEventListener('click', (ev) => { ev.stopPropagation(); close(el); pk.onboard(); });
    bgm.addEventListener('click', (ev) => { ev.stopPropagation(); close(el); cc.onboard(); });
    const ba = el.querySelector('.cage');
    const alab = () => { ba.textContent = 'Âge des enfants : ' + (RF.kids ? RF.kids.label() : '5 ans') + ' (toucher pour changer)'; };
    if (RF.kids) { alab(); ba.addEventListener('click', (ev) => { ev.stopPropagation(); const a = RF.kids.age(), n = a >= 12 ? 3 : a + 0.5; RF.kids.set(n); alab(); }); } else ba.style.display = 'none';
    const bv = el.querySelector('.cver');
    const vlab = () => { bv.textContent = 'Contes : version ' + version() + (version() === 'douce' ? ' (toucher pour la version classique)' : ' (toucher pour la version douce)'); };
    vlab(); bv.addEventListener('click', (ev) => { ev.stopPropagation(); store.set('conte.version', version() === 'douce' ? 'classique' : 'douce'); vlab(); });
    const be = el.querySelector('.cerr'), rp = window.RFP_REPORTS;
    const lab = () => { be.textContent = 'Rapports d’erreurs anonymes : ' + (rp && rp.enabled() ? 'oui' : 'non'); };
    if (rp) { lab(); be.addEventListener('click', (ev) => { ev.stopPropagation(); rp.set(!rp.enabled()); lab(); }); } else be.style.display = 'none';
    el.querySelector('.cjr').addEventListener('click', (ev) => { ev.stopPropagation(); close(el); if (RF.journal) RF.journal.settings(); });
    const pp = pk && pk.progress();
    if (pp && pp.embedded) el.querySelector('.cprog').textContent = pp.total + ' contes sur le téléphone, sans Internet.';
    else if (pp && pp.total) el.querySelector('.cprog').textContent = 'Pack des contes : ' + pp.have + '/' + pp.total + ' téléchargés.';
    else if (pr && pr.ready) el.querySelector('.cprog').textContent = 'Contes enregistrés avec la voix IA : ' + pr.enfants + ' enfants, ' + pr.adultes + ' adultes.';
    hmongList().then((H) => { const ht = store.get('hmong.told', {}) || {}, n = H.filter((h) => !ht[h.id]).length, t = el.querySelector('.ctile[data-cat="hmong"] small'); if (t && n) t.textContent = '✨ ' + n + ' nouveau' + (n > 1 ? 'x' : ''); }).catch(() => {});
    requestAnimationFrame(() => el.classList.add('in'));
    el.addEventListener('click', (ev) => {
      if (ev.target === el) return close(el);
      const b = ev.target.closest && ev.target.closest('button[data-cat]');
      if (!b) return;
      if (b.dataset.cat === 'none') return close(el);
      el.querySelectorAll('.ctile').forEach((x) => { x.disabled = true; });
      choose(b.dataset.cat, el);
    });
  }
  const TCSS = '#conte-ask .ctiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:6px 0 4px}' +
    '#conte-ask .ctile{display:flex;flex-direction:column;align-items:center;gap:2px;padding:14px 6px;border-radius:14px;border:1px solid rgba(127,233,255,.22);background:rgba(127,233,255,.08);color:#e9fbff;font:600 15px/1.2 system-ui,sans-serif;cursor:pointer}' +
    '#conte-ask .ctile .ci{font-size:28px;line-height:1.1}#conte-ask .ctile small{color:#9fb0e6;font-size:12px;font-weight:500}' +
    '#conte-ask .ctile:active{transform:scale(.97)}#conte-ask .cfoot{display:flex;justify-content:space-between;margin-top:4px}' +
    '#conte-ask .clist.hidden,#conte-ask .ctiles.hidden{display:none}#conte-ask .ctabs{display:flex;gap:6px;margin:4px 0 8px}#conte-ask .ctab{flex:1;padding:8px 4px;border-radius:12px;border:1px solid rgba(127,233,255,.25);background:transparent;color:#cfe;font:600 13px system-ui,sans-serif}#conte-ask .ctab.on{background:rgba(127,233,255,.18);color:#fff}' +
    '#conte-ask .citems{max-height:52vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px;-webkit-overflow-scrolling:touch}#conte-ask .citem{text-align:left;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#fff;font:600 15px system-ui,sans-serif}#conte-ask .citem small{display:block;font-weight:400;font-size:12px;color:#9fb0e6;margin-top:2px}#conte-ask .citem:disabled{opacity:.55}#conte-ask .citem{position:relative;padding-right:44px}#conte-ask .cfav{position:absolute;right:6px;top:50%;transform:translateY(-50%);font-size:24px;line-height:1;padding:8px;color:#ffd166}' +
    '#conte-ask .cmenu{display:flex;flex-direction:column;gap:2px;margin-top:4px;padding-top:6px;border-top:1px solid rgba(255,255,255,.1)}#conte-ask .cmenu.hidden{display:none}';

  /** Attend la fin de l’écran de démarrage, puis pose la question. */
  function start() {
    if (location.search.indexOf('noconte') >= 0 || navigator.webdriver) return;   // tests automatisés : rien à afficher
    // 12.5.7 : rien ne parle avant le code d'accès
    if (window.RFP_LOCKED) { window.addEventListener('rfp-unlocked', () => setTimeout(start, 300), { once: true }); return; }
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      const sp = document.getElementById('splash');
      if (!sp || sp.classList.contains('out') || tries > 20) {
        clearInterval(iv);
        const pk = RF.contesPack;   // 12.4.6 : seul le pack (sans clé) est proposé au démarrage ; la voix IA reste en option
        // 12.5 : récapitulatif du jour (première ouverture du jour), puis la question
        const go = () => { if (RF.journal) RF.journal.recap(false).catch(() => {}); ask(); };
        setTimeout(() => { (pk && pk.needOnboard() ? pk.onboard() : Promise.resolve()).then(go, go); }, 800);
      }
    }, 500);
  }

  RF.contes = { version, variantOf, LIB, pick, play, segments, minutes, ask, open: () => ask(true), NARR_STYLE, NORM, hmongList, hmongWeek, library, playStory, findStory, storyCommand, openLibrary, toggleFav, favs };
  RF.storyCommand = storyCommand;
  // 12.5.4 : le bouton casque de la carte rouvre le menu à tout moment
  const bl = typeof document.getElementById === 'function' && document.getElementById('btn-listen');
  if (bl) bl.addEventListener('click', () => ask(true));
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})(window);
