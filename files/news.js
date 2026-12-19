/* RoadFusion Pulse 11.2 — actualités dans le téléphone (nationales, locales, sport), sans jamais répéter la même dans la semaine.
 *  • IndexedDB « rfp-news » : articles (titre, résumé, source, date, catégorie, lien) et mémoire des articles déjà présentés (7 jours).
 *  • Mise à jour au lancement si la dernière date de plus de 3 jours (≈ 2 fois par semaine), en arrière-plan, 20 articles au plus
 *    par source. Bouton « Mettre à jour » dans les réglages.
 *  • Sources : Le Monde, franceinfo, Ouest-France (national) ; La Dépêche, Sud Ouest + Google Actualités pour la ville où vous êtes
 *    et celle de votre destination (local) ; freenewsapi.ai (sport365.fr) avec repli sur le flux de L'Équipe (sport).
 *  • Anti-répétition : empreinte de l'URL (ou du titre) ; un article présenté (lu ou affiché) n'est plus proposé pendant 7 jours.
 *  • Puce « 📰 Actualités » : liste (titre + source), un toucher le lit à voix haute (voix du téléphone, aucun quota d'IA).
 *  • En roulant, au plus une fois par heure : « Info locale : … » (ou sport) en une phrase, jamais près d'une manœuvre.
 * L'application est chargée depuis ses fichiers : les flux RSS se téléchargent directement, sans serveur intermédiaire.
 */
(function (root) {
  'use strict';
  const DAY = 86400e3, WEEK = 7 * DAY;
  const FEEDS = [
    { id: 'lemonde', name: 'Le Monde', url: 'https://www.lemonde.fr/rss/une.xml', cat: 'national' },
    { id: 'franceinfo', name: 'franceinfo', url: 'https://www.francetvinfo.fr/titres.rss', cat: 'national' },
    { id: 'ouestfrance', name: 'Ouest-France', url: 'https://www.ouest-france.fr/rss-en-continu.xml', cat: 'national' },
    // 12.5.1 : presse régionale du secteur (Orléans, Loiret, Eure-et-Loir) à la place de La Dépêche et Sud Ouest
    // 12.5.2 : presse internationale (en anglais : titres traduits en français avant d'être lus, jamais lus tels quels)
    { id: 'nyt', name: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', cat: 'monde', lang: 'en' },
    { id: 'larep', name: 'La République du Centre', url: 'https://news.google.com/rss/search?q=site%3Alarep.fr&hl=fr&gl=FR&ceid=FR:fr', cat: 'local' },
    // 12.5.5 : grèves, manifestations et perturbations de transport des 3 derniers jours
    { id: 'greves', name: 'Grèves et transports', url: 'https://news.google.com/rss/search?q=' + encodeURIComponent('grève (SNCF OR RATP OR transports OR manifestation OR mobilisation) when:3d') + '&hl=fr&gl=FR&ceid=FR:fr', cat: 'national' },
  ];
  const HOME = { lat: 48.2006, lon: 1.8811 };   // Janville-en-Beauce : position « maison » par défaut du journal
  /** Distance en km (approximation suffisante pour savoir si l'on est loin de chez soi). */
  const km = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };
  /** Compteur des données reçues par jour (Ko), affiché dans « Journal et agenda ». */
  function meter(kind, bytes) {
    try {
      const d = new Date(), day = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      let m = UI.store.get('net.day', null); if (!m || m.d !== day) m = { d: day, b: {} };
      m.b[kind] = (m.b[kind] || 0) + bytes; UI.store.set('net.day', m);
    } catch (e) { /* ignoré */ }
  }
  root.RFP_meter = meter;
  const SPORT_API = 'https://freenewsapi.ai/v1/search?host=www.sport365.fr&size=20';
  const SPORT_RSS = { id: 'lequipe', name: 'L’Équipe', url: 'https://www.lequipe.fr/rss/actu_rss.xml', cat: 'sport' };
  const gnews = (town) => ({ id: 'gn-' + town.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: 'Actualités ' + town, url: `https://news.google.com/rss/search?q=${encodeURIComponent('"' + town + '"')}&hl=fr&gl=FR&ceid=FR:fr`, cat: 'local', town });

  /* ---------------- partie pure ---------------- */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê' };
  const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] != null ? ENT[n.toLowerCase()] : m));
  const strip = (s) => decode(decode(s)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const tag = (x, t) => { const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };
  function hash(s) { let h = 2166136261; const t = String(s || '').toLowerCase().trim(); for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  /** Empreinte d'un article : son URL (sans paramètres de suivi), sinon son titre exact. */
  const keyOf = (a) => hash(a.url ? a.url.replace(/[?#].*$/, '') : a.title);
  /** Flux RSS 2.0 ou Atom → articles (20 au plus). */
  function parseFeed(xml, src, max) {
    const out = [], items = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    for (const it of items.slice(0, max || 20)) {
      let title = strip(tag(it, 'title'));
      let url = strip(tag(it, 'link')); if (!url) { const m = it.match(/<link[^>]*href="([^"]+)"/i); url = m ? m[1] : ''; }
      const date = Date.parse(strip(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date'))) || null;
      let summary = strip(tag(it, 'description') || tag(it, 'summary') || tag(it, 'content'));
      let source = src.name;
      if (/news\.google\./.test(src.url || '')) { const m = title.match(/^(.*)\s+-\s+([^-]{2,60})$/); if (m) { title = m[1]; source = m[2]; } summary = ''; }   // « Titre - Journal »
      if (!title || title.length < 8) continue;
      if (summary.length > 400) summary = summary.slice(0, 400).replace(/\s\S*$/, '') + '…';
      if (summary && summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 40))) summary = '';
      const a = { title, url, summary, source, feed: src.id, cat: src.cat, town: src.town || '', date, lang: src.lang || 'fr' };
      a.id = keyOf(a); out.push(a);
    }
    return out;
  }
  /** Réponse JSON de freenewsapi (formes tolérées : {data|results|articles|news: [...] }). */
  function parseApi(j, src) {
    const list = (j && (j.data || j.results || j.articles || j.news || j.items)) || (Array.isArray(j) ? j : []);
    return list.slice(0, 20).map((x) => {
      const a = { title: strip(x.title || x.headline || ''), url: x.url || x.link || '', summary: strip(x.description || x.summary || x.excerpt || ''), source: src.name, feed: src.id, cat: 'sport', town: '', date: Date.parse(x.published_at || x.publishedAt || x.date || x.pubDate || '') || null };
      a.id = keyOf(a); return a;
    }).filter((a) => a.title.length >= 8);
  }
  /** Articles à proposer : jamais présentés dans les 7 derniers jours, les plus récents d'abord. */
  function fresh(articles, seen, now, cat) {
    return articles.filter((a) => a.lang !== 'en' && !(now - (seen[a.id] || 0) < WEEK) && (!cat || a.cat === cat)).sort((x, y) => (y.date || 0) - (x.date || 0));
  }
  /** Phrase à dire pour un article (titre, puis une phrase de résumé au plus). */
  function sayOf(a, withSummary) {
    const lead = a.cat === 'sport' ? 'Sport' : a.cat === 'local' ? 'Info locale' : 'Actualité';
    let s = `${lead} : ${a.title.replace(/[.!?…]+$/, '')}.`;
    if (withSummary && a.summary) { const one = (a.summary.match(/^[\s\S]*?[.!?](\s|$)/) || [a.summary])[0].trim(); if (one.length > 20 && one.length < 260) s += ' ' + one; }
    return s;
  }
  const api = { FEEDS, SPORT_API, SPORT_RSS, HOME, km, gnews, parseFeed, parseApi, fresh, sayOf, keyOf, hash, decode, strip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.News = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ---------------- application ---------------- */
  const RF = window.RF, S = RF.S, { store, esc, toast } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  let articles = [], seen = {}, busy = false;
  const dbp = new Promise((res) => {
    try {
      const rq = indexedDB.open('rfp-news', 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('articles', { keyPath: 'id' }); rq.result.createObjectStore('seen', { keyPath: 'id' }); };
      rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  const all = (db, st) => new Promise((ok) => { try { const rq = db.transaction(st).objectStore(st).getAll(); rq.onsuccess = () => ok(rq.result || []); rq.onerror = () => ok([]); } catch (e) { ok([]); } });
  const MAXA = 800;
  async function load() {
    const db = await dbp; if (!db) return;
    const now = Date.now();
    // 12.5.15 : nettoyage : articles de plus de 10 jours et marques « déjà présenté » de plus de 7 jours effacés du téléphone
    const rows = await all(db, 'articles'), expired = rows.filter((a) => now - (a.fetchedAt || 0) >= 10 * DAY).map((a) => a.id);
    articles = rows.filter((a) => now - (a.fetchedAt || 0) < 10 * DAY);
    const srows = await all(db, 'seen'), sold = srows.filter((x) => now - x.at >= WEEK).map((x) => x.id);
    seen = {}; srows.forEach((x) => { if (now - x.at < WEEK) seen[x.id] = x.at; });
    if (expired.length) put('articles', [], expired);
    if (sold.length) put('seen', [], sold);
    render();
  }
  async function put(st, list, del) {
    const db = await dbp; if (!db) return;
    await new Promise((ok) => { const tx = db.transaction(st, 'readwrite'), os = tx.objectStore(st); (list || []).forEach((x) => os.put(x)); (del || []).forEach((k) => os.delete(k)); tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok; });
  }
  /** Marque comme présenté (lu ou affiché) : plus proposé pendant 7 jours. */
  function present(list) { const now = Date.now(), rows = []; list.forEach((a) => { if (!seen[a.id]) { seen[a.id] = now; rows.push({ id: a.id, at: now }); } }); if (rows.length) put('seen', rows); }

  async function text(url) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
    try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); const x = await r.text(); meter('actualités', x.length); return x; } finally { clearTimeout(t); }
  }
  async function town(p) {
    if (!p || !isFinite(p.lat)) return '';
    try { const j = await window.Sources.jfetch(`https://photon.komoot.io/reverse?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&lang=fr`, {}, 8000); const pr = (((j.features || [])[0] || {}).properties || {}); return pr.city || pr.town || pr.village || pr.name || ''; } catch (e) { return ''; }
  }
  /** Mise à jour en arrière-plan : une source après l'autre, sans bloquer l'interface. */
  /** 12.5.15 : quand faut-il relire les actualités ? À l'ouverture si la dernière lecture date de plus de 4 h
   *  (rattrapage, même si un robot a sauté son passage), puis une fois le matin (6 h–11 h) et une fois le soir (16 h–21 h).
   *  Fini le réveil toutes les 3 h : moins de réseau, moins de batterie. */
  function due(last, now, opening) {
    if (!last) return true;
    if (opening && now - last >= 4 * 3600e3) return true;
    const d = new Date(now), h = d.getHours();
    const win = h >= 6 && h < 11 ? 6 : h >= 16 && h < 21 ? 16 : -1;
    if (win < 0) return false;
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), win).getTime();
    return last < start;
  }
  async function update(force, opening) {
    if (busy) return null;
    const last = store.get('news.lastRun', 0);
    // 12.5.15 : le dépôt est public : le dossier du robot se lit sans clé
    const hasPack = !!RF.otaGet;
    if (!force && !due(last, Date.now(), opening)) return null;
    if (!navigator.onLine) return null;
    if (!force && navigator.connection && navigator.connection.saveData) return null;   // 12.5.1 : économiseur de données : pas de relance
    busy = true;
    const now = Date.now(), before = new Set(articles.map((a) => a.id)), got = [];
    try {
      const towns = [];
      const t1 = await town(S.me), t2 = S.dest ? (String(S.dest.sub || S.dest.name || '').split(',')[0].trim() || await town(S.dest)) : '';
      [t1, t2].concat(store.get('news.towns', [])).forEach((t) => { if (t && t.length > 2 && !towns.includes(t)) towns.push(t); });
      store.set('news.towns', towns.slice(0, 3));
      // 12.5 : la région « maison » du journal (réglable), en plus des villes du trajet
      // en voyage (à plus de 60 km de la maison) : seulement les villes du trajet
      const home = store.get('journal.home', null) || HOME, away = S.me && km(S.me, home) > 60;
      const region = away ? [] : (store.get('journal.region', 'Eure-et-Loir, Loiret, Paris') || '').split(',').map((x) => x.trim()).filter((x) => x.length > 2 && !towns.includes(x)).slice(0, 3);
      let packed = false, same = false;
      if (hasPack) {
        try {
          // 12.5.16 : petite fiche d'abord : si le dossier n'a pas changé depuis la dernière fois, rien à télécharger
          try { const ri = await RF.otaGet('news-pack/news-info.json', now); if (ri.ok) { const inf = await ri.json(); same = !!(inf && inf.at && inf.at === store.get('news.packAt', 0)); if (same) { packed = now - inf.at < 5 * 3600e3; meter('actualités', 60); } } } catch (e) { /* pas de fiche */ }
          const r = same ? { ok: false } : await RF.otaGet('news-pack/news.json', now);
          if (r.ok) {
            const txt = await r.text(), j = JSON.parse(txt); meter('actualités', txt.length);
            if (j && j.items && now - j.at < 24 * 3600e3) {
              const src = (id) => FEEDS.find((f) => f.id === id) || {};
              j.items.forEach((a) => { if (a && a.id && a.title) got.push(Object.assign({ lang: src(a.feed).lang || 'fr' }, a)); });
              // 12.5.15 : rattrapage : dossier de plus de 5 h (le robot a sauté un passage) → on complète avec les sites eux-mêmes
              packed = now - j.at < 5 * 3600e3;
              store.set('news.packAt', j.at);
            }
          }
        } catch (e) { /* dossier indisponible : les sites eux-mêmes */ }
      }
      // dossier reçu : seulement les villes du trajet en direct (la région maison est dans le dossier)
      const feeds = packed ? towns.slice(0, 3).map(gnews) : FEEDS.concat(towns.slice(0, 3).concat(region).map(gnews));
      for (const f of feeds) {
        try { got.push(...parseFeed(await text(f.url), f, 20)); } catch (e) { /* source indisponible : on passe à la suivante */ }
        await new Promise((ok) => setTimeout(ok, 300));
      }
      let sport = [];
      if (store.get('journal.sport', false)) try { sport = parseApi(JSON.parse(await text(SPORT_API)), { id: 'sport365', name: 'Sport365' }); } catch (e) { sport = []; }
      if (!sport.length && store.get('journal.sport', false)) { try { sport = parseFeed(await text(SPORT_RSS.url), SPORT_RSS, 20); } catch (e) { sport = []; } }
      got.push(...sport);
      const byId = {}; articles.forEach((a) => { byId[a.id] = a; }); got.forEach((a) => { if (!byId[a.id]) byId[a.id] = Object.assign(a, { fetchedAt: now }); });
      let old = Object.values(byId).filter((a) => now - (a.fetchedAt || now) >= 10 * DAY).map((a) => a.id);
      // 12.5.15 : limite de stockage : 800 articles au plus (les plus anciens partent)
      const keepN = Object.values(byId).filter((a) => !old.includes(a.id)).sort((a, b) => (b.date || b.fetchedAt || 0) - (a.date || a.fetchedAt || 0));
      if (keepN.length > MAXA) old = old.concat(keepN.slice(MAXA).map((a) => a.id));
      articles = Object.values(byId).filter((a) => !old.includes(a.id));
      const added = articles.filter((a) => !before.has(a.id));
      await put('articles', added, old);
      if (got.length || same) { store.set('news.lastRun', now); store.set('news.src', packed ? 'dossier' : 'sites'); }
      store.set('news.lastAdded', added.length);
      RF.log && RF.log('actualités', `+${added.length} articles (${got.length} lus)`);
      render();
      return { added: added.length, read: got.length };
    } finally { busy = false; }
  }
  RF.newsUpdate = update;
  RF.newsArticles = () => articles;
  RF.newsSeen = () => seen;
  RF.newsPresent = present;   // 12.5 : le journal marque ce qu'il a lu

  /* --- puce « 📰 Actualités » + liste --- */
  const ago = (t) => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${Math.max(1, m)} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} j`; };
  function openList(cat) {
    const now = Date.now(), all = fresh(articles, seen, now, cat), list = (root.Journal && root.Journal.dedupe ? root.Journal.dedupe(all.slice(0, 80), true) : all).slice(0, 40);   // 12.5.6 : sans doublons
    const tabs = [['', 'Tout'], ['local', 'Local'], ['national', 'National'], ['sport', 'Sport']].map(([c, l]) => `<button class="chip ${c === (cat || '') ? 'on' : ''}" data-ncat="${c}">${esc(T(l))}</button>`).join('');
    const rows = list.length ? list.map((a) => `<div class="news-row" data-nid="${a.id}"><b>${esc(a.title)}</b><span>${esc(a.source)}${a.town ? ' · ' + esc(a.town) : ''}${a.date ? ' · ' + esc(ago(a.date)) : ''}</span></div>`).join('')
      : `<p class="note">${esc(T(articles.length ? 'Tout a déjà été présenté cette semaine. Les nouveaux articles arriveront à la prochaine mise à jour.' : 'Pas encore d’actualités : mise à jour en cours ou pas de connexion.'))}</p>`;
    const el = RF.showSheet(`<div class="news"><div class="sheet-head"><h3>📰 ${esc(T('Actualités'))}</h3><button class="round" id="news-close" aria-label="${esc(T('Fermer'))}" data-icon="close"></button></div><div class="ev-filters">${tabs}</div><p class="note">${esc(T('Touchez un article pour l’écouter. Un article présenté ne revient pas avant 7 jours.'))}</p><div class="news-list">${rows}</div></div>`);
    present(list);                                                         // affiché = présenté
    el.querySelector('#news-close').onclick = () => RF.hideSheet();
    el.querySelectorAll('[data-ncat]').forEach((b) => { b.onclick = () => openList(b.dataset.ncat); });
    el.querySelectorAll('[data-nid]').forEach((r) => { r.onclick = () => {
      const a = articles.find((x) => x.id === r.dataset.nid); if (!a) return;
      r.classList.add('read');
      window.Speech && Speech.speak(sayOf(a, true), { interrupt: true });
    }; });
  }
  RF.openNews = openList;
  const rc0 = RF.renderChips;
  if (rc0 && !rc0._news) {
    RF.renderChips = function () {
      rc0.apply(this, arguments);
      const box = document.getElementById('chips'); if (!box || box.querySelector('[data-news]')) return;
      const b = document.createElement('button'); b.className = 'chip'; b.dataset.news = '1'; b.innerHTML = `<span>📰</span>${esc(T('Actualités'))}`; b.onclick = () => openList('');
      box.insertBefore(b, box.children[2] || null);
    };
    RF.renderChips._news = true; RF.renderChips();
  }

  /* --- en roulant : une info locale (ou sport) par heure au plus --- */
  let lastSaid = store.get('news.lastSaid', 0);
  function proactive(force) {
    const st = RF.settings || {}, me = S.me, now = Date.now();
    if (st.newsVoice === false || !me) return false;
    if (!force && now - lastSaid < 3600e3) return false;
    if ((me.speed || 0) * 3.6 < 15 && S.mode !== 'nav') return false;
    const ns = S.nav && S.nav.st; if (ns && ns.distToStep != null && ns.distToStep < 2000) return false;
    if ((RF.narrating && RF.narrating()) || now - (RF.lastStoryAt || 0) < 4 * 60e3) return false;
    const bn = document.getElementById('alertbanner'); if (bn && !bn.classList.contains('hidden')) return false;
    const towns = store.get('news.towns', []);
    const recent = (a) => !a.date || now - a.date < 2 * DAY;
    const loc = fresh(articles, seen, now, 'local').filter((a) => recent(a) && (!a.town || towns.includes(a.town)));
    const pool = loc.length ? loc : fresh(articles, seen, now, 'sport').filter(recent);
    if (!pool.length || (RF.storyGate && !RF.storyGate(true))) return false;
    const a = pool[0];
    lastSaid = now; store.set('news.lastSaid', now); RF.lastStoryAt = now; present([a]);
    RF.banner && RF.banner(`<span style="font-size:22px">${a.cat === 'sport' ? '🏟️' : '📰'}</span><span><b>${esc(T(a.cat === 'sport' ? 'Sport' : 'Info locale'))}</b> · ${esc(a.source)}</span>`, false, 9000);
    const say = sayOf(a, false), narrate = RF.narrate || (window.Speech && Speech.speak.bind(Speech));
    narrate && narrate(say, { interrupt: false, story: true, key: 'news:' + a.id });
    return true;
  }
  RF.newsProactive = proactive;

  /* --- réglages --- */
  function render() {
    const el = document.getElementById('news-stat'); if (!el) return;
    const last = store.get('news.lastRun', 0), n = store.get('news.lastAdded', 0);
    el.textContent = last ? `${T('Actualités mises à jour')} ${(() => { const d = Math.floor((Date.now() - last) / DAY); return d < 1 ? T('aujourd’hui') : `${T('il y a')} ${d} ${T(d > 1 ? 'jours' : 'jour')}`; })()} (${n} ${T(n > 1 ? 'nouveaux articles' : 'nouvel article')}) · ${fresh(articles, seen, Date.now()).length} ${T('à découvrir')}` : T('Actualités : première mise à jour au prochain lancement avec connexion.');
  }
  function ui() {
    const anchor = document.getElementById('kb-box') || (document.getElementById('s-world') && document.getElementById('s-world').closest('label'));
    if (!anchor || document.getElementById('news-box')) return;
    const box = document.createElement('div'); box.id = 'news-box'; box.className = 'kbbox';
    box.innerHTML = `<label class="check"><input id="s-newsvoice" type="checkbox"> <span data-i18n="📰 En roulant, une info locale ou sportive par heure au plus">📰 En roulant, une info locale ou sportive par heure au plus</span></label><p class="note" id="news-stat"></p><button type="button" class="btn small" id="news-now"><span data-i18n="Mettre à jour les actualités">Mettre à jour les actualités</span></button>`;
    anchor.after(box);
    const cb = box.querySelector('#s-newsvoice'); cb.checked = (RF.settings || {}).newsVoice !== false;
    cb.onchange = () => { RF.settings.newsVoice = cb.checked; RF.saveSettings && RF.saveSettings(); };
    box.querySelector('#news-now').onclick = async () => { toast(T('Mise à jour des actualités…'), 2000); const r = await update(true); toast(r ? `+${r.added} ${T('articles')}` : T('Pas de connexion.'), 3000); render(); };
    render();
  }
  load();
  (function boot(n) { ui(); if (!document.getElementById('news-box') && n < 30) setTimeout(() => boot(n + 1), 2000); })(0);
  setTimeout(() => { update(false, true).catch(() => {}); }, 20e3);           // à l'ouverture : rattrapage si plus de 4 h
  setInterval(() => { try { proactive(false); } catch (e) { /* jamais bloquant */ } }, 60e3);
  setInterval(() => { if (!document.hidden) update(false).catch(() => {}); }, 3600e3);   // ne lit qu'une fois le matin et une fois le soir
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(false, true).catch(() => {}); });   // retour dans l'app : rattrapage
  root.RFNews = Object.assign(root.RFNews || {}, { due });
})(typeof window !== 'undefined' ? window : globalThis);
