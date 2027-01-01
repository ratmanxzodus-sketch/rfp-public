/* RoadFusion Pulse 7.0 — découverte et audioguide (style super-app voyage).
 *  • Geofencing : à chaque position (watchPosition → RF.handleFix), distance Haversine aux lieux connus.
 *      < 50 km/h : récit quand on passe à moins de 200 m ;
 *      ≥ 50 km/h : récit quand le lieu est devant (±60°) à moins de 30 s de route (1,2 km au plus).
 *  • File d'attente audio avec anti-doublon : un récit n'en coupe jamais un autre ; un lieu n'est raconté qu'une
 *    fois par jour ; un lieu dépassé de plus de 3 km sort de la file.
 *  • Cache prédictif : dès qu'un itinéraire est calculé, les lieux le long du tracé (Wikipédia, monuments) et leurs
 *    textes sont téléchargés dans IndexedDB. Sans réseau, le texte vient du cache et la voix du téléphone le lit.
 *  • Fiche lieu (bottom sheet tactile) : résumé IA Gemini (mis en cache), Écouter, Ajouter comme étape, Y aller.
 *  • Contexte pour l'assistant : lieux proches avec distance et direction relative au cap (« devant à gauche »).
 * Les fonctions de décision (déclenchement, file, direction) sont indépendantes du DOM et testées.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  /* ---------------- décisions (pures) ---------------- */
  /** Le lieu doit-il être raconté maintenant ? me : { lat, lon, speed (m/s), heading }
   *  8.1 : sous 50 km/h, à moins de 200 m ; au-delà (route), devant soi à 2 km au plus — à 90 km/h, 200 m ne laissent que 8 s. */
  function shouldTrigger(me, poi) {
    if (!me || !poi || poi.lat == null) return false;
    const d = G.haversine(me.lat, me.lon, poi.lat, poi.lon), kmh = (me.speed || 0) * 3.6;
    if (d > 2000) return false;                                       // 7.3 : zone de 2 km au plus autour de soi
    if (poi.radius && d <= poi.radius) return true;                  // fiche locale avec son propre rayon (hameau, place)
    if (kmh < 50) return d <= 200;                                    // 8.1 : en ville (< 50 km/h), à moins de 200 m
    if (me.heading == null || isNaN(me.heading)) return d <= 1500;
    const ahead = Math.abs(G.diff180(G.bearing(me.lat, me.lon, poi.lat, poi.lon) - me.heading)) <= 60;
    return ahead ? d <= 2000 : d <= 1000;                             // sur route : devant, à moins de 2 km
  }
  /** Direction relative en mots (cap du conducteur → lieu). */
  function relDir(me, poi) {
    if (me.heading == null || isNaN(me.heading)) {
      return 'au ' + ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(((G.bearing(me.lat, me.lon, poi.lat, poi.lon) % 360) + 360) % 360 / 45) % 8];
    }
    const a = G.diff180(G.bearing(me.lat, me.lon, poi.lat, poi.lon) - me.heading);
    if (Math.abs(a) <= 20) return 'droit devant';
    if (Math.abs(a) <= 70) return a < 0 ? 'devant à gauche' : 'devant à droite';
    if (Math.abs(a) <= 110) return a < 0 ? 'à gauche' : 'à droite';
    return a < 0 ? 'derrière à gauche' : 'derrière à droite';
  }

  /* 7.6 : récit parlé naturel à partir d'un résumé encyclopédique.
     « Le château de Maintenon est un château français situé à Maintenon, dans le département d'Eure-et-Loir, en région
     Centre-Val de Loire. » → « C'est un château. » + une phrase d'histoire (date, construction, événement).
     On enlève les localisations administratives (qu'on entend mal en roulant) et les répétitions du nom. */
  const HIST = /\b(1[0-9]{3}|[5-9][0-9]{2}|siècle|construit|construite|bâti|bâtie|fondé|fondée|édifié|édifiée|érigé|érigée|reconstruit|reconstruite|détruit|détruite|incendi|bataille|roi|reine|seigneur|abbaye|classé|inscrit|monument historique|révolution|guerre|moyen âge|gothique|roman|renaissance)/i;
  const ADMIN = /,?\s*(?:(?:qui est |il est |elle est )?situé(?:e|s|es)?|localisé(?:e)?|implanté(?:e)?)\s+(?:à|au|aux|sur|dans|en)(?=\s)[^.;]*?(?=[.;]|,\s*(?:qui|dont|construit|bâti|édifié|fondé|il|elle)\b|$)/gi;
  const ADMIN2 = /,?\s*(?:dans|en)\s+(?:le département|la région|région|le canton|la commune|l'arrondissement|la métropole|l'agglomération)\b[^.,;]*/gi;
  function tidy(s) { return s.replace(/\s+,/g, ',').replace(/,\s*([.;])/g, '$1').replace(/\s{2,}/g, ' ').replace(/,\s*$/, '').trim(); }
  function spoken(title, sents, opts) {
    opts = opts || {};
    const max = opts.max || 2;
    const t = String(title || '').replace(/\s*\([^)]*\)/g, '').trim();
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const out = [];
    (sents || []).forEach((s0, i) => {
      let s = tidy(String(s0 || '').replace(ADMIN, '').replace(ADMIN2, ''));
      if (!/[.!?…]$/.test(s)) s += '.';
      // « Le château de X est un château… » → « C'est un château… » (le nom vient d'être annoncé)
      if (i === 0) {
        const base = esc.replace(/^(?:le|la|les|l'|l’)\s*/i, '').replace(/\s+(?:de|du|des|d'|d’|à)\s.*$/i, '');
        const m = new RegExp('^(?:(?:le|la|les|l\'|l’)\\s*)?' + base + '(?:\\s[^,.]{0,40}?)?\\s+(est|était|fut|sont)\\s+', 'i').exec(s);
        if (m) s = (m[1].toLowerCase() === 'sont' ? 'Ce sont ' : m[1].toLowerCase() === 'est' ? 'C’est ' : 'C’' + m[1].toLowerCase() + ' ') + s.slice(m[0].length);
        s = s.replace(/^C’est (un|une) ([a-zéèêàâîôûç' -]+?) (?:français|française|françaises|français) ?([.,])/i, 'C’est $1 $2$3');
      }
      if (s.replace(/[^a-zà-ÿ]/gi, '').length < 12) return;
      out.push({ s, i, h: HIST.test(s) });
    });
    if (!out.length) return '';
    // la définition (courte) puis ce qui est historique ; une définition trop maigre est sautée s'il y a de l'histoire
    const first = out[0], rest = out.slice(1);
    const hist = rest.filter((x) => x.h).concat(rest.filter((x) => !x.h));
    let pick = [first].concat(hist).slice(0, max);
    if (first.s.length < 32 && !first.h && hist.length >= max) pick = [first].concat(hist.slice(0, max - 1));
    // « C'est un château. » juste après « Château de Maintenon » n'apprend rien : sauté s'il reste autre chose
    const dm = /^C’est (?:un|une|le|la|l’) ([^\s.]+)\.$/i.exec(first.s);
    if (dm && hist.length && new RegExp('\\b' + dm[1].replace(/[.*+?^${}()|[\]\\]/g, '') + '\\b', 'i').test(t)) pick = hist.slice(0, Math.max(1, max - 1));
    const body = pick.map((x) => x.s).join(' ');
    const intro = opts.where ? `${opts.where.charAt(0).toUpperCase() + opts.where.slice(1)} : ${t}.` : `${t}.`;
    return `${intro} ${body}`.trim();
  }
  /** Distance dite comme on la dit (« à 800 mètres », « à 1,5 kilomètre »). */
  function sayDist(d) {
    if (d < 950) return `à ${Math.max(100, Math.round(d / 100) * 100)} mètres`;
    const k = Math.round(d / 500) / 2;
    return `à ${String(k).replace('.', ',')} kilomètre${k >= 2 ? 's' : ''}`;
  }

  /** File d'attente avec anti-doublon. 7.6 : 3 récits au plus, périmés après 60 s ou une fois dépassés. */
  class Queue {
    constructor() { this.items = []; this.seen = new Set(); }
    push(item, now) {
      if (!item || this.seen.has(item.id) || this.items.some((x) => x.id === item.id)) return false;
      if (this.items.length >= 3) return false;
      item._qt = now || Date.now();
      this.items.push(item); return true;
    }
    /** Retire ce qui n'est plus d'actualité : en file depuis plus de 60 s, ou passé derrière soi (> 300 m). */
    prune(me, now) {
      now = now || Date.now();
      this.items = this.items.filter((it) => {
        if (now - (it._qt || now) > 60e3) return false;
        if (me && me.heading != null && !isNaN(me.heading) && it.lat != null) {
          const d = G.haversine(me.lat, me.lon, it.lat, it.lon);
          const a = Math.abs(G.diff180(G.bearing(me.lat, me.lon, it.lat, it.lon) - me.heading));
          if (a > 110 && d > 300 && (me.speed || 0) > 4) return false;
        }
        return true;
      });
      return this.items.length;
    }
    /** Premier élément encore pertinent (moins de maxDist de la position) ; les autres sont abandonnés. */
    next(me, maxDist, now) {
      this.prune(me, now);
      while (this.items.length) {
        const it = this.items.shift();
        if (me && it.lat != null && G.haversine(me.lat, me.lon, it.lat, it.lon) > (maxDist || 3000)) continue;
        this.seen.add(it.id);
        return it;
      }
      return null;
    }
    get length() { return this.items.length; }
  }

  /** Points d'échantillonnage le long d'un tracé (tous les `step` m, au plus `max`). */
  function samplePath(path, step, max) {
    const n = Math.max(1, Math.min(max || 60, Math.ceil(path.length / (step || 3000)) + 1)), out = [];
    for (let i = 0; i < n; i++) out.push(G.pointAt(path, n === 1 ? 0 : path.length * i / (n - 1)));
    return out;
  }

  const api = { shouldTrigger, relDir, Queue, samplePath, spoken, sayDist };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Discovery = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, fmtDist, toast, store, Speech } = UI;
  const day = () => new Date().toISOString().slice(0, 10);
  const narrate = (t, o) => (RF.narrate || Speech.speak.bind(Speech))(t, o);

  /* --- IndexedDB : lieux (textes), résumés IA, cellules de recherche déjà faites --- */
  const DB = {
    _db: null,
    open() {
      if (this._db) return this._db;
      this._db = new Promise((res) => {
        try {
          const rq = indexedDB.open('rf-discovery', 1);
          rq.onupgradeneeded = () => { const d = rq.result; ['poi', 'cells', 'ai'].forEach((n) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); }); };
          rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null);
        } catch (e) { res(null); }
      });
      return this._db;
    },
    async get(st, k) {
      const d = await this.open(); if (!d) return null;
      return new Promise((res) => { try { const r = d.transaction(st).objectStore(st).get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } });
    },
    async put(st, k, v) { const d = await this.open(); if (!d) return; try { d.transaction(st, 'readwrite').objectStore(st).put(v, k); } catch (e) { /* quota */ } },
    async all(st) {
      const d = await this.open(); if (!d) return [];
      return new Promise((res) => { try { const r = d.transaction(st).objectStore(st).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); } catch (e) { res([]); } });
    },
  };

  /* --- réserve de lieux --- */
  const pool = new Map();                                   // id → { id, title, lat, lon, kind, text, local, pageid }
  const isMonument = (t) => RF.copilot && RF.copilot.KEYWORDS ? RF.copilot.KEYWORDS.test(t) : /château|église|abbaye|cathédrale|musée|pont|tour|chapelle/i.test(t);
  const EXCL = /^(Gare|Station|Lycée|Collège|École|Ecole|Liste|Rue|Avenue|Boulevard|Stade|Hôpital|Aéroport|Autoroute|Route|Arrondissement|Canton)/i;
  function addLocal() {
    const P = (RF.patrimoine && RF.patrimoine.PLACES) || [];
    for (const p of P) if (p.lat != null) pool.set('local:' + p.id, { id: 'local:' + p.id, title: p.title, lat: p.lat, lon: p.lon, kind: 'patrimoine', text: p.speak || `${p.title}. ${String(p.text).split(/\n\n/)[0]}`, full: p.text, sources: p.sources, local: true, radius: p.radius });
  }
  function addWiki(g) {
    if (!g || EXCL.test(g.title) || !isMonument(g.title)) return null;
    const id = 'wiki:' + g.pageid;
    if (!pool.has(id)) pool.set(id, { id, pageid: g.pageid, title: g.title, lat: g.lat, lon: g.lon, kind: 'wiki' });
    return pool.get(id);
  }
  (async () => { (await DB.all('poi')).forEach((p) => { if (p && p.id && !pool.has(p.id)) pool.set(p.id, p); }); })();

  /** Recherche Wikipédia autour d'un point (cellule de ~5 km, mise en cache 14 jours). */
  async function cellSearch(lat, lon, radius) {
    const key = Math.round(lat * 20) + ':' + Math.round(lon * 20) + ':' + radius;
    const c = await DB.get('cells', key);
    if (c && Date.now() - c.t < 14 * 86400e3) { c.list.forEach(addWiki); return c.list; }
    const j = await Sources.jfetch(`https://fr.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat.toFixed(5)}|${lon.toFixed(5)}&gsradius=${radius}&gslimit=60&format=json&origin=*`, {}, 12000);
    const list = ((j.query && j.query.geosearch) || []).map((x) => ({ pageid: x.pageid, title: x.title, lat: x.lat, lon: x.lon }));
    list.forEach(addWiki);
    DB.put('cells', key, { t: Date.now(), list });
    return list;
  }
  /** Texte d'un lieu (cache IndexedDB, sinon Wikipédia). */
  async function textOf(p) {
    if (p.local && RF.patrimoineStory) return RF.patrimoineStory(p.id.slice(6));   // 10.0 : anecdote suivante de la fiche
    if (p.text) return p.text;
    const c = await DB.get('poi', p.id);
    if (c && c.text && c.v === 97) { Object.assign(p, c); return p.text; }   // 9.7 : anciens récits longs ignorés
    if (!navigator.onLine || !RF.copilot || !RF.copilot.articleText) return null;
    const art = await RF.copilot.articleText(p.title);
    const sn = RF.copilot.sentences(art.intro, 4);
    const hist = art.hist ? RF.copilot.sentences(art.hist, 2) : [];
    // 7.6 : récit parlé (définition courte + un fait d'histoire), sans localisation administrative ; la fiche garde le texte complet
    let text = spoken(p.title, sn.concat(hist), { max: settings.cultureDetail === 'detail' ? 2 : 1 }).slice(p.title.replace(/\s*\([^)]*\)/g, '').trim().length + 2);
    if (text.length < 60) text = spoken(p.title, sn.concat(hist), { max: 2 }).slice(p.title.replace(/\s*\([^)]*\)/g, '').trim().length + 2);   // 9.7 : phrase trop maigre → deux
    const cap = settings.cultureDetail === 'detail' ? 260 : 170;            // 9.7 : très court
    if (text.length > cap) { const c = text.slice(0, cap), k = c.lastIndexOf('. '); text = k > 60 ? c.slice(0, k + 1) : c.replace(/\s+\S*$/, '') + '…'; }
    if (text.length < 30) return null;
    p.text = `${p.title}. ${text}`; p.body = text; p.full = sn.concat(hist).join(' '); p.description = art.description || ''; p.sources = 'Wikipédia (fr)';
    DB.put('poi', p.id, { id: p.id, pageid: p.pageid, title: p.title, lat: p.lat, lon: p.lon, kind: p.kind, text: p.text, body: p.body, full: p.full, description: p.description, sources: p.sources, t: Date.now(), v: 97 });
    return p.text;
  }

  /* --- cache prédictif le long de l'itinéraire --- */
  let cacheJob = 0;
  RF.onRoutes7 = async function (route) {
    if (settings.discovery === false || !route || !route.path || !navigator.onLine) return;
    const job = ++cacheJob, path = route.path;
    const pts = samplePath(path, 3000, 60);
    const found = new Map();
    for (const p of pts) {
      if (job !== cacheJob) return;
      try {
        const list = await cellSearch(p.lat, p.lon, 3000);
        for (const g of list) {
          const poi = pool.get('wiki:' + g.pageid); if (!poi || found.has(poi.id)) continue;
          if (G.snap(path, poi.lat, poi.lon).dist < 1500) found.set(poi.id, poi);
        }
      } catch (e) { /* cellule suivante */ }
    }
    const list = Array.from(found.values()).slice(0, 40);
    let ok = 0;
    for (const poi of list) {
      if (job !== cacheJob) return;
      try { if (await textOf(poi)) ok++; } catch (e) { /* lieu suivant */ }
    }
    route.poi7 = list.filter((p) => p.text);
    RF.log && RF.log('cache prédictif', `${ok} fiches de lieux enregistrées pour le trajet (${list.length} trouvées)`);
    if (ok && S.mode !== 'nav') toast(`📥 ${ok} lieu${ok > 1 ? 'x' : ''} à découvrir sur le trajet, disponible${ok > 1 ? 's' : ''} hors ligne`, 3200);
    renderMarkers();
  };

  /** Lieux affichés sur la carte : fiches locales + lieux du trajet en cours. */
  function renderMarkers() {
    if (!RF.mapReady) return;
    const P = settings.heritage !== false ? ((RF.patrimoine && RF.patrimoine.PLACES) || []).filter((p) => p.lat != null) : [];
    const r = S.nav ? S.nav.route : S.routes && S.routes[S.routeIdx];
    const extra = settings.discovery !== false && r && r.poi7 ? r.poi7.map((p) => ({ id: p.id, title: p.title, lat: p.lat, lon: p.lon })) : [];
    MapView.setHeritage(P.concat(extra));
  }
  RF.renderDiscovery = renderMarkers;

  /* --- geofencing + file d'attente --- */
  const queue = new Queue();
  RF.discoveryQueue = queue;
  let lastScan = { t: 0, lat: 0, lon: 0 }, lastEnd = 0, current = null;
  RF.discoveryActive = () => settings.discovery !== false;
  /** 7.3 : un seul récit à la fois et au moins 90 s de silence entre deux (culture, découverte, audioguide). peek : sans réserver. */
  RF.storyGate = function (peek) {
    if (RF.narrating && RF.narrating()) return false;
    if (Date.now() - (RF.lastStoryAt || 0) < 90e3) return false;
    if (!peek) RF.lastStoryAt = Date.now();
    return true;
  };
  RF.discoveryForget = () => { toldMem = null; queue.seen.clear(); queue.items.length = 0; };

  let toldMem = null, toldDay = '';
  function toldMap() { if (!toldMem || toldDay !== day()) { toldMem = store.get('disc.told', {}); toldDay = day(); } return toldMem; }
  // 10.0 : un lieu raconté revient après 2 jours (avant : 7 jours) ; les fiches locales changent d'anecdote
  const WEEK = 2 * 86400e3;                                          // un lieu peut revenir après 2 jours… avec une AUTRE histoire (11.3 : même histoire, 7 jours)
  function told(id) { const t = toldMap(), v = t[id]; return (typeof v === 'number' ? Date.now() - v < WEEK : v === day()) || (id.startsWith('wiki:') && RF.copilot && RF.copilot.isTold && RF.copilot.isTold(+id.slice(5))); }
  function markTold(id) {
    const t = toldMap(); t[id] = Date.now();
    Object.keys(t).forEach((k) => { if (typeof t[k] === 'number' ? Date.now() - t[k] > WEEK : t[k] !== day()) delete t[k]; });
    const ks = Object.keys(t); if (ks.length > 600) ks.slice(0, ks.length - 600).forEach((k) => delete t[k]);
    store.set('disc.told', t);
    if (id.startsWith('wiki:') && RF.copilot && RF.copilot.markTold) RF.copilot.markTold(+id.slice(5));
    if (id.startsWith('local:')) { const pt = store.get('patrimoine.told', {}); pt[id.slice(6)] = Date.now(); store.set('patrimoine.told', pt); RF.patrimoineAdvance && RF.patrimoineAdvance(id.slice(6)); }
  }

  RF.discoveryFeed = function (me) {
    if (settings.discovery === false || !me || S.simActive && !settings.sim) return;
    if (pool.size === 0 || !pool.has('local:outrouville')) addLocal();
    // recherche autour de soi : toutes les 2 min ou 2 km
    if (navigator.onLine && (Date.now() - lastScan.t > 120e3 || G.haversine(me.lat, me.lon, lastScan.lat, lastScan.lon) > 2000)) {
      lastScan = { t: Date.now(), lat: me.lat, lon: me.lon };
      cellSearch(me.lat, me.lon, 2500).catch(() => {});
    }
    const audio = settings.audioguide !== false || settings.heritage !== false || settings.culture !== false;
    if (!audio) return;
    for (const p of pool.values()) {
      if (told(p.id) || queue.seen.has(p.id)) continue;
      if (!p.local && settings.culture === false) continue;
      if (p.local && settings.heritage === false) continue;
      if (shouldTrigger(me, p) && queue.push(p)) {
        RF.log && RF.log('découverte', `en file : ${p.title} (${Math.round(G.haversine(me.lat, me.lon, p.lat, p.lon))} m)`);
        textOf(p).catch(() => {});                                   // 7.6 : texte préparé dès la mise en file → récit sans attente
      }
    }
    queue.prune(me);
    pump(me);
  };

  async function pump(me) {
    if (current || !queue.length) return;
    if (RF.narrating && RF.narrating()) return;                  // jamais par-dessus un récit
    if (Date.now() - lastEnd < 6000) return;
    if (RF.storyGate && !RF.storyGate(true)) return;                 // pause entre deux récits (toutes sources)
    const bn = $('#alertbanner'); if (bn && !bn.classList.contains('hidden') && !bn.dataset.disc) return;   // alerte routière affichée
    const p = queue.next(me, 2000); if (!p) return;
    current = p;
    try {
      let text = await textOf(p);
      if (!text || (RF.storyTold && RF.storyTold(text))) { markTold(p.id); return; }   // 11.3 : déjà raconté → on passe, sans bandeau
      // 7.6 : annonce naturelle « Devant à droite, à 800 mètres : Château de X. C'est… »
      const meNow = S.me || me, dd = G.haversine(meNow.lat, meNow.lon, p.lat, p.lon);
      const body = p.body || text.replace(new RegExp('^' + p.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.\\s*'), '');
      if (!p.local) text = `${relDir(meNow, p).replace(/^au /, 'Au ').replace(/^./, (c) => c.toUpperCase())}, ${sayDist(dd)} : ${p.title.replace(/\s*\([^)]*\)/g, '')}. ${body}`;
      markTold(p.id); RF.lastStoryAt = Date.now();
      RF.banner(`<span style="font-size:22px">🏛️</span><span><b>${esc(p.title)}</b> · ${esc(relDir(S.me || me, p))}, ${esc(fmtDist(G.haversine((S.me || me).lat, (S.me || me).lon, p.lat, p.lon)))} <u data-place="${esc(p.id)}">Fiche</u></span>`, false, Math.min(30000, 6000 + text.length * 40));
      const b = $('#alertbanner'); if (b) { b.dataset.disc = '1'; const u = b.querySelector('[data-place]'); if (u) u.onclick = (e) => { e.stopPropagation(); RF.openPlace(p.id); }; }
      narrate(text, { interrupt: false, story: true, key: p.id, at: { lat: p.lat, lon: p.lon, radius: p.local ? p.radius : 0 } });
      RF.trip7 && RF.trip7.addPlace(p);
      RF.log && RF.log('découverte', `récit : ${p.title}${navigator.onLine ? '' : ' (hors ligne, cache)'}`);
    } catch (e) { RF.log && RF.log('découverte', `${p.title} : ${e.message || e}`); }
    finally {
      // fin : quand le récit se termine (ou au plus tard 2 min)
      const t0 = Date.now();
      const wait = () => { if ((RF.narrating && RF.narrating()) && Date.now() - t0 < 120e3) setTimeout(wait, 1000); else { lastEnd = Date.now(); current = null; const b = $('#alertbanner'); if (b) delete b.dataset.disc; } };
      setTimeout(wait, 1500);
    }
  }

  /* --- contexte pour l'assistant : lieux proches --- */
  RF.nearbyContext = function (me, max) {
    me = me || S.me; if (!me) return [];
    if (pool.size === 0) addLocal();
    return Array.from(pool.values()).map((p) => ({ p, d: G.haversine(me.lat, me.lon, p.lat, p.lon) })).filter((x) => x.d < 5000)
      .sort((a, b) => a.d - b.d).slice(0, max || 8)
      .map(({ p, d }) => ({ nom: p.title, type: p.local ? 'patrimoine local' : 'monument (Wikipédia)', distance_m: Math.round(d), direction: relDir(me, p), resume: p.text ? p.text.slice(0, 280) : undefined }));
  };

  /* --- fiche lieu : tiroir tactile --- */
  const sh = document.createElement('section');
  sh.id = 'placesheet'; sh.className = 'hidden'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-label', 'Fiche du lieu');
  $('#app').appendChild(sh);
  let shPlace = null;
  function closeSheet() { sh.classList.add('hidden'); sh.style.transform = ''; shPlace = null; if (UI.Back && UI.Back.has('placesheet')) UI.Back.drop('placesheet'); }
  RF.closePlaceSheet = closeSheet;
  // glisser vers le bas pour fermer
  (function drag() {
    let y0 = null, dy = 0;
    sh.addEventListener('touchstart', (e) => { if (e.target.closest('button,a,input')) return; if (sh.scrollTop > 0 && !e.target.closest('.ps-grab')) return; y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive: true });
    sh.addEventListener('touchmove', (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
    sh.addEventListener('touchend', () => { if (y0 == null) return; sh.style.transition = ''; if (dy > 90) closeSheet(); else sh.style.transform = ''; y0 = null; });
  })();

  async function aiSummary(p) {
    const k = 'sum:' + p.id, c = await DB.get('ai', k);
    if (c && c.text) return c.text;
    const o = RF.geminiOpts ? RF.geminiOpts() : {};
    if (!AI.hasAnyKey(o)) return null;
    if (!navigator.onLine) return null;
    const ref = (p.full || p.text || '').slice(0, 2500);
    // 8.1 : consignes fixes en tête (cache du fournisseur), le lieu à la fin ; 150 jetons ; fiche gardée définitivement (IndexedDB)
    const j = await AI.generate(Object.assign({}, o, { timeoutMs: 20000, kind: 'fiche' }), {
      systemInstruction: { parts: [{ text: 'Écris une fiche de découverte en français : 3 phrases claires (70 mots au plus) pour un voyageur — ce que c’est, son histoire, ce qui mérite d’être vu. Uniquement à partir du texte de référence ; si une information manque, ne l’invente pas. Pas de markdown.' }] },
      contents: [{ role: 'user', parts: [{ text: `Lieu : ${p.title}${p.description ? ' (' + p.description + ')' : ''}.\nTexte de référence :\n${ref || '(aucun)'}` }] }],
      generationConfig: { temperature: 0.35, maxOutputTokens: 150 },
    });
    const cand = j && j.candidates && j.candidates[0];
    const t = AI.cutSentence(((cand && cand.content && cand.content.parts) || []).map((x) => x.text || '').join('').trim());
    if (t.length > 30) { DB.put('ai', k, { text: t, t: Date.now() }); return t; }
    return null;
  }

  /** Ouvre la fiche d'un lieu : id de la réserve, ou objet { title, lat, lon, kind } (POI de la carte). */
  RF.openPlace = async function (arg) {
    let p = typeof arg === 'string' ? pool.get(arg) : null;
    if (!p && typeof arg === 'string' && !arg.includes(':')) { addLocal(); p = pool.get('local:' + arg); }
    if (!p && arg && typeof arg === 'object') {
      p = Array.from(pool.values()).find((x) => x.title === arg.title && G.haversine(x.lat, x.lon, arg.lat, arg.lon) < 400) || { id: 'map:' + Math.round(arg.lat * 1e5) + ':' + Math.round(arg.lon * 1e5), title: arg.title, lat: arg.lat, lon: arg.lon, kind: arg.kind || 'lieu' };
    }
    if (!p) return;
    shPlace = p;
    const me = S.me, d = me ? G.haversine(me.lat, me.lon, p.lat, p.lon) : null;
    const nav = S.mode === 'nav' || S.mode === 'preview';
    sh.innerHTML = `<div class="ps-grab" aria-hidden="true"></div>
      <div class="ps-head"><div><h2>${esc(p.title)}</h2><div class="ps-sub">${esc(p.local ? 'Patrimoine local' : p.kind === 'wiki' ? 'Monument · Wikipédia' : (p.kind || 'Lieu'))}${d != null ? ' · ' + esc(fmtDist(d)) + (me ? ' · ' + esc(relDir(me, p)) : '') : ''}</div></div><button class="round" id="ps-close" aria-label="Fermer" data-icon="close">✕</button></div>
      <div class="ps-actions">
        <button class="ps-act primary" id="ps-listen"><span>🔊</span>Écouter</button>
        <button class="ps-act" id="ps-stop"><span>➕</span>${nav ? 'Ajouter comme étape' : 'Étape'}</button>
        <button class="ps-act" id="ps-go"><span>🧭</span>Y aller</button>
        <button class="ps-act" id="ps-share"><span>📤</span>Partager</button>
      </div>
      <div class="ps-ai"><div class="lbl">✨ RÉSUMÉ IA</div><div id="ps-ai-text" class="typing">Préparation du résumé</div></div>
      <div class="ps-body" id="ps-body"></div>
      <p class="note" id="ps-src"></p>`;
    sh.classList.remove('hidden'); sh.style.transform = '';
    if (UI.Back && !UI.Back.has('placesheet')) UI.Back.push('placesheet', closeSheet);
    $('#ps-close').onclick = closeSheet;
    let text = null;
    try { text = await textOf(p); } catch (e) { /* hors ligne */ }
    if (shPlace !== p) return;
    $('#ps-body').textContent = p.full || (text ? text.replace(new RegExp('^' + p.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.\\s*'), '') : 'Pas de fiche détaillée pour ce lieu.');
    $('#ps-src').textContent = p.sources ? 'Sources : ' + p.sources : '';
    $('#ps-listen').onclick = () => { Speech.unlock(); const t = ($('#ps-ai-text').dataset.ok && $('#ps-ai-text').textContent) || text || p.title; narrate(`${p.title}. ${t.replace(new RegExp('^' + p.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.\\s*'), '')}`, { interrupt: true }); markTold(p.id); RF.trip7 && RF.trip7.addPlace(p); };
    $('#ps-stop').onclick = async () => {
      const stop = { name: p.title, lat: p.lat, lon: p.lon };
      if (S.mode === 'nav') { await RF.addStopDuringNav(stop); toast('Étape ajoutée : ' + p.title); }
      else if (S.mode === 'preview') { RF.addStop(stop); toast('Étape ajoutée : ' + p.title); }
      else { RF.previewTo(stop); }
      closeSheet();
    };
    $('#ps-go').onclick = () => { closeSheet(); if (S.mode === 'nav') { toast('Navigation en cours : utilisez « Ajouter comme étape »'); return; } RF.previewTo({ name: p.title, lat: p.lat, lon: p.lon }); };
    $('#ps-share').onclick = () => RF.shareText && RF.shareText(`${p.title} — ${text ? text.slice(0, 200) : ''}\nhttps://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lon.toFixed(5)}#map=17/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}`, p.title);
    const box = $('#ps-ai-text');
    // 7.5 : économie d'IA → résumé seulement à la demande (sauf s'il est déjà en cache)
    const cachedSum = await DB.get('ai', 'sum:' + p.id);
    if (settings.aiEco !== false && !(cachedSum && cachedSum.text)) {
      box.classList.remove('typing'); box.innerHTML = '<button class="linkbtn" id="ps-ai-go">✨ Générer le résumé IA</button>';
      $('#ps-ai-go').onclick = async () => { box.classList.add('typing'); box.textContent = 'Préparation du résumé'; try { const s2 = await aiSummary(p); box.classList.remove('typing'); box.textContent = s2 || 'Résumé indisponible.'; if (s2) box.dataset.ok = '1'; } catch (e) { box.classList.remove('typing'); box.textContent = 'Résumé IA indisponible pour le moment.'; } };
      return;
    }
    try {
      const s = await aiSummary(p);
      if (shPlace !== p) return;
      box.classList.remove('typing');
      if (s) { box.textContent = s; box.dataset.ok = '1'; }
      else box.textContent = navigator.onLine ? 'Ajoutez une clé Gemini (Réglages) pour un résumé IA. Le texte ci-dessous vient de la fiche.' : 'Hors ligne : texte enregistré sur le téléphone ci-dessous.';
    } catch (e) { if (shPlace === p) { box.classList.remove('typing'); box.textContent = 'Résumé IA indisponible pour le moment.'; } }
  };
  // les marqueurs violets ouvrent désormais la fiche tiroir
  RF.showHeritage = (id) => RF.openPlace(String(id).includes(':') ? id : 'local:' + id);

  RF.onNavStart7 = function (route) { renderMarkers(); if (!route.poi7) RF.onRoutes7(route); };
  setTimeout(() => { addLocal(); renderMarkers(); }, 3500);
  MapView.on && MapView.on('styleready', renderMarkers);
})(typeof window !== 'undefined' ? window : globalThis);
