/* RoadFusion Pulse 4 — copilote : culture (Wikipédia), conseils de conduite (dénivelé, éco), batterie e-2008, Android Auto.
 * Tout est facultatif et désactivable dans Réglages ; aucune donnée n'est envoyée sans action de l'utilisateur,
 * sauf les requêtes anonymes de position (Wikipédia, Open-Meteo) nécessaires aux fonctions activées.
 */
(function () {
  'use strict';
  const { Speech, store } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  const $alert = () => { const b = document.getElementById('alertbanner'); return b && !b.classList.contains('hidden'); };
  const KEYWORDS = /bataille|mémorial|monument|statue|porte|halle|hôtel de ville|vieille ville|cité|basilique|jardin|forêt|canal|\bport\b|col |vallée|abbatiale|commanderie|léproserie|chartreuse|cloître|hospice|enceinte|beffroi|château|chateau|église|eglise|cathédrale|abbaye|basilique|chapelle|prieuré|pont|viaduc|musée|fort|citadelle|tour|donjon|remparts|oppidum|dolmen|menhir|aqueduc|arc|amphithéâtre|théâtre|site|parc naturel|gorges|lac|cascade|phare|moulin|manoir|domaine|collégiale/i;
  /* 10.0 : un lieu raconté revient après 2 jours (avant : jamais), avec un AUTRE angle d'histoire à chaque fois. */
  const RETELL_MS = 7 * 86400e3;                                       // 11.3 : 7 jours
  const toldMap = (() => { const v = store.get('copilot.told2', null); if (v) return v; store.set('copilot.told2', {}); return {}; })();
  const tellN = store.get('copilot.n', {});
  const told = {
    has(pid) { const t = toldMap[pid]; return !!t && Date.now() - t < RETELL_MS; },
    add(pid) { toldMap[pid] = Date.now(); tellN[pid] = (tellN[pid] || 0) + 1; const ks = Object.keys(toldMap); if (ks.length > 900) ks.sort((a, b) => toldMap[a] - toldMap[b]).slice(0, ks.length - 900).forEach((k) => delete toldMap[k]); store.set('copilot.told2', toldMap); store.set('copilot.n', tellN); },
  };
  const saveTold = () => {};
  /** Angles d'histoire, dans l'ordre : chaque nouveau passage (après 2 jours) en prend un autre. */
  const ANGLES = [
    ['insolite', 'l’anecdote la plus drôle, insolite ou surprenante'],
    ['crime', 'un fait divers ou une affaire criminelle d’autrefois (crime, brigands, vol, procès, évasion), raconté sobrement, sans détail sordide et sans nommer de personne privée encore vivante'],
    ['culture', 'un fait culturel : artiste, écrivain, film tourné ici, tradition ou fête'],
    ['celebre', 'un personnage célèbre lié à ce lieu et ce qu’il y a fait'],
    ['legende', 'une légende, un mystère ou un record'],
  ];
  const angleOf = (pid) => (tellN[pid] || 0) % ANGLES.length;
  
  let lastFact = 0, busy = false, trip = null, lastBattery = 0;

  /* ---------- profil de dénivelé (Open-Meteo, gratuit) ---------- */
  async function elevationProfile(path) {
    const n = Math.min(100, Math.max(2, Math.ceil(path.length / 400)));
    const pts = []; for (let k = 0; k < n; k++) { const a = path.length * k / (n - 1); const p = G.pointAt(path, a); pts.push({ a, lat: p.lat, lon: p.lon }); }
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p.lat.toFixed(4)).join(',')}&longitude=${pts.map((p) => p.lon.toFixed(4)).join(',')}`;
    const j = await Sources.jfetch(url, {}, 15000);
    (j.elevation || []).forEach((e, k) => { if (pts[k]) pts[k].h = e; });
    return pts.filter((p) => isFinite(p.h));
  }
  /** Longues descentes (≥ 80 m perdus en ≤ 4 km) : [{ from, to, drop }]. */
  function descents(prof) {
    const out = [];
    for (let i = 0; i < prof.length; i++) {
      let best = null;
      for (let j = i + 1; j < prof.length && prof[j].a - prof[i].a <= 4000; j++) { const drop = prof[i].h - prof[j].h; if (drop >= 80 && (!best || drop > best.drop)) best = { from: prof[i].a, to: prof[j].a, drop }; }
      if (best && !out.some((d) => best.from < d.to)) out.push(best);
    }
    return out;
  }
  /** Énergie (kWh) d'un trajet pour un véhicule électrique : roulage + montées − récupération (rendement 60 %). */
  function energyKwh(prof, dist, v) {
    const mass = 1600;                                     // kg, e-2008 chargée (ordre de grandeur)
    let up = 0, down = 0;
    for (let k = 1; k < prof.length; k++) { const dh = prof[k].h - prof[k - 1].h; if (dh > 0) up += dh; else down -= dh; }
    const pot = (h) => mass * 9.81 * h / 3.6e6;
    return { kwh: dist / 1000 * v.cons / 100 + pot(up) / 0.9 - pot(down) * 0.6, up: Math.round(up), down: Math.round(down) };
  }

  /** 8.1 : message d'alerte d'autonomie (relief compris), ou null si l'arrivée garde une marge (≥ 10 %). */
  function evRisk(arrivePct, e, flatKwh, v) {
    if (arrivePct == null || arrivePct >= 10) return null;
    const extra = e && flatKwh != null ? e.kwh - flatKwh : 0;
    const relief = extra >= 0.5 ? ` Le relief (+${e.up} mètres de montée) coûte environ ${Math.round(extra)} kilowattheure${Math.round(extra) > 1 ? 's' : ''} de plus.` : '';
    return arrivePct <= 0
      ? `Attention : autonomie insuffisante pour ce trajet, la batterie serait vide avant l’arrivée.${relief} Prévoyez une recharge : dites « trouve une borne rapide ».`
      : `Attention : autonomie juste, arrivée prévue avec environ ${arrivePct} pour cent de batterie.${relief} Une recharge en route est conseillée.`;
  }

  /* ---------- culture ----------
   * Source : Wikipédia (géorecherche autour du point situé ~4 km devant soi). On retient les monuments et sites
   * (château, église, pont, abbaye…), puis à défaut la commune traversée. Le texte vient de l'introduction ET de la
   * section « Histoire » de l'article. Avec une IA (Gemini, ou OpenAI en secours), il est raconté comme un guide :
   * 3 à 5 phrases avec dates, personnages et anecdotes, uniquement à partir du texte. Sans IA : extraits bruts.
   * Fréquence réglable (5 min par défaut). Cache par lieu (500 m) : rien n'est redemandé en repassant au même endroit. */
  const FACTS_KEY = 'copilot.facts';
  const factCache = {
    all() { return store.get(FACTS_KEY, []); },
    near(pos, radius) { return this.all().filter((f) => G.haversine(pos.lat, pos.lon, f.lat, f.lon) <= (radius || 500)).sort((a, b) => G.haversine(pos.lat, pos.lon, a.lat, a.lon) - G.haversine(pos.lat, pos.lon, b.lat, b.lon)); },
    put(f) { const l = this.all().filter((x) => x.id !== f.id); l.push(f); store.set(FACTS_KEY, l.slice(-600)); },
  };
  const PLACE_DESC = /commune|village|ville|bourg|château|église|cathédrale|abbaye|monument|site|pont|viaduc|fort|forteresse|musée|parc|forêt|bataille|basilique|chapelle|prieuré|manoir|tour|quartier|cité|canal|lac|rivière|fleuve|gorges|col|vallée|domaine|jardin|arc|aqueduc|mémorial|porte|place|halle|ancien|historique/i;
  const gapMs = () => (+settings.cultureMin || 5) * 60e3;
  const detailed = () => settings.cultureDetail !== 'court';

  /** Introduction + section « Histoire » (texte brut, ~5000 caractères au plus). */
  async function articleText(title) {
    const j = await Sources.jfetch(`https://fr.wikipedia.org/w/api.php?action=query&prop=extracts|description&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`, {}, 15000);
    const pg = Object.values((j.query && j.query.pages) || {})[0] || {};
    const txt = String(pg.extract || '');
    const intro = txt.split(/\n==[^=]/)[0].trim();
    const hm = /\n==\s*(Histoire|Historique|Histoire de la commune)\s*==\n([\s\S]*?)(?=\n==[^=]|$)/i.exec(txt);
    const hist = hm ? hm[2].replace(/\n=+[^=\n]+=+\n/g, '\n').trim() : '';
    // 10.0 : sections utiles aux anecdotes (faits divers, personnalités, culture, légendes…)
    const more = [];
    const re = /\n==\s*([^=\n]*(Faits? divers|Anecdote|Personnalit|Culture|Légende|Patrimoine|cinéma|littérature|Événement|Évènement|Insolite)[^=\n]*)\s*==\n([\s\S]*?)(?=\n==[^=]|$)/gi;
    let mm; while ((mm = re.exec(txt)) && more.join('').length < 3000) more.push(mm[1].trim() + ' : ' + mm[3].replace(/\n=+[^=\n]+=+\n/g, '\n').trim().slice(0, 1500));
    return { intro, hist, more: more.join('\n\n'), description: pg.description || '' };
  }
  const clean = (t) => t.replace(/\s*\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  const sentences = (t, n) => clean(t).split(/(?<=[.!?])\s+/).filter((x) => x.length > 25 && !/^(Ses habitants|Elle compte|Il compte|Code|Coordonnées)/.test(x)).slice(0, n);

  /** Coupe proprement à la dernière phrase complète avant `max` caractères (moins d'informations à la fois). */
  function shorten(t, max) {
    t = String(t || '').trim(); if (t.length <= max) return t;
    const cut = t.slice(0, max), k = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return k > 60 ? cut.slice(0, k + 1) : cut.replace(/\s+\S*$/, '') + '…';
  }
  async function aiTell(title, art, angle, prev) {
    // 10.0 : récits par IA permis même en économie — un seul appel par lieu ET par angle, gardé définitivement
    if (AI.Usage && AI.Usage.quotaToday('texte')) return null;
    const o = RF.geminiOpts(); if (!AI.hasAnyKey(o)) return null;
    const A = ANGLES[angle || 0];
    const ref = (art.intro.slice(0, 1500) + (art.hist ? '\n\nHistoire : ' + art.hist.slice(0, 3000) : '') + (art.more ? '\n\n' + art.more.slice(0, 2500) : '')).trim();
    // 9.7 : très court — une anecdote plutôt qu'un cours d'histoire
    const ask = (detailed() ? 'En 2 phrases courtes (35 mots au plus)' : 'En UNE phrase courte (25 mots au plus)')
      + `, dis à un conducteur ${A[1]} sur CE lieu précis. Si le texte n’a rien de ce genre, prends le fait le plus surprenant du texte. Ne parle pas d’autres lieux.`
      + (prev ? ` Raconte autre chose que : « ${String(prev).slice(0, 200)} »` : '');
    const ck = { kind: 'recit', q: title, poi: title + (detailed() ? '#long' : '#court') + '#' + A[0] };
    const done = await AI.SemCache.get(ck, 1); if (done) return done;
    const j = await AI.generate(Object.assign({}, o, { timeoutMs: 25000, kind: 'culture', noWait: true }), {
      systemInstruction: { parts: [{ text: `${ask} En français, phrases simples à écouter, sans markdown, sans liste, uniquement à partir du texte de référence (n’invente rien). Ne cite jamais de source (pas de « selon Wikipédia »), pas de liste de dates.` }] },
      contents: [{ role: 'user', parts: [{ text: `Lieu : ${title}.\nTexte de référence (Wikipédia) :\n${ref}` }] }],
      generationConfig: { temperature: 0.5, maxOutputTokens: detailed() ? 90 : 60 },
    });
    const c = j && j.candidates && j.candidates[0];
    const t = AI.cutSentence(((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim());
    if (t.length > 30) { AI.SemCache.put(ck, t, true); return t; }
    return null;
  }

  /* 7.3 : seulement les lieux de la zone où l'on se trouve — 2 km au plus de la position actuelle (de préférence < 1,5 km) */
  const NEAR_MAX = 2000, NEAR_PREF = [0, 1500];
  const distMe = (me, x) => (me && x && x.lat != null ? G.haversine(me.lat, me.lon, x.plat != null ? x.plat : x.lat, x.plon != null ? x.plon : x.lon) : Infinity);
  // articles de « zone » (arrondissement, quartier, commune…) : trop vastes, ils parlent d'endroits éloignés
  const AREA = /arrondissement|quartier|commune|canton|département|région|agglomération|métropole|intercommunalit|pays de|^Liste|ligne|réseau|^Gare|^Station|^Lycée|^Collège|^École|^Ecole|^Rue|^Avenue|^Boulevard|^Stade|^Hôpital|^Aéroport|^Autoroute|^Route|^Porte d/i;
  const prefPenalty = (d) => (d < NEAR_PREF[0] ? NEAR_PREF[0] - d : d > NEAR_PREF[1] ? d - NEAR_PREF[1] : 0);
  async function fact(pos, force, me) {
    // 0) fiches de patrimoine local (Janville-en-Beauce…) en priorité
    const lh = RF.localHeritage && RF.localHeritage(pos);
    if (lh && (distMe(me, lh) <= NEAR_MAX || distMe(me, lh) <= (lh.radius || 0))) return lh;
    // 1) cache géographique (500 m) — seulement des lieux à moins de 5 km de la position actuelle
    const aiOk = AI.hasAnyKey(RF.geminiOpts()) && !(AI.Usage && AI.Usage.quotaToday('texte'));
    const hit = factCache.near(pos, 500).find((f) => (force || !told.has(f.pid)) && distMe(me, f) <= NEAR_MAX && (!RF.storyRelevant || RF.storyRelevant(f)) && (!aiOk || (f.angle || 0) === angleOf(f.pid)));
    if (hit) { told.add(hit.pid); saveTold(); return Object.assign({ cached: true }, hit); }
    // 2) Wikipédia : monuments d'abord (mots-clés du titre), puis tout lieu dont la description Wikidata est un lieu/une commune
    const gs = await Sources.jfetch(`https://fr.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${pos.lat.toFixed(5)}|${pos.lon.toFixed(5)}&gsradius=${me ? 2500 : 10000}&gslimit=50&format=json&origin=*`, {}, 12000);
    // 8.6 : en roulant, seulement ce qui est devant (± 80°) ou tout près — jamais une ville déjà dépassée
    const cur = S.me;
    const ahead = (x) => force || !cur || !((cur.speed || 0) > 3) || cur.heading == null || isNaN(cur.heading) || distMe(cur, x) < 400 || Math.abs(G.diff180(G.bearing(cur.lat, cur.lon, x.lat, x.lon) - cur.heading)) <= 80;
    const all = ((gs.query && gs.query.geosearch) || []).filter((x) => (force || !told.has(x.pageid)) && (force || distMe(me, x) <= NEAR_MAX) && !AREA.test(x.title) && ahead(x));
    const order = (a, b) => (me ? prefPenalty(distMe(me, a)) - prefPenalty(distMe(me, b)) : a.dist - b.dist);
    const monuments = all.filter((x) => KEYWORDS.test(x.title)).sort(order);
    const others = all.filter((x) => !KEYWORDS.test(x.title) && (force || distMe(me, x) <= 1200)).sort(order);   // lieux « ordinaires » : seulement tout près
    // 7.6 : articles demandés en parallèle (avant : l'un après l'autre → plusieurs secondes d'attente)
    const cands = monuments.slice(0, 4).concat(others.slice(0, 4));
    const arts = cands.map((c) => articleText(c.title).catch(() => null));
    for (let ci = 0; ci < cands.length; ci++) {
      const c = cands[ci];
      try {
        const art = await arts[ci]; if (!art) continue;
        if (!KEYWORDS.test(c.title) && !PLACE_DESC.test(art.description + ' ' + art.intro.slice(0, 200))) continue;
        let text = null;
        const ang = angleOf(c.pageid), prevF = factCache.all().find((x) => x.pid === c.pageid);
        try { text = await aiTell(c.title, art, ang, prevF && prevF.text); } catch (e) { RF.log('culture', 'IA indisponible : ' + (e.message || e)); }
        if (!text) {
          const n = detailed() ? 2 : 1, D = window.Discovery;
          const sn = sentences(art.intro, 4).concat(art.hist ? sentences(art.hist, 2) : []);
          // 7.6 : récit parlé (sans « situé dans le département de… »), nom du lieu dit une seule fois
          text = D && D.spoken ? D.spoken(c.title, sn, { max: n }).replace(/^[^.]*\.\s*/, '') : sn.slice(0, n).join(' ');
          // 9.7 : une seule phrase trop maigre → on en prend deux (toujours court)
          if (text.length < 60 && n === 1) text = D && D.spoken ? D.spoken(c.title, sn, { max: 2 }).replace(/^[^.]*\.\s*/, '') : sn.slice(0, 2).join(' ');
        }
        if (text.length < 40) continue;
        const f = { id: c.pageid + '#' + ang, pid: c.pageid, angle: ang, title: c.title, text: shorten(text, detailed() ? 260 : 170), lat: c.lat, lon: c.lon, plat: c.lat, plon: c.lon, t: Date.now() };
        // le fait est valable autour du lieu ET autour de l'endroit où on l'a demandé
        factCache.put(f); factCache.put(Object.assign({}, f, { id: c.pageid + '#' + ang + '@' + pos.lat.toFixed(3) + ',' + pos.lon.toFixed(3), lat: pos.lat, lon: pos.lon }));
        told.add(c.pageid); saveTold();
        return f;
      } catch (e) { /* page suivante */ }
    }
    return null;
  }
  /** Raconte un fait (voix + bandeau) ; lieu cherché devant soi. */
  function tellAhead(pos, key) {
    busy = true; lastFact = Date.now();
    const me = S.me ? { lat: S.me.lat, lon: S.me.lon } : null;
    fact(pos, false, me).then((f) => {
      if (!f) return;
      const d = distMe(S.me || me, f);
      if (d > NEAR_MAX && !(f.radius && d <= f.radius)) return;       // dépassé ou trop loin entre-temps
      if (RF.storyGate && !RF.storyGate()) return;                     // un récit à la fois, avec une pause entre deux
      if (key && trip) { if (trip.said['fact' + f.title]) return; trip.said['fact' + f.title] = true; }
      if (RF.storyTold && RF.storyTold(f.text, f.pid ? 'wiki:' + f.pid : 'culture:' + f.title)) return;   // 11.3
      RF.banner(`<span style="font-size:22px">🏛️</span><span><b>${UI.esc(f.title)}</b> — ${UI.esc(f.text.length > 220 ? f.text.slice(0, 217) + '…' : f.text)}</span>`, false, Math.min(30000, 6000 + f.text.length * 45));
      const D = window.Discovery, here = S.me || me;
      const lead = D && here && f.lat != null ? `${D.relDir(Object.assign({ heading: S.me && S.me.heading }, here), f).replace(/^./, (x) => x.toUpperCase())}, ${D.sayDist(d)} : ` : '';
      (RF.narrate || Speech.speak.bind(Speech))(`${lead}${f.title.replace(/\s*\([^)]*\)/g, '')}. ${f.text}`, { interrupt: false, story: true, key: f.pid ? 'wiki:' + f.pid : 'culture:' + f.title, at: { lat: f.lat, lon: f.lon, radius: f.radius || 0 } });
      RF.log('culture', f.title);
    }).catch(() => {}).finally(() => { busy = false; });
  }

  /* ---------- batterie : Android Auto / pont véhicule si présent ---------- */
  function readBattery() {
    try {
      const car = window.AndroidCar; if (!car || !car.energy) return;
      const j = JSON.parse(car.energy() || '{}');
      if (isFinite(j.soc) && j.soc > 0) { settings.vehicle.soc = Math.round(j.soc); settings.vehicle.socAt = Date.now(); RF.saveSettings(); RF.log('véhicule', `batterie ${j.soc} % (Android Auto)`); }
    } catch (e) { /* pas de données véhicule */ }
  }

  function say(key, text) {
    if (!trip || trip.said[key]) return false;
    trip.said[key] = true; Speech.speak(text, { interrupt: false }); RF.log('copilote', text); return true;
  }

  const Copilot = {
    // 7.0 : partagé avec la découverte (discovery.js) pour ne jamais raconter deux fois le même lieu
    articleText, sentences, KEYWORDS, PLACE_DESC,
    isTold: (pid) => told.has(pid), ANGLES, angleOf, articleText: (t) => articleText(t), RETELL_MS,
    markTold(pid) { told.add(pid); saveTold(); },
    fact, factCache, descents, energyKwh, elevationProfile, evRisk,
    getTrip: () => trip,                                            // 9.0 : copilote proactif (relief, autonomie)
    async start(route) {
      trip = { route, said: {}, prof: null, desc: [], t0: Date.now(), fastSince: 0 };
      readBattery();
      try {
        const prof = await elevationProfile(route.path);
        if (!trip || trip.route !== route) return;
        trip.prof = prof; trip.desc = descents(prof);
        if (settings.vehicle.enabled) {
          const v = RF.vehicle(), e = energyKwh(prof, route.path.length, v);
          trip.energy = e;
          const arrive = Math.round((v.capKwh * v.soc / 100 - e.kwh) / v.capKwh * 100);
          trip.arriveSoc = arrive; trip.soc0 = v.soc; trip.flatKwh = route.path.length / 1000 * v.cons / 100;
          RF.log('énergie', `${e.kwh.toFixed(1)} kWh, +${e.up} m / −${e.down} m, arrivée estimée ${arrive} %`);
          // 8.1 : alerte vocale dès le départ si le relief met l'autonomie en jeu
          const msg = evRisk(arrive, e, trip.flatKwh, v);
          if (msg && !(S.evPlan && S.evPlan.stops && S.evPlan.stops.length)) { trip.evWarned = Date.now(); setTimeout(() => say('evrisk0', msg), 4000); RF.banner(`<span style="font-size:22px">🔋</span><span>${UI.esc(msg)}</span>`, arrive < 5, 12000); }
        }
      } catch (e) { RF.log('copilote', 'profil de dénivelé indisponible'); }
    },
    stop() { trip = null; },
    /** Hors guidage : faits culturels aussi, en roulant (lieu cherché ~3 km devant selon le cap). */
    exploreTick(me) {
      if (!me || settings.culture === false || busy || S.mode !== 'explore') return;
      const kmh = (me.speed || 0) * 3.6, now = Date.now();
      if (kmh < 25 || now - lastFact < gapMs() || $alert()) return;
      const p = me.heading != null && kmh >= 50 ? G.destination(me.lat, me.lon, me.heading, 700) : me;     // la zone où l'on est (un peu devant sur route rapide)
      tellAhead({ lat: p.lat, lon: p.lon }, false);
    },
    tick(st, me) {
      if (!trip) return;
      const kmh = (st.speed || 0) * 3.6, now = Date.now();
      if (now - lastBattery > 60000) { lastBattery = now; readBattery(); }
      try { if (window.AndroidCar && window.AndroidCar.update) window.AndroidCar.update(JSON.stringify({ step: st.step.text, dist: Math.round(st.distToStep), eta: Math.round(st.remDur), rem: Math.round(st.remDist), kind: st.step.kind, angle: st.step.angle || 0 })); } catch (e) { /* ignoré */ }
      const calm = st.distToStep > 1500 && !(S.nav && S.nav.live);
      // descentes : conseil de récupération d'énergie
      if (settings.tips !== false) {
        for (const d of trip.desc) {
          const gap = d.from - st.along;
          if (gap > 0 && gap < Math.max(500, kmh / 3.6 * 25)) {
            // 11.12 : même descente sur le trajet de tous les jours → conseil dit une fois par semaine seulement
            const dp = G.pointAt(S.nav.route.path, d.from), tk = dp ? 'desc:' + dp.lat.toFixed(3) + ',' + dp.lon.toFixed(3) : '';
            const tm = store.get('tips.told', {}) || {};
            if (tk && tm[tk] && now - tm[tk] < 7 * 86400e3) { trip.said['desc' + Math.round(d.from)] = true; break; }
            if (tk) { tm[tk] = now; Object.keys(tm).forEach((k) => { if (now - tm[k] > 7 * 86400e3) delete tm[k]; }); store.set('tips.told', tm); }
            say('desc' + Math.round(d.from), settings.vehicle.enabled
              ? `Longue descente à venir, environ ${Math.round(d.drop)} mètres de dénivelé : levez le pied, le freinage régénératif va recharger la batterie.`
              : settings.energy === 'hybrid' ? `Longue descente à venir : levez le pied, la batterie hybride va se recharger.` : `Longue descente à venir : utilisez le frein moteur.`);
            break;
          }
        }
        // éco-conduite : vitesse soutenue et arrivée prévue avec peu de batterie
        if (settings.vehicle.enabled && kmh > 118) { trip.fastSince = trip.fastSince || now; } else trip.fastSince = 0;
        if (trip.fastSince && now - trip.fastSince > 120000 && trip.arriveSoc != null && trip.arriveSoc < 20 && calm)
          say('eco', 'Pour préserver l’autonomie, rouler à 110 au lieu de 130 réduit la consommation d’environ 20 pour cent.');
        // 8.1 : suivi en route — énergie restante (relief du reste du trajet) vs batterie (Android Auto, sinon estimation)
        if (settings.vehicle.enabled && trip.prof && trip.soc0 != null && now - (trip.evCheck || 0) > 60e3) {
          trip.evCheck = now;
          const v = RF.vehicle(), rest = trip.prof.filter((p) => p.a >= st.along);
          const eRest = rest.length > 1 ? energyKwh(rest, Math.max(0, S.nav.route.path.length - st.along), v) : null;
          const fresh = settings.vehicle.socAt && now - settings.vehicle.socAt < 10 * 60e3;
          const socNow = fresh ? v.soc : trip.soc0 - (trip.energy ? trip.energy.kwh * Math.min(1, st.along / Math.max(1, S.nav.route.path.length)) / v.capKwh * 100 : 0);
          if (eRest) {
            const arr = Math.round(socNow - eRest.kwh / v.capKwh * 100);
            trip.arriveSoc = arr;
            const flat = Math.max(0, S.nav.route.path.length - st.along) / 1000 * v.cons / 100;
            const msg = evRisk(arr, eRest, flat, v);
            if (msg && calm && now - (trip.evWarned || 0) > 15 * 60e3 && !(S.evPlan && S.evPlan.stops && S.evPlan.stops.some((x) => x.along > st.along))) { trip.evWarned = now; trip.said['evrisk' + now] = false; say('evrisk' + now, msg); }
          }
        }
        // préparation à la recharge rapide (arrêt planifié dans ~20 min)
        const stop = S.evPlan && S.evPlan.stops && S.evPlan.stops.find((x) => x.along > st.along);
        if (stop && (stop.along - st.along) / Math.max(15, st.speed || 15) < 1300 && calm) say('pre' + Math.round(stop.along), `Recharge rapide prévue dans une vingtaine de minutes à ${stop.charger.name || 'la prochaine borne'}. Si votre véhicule le propose, lancez la préparation de la batterie.`);
      }
      // culture
      if (settings.culture !== false && calm && kmh > 15 && !busy && now - lastFact > gapMs() && now - trip.t0 > 60000) {
        const ahead = G.pointAt(S.nav.route.path, Math.min(S.nav.route.path.length, st.along + (kmh >= 50 ? 700 : 0)));   // la zone où l'on est
        tellAhead({ lat: ahead.lat, lon: ahead.lon }, true);
      }
    },
  };
  RF.copilot = Copilot;
})();
