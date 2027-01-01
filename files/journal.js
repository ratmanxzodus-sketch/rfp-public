/* RoadFusion Pulse 12.5 — « Le journal RFP » et le récapitulatif du jour.
   • Édition tous les 2 jours : jusqu'à 20 infos, classées en rubriques : À la une, Faits divers, Près de chez vous, Sport (option).
     Importance : une info reprise par plusieurs journaux passe devant ; jamais une info déjà entendue dans la semaine.
     Seuls les vrais titres et la première phrase du résumé fournis par les journaux (flux RSS) sont lus : rien n'est inventé.
   • Agenda : jours fériés, changement d'heure, vacances scolaires (zone de la région, data.education.gouv.fr) ; votre agenda
     personnel si vous donnez son adresse iCal secrète (Google Agenda…) — gardée seulement sur ce téléphone.
   • Récapitulatif à la première ouverture du jour : date, météo, rendez-vous et anniversaires du jour (réglable).
   • Lu comme un conte : les faits du chemin attendent la fin du journal.
   12.5.1 — règles :
   • Agenda 100 % local : l'adresse iCal est seulement lue (téléchargement), jamais envoyée ailleurs ; rendez-vous et
     anniversaires sont lus par la voix du téléphone (option local), jamais par une voix IA ni une traduction en ligne.
   • Météo Open-Meteo (sans clé, ≈ 2 Ko) : temps du jour, tendance pour demain, alertes pluie / gel / chaleur.
   • Position : GPS si connue, sinon Janville ; vacances zone B (Orléans-Tours).
   • Journal lu par la voix du téléphone (0 Mo) ; pack audio national en option (≈ 1 Mo tous les 2 jours).
   • Économiseur de données actif : aucune relance réseau, seulement ce qui est déjà sur le téléphone.
   12.5.2 :
   • Vacances scolaires des 3 zones (A, B, C) : Paris est en zone C, Orléans-Tours (Eure-et-Loir, Loiret) en zone B.
   • « Dans le monde » : titres du New York Times traduits en français (Google Traduction, un seul appel, titres publics
     seulement) ; sans traduction, rien n'est lu.
   • Flash radio (option, comme « OK Google, les infos ») : dernier journal radio en podcast (vraie voix de journaliste),
     écouté en direct, ≈ 1 Mo par minute, Wi-Fi seulement sauf accord. */
(function (root) {
  'use strict';
  const RF = window.RF, { store } = UI;
  const DAY = 86400e3, ED_MS = 2 * DAY, MAX = 20;
  const STYLE = 'Présentatrice de journal radio : voix claire, posée et chaleureuse, rythme naturel, courte pause entre les infos, français de France.';
  const FD = /\b(accident|collision|incendie|feu|gendarme|gendarmerie|police|polici|drame|mort|meurtr|tu[ée]e?s?|bless[ée]|interpell|vol[ée]?s?\b|cambriol|agress|disparu|noyad|enqu[êe]te|proc[èe]s|condamn|explosion|fusillade|braquage|alerte)/i;
  const STOP = new Set('alors avant avec dans depuis elle elles entre être leur leurs mais même notre nous pour plus pourquoi quand sans selon sera sont sous tout tous très une vers votre vous cette ces ceux après encore contre comme deux trois aussi lors fait faire face'.split(' '));
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const ZONE_EX = { A: 'Lyon, Bordeaux', B: 'Orléans-Tours, Lille', C: 'Paris, Toulouse' };
  const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

  /* ---------------- partie pure (testée) ---------------- */
  const ymd = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const frDate = (d, withDay) => (withDay ? DAYS[d.getDay()] + ' ' : '') + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + MONTHS[d.getMonth()];
  /** Dimanche de Pâques (algorithme de Meeus/Jones/Butcher). */
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da);
  }
  const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  /** Jours fériés en France métropolitaine. */
  function holidays(y) {
    const e = easter(y);
    return [[new Date(y, 0, 1), 'Jour de l’an'], [plus(e, 1), 'Lundi de Pâques'], [new Date(y, 4, 1), 'Fête du Travail'], [new Date(y, 4, 8), 'Victoire 1945'],
      [plus(e, 39), 'Ascension'], [plus(e, 50), 'Lundi de Pentecôte'], [new Date(y, 6, 14), 'Fête nationale'], [new Date(y, 7, 15), 'Assomption'],
      [new Date(y, 10, 1), 'Toussaint'], [new Date(y, 10, 11), 'Armistice 1918'], [new Date(y, 11, 25), 'Noël']].map(([d, t]) => ({ d, t: t + ' (jour férié)' }));
  }
  /** Changements d'heure : derniers dimanches de mars et d'octobre. */
  function dst(y) {
    const last = (m) => { const d = new Date(y, m + 1, 0); return plus(d, -d.getDay()); };
    return [{ d: last(2), t: 'Passage à l’heure d’été : on avance d’une heure' }, { d: last(9), t: 'Passage à l’heure d’hiver : on recule d’une heure' }];
  }
  /** Lit un agenda iCal : événements (titre, début, journée entière, annuel). */
  function parseICS(text) {
    const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/), out = [];
    let ev = null;
    const dateOf = (v) => {
      const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/.exec(v); if (!m) return null;
      if (!m[4]) return { d: new Date(+m[1], +m[2] - 1, +m[3]), allDay: true };
      return { d: m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]), allDay: false };
    };
    for (const l of lines) {
      if (l === 'BEGIN:VEVENT') ev = {};
      else if (l === 'END:VEVENT') { if (ev && ev.start && ev.title) out.push(ev); ev = null; }
      else if (ev) {
        const i = l.indexOf(':'); if (i < 0) continue;
        const k = l.slice(0, i).split(';')[0].toUpperCase(), v = l.slice(i + 1);
        if (k === 'SUMMARY') ev.title = v.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').trim();
        else if (k === 'DTSTART') { const r = dateOf(v); if (r) { ev.start = r.d; ev.allDay = r.allDay; } }
        else if (k === 'RRULE') ev.yearly = /FREQ=YEARLY/i.test(v);
        else if (k === 'STATUS' && /CANCELLED/i.test(v)) ev.title = '';
      }
    }
    return out;
  }
  /** Événements d'un jour donné (les annuels reviennent chaque année : anniversaires). */
  function eventsOn(events, day) {
    return events.filter((e) => (e.yearly ? e.start.getMonth() === day.getMonth() && e.start.getDate() === day.getDate() : ymd(e.start) === ymd(day)))
      .sort((a, b) => (a.allDay ? 0 : a.start.getHours() * 60 + a.start.getMinutes()) - (b.allDay ? 0 : b.start.getHours() * 60 + b.start.getMinutes()));
  }
  const hhmm = (d) => d.getHours() + ' h' + (d.getMinutes() ? ' ' + String(d.getMinutes()).padStart(2, '0') : '');
  function sayEvent(e) {
    if (/anniv/i.test(e.title)) return 'C’est ' + e.title.replace(/^\s*anniv\w*\s*(de|d['’])?\s*/i, 'l’anniversaire de ').replace(/^l’anniversaire de\s*$/, 'un anniversaire') + '.';
    return (e.allDay ? '' : 'À ' + hhmm(e.start) + ' : ') + e.title + '.';
  }
  const words = (t) => new Set(String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !STOP.has(w)));
  /** Choisit l'édition : infos non entendues, regroupées quand plusieurs journaux parlent du même sujet. */
  function pick(articles, seen, now, opts) {
    const o = Object.assign({ sport: false, max: MAX }, opts);
    const fresh = articles.filter((a) => a.title && !(now - ((seen || {})[a.id] || 0) < 7 * DAY) && now - (a.date || now) < 4 * DAY && (o.sport || a.cat !== 'sport'));
    const clusters = [];
    for (const a of fresh) {
      const w = words(a.title); let c = null;
      for (const k of clusters) { let n = 0; for (const x of w) if (k.w.has(x)) n++; if (n >= 2) { c = k; break; } }
      if (c) { c.items.push(a); c.srcs.add(a.src || a.source); } else clusters.push({ w, items: [a], srcs: new Set([a.src || a.source]) });
    }
    const d0 = new Date(now); d0.setHours(0, 0, 0, 0); const today0 = d0.getTime();
    clusters.forEach((k) => {
      k.lead = k.items.slice().sort((x, y) => (y.summary ? 1 : 0) - (x.summary ? 1 : 0) || (y.date || 0) - (x.date || 0))[0];
      const newest = Math.max.apply(null, k.items.map((x) => x.date || 0));
      // 12.5.5 : les infos du jour d'abord ; celles de la veille pas encore écoutées ensuite
      k.score = k.srcs.size * 10 + k.items.length + (newest >= today0 ? 30 : newest >= today0 - DAY ? 8 : 0) + Math.max(0, 4 - (now - (newest || now)) / DAY);
    });
    clusters.sort((a, b) => b.score - a.score);
    const rub = { une: [], monde: [], fd: [], local: [], sport: [] }, cap = { une: 8, monde: 3, fd: 5, local: 5, sport: 2 };
    for (const k of clusters) {
      const a = k.lead;
      if (a.lang === 'en' && !a.translated) continue;                                   // jamais un titre anglais lu par la voix française
      const r = a.cat === 'sport' ? 'sport' : a.cat === 'monde' ? 'monde' : FD.test(a.title) ? 'fd' : a.cat === 'local' ? 'local' : 'une';
      if (rub[r].length < cap[r]) rub[r].push(Object.assign({ also: k.items.map((x) => x.id) }, a));
    }
    let n = 0; for (const r of ['une', 'monde', 'fd', 'local', 'sport']) { rub[r] = rub[r].slice(0, Math.max(0, o.max - n)); n += rub[r].length; }
    return rub;
  }
  /* 12.5.5 : « À retenir » : grève, manifestation, perturbation de transport, alerte météo… concernant le secteur ou tout
     le pays ; gardé et rappelé jusqu'à la fin de l'événement (date trouvée dans le texte, sinon 2 jours). */
  const IMPORTANT = /\b(gr[èe]ves?|mouvement social|pr[ée]avis|manifestations?|mobilisation|perturbations?|trafic (tr[èe]s )?perturb|bloqu|fermetures?|coupures?|vigilance (orange|rouge)|alerte (m[ée]t[ée]o|crue|canicule|neige|orages?)|[ée]vacu|confinement)\b/i;
  const NATIONAL = /\b(national|nationale|toute la france|interprofessionnelle|sncf|ratp|air france|a[ée]roports?|routiers|raffineries|carburants?|ter|tgv|rer|transports? en commun|m[ée]t[ée]o-france)\b/i;
  const WD = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  /** Date de fin de l'événement : « samedi », « demain », « 19 décembre », « jusqu'au 22 janvier »… (au plus 10 jours). */
  function eventUntil(text, pub) {
    const t = String(text).toLowerCase(), base = new Date(pub || Date.now()); base.setHours(0, 0, 0, 0);
    let end = null;
    const take = (d) => { if (d && d >= base && (d - base) <= 10 * DAY && (!end || d > end)) end = d; };
    const re = /\b(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)\b/g; let m;
    const MO = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
    while ((m = re.exec(t))) {
      const mo = MO.indexOf(m[2].normalize('NFD').replace(/[̀-ͯ]/g, ''));
      let d = new Date(base.getFullYear(), mo, +m[1]); if (d < plus(base, -30)) d = new Date(base.getFullYear() + 1, mo, +m[1]);
      take(d);
    }
    // une date écrite (« vendredi 18 décembre ») l'emporte sur les jours de la semaine seuls
    if (!end) {
      if (/\bdemain\b/.test(t)) take(plus(base, 1));
      if (/\b(aujourd['’]hui|ce soir|ce matin)\b/.test(t)) take(base);
      if (/\bce week-?end\b/.test(t)) take(plus(base, (7 - base.getDay()) % 7));
      WD.forEach((w, i) => { if (new RegExp('\\b' + w + '\\b').test(t)) take(plus(base, (i - base.getDay() + 7) % 7)); });
    }
    const e = end || plus(base, 2);
    return new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59).getTime();
  }
  /** Événements importants à garder : secteur (région, ville où l'on est) ou portée nationale. */
  function important(arts, places, now) {
    const pl = (places || []).map((p) => String(p).toLowerCase()).filter((p) => p.length > 2);
    const out = [];
    for (const a of arts) {
      if (a.lang === 'en' || !a.title) continue;
      const txt = a.title + ' ' + (a.summary || '');
      if (!IMPORTANT.test(txt)) continue;
      const low = txt.toLowerCase(), here = pl.some((p) => low.includes(p)) || a.cat === 'local' && pl.some((p) => String(a.town || '').toLowerCase().includes(p));
      if (!here && !NATIONAL.test(txt)) continue;
      const until = eventUntil(txt, a.date || now);
      if (until < now) continue;
      out.push({ id: a.id, title: a.title, summary: a.summary || '', until });
    }
    return dedupe(out);
  }
  /** 12.5.6 : même information reprise par plusieurs journaux (ou plusieurs fois) : une seule fois.
   *  strict : seulement les titres presque identiques (dossier du robot) ; sinon : 3 mots importants en commun,
   *  ou 2 quand le titre est court. */
  function sameNews(a, b, strict) {
    const x = words(a.title), y = words(b.title);
    if (!x.size || !y.size) return String(a.title).trim().toLowerCase() === String(b.title).trim().toLowerCase();
    // des nombres différents (ligne 7 / ligne 13, 19 / 23 décembre) : deux informations différentes
    const dg = (t) => (String(t).replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '').match(/\d+/g) || []).join(' ');
    if (dg(a.title) && dg(b.title) && dg(a.title) !== dg(b.title)) return false;
    let n = 0; for (const w of x) if (y.has(w)) n++;
    return strict ? n / (x.size + y.size - n) >= 0.75 : n >= 3 || (n >= 2 && n >= 0.6 * Math.min(x.size, y.size));
  }
  function dedupe(arts, strict) { const out = []; for (const a of arts || []) if (!out.some((b) => sameNews(a, b, strict))) out.push(a); return out; }
  /** 12.5.6 : grève, manifestation… annoncée aujourd'hui ou demain là où l'on va (au plus une, la plus proche). */
  function tripAlert(arts, dest, now) {
    const places = String(dest || '').split(/[,·]/).map((x) => x.replace(/\d+/g, '').trim()).filter((x) => x.length > 2 && !/^(france|fr)$/i.test(x));
    if (!places.length) return null;
    const pl = places.map((p) => p.toLowerCase());
    // seulement ce qui gêne un trajet : manifestation, blocage, grève des transports, route, météo
    const TRAVEL = /manifest|mobilisation|blocage|bloqu|barrage|cortège|grève (?:\w+ ){0,4}(?:sncf|ratp|rer|métro|metro|ter|tgv|train|bus|tram|transports?|routiers|taxis|aéroport|aiguilleurs|péage)|(?:sncf|ratp|rer|métro|transports?|trafic)\b.{0,40}grève|route (?:fermée|coupée)|autoroute|périphérique|circulation|bouchon|neige|verglas|vigilance (?:orange|rouge)|inondation/i;
    const WHEN = /aujourd|demain|ce soir|ce matin|week-?end|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\b\d{1,2}(?:er)? (?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)/i;   // un rendez-vous daté, pas un bilan
    const hits = important(arts, places, now).filter((p) => p.until - now < 40 * 3600e3 && TRAVEL.test(p.title + ' ' + p.summary) && WHEN.test(p.title + ' ' + p.summary) && pl.some((x) => (p.title + ' ' + p.summary).toLowerCase().includes(x)));
    if (!hits.length) return null;
    const h = hits.sort((a, b) => a.until - b.until)[0], where = places.find((x) => (h.title + ' ' + h.summary).toLowerCase().includes(x.toLowerCase()));
    return { id: h.id, title: h.title, where, text: 'À savoir pour ce trajet vers ' + where + ' : ' + h.title.replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '').replace(/[.!?…]+$/, '') + '.' };
  }
  const oneSentence = (s) => { const t = (String(s || '').match(/^[\s\S]*?[.!?](\s|$)/) || [s || ''])[0].trim(); return t.length > 20 && t.length < 240 ? t : ''; };
  /** Texte de l'édition, rubrique par rubrique (sans nommer les journaux). */
  function script(ed, day) {
    const p = ['Votre journal RFP du ' + frDate(day, true) + '.'];
    const sec = (title, list) => { if (!list.length) return; p.push(title); list.forEach((a) => p.push(a.title.replace(/[.!?…]+$/, '') + '. ' + oneSentence(a.summary))); };
    if (ed.pins && ed.pins.length) { p.push('À retenir.'); ed.pins.forEach((a) => p.push(a.title.replace(/[.!?…]+$/, '') + '. ' + oneSentence(a.summary))); }
    sec('À la une.', ed.une); sec('Dans le monde, vu par la presse américaine.', ed.monde || []); sec('Faits divers.', ed.fd); sec('Près de chez vous.', ed.local); sec('Sport.', ed.sport);
    if (ed.agenda && ed.agenda.length) { p.push('À venir.'); ed.agenda.forEach((x) => p.push(x)); }
    p.push('C’était votre journal. Bonne route !');
    return p.map((x) => x.trim()).filter(Boolean);
  }
  /** Dates importantes des 14 prochains jours (fériés, changement d'heure, vacances). */
  function upcoming(now, vac) {
    const today = new Date(now), end = plus(today, 14), out = [];
    const y = today.getFullYear();
    holidays(y).concat(holidays(y + 1), dst(y), dst(y + 1)).forEach((h) => { if (h.d >= plus(today, 1) && h.d <= end) out.push({ d: h.d, t: h.t }); });
    // vacances : une ligne par date, avec les zones concernées (A, B, C ; Paris = C, Orléans-Tours = B)
    const zl = (zs) => { const z = Array.from(new Set(zs)).sort(); return !z.length || z.join('') === 'ABC' ? '' : z.length === 1 ? ', zone ' + z[0] + (ZONE_EX[z[0]] ? ' (' + ZONE_EX[z[0]] + ')' : '') : ', zones ' + z.slice(0, -1).join(', ') + ' et ' + z[z.length - 1]; };
    const by = {};
    (vac || []).forEach((v) => {
      const s = new Date(v.start), e = new Date(v.end), z = v.zone || '';
      if (s >= plus(today, 1) && s <= end) (by['d' + ymd(s) + v.desc] = by['d' + ymd(s) + v.desc] || { d: s, t: 'Début des ' + v.desc.toLowerCase(), z: [] }).z.push(z);
      if (e >= today && e <= end) (by['f' + ymd(e) + v.desc] = by['f' + ymd(e) + v.desc] || { d: e, t: 'Fin des ' + v.desc.toLowerCase(), z: [] }).z.push(z);
    });
    Object.values(by).forEach((x) => out.push({ d: x.d, t: x.t + zl(x.z.filter(Boolean)) }));
    return out.sort((a, b) => a.d - b.d).map((x) => 'Le ' + frDate(x.d, true) + ' : ' + x.t + '.');
  }

  const WMO = { 0: 'ciel dégagé', 1: 'plutôt dégagé', 2: 'partiellement nuageux', 3: 'couvert', 45: 'brouillard', 48: 'brouillard givrant',
    51: 'bruine', 53: 'bruine', 55: 'bruine forte', 56: 'bruine verglaçante', 57: 'bruine verglaçante', 61: 'pluie faible', 63: 'pluie', 65: 'forte pluie',
    66: 'pluie verglaçante', 67: 'pluie verglaçante', 71: 'neige faible', 73: 'neige', 75: 'forte neige', 77: 'grésil', 80: 'averses', 81: 'averses', 82: 'fortes averses',
    85: 'averses de neige', 86: 'averses de neige', 95: 'orage', 96: 'orage avec grêle', 99: 'orage avec grêle' };
  /** Météo du jour à partir d'une réponse Open-Meteo (daily) : phrase, tendance, alertes. */
  function weatherOf(j) {
    const d = j && j.daily; if (!d || !d.temperature_2m_max || d.temperature_2m_max.length < 1) return null;
    const tmax = Math.round(d.temperature_2m_max[0]), tmin = Math.round(d.temperature_2m_min[0]), code = +d.weather_code[0];
    const pp = +(d.precipitation_probability_max || [])[0] || 0, rain = +(d.precipitation_sum || [])[0] || 0;
    const now = j.current && typeof j.current.temperature_2m === 'number' ? Math.round(j.current.temperature_2m) : null;
    const alerts = [];
    if (pp >= 60 || rain >= 5 || [61, 63, 65, 80, 81, 82, 95, 96, 99].includes(code)) alerts.push('pluie');
    if (tmin <= 0 || [56, 57, 66, 67, 48].includes(code)) alerts.push('gel');
    if (tmax >= 32) alerts.push('chaleur');
    let trend = '';
    if (d.temperature_2m_max.length > 1) { const dt = Math.round(d.temperature_2m_max[1]) - tmax; trend = dt >= 3 ? 'plus doux demain' : dt <= -3 ? 'plus frais demain' : 'températures stables demain'; }
    const ALERT = { pluie: 'prends un parapluie, chaussée mouillée', gel: 'risque de gel, attention au verglas', chaleur: 'forte chaleur, pense à boire' };
    const say = 'Météo : ' + (WMO[code] || 'temps variable') + (now !== null ? ', ' + now + ' degrés en ce moment' : '') + ', de ' + tmin + ' à ' + tmax + ' degrés' + (trend ? ', ' + trend : '') + '.' +
      (alerts.length ? ' Attention : ' + alerts.map((a) => ALERT[a]).join(' ; ') + '.' : '');
    return { tmin, tmax, now, code, label: WMO[code] || '', trend, alerts, say };
  }
  /** Texte du récapitulatif (tutoiement) : météo, rendez-vous, anniversaires, 2 infos clés, dates importantes. */
  function recapLines(o) {
    const d = o.day, p = ['Bonjour, voici ton récap du ' + frDate(d, true) + '.'];
    if (o.weather) p.push(o.weather.say);
    const td = eventsOn(o.events || [], d), tm = eventsOn(o.events || [], plus(d, 1));
    const bday = td.filter((e) => /anniv/i.test(e.title)), rdv = td.filter((e) => !/anniv/i.test(e.title));
    if (o.hasAgenda) {
      p.push(rdv.length ? 'Tu as ' + rdv.length + ' rendez-vous aujourd’hui.' : 'Pas de rendez-vous aujourd’hui.');
      rdv.slice(0, 6).forEach((e) => p.push(sayEvent(e)));
      if (bday.length) { p.push(bday.length === 1 ? 'Un anniversaire :' : bday.length + ' anniversaires :'); bday.forEach((e) => p.push(sayEvent(e))); }
      if (tm.length) p.push('Demain : ' + tm.slice(0, 3).map((e) => sayEvent(e).replace(/\.$/, '')).join(' ; ') + '.');
    }
    (o.pins || []).slice(0, 2).forEach((a, i) => p.push((i ? '' : 'À retenir : ') + a.title.replace(/[.!?…]+$/, '') + '.'));
    if ((o.news || []).length) { p.push((o.news.length === 1 ? 'Une info clé : ' : o.news.length + ' infos clés : ')); o.news.forEach((a) => p.push(a.title.replace(/[.!?…]+$/, '') + '.')); }
    holidays(d.getFullYear()).forEach((h) => { if (ymd(h.d) === ymd(d)) p.push('Aujourd’hui : ' + h.t + '.'); });
    const soon = upcoming(d.getTime(), o.vac || []).slice(0, 2);
    if (soon.length) p.push('À venir : ' + soon.map((x) => x.replace(/^Le /, 'le ').replace(/\.$/, '')).join(' ; ') + '.');
    p.push('Bonne journée !');
    return p;
  }

  /* ---------------- partie téléphone ---------------- */
  const cfg = () => ({ ics: (store.get('journal.ics', '') || '').split(/\s+/).filter((u) => /^https:\/\//.test(u)), sport: !!store.get('journal.sport', false),
    recap: store.get('journal.recap', true) !== false, pack: !!store.get('journal.pack', false) });
  const saveData = () => !!(navigator.connection && navigator.connection.saveData);
  const canNet = () => navigator.onLine !== false && !saveData();
  const meter = (k, n) => { if (root.RFP_meter) root.RFP_meter(k, n); };
  /** Téléchargement simple (GET, sans corps, sans cookie) : rien de personnel n'est jamais envoyé. */
  async function get(url, ms, kind) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 12000);
    try { const r = await fetch(url, { signal: ctl.signal, cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status); const x = await r.text(); meter(kind || 'journal', x.length); return x; } finally { clearTimeout(t); }
  }
  /** Où l'on est : GPS si connu, sinon la maison (Janville). */
  const here = () => (RF.S && RF.S.me && isFinite(RF.S.me.lat) ? RF.S.me : store.get('journal.home', null) || { lat: 48.2006, lon: 1.8811 });
  /** Météo du jour (Open-Meteo, sans clé, ≈ 2 Ko), gardée 3 h ; nouvelle requête si l'on a bougé de plus de 20 km. */
  async function weather() {
    const c = store.get('journal.wx', null), p = here();
    const near = c && Math.abs(c.lat - p.lat) < 0.2 && Math.abs(c.lon - p.lon) < 0.3;
    if (c && near && Date.now() - c.at < 3 * 3600e3) return weatherOf(c.j);
    if (!canNet()) return c ? weatherOf(c.j) : null;
    try {
      const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(2) + '&longitude=' + p.lon.toFixed(2) +
        '&current=temperature_2m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&forecast_days=2&timezone=auto';
      const j = JSON.parse(await get(u, 10000, 'météo'));
      store.set('journal.wx', { at: Date.now(), lat: p.lat, lon: p.lon, j: { current: j.current, daily: j.daily } });
      return weatherOf(j);
    } catch (e) { return c ? weatherOf(c.j) : null; }
  }
  /** Épingles « À retenir » : gardées d'une édition à l'autre jusqu'à la fin de l'événement. */
  function pins(arts, now) {
    const places = (store.get('journal.region', 'Eure-et-Loir, Loiret, Paris') || '').split(',').concat(store.get('news.towns', []) || []).map((x) => x.trim()).concat(['Île-de-France', 'Centre-Val de Loire', 'Orléans', 'Chartres']);
    const kept = (store.get('journal.pins', []) || []).filter((p) => p.until >= now);
    const ids = new Set(kept.map((p) => p.id));
    important(arts, places, now).forEach((p) => { if (!ids.has(p.id)) { kept.push(p); ids.add(p.id); } });
    // un même événement repris par plusieurs journaux : une seule épingle
    const out = [];
    kept.sort((a, b) => a.until - b.until).forEach((p) => { const w = words(p.title); if (!out.some((q) => { let n = 0; for (const x of words(q.title)) if (w.has(x)) n++; return n >= 2; })) out.push(p); });
    store.set('journal.pins', out.slice(0, 6));
    return out.slice(0, 4);
  }
  /** Votre agenda : relu au plus toutes les 3 heures, gardé sur le téléphone. */
  async function myEvents() {
    const c = store.get('journal.icsCache', null), list = cfg().ics;
    if (!list.length) return [];
    const cached = () => (c && c.n === list.join(' ') ? c.ev.map((e) => Object.assign({}, e, { start: new Date(e.start) })) : []);
    if (c && Date.now() - c.at < 6 * 3600e3 && c.n === list.join(' ')) return cached();
    if (!canNet()) return cached();
    const ev = [];
    for (const u of list) { try { ev.push(...parseICS(await get(u, 15000, 'agenda'))); } catch (e) { RF.log && RF.log('journal', 'agenda illisible'); } }
    if (!ev.length && c) return cached();
    const horizon = Date.now() - 2 * DAY, keep = ev.filter((e) => e.yearly || e.start.getTime() > horizon).slice(0, 800);
    store.set('journal.icsCache', { at: Date.now(), n: list.join(' '), ev: keep });
    return keep;
  }
  /** Vacances scolaires des zones A, B et C (calendrier officiel, data.education.gouv.fr), relues une fois par semaine. */
  async function vacations() {
    const c = store.get('journal.vac', null);
    if (c && Date.now() - c.at < 7 * DAY && c.v === 3) return c.list;
    if (!canNet()) return c ? c.list : [];
    try {
      const today = new Date().toISOString().slice(0, 10);
      const u = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?where=' +
        encodeURIComponent('(zones="Zone A" or zones="Zone B" or zones="Zone C") and end_date>="' + today + '"') + '&order_by=start_date&limit=100';
      const j = JSON.parse(await get(u, 12000, 'vacances'));
      const seen = new Set(), list = [];
      (j.results || []).forEach((r) => {
        const zone = String(r.zones || '').replace(/^Zone\s*/i, '').trim(), k = zone + r.description + String(r.start_date).slice(0, 10);
        if (!seen.has(k) && r.population !== 'Enseignants' && /^[ABC]$/.test(zone)) { seen.add(k); list.push({ desc: r.description, start: r.start_date, end: r.end_date, zone }); }
      });
      store.set('journal.vac', { at: Date.now(), v: 3, list });
      return list;
    } catch (e) { return c ? c.list : []; }
  }
  /** Traduit en français les titres anglais (New York Times) : un seul appel, titres publics seulement ; gardé 2 jours. */
  async function translateEn(arts) {
    const en = arts.filter((a) => a.lang === 'en').sort((x, y) => (y.date || 0) - (x.date || 0)).slice(0, 8);
    if (!en.length) return;
    const memo = store.get('journal.tr', {}) || {}, now = Date.now();
    Object.keys(memo).forEach((k) => { if (now - memo[k].t > 3 * DAY) delete memo[k]; });
    const todo = en.filter((a) => !memo[a.id]);
    if (todo.length && canNet()) {
      try {
        const q = todo.map((a) => a.title.replace(/\n/g, ' ')).join('\n');
        const r = JSON.parse(await get('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=fr&dt=t&q=' + encodeURIComponent(q.slice(0, 4000)), 10000, 'traduction'));
        const outs = ((r && r[0]) || []).map((x) => (x && x[0]) || '').join('').split('\n').map((x) => x.trim());
        if (outs.length === todo.length) todo.forEach((a, i) => { if (outs[i]) memo[a.id] = { fr: outs[i], t: now }; });
      } catch (e) { /* sans traduction, ces titres ne sont pas lus */ }
      store.set('journal.tr', memo);
    }
    en.forEach((a) => { if (memo[a.id]) { a.title = memo[a.id].fr; a.summary = ''; a.translated = true; } });
  }
  /** Flash radio (option) : dernier journal en podcast, s'il date de moins de 36 h. */
  const RADIOS = {
    inter: { name: 'le journal de France Inter', url: 'https://radiofrance-podcast.net/podcast09/rss_12495.xml' },
    culture: { name: 'le journal de France Culture', url: 'https://radiofrance-podcast.net/podcast09/rss_10057.xml' },
  };
  function lastEpisode(xml) {
    const it = (String(xml).match(/<item[\s\S]*?<\/item>/i) || [''])[0];
    const enc = /<enclosure[^>]*url="([^"]+)"[^>]*>/i.exec(it), len = /<enclosure[^>]*length="(\d+)"/i.exec(it), d = /<pubDate>([^<]+)<\/pubDate>/i.exec(it);
    const t = /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(it);
    if (!enc || !/^https:\/\//.test(enc[1])) return null;
    return { url: enc[1].replace(/&amp;/g, '&'), bytes: len ? +len[1] : 0, date: d ? Date.parse(d[1]) : 0, title: t ? t[1].trim() : '' };
  }
  function radioNetOk() {
    if (!canNet()) return false;
    const c = navigator.connection || {};
    return c.type === 'wifi' || c.type === 'ethernet' || !!store.get('journal.radioCell', false);
  }
  async function radio() {
    const id = store.get('journal.radio', ''), R = RADIOS[id];
    if (!R || !radioNetOk()) return null;
    try {
      const ep = lastEpisode(await get(R.url, 10000, 'radio (liste)'));
      if (!ep || Date.now() - ep.date > 36 * 3600e3) return null;
      meter('radio (écoute)', ep.bytes || 0);
      return Object.assign({ name: R.name }, ep);
    } catch (e) { return null; }
  }

  async function build(force) {
    const old = store.get('journal.ed', null), now = Date.now();
    const sameDay = old && new Date(old.at).toDateString() === new Date(now).toDateString();
    if (!force && old && sameDay && old.at >= (store.get('news.lastRun', 0) || 0) && old.items > 0) return old;   // 12.5.5 : édition du jour
    if (RF.newsUpdate && canNet()) await RF.newsUpdate(false).catch(() => null);
    const arts = (RF.newsArticles ? RF.newsArticles() : []).map((a) => Object.assign({}, a)), seen = RF.newsSeen ? RF.newsSeen() : {};
    await translateEn(arts);
    const ed = pick(arts, seen, now, { sport: cfg().sport });
    ed.pins = pins(arts, now);
    const pinIds = new Set(ed.pins.map((x) => x.id));
    ['une', 'monde', 'fd', 'local', 'sport'].forEach((r) => { ed[r] = ed[r].filter((a) => !pinIds.has(a.id)); });
    ed.agenda = upcoming(now, await vacations());
    const keep = (l) => l.map((a) => ({ id: a.id, also: a.also, title: a.title, summary: a.summary, source: a.source, cat: a.cat }));
    const saved = { at: now, pins: ed.pins, une: keep(ed.une), monde: keep(ed.monde), fd: keep(ed.fd), local: keep(ed.local), sport: keep(ed.sport), agenda: ed.agenda, items: ed.une.length + ed.monde.length + ed.fd.length + ed.local.length + ed.sport.length };
    store.set('journal.ed', saved);
    return saved;
  }
  /** Pack audio national (option) : préparé tous les 2 jours dans le dépôt de mise à jour, ≈ 1 Mo, gardé sur le téléphone. */
  async function packAudio() {
    if (!cfg().pack || !RF.otaGet || !root.BigStore) return null;
    const c = await root.BigStore.get('jr:pack').catch(() => null);
    if (c && Date.now() - c.at < 2 * DAY) return c;
    const pk = RF.contesPack, ok = pk ? pk.netOk() : canNet();   // même accord réseau que le pack des contes (Wi-Fi seul ou aussi 4G/5G)
    if (!ok || !canNet()) return c && Date.now() - c.at < 4 * DAY ? c : null;
    try {
      const r = await RF.otaGet('journal-pack/journal.json', Date.now()); if (!r.ok) return null;
      const m = await r.json(); if (!m.file || Date.now() - Date.parse(m.at) > 3 * DAY) return null;
      if (c && c.version === m.version) { c.at = Date.now(); await root.BigStore.set('jr:pack', c); return c; }
      const a = await RF.otaGet('journal-pack/' + m.file, m.version); if (!a.ok) return null;
      const blob = await a.blob(); meter('journal audio', blob.size || 0);
      const v = { at: Date.now(), version: m.version, secs: m.secs, items: m.items || [], blob };
      await root.BigStore.set('jr:pack', v);
      return v;
    } catch (e) { return c && Date.now() - c.at < 4 * DAY ? c : null; }
  }
  /** Lit le journal (comme un conte : les faits du chemin attendent). Voix du téléphone par défaut : 0 Mo. */
  async function play() {
    const rd = await radio();
    if (rd && RF.playBlobs) {
      if (RF.stopNarration) RF.stopNarration();
      RF.narrate('Voici ' + rd.name + '.', { local: true });
      RF.playBlobs(1, () => rd.url, { conte: true });
      return { ok: true, items: 0, min: rd.bytes ? Math.max(1, Math.round(rd.bytes / 1e6)) : 10, radio: rd.name };
    }
    const pk = await packAudio();
    if (pk && pk.blob && RF.playBlobs) {
      if (RF.stopNarration) RF.stopNarration();
      RF.playBlobs(1, () => pk.blob, { conte: true });
      if (RF.newsPresent && root.News) RF.newsPresent(pk.items.map((x) => ({ id: root.News.keyOf(x) })));
      return { ok: true, items: pk.items.length, min: Math.max(1, Math.round((pk.secs || 240) / 60)), pack: true };
    }
    const ed = await build(false);
    if (!ed.items && !(ed.agenda || []).length) return { ok: false, reason: 'vide' };
    const lines = script(ed, new Date());
    if (RF.stopNarration) RF.stopNarration();
    const ok = RF.narrateCast ? RF.narrateCast(lines.map((t) => ({ text: t, vo: { slot: 0, style: STYLE } })), { conte: true, local: true, key: 'journal:' + ed.at }) : lines.every((t) => RF.narrate(t, { local: true }));
    if (ok && RF.newsPresent) RF.newsPresent([].concat(ed.une, ed.monde || [], ed.fd, ed.local, ed.sport).reduce((a, x) => a.concat((x.also || [x.id]).map((id) => ({ id }))), []));
    const words = lines.join(' ').split(/\s+/).length;
    return { ok: !!ok, items: ed.items, min: Math.max(1, Math.round(words / 150)) };
  }

  /** Récapitulatif : tout est calculé sur le téléphone ; agenda lu par la voix du téléphone, sans rien envoyer. */
  async function recapText() {
    const d = new Date(), c = cfg();
    const [ev, wx, vac] = await Promise.all([myEvents().catch(() => []), weather().catch(() => null), vacations().catch(() => [])]);
    const arts = RF.newsArticles ? RF.newsArticles() : [], seen = RF.newsSeen ? RF.newsSeen() : {};
    const top = pick(arts, seen, Date.now(), { sport: c.sport }), news = top.une.concat(top.local).slice(0, 2);
    const pn = pins(arts, Date.now());
    const lines = recapLines({ day: d, weather: wx, events: ev, hasAgenda: c.ics.length > 0, news: news.filter((a) => !pn.some((p) => p.id === a.id)), pins: pn, vac });
    // 12.6.0 : prochain train (et bus scolaire) avant les actualités ; rien hors période scolaire pour le bus (la fiche le sait)
    let tr = []; try { tr = RF.transportsRecap ? RF.transportsRecap() : []; } catch (e) { tr = []; }
    if (tr.length) lines.splice(Math.min(2, lines.length), 0, ...tr.slice(0, 2));
    return { lines, news, wx };
  }
  async function recap(force) {
    const c = cfg(), key = String(ymd(new Date()));
    if (!force && (!c.recap || store.get('journal.recapDay', '') === key)) return false;
    store.set('journal.recapDay', key);
    const r = await recapText();
    r.lines.forEach((t) => RF.narrate(t, { interrupt: false, local: true }));
    if (r.news.length && RF.newsPresent) RF.newsPresent(r.news.map((a) => ({ id: a.id })));
    card(r);
    return r.lines;
  }
  /** Carte du récap à l'écran (12 s, un toucher la ferme) : météo du jour, tendance, alertes. */
  function card(r) {
    if (typeof document.createElement !== 'function' || !document.body) return;
    const old = document.getElementById('jr-card'); if (old) old.remove();
    const el = document.createElement('div'); el.id = 'jr-card';
    el.style.cssText = 'position:fixed;left:10px;right:10px;top:calc(env(safe-area-inset-top,0px) + 70px);z-index:2147483000;padding:12px 14px;border-radius:14px;background:rgba(12,9,34,.92);border:1px solid rgba(127,233,255,.25);color:#e9fbff;font:500 13px/1.4 system-ui,sans-serif';
    const w = r.wx, ic = w ? (w.alerts.includes('gel') ? '🧊' : w.alerts.includes('pluie') ? '🌧️' : w.alerts.includes('chaleur') ? '🔥' : w.code <= 1 ? '☀️' : '⛅') : '📅';
    el.innerHTML = '<b style="font-size:14px">' + ic + ' Ton récap</b><div class="t"></div>';
    el.querySelector('.t').textContent = r.lines.slice(1, -1).join(' ');
    el.addEventListener('click', () => el.remove());
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 12000);
  }

  /* ---------------- réglages (panneau léger) ---------------- */
  function settings() {
    const el = document.createElement('div'), c = cfg();
    el.id = 'jr-set'; el.setAttribute('role', 'dialog');
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(4,3,14,.82)';
    const inp = 'width:100%;box-sizing:border-box;margin:4px 0 10px;padding:9px;border-radius:9px;border:1px solid rgba(127,233,255,.3);background:#0b0823;color:#eef;font:13px system-ui,sans-serif';
    el.innerHTML = '<div style="width:min(440px,100%);max-height:92vh;overflow:auto;border-radius:16px;padding:18px;background:linear-gradient(160deg,#1d1047,#0b0823);border:1px solid rgba(127,233,255,.25);color:#eef;font:500 13px/1.45 system-ui,sans-serif">' +
      '<h2 style="margin:0 0 10px;font:800 18px/1.2 system-ui,sans-serif">Journal et agenda</h2>' +
      '<label>Région « Près de chez vous » (séparée par des virgules)<input class="jr-reg" style="' + inp + '"></label>' +
      '<p style="margin:-4px 0 10px;color:#9fb0e6;font-size:12px">Vacances scolaires : les 3 zones (A : Lyon, Bordeaux… ; B : Orléans-Tours, Lille… ; C : Paris, Toulouse…).</p>' +
      '<label>Votre agenda : adresse iCal secrète (une par ligne)<textarea class="jr-ics" rows="3" style="' + inp + '" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"></textarea></label>' +
      '<p style="margin:-4px 0 10px;color:#9fb0e6;font-size:12px">Google Agenda : Paramètres › votre agenda › « Adresse secrète au format iCal ». Elle reste sur ce téléphone ; ne la donnez à personne.</p>' +
      '<label style="display:flex;gap:8px;margin:4px 0"><input type="checkbox" class="jr-recap"> Récapitulatif du jour à la première ouverture</label>' +
      '<label style="display:flex;gap:8px;margin:4px 0"><input type="checkbox" class="jr-sport"> Rubrique Sport dans le journal</label>' +
      '<label style="display:flex;gap:8px;margin:4px 0 8px"><input type="checkbox" class="jr-pack"> Journal national en belle voix (pack audio ≈ 1 Mo tous les 2 jours)</label>' +
      '<label>Flash radio (vraie voix de journaliste, ≈ 1 Mo par minute)<select class="jr-radio" style="' + inp + '"><option value="">Non : lire les titres</option><option value="inter">France Inter, journal de 8 h</option><option value="culture">France Culture, journal de 8 h</option></select></label>' +
      '<label style="display:flex;gap:8px;margin:-4px 0 8px"><input type="checkbox" class="jr-rcell"> Flash radio aussi en 4G/5G (sinon Wi-Fi seulement)</label>' +
      '<p class="jr-net" style="margin:0 0 12px;color:#9fb0e6;font-size:12px"></p>' +
      '<button class="jr-ok" style="width:100%;padding:12px;border-radius:11px;border:0;font:700 15px system-ui,sans-serif;background:linear-gradient(90deg,#22e6ff,#c9a8ff);color:#06040f">Enregistrer</button>' +
      '<button class="jr-test" style="width:100%;margin-top:6px;padding:10px;border:0;background:none;color:#9fb0e6;font:600 13px system-ui,sans-serif">Écouter le récapitulatif maintenant</button></div>';
    document.body.appendChild(el);
    const q = (s) => el.querySelector(s);
    q('.jr-reg').value = store.get('journal.region', 'Eure-et-Loir, Loiret, Paris');
    q('.jr-radio').value = store.get('journal.radio', ''); q('.jr-rcell').checked = !!store.get('journal.radioCell', false);
    q('.jr-ics').value = c.ics.join('\n'); q('.jr-recap').checked = c.recap; q('.jr-sport').checked = c.sport; q('.jr-pack').checked = c.pack;
    const m = store.get('net.day', null), tot = m ? Object.values(m.b).reduce((a, b) => a + b, 0) : 0;
    q('.jr-net').textContent = 'Données reçues aujourd’hui : ' + (tot / 1024).toFixed(0) + ' Ko' + (m && tot ? ' (' + Object.keys(m.b).map((k) => k + ' ' + (m.b[k] / 1024).toFixed(0) + ' Ko').join(', ') + ')' : '') + (saveData() ? ' · économiseur de données actif : rien n’est relancé.' : '');
    const save = () => {
      store.set('journal.region', q('.jr-reg').value.trim()); store.set('journal.radio', q('.jr-radio').value); store.set('journal.radioCell', q('.jr-rcell').checked);
      store.set('journal.ics', q('.jr-ics').value.trim()); store.set('journal.recap', q('.jr-recap').checked); store.set('journal.sport', q('.jr-sport').checked); store.set('journal.pack', q('.jr-pack').checked);
      store.set('journal.icsCache', null); store.set('journal.ed', null);
    };
    q('.jr-ok').addEventListener('click', () => { save(); el.remove(); });
    q('.jr-test').addEventListener('click', () => { save(); el.remove(); recap(true); });
    el.addEventListener('click', (ev) => { if (ev.target === el) el.remove(); });
  }

  RF.journal = { play, build, recap, recapText, settings, myEvents, weather };
  /** 12.5.6 : au départ d'un trajet, une seule phrase si une grève ou une manifestation est annoncée là où l'on va. */
  RF.tripAlerts = function () {
    const S = RF.S || {}, d = S.dest; if (!d || !RF.newsArticles) return null;
    const a = tripAlert(RF.newsArticles(), (d.name || '') + ', ' + (d.sub || ''), Date.now()); if (!a) return null;
    const said = store.get('journal.tripSaid', {}) || {}, day = new Date().toDateString();
    if (said[a.id] === day) return null;
    said[a.id] = day; store.set('journal.tripSaid', said);
    try { root.Speech && root.Speech.speak(a.text, { guide: true }); } catch (e) { /* voix indisponible */ }
    try { RF.banner && RF.banner('<span style="font-size:22px">📢</span><span>' + String(a.text).replace(/[<>&]/g, '') + '</span>', false, 12000); } catch (e) { /* ignoré */ }
    RF.log && RF.log('journal', 'alerte trajet : ' + a.title);
    return a;
  };
  root.Journal = { important, eventUntil, dedupe, sameNews, tripAlert, lastEpisode, easter, holidays, dst, parseICS, eventsOn, sayEvent, pick, script, upcoming, frDate, weatherOf, recapLines };
})(window);
