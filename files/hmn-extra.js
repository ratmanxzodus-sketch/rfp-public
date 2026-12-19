/* RoadFusion Pulse 11.5 — hmong sans clé d'IA.
 *  1. Dictionnaire hmong complété (écrans d'aperçu d'itinéraire, alertes, assistant, réglages courants) + formules pour
 *     les textes qui contiennent des nombres ou des heures (« Arrivée 08:25 » → « Tuaj txog 08:25 »).
 *     Traduction faite sans relecture par un locuteur : corrections bienvenues (ce fichier, colonne de droite).
 *  2. Voix hmong enregistrée : AUCUNE voix de synthèse ne parle hmong (ni Samsung, ni Google, ni eSpeak ; Gemini TTS ne le
 *     liste pas). Une personne qui parle hmong enregistre une fois les ~55 morceaux de phrases du guidage
 *     (« Tshuav », « 300 meet », « tig sab xis »…) ; ensuite chaque consigne est jouée en assemblant ses morceaux, sans
 *     réseau ni quota. Ce qui n'est pas enregistré passe par la voix IA (si clé) ou, à défaut, par le secours habituel.
 * La partie pure (segment, applyPatterns, PHRASES) est testée sous Node.
 */
(function (root) {
  'use strict';
  /* ---------------- 1. dictionnaire + formules ---------------- */
  const DICT = {
    'Résumé IA': 'Lus luv AI', 'Puis': 'Tom qab ntawd', 'Ensuite': 'Tom qab ntawd', 'Étape': 'Chaw nres', 'Voiture': 'Tsheb', 'À pied': 'Taug kev',
    'La voie de droite': 'Txoj kab sab xis', 'La voie de gauche': 'Txoj kab sab laug', 'Les voies de droite': 'Cov kab sab xis', 'Les voies de gauche': 'Cov kab sab laug',
    'La voie du milieu': 'Txoj kab nruab nrab', 'Les voies du milieu': 'Cov kab nruab nrab', 'Toutes les voies conviennent': 'Txhua txoj kab siv tau',
    '⚠️ Danger chaussée': '⚠️ Txoj kev txaus ntshai', 'Danger chaussée': 'Txoj kev txaus ntshai',
    '🚨 Véhicule arrêté': '🚨 Tsheb nres ntawm kev', 'Véhicule arrêté': 'Tsheb nres ntawm kev',
    '🌧️ Météo': '🌧️ Huab cua', '⛔ Route fermée': '⛔ Kev kaw', 'Route fermée': 'Kev kaw',
    '🔋 Borne de recharge': '🔋 Chaw them hluav taws xob', 'Borne de recharge': 'Chaw them hluav taws xob',
    'à l’instant': 'tam sim no',
    'Incidents confirmés (1 source officielle, 2 sources ou 3 signalements), mis à jour il y a moins de 4 h. Les chantiers de longue durée sont regroupés en bas.':
      'Cov xwm txheej uas tau lees paub (1 qhov chaw raug cai, 2 qhov chaw los sis 3 tus neeg qhia), hloov tshiab tsis pub dhau 4 teev. Kev kho kev ntev nyob hauv qab.',
    'Incidents confirmés (1 source officielle, 2 sources ou 3 signalements), mis à jour il y a moins de 4 h. Les chantiers de longue durée sont regroupés en bas. Mode France : contrôles affichés comme « vigilance ».':
      'Cov xwm txheej uas tau lees paub (1 qhov chaw raug cai, 2 qhov chaw los sis 3 tus neeg qhia), hloov tshiab tsis pub dhau 4 teev. Kev kho kev ntev nyob hauv qab. Hom Fabkis: tub ceev xwm kuaj tsheb qhia ua « ceev faj ».',
    'Bonjour ! Je peux calculer un trajet, trouver une station ou une borne de recharge, résumer les alertes sur votre route ou répondre à vos questions de conduite. Dites ou écrivez ce dont vous avez besoin.':
      'Nyob zoo! Kuv pab tau xam txoj kev, nrhiav chaw muag roj los sis chaw them hluav taws xob, piav luv luv cov lus ceeb toom ntawm koj txoj kev, los sis teb koj cov lus nug txog kev tsav tsheb. Hais los sis sau qhov koj xav tau.',
    'Où est la station la moins chère près de moi ?': 'Chaw muag roj twg pheej yig tshaj nyob ze kuv?',
    'Y a-t-il des alertes sur ma route ?': 'Puas muaj lus ceeb toom ntawm kuv txoj kev?',
    'Emmène-moi à la maison': 'Coj kuv mus tsev', 'Pharmacie la plus proche': 'Khw muag tshuaj ze tshaj plaws', 'Résume mon trajet': 'Piav luv luv kuv txoj kev',
    'Ouvrez cette adresse dans votre navigateur :': 'Qhib qhov chaw nyob no hauv koj lub browser:',
    'Connectez-vous avec votre compte Google, puis « Créer une clé API ».': 'Nkag rau koj tus account Google, ces nias « Créer une clé API » (tsim yuam sij API).',
    'Copiez la clé (elle commence par': 'Theej tus yuam sij (nws pib nrog', ') et collez-la ici :': ') thiab muab tso rau ntawm no:',
    'La clé reste uniquement sur cet appareil. Elle n’est jamais intégrée à l’application ni envoyée ailleurs qu’à Google.': 'Tus yuam sij nyob hauv lub xov tooj no xwb. Nws yeej tsis raug muab tso rau hauv app los sis xa mus rau lwm qhov tsuas yog Google xwb.',
    'Calculé à partir du GPS du téléphone (hors simulation), enregistré sur cet appareil.': 'Xam los ntawm GPS ntawm lub xov tooj (tsis yog kev sim), khaws cia hauv lub xov tooj no.',
    'Autonomie estimée :': 'Mus tau li:',
    'Non défini': 'Tsis tau teem', 'Définir': 'Teem',
    'Mettre à jour maintenant': 'Hloov tshiab tam sim no', 'Mettre à jour les actualités': 'Hloov xov xwm tshiab',
    'Première mise à jour : à l’arrêt, application ouverte.': 'Thawj zaug hloov tshiab: thaum nres tsheb, app qhib.',
    'Actualités : première mise à jour au prochain lancement avec connexion.': 'Xov xwm: thawj zaug hloov tshiab thaum qhib app zaum tom ntej uas muaj internet.',
    '📰 En roulant, une info locale ou sportive par heure au plus': '📰 Thaum tsav tsheb, ib xov xwm hauv zos los sis kis las, ib teev ib zaug xwb',
    '🧠 Base de connaissances mise à jour par l’IA chaque jour (nouvelles anecdotes, actualités, événements à venir, vérification)': '🧠 Cov kev paub uas AI hloov tshiab txhua hnub (dab neeg tshiab, xov xwm, tej yam yuav los, kev kuaj xyuas)',
    'Gemini 3.5 Flash-Lite — rapide (recommandé)': 'Gemini 3.5 Flash-Lite — ceev (pom zoo)', 'Gemini 3.8 Flash — plus précis, un peu plus lent': 'Gemini 3.8 Flash — raug dua, qeeb me ntsis',
    'Autre modèle (saisir le code)…': 'Lwm hom (sau tus lej)…',
    'Gratuit, sans clé': 'Dawb, tsis tas yuam sij', 'Gratuit, sans clé — à moins de 25 km de Paris': 'Dawb, tsis tas yuam sij — tsawg dua 25 km ntawm Paris',
    'Signalements de cet appareil': 'Cov lus qhia ntawm lub xov tooj no', 'Expirent après 90 min': 'Tas sij hawm tom qab 90 feeb', 'Démonstration (fictif)': 'Qauv qhia (tsis yog tiag)',
    'Réseau routier national, données officielles, Licence Ouverte': 'Kev loj hauv lub teb chaws, cov ntaub ntawv raug cai, Licence Ouverte',
    'Signalements et marqueurs des autres téléphones RoadFusion Pulse': 'Cov lus qhia thiab cov cim ntawm lwm lub xov tooj RoadFusion Pulse',
    'Toutes les bornes déclarées par les opérateurs (Belib’, Ionity, Izivia…) — officiel, gratuit': 'Txhua qhov chaw them hluav taws xob uas cov tuam txhab tshaj tawm (Belib’, Ionity, Izivia…) — raug cai, dawb',
    'Ministère de l’Économie — données officielles, gratuites': 'Ministère de l’Économie — cov ntaub ntawv raug cai, dawb',
    'Format normalisé — voir « À propos »': 'Hom raws cai — saib « Txog app »',
    'Le plus rapide': 'Ceev tshaj plaws', 'Sans péage': 'Tsis them nqi kev', 'Éviter les péages': 'Zam kev them nqi', 'Éviter les autoroutes': 'Zam txoj kev loj',
    '✨ RÉSUMÉ DU TRAJET': '✨ PIAV TXOG TXOJ KEV', '✨ Résumé du trajet': '✨ Piav txog txoj kev', 'Résumé du trajet': 'Piav txog txoj kev',
    '🎙️ Voix hmong enregistrée (Kaw suab Hmoob)': '🎙️ Kaw suab Hmoob',
  };
  const DIR = { nord: 'qaum teb', 'nord-est': 'qaum teb sab hnub tuaj', est: 'sab hnub tuaj', 'sud-est': 'qab teb sab hnub tuaj', sud: 'qab teb', 'sud-ouest': 'qab teb sab hnub poob', ouest: 'sab hnub poob', 'nord-ouest': 'qaum teb sab hnub poob' };
  const PATTERNS = {
    hmn: [
      [/^Arrivée (\d{1,2}:\d{2})$/, 'Tuaj txog $1'],
      [/^Arrivée vers (\d{1,2}:\d{2})$/, 'Tuaj txog li $1'],
      [/^Péages ≈ (.+)$/, 'Nqi kev ≈ $1'],
      [/^\(~(\d+) km avec (\d+) %\)\.$/, '(~$1 km nrog $2 %).'],
      [/^Arrivée estimée avec ~(\d+) % de batterie$/, 'Tuaj txog tseem muaj ~$1 % roj teeb'],
      [/^(\d+) zones? de danger traversées? \(accidents, travaux\)$/, 'Hla $1 thaj chaw txaus ntshai (xwm txheej, kho kev)'],
      [/^· au (nord-est|nord-ouest|sud-est|sud-ouest|nord|sud|est|ouest), (.+)$/, (m, d, x) => `· ${DIR[d]}, ${x}`],
      [/^[Aa]u (nord-est|nord-ouest|sud-est|sud-ouest|nord|sud|est|ouest)$/, (m, d) => DIR[d].charAt(0).toUpperCase() + DIR[d].slice(1)],
      [/^[Vv]ers le (nord-est|nord-ouest|sud-est|sud-ouest|nord|sud|est|ouest)$/, (m, d) => 'Mus ' + DIR[d]],
      [/^dans ([\d.,]+) ?(m|km)$/, 'tom ntej $1 $2'],
      [/^(\d+) éléments?$/, '$1 yam'],
      [/^Pluie forte \(([^)]+)\) — distances de freinage allongées$/, 'Nag hnyav ($1) — nres tsheb siv kev ntev dua'],
      [/^jusqu’au (.+)$/, 'txog $1'],
      [/^\+(\d+) min d’incidents$/, '+$1 feeb vim xwm txheej'],
      [/^(\d+) alertes?$/, '$1 lus ceeb toom'],
      [/^à ([\d.,]+) (km|m)$/, 'nyob $1 $2'],
      [/^(\d+) voies$/, '$1 txoj kab'],
      [/^(.+?) · \+(\d+) min$/, (m, a, n) => `${tr(a) || a} · +${n} feeb`],
      // préfixe emoji / symbole + mot connu (« 🚗 Voiture », « ✨ Résumé IA », « + Étape »)
      [/^([^\p{L}\p{N}]+)(\p{L}.*)$/u, (m, pre, w) => { const t = tr(w); return t ? pre + t : m; }],
      [/^Vers (.+?) : (\d+) min pour ([\d.,]+) km, arrivée vers (\d{1,2}:\d{2})\.\s*(.*)$/s, (m, a, mi, km, h, rest) => `Mus ${a}: ${mi} feeb, ${km} km, tuaj txog li ${h}.${rest ? ' ' + rest : ''}`],
    ],
  };
  const tr = (w) => { const T0 = root.Translations && root.Translations.translations && root.Translations.translations.hmn; return (T0 && T0[w]) || DICT[w] || null; };
  function applyPatterns(text, lang) {
    for (const [re, rep] of PATTERNS[lang] || []) if (re.test(text)) return text.replace(re, rep);
    return null;
  }

  /* ---------------- 2. voix hmong enregistrée ---------------- */
  const SIDES = [['sab xis', 'à droite'], ['sab laug', 'à gauche']];
  const ORD = [['thawj txoj kev', '1re sortie'], ['txoj kev thib ob', '2e sortie'], ['txoj kev thib peb', '3e sortie'], ['txoj kev thib plaub', '4e sortie'], ['txoj kev thib tsib', '5e sortie']];
  /** Morceaux à enregistrer, du plus utile au moins utile : [hmong, sens en français]. */
  /* 11.8 : alertes fixes — [hmong (enregistré), sens en français] ; HMN_SAY ci-dessous transforme les phrases françaises
     de l'application en ces phrases hmong (avec distance) pour qu'elles soient dites avec la voix enregistrée. */
  const ALERTS = [
    ['Thaj chaw txaus ntshai', 'zone de danger'], ['Tsav qeeb qeeb', 'ralentissez / respectez la vitesse'],
    ['Ceev faj', 'attention'], ['Koj tsav ceev dhau lawm', 'vous roulez trop vite'],
    ['Muaj thaj chaw ceev faj ze no', 'zone de vigilance à proximité'], ['Tsheb khiav qeeb nyob tom ntej', 'ralentissement devant'],
    ['Tsheb khuam nyob tom ntej', 'bouchon devant'], ['Xwm txheej nyob tom ntej', 'accident devant'], ['Kho kev nyob tom ntej', 'travaux devant'],
    ['Kev puas tsuaj nyob tom ntej', 'route dégradée devant'], ['Muaj tsheb nres nyob tom ntej', 'véhicule arrêté devant'],
    ['Rov xam txoj kev', 'recalcul de l’itinéraire'], ['Txoj kev tshiab', 'nouvel itinéraire'],
    ['Koj tuaj txog qhov chaw lawm', 'vous êtes arrivé à destination'], ['Tau sau tseg lawm', 'signalement enregistré'],
    ['Koj tsav tsheb ntev lawm', 'vous conduisez depuis longtemps'], ['Thov so ib pliag', 'faites une pause'],
    ['Muaj nag hnyav', 'forte pluie'], ['Muaj huab cua phem', 'mauvais temps'], ['Kev ntxeev', 'route glissante'],
    ['Thov tsav kom zoo', 'bonne route'], ['Nyob zoo', 'bonjour'],
  ];
  /** distance française dite (« 300 mètres », « 1,5 kilomètre ») → hmong (« 300 meet », « 1,5 kilomet ») */
  const dHmn = (s) => String(s).replace(/(\d+(?:[.,]\d+)?)\s*kilom[eè]tres?/i, (m, n) => n.replace('.', ',') + ' kilomet').replace(/(\d+)\s*m(?:è|e)tres?/i, '$1 meet');
  const m100 = (n) => Math.max(100, Math.round(Number(n) / 100) * 100);
  const SAY = [
    [/^Zone de danger dans (.+?)\.?$/i, (m, d) => `Thaj chaw txaus ntshai, tshuav ${dHmn(d)}.`],
    [/^Radar dans (.+?)\.?$/i, (m, d) => `Thaj chaw txaus ntshai, tshuav ${dHmn(d.replace(/,.*$/, ''))}.`],
    [/^Zone de danger\. Respectez la vitesse.*$/i, () => 'Thaj chaw txaus ntshai. Tsav qeeb qeeb.'],
    [/^Zone de danger\.?$/i, () => 'Thaj chaw txaus ntshai.'],
    [/^Zone de vigilance à proximité\.?$/i, () => 'Muaj thaj chaw ceev faj ze no.'],
    [/^Ralentissement signalé devant, (\d+) m$/i, (m, d) => `Tsheb khiav qeeb nyob tom ntej, ${m100(d)} meet.`],
    [/^(?:Radar fixe signalé|Contrôle signalé), (\d+) m$/i, (m, d) => `Ceev faj, ${m100(d)} meet.`],
    [/^Attention, vous dépassez la limitation de vitesse\.?$/i, () => 'Ceev faj, koj tsav ceev dhau lawm.'],
    [/^Recalcul de l’itinéraire\.?$/i, () => 'Rov xam txoj kev.'],
    [/^Nouvel itinéraire\.?$/i, () => 'Txoj kev tshiab.'],
    [/^Vous êtes arrivé(?: à destination)?\.?$/i, () => 'Koj tuaj txog qhov chaw lawm.'],
    [/^Signalement enregistré\.?$/i, () => 'Tau sau tseg lawm.'],
    [/^Route dégradée signalée\.?$/i, () => 'Kev puas tsuaj nyob tom ntej.'],
    [/^Vous conduisez depuis .*pause.*$/i, () => 'Koj tsav tsheb ntev lawm. Thov so ib pliag.'],
  ];
  /** 11.8 : phrase française dite par l'application → phrase hmong faite de morceaux enregistrables (ou null). */
  function hmnSay(fr) { const t = String(fr || '').trim(); for (const [re, f] of SAY) { const m = t.match(re); if (m) return f(...m); } return null; }
  const PHRASES = [
    ['Tshuav', 'Dans… (avant la distance)'], ['tig sab xis', 'tournez à droite'], ['tig sab laug', 'tournez à gauche'], ['mus ncaj nraim', 'continuez tout droit'],
    ['100 meet', '100 mètres'], ['200 meet', '200 mètres'], ['300 meet', '300 mètres'], ['400 meet', '400 mètres'], ['500 meet', '500 mètres'],
    ...ORD.slice(0, 3).map(([h, f]) => ['ntawm lub voj voog, tawm ' + h, 'au rond-point, prenez la ' + f]),
    ['Koj tuaj txog lawm', 'vous êtes arrivé'], ['Pib tsav tsheb', 'démarrez'], ['Tom qab ntawd', 'ensuite'],
    ['600 meet', '600 mètres'], ['700 meet', '700 mètres'], ['800 meet', '800 mètres'], ['900 meet', '900 mètres'], ['1 kilomet', '1 kilomètre'],
    ...SIDES.map(([h, f]) => ['tig me ntsis ' + h, 'tournez légèrement ' + f]), ...SIDES.map(([h, f]) => ['tig ' + h + ' kiag', 'tournez franchement ' + f]),
    ['tig rov qab', 'faites demi-tour'], ['nkag mus rau txoj kev loj', 'insérez-vous sur la voie rapide'],
    ...SIDES.map(([h, f]) => ['tawm txoj kev ' + h, 'sortez ' + f]), ...SIDES.map(([h, f]) => ['nkag txoj kev me ' + h, 'prenez la bretelle ' + f]),
    ...SIDES.map(([h, f]) => ['nyob ' + h + ' ntawm qhov kev sib ceg', 'restez ' + f + ' à l’embranchement']),
    ['Qhov chaw koj mus nyob sab xis', 'la destination est à droite'], ['Qhov chaw koj mus nyob sab laug', 'la destination est à gauche'],
    ['Koj tuaj txog qhov chaw nres lawm', 'étape atteinte'], ['mus ntxiv', 'continuez'],
    ...ORD.slice(3).map(([h, f]) => ['ntawm lub voj voog, tawm ' + h, 'au rond-point, prenez la ' + f]),
    ...[1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9].map((k) => [String(k).replace('.', ',') + ' kilomet', String(k).replace('.', ',') + ' kilomètres']),
    ...[5.5, 6.5, 7.5, 8.5, 9.5, 10].map((k) => [String(k).replace('.', ',') + ' kilomet', String(k).replace('.', ',') + ' kilomètres']),
    // 11.8 : alertes et messages fixes dits pendant la conduite
    ...ALERTS.map(([h, f]) => [h, f]),
  ];
  /** Texte normalisé : minuscules, ponctuation retirée (sauf la virgule entre deux chiffres : « 1,5 »). */
  const norm = (s) => String(s || '').toLowerCase().replace(/(\d),(\d)/g, '$1§$2').replace(/[.,;:!?«»"“”()·–—-]/g, ' ').replace(/§/g, ',').replace(/\s+/g, ' ').trim();
  /** Découpe une phrase en morceaux enregistrés (le plus long d'abord) ; null si un bout manque. */
  function segment(text, keys) {
    const t = norm(text), K = keys.map(norm).filter(Boolean).sort((a, b) => b.length - a.length), out = [];
    let i = 0;
    while (i < t.length) {
      if (t[i] === ' ') { i += 1; continue; }
      const k = K.find((x) => t.startsWith(x, i) && (i + x.length === t.length || t[i + x.length] === ' '));
      if (!k) return null;
      out.push(k); i += k.length;
    }
    return out.length ? out : null;
  }
  const api = { DICT, PATTERNS, applyPatterns, PHRASES, ALERTS, segment, norm, hmnSay };
  root.HMN_SAY = hmnSay;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HmnExtra = api;
  root.I18N_PAT = applyPatterns;
  if (root.Translations && root.Translations.translations) { const d = root.Translations.translations.hmn = root.Translations.translations.hmn || {}; Object.keys(DICT).forEach((k) => { if (d[k] == null) d[k] = DICT[k]; }); }
  if (typeof window === 'undefined') return;

  /* --- stockage des enregistrements (IndexedDB « rfp-hmnvoice ») --- */
  let clips = {};                                                   // norm(texte) → Blob
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dbp = new Promise((res) => { try { const rq = indexedDB.open('rfp-hmnvoice', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('clips'); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch (e) { res(null); } });
  dbp.then((db) => { if (!db) return; const tx = db.transaction('clips'), os = tx.objectStore('clips'), rq = os.openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { clips[c.key] = c.value; c.continue(); } }; });
  const putClip = async (k, blob) => { clips[k] = blob; const db = await dbp; if (db) db.transaction('clips', 'readwrite').objectStore('clips').put(blob, k); };
  const delClip = async (k) => { delete clips[k]; const db = await dbp; if (db) db.transaction('clips', 'readwrite').objectStore('clips').delete(k); };

  /* 11.10 : lecture enchaînée sans trou (Web Audio) : silences du début et de la fin coupés, volume égalisé
     entre les morceaux, fondu de 8 ms — la phrase assemblée sonne comme une seule phrase. Repli : lecture simple. */
  let actx = null;
  const prepared = new WeakMap();
  function trimNorm(ctx, b) {
    const ch = b.getChannelData(0), n = ch.length, sr = b.sampleRate;
    let peak = 0; for (let i = 0; i < n; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
    if (peak < 1e-4) return b;                                         // silence complet : rien à régler
    const thr = Math.max(0.03 * peak, 0.004);
    let s = 0; while (s < n && Math.abs(ch[s]) < thr) s++;
    let e = n - 1; while (e > s && Math.abs(ch[e]) < thr) e--;
    s = Math.max(0, s - Math.round(0.03 * sr)); e = Math.min(n, e + Math.round(0.08 * sr));
    const len = Math.max(1, e - s), g = Math.min(4, 0.89 / peak), fade = Math.min(Math.round(0.008 * sr), len >> 2);
    const out = ctx.createBuffer(1, len, sr), o = out.getChannelData(0);
    for (let i = 0; i < len; i++) { let v = ch[s + i] * g; if (i < fade) v *= i / fade; else if (i > len - fade) v *= (len - i) / fade; o[i] = v; }
    return out;
  }
  async function prep(ctx, blob) {
    if (prepared.has(blob)) return prepared.get(blob);
    const buf = trimNorm(ctx, await ctx.decodeAudioData(await blob.arrayBuffer()));
    prepared.set(blob, buf); return buf;
  }
  async function playSeqWA(blobs) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('pas de Web Audio');
    actx = actx || new AC(); if (actx.state === 'suspended') await actx.resume();
    const bufs = await Promise.all(blobs.map((b) => prep(actx, b)));
    const gap = 0.07, total = bufs.reduce((a, b) => a + b.duration + gap, 0);
    try { const F = window.RF && window.RF.audioFocus; F && F.take && F.take(Math.round(total * 1000) + 900); } catch (e) { /* facultatif */ }
    let t = actx.currentTime + 0.06;
    bufs.forEach((b) => { const src = actx.createBufferSource(); src.buffer = b; src.connect(actx.destination); src.start(t); t += b.duration + gap; });
    await new Promise((ok) => setTimeout(ok, Math.round((t - actx.currentTime) * 1000) + 50));
    return true;
  }
  function playSeq(blobs) {
    return playSeqWA(blobs).catch(() => playSeqEl(blobs));
  }
  function playSeqEl(blobs) {
    return new Promise((done) => {
      const RF = window.RF, F = RF && RF.audioFocus;
      try { F && F.take && F.take(1500 * blobs.length + 800); } catch (e) { /* facultatif */ }
      let i = 0;
      const next = () => {
        if (i >= blobs.length) { done(true); return; }
        const u = URL.createObjectURL(blobs[i]); i += 1;
        const a = new Audio(u); a.onended = () => { URL.revokeObjectURL(u); next(); }; a.onerror = () => { URL.revokeObjectURL(u); next(); };
        a.play().catch(() => { URL.revokeObjectURL(u); next(); });
      };
      next();
    });
  }
  /** Morceaux enregistrés pour cette phrase hmong (ou null s'il en manque). Utilisé par la voix (i18n.js). */
  function recSeq(text) { const keys = Object.keys(clips); if (!keys.length) return null; const seg = segment(text, keys); return seg ? seg.map((k) => clips[k]) : null; }
  function boot() {
    const RF = window.RF, UI = window.UI; if (!RF || !UI) return;
    RF.hmnRecSeq = recSeq;
    RF.hmnRecPlay = (text) => { const s = recSeq(text); if (!s) return false; playSeq(s); RF.log && RF.log('voix', 'hmong enregistré : ' + text); return true; };
    RF.hmnRecCount = () => PHRASES.filter(([h]) => clips[norm(h)]).length;
    RF.hmnRecTotal = PHRASES.length;
    const { esc, toast } = UI, T = (x) => (RF.t ? RF.t(x) : x);
    let rec = null;
    async function record(k, btn) {
      if (rec) { rec.stop(); return; }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { toast(T('Micro refusé.'), 3000); return; }
      const chunks = [], mr = new MediaRecorder(stream); rec = mr;
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = async () => { stream.getTracks().forEach((t) => t.stop()); rec = null; btn.classList.remove('rec'); btn.textContent = '●';
        if (chunks.length) { await putClip(k, new Blob(chunks, { type: mr.mimeType || 'audio/webm' })); open(); } };
      btn.classList.add('rec'); btn.textContent = '■'; mr.start(); setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, 4000);
    }
    function open() {
      const n = RF.hmnRecCount();
      const fixes = (RF.hmnFixes && RF.hmnFixes()) || {};
      const rows = PHRASES.map(([h, f]) => { const k = norm(h), has = !!clips[k], fx = fixes[k];
        return `<div class="hv-row${has ? ' ok' : ''}"><div class="hv-t"><b>${esc(fx || h)}</b>${fx ? `<small class="hv-was">✏️ ${esc(h)}</small>` : ''}<small>${esc(f)}</small></div><button class="round hv-fix" data-k="${esc(k)}" data-h="${esc(fx || h)}" aria-label="Corriger">✏️</button><button class="round hv-rec" data-k="${esc(k)}" aria-label="Enregistrer">●</button>${has ? `<button class="round hv-play" data-k="${esc(k)}" aria-label="Écouter">▶</button><button class="round hv-del" data-k="${esc(k)}" aria-label="Effacer">✕</button>` : ''}</div>`; }).join('');
      const el = RF.showSheet(`<div class="hv"><div class="sheet-head"><h3>🎙️ Kaw suab Hmoob</h3><button class="round" id="hv-close" data-icon="close" aria-label="Fermer"></button></div>
        <p class="note">Nias ● thiab hais lus (4 vib nas this). Kaw ib zaug xwb: tom qab ntawd, lub app yuav siv koj lub suab los coj kev, tsis tas internet.<br><small>Appuyez sur ● et dites la phrase (4 s au plus). Une seule fois : ensuite le guidage parle hmong avec cette voix, sans Internet. Les premières lignes sont les plus utiles.</small></p>
        <p class="note"><b>${n} / ${PHRASES.length}</b></p>
        <div class="hv-share"><button class="btn small primary" id="hv-send">📤 Xa kuv lub suab · Envoyer cette voix</button><button class="btn small" id="hv-recv">📥 Txais suab · Recevoir une voix</button></div>
        <div class="hv-list">${rows}</div></div>`);
      const sh = el.querySelector('#hv-send'), rv = el.querySelector('#hv-recv');
      if (sh) sh.onclick = () => RF.hmnSendVoice && RF.hmnSendVoice();
      if (rv) rv.onclick = () => RF.hmnReceiveVoice && RF.hmnReceiveVoice();
      el.querySelectorAll('.hv-fix').forEach((b) => { b.onclick = () => RF.hmnEditFix && RF.hmnEditFix(b.dataset.k, b.dataset.h, open); });
      el.querySelector('#hv-close').onclick = () => RF.hideSheet();
      el.querySelectorAll('.hv-rec').forEach((b) => { b.onclick = () => record(b.dataset.k, b); });
      el.querySelectorAll('.hv-play').forEach((b) => { b.onclick = () => clips[b.dataset.k] && playSeq([clips[b.dataset.k]]); });
      el.querySelectorAll('.hv-del').forEach((b) => { b.onclick = async () => { await delClip(b.dataset.k); open(); }; });
    }
    RF.openHmnRecorder = open;
    RF.hmnPutClip = (text, blob) => putClip(norm(text), blob);            // tests
    // 11.8 : accès pour l'envoi / la réception de la voix (hmnshare118.js)
    RF.hmnClips = () => Object.assign({}, clips);
    RF.hmnPutKey = (k, blob) => putClip(k, blob);
    RF.hmnNorm = norm; RF.hmnPhrases = PHRASES;
    RF._hmnPrepDur = async (blob) => { const AC = window.AudioContext || window.webkitAudioContext; actx = actx || new AC(); return (await prep(actx, blob)).duration; };   // tests
    // bouton dans Réglages › Langue
    (function ui(n) {
      const sel = document.getElementById('s-lang');
      if (!sel) { if (n < 20) setTimeout(() => ui(n + 1), 1500); return; }
      if (document.getElementById('s-hmnrec')) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.id = 's-hmnrec'; b.style.margin = '6px 0';
      b.innerHTML = '<span data-i18n="🎙️ Voix hmong enregistrée (Kaw suab Hmoob)">🎙️ Voix hmong enregistrée (Kaw suab Hmoob)</span>';
      b.onclick = open; (sel.closest('label') || sel).after(b);
    })(0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 30)); else setTimeout(boot, 30);
})(typeof window !== 'undefined' ? window : globalThis);
