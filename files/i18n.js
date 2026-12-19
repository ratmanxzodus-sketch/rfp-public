/* RoadFusion Pulse 8.3 — langue de l'application : français (France), anglais (USA), japonais, hmong.
 *
 *  • Interface : dictionnaire local (translations.js) appliqué sur tous les éléments [data-i18n] (texte),
 *    [data-i18n-ph] (placeholder), [data-i18n-aria] (aria-label), [data-i18n-title] (title), sans recharger.
 *    Les fiches et bandeaux créés par le code sont traduits quand leur texte figure dans le dictionnaire.
 *    Case manquante (hmong, longues notes) : traduction par l'IA à la première utilisation, gardée sur le téléphone.
 *  • IA : consigne « Réponds STRICTEMENT en <langue> » dans le prompt système (ai.js) ; réponses, fiches, récits
 *    et audioguide dans la langue choisie ; les textes déjà écrits en français (Outrouville, Wikipédia) sont traduits
 *    par l'IA avant d'être lus, et gardés (IndexedDB) : une phrase traduite ne coûte plus rien.
 *  • Voix : français, anglais et japonais → voix du téléphone de cette langue (pont natif). Hmong, ou langue sans
 *    voix installée → voix IA (Gemini, sinon OpenAI). Sans voix IA → le texte s'affiche à l'écran avec un avertissement.
 *  • Guidage : consignes Valhalla directement en anglais / japonais ; en hmong, consigne traduite en 2 s au plus.
 */
(function (root) {
  'use strict';
  const T = root.Translations;
  if (typeof window === 'undefined' || !window.RF || !window.UI || !T) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { store, Speech, esc } = UI;

  // migration : « fr » (avant 8.3) → « fr-FR » ; la langue est aussi gardée seule dans localStorage
  const saved = (() => { try { return localStorage.getItem('rf.lang'); } catch (e) { return null; } })();
  const norm = T.normLang;
  if (settings.lang !== norm(settings.lang) || (saved && norm(saved) !== settings.lang && !settings.langSet)) { settings.lang = norm(saved || settings.lang); try { RF.saveSettings(); } catch (e) { /* ignoré */ } }
  const lang = () => norm(settings.lang);
  const isFr = () => lang() === 'fr-FR';
  const CODE = { 'fr-FR': 'fr', 'en-US': 'en', 'ja-JP': 'ja', hmn: 'hmn' };

  /* --- traductions par l'IA, gardées (mémoire + IndexedDB via le cache sémantique, sans limite de durée) --- */
  const mem = {};                                             // { lang: { texte: traduction } } pour l'accès immédiat
  const memOf = (l) => (mem[l] = mem[l] || store.get('i18n.' + l, {}));
  let saveT = 0;
  function remember(l, k, v) {
    const m = memOf(l); m[k] = v;
    const ks = Object.keys(m); if (ks.length > 800) ks.slice(0, ks.length - 800).forEach((x) => delete m[x]);
    clearTimeout(saveT); saveT = setTimeout(() => store.set('i18n.' + l, m), 1500);
  }
  const fnv = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; };
  const PROMPT = {
    'en-US': 'Translate the text into natural American English (en-US). Keep place names, street names, brands and numbers unchanged. Answer only with the translation, no quotes, no explanation.',
    'ja-JP': '次の文章を自然な日本語（です・ます調）に翻訳してください。地名・通り名・ブランド名・数字はそのまま残します。翻訳文だけを答え、引用符や説明は付けないでください。',
    hmn: 'Traduis en hmong blanc (Hmoob Dawb, alphabet RPA), tel que parlé par la communauté hmong de Guyane française. Garde les noms de lieux, de rues et de marques en français, ainsi que les nombres. Réponds uniquement par la traduction, sans guillemets ni explication.',
  };
  const inflight = {};
  /** Traduit un texte français vers la langue choisie (ou `to`). null si impossible (pas de clé, hors ligne…). */
  const GTX = { 'hmn': 'hmn', 'en-US': 'en', 'ja-JP': 'ja' };
  /** 11.7 : Google Traduction (point d'accès public, sans clé) — repli quand aucune clé d'IA n'est enregistrée. */
  async function gtx(text, l, timeoutMs) {
    const tl = GTX[l] || String(l).split('-')[0];
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(() => ctl && ctl.abort(), Math.min(timeoutMs || 12000, 12000));
    try {
      const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=' + encodeURIComponent(tl) + '&dt=t&q=' + encodeURIComponent(String(text).slice(0, 4500)), { signal: ctl ? ctl.signal : undefined });
      if (!r.ok) return null;
      const j = await r.json();
      const out = ((j && j[0]) || []).map((x) => (x && x[0]) || '').join('').trim();
      return out && out.length <= String(text).length * 4 + 60 ? out : null;
    } catch (e) { return null; } finally { clearTimeout(to); }
  }
  RF._gtx = gtx;
  async function translate(text, timeoutMs, to) {
    const l = to || lang(), t = String(text || '').trim();
    if (!t || l === 'fr-FR') return t;
    const d = T.tr(t, l); if (d) return d;
    const m = memOf(l); if (m[t]) return m[t];
    const ck = { kind: 'trad', lang: l, q: t, poi: fnv(t) };
    const hit = await AI.SemCache.get(ck, 1).catch(() => null);
    if (hit) { m[t] = hit; return hit; }
    const o = RF.geminiOpts ? RF.geminiOpts() : {};
    if (!navigator.onLine) return null;
    // 11.7 : sans clé d'IA (téléphone de la compagne), traduction par Google Traduction (hmong compris), sans compte
    if (!AI.hasAnyKey(o)) return gtx(t, l, timeoutMs).then((x) => { if (x) { remember(l, t, x); AI.SemCache.put(ck, x, true); } return x; }).catch(() => null);
    const key = l + '|' + t;
    if (!inflight[key]) {
      inflight[key] = AI.generate(Object.assign({}, o, { timeoutMs: timeoutMs || 15000, kind: 'traduction', noLang: true }), {
        systemInstruction: { parts: [{ text: PROMPT[l] }] },                       // consigne fixe en tête (cache du fournisseur)
        contents: [{ role: 'user', parts: [{ text: t }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: Math.min(1200, 80 + t.length * 2) },
      }).then((j) => {
        const c = j && j.candidates && j.candidates[0];
        const out = ((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim().replace(/^["«»“”「」]+|["«»“”「」]+$/g, '');
        if (out.length < 1 || out.length > t.length * 4 + 60) return null;          // 9.5 : réponse sans rapport → rejetée
        remember(l, t, out); AI.SemCache.put(ck, out, true);
        return out;
      }).catch(() => null).finally(() => { setTimeout(() => delete inflight[key], 0); });
    }
    return inflight[key];
  }
  RF.translate = translate;
  /** 9.5 : traduit plusieurs libellés en un seul appel (« 1. … » par ligne). Renvoie le nombre de libellés gardés. */
  async function translateBatch(list, l) {
    const o = RF.geminiOpts ? RF.geminiOpts() : {};
    const j = await AI.generate(Object.assign({}, o, { timeoutMs: 25000, kind: 'traduction', noLang: true }), {
      systemInstruction: { parts: [{ text: PROMPT[l] + ' Input: numbered lines. Output: the same numbers, one translated line each, same order.' }] },
      contents: [{ role: 'user', parts: [{ text: list.map((t, i) => `${i + 1}. ${t}`).join('\n') }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: Math.min(2000, 120 + list.join('').length * 3) },
    });
    const c = j && j.candidates && j.candidates[0];
    const txt = ((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('');
    let n = 0;
    txt.split(/\n+/).forEach((line) => {
      const mm = /^\s*(\d+)[.)、:]\s*(.+?)\s*$/.exec(line); if (!mm) return;
      const k = list[+mm[1] - 1], v = mm[2].replace(/^["«»“”「」]+|["«»“”「」]+$/g, '');
      if (k && v && v.length <= k.length * 4 + 60) { remember(l, k, v); AI.SemCache.put({ kind: 'trad', lang: l, q: k, poi: fnv(k) }, v, true); n++; }
    });
    return n;
  }
  RF._translateBatch = translateBatch;
  /** Traduction immédiate d'un libellé (dictionnaire, puis traductions déjà obtenues), sinon le texte d'origine. */
  RF.t = function (fr) {
    const l = lang(); if (l === 'fr-FR') return fr;
    return T.tr(fr, l) || memOf(l)[String(fr).trim()] || fr;
  };
  const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

  /* --- interface --- */
  const REV = {};                                             // traduction → français (retour au français, changement de langue)
  T.LANGS.forEach((l) => { Object.keys(T.translations[l]).forEach((k) => { REV[T.translations[l][k]] = k; }); });
  const ATTRS = [['data-i18n-ph', 'placeholder'], ['data-i18n-aria', 'aria-label'], ['data-i18n-title', 'title']];
  let pendingAi = new Set(), aiT = 0;
  function label(k) {
    const l = lang(); if (l === 'fr-FR') return k;
    const v = T.tr(k, l) || memOf(l)[k];
    if (v) return v;
    if (k.length > 2 && /[a-zà-ÿ]/i.test(k)) pendingAi.add(k);          // case vide (hmong, longues notes) : IA, puis réaffichage
    return k;
  }
  function setText(el, v) {
    if (el.tagName === 'OPTION' || !el.children.length) { if (el.textContent !== v) el.textContent = v; return; }
    for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { n.nodeValue = n.nodeValue.replace(n.nodeValue.trim(), v); return; }
  }
  /** Applique les traductions à tous les éléments marqués (document entier par défaut). */
  function applyTranslations(scope) {
    const r = scope || document;
    r.querySelectorAll('[data-i18n]').forEach((el) => setText(el, label(el.getAttribute('data-i18n'))));
    ATTRS.forEach(([a, attr]) => r.querySelectorAll('[' + a + ']').forEach((el) => { const v = label(el.getAttribute(a)); if (el.getAttribute(attr) !== v) el.setAttribute(attr, v); }));
    if (pendingAi.size && !aiT) aiT = setTimeout(flushAi, 400);
  }
  RF.applyTranslations = applyTranslations;
  async function flushAi() {
    aiT = 0; const l = lang(); if (l === 'fr-FR') { pendingAi.clear(); return; }
    const list = Array.from(pendingAi).slice(0, 30); list.forEach((k) => pendingAi.delete(k));
    let any = false;
    if (!navigator.onLine) { pendingAi.clear(); return; }
    const hasAi = AI.hasAnyKey(RF.geminiOpts());          // 11.7 : sans clé, Google Traduction phrase par phrase
    // 9.5 : un seul appel pour tout le lot (liste numérotée), puis repli phrase par phrase si la réponse est mal formée
    const miss = list.filter((k) => !memOf(l)[k] && !T.tr(k, l));
    if (hasAi && miss.length > 1) any = (await translateBatch(miss, l).catch(() => 0)) > 0;
    for (const k of list) { if (memOf(l)[k]) continue; const v = await translate(k, 20000, l).catch(() => null); if (v && lang() === l) any = true; }
    if (any) { applyTranslations(); translateTree(document.getElementById('app')); }
    if (pendingAi.size && navigator.onLine) aiT = setTimeout(flushAi, 1500); else pendingAi.clear();
  }
  /** Textes créés par le code (fiches, bandeaux, puces, lignes d'état, options) : dictionnaire, puis traductions de
   *  l'IA déjà gardées ; 9.5 : les textes encore en français partent en lot à l'IA (une fois, gardés pour toujours). */
  const ORIG = new WeakMap();                                   // nœud → [français, texte posé] (retour au français)
  const SKIP = 'script,style,textarea,input,.noi18n,#saytext,.maplibregl-map,.st-t';
  // libellés de l'application seulement (pas les noms de lieux, de rues ni les réponses) : réglages, panneaux, puces, fenêtres
  const AI_OK = 'section.panel,#chips,#tabs,#navbar,#layersheet,#reportsheet,#filters,#layerfilters,#dialog';
  const worthAi = (t) => t.length >= 3 && t.length <= 240 && /[a-zà-ÿ]{3}/i.test(t) && !/\d/.test(t) && !/^https?:|@/.test(t);
  function translateTree(el) {
    if (!el) return;
    const l = lang(), d = T.translations[l] || {}, m = memOf(l);
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const todo = []; let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim(); if (!t) continue;
      const pe = n.parentElement; if (pe && pe.closest && pe.closest(SKIP)) continue;
      const o = ORIG.get(n);
      const fr = o && o[1] === t ? o[0] : (t.length > 3 && REV[t]) || t;   // revenir au français si traduit (10.0 : jamais pour « AR », « OK »…)
      let v = l === 'fr-FR' ? fr : d[fr] != null ? d[fr] : m[fr];
      if (v == null && l !== 'fr-FR' && root.I18N_PAT) v = root.I18N_PAT(fr, l);            // 11.5 : textes avec nombres / heures
      if (v == null && l !== 'fr-FR' && worthAi(fr) && !REV[t] && pe && pe.closest && pe.closest(AI_OK)) pendingAi.add(fr);
      if (v == null && fr !== t) v = fr;                            // traduit dans l'ancienne langue, rien dans la nouvelle → français
      if (v != null && v !== t) todo.push([n, t, v, fr]);
    }
    todo.forEach(([x, t, v, fr]) => { x.nodeValue = x.nodeValue.replace(t, v); ORIG.set(x, [fr, v]); });
    el.querySelectorAll && el.querySelectorAll('[placeholder],[aria-label]').forEach((e) => {
      ['placeholder', 'aria-label'].forEach((a) => { const p = e.getAttribute(a); if (!p) return; const fr = REV[p] || p; const v = l === 'fr-FR' ? fr : d[fr]; if (v && v !== p && (REV[p] || d[p] != null)) e.setAttribute(a, v); });
    });
    if (pendingAi.size && !aiT) aiT = setTimeout(flushAi, 400);
  }
  RF.translateTree = translateTree;
  let mo = null, pend = new Set(), moT = 0;
  const WATCH = ['panel-settings', 'panel-alerts', 'panel-assistant', 'panel-vehicle', 'sheet', 'dialog', 'placesheet', 'tabs', 'navbar', 'top', 'chips', 'bstack', 'layersheet', 'reportsheet', 'alertbanner', 'search-body', 'filters', 'layerfilters', 'toast'];
  function observe() {
    if (mo) mo.disconnect();
    mo = new MutationObserver((ms) => {
      ms.forEach((m) => m.addedNodes.forEach((x) => { if (x.nodeType === 1) pend.add(x); else if (x.nodeType === 3 && x.parentNode) pend.add(x.parentNode); }));
      if (!moT) moT = setTimeout(() => { moT = 0; const l = Array.from(pend); pend.clear(); l.forEach((e) => { translateTree(e); if (e.querySelectorAll) applyTranslations(e); }); }, 120);
    });
    WATCH.forEach((id) => { const el = document.getElementById(id); if (el) mo.observe(el, { childList: true, subtree: true }); });
  }

  /** Langue appliquée partout (sans recharger). */
  RF.applyLang = function () {
    const l = lang();
    document.documentElement.lang = CODE[l] || 'fr';
    const app = document.getElementById('app');
    if (app) { Object.values(CODE).forEach((c) => app.classList.remove('lang-' + c)); app.classList.add('lang-' + CODE[l]); }
    Speech.locale = l;
    try { Speech._refreshVoice && Speech._refreshVoice(); } catch (e) { /* ignoré */ }
    RF.applyDeviceVoice && RF.applyDeviceVoice();
    applyTranslations();
    translateTree(document.getElementById('app'));
    if (l === 'fr-FR') { if (mo) { mo.disconnect(); mo = null; } } else observe();
    const sel = document.getElementById('s-lang'); if (sel && sel.value !== l) sel.value = l;
  };
  /** Change la langue : enregistrée (réglages + localStorage « rf.lang »), appliquée immédiatement. */
  RF.setLang = function (l) {
    settings.lang = norm(l); settings.langSet = true;
    try { localStorage.setItem('rf.lang', settings.lang); } catch (e) { /* ignoré */ }
    RF.saveSettings && RF.saveSettings();
    RF.applyLang();
    RF.log && RF.log('langue', T.LANG_LABEL[settings.lang]);
    RF.cloudPrefetchReset && RF.cloudPrefetchReset();               // 9.5 : phrases préparées pour l'ancienne langue abandonnées
    // 12.5.6 : en passant au hmong, la voix enregistrée par le robot GitHub est téléchargée (pas de Gemini sur le téléphone)
    const pre = () => { try { RF.prewarmVoice && RF.prewarmVoice(); } catch (e) { /* ignoré */ } };
    if (settings.lang === 'hmn' && RF.otaVoixHmong) setTimeout(() => RF.otaVoixHmong(true).catch(() => 0).then(pre), 800);
    else setTimeout(pre, 1500);
  };
  /** Consignes de l'itinéraire déjà dans la langue choisie (Valhalla en anglais / japonais) ? */
  RF.navLocalized = function (r) { const route = r || (S.nav && S.nav.route); return !!route && norm(route.lang || 'fr-FR') === lang(); };

  /* --- voix (9.5 : jamais muet) ---
   * 1. Langue avec voix sur le téléphone (français, et anglais / japonais si la voix est installée) → voix du téléphone.
   * 2. Sinon voix IA : phrase déjà enregistrée → lue tout de suite ; consigne pas encore enregistrée → dite en français
   *    par la voix du téléphone (on ne fait pas attendre une consigne de conduite), texte traduit affiché, et la voix IA
   *    de la phrase est préparée en arrière-plan pour la fois suivante. Les récits, eux, attendent la voix IA.
   * 3. Aucune voix possible dans la langue → la phrase est dite en français et le texte traduit s'affiche. */
  /** 'device' (voix du téléphone), 'cloud' (voix IA) ou 'text' (secours : voix française + texte affiché). */
  function voiceMode() {
    const l = lang();
    if (l === 'fr-FR') return 'device';
    if (l !== 'hmn' && RF.deviceVoiceFor && RF.deviceVoiceFor(l)) return 'device';
    return RF.cloudVoiceReady && RF.cloudVoiceReady() ? 'cloud' : 'text';
  }
  RF.voiceMode = voiceMode;
  const VSTAT = { device: 0, cloud: 0, cached: 0, fallback: 0, textOnly: 0, last: '' };
  RF.voiceStats = () => Object.assign({}, VSTAT);
  /** Texte affiché à l'écran (traduction de ce qui est dit, ou phrase sans voix). why : 'fr' (dite en français) | 'none'. */
  function showText(t, why) {
    let el = document.getElementById('saytext');
    if (!el) { el = document.createElement('div'); el.id = 'saytext'; (document.getElementById('bstack') || document.getElementById('app')).appendChild(el); }
    const note = why === 'fr' ? RF.t('Voix de cette langue en préparation : consigne dite en français') : RF.t('Avertissement : voix indisponible dans cette langue');
    el.innerHTML = `<div class="st-t">🗣️ ${esc(t)}</div><div class="st-w">${why === 'fr' ? '🔄' : '⚠️'} ${esc(note)}</div>`;
    el.classList.add('show'); RF.layout && RF.layout();
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), Math.min(15000, 4000 + t.length * 70));
    RF.log && RF.log('voix', (why === 'fr' ? 'dit en français, affiché : ' : 'affiché (pas de voix) : ') + t);
  }
  RF.showSpokenText = showText;
  /** Secours : le français par la voix du téléphone, et le texte dans la langue choisie à l'écran. */
  function fallback(t, fr, opts) {
    VSTAT.last = 'secours';
    if (fr && fr !== t) {
      VSTAT.fallback++; showText(t, 'fr');
      return speak0.call(Speech, fr, Object.assign({}, opts, { raw: true, voiceLang: 'fr-FR' }));
    }
    // pas de version française : l'anglais reste lisible par la voix du téléphone ; sinon texte seul
    if (lang() === 'en-US') { VSTAT.fallback++; showText(t, 'fr'); return speak0.call(Speech, t, Object.assign({}, opts, { raw: true })); }
    VSTAT.textOnly++; showText(t, 'none'); return true;
  }
  function out(t, opts, fr) {
    if (!Speech.on) return false;
    // 11.5 : voix hmong enregistrée par une personne (morceaux assemblés) : prioritaire, sans réseau ni quota
    if (lang() === 'hmn' && RF.hmnRecPlay && !(opts && opts.narr) && RF.hmnRecPlay(t)) { VSTAT.device++; VSTAT.last = 'voix hmong enregistrée'; return true; }
    // 11.9 : voix Google Traduction pour le hmong, si l'essai a montré qu'elle répond (sinon on ne la tente pas)
    if (lang() === 'hmn' && RF.googleHmnReady && RF.googleHmnReady() && RF.googleHmnSay) {
      RF.googleHmnSay(t).then((ok) => { if (ok) { VSTAT.cloud++; VSTAT.last = 'voix Google hmong'; } else fallback(t, fr, opts); });
      return true;
    }
    const mode = voiceMode();
    if (mode === 'device') {
      const ok = speak0.call(Speech, t, Object.assign({}, opts, { raw: true, voiceLang: lang() }));
      if (ok !== false) { VSTAT.device++; VSTAT.last = 'téléphone'; return ok; }
    }
    if (mode === 'cloud' && RF.cloudSay) {
      const viaCloud = () => RF.cloudSay(t).then(() => { VSTAT.cloud++; VSTAT.last = 'voix IA'; }, () => fallback(t, fr, opts));
      if (opts && opts.narr) { viaCloud(); return true; }                         // récit, réponse : on attend la voix IA
      // consigne, alerte : lecture immédiate si déjà enregistrée, sinon secours français et préparation pour la suite
      (RF.cloudCached ? RF.cloudCached(t) : Promise.resolve(true)).catch(() => false).then((hit) => {
        if (hit) { VSTAT.cached++; viaCloud(); } else { fallback(t, fr, opts); RF.cloudPrefetch && RF.cloudPrefetch(t); }
      });
      return true;
    }
    return fallback(t, fr, opts);
  }
  RF._voiceOut = out;
  const speak0 = Speech.speak;
  Speech.speak = function (text, opts) {
    if (isFr() || (opts && opts.voiceLang === 'fr-FR')) return speak0.call(Speech, text, opts);
    const t = String(text || ''); if (!t.trim()) return false;
    const fr = opts && opts.fr;
    const already = opts && (opts.localized || opts.raw || opts.narr) && !(fr && fr.trim() === t.trim());   // « traduit » mais resté en français
    if (already) return out(t, opts, fr);
    const k = t.trim(), quick = (lang() === 'hmn' && root.HMN_SAY && root.HMN_SAY(k)) || T.tr(k, lang()) || memOf(lang())[k];   // 11.8 : alertes hmong faites de morceaux enregistrables
    if (quick) return out(quick, opts, t);
    // pas encore traduit : 2,5 s au plus ; sinon la phrase est dite en français (la traduction, gardée, servira ensuite)
    const p = translate(t, 15000).catch(() => null);
    timeout(p, 2500).then((h) => { if (h) out(h, opts, t); else { fallback(t, t, opts); p.then((x) => { if (x && voiceMode() === 'cloud' && RF.cloudPrefetch) RF.cloudPrefetch(x); }); } });
    return true;
  };
  const narr0 = RF.narrate;
  if (narr0) {
    RF.narrate = function (text, opts) {
      if (opts && opts.local) return narr0(text, Object.assign({}, opts, { voiceLang: 'fr-FR' }));   // 12.5.1 : agenda : jamais traduit en ligne
      if (isFr() || (opts && opts.localized)) return narr0(text, opts);       // réponse de l'IA : déjà dans la bonne langue
      // audioguide, récits, Outrouville : traduits par l'IA avant d'être lus ; sinon lus en français (jamais muet)
      translate(text, 25000).catch(() => null).then((h) => {
        if (h) narr0(h, Object.assign({}, opts, { fr: String(text) }));
        else { RF.log && RF.log('voix', 'récit non traduit, lu en français'); narr0(String(text), Object.assign({}, opts, { voiceLang: 'fr-FR' })); }
      });
      return true;
    };
  }
  /** 9.5 : à l'arrivée sur une langue sans voix du téléphone, la voix IA des consignes les plus courantes se prépare
   *  doucement en arrière-plan (une phrase toutes les 1,5 s, arrêt au premier refus) : le guidage parle ensuite cette langue. */
  RF.prewarmVoice = function (force) {
    const l = lang(); if (l === 'fr-FR' || voiceMode() !== 'cloud' || !RF.cloudPrefetch || !root.Nav || !root.Router) return 0;
    // 12.5.6 : voix hmong déjà enregistrée (robot GitHub ou personne) : rien à préparer avec Gemini
    if (l === 'hmn' && RF.hmnRecCount && RF.hmnRecTotal && RF.hmnRecCount() >= RF.hmnRecTotal * 0.9) return 0;
    const done = store.get('voice.prewarm', {}); if (!force && done[l] && Date.now() - done[l] < 7 * 86400e3) return 0;
    done[l] = Date.now(); store.set('voice.prewarm', done);
    const list = [];
    const save = Nav.getLang(); Nav.setLang(l);
    try {
      const mk = (kind, angle, exit) => (l === 'hmn' && Router.hmnText ? Router.hmnText(kind, angle, exit) : null);
      const man = l === 'hmn' ? [['turn', 90], ['turn', -90], ['roundabout', 0, 1], ['roundabout', 0, 2], ['roundabout', 0, 3], ['continue', 0], ['turn', 40], ['turn', -40], ['exit', 30], ['fork', 20], ['fork', -20], ['merge', 0], ['uturn', 0]].map((x) => mk(...x)) : [];
      const P = Nav.spokenDist, low = (m) => m.charAt(0).toLowerCase() + m.slice(1);
      man.forEach((m) => { if (m) list.push(m + '.'); });                                   // consignes « au moment de tourner » d'abord
      [300, 500, 1000, 200, 800, 2000].forEach((d) => man.slice(0, 7).forEach((m) => { if (m) list.push(`Tshuav ${P(d)}, ${low(m)}.`); }));
      if (l === 'hmn') list.push(Router.hmnText('arrive') + '.', 'Pib tsav tsheb.');
    } finally { Nav.setLang(save); }
    ['Vous êtes arrivé à destination.', 'Recalcul de l’itinéraire.', 'Nouvel itinéraire.', 'Voix activée.'].forEach((k) => { const v = T.tr(k, l); if (v) list.push(v); });
    list.filter(Boolean).forEach((x) => RF.cloudPrefetch(x, true));
    return list.length;
  };
  setTimeout(() => { try { RF.prewarmVoice(); } catch (e) { /* ignoré */ } }, 8000);

  RF.applyLang();
  setTimeout(() => RF.applyLang(), 2600);                       // après l'initialisation du moteur vocal Android
})(typeof window !== 'undefined' ? window : globalThis);
