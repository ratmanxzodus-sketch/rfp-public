/* RoadFusion Pulse 12.5.4 — devinettes pour enfants et pour adultes (12.5.11 : séries de 20, renouvelées chaque nuit par le robot).
   Chaque devinette : lecture, puis un vrai temps de réflexion (30 s enfants, 40 s adultes) avec une barre qui se vide ;
   pour les enfants, l'indice est dit à mi-temps ; la réponse vient à la fin, ou plus tôt avec le bouton « Réponse ».
   Les passagers peuvent toucher Indice / Réponse / Suivante / Arrêter. Pas la même devinette avant 7 jours. */
(function (root) {
  'use strict';
  const RF = window.RF, { store } = UI;
  /** 12.5.15 : mémoire bornée : on garde les n plus récentes (les devinettes retirées du serveur finissent par partir). */
  const prune = (m, n) => { const e = Object.entries(m || {}); if (e.length <= n) return m; return Object.fromEntries(e.sort((a, b) => b[1] - a[1]).slice(0, n)); };
  const KEY = 'dev.told', WEEK = 7 * 86400e3, N = 20, NM = 10;   // 12.5.11 : 20 devinettes par série (les mots : 10)
  const THINK = { enfants: 30e3, adultes: 40e3, mots: 25e3 }, AFTER = 7e3;

  /* 12.5.5 : l'application grandit avec les enfants. Âge de départ : 5 ans le 18/12/2026 (modifiable) ;
     tous les 6 mois, + 6 mois. Le niveau (5, 6, 7 ans…) choisit les mots ; le robot GitHub écrit les contes
     et les nouveaux mots pour l'âge du moment. */
  const BASE = { age: 5, at: '2026-12-18' };
  function kidsAge(now) {
    const b = store.get('kids.base', BASE) || BASE, t = Date.parse(b.at) || Date.parse(BASE.at);
    const months = Math.max(0, ((now || Date.now()) - t) / (30.4375 * 86400e3));
    return (+b.age || 5) + Math.floor(months / 6) * 0.5;
  }
  const ageLabel = (a) => (a % 1 ? Math.floor(a) + ' ans et demi' : a + ' ans');
  /* 12.7.1 : les enfants trouvaient tout : les devinettes visent « âge + 1 an et demi » (réglable : dev.plus).
     Celles de ce niveau passent d'abord ; les anciennes, plus faciles, seulement s'il n'y a plus rien. */
  const riddleLevel = (now) => kidsAge(now) + (+store.get('dev.plus', 1.5) || 0);
  const hard = (cat, d) => cat !== 'enfants' || (+d.lv || 0) >= riddleLevel() - 0.25;
  RF.kids = { age: kidsAge, label: () => ageLabel(kidsAge()), set: (age) => store.set('kids.base', { age: Math.max(2, Math.min(14, Math.round(age * 2) / 2)), at: new Date().toISOString().slice(0, 10) }) };
  /** Mots du niveau de l'âge (et ceux du robot), puis ceux des niveaux d'avant s'il en manque. */
  function mots() {
    const all = Object.assign({}, root.RFP_MOTS || {}), extra = (store.get('jeux.remote', null) || {}).mots || {};
    Object.keys(extra).forEach((k) => { all[k] = (all[k] || []).concat(extra[k]); });
    const lv = Object.keys(all).map(Number).sort((a, b) => a - b), age = Math.floor(kidsAge());
    const mine = lv.filter((l) => l <= age).pop() || lv[0];
    const pick = lv.filter((l) => l <= mine).sort((a, b) => b - a).reduce((a, l) => a.concat((all[l] || []).map((w) => Object.assign({ lv: l }, w))), []);
    return pick.map((w) => ({ q: 'Sais-tu ce que veut dire le mot « ' + w.m + ' » ?', h: w.e, a: w.x, m: w.m, lv: w.lv }));
  }
  const STYLE = {
    mots: 'Maîtresse d’école maternelle douce et enthousiaste qui explique un mot à un enfant : voix lente, claire et chaleureuse.',
    enfants: 'Animatrice joyeuse qui pose une devinette à des enfants de 5 ans : voix douce, enjouée, lente et claire.',
    adultes: 'Animateur de jeu radio, voix chaleureuse, malicieuse et posée.',
  };
  /** 12.5.11 : devinettes livrées + nouvelles devinettes du robot (datées : premier entré, premier sorti). */
  const lib = (cat) => (cat === 'mots' ? mots() : ((root.RFP_DEVINETTES || {})[cat] || []).concat((((store.get('jeux.remote', null) || {}).devinettes || {})[cat] || []).map((d) => Object.assign({ robot: true }, d))));
  const nq = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const idOf = (cat, d) => (cat === 'mots' ? cat + ':' + d.a : cat + ':' + nq(d.q));
  /** Temps de lecture estimé (≈ 2,4 mots par seconde) : la réflexion commence après la question. */
  const speakMs = (t) => Math.round(String(t).split(/\s+/).length / 2.4 * 1000) + 1200;

  /** Devinettes : d'abord celles jamais posées (celles du robot dans l'ordre d'arrivée, puis les autres au hasard) ;
   *  une devinette posée est « faite » et ne revient que s'il n'y a plus rien de neuf (la plus ancienne d'abord).
   *  Mots : jamais posés depuis 7 jours, ceux du niveau d'abord. */
  function pick(cat, n) {
    const list = lib(cat), told = store.get(KEY, {}) || {}, now = Date.now();
    const at = (d) => told[idOf(cat, d)] || 0;
    if (cat !== 'mots') {
      const seen = new Set(), uniq = list.filter((d) => { const k = idOf(cat, d); if (seen.has(k)) return false; seen.add(k); return true; });
      const neuf = uniq.filter((d) => !at(d));
      const robot = neuf.filter((d) => d.robot && hard(cat, d)).sort((a, b) => (a.at || 0) - (b.at || 0));
      const base = neuf.filter((d) => !d.robot && hard(cat, d)).sort(() => Math.random() - 0.5);
      const easy = neuf.filter((d) => !hard(cat, d)).sort(() => Math.random() - 0.5);
      const faites = uniq.filter((d) => at(d)).sort((a, b) => (hard(cat, b) - hard(cat, a)) || at(a) - at(b));
      return robot.concat(base, easy, faites).slice(0, n || N);
    }
    const top = cat === 'mots' && list.length ? Math.max.apply(null, list.map((d) => d.lv)) : 0;
    const fresh = list.filter((d) => now - at(d) >= WEEK).sort(() => Math.random() - 0.5).sort((a, b) => (b.lv === top) - (a.lv === top));
    const old = list.filter((d) => now - at(d) < WEEK).sort((a, b) => at(a) - at(b));
    return fresh.concat(old).slice(0, n || N);
  }
  function say(t, cat) {
    if (RF.narrateCast) return RF.narrateCast([{ text: t, vo: { slot: 0, style: STYLE[cat] } }], { conte: true, key: 'dev:' + Date.now() });
    return RF.narrate(t, {});
  }

  let S = null;   // partie en cours
  const T = (fn, ms) => { const id = setTimeout(fn, ms); S.timers.push(id); return id; };
  const clear = () => { if (S) { S.timers.forEach(clearTimeout); S.timers = []; } };

  function ui() {
    if (typeof document.createElement !== 'function' || !document.body) return null;
    let el = document.getElementById('dev-card');
    if (el) return el;
    el = document.createElement('div'); el.id = 'dev-card'; el.setAttribute('role', 'dialog');
    el.style.cssText = 'position:fixed;left:10px;right:10px;bottom:calc(var(--bottom-ui,64px) + 10px);z-index:2147483050;padding:14px;border-radius:16px;background:linear-gradient(160deg,#1d1047,#0b0823);border:1px solid rgba(127,233,255,.3);color:#eef;font:500 15px/1.4 system-ui,sans-serif;box-shadow:0 0 24px rgba(255,63,210,.25)';
    const b = 'flex:1;padding:12px 6px;border-radius:11px;border:0;font:700 14px/1 system-ui,sans-serif;cursor:pointer;';
    el.innerHTML = '<div style="display:flex;justify-content:space-between;font-size:12px;color:#9fb0e6"><span class="dn"></span><span class="ds"></span></div>' +
      '<div class="dq" style="margin:8px 0;font-weight:700;font-size:17px"></div>' +
      '<div class="dh" style="min-height:18px;color:#ffd37f;font-size:14px"></div>' +
      '<div class="da" style="min-height:22px;color:#7fe9ff;font-weight:800;font-size:18px;margin-top:4px"></div>' +
      '<div style="height:5px;margin:10px 0;border-radius:3px;background:rgba(255,255,255,.12)"><div class="dt" style="height:100%;width:100%;border-radius:3px;background:linear-gradient(90deg,#22e6ff,#c9a8ff);transform-origin:left"></div></div>' +
      '<div style="display:flex;gap:8px"><button class="b-h" style="' + b + 'background:rgba(255,211,127,.18);color:#ffd37f">Indice</button>' +
      '<button class="b-a" style="' + b + 'background:linear-gradient(90deg,#22e6ff,#c9a8ff);color:#06040f">Réponse</button>' +
      '<button class="b-n" style="' + b + 'background:rgba(127,233,255,.12);color:#cfe9ff">Suivante</button>' +
      '<button class="b-x" style="' + b + 'flex:0 0 46px;background:none;color:#9fb0e6;border:1px solid rgba(255,255,255,.15)" aria-label="Arrêter">✕</button></div>';
    document.body.appendChild(el);
    el.querySelector('.b-h').addEventListener('click', () => hint(true));
    el.querySelector('.b-a').addEventListener('click', () => reveal());
    el.querySelector('.b-n').addEventListener('click', () => next());
    el.querySelector('.b-x').addEventListener('click', () => stop(true));
    return el;
  }
  function paint() {
    const el = ui(); if (!el || !S) return;
    const d = S.list[S.i];
    el.querySelector('.dn').textContent = (S.cat === 'mots' ? 'Mot ' : 'Devinette ') + (S.i + 1) + ' / ' + S.list.length;
    el.querySelector('.ds').textContent = S.cat === 'mots' ? 'Les mots · ' + ageLabel(kidsAge()) : S.cat === 'enfants' ? 'Pour les enfants · niveau ' + ageLabel(riddleLevel()) : 'Pour les grands';
    el.querySelector('.dq').textContent = d.q;
    el.querySelector('.dh').textContent = S.hinted ? 'Indice : ' + d.h : '';
    el.querySelector('.da').textContent = S.shown ? d.a : '';
    const bar = el.querySelector('.dt');
    bar.style.transition = 'none'; bar.style.transform = S.shown ? 'scaleX(0)' : 'scaleX(1)';
    if (!S.shown) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = 'transform ' + Math.round(S.left / 1000) + 's linear'; bar.style.transform = 'scaleX(0)'; }));
  }

  function ask() {
    clear();
    const d = S.list[S.i];
    S.hinted = false; S.shown = false;
    const nb = S.list.length === 20 ? 'vingt' : S.list.length === 10 ? 'dix' : String(S.list.length);
    const intro = S.i === 0 ? (S.cat === 'mots' ? 'C’est parti pour ' + nb + ' mots à apprendre ! ' : S.cat === 'enfants' ? 'C’est parti pour ' + nb + ' devinettes ! Écoute bien. ' : nb.charAt(0).toUpperCase() + nb.slice(1) + ' devinettes, c’est parti. ') : '';
    const q = intro + (S.cat === 'mots' ? 'Mot numéro ' + (S.i + 1) + '. ' : 'Devinette numéro ' + (S.i + 1) + '. ') + d.q;
    say(q, S.cat);
    const think = THINK[S.cat], wait = speakMs(q);
    S.left = think + wait;
    paint();
    if (S.cat !== 'adultes') T(() => hint(false), wait + think / 2);
    T(() => { if (!S.shown) say(S.cat !== 'adultes' ? 'Encore un petit peu de temps…' : 'Plus que quelques secondes…', S.cat); }, wait + think - 8000);
    T(() => reveal(), wait + think);
  }
  function hint(fromButton) {
    if (!S || S.hinted || S.shown) return;
    S.hinted = true;
    say((fromButton ? '' : S.cat === 'mots' ? 'Écoute cette phrase : ' : 'Un petit indice : ') + S.list[S.i].h, S.cat);
    const el = ui(); if (el) el.querySelector('.dh').textContent = 'Indice : ' + S.list[S.i].h;
  }
  function reveal() {
    if (!S || S.shown) return;
    clear();
    S.shown = true;
    const d = S.list[S.i], told = store.get(KEY, {}) || {};
    told[idOf(S.cat, d)] = Date.now(); store.set(KEY, prune(told, 1500));
    say((S.cat === 'mots' ? 'Voici ce que ça veut dire : ' : 'La réponse : ') + d.a, S.cat);
    S.left = 0; paint();
    T(() => next(), speakMs(d.a) + AFTER);
  }
  function next() {
    if (!S) return;
    if (!S.shown) return reveal();
    clear();
    S.i += 1;
    if (S.i >= S.list.length) return stop(false);
    ask();
  }
  function stop(byUser) {
    if (!S) return;
    clear();
    const cat = S.cat, n = S.list.length; S = null;
    const el = typeof document.getElementById === 'function' && document.getElementById('dev-card'); if (el) el.remove();
    if (!byUser) say(cat === 'mots' ? 'Bravo ! Tu connais maintenant ' + (n === 10 ? 'dix' : n) + ' nouveaux mots. Essaie de les utiliser aujourd’hui !' : cat === 'enfants' ? 'Bravo, c’est fini ! Tu as été super. À bientôt pour d’autres devinettes !' : 'C’était la dernière. Merci d’avoir joué !', cat);
  }
  /** Lance une série de 20 devinettes (10 mots). */
  function start(cat) {
    if (!lib(cat).length) return false;
    if (S) stop(true);
    if (RF.stopNarration) RF.stopNarration();
    S = { cat, list: pick(cat, cat === 'mots' ? NM : N), i: 0, timers: [], hinted: false, shown: false, left: 0 };
    ask();
    return true;
  }

  RF.devinettes = { riddleLevel, hard, start, stop, next, reveal, hint, pick, state: () => S, THINK, kidsAge, mots, lib, N, NM };
})(window);
