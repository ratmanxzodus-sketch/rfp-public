/* RoadFusion Pulse 6.2 — voix des récits (histoire, culture, audioguide, fiches patrimoine).
 *
 * 1) Texte préparé pour l'oral (indépendant du DOM, testé) : siècles en chiffres romains lus « douzième siècle »,
 *    rois « Louis quatorze », abréviations (St, Ste, N.-D., J.-C., env.), tirets et parenthèses en pauses.
 * 2) Voix naturelle par l'IA (« voix générée par IA ») : Gemini TTS (clé Gemini), sinon OpenAI (clé OpenAI).
 *    Lecture par morceaux de 2 à 3 phrases (le premier morceau démarre vite, le suivant se prépare pendant la lecture),
 *    mise en cache sur le téléphone (une fiche déjà entendue ne coûte plus rien), repli sur la voix du téléphone
 *    hors ligne, en petite fenêtre ou en cas d'erreur.
 * 3) Une consigne de guidage coupe le récit, puis le récit reprend.
 * La voix du guidage (consignes, alertes) reste la voix du téléphone : instantanée et hors ligne.
 */
(function (root) {
  'use strict';

  /* ---------------- 1. texte pour l'oral ---------------- */
  const UNITS = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  function cardinal(n) {
    if (n < 20) return UNITS[n];
    if (n < 70) { const d = Math.floor(n / 10), u = n % 10, t = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'][d]; return u === 0 ? t : u === 1 ? t + ' et un' : t + '-' + UNITS[u]; }
    if (n < 80) return n === 71 ? 'soixante et onze' : 'soixante-' + UNITS[n - 60];
    if (n < 100) return n === 80 ? 'quatre-vingts' : 'quatre-vingt-' + UNITS[n - 80];
    return String(n);
  }
  function ordinal(n) {
    if (n === 1) return 'premier';
    const c = cardinal(n);
    return c.replace(/cinq$/, 'cinqu').replace(/neuf$/, 'neuv').replace(/e$/, '').replace(/quatre-vingts$/, 'quatre-vingt') + 'ième';
  }
  const RV = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  function roman(r) {
    if (!/^[IVXLC]+$/.test(r)) return 0;
    let n = 0;
    for (let i = 0; i < r.length; i++) { const a = RV[r[i]], b = RV[r[i + 1]] || 0; n += a < b ? -a : a; }
    return n > 0 && n < 100 ? n : 0;
  }
  const KINGS = 'Louis|Charles|Henri|Philippe|François|Jean|Napoléon|Pie|Benoît|Grégoire|Clément|Innocent|Léon|Édouard|Guillaume|Robert|Hugues|Lothaire|Childéric|Clotaire|Dagobert|Pépin|Raoul|Eudes|Thibaut|Thibault|Richard|Frédéric|Alexandre|Nicolas|Paul|Victor-Emmanuel|Alphonse|Ferdinand|Urbain|Boniface|Martin';

  function speakable(text, lang) {
    let t = String(text || '');
    // 8.3 : hors français, nettoyage seulement (les règles ci-dessous sont propres au français)
    if (lang && lang !== 'fr-FR' && lang !== 'fr') return t.replace(/https?:\/\/\S+/g, '').replace(/[*_#`>]+/g, '').replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    t = t.replace(/NON VÉRIFIÉ(?: \([^)]*\))? — /g, 'À vérifier : ').replace(/VÉRIFIÉ — /g, '');
    t = t.replace(/https?:\/\/\S+/g, '');
    t = t.replace(/[*_#`>]+/g, '');                                                       // restes de markdown
    // siècles et ordinaux en chiffres romains : XIIe → douzième, Ier → premier, IIIe-IVe → troisième et quatrième
    // (L et C seuls sont exclus : « Le », « Ce » sont des mots)
    t = t.replace(/\b([IVXLC]{2,7}|[IVX])(?:e|ème|eme|è)\b/g, (m, r) => { const n = roman(r); return n ? ordinal(n) : m; });
    t = t.replace(/\b(I)(er|re)\b/g, (m, r, s) => (s === 're' ? 'première' : 'premier'));
    t = t.replace(/(premier|première|\w+ième)\s*[-–]\s*(?=\w+ième\b)/g, '$1 et ');
    // rois et papes : Louis XIV → Louis quatorze
    t = t.replace(new RegExp(`\\b(${KINGS}) ([IVXLC]{1,7})\\b`, 'g'), (m, k, r) => { const n = roman(r); return n ? `${k} ${n === 1 ? 'premier' : cardinal(n)}` : m; });
    // abréviations courantes
    t = t.replace(/\bav\.? ?J\.-C\./g, 'avant Jésus-Christ').replace(/\bapr?\.? ?J\.-C\./g, 'après Jésus-Christ').replace(/\bJ\.-C\./g, 'Jésus-Christ');
    t = t.replace(/\bN\.-D\./g, 'Notre-Dame').replace(/\bSt([- ])/g, 'Saint$1').replace(/\bSte([- ])/g, 'Sainte$1').replace(/\bSts([- ])/g, 'Saints$1');
    t = t.replace(/\benv\. /g, 'environ ').replace(/\bc\. (?=\d{3,4})/g, 'vers ').replace(/\bvers? (\d{3,4}) ?- ?(\d{3,4})\b/g, 'vers $1 ou $2');
    t = t.replace(/\bhab\./g, 'habitants').replace(/\bkm²/g, 'kilomètres carrés').replace(/(\d) ?m\b(?!²)/g, '$1 mètres').replace(/(\d) ?km\b/g, '$1 kilomètres');
    t = t.replace(/\bp\. ?ex\./g, 'par exemple').replace(/\betc\./g, 'et cetera').replace(/\bM\. (?=[A-Z])/g, 'Monsieur ').replace(/\bMgr /g, 'Monseigneur ');
    // années en intervalle : 1778–1789 → de 1778 à 1789 (sauf si « de » est déjà là)
    t = t.replace(/\bde (\d{3,4}) ?[-–] ?(\d{3,4})\b/g, 'de $1 à $2').replace(/(^|[^\w])(\d{3,4}) ?– ?(\d{3,4})\b/g, '$1de $2 à $3');
    // ponctuation : pauses naturelles
    t = t.replace(/\s*[—–]\s*/g, ', ').replace(/\s*\(\s*/g, ', ').replace(/\s*\)\s*/g, ', ').replace(/\s*;\s*/g, '. ');
    t = t.replace(/\s*…\s*/g, '… ').replace(/,\s*,/g, ',').replace(/,\s*\./g, '.').replace(/\s+([,.!?])/g, '$1').replace(/\s{2,}/g, ' ');
    t = t.replace(/\n+/g, ' ').trim();
    return t;
  }

  /** Découpe en morceaux de phrases complètes (~ max caractères), le premier plus court pour démarrer vite. */
  function chunks(text, max) {
    max = max || 420;
    const sentences = String(text).match(/[^.!?…]+(?:[.!?…]+["»”]?|$)\s*/g) || [String(text)];
    const out = []; let cur = '';
    for (const s0 of sentences) {
      const s = s0.trim(); if (!s) continue;
      const lim = out.length === 0 ? Math.min(max, 220) : max;
      if (cur && (cur + ' ' + s).length > lim) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
    return out;
  }

  /** Choix de la meilleure voix française parmi les voix du moteur Android (« nom|locale|qualité|réseau »). */
  /** Voix du moteur Android pour une langue (« fr-FR » par défaut ; « en-US », « ja-JP » ; « hmn » : aucune en pratique). */
  function parseVoices(raw, lang) {
    const L = lang && lang !== 'fr' ? lang : 'fr-FR', base = L.split('-')[0], exact = new RegExp('^' + L.replace('-', '[_-]') + '$', 'i');
    return String(raw || '').split('\n').map((l) => l.split('|')).filter((p) => p.length >= 4 && new RegExp('^' + base + '([_-]|$)', 'i').test(p[1]))
      .map(([name, locale, q, net]) => ({ name, locale, quality: +q || 0, network: net === 'true' }))
      .sort((a, b) => (exact.test(b.locale) - exact.test(a.locale)) || (b.quality - a.quality) || (a.network - b.network) || a.name.localeCompare(b.name));
  }
  function voiceLabel(v, i) {
    const g = /#male|-frd-|-frb-|-vlf-?m|male/i.test(v.name) && !/female/i.test(v.name) ? 'homme' : /female|-frc-|-fra-|-vlf-?f/i.test(v.name) ? 'femme' : '';
    const q = v.quality >= 400 ? 'très haute qualité' : v.quality >= 300 ? 'haute qualité' : v.quality >= 200 ? 'normale' : 'basique';
    return `Voix ${i + 1}${g ? ' (' + g + ')' : ''} · ${q}${v.network ? ' · en ligne' : ''} · ${v.locale.replace('_', '-')}`;
  }

  const GEMINI_VOICES = [
    ['Despina', 'femme, veloutée'], ['Erinome', 'femme, claire'], ['Sulafat', 'femme, chaleureuse'], ['Vindemiatrix', 'femme, douce'], ['Gacrux', 'femme, posée'], ['Kore', 'femme, ferme'], ['Aoede', 'femme, légère'],
    ['Charon', 'homme, informative'], ['Rasalgethi', 'homme, informative'], ['Algieba', 'homme, veloutée'], ['Sadaltager', 'homme, érudite'], ['Achird', 'homme, amicale'], ['Iapetus', 'homme, claire'],
  ];
  const OPENAI_VOICES = ['marin', 'cedar', 'coral', 'sage', 'ash', 'ballad', 'verse', 'alloy', 'nova', 'shimmer', 'echo', 'onyx', 'fable'];

  /* 8.6 : un récit n'est dit que si le lieu est encore devant soi (ou tout près) AU MOMENT de parler, et pas plus de
     2,5 km. Vérifié au début et avant chaque morceau : un lieu dépassé pendant l'attente (consigne, autre récit) est
     abandonné. me = { lat, lon, heading, speed (m/s) }, at = { lat, lon } */
  function relevantAt(me, at) {
    if (!me || !at || at.lat == null) return true;
    const R = 6371000, r = Math.PI / 180, dLa = (at.lat - me.lat) * r, dLo = (at.lon - me.lon) * r;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(me.lat * r) * Math.cos(at.lat * r) * Math.sin(dLo / 2) ** 2;
    const d = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
    if (at.radius && d <= at.radius) return true;                       // dans le lieu (hameau, fiche locale)
    if (d > 2500) return false;
    if (d <= 400) return true;
    if ((me.speed || 0) > 3 && me.heading != null && !isNaN(me.heading)) {
      const y = Math.sin(dLo) * Math.cos(at.lat * r), x = Math.cos(me.lat * r) * Math.sin(at.lat * r) - Math.sin(me.lat * r) * Math.cos(at.lat * r) * Math.cos(dLo);
      const brg = (Math.atan2(y, x) / r + 360) % 360, diff = Math.abs(((brg - me.heading) % 360 + 540) % 360 - 180);
      return diff <= 75;
    }
    return d <= 1500;
  }
  const STORY_REPEAT_MS = 7 * 86400e3;                                   // 11.3 : même histoire, pas avant 7 jours (toutes sources)
  /** Empreinte du CONTENU d'une histoire : le texte sans son début variable (« Devant à droite, à 800 m : », « Dans 12 jours : »). */
  const textKey = (msg) => { let t = String(msg || ''); const m = t.match(/^[^:]{0,70}\s:\s([\s\S]{30,})$/); if (m) t = m[1]; t = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); return 'txt:' + t.slice(0, 160); };
  /** Déjà raconté dans les 7 derniers jours ? (clé du lieu, ou début du texte) */
  function toldRecently(map, key, now) { return !!(map && map[key] && (now || Date.now()) - map[key] < STORY_REPEAT_MS); }
  /* 11.12 : même histoire racontée AUTREMENT (autre source, autre tournure, IA qui reformule) = même histoire.
     Empreinte de contenu : mots porteurs (≥ 4 lettres, sans mots outils), années et noms propres. */
  const STOP = new Set(('avec dans pour cette cet ces son sa ses leur leurs sont était étaient être avait avaient avoir fait faire plus moins très '
    + 'aussi encore depuis entre après avant sous sur chez vers comme mais donc alors ainsi elle elles ils nous vous lui eux tout tous toute toutes '
    + 'quand dont où que qui quoi quel quelle quels quelles ici là-bas bien peu même mêmes autre autres deux trois premier première siècle '
    + 'ancien ancienne grand grande petit petite village ville commune hameau église route lieu lieux passe passez devant droite gauche '
    + 'mètres kilomètres environ juste pendant toujours jamais déjà aujourdhui aujourd hui cela celui celle ceux celles chaque vous êtes').split(' '));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function storySig(msg) {
    let t = String(msg || ''); const m = t.match(/^[^:]{0,70}\s:\s([\s\S]{30,})$/); if (m) t = m[1];
    const words = new Set(), anchors = new Set();
    fold(t).toLowerCase().split(/[^a-z0-9]+/).forEach((w) => { if ((w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)) || /^1\d{3}$|^20\d{2}$/.test(w)) words.add(w.length > 7 ? w.slice(0, 7) : w); });
    (t.match(/\b1\d{3}\b|\b20\d{2}\b/g) || []).forEach((y) => anchors.add(y));
    fold(t).replace(/(^|[.!?…]\s+)\S+/g, ' ').replace(/[«»"“”]/g, ' ').split(/[^A-Za-z0-9'’-]+/).forEach((w) => { if (/^[A-Z][a-z'’-]{3,}/.test(w) && !STOP.has(w.toLowerCase())) anchors.add(w.toLowerCase()); });
    return { w: [...words].slice(0, 60), a: [...anchors].slice(0, 20) };
  }
  /** deux empreintes racontent-elles la même chose ? */
  function sameStory(x, y) {
    if (!x || !y || !x.w || !y.w) return false;
    const A = new Set(x.w); let inter = 0; y.w.forEach((w) => { if (A.has(w)) inter += 1; });
    const small = Math.min(x.w.length, y.w.length);
    if (small >= 4 && inter >= 4 && inter / small >= 0.5) return true;                 // mêmes mots porteurs pour l'essentiel
    const B = new Set(x.a || []); let ai = 0, yr = false; (y.a || []).forEach((a) => { if (B.has(a)) { ai += 1; if (/^\d{4}$/.test(a)) yr = true; } });
    return yr && ai >= 4 && inter >= 4;                                                    // même année + au moins 3 mêmes noms propres
  }
  const api = { speakable, chunks, cardinal, ordinal, roman, parseVoices, voiceLabel, GEMINI_VOICES, OPENAI_VOICES, relevantAt, toldRecently, STORY_REPEAT_MS, textKey, storySig, sameStory };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Voice = api;

  /* ---------------- 2. lecteur dans l'application ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { Speech, store } = UI;

  const GEMINI_TTS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const OPENAI_TTS = 'https://api.openai.com/v1/audio/speech';
  // 7.3 : en hmong, lecture en hmong blanc (Hmoob Dawb)
  const STYLES = {
    hmn: 'Lis le texte en hmong blanc (Hmoob Dawb), langue des Hmong de Guyane : ton naturel de conversation, débit vif et fluide. Les noms de lieux restent en français.',
    'en-US': 'A friend casually sharing a detail about a place, radio style: natural, smiling tone, lively and fluent pace (not slow or solemn), American English.',
    'ja-JP': '旅の途中で場所の小話をする友人のように、自然で明るく、テンポよく話してください（ゆっくりすぎず、堅苦しくなく）。標準的な日本語で。',
  };
  const styleNow = () => STYLES[settings.lang] || STYLE;
  // 7.6 : débit plus vif, ton de conversation (le ton « posé » sonnait lent et solennel)
  const STYLE = 'Une amie qui raconte en passant un détail sur un lieu, comme à la radio : ton naturel et souriant, débit vif et fluide (ni lent ni solennel, pas de pauses longues), intonation de conversation, français de France.';

  /* --- cache des enregistrements (IndexedDB, 80 morceaux au plus) --- */
  const DB = {
    _db: null,
    open() {
      if (this._db) return this._db;
      this._db = new Promise((res) => {
        try {
          const rq = indexedDB.open('rf-voice', 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore('clips');
          rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null);
        } catch (e) { res(null); }
      });
      return this._db;
    },
    async get(k) {
      const db = await this.open(); if (!db) return null;
      return new Promise((res) => { try { const r = db.transaction('clips').objectStore('clips').get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } });
    },
    async put(k, blob) {
      const db = await this.open(); if (!db) return;
      try {
        db.transaction('clips', 'readwrite').objectStore('clips').put({ blob, t: Date.now() }, k);
        const idx = store.get('voice.keys', []).filter((x) => x !== k); idx.push(k);
        while (idx.length > 80) { const old = idx.shift(); try { db.transaction('clips', 'readwrite').objectStore('clips').delete(old); } catch (e) { /* ignoré */ } }
        store.set('voice.keys', idx);
      } catch (e) { /* stockage plein ou indisponible */ }
    },
  };
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; };

  /* --- moteurs IA --- */
  const b64 = (str) => { const bin = atob(str), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  function wavFromPcm(pcm, rate) {
    const h = new DataView(new ArrayBuffer(44)), w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); h.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, pcm.length, true);
    return new Blob([h.buffer, pcm], { type: 'audio/wav' });
  }
  /** Cherche le dernier bloc audio d'une réponse Interactions (steps[].content[] type « audio »), quelle que soit sa profondeur. */
  function findAudio(j) {
    let found = null;
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (typeof o.data === 'string' && o.data.length > 200 && (o.type === 'audio' || /^audio\//.test(o.mime_type || o.mimeType || ''))) found = o;
      Object.keys(o).forEach((k) => { if (k !== 'data') walk(o[k]); });
    };
    walk(j);
    return found;
  }
  async function withTimeout(p, ms, ctl) { const t = setTimeout(() => ctl.abort(), ms); try { return await p; } finally { clearTimeout(t); } }

  const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview'];
  async function geminiClip(text, vo) {
    const models = settings.ttsModel ? [settings.ttsModel] : [store.get('voice.model', TTS_MODELS[0])].concat(TTS_MODELS.filter((m) => m !== store.get('voice.model', TTS_MODELS[0])));
    let err;
    // 9.6 : plusieurs clés (projets) → rotation ; 429 d'une clé → clé suivante (sa pause est gardée par AI.Quota)
    const keys = AI.parseKeys ? AI.parseKeys((settings.gemini || {}).key) : [(settings.gemini || {}).key].filter(Boolean);
    if (!keys.length) throw new Error('pas de clé Gemini');
    const start = (clipRr++) % keys.length;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[(start + i) % keys.length], qid = AI.Quota ? AI.Quota.id('gemini-tts', key, '') : '';
      if (qid && AI.Quota.blocked(qid)) { err = err || new Error('Gemini TTS 429 : quota (en pause)'); continue; }
      for (const model of models) {
        try { const b = await geminiClipWith(text, model, key, vo); store.set('voice.model', model); return b; } catch (e) {
          err = e;
          if (/ 429 /.test(e.message + ' ') && qid) { const daily = /PerDay|per day|daily/i.test(e.message); AI.Quota.mark(qid, daily ? 'rpd' : 'rpm', daily ? AI.nextPacificMidnight() - Date.now() : 60e3); break; }
          if (!/ (400|404) /.test(e.message + ' ')) throw e;             // modèle inconnu : on essaie le suivant
        }
      }
    }
    throw err;
  }
  let clipRr = 0;
  async function geminiClipWith(text, model, key, vo) {
    const g = settings.gemini || {}; key = key || (AI.parseKeys ? AI.parseKeys(g.key)[0] : g.key); if (!key) throw new Error('pas de clé Gemini');
    const ctl = new AbortController();
    const body = {
      model,
      input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: (vo && vo.style) || styleNow() }] }] }],
      response_format: vo && vo.rate ? { type: 'audio', mime_type: 'audio/wav', sample_rate: vo.rate } : { type: 'audio' },   // 12.4.5 : 16 kHz pour les contes
      generation_config: { speech_config: [{ voice: geminiVoice(vo) }] },
    };
    const r = await withTimeout(fetch(GEMINI_TTS, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }), 20000, ctl);
    const j = await r.json().catch(() => null);
    if (!r.ok && r.status === 400 && vo && vo.rate) return geminiClipWith(text, model, key, Object.assign({}, vo, { rate: 0 }));   // format refusé : format par défaut
    if (!r.ok) throw new Error('Gemini TTS ' + r.status + (j && j.error && j.error.message ? ' : ' + j.error.message : ''));
    const a = findAudio(j); if (!a) throw new Error('Gemini TTS : réponse sans audio');
    const bytes = b64(a.data), mime = a.mime_type || a.mimeType || '';
    const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    if (riff) return new Blob([bytes], { type: 'audio/wav' });
    if (/mpeg|mp3|ogg|opus/.test(mime)) return new Blob([bytes], { type: mime });
    const rate = +((mime.match(/rate=(\d+)/) || [])[1]) || 24000;
    return wavFromPcm(bytes, rate);                                            // audio/l16 brut
  }
  async function openaiClip(text, vo) {
    const o = settings.openai || {}; if (!o.key) throw new Error('pas de clé OpenAI');
    const ctl = new AbortController();
    const r = await withTimeout(fetch(OPENAI_TTS, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + o.key },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: openaiVoice(vo), input: text, instructions: (vo && vo.style) || styleNow(), response_format: 'mp3' }) }), 20000, ctl);
    if (!r.ok) { const j = await r.json().catch(() => null); throw new Error('OpenAI TTS ' + r.status + (j && j.error && j.error.message ? ' : ' + j.error.message : '')); }
    return new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' });
  }

  /** Moteur choisi : 'gemini' | 'openai' | 'device'. */
  let cloudDownUntil = 0;
  function engine() {
    const pref = settings.narrVoice || 'auto';
    if (pref === 'device') return 'device';
    const doc = document, mini = doc.getElementById('app') && doc.getElementById('app').classList.contains('mini');
    if (!navigator.onLine || doc.hidden || mini || Date.now() < cloudDownUntil) return 'device';
    const hasG = !!(settings.gemini && settings.gemini.key), hasO = !!(settings.openai && settings.openai.key);
    if (pref === 'gemini') return hasG ? 'gemini' : hasO ? 'openai' : 'device';
    if (pref === 'openai') return hasO ? 'openai' : hasG ? 'gemini' : 'device';
    return hasG ? 'gemini' : hasO ? 'openai' : 'device';
  }
  const voiceId = (e, vo) => (e === 'gemini' ? 'gemini:' + geminiVoice(vo) : 'openai:' + openaiVoice(vo)) + (vo && vo.style ? '|' + hash(vo.style) : '');
  async function clip(e, text, vo) {
    const key = hash(voiceId(e, vo) + '|' + text);
    const hit = await DB.get(key);
    if (hit && hit.blob) return hit.blob;
    let blob;
    if (AI.Usage) AI.Usage.add(e === 'gemini' ? 'voix' : 'voix openai');
    try { blob = e === 'gemini' ? await geminiClip(text, vo) : await openaiClip(text, vo); } catch (err) {
      // Gemini en échec : OpenAI en secours si une clé est enregistrée
      if (e !== 'gemini' || !(settings.openai && settings.openai.key)) throw err;
      N.lastError = String(err.message || err); RF.log && RF.log('voix', 'Gemini indisponible, voix OpenAI : ' + N.lastError);
      return clip('openai', text, vo);
    }
    DB.put(key, blob);
    return blob;
  }

  /* --- lecture --- */
  const N = { gen: 0, audio: null, playing: false, chain: Promise.resolve(), pausedFor: 0, resumeT: 0, last: '', userPaused: false, deviceUntil: 0, deviceText: '', conte: false, conteUntil: 0, conteTimer: 0, pending: [] };
  /** Un récit est-il en cours (voix IA, ou voix du téléphone d'après la durée estimée) ? */
  RF.narrating = () => N.playing || Date.now() < N.deviceUntil;

  function playBlob(blob, gen) {
    return new Promise((res, rej) => {
      if (gen !== N.gen) { res(); return; }
      const own = typeof blob !== 'string', url = own ? URL.createObjectURL(blob) : blob, a = new Audio(url);   // 12.4.6 : adresse d'un fichier du pack aussi
      N.audio = a; a.preload = 'auto';
      const done = (err) => { if (own) URL.revokeObjectURL(url); if (N.audio === a) N.audio = null; a.onended = a.onerror = null; err ? rej(err) : res(); };
      a.onended = () => done();
      a.onerror = () => done(new Error('lecture audio impossible'));
      N.stopCur = () => { try { a.pause(); } catch (e) { /* ignoré */ } done(); };
      a.play().catch((e) => done(e));
    });
  }

  /* 12.3.1 : une voix par personnage. vo.slot 0 = narrateur (voix choisie par l'utilisateur), 1..n = personnages. */
  const GEMINI_CAST = ['Despina', 'Charon', 'Kore', 'Algieba', 'Vindemiatrix', 'Iapetus', 'Gacrux', 'Sadaltager', 'Aoede', 'Achird', 'Sulafat', 'Rasalgethi', 'Erinome'];
  const OPENAI_CAST = ['marin', 'coral', 'verse', 'ash', 'sage', 'ballad', 'nova', 'onyx', 'shimmer', 'fable', 'echo', 'alloy', 'cedar'];
  const geminiVoice = (vo) => (vo && vo.slot > 0 ? GEMINI_CAST[(vo.slot - 1) % GEMINI_CAST.length] : settings.ttsVoice || 'Despina');
  const openaiVoice = (vo) => (vo && vo.slot > 0 ? OPENAI_CAST[(vo.slot - 1) % OPENAI_CAST.length] : settings.ttsOpenaiVoice || 'marin');
  const sameVo = (a, b) => (a && a.slot) === (b && b.slot) && (a && a.style) === (b && b.style);
  /** Regroupe les segments voisins de même voix (moins d'appels) sans dépasser la taille max. */
  function mergeSegs(segs, max) {
    const out = [];
    for (const s of segs) for (const t of chunks(s.t, max)) {
      const last = out[out.length - 1];
      if (last && sameVo(last.vo, s.vo) && last.t.length + t.length + 1 <= max) last.t += ' ' + t;
      else out.push({ t, vo: s.vo });
    }
    return out;
  }

  const storyKey = (opts, msg) => (opts && opts.key) || 'txt:' + msg.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim().slice(0, 90);
  function stillGood(opts, gen) {
    if (gen !== N.gen) return false;
    if (!opts || !opts.story) return true;
    if (Date.now() - (opts._q || 0) > 90e3) { RF.log && RF.log('voix', 'récit abandonné : en attente depuis trop longtemps'); return false; }
    if (opts.at && !relevantAt(S.me, opts.at)) { RF.log && RF.log('voix', 'récit abandonné : lieu dépassé ou trop loin'); return false; }
    return true;
  }
  RF.storyRelevant = (at) => relevantAt(S.me, at);
  async function runJob(text, gen, opts) {
    if (!stillGood(opts, gen)) return;
    if (opts && opts.story) { const m = store.get('narr.told', {}), now = Date.now(); m[storyKey(opts, text)] = now; m[textKey(text)] = now; Object.keys(m).forEach((k) => { if (now - m[k] > STORY_REPEAT_MS) delete m[k]; }); const ks = Object.keys(m); if (ks.length > 4000) ks.sort((a, b) => m[a] - m[b]).slice(0, ks.length - 4000).forEach((k) => delete m[k]); store.set('narr.told', m);
      const sg = (store.get('narr.sigs', []) || []).filter((r) => now - r.t < STORY_REPEAT_MS); sg.push(Object.assign({ t: now }, storySig(text))); store.set('narr.sigs', sg.slice(-800)); }
    const e = opts && opts.local ? 'device' : engine();   // 12.5.1 : données personnelles (agenda) → voix du téléphone seulement, rien ne sort
    if (e === 'device') { deviceSay(text, opts); return; }
    const max = settings.aiEco !== false ? 1400 : 420;
    const parts = opts && opts.segs ? mergeSegs(opts.segs, max) : chunks(text, max).map((t) => ({ t }));   // 7.5 : économie → un seul appel par récit ; 12.3.1 : une voix par personnage
    N.playing = true; Focus.take(3000);
    RF.log && RF.log('voix', `récit lu par ${e === 'gemini' ? 'Gemini' : 'OpenAI'} (${parts.length} morceau${parts.length > 1 ? 'x' : ''})`);
    try {
      let next = clip(e, parts[0].t, parts[0].vo);
      for (let i = 0; i < parts.length; i++) {
        let blob;
        try { blob = await next; } catch (err) {
          N.lastError = String(err.message || err);
          // quota du jour atteint (429) : voix du téléphone jusqu'au lendemain ; autre erreur : 10 min
          const qq = /429|quota|RESOURCE_EXHAUSTED/i.test(N.lastError);
          cloudDownUntil = Date.now() + (qq ? Math.max(10 * 60e3, new Date(new Date().toDateString()).getTime() + 86400e3 + 9 * 3600e3 - Date.now()) : 10 * 60e3);
          if (qq && AI.Usage) AI.Usage.hitQuota('voix');
          RF.log && RF.log('voix', 'voix IA indisponible, voix du téléphone : ' + N.lastError);
          if (gen === N.gen) deviceSay(parts.slice(i).map((p) => p.t).join(' '), i === 0 ? opts : Object.assign({}, opts, { fr: null }));
          return;
        }
        if (gen !== N.gen) return;
        if (i + 1 < parts.length) next = clip(e, parts[i + 1].t, parts[i + 1].vo);          // le morceau suivant se prépare pendant la lecture
        while ((N.pausedFor || N.userPaused) && gen === N.gen) await new Promise((r) => setTimeout(r, 250));   // consigne de guidage en cours, ou pause demandée
        if (gen !== N.gen) return;
        if (opts && opts.at && opts.story && !relevantAt(S.me, opts.at)) { RF.log && RF.log('voix', 'suite du récit abandonnée : lieu dépassé'); return; }
        await playBlob(blob, gen).catch((err) => { N.lastError = String(err.message || err); });
      }
    } finally { if (gen === N.gen) { N.playing = false; Focus.take(600); } }
  }

  /** 12.4.2 : voix du téléphone pour les contes : la plus naturelle installée (en ligne si Internet est là). */
  RF.storyVoice = function () {
    const n = Speech.native(); if (!n || typeof n.setVoice !== 'function') return null;
    const all = (RF.deviceVoices() || []).filter((v) => /^fr/i.test(v.locale));
    const best = all.filter((v) => !v.network).sort((a, b) => b.quality - a.quality)[0];
    if (!best) return null;
    if (curVoice !== best.name) { try { n.setVoice(best.name); curVoice = best.name; } catch (e) { /* ignoré */ } }
    return best.name;
  };
  function deviceSay(text, opts) {
    if (opts && opts.conte) {
      RF.storyVoice();
      const est = text.length * 92 + 1500;
      N.deviceText = text; N.deviceUntil = Date.now() + est; N.conteUntil = Date.now() + est;
      chunks(text, 900).forEach((p, i) => Speech.speak(p, { interrupt: i === 0, rate: 0.95, narr: true, fr: opts.fr, voiceLang: opts.voiceLang }));
      return;
    }
    N.deviceText = text; N.deviceUntil = Date.now() + 1500 + text.length * 84;
    // 9.5 : le double français suit le récit (secours vocal si la langue choisie n'a pas de voix)
    Speech.speak(text, { interrupt: false, rate: 1.05, narr: true, fr: opts && opts.fr, voiceLang: opts && opts.voiceLang });
  }

  /** Pause / reprise demandées par l'utilisateur (bouton de la barre d'état). */
  RF.narrationState = () => (N.userPaused ? 'paused' : RF.narrating() ? 'playing' : 'idle');
  RF.pauseNarration = function () {
    if (N.userPaused || !RF.narrating()) return false;
    N.userPaused = true;
    if (N.audio && !N.audio.paused) { try { N.audio.pause(); } catch (e) { /* ignoré */ } }
    else if (Date.now() < N.deviceUntil) { N.deviceUntil = 0; N.deviceStopped = N.deviceText; baseCancel(); }
    Focus.until = 0; Focus.release();                     // la musique reprend pendant la pause
    return true;
  };
  RF.resumeNarration = function () {
    if (!N.userPaused) return false;
    N.userPaused = false;
    if (N.audio) { Focus.take(3000); N.audio.play().catch(() => {}); }
    else if (N.deviceStopped) { const t = N.deviceStopped; N.deviceStopped = ''; deviceSay(t); }
    return true;
  };

  /** 11.3 : cette histoire (même contenu, ou même clé de lieu) a-t-elle été racontée ces 7 derniers jours ? Toutes les sources passent par là. */
  RF.storyTold = function (text, key) {
    const m = store.get('narr.told', {});
    if (key && toldRecently(m, key)) return true;
    if (text) {
      const t = speakable(String(text), settings.lang) || String(text); if (toldRecently(m, textKey(t)) || toldRecently(m, textKey(text))) return true;
      const sig = storySig(t), now = Date.now();                       // 11.12 : même histoire avec d'autres mots
      if ((store.get('narr.sigs', []) || []).some((r) => now - r.t < STORY_REPEAT_MS && sameStory(sig, r))) return true;
    }
    return false;
  };
  /** Lit un récit. opts.interrupt : coupe le récit en cours (bouton « Écouter »). */
  RF.narrate = function (text, opts) {
    if (!Speech.on || !text) return false;
    // 12.4.2 : pendant un conte, les faits divers et histoires du chemin attendent la fin du conte
    if (N.conte && opts && opts.story && !opts.conte) { N.pending.push({ text, opts, t: Date.now() }); if (N.pending.length > 3) N.pending.shift(); return true; }
    const msg = speakable(text, settings.lang); if (!msg) return false;
    if (opts && opts.story && !opts.interrupt && RF.storyTold(msg, opts.key)) { RF.log && RF.log('voix', 'déjà raconté cette semaine : ' + (opts.key || textKey(msg))); return false; }
    if (opts && opts.interrupt) RF.stopNarration();
    const gen = N.gen; N.last = msg;
    const o = opts ? Object.assign({}, opts, { _q: Date.now() }) : null;
    N.chain = N.chain.then(() => (gen === N.gen ? runJob(msg, gen, o) : null)).catch(() => {});
    return true;
  };
  /** Fin du conte (une fois le dernier morceau lu) : on lit les faits divers mis en attente. */
  function endConte() {
    N.conte = false; clearTimeout(N.conteTimer);
    const now = Date.now(), list = N.pending.filter((p) => now - p.t < 15 * 60e3); N.pending = [];
    list.forEach((p) => RF.narrate(p.text, p.opts));
  }
  function conteEnd(gen) {
    if (gen !== N.gen) return;                                             // arrêté : stopNarration a tout remis à zéro
    const wait = N.conteUntil - Date.now();
    if (wait > 0) { clearTimeout(N.conteTimer); N.conteTimer = setTimeout(() => conteEnd(gen), wait); return; }   // voix du téléphone : on attend la fin estimée
    endConte();
  }
  /** 12.3.1 : lit une suite de segments { text, vo } ; chaque personnage a sa voix et son ton (voix IA seulement). */
  RF.narrateCast = function (segs, opts) {
    if (!Speech.on || !segs || !segs.length) return false;
    const list = segs.map((s) => ({ t: speakable(s.text, settings.lang), vo: s.vo })).filter((s) => s.t);
    if (!list.length) return false;
    const text = list.map((s) => s.t).join(' ');
    const gen = N.gen; N.last = text;
    const conte = !!(opts && opts.conte);
    if (conte) { N.conte = true; N.conteUntil = 0; }
    const o = Object.assign({}, opts || {}, { _q: Date.now(), segs: list });
    N.chain = N.chain.then(() => (gen === N.gen ? runJob(text, gen, o) : null)).then(() => { if (conte) conteEnd(gen); }).catch(() => {});
    return true;
  };
  /** 12.4 : synthèse d'un morceau en voix IA, sans file d'attente ni cache (pré-enregistrement des contes). */
  RF.synthSegment = async function (text, vo) {
    const msg = speakable(text, settings.lang); if (!msg) return null;
    const hasG = !!(settings.gemini && settings.gemini.key), hasO = !!(settings.openai && settings.openai.key);
    if (!hasG && !hasO) throw new Error('pas de clé voix IA');
    if (hasG) { try { return await geminiClip(msg, vo); } catch (err) { if (!hasO) throw err; } }
    return openaiClip(msg, vo);
  };
  /** 12.4 : rejoue des morceaux déjà enregistrés sur le téléphone, dans l'ordre. onDone seulement si tout a été lu. */
  RF.playBlobs = function (count, getBlob, opts) {
    const gen = N.gen, conte = !!(opts && opts.conte);
    if (conte) { N.conte = true; N.conteUntil = 0; }
    N.chain = N.chain.then(async () => {
      if (gen !== N.gen) return;
      N.playing = true; Focus.take(3000);
      let done = true;
      try {
        for (let i = 0; i < count; i++) {
          if (gen !== N.gen) { done = false; break; }
          const blob = await getBlob(i);
          if (!blob) { done = false; RF.log && RF.log('voix', 'morceau absent : ' + i); continue; }
          while ((N.pausedFor || N.userPaused) && gen === N.gen) await new Promise((r) => setTimeout(r, 250));
          if (gen !== N.gen) { done = false; break; }
          await playBlob(blob, gen).catch((err) => { N.lastError = String(err.message || err); });
        }
      } finally { if (gen === N.gen) { N.playing = false; Focus.take(600); } }
      if (done && gen === N.gen && opts && opts.onDone) opts.onDone();
    }).then(() => { if (conte) conteEnd(gen); }).catch(() => {});
    return true;
  };
  RF.stopNarration = function () {
    N.conte = false; N.conteUntil = 0; clearTimeout(N.conteTimer);
    if (N.pending.length) setTimeout(() => { if (!N.conte && N.pending.length) endConte(); }, 3000);
    N.gen++; N.playing = false; N.pausedFor = 0; N.userPaused = false; N.deviceUntil = 0; N.deviceStopped = '';
    if (N.stopCur) N.stopCur();
    N.chain = Promise.resolve();
    if (Focus.held) { Focus.until = 0; Focus.take(400); }
  };

  /* --- musique : en pause ou baissée pendant que RoadFusion Pulse parle (priorité audio Android) --- */
  const Focus = {
    held: false, until: 0, t: 0,
    mode() { const m = settings.musicDuck || 'pause'; return m === 'off' ? 0 : m === 'duck' ? 3 : 2; },
    bridge() { const n = Speech.native(); return n && typeof n.focus === 'function' ? n : null; },
    /** Garde la priorité au moins `ms` de plus (les annonces en file s'additionnent). */
    take(ms, queued) {
      const n = this.bridge(), md = this.mode(); if (!n || !md) return;
      if (!this.held) { try { n.focus(md); this.held = true; } catch (e) { return; } }
      const now = Date.now();
      this.until = Math.min(now + 90e3, queued ? Math.max(this.until, now) + ms : Math.max(this.until, now + ms));   // jamais plus de 90 s d'avance
      clearTimeout(this.t); this.t = setTimeout(() => this.release(), this.until - now);
    },
    release() {
      if (N.playing && !N.userPaused) { this.t = setTimeout(() => this.release(), 1000); return; }   // récit en cours : on garde la main
      if (Date.now() < this.until - 50) { this.t = setTimeout(() => this.release(), this.until - Date.now()); return; }
      const n = this.bridge(); if (n && this.held) { try { n.focus(0); } catch (e) { /* ignoré */ } }
      this.held = false;
    },
  };
  RF.audioFocus = Focus;
  const estMs = (text) => 1200 + String(text || '').length * 78;

  /* --- une consigne de guidage passe avant le récit --- */
  const baseSpeak = Speech.speak.bind(Speech), baseCancel = Speech.cancel.bind(Speech);
  Speech.speak = function (text, opts) {
    if (!(opts && opts.narr) && N.audio && !N.audio.paused) {
      N.audio.pause(); N.pausedFor = Date.now();
      const est = 900 + String(text || '').length * 80;
      clearTimeout(N.resumeT);
      N.resumeT = setTimeout(() => { N.pausedFor = 0; if (N.audio && Speech.on && !N.userPaused) N.audio.play().catch(() => {}); }, est);
    } else if (!(opts && opts.narr) && N.pausedFor) {
      clearTimeout(N.resumeT);
      N.resumeT = setTimeout(() => { N.pausedFor = 0; if (N.audio && Speech.on && !N.userPaused) N.audio.play().catch(() => {}); }, 900 + String(text || '').length * 80);
    }
    const ok = baseSpeak(text, opts);
    if (ok && Speech.on) Focus.take(estMs(text), opts && opts.interrupt === false);
    return ok;
  };
  Speech.cancel = function () { RF.stopNarration(); return baseCancel(); };
  Speech.onChange((on) => { if (!on) RF.stopNarration(); });

  /* --- voix du téléphone : la plus naturelle disponible, ou celle choisie --- */
  RF.deviceVoices = function () {
    const n = Speech.native();
    if (n && typeof n.voices === 'function') { try { return parseVoices(n.voices(), settings.lang); } catch (e) { return []; } }
    return [];
  };
  let applied = false, curVoice = null;
  /** Nom de la voix du téléphone pour une langue : français → réglage (auto = meilleure voix française hors ligne) ;
   *  anglais / japonais → meilleure voix installée ; aucune voix pour la langue → voix française (jamais muet). */
  function voiceNameFor(L) {
    L = L === 'fr' || !L ? 'fr-FR' : L;
    let fb = false;
    if (L !== 'fr-FR') { const best = RF.deviceVoiceFor(L); if (best) return best.name; fb = true; }
    const name = settings.deviceVoice || '';
    const other = fb || (settings.lang && settings.lang !== 'fr-FR' && settings.lang !== 'fr');   // secours français d'une autre langue
    if (name !== 'auto' && !(other && !name)) return name;
    const v = RF.deviceVoiceFor('fr-FR');
    return v ? v.name : '';
  }
  /** 9.5 : voix du téléphone réglée sur la langue de la phrase (changée seulement quand il le faut). */
  function ensureVoice(L) {
    const n = Speech.native(); if (!n || typeof n.setVoice !== 'function') { Speech._sayLang = L; return true; }
    const name = voiceNameFor(L);
    if (name === curVoice) return true;
    try { const ok = n.setVoice(name || ''); curVoice = name; return !!ok || !name; } catch (e) { return true; }
  }
  RF.ensureDeviceVoice = ensureVoice;
  const sayLang = () => { const L = settings.lang || 'fr-FR'; return L === 'hmn' || L === 'fr' ? 'fr-FR' : L; };
  function applyDeviceVoice() { curVoice = null; return ensureVoice(sayLang()); }
  RF.applyDeviceVoice = () => { applied = applyDeviceVoice(); return applied; };
  /** 8.3 : meilleure voix du téléphone pour une langue (hors ligne de préférence), ou null (hmong : jamais). */
  RF.deviceVoiceFor = function (lang) {
    if (lang === 'hmn') return null;
    const n = Speech.native();
    if (n && typeof n.voices === 'function') { try { const v = parseVoices(n.voices(), lang); return v.find((x) => !x.network) || v[0] || null; } catch (e) { return null; } }
    const ss = root.speechSynthesis; if (!ss) return null;
    try { const base = String(lang).split('-')[0]; return (ss.getVoices() || []).find((x) => new RegExp('^' + base, 'i').test(x.lang)) || null; } catch (e) { return null; }
  };
  /* 8.3 : voix IA pour une consigne courte (hmong, ou langue sans voix sur le téléphone) : le récit en cours est mis
     en pause, la musique baissée ; les consignes passent l'une après l'autre. Rejet si aucune voix IA n'est possible. */
  function cloudEngine() {
    if (!navigator.onLine || Date.now() < cloudDownUntil) return null;
    if (settings.gemini && settings.gemini.key) return 'gemini';
    if (settings.openai && settings.openai.key) return 'openai';
    return null;
  }
  RF.cloudVoiceReady = () => !!cloudEngine();
  RF.cloudEngine = cloudEngine;
  /** 9.5 : la phrase est-elle déjà enregistrée avec la voix IA (lecture immédiate, sans réseau ni quota) ? */
  RF.cloudCached = async function (text) {
    const e = cloudEngine() || (settings.gemini && settings.gemini.key ? 'gemini' : settings.openai && settings.openai.key ? 'openai' : null);
    if (!e) return false;
    const hit = await DB.get(hash(voiceId(e) + '|' + speakable(text, settings.lang))).catch(() => null);
    return !!(hit && hit.blob);
  };
  /** 9.5 : prépare la voix IA d'une phrase en arrière-plan (une à la fois, s'arrête au premier refus du fournisseur). */
  const pre = { q: [], busy: false, seen: new Set() };
  RF.cloudPrefetch = function (text, low) {
    const msg = speakable(text, settings.lang); if (!msg || pre.seen.has(msg)) return;
    // phrase entendue en vrai → en tête de file ; préparation d'avance (low) → en fin de file
    pre.seen.add(msg); if (low) pre.q.push(msg); else pre.q.unshift(msg); if (pre.q.length > 200) pre.q.pop();
    if (!pre.busy) pumpPre();
  };
  async function pumpPre() {
    pre.busy = true;
    while (pre.q.length) {
      const e = cloudEngine(); if (!e) break;
      const msg = pre.q.shift();
      try { await clip(e, msg); } catch (err) {
        const qq = /429|quota|RESOURCE_EXHAUSTED/i.test(String(err.message || err));
        cloudDownUntil = Date.now() + (qq ? 3 * 3600e3 : 10 * 60e3); N.lastError = String(err.message || err);
        RF.log && RF.log('voix', 'préparation de la voix IA en pause : ' + N.lastError); break;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    pre.busy = false;
  }
  RF.cloudPrefetchReset = () => { pre.q = []; pre.seen.clear(); };
  RF._prefetchState = () => ({ queued: pre.q.length, busy: pre.busy });
  let cloudChain = Promise.resolve();
  RF.cloudSay = function (text) {
    const e = cloudEngine(); if (!e) return Promise.reject(new Error('aucune voix IA'));
    const msg = speakable(text, settings.lang);
    const job = () => clip(e, msg).then((blob) => new Promise((res) => {
      const resume = () => { if (N.pausedFor) { N.pausedFor = 0; if (N.audio && Speech.on && !N.userPaused) N.audio.play().catch(() => {}); } };
      if (N.audio && !N.audio.paused) { N.audio.pause(); N.pausedFor = Date.now(); }
      Focus.take(estMs(msg) + 1500);
      const url = URL.createObjectURL(blob), a = new Audio(url);
      const done = () => { URL.revokeObjectURL(url); resume(); res(true); };
      a.onended = done; a.onerror = done; a.play().catch(done);
    }));
    const p = cloudChain.then(job, job);
    cloudChain = p.catch(() => {});
    return p;
  };
  const speak2 = Speech.speak;
  Speech.speak = function (text, opts) {
    if (!applied) applied = applyDeviceVoice();
    ensureVoice((opts && opts.voiceLang) || sayLang());                 // 9.5 : phrase française de secours → voix française
    return speak2.call(Speech, text, opts);
  };
  setTimeout(() => { applied = applyDeviceVoice(); }, 2500);       // moteur Android initialisé de façon asynchrone

  // navigateur (repli Web Speech) : on préfère les voix « naturelles » quand il y en a
  const ref = Speech._refreshVoice.bind(Speech);
  Speech._refreshVoice = function () {
    const ss = root.speechSynthesis; if (!ss) return ref();
    try {
      const L = settings.lang && settings.lang !== 'fr' ? settings.lang : 'fr-FR', base = L.split('-')[0];
      const fr = (ss.getVoices() || []).filter((x) => new RegExp('^' + base, 'i').test(x.lang));
      const score = (x) => (new RegExp(L.replace('-', '[-_]'), 'i').test(x.lang) ? 4 : 0) + (/natural|neural|online|premium|enhanced|wavenet|google/i.test(x.name) ? 3 : 0) + (x.localService ? 0 : 1);
      this._voice = fr.sort((a, b) => score(b) - score(a))[0] || null;
      return this._voice;
    } catch (e) { return ref(); }
  };

  // 7.1 : voix par défaut féminine et veloutée (Despina) ; une seule fois pour les installations existantes
  if (!store.get('voice.mig71', false)) { if (!settings.ttsVoice || settings.ttsVoice === 'Sulafat') settings.ttsVoice = 'Despina'; store.set('voice.mig71', true); try { RF.saveSettings && RF.saveSettings(); } catch (e) { /* ignoré */ } }

  RF.narratorInfo = () => {
    const e = engine(), t = (x) => (RF.t ? RF.t(x) : x);
    return `${t('Récits')} : ${e === 'gemini' ? t('voix IA Gemini') + ' (' + (settings.ttsVoice || 'Despina') + ')' : e === 'openai' ? t('voix IA OpenAI') + ' (' + (settings.ttsOpenaiVoice || 'marin') + ')' : t('voix du téléphone')}${N.lastError ? ' · ' + t('dernière erreur') + ' : ' + N.lastError : ''}`;
  };
  /** 9.5 : quelle voix parle la langue choisie, en clair pour les réglages. */
  RF.langVoiceInfo = () => {
    const L = settings.lang || 'fr-FR', t = (x) => (RF.t ? RF.t(x) : x);
    if (L === 'fr-FR' || L === 'fr') return '';
    const dv = RF.deviceVoiceFor(L), m = RF.voiceMode ? RF.voiceMode() : '';
    const st = RF.voiceStats ? RF.voiceStats() : null;
    const how = dv ? `${t('voix du téléphone')} (${String(dv.locale || '').replace('_', '-')})` : m === 'cloud' ? (cloudEngine() === 'openai' ? t('voix IA OpenAI') : t('voix IA Gemini')) : t('Avertissement : voix indisponible dans cette langue');
    return `${t('Voix dans la langue choisie')} : ${how}${st ? ` (${st.device + st.cloud + st.cached}/${st.device + st.cloud + st.cached + st.fallback + st.textOnly})` : ''}${!dv && L !== 'hmn' ? ' — ' + t('Installez la voix de cette langue sur le téléphone (Réglages Android › Synthèse vocale) pour un guidage sans Internet.') : ''}`;
  };
  RF._narrator = N;
})(typeof window !== 'undefined' ? window : globalThis);
