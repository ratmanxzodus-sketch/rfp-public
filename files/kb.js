/* RoadFusion Pulse 11.1 — base de connaissances vivante, mise à jour par l'IA une fois par jour.
 *  • Stockée dans le téléphone (IndexedDB « rfp-kb »), plafond réglable (1 Go par défaut), lisible hors connexion.
 *  • Chaque jour (application ouverte, à l'arrêt, connexion disponible) : l'IA Gemini, AVEC recherche Google, ajoute pour
 *    quelques sujets des anecdotes, des actualités récentes et des ÉVÉNEMENTS À VENIR datés ; puis revérifie les fiches les
 *    plus anciennes (et les faits récents intégrés à l'application) : exactes → gardées ; dépassées → corrigées ; fausses → retirées.
 *  • Rien n'est gardé sans source trouvée par la recherche (sinon : « non vérifié », jamais raconté).
 *  • Les sources sont gardées pour consultation, jamais lues à voix haute. Une phrase par fait.
 *  • Raconté : sujets du monde dans « Histoires du monde » ; villes proches (Paris, Orléans, Bourges, Beauce…) à l'approche ;
 *    événements à venir annoncés avec leur échéance (« Dans 12 jours, … »), retirés une fois passés.
 * Anti-surchauffe : 4 appels d'IA par jour au plus, espacés, jamais en roulant ni en guidage.
 */
(function (root) {
  'use strict';
  const DAY = 86400e3;
  const TOPICS = [
    { id: 'paris', name: 'Paris', lat: 48.8566, lon: 2.3522, km: 15, flag: '🗼' },
    { id: 'orleans', name: 'Orléans', lat: 47.9025, lon: 1.909, km: 12, flag: '⚜️' },
    { id: 'bourges', name: 'Bourges', lat: 47.081, lon: 2.399, km: 12, flag: '⛪' },
    { id: 'beauce', name: 'Janville-en-Beauce et la Beauce (Eure-et-Loir)', short: 'la Beauce', lat: 48.2, lon: 1.88, km: 22, flag: '🌾' },
    { id: 'chartres', name: 'Chartres', lat: 48.4469, lon: 1.4892, km: 12, flag: '⛪' },
    { id: 'neuchatel', name: 'Neuchâtel (Suisse)', short: 'Neuchâtel', world: true, flag: '🇨🇭' },
    { id: 'benin', name: 'le Bénin', short: 'Bénin', world: true, flag: '🇧🇯' },
    { id: 'gabon', name: 'le Gabon', short: 'Gabon', world: true, flag: '🇬🇦' },
    { id: 'japon', name: 'le Japon', short: 'Japon', world: true, flag: '🇯🇵' },
    { id: 'chicago', name: 'Chicago (États-Unis)', short: 'Chicago', world: true, flag: '🇺🇸' },
    { id: 'matsue', name: 'Matsue et la préfecture de Shimane (Japon)', short: 'Matsue (Shimane)', world: true, flag: '🇯🇵' },
  ];

  /* ---------------- partie pure (testée sous Node) ---------------- */
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function hash(s) { let h = 5381; const t = norm(s); for (let i = 0; i < t.length; i += 1) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function similar(a, b) {
    const A = new Set(norm(a).split(' ').filter((w) => w.length > 3)), B = new Set(norm(b).split(' ').filter((w) => w.length > 3));
    if (!A.size || !B.size) return 0;
    let n = 0; A.forEach((w) => { if (B.has(w)) n += 1; });
    return n / Math.min(A.size, B.size);
  }
  /** Extrait le JSON d'une réponse d'IA (bloc ```json ou objet brut). */
  function parseJson(text) {
    const t = String(text || ''), m = t.match(/```(?:json)?\s*([\s\S]*?)```/), raw = m ? m[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  const validDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(d) && !isNaN(Date.parse(d.length === 7 ? d + '-01' : d));
  /** Fait propre ou null : une phrase courte, sans source ni lien, type connu, date valide pour un événement. */
  function normalizeFact(raw, topic, sources, now) {
    if (!raw || typeof raw.texte !== 'string') return null;
    let text = raw.texte.replace(/\s+/g, ' ').replace(/\[\d+\]/g, '').trim();
    if (text.length < 25 || text.length > 260) return null;
    if (/wikip|https?:|www\.|selon (le site|l'article)|source/i.test(text)) return null;
    if ((text.match(/[.!?](\s|$)/g) || []).length > 2) return null;
    const type = ['actualite', 'anecdote', 'evenement'].includes(raw.type) ? raw.type : 'anecdote';
    const date = validDate(raw.date) ? raw.date : null;
    if (type === 'evenement' && (!date || Date.parse(date.length === 7 ? date + '-28' : date) < now - DAY)) return null;   // à venir et daté
    if (!sources || !sources.length) return null;                                                                         // rien sans source
    return { id: topic.id + '-' + hash(text), topic: topic.id, type, text, date, sources: sources.slice(0, 4), verified: true, status: 'ok', doubt: 0, createdAt: now, checkedAt: now };
  }
  /** Fusionne de nouveaux faits sans doublon (même texte ou trop proche d'un fait du même sujet). */
  function merge(facts, fresh) {
    const added = [];
    for (const f of fresh) {
      if (!f) continue;
      if (facts.concat(added).some((g) => g.id === f.id || (g.topic === f.topic && similar(g.text, f.text) >= 0.7))) continue;
      added.push(f);
    }
    return added;
  }
  /** Sujets du jour (rotation : 3 par jour, en commençant par les moins fournis). */
  const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  /** Sujets du jour : d'abord une ville proche de vous ou de votre destination (60 km), puis les moins fournis, en rotation. */
  function topicsOfDay(facts, now, n, extra, near) {
    const all = TOPICS.concat(extra || []), count = (t) => facts.filter((f) => f.topic === t.id && f.status === 'ok').length;
    const day = Math.floor(now / DAY), pts = (near || []).filter((p) => p && isFinite(p.lat));
    const close = (t) => (t.lat && pts.some((p) => km(t, p) < 60) ? 0 : 1);
    const ranked = all.map((t, i) => ({ t, n: close(t), c: count(t), r: (i + day) % all.length })).sort((a, b) => a.c - b.c || a.r - b.r);
    const first = ranked.filter((x) => x.n === 0).sort((a, b) => a.c - b.c)[0];
    const out = first ? [first].concat(ranked.filter((x) => x !== first)) : ranked;
    return out.slice(0, n || 3).map((x) => x.t);
  }
  /** Fiches à revérifier : jamais vérifiées depuis 30 jours (les plus anciennes d'abord) ; les actualités et événements tous les 10 jours. */
  function dueForCheck(facts, now, n) {
    const age = (f) => now - (f.checkedAt || 0), every = (f) => (f.type === 'anecdote' ? 30 : 10) * DAY;
    return facts.filter((f) => f.status === 'ok' && age(f) > every(f)).sort((a, b) => a.checkedAt - b.checkedAt).slice(0, n || 8);
  }
  /** Événements passés : retirés du récit (gardés dans l'historique de la base). */
  function expire(facts, now) {
    let n = 0;
    for (const f of facts) if (f.type === 'evenement' && f.status === 'ok' && f.date && Date.parse(f.date.length === 7 ? f.date + '-28' : f.date) + DAY < now) { f.status = 'past'; n += 1; }
    return n;
  }
  /** Phrase prête à dire : les événements à venir reçoivent leur échéance. */
  function spoken(f, now) {
    if (f.type !== 'evenement' || !f.date) return f.text;
    const d = Math.round((Date.parse(f.date.length === 7 ? f.date + '-01' : f.date) - now) / DAY);
    if (d > 400 || d < 0) return f.text;
    const when = d === 0 ? 'Aujourd’hui' : d === 1 ? 'Demain' : d < 60 ? `Dans ${d} jours` : `Dans ${Math.round(d / 30)} mois`;
    return `${when} : ${f.text}`;
  }
  const sizeOf = (facts) => facts.reduce((n, f) => n + JSON.stringify(f).length * 2, 0);
  /** Retire les fiches les moins utiles si la base dépasse le plafond (passées, fausses, puis les plus anciennes). */
  function prune(facts, maxBytes) {
    if (sizeOf(facts) <= maxBytes) return [];
    const rank = (f) => (f.status === 'wrong' ? 0 : f.status === 'past' ? 1 : f.status === 'doubt' ? 2 : 3);
    const order = facts.slice().sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt), drop = [];
    let size = sizeOf(facts);
    for (const f of order) { if (size <= maxBytes) break; size -= JSON.stringify(f).length * 2; drop.push(f.id); }
    return drop;
  }
  /** Applique un résultat de vérification. */
  function applyVerif(list, verif, sources, now) {
    const out = { ok: 0, fixed: 0, wrong: 0, doubt: 0 };
    if (!sources || !sources.length || !verif || !Array.isArray(verif.verif)) return out;
    for (const v of verif.verif) {
      const f = list[(+v.n || 0) - 1]; if (!f) continue;
      const st = String(v.statut || '').toLowerCase();
      if (st === 'ok') { f.checkedAt = now; f.doubt = 0; out.ok += 1; }
      else if (st === 'corrige' && typeof v.texte === 'string' && v.texte.length >= 25 && v.texte.length <= 260 && !/https?:|wikip/i.test(v.texte)) { f.text = v.texte.trim(); f.checkedAt = now; f.sources = sources.slice(0, 4); f.fixedAt = now; out.fixed += 1; }
      else if (st === 'faux') { f.status = 'wrong'; f.checkedAt = now; out.wrong += 1; }
      else { f.doubt = (f.doubt || 0) + 1; f.checkedAt = now; if (f.doubt >= 2) f.status = 'doubt'; out.doubt += 1; }
    }
    return out;
  }
  const api = { TOPICS, hash, similar, parseJson, normalizeFact, merge, topicsOfDay, dueForCheck, expire, spoken, prune, applyVerif, sizeOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KB = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ---------------- application ---------------- */
  const RF = window.RF, S = RF.S, { store, esc, toast } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  let facts = [], ready = false, running = false;
  const dbp = new Promise((res) => {
    try {
      const rq = indexedDB.open('rfp-kb', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('facts', { keyPath: 'id' });
      rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  async function loadAll() {
    const db = await dbp; if (!db) { ready = true; return; }
    await new Promise((ok) => { const rq = db.transaction('facts').objectStore('facts').getAll(); rq.onsuccess = () => { facts = rq.result || []; ok(); }; rq.onerror = () => ok(); });
    ready = true;
  }
  async function save(list, dropIds) {
    const db = await dbp; if (!db) return;
    await new Promise((ok) => {
      const tx = db.transaction('facts', 'readwrite'), os = tx.objectStore('facts');
      (list || []).forEach((f) => os.put(f)); (dropIds || []).forEach((id) => os.delete(id));
      tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok;
    });
  }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* facultatif */ }

  /* --- corrections des faits récents intégrés à l'application --- */
  function builtinRecent() {
    const out = [], push = (topic, text) => { if (/20(2[3-9]|3\d)|aujourd|restent|prévue|prevue/i.test(text)) out.push({ topic, text }); };
    (window.RF_WORLD_STORIES || []).forEach((w) => w.stories.forEach((s) => push(w.id, s)));
    (window.RF_PARIS_PLACES || []).forEach((p) => [p.speak].concat(p.stories || []).forEach((s) => push('paris', s)));
    return out;
  }
  function fixes() { return store.get('kb.fixes', {}); }
  /** Texte intégré corrigé par la base : texte à jour, ou null s'il est devenu faux. */
  RF.kbFix = (text) => { const f = fixes()[hash(text)]; return f === undefined ? text : f; };

  /* --- appels à l'IA (Gemini + recherche Google uniquement : pas de secours sans recherche) --- */
  async function ask(prompt, maxTok) {
    const go = RF.geminiOpts ? RF.geminiOpts() : {};
    if (!go.key) throw Object.assign(new Error('Clé Gemini nécessaire (recherche web).'), { code: 'nokey' });
    const o = { key: go.key, model: go.model, lang: go.lang, timeoutMs: 40000, kind: 'kb', noWait: true };
    const j = await window.AI.generate(o, { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: maxTok || 1200 } });
    const cand = j && j.candidates && j.candidates[0], text = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');
    const gm = cand && (cand.groundingMetadata || cand.grounding_metadata);
    const sources = ((gm && (gm.groundingChunks || gm.grounding_chunks)) || []).map((x) => x.web).filter(Boolean).map((w) => ({ title: w.title || w.uri, uri: w.uri }));
    return { data: parseJson(text), sources };
  }
  const today = () => new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  function topicPrompt(t) {
    const known = facts.filter((f) => f.topic === t.id && f.status === 'ok').slice(-25).map((f) => '- ' + f.text.slice(0, 90)).join('\n');
    return `Tu alimentes la base d'anecdotes d'un GPS, lues à voix haute en voiture. Date du jour : ${today()}. Sujet : ${t.name}.
Cherche sur le web et donne jusqu'à 4 éléments VÉRIFIÉS et différents de ceux déjà connus :
${known || '(aucun pour l’instant)'}
Mélange si possible : une actualité marquante récente (depuis 2025), une anecdote ancienne peu connue (drôle, culturelle, ou fait divers ancien sans personne privée vivante), et des ÉVÉNEMENTS À VENIR datés (jusqu'en 2030 : festivals, inaugurations, ouvertures, grands rendez-vous).
Chaque texte : UNE phrase courte (200 caractères au plus), en français, qui commence par « ${t.short || t.name}. », sans citer de source, de site ni de journal.
Réponds UNIQUEMENT par un bloc \`\`\`json :
{"faits":[{"texte":"...","type":"actualite|anecdote|evenement","date":"AAAA-MM-JJ (date de l'événement à venir ou du fait récent) ou null"}]}
N'invente rien : en cas de doute, n'inclus pas l'élément.`;
  }
  function verifPrompt(list) {
    return `Date du jour : ${today()}. Pour chaque affirmation numérotée, vérifie sur le web si elle est TOUJOURS exacte aujourd'hui (les événements ont-ils été reportés ou annulés ? les chiffres ont-ils changé ?).
${list.map((f, i) => `${i + 1}. ${f.text}${f.date ? ' (date : ' + f.date + ')' : ''}`).join('\n')}
Réponds UNIQUEMENT par un bloc \`\`\`json :
{"verif":[{"n":1,"statut":"ok|corrige|faux|incertain","texte":"si corrige : la version exacte, une phrase, même style"}]}`;
  }

  /** Mise à jour quotidienne. force : ignore l'heure de la dernière mise à jour (bouton). */
  async function run(force) {
    if (running || !ready) return { skipped: 'busy' };
    const st = RF.settings || {};
    if (!force && st.kbAuto === false) return { skipped: 'off' };
    if (!force && Date.now() - store.get('kb.lastRun', 0) < 20 * 3600e3) return { skipped: 'today' };
    if (!navigator.onLine) return { skipped: 'offline' };
    if (S.mode === 'nav' || (S.me && (S.me.speed || 0) * 3.6 > 5)) return { skipped: 'driving' };
    running = true;
    const now = Date.now(), rep = { added: 0, ok: 0, fixed: 0, wrong: 0, doubt: 0, past: 0, calls: 0, errors: 0 };
    const stillOk = () => S.mode !== 'nav' && !(S.me && (S.me.speed || 0) * 3.6 > 5);
    try {
      rep.past = expire(facts, now);
      const extra = store.get('kb.places', []).map((p) => ({ id: 'lieu-' + hash(p.name), name: p.name, lat: p.lat, lon: p.lon, km: 10, flag: '📍' }));
      const budget = st.aiEco === false ? 4 : 3;
      for (const t of topicsOfDay(facts, now, budget - 1, extra, [S.me, S.dest])) {
        if (!stillOk()) break;
        try {
          rep.calls += 1;
          const r = await ask(topicPrompt(t), 1200);
          const fresh = merge(facts, ((r.data && r.data.faits) || []).map((x) => normalizeFact(x, t, r.sources, now)));
          fresh.forEach((f) => { if (t.lat) { f.lat = t.lat; f.lon = t.lon; f.km = t.km; } f.name = t.short || t.name; f.flag = t.flag; });
          facts.push(...fresh); rep.added += fresh.length; await save(fresh);
        } catch (e) { rep.errors += 1; if (e && (e.code === 'quota' || e.code === 'nokey')) break; }
        await new Promise((ok) => setTimeout(ok, 4000));
      }
      // vérification : fiches anciennes + faits récents intégrés à l'application (pseudo-fiches)
      if (stillOk()) {
        const due = dueForCheck(facts, now, 6);
        const fx = fixes(), checkedB = store.get('kb.builtinChecked', {});
        const builtins = builtinRecent().filter((b) => now - (checkedB[hash(b.text)] || 0) > 10 * DAY).slice(0, 8 - due.length)
          .map((b) => ({ id: 'builtin', h: hash(b.text), text: fx[hash(b.text)] || b.text, type: 'actualite', checkedAt: 0, status: 'ok' }));
        const list = due.concat(builtins);
        if (list.length) {
          try {
            rep.calls += 1;
            const r = await ask(verifPrompt(list), 1500);
            const res = applyVerif(list, r.data, r.sources, now);
            Object.assign(rep, { ok: res.ok, fixed: res.fixed, wrong: res.wrong, doubt: res.doubt });
            if (r.sources.length) {
              list.filter((f) => f.id === 'builtin').forEach((b) => { checkedB[b.h] = now; if (b.fixedAt) fx[b.h] = b.text; if (b.status === 'wrong') fx[b.h] = null; });
              store.set('kb.fixes', fx); store.set('kb.builtinChecked', checkedB);
            }
            await save(due);
          } catch (e) { rep.errors += 1; }
        }
      }
      const drop = prune(facts, (st.kbMaxMB || 1024) * 1024 * 1024);
      if (drop.length) { facts = facts.filter((f) => !drop.includes(f.id)); await save([], drop); }
      if (rep.past) await save(facts.filter((f) => f.status === 'past'));
      if (rep.calls && rep.errors < rep.calls) store.set('kb.lastRun', now);
      store.set('kb.lastReport', Object.assign({ at: now }, rep));
      RF.log && RF.log('base de connaissances', `+${rep.added} · vérifiés ${rep.ok} · corrigés ${rep.fixed} · retirés ${rep.wrong} · passés ${rep.past}`);
      render();
      return rep;
    } finally { running = false; }
  }
  RF.kbRun = run;
  RF.kbFacts = () => facts;

  /* --- récits --- */
  const usable = (f) => f.status === 'ok' && f.verified;
  /** Nouveautés du monde pour « Histoires du monde ». */
  RF.kbWorld = function () {
    const now = Date.now(), by = {};
    facts.filter((f) => usable(f) && !f.lat).forEach((f) => {
      const t = TOPICS.find((x) => x.id === f.topic); if (!t) return;
      (by[f.topic] = by[f.topic] || { id: f.topic, name: t.short || t.name, flag: t.flag, stories: [] }).stories.push({ k: 'kb:' + f.id, text: spoken(f, now) });
    });
    return Object.values(by);
  };
  /** À l'approche d'une ville de la base : une nouveauté (au plus toutes les 12 min). */
  let lastNear = 0;
  function nearTick(force) {
    const st = RF.settings || {}, me = S.me;
    if (st.worldStories === false || !me || !window.Geo || (!force && Date.now() - lastNear < 12 * 60e3)) return;
    if ((me.speed || 0) * 3.6 < 15 && S.mode !== 'nav') return;
    const ns = S.nav && S.nav.st; if (ns && ns.distToStep != null && ns.distToStep < 1500) return;
    if ((RF.narrating && RF.narrating()) || Date.now() - (RF.lastStoryAt || 0) < 4 * 60e3) return;
    const bn = document.getElementById('alertbanner'); if (bn && !bn.classList.contains('hidden')) return;
    const told = store.get('world.told', {}), now = Date.now();
    const cand = facts.filter((f) => usable(f) && f.lat && Geo.haversine(me.lat, me.lon, f.lat, f.lon) < (f.km || 10) * 1000 && (force || (!(now - (told['kb:' + f.id] || 0) < 7 * DAY) && !(RF.storyTold && RF.storyTold(f.text)))));
    if (!cand.length || (RF.storyGate && !RF.storyGate(true))) return;
    const ev = cand.filter((f) => f.type === 'evenement'), f = (ev.length ? ev : cand)[Math.floor(Math.random() * (ev.length || cand.length))];
    lastNear = now; RF.lastStoryAt = now; told['kb:' + f.id] = now; store.set('world.told', told);
    const text = spoken(f, now);
    RF.banner && RF.banner(`<span style="font-size:22px">${f.flag || '🧠'}</span><span><b>${esc(f.name || '')}</b> · ${esc(T(f.type === 'evenement' ? 'À venir' : 'Nouveauté'))}</span>`, false, Math.min(25000, 5000 + text.length * 45));
    const narrate = RF.narrate || (window.Speech && Speech.speak.bind(Speech));
    narrate && narrate(text, { interrupt: false, story: true, key: 'kb:' + f.id });
  }
  RF.kbNearTick = nearTick;
  /** Les destinations récentes deviennent des sujets (10 au plus). */
  function rememberDest() {
    const d = S.dest; if (!d || !d.name || !isFinite(d.lat)) return;
    const name = String(d.sub || d.name).split(',')[0].trim(); if (!name || name.length < 3) return;
    const list = store.get('kb.places', []).filter((p) => p.name !== name);
    if (TOPICS.some((t) => t.lat && Geo.haversine(t.lat, t.lon, d.lat, d.lon) < t.km * 1000)) return;
    list.unshift({ name, lat: +d.lat.toFixed(3), lon: +d.lon.toFixed(3) }); store.set('kb.places', list.slice(0, 10));
  }

  /* --- lecture : onglet « 🧠 Nouveautés » --- */
  RF.kbSection = function () {
    const ok = facts.filter((f) => f.status === 'ok'); if (!ok.length) return null;
    const now = Date.now(), groups = {};
    ok.slice().sort((a, b) => b.createdAt - a.createdAt).forEach((f) => { (groups[f.name || f.topic] = groups[f.name || f.topic] || []).push(f); });
    return { id: 'kb', title: '🧠 Nouveautés', eras: Object.keys(groups).map((g) => ({ era: (groups[g][0].flag || '') + ' ' + g, years: groups[g].length + ' ' + T('fiches'),
      items: groups[g].map((f) => [f.type === 'evenement' ? '📅 ' + f.date : f.type === 'actualite' ? '🗞️' + (f.date ? ' ' + f.date.slice(0, 7) : '') : '✨', spoken(f, now).replace(/^[^.]{2,40}\.\s*/, '') + ' ✓ ' + f.sources.length + ' ' + T('source(s)')]) })) };
  };
  const wrapSearch = () => {
    const s0 = window.RF_HISTORY_SEARCH; if (!s0 || s0._kb) return;
    const s1 = function (q, max) {
      const r = s0(q, max), w = norm(q).split(' ').filter((x) => x.length > 3), now = Date.now();
      const k = facts.filter(usable).filter((f) => w.some((x) => norm(f.text).includes(x))).slice(0, 4).map((f) => ({ era: 'Nouveauté vérifiée', quand: f.date || '', fait: spoken(f, now) }));
      return k.concat(r).slice(0, max || 8);
    };
    s1._kb = true; window.RF_HISTORY_SEARCH = s1;
  };

  /* --- réglages --- */
  function render() {
    const el = document.getElementById('kb-stat'); if (!el) return;
    const ok = facts.filter((f) => f.status === 'ok').length, ev = facts.filter((f) => f.status === 'ok' && f.type === 'evenement').length;
    const mb = sizeOf(facts) / 1048576, last = store.get('kb.lastRun', 0), rep = store.get('kb.lastReport', null);
    el.innerHTML = `${ok} ${esc(T('fiches vérifiées'))} (${ev} ${esc(T('à venir'))}) · ${mb < 1 ? Math.max(1, Math.round(mb * 1024)) + ' Ko' : mb.toFixed(1) + ' Mo'} / ${((RF.settings || {}).kbMaxMB || 1024) >= 1024 ? '1 Go' : (RF.settings.kbMaxMB + ' Mo')}<br><small>${last ? esc(T('Dernière mise à jour')) + ' : ' + new Date(last).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : esc(T('Première mise à jour : à l’arrêt, application ouverte.'))}${rep ? ` · +${rep.added}, ${rep.fixed} ${esc(T('corrigée(s)'))}, ${rep.wrong} ${esc(T('retirée(s)'))}` : ''}</small>`;
  }
  RF.kbRender = render;
  function ui() {
    const anchor = document.getElementById('s-world'); if (!anchor || document.getElementById('kb-box')) return;
    const box = document.createElement('div'); box.id = 'kb-box'; box.className = 'kbbox';
    box.innerHTML = `<label class="check"><input id="s-kbauto" type="checkbox"> <span data-i18n="🧠 Base de connaissances mise à jour par l’IA chaque jour (nouvelles anecdotes, actualités, événements à venir, vérification)">🧠 Base de connaissances mise à jour par l’IA chaque jour (nouvelles anecdotes, actualités, événements à venir, vérification)</span></label>
      <p class="note" id="kb-stat"></p><button type="button" class="btn small" id="kb-now"><span data-i18n="Mettre à jour maintenant">Mettre à jour maintenant</span></button>`;
    anchor.closest('label').after(box);
    const cb = box.querySelector('#s-kbauto'); cb.checked = (RF.settings || {}).kbAuto !== false;
    cb.onchange = () => { RF.settings.kbAuto = cb.checked; RF.saveSettings && RF.saveSettings(); };
    box.querySelector('#kb-now').onclick = async () => {
      const b = box.querySelector('#kb-now'); b.disabled = true; toast(T('Mise à jour de la base… (recherche web)'), 2500);
      try {
        const r = await run(true);
        if (r && r.skipped === 'driving') toast(T('À l’arrêt seulement.'), 2500);
        else if (r && r.skipped === 'offline') toast(T('Pas de connexion.'), 2500);
        else if (r && !r.skipped) toast(`+${r.added} ${T('fiche(s)')} · ${r.fixed} ${T('corrigée(s)')} · ${r.wrong} ${T('retirée(s)')}${r.errors && !r.added ? ' — ' + T('IA indisponible (clé Gemini ou quota)') : ''}`, 4500);
      } finally { b.disabled = false; render(); }
    };
    render();
  }

  /* --- démarrage --- */
  function wrapNarrate() {
    const n0 = RF.narrate; if (!n0 || n0._kb) return;
    const n1 = function (text, opts) { const t = typeof text === 'string' ? RF.kbFix(text) : text; if (t === null) return; return n0.call(this, t, opts); };
    n1._kb = true; RF.narrate = n1;
  }
  loadAll().then(() => { render(); });
  (function boot(n) { ui(); wrapNarrate(); wrapSearch(); if ((!document.getElementById('kb-box') || !RF.narrate || !RF.narrate._kb) && n < 30) setTimeout(() => boot(n + 1), 2000); })(0);
  setTimeout(() => { run(false).catch(() => {}); }, 90e3);                          // 1 min 30 après l'ouverture
  setInterval(() => { try { ui(); wrapNarrate(); wrapSearch(); if (S.dest) rememberDest(); if (!document.hidden) run(false).catch(() => {}); } catch (e) { /* jamais bloquant */ } }, 10 * 60e3);
  setInterval(() => { try { nearTick(); } catch (e) { /* jamais bloquant */ } }, 30e3);
})(typeof window !== 'undefined' ? window : globalThis);
