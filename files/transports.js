/* RoadFusion Pulse 12.6 — Transports & Déplacements (Janville-en-Beauce, Toury, Voves, Étampes).
 *  • Données préparées par le robot du dépôt public (transports/transports.json, ≈ 13 Ko) à partir des données ouvertes :
 *    SNCF (TER, Intercités, GTFS + temps réel GTFS-RT), Transilien / RER C (GTFS), Rémi Centre-Val de Loire (GTFS).
 *  • Aucune clé dans l'application, aucune donnée personnelle envoyée : seule une lecture (GET) du dépôt public.
 *    Gares préférées, arrêt de car et fiche du bus scolaire restent dans le téléphone.
 *  • Mise à jour raisonnable : à l'ouverture de la feuille ou à la question vocale si la copie a plus de 25 min,
 *    au lancement si elle a plus de 6 h ; d'abord la petite fiche (transports-info.json, < 100 octets).
 *  • Puce « 🚆 Transports », commandes vocales (« prochain train pour Paris depuis Toury », « prochain car pour Chartres »,
 *    « horaires du bus scolaire »), une ligne dans le récap du matin.
 *  • Circuits scolaires de la Communauté de communes Cœur de Beauce : non publiés en données ouvertes → fiche saisie à la main.
 */
(function (root) {
  'use strict';
  const MIN = 60e3;
  const GARES = { toury: 'Toury', voves: 'Voves', etampes: 'Étampes', austerlitz: 'Paris Austerlitz', montparnasse: 'Paris Montparnasse' };
  // 12.6.1 : Île-de-France (métro, RER, tram, Transilien) dans les grandes gares
  const HUBS = { austerlitz: 'Gare d’Austerlitz', montparnasse: 'Montparnasse', bfm: 'Bibliothèque F. Mitterrand', chatelet: 'Châtelet – Les Halles', gare_de_lyon: 'Gare de Lyon', juvisy: 'Juvisy' };
  const HUB_RE = [[/austerlitz/, 'austerlitz'], [/montparnasse/, 'montparnasse'], [/bibliotheque|mitterrand|\bbfm\b/, 'bfm'], [/chatelet|les halles/, 'chatelet'], [/gare de lyon/, 'gare_de_lyon'], [/juvisy/, 'juvisy']];
  const DIRS = { paris: 'Paris', orleans: 'Orléans', chartres: 'Chartres', toury: 'Toury', voves: 'Voves', etampes: 'Étampes' };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
  /** « 2026-12-21T07:48 » (heure de Paris) → Date locale du téléphone */
  const at = (t) => { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(t || ''); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN; };
  const real = (d) => at(d.t) + (d.dly || 0) * MIN;                       // heure prévue + retard annoncé
  const hm = (t) => { const d = new Date(t); return d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0'); };
  const hhmm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function wait(t, now) {
    const m = Math.round((t - now) / MIN);
    if (m <= 0) return 'maintenant';
    if (m < 60) return 'dans ' + m + ' minute' + (m > 1 ? 's' : '');
    const h = Math.floor(m / 60), r = m % 60;
    if (h >= 20) return '';
    return 'dans ' + h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '');
  }
  const dayWord = (t, now) => { const a = new Date(t), b = new Date(now); const d = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5); return d === 0 ? '' : d === 1 ? 'demain ' : 'le ' + a.toLocaleDateString('fr-FR', { weekday: 'long' }) + ' '; };
  const goes = (d, dir) => !dir || d.dir === dir || (d.va || []).includes(dir) || norm(d.to).includes(dir);

  /** Prochains trains d'une gare (supprimés compris : on les annonce). */
  function trains(data, o) {
    o = o || {}; const g = data && data.gares && data.gares[o.from || 'toury']; if (!g) return [];
    const now = o.now || Date.now();
    return (g.deps || []).filter((d) => real(d) >= now - MIN && goes(d, o.dir) && (!o.line || norm(d.l) === norm(o.line))).sort((a, b) => real(a) - real(b)).slice(0, o.n || 8);
  }
  /** Prochains cars Rémi : arrêts à moins de `km` de Janville (ou l'arrêt choisi), triés par heure. */
  function cars(data, o) {
    o = o || {}; const now = o.now || Date.now(), out = [];
    (data && data.cars || []).forEach((c) => {
      if (o.stop ? c.id !== o.stop : c.km > (o.km || 5)) return;
      if (o.from && !norm(c.nom).includes(o.from)) return;
      (c.deps || []).forEach((d) => { if (real(d) >= now - MIN && goes(d, o.dir) && (!o.sco || d.sco)) out.push(Object.assign({ arret: c.nom }, d)); });
    });
    out.sort((a, b) => real(a) - real(b));
    const seen = new Set();
    return out.filter((d) => { const k = d.t + d.l + norm(d.to); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, o.n || 8);
  }
  /** Fiche du bus scolaire saisie par la famille : { niveau, circuit, arret, aller:'07:35', retour:'16:45, 12:05', jours:[1,2,4,5] } */
  function scolaire(fiche, now) {
    if (!fiche || !(fiche.aller || fiche.retour)) return [];
    const out = [], base = new Date(now);
    const jours = fiche.jours && fiche.jours.length ? fiche.jours : [1, 2, 4, 5];
    for (let k = 0; k < 8 && out.length < 4; k++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k);
      if (!jours.includes(d.getDay())) continue;
      [['aller', fiche.aller], ['retour', fiche.retour]].forEach(([sens, txt]) => String(txt || '').split(/[,;\s]+/).forEach((h) => {
        const m = /^(\d{1,2})[:h](\d\d)$/.exec(h.trim()); if (!m) return;
        const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +m[1], +m[2]).getTime();
        if (t >= now - MIN) out.push({ t, sens });
      }));
    }
    return out.sort((a, b) => a.t - b.t).slice(0, 4);
  }

  /** Commande vocale → { kind: 'train' | 'car' | 'sco' | 'tad' | 'idf' | 'trafic', from, dir, line, mode, hub } ; null sinon. */
  const CMD_KIND = /\b(trains?|ter|rer|intercites|transilien|metros?|tram|tramway|cars?|bus|autocars?|remi|scolaires?|ramassage|transport a la demande|tad|ligne \w+)\b/;
  const CMD_ASK = /\b(prochains?|prochaines?|horaires?|heure|quand|passe|part|partent|depart|departs|retard|retards|trafic|supprimes?|attente|attendre|etat|perturbe\w*|perturbations?|travaux|greves?|circule\w*|fonctionne\w*|marche)\b/;
  const TRAFIC = /\b(trafic|etat|perturbe\w*|perturbations?|travaux|greves?|circule\w*|fonctionne\w*|marche)\b/;
  function lineOf(t) {
    let m;
    if ((m = /\brer\s*([a-e])\b/.exec(t))) return { mode: 'RER', line: m[1].toUpperCase() };
    if ((m = /\b(?:metro|ligne)\s*(?:n(?:umero|°)?\s*)?(\d{1,2})(?:\s?bis)?\b/.exec(t))) return { mode: /\bmetro\b/.test(t) || +m[1] <= 14 ? 'Métro' : null, line: m[1] + (/\d\s?bis\b/.test(m[0]) ? 'B' : '') };
    if ((m = /\btram(?:way)?\s*t?\s*(\d{1,2}[ab]?)\b/.exec(t))) return { mode: 'Tram', line: 'T' + m[1].toUpperCase() };
    if ((m = /\b(?:transilien|ligne|train)\s+([a-z])\b/.exec(t)) && !/^[a-e]$/.test(m[1]) && m[1] !== 'a') return { mode: 'Train', line: m[1].toUpperCase() };
    if ((m = /\bligne\s+([a-e])\b/.exec(t))) return { mode: 'RER', line: m[1].toUpperCase() };
    return null;
  }
  function parseCmd(text) {
    const t = norm(text).replace(/^🎤\s*/, '');
    if (!CMD_KIND.test(t)) return null;
    // 12.6.2 : « il y a un train pour Paris ce matin ? », « train pour Orléans » : un mot de transport + une gare suffit
    if (!CMD_ASK.test(t) && !/\b(trains?|ter|rer|metros?|cars?|bus|remi)\b.*\b(pour|vers|depuis|de|a|direction)\s+(?:la |l )?(paris|austerlitz|montparnasse|orleans|chartres|toury|voves|etampes|janville)\b/.test(t)) return null;
    const ln = lineOf(t), hubM = HUB_RE.find(([re]) => re.test(t)), hub = hubM ? hubM[1] : null;
    const ask = /\b(prochains?|prochaines?|horaires?|heure|quand|part|partent|depart|departs|passe|attente|attendre)\b/.test(t);
    const wm = /\bmetros?\b/.test(t) ? 'Métro' : /\brer\b/.test(t) ? 'RER' : /\btram/.test(t) ? 'Tram' : /\btransilien\b/.test(t) ? 'Train' : null;
    if (TRAFIC.test(t) && !ask) return { kind: 'trafic', mode: (ln && ln.mode) || wm, line: ln && ln.line, hub };
    let kind = /\b(scolaires?|ramassage|college|ecole)\b/.test(t) ? 'sco' : /\b(transport a la demande|tad)\b/.test(t) ? 'tad' : /\b(cars?|bus|autocars?|remi)\b/.test(t) ? 'car' : 'train';
    let from = null, dir = null, line = null;
    const ST = 'toury|voves|etampes|janville|austerlitz|montparnasse|paris';
    const fm = new RegExp('\\b(?:depuis|de|a|en gare de|gare de|gare d|au depart de)\\s+(?:paris\\s+)?(' + ST + ')\\b').exec(t);
    if (fm) from = fm[1];
    const dm = new RegExp('\\b(?:pour|vers|direction|jusqu a|a destination de|sur)\\s+(?:la |l )?(paris|austerlitz|montparnasse|orleans|chartres|toury|voves|etampes|janville)\\b').exec(t);
    if (dm) dir = /paris|austerlitz|montparnasse/.test(dm[1]) ? 'paris' : dm[1] === 'janville' ? 'toury' : dm[1];
    if (fm && dm && fm.index === dm.index) from = null;
    if (!from) { const any = new RegExp('\\b(' + ST + ')\\b').exec(t); if (any && (!dm || any.index < dm.index || kind === 'sco') && !(dm && any[1] === dm[1])) from = any[1]; }
    if (from && !dir) { const d2 = new RegExp('\\b' + from + '\\b.*\\b(paris|orleans|chartres)\\b').exec(t); if (d2 && d2[1] !== from) dir = d2[1]; }
    if (from === 'paris') from = dir === 'chartres' ? 'montparnasse' : 'austerlitz';
    const dg = /\b(?:pour|vers|direction)\s+(?:la |l |le )?([a-z][a-z-]{3,})/.exec(t), dest = dg && !/^(paris|austerlitz|montparnasse)$/.test(dg[1]) ? dg[1] : dir;
    // métro, tram, Transilien, ou RER dans une gare parisienne : onglet Île-de-France
    if (kind === 'train' && ln && (ln.mode !== 'RER' || ln.line !== 'C' || hub || (from && /austerlitz|montparnasse/.test(from)))) return { kind: 'idf', mode: ln.mode, line: ln.line, hub: hub || (/austerlitz|montparnasse/.test(from || '') ? from : null), dir: dest };
    if (kind === 'train' && !ln && /\b(metros?|tram|tramway)\b/.test(t)) return { kind: 'idf', mode: /metro/.test(t) ? 'Métro' : 'Tram', line: null, hub, dir: dest };
    if (/\brer\b/.test(t)) { line = 'C'; if (!from) from = 'etampes'; }
    return { kind, from, dir, line };
  }

  /** Prochains passages Île-de-France pour une gare (et une ligne) : horaires exacts sur 2 h, sinon l'intervalle habituel. */
  function idfLines(idf, o) {
    o = o || {}; const now = o.now || Date.now(), out = [];
    const hubs = o.hub ? [o.hub] : Object.keys(idf && idf.hubs || {});
    for (const h of hubs) {
      const H = idf && idf.hubs && idf.hubs[h]; if (!H) continue;
      for (const L of H.lignes) {
        if (o.line && norm(L.l) !== norm(o.line)) continue;
        if (o.mode && L.m !== o.mode) continue;
        const next = (L.next || []).filter((x) => at(x[0]) >= now - MIN).map((x) => ({ t: at(x[0]), to: x[1] }));
        const hr = new Date(now).getHours(), hw = (L.hw || [])[hr] || 0;
        out.push(Object.assign({}, L, { hub: h, hubNom: H.nom, next, hw }));
      }
      if (out.length && !o.hub) break;                     // première gare qui a la ligne
    }
    return out;
  }
  const hh = (s) => String(s || '').replace(/^0?(\d+):(\d\d)$/, '$1 h $2');
  const lineName = (L) => (L.m === 'Train' ? 'Transilien ' : L.m + ' ') + L.l;
  function sayIdf(L, now) {
    const to = (L.to || []).join(' ou ');
    if (L.next.length) {
      const a = L.next[0], b = L.next[1];
      return `${lineName(L)} à ${L.hubNom}, direction ${a.to} : ${wait(a.t, now) || 'à ' + hm(a.t)}${b ? ', puis ' + wait(b.t, now) : ''}.`;
    }
    if (L.hw && L.hw < 60) return `${lineName(L)} à ${L.hubNom}, direction ${to} : environ toutes les ${L.hw} minutes${L.last ? ', dernier départ prévu à ' + hh(L.last) : ''}.`;
    return `${lineName(L)} à ${L.hubNom}, direction ${to} : ${L.first ? 'premier départ à ' + hh(L.first) + ', dernier à ' + hh(L.last) : 'pas de départ prévu'}.`;
  }
  function sayTrafic(idf, data, cmd) {
    const T0 = idf && idf.trafic;
    const alert = (data && data.alertes || [])[0];
    if (!T0) return 'L’état du trafic du métro et du RER n’est pas encore branché : il faut une clé gratuite Île-de-France Mobilités dans GitHub.' + (alert ? ' Info SNCF : ' + alert : '');
    const L = T0.lignes || [];
    if (cmd && cmd.line) {
      const want = norm(((cmd.mode === 'Train' ? 'train' : cmd.mode) || '') + ' ' + cmd.line);
      const x = L.find((y) => norm(y.n) === want || norm(y.n).endsWith(' ' + norm(cmd.line)) && (!cmd.mode || norm(y.n).startsWith(norm(cmd.mode === 'Train' ? 'train' : cmd.mode))));
      return x ? `${x.n} : trafic ${x.s}. ${x.msg}` : `${(cmd.mode || 'Ligne') + ' ' + cmd.line} : trafic normal, aucune perturbation signalée.`;
    }
    const bad = L.filter((y) => y.s === 'interrompu' || y.s === 'perturbé').filter((y) => !cmd || !cmd.mode || y.n.startsWith(cmd.mode === 'Train' ? 'Train' : cmd.mode));
    if (!bad.length) return 'Trafic normal sur le métro et le RER : aucune perturbation en cours.' + (alert ? ' Info SNCF : ' + alert : '');
    return 'Perturbations en cours : ' + bad.slice(0, 5).map((y) => y.n + ' ' + y.s).join(', ') + (bad.length > 5 ? ', et ' + (bad.length - 5) + ' autres lignes' : '') + '.';
  }

  const station = (from) => (from === 'janville' || !from ? 'toury' : from);
  function sayTrain(d, gare, now) {
    const t0 = at(d.t), w = wait(real(d), now);
    const line = d.l === 'C' ? 'RER C' : d.l || 'train';
    if (d.x) return `Le ${line} de ${hm(t0)} à ${gare} vers ${d.to} est supprimé.`;
    return `${line} ${dayWord(t0, now)}à ${hm(t0)} de ${gare} vers ${d.to}${d.voie ? ', voie ' + d.voie : ''}${d.dly ? ', ' + d.dly + ' minute' + (d.dly > 1 ? 's' : '') + ' de retard' : ''}${w ? ', ' + w : ''}.`;
  }
  function sayCar(d, now) {
    const t0 = at(d.t), w = wait(real(d), now);
    return `Car Rémi ${d.l} ${dayWord(t0, now)}à ${hm(t0)}, arrêt ${d.arret}, vers ${d.to}${w ? ', ' + w : ''}${d.resa ? '. Sur réservation au 0 806 70 33 33, la veille avant 17 heures' : ''}.`;
  }
  const staleNote = (data, now) => (data && data.at && now - data.at > 3 * 3600e3 ? ' Horaires prévus, sans les derniers retards.' : '');

  /** Réponse lue à voix haute. */
  function answer(data, cmd, now, fiche, idf) {
    now = now || Date.now();
    if (cmd.kind === 'trafic') return sayTrafic(idf, data, cmd);
    if (cmd.kind === 'idf') {
      if (!idf) return 'Les horaires d’Île-de-France ne sont pas encore arrivés. Touchez Actualiser dans Transports, onglet Île-de-France.';
      let l = idfLines(idf, { hub: cmd.hub, mode: cmd.mode, line: cmd.line, now });
      if (cmd.dir && l.length > 1) { const f = l.filter((L) => (L.to || []).some((x) => norm(x).includes(cmd.dir))); if (f.length) l = f; }
      if (cmd.dir) l = l.map((L) => { const n = L.next.filter((x) => norm(x.to).includes(cmd.dir)); return n.length || (L.to || []).some((x) => norm(x).includes(cmd.dir)) ? Object.assign({}, L, { next: n }) : L; });
      if (!l.length) return `Je n’ai pas d’horaires pour ${cmd.line ? (cmd.mode || 'la ligne') + ' ' + cmd.line : 'cette ligne'}${cmd.hub ? ' à ' + HUBS[cmd.hub] : ''}. Gares suivies : Austerlitz, Montparnasse, Bibliothèque François Mitterrand, Châtelet, Gare de Lyon et Juvisy.`;
      const tr = idf.trafic && cmd.line ? (idf.trafic.lignes || []).find((y) => norm(y.n).endsWith(' ' + norm(cmd.line)) && (!cmd.mode || y.n.startsWith(cmd.mode === 'Train' ? 'Train' : cmd.mode))) : null;
      return l.slice(0, 2).map((L) => sayIdf(L, now)).join(' ') + (tr ? ` Attention : trafic ${tr.s}. ${tr.msg}` : '') + (now - (idf.at || 0) > 3 * 3600e3 ? ' Horaires prévus.' : '');
    }
    if (cmd.kind === 'tad') return 'Transport à la demande Rémi plus : réservez au 0 806 70 33 33, la veille avant 17 heures, du lundi au samedi. Le tarif vous est donné au téléphone.';
    if (cmd.kind === 'sco') {
      const p = scolaire(fiche, now);
      if (!p.length) return 'Les circuits scolaires de la Communauté de communes Cœur de Beauce ne sont pas publiés en ligne. Ouvrez Transports, onglet Scolaire, et recopiez les horaires de la fiche de votre enfant.';
      const f = fiche || {}, first = p[0];
      return `Bus scolaire${f.circuit ? ' ' + f.circuit : ''}${f.niveau === 'college' ? ' du collège' : f.niveau === 'ecole' ? ' de l’école' : ''} : ${first.sens === 'aller' ? 'passage' : 'retour'} ${dayWord(first.t, now)}à ${hm(first.t)}${f.arret ? ', arrêt ' + f.arret : ''}${wait(first.t, now) ? ', ' + wait(first.t, now) : ''}. Hors vacances scolaires.`;
    }
    if (!data) return 'Les horaires ne sont pas encore arrivés. Touchez Actualiser dans Transports quand vous avez du réseau.';
    if (cmd.kind === 'car' || (cmd.kind === 'train' && cmd.dir === 'chartres' && station(cmd.from) === 'toury')) {
      const l = cars(data, { now, dir: cmd.dir, from: cmd.from && cmd.from !== 'janville' ? cmd.from : null, km: cmd.from ? 13 : 5, n: 2 });
      if (!l.length) return `Pas de car Rémi${cmd.dir ? ' vers ' + DIRS[cmd.dir] : ''} dans les prochaines heures près de ${cmd.from ? GARES[cmd.from] || 'Janville' : 'Janville'}.${cmd.kind === 'train' ? ' Il n’y a pas de train direct de Toury à Chartres.' : ''}`;
      return (cmd.kind === 'train' ? 'Pas de train direct de Toury à Chartres ; en car : ' : '') + sayCar(l[0], now) + (l[1] ? ' Le suivant à ' + hm(at(l[1].t)) + '.' : '') + staleNote(data, now);
    }
    let from = station(cmd.from), l = trains(data, { from, dir: cmd.dir, line: cmd.line, now, n: 4 });
    if (!l.length && /austerlitz|montparnasse/.test(from)) {   // l'autre gare parisienne
      const o = from === 'austerlitz' ? 'montparnasse' : 'austerlitz', l2 = trains(data, { from: o, dir: cmd.dir, now, n: 4 });
      if (l2.length) { from = o; l = l2; }
    }
    const gare = GARES[from];
    const pre = cmd.from === 'janville' ? 'Pas de gare à Janville ; la plus proche est Toury. ' : '';
    if (!l.length) return pre + `Pas de train${cmd.dir ? ' vers ' + DIRS[cmd.dir] : ''} au départ de ${gare} dans les prochaines heures.`;
    const ok = l.filter((d) => !d.x);
    let s = pre + (l[0].x ? sayTrain(l[0], gare, now) + ' ' + (ok[0] ? 'Le suivant : ' + sayTrain(ok[0], gare, now) : '') : 'Prochain ' + sayTrain(l[0], gare, now));
    if (!l[0].x && ok[1]) s += ' Le suivant à ' + hm(at(ok[1].t)) + '.';
    const al = (data.alertes || [])[0];
    return s + (al ? ' Info trafic : ' + al : '') + staleNote(data, now);
  }

  /** Ligne du récap du matin : prochain départ de la gare préférée vers Paris, et le bus scolaire s'il passe aujourd'hui. */
  function recapLine(data, now, o) {
    o = o || {}; const out = [];
    const from = o.gare || 'toury', dir = o.dir || 'paris';
    if (data && data.at && now - data.at < 36 * 3600e3) {
      const l = trains(data, { from, dir, now, n: 3 }), d = l.find((x) => !x.x), x = l.find((y) => y.x);
      if (d) out.push(`Train : prochain départ de ${GARES[from]} vers ${DIRS[dir]} à ${hm(at(d.t))}${d.dly ? ', annoncé avec ' + d.dly + ' minutes de retard' : ''}.`);
      if (x && (!d || at(x.t) < at(d.t))) out.push(`Attention, le train de ${hm(at(x.t))} est supprimé.`);
      if ((data.alertes || []).length) out.push('Info trafic : ' + data.alertes[0]);
    }
    const p = scolaire(o.fiche, now)[0];
    if (p && new Date(p.t).toDateString() === new Date(now).toDateString()) out.push(`Bus scolaire à ${hm(p.t)}.`);
    return out;
  }

  const api = { HUBS, idfLines, sayIdf, sayTrafic, lineOf, GARES, DIRS, norm, at, real, wait, trains, cars, scolaire, parseCmd, answer, recapLine, sayTrain, sayCar, hhmm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Transports = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ---------------- application ---------------- */
  const RF = window.RF, { store, esc } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  let data = store.get('tr.data', null), idf = store.get('tr.idf', null), busy = null, busyIdf = null;
  const cfg = () => Object.assign({ gare: 'toury', dir: '', stop: '', recap: true }, store.get('tr.cfg', {}));
  const fiche = () => store.get('tr.sco', null);

  /** Lecture du dépôt public (GET seulement) ; d'abord la petite fiche pour ne rien retélécharger pour rien. */
  async function refresh(force) {
    if (busy) return busy;
    if (!RF.otaGet || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
    busy = (async () => {
      const now = Date.now();
      try {
        const ri = await RF.otaGet('transports/transports-info.json', now);
        if (ri.ok) { const inf = await ri.json(); if (inf && data && inf.at === data.at && !force) { store.set('tr.check', now); return false; } }
        const r = await RF.otaGet('transports/transports.json', now);
        if (!r.ok) return false;
        const txt = await r.text(), j = JSON.parse(txt);
        if (!j || !j.gares) return false;
        data = j; store.set('tr.data', j); store.set('tr.check', now);
        if (root.RFP_meter) root.RFP_meter('transports', txt.length);
        return true;
      } catch (e) { return false; } finally { busy = null; }
    })();
    return busy;
  }
  /** 12.6.1 : Île-de-France (≈ 25 Ko), téléchargé seulement quand on s'en sert (onglet ou question vocale). */
  async function refreshIdf(force) {
    if (busyIdf) return busyIdf;
    if (!RF.otaGet || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
    busyIdf = (async () => {
      const now = Date.now();
      try {
        const ri = await RF.otaGet('transports/transports-info.json', now);
        if (ri.ok) { const inf = await ri.json(); if (inf && idf && inf.idf && inf.idf === idf.at && !force) { store.set('tr.idfCheck', now); return false; } }
        const r = await RF.otaGet('transports/idf.json', now);
        if (!r.ok) return false;
        const txt = await r.text(), j = JSON.parse(txt);
        if (!j || !j.hubs) return false;
        idf = j; store.set('tr.idf', j); store.set('tr.idfCheck', now);
        if (root.RFP_meter) root.RFP_meter('transports', txt.length);
        return true;
      } catch (e) { return false; } finally { busyIdf = null; }
    })();
    return busyIdf;
  }
  const idfAge = () => Date.now() - Math.max(store.get('tr.idfCheck', 0), (idf && idf.at) || 0);
  async function freshIdf(maxMin) { if (!idf || idfAge() > maxMin * MIN) await refreshIdf(false); return idf; }
  const age = () => Date.now() - Math.max(store.get('tr.check', 0), (data && data.at) || 0);
  async function fresh(maxMin) { if (!data || age() > maxMin * MIN) await refresh(false); return data; }
  RF.transports = { refresh, refreshIdf, data: () => data, idf: () => idf, fresh, open: (tab) => openSheet(tab) };

  /* --- feuille « 🚆 Transports » --- */
  let tab = 'iti';
  const delayTxt = (d) => (d.x ? `<em class="tr-x">${esc(T('Supprimé'))}</em>` : d.dly ? `<em class="tr-dly">+${d.dly} min</em>` : '');
  function rowTrain(d, now, gare) {
    const w = wait(real(d), now);
    return `<div class="tr-row${d.x ? ' x' : ''}" data-say="${esc(sayTrain(d, gare, now))}"><b>${hhmm(at(d.t))}</b><span class="tr-l">${esc(d.l === 'C' ? 'RER C' : d.l || '')}</span><span class="tr-to">${esc(d.to)}${d.voie ? ' · ' + esc(T('voie')) + ' ' + esc(d.voie) : ''}</span>${delayTxt(d)}<small>${esc(w)}</small></div>`;
  }
  function rowCar(d, now) {
    const w = wait(real(d), now);
    return `<div class="tr-row" data-say="${esc(sayCar(d, now))}"><b>${hhmm(at(d.t))}</b><span class="tr-l">${esc(d.l)}</span><span class="tr-to">${esc(d.to)}${d.resa ? ' · 📞 ' + esc(T('sur réservation')) : ''}${d.sco ? ' · 🎒' : ''}</span><small>${esc([w, d.arret].filter(Boolean).join(' · '))}</small></div>`;
  }
  function body(now) {
    const c = cfg();
    if (tab === 'iti') return RF.itiBody ? RF.itiBody(now) : '';
    if (!data && tab !== 'sco' && tab !== 'tad' && tab !== 'idf') return `<p class="note">${esc(T('Horaires pas encore téléchargés. Touchez « Actualiser » avec du réseau.'))}</p>`;
    if (tab === 'trains') {
      const gs = Object.keys(GARES).map((k) => `<button class="chip ${k === c.gare ? 'on' : ''}" data-gare="${k}">${esc(GARES[k])}</button>`).join('');
      const ds = [['', 'Tout'], ['paris', 'Paris'], ['orleans', 'Orléans'], ['chartres', 'Chartres']].map(([k, l]) => `<button class="chip ${k === c.dir ? 'on' : ''}" data-dir="${k}">${esc(T(l))}</button>`).join('');
      const l = trains(data, { from: c.gare, dir: c.dir, now, n: 12 });
      return `<div class="ev-filters">${gs}</div><div class="ev-filters">${ds}</div>${c.gare === 'toury' ? `<p class="note">📍 ${esc(T('Janville : pas de gare voyageurs ; gare la plus proche : Toury (≈ 5 km).'))}</p>` : ''}${c.gare === 'etampes' ? `<p class="note">${esc(T('RER C : horaires prévus (le temps réel du RER demande une clé Île-de-France Mobilités, non utilisée).'))}</p>` : ''}`
        + (l.length ? l.map((d) => rowTrain(d, now, GARES[c.gare])).join('') : `<p class="note">${esc(T('Aucun train dans les prochaines heures.'))}</p>`);
    }
    if (tab === 'cars') {
      const stops = (data.cars || []).slice(0, 12);
      const sel = `<select id="tr-stop"><option value="">${esc(T('Arrêts autour de Janville (5 km)'))}</option>${stops.map((s) => `<option value="${esc(s.id)}" ${s.id === c.stop ? 'selected' : ''}>${esc(s.nom)} (${s.km} km)</option>`).join('')}</select>`;
      const l = cars(data, { stop: c.stop || null, now, n: 12 });
      return `<p class="note">${esc(T('Cars Rémi (ligne 17 Toury ↔ Chartres et lignes du secteur). 📞 = sur réservation la veille avant 17 h au 0 806 70 33 33.'))}</p>${sel}` + (l.length ? l.map((d) => rowCar(Object.assign({ arret: (stops.find((s) => s.id === c.stop) || {}).nom || d.arret }, d), now)).join('') : `<p class="note">${esc(T('Aucun car dans les prochaines heures (dimanche et jours fériés : peu ou pas de service).'))}</p>`);
    }
    if (tab === 'sco') {
      const f = fiche() || {}, p = scolaire(f, now);
      const lst = data ? cars(data, { sco: true, now, km: 13, n: 4 }) : [];
      return `<p class="note">${esc(T('Les circuits scolaires de la Communauté de communes Cœur de Beauce (PJ3, CJ6, CJ5, CJ3…) ne sont pas publiés en données ouvertes. Recopiez ici la fiche donnée à votre enfant : elle reste dans ce téléphone.'))}</p>
        <div class="tr-form"><label>${esc(T('Niveau'))} <select id="sc-niv"><option value="ecole" ${f.niveau !== 'college' ? 'selected' : ''}>${esc(T('École primaire'))}</option><option value="college" ${f.niveau === 'college' ? 'selected' : ''}>${esc(T('Collège'))}</option></select></label>
        <label>${esc(T('Circuit'))} <input id="sc-circ" maxlength="10" placeholder="PJ3, CJ6…" value="${esc(f.circuit || '')}"></label>
        <label>${esc(T('Arrêt de l’enfant'))} <input id="sc-arret" maxlength="40" value="${esc(f.arret || '')}"></label>
        <label>${esc(T('Matin (ex. 07:35)'))} <input id="sc-aller" maxlength="40" inputmode="numeric" value="${esc(f.aller || '')}"></label>
        <label>${esc(T('Retour (ex. 16:45, 12:05)'))} <input id="sc-retour" maxlength="40" inputmode="numeric" value="${esc(f.retour || '')}"></label>
        <label><input type="checkbox" id="sc-mer" ${(f.jours || [1, 2, 4, 5]).includes(3) ? 'checked' : ''}> ${esc(T('Aussi le mercredi'))}</label>
        <button class="btn" id="sc-save">${esc(T('Enregistrer'))}</button></div>`
        + (p.length ? `<h4>${esc(T('Prochains passages'))}</h4>` + p.map((x) => `<div class="tr-row" data-say="${esc('Bus scolaire ' + (x.sens === 'aller' ? '' : 'retour ') + dayWord(x.t, now) + 'à ' + hm(x.t) + (f.arret ? ', arrêt ' + f.arret : '') + '.')}"><b>${hhmm(x.t)}</b><span class="tr-l">${esc(T(x.sens === 'aller' ? 'Aller' : 'Retour'))}</span><span class="tr-to">${esc(dayWord(x.t, now))}${esc(f.arret || '')}</span><small>${esc(wait(x.t, now))}</small></div>`).join('') : '')
        + (lst.length ? `<h4>${esc(T('Cars Rémi scolaires ouverts à tous (sous conditions)'))}</h4>` + lst.map((d) => rowCar(d, now)).join('') : '');
    }
    if (tab === 'idf') {
      const c2 = cfg(), hub = c2.hub || 'austerlitz';
      const T0 = idf && idf.trafic, bad = T0 ? (T0.lignes || []).filter((y) => y.s === 'interrompu' || y.s === 'perturbé') : [];
      const traf = !idf ? '' : !T0 ? `<p class="note">ℹ️ ${esc(T('État du trafic métro/RER : non branché (clé gratuite Île-de-France Mobilités à ajouter dans GitHub, secret PRIM_KEY).'))}</p>`
        : bad.length ? bad.slice(0, 8).map((y) => `<p class="tr-al" data-say="${esc(y.n + ' : trafic ' + y.s + '. ' + y.msg)}">${y.s === 'interrompu' ? '⛔' : '⚠️'} <b>${esc(y.n)}</b> ${esc(y.msg)}</p>`).join('') : `<p class="note">✅ ${esc(T('Trafic normal sur le métro, le RER et le tram.'))}</p>`;
      if (!idf) return `<p class="note">${esc(T('Horaires Île-de-France pas encore téléchargés (≈ 25 Ko). Touchez « Actualiser ».'))}</p>`;
      const hs = Object.keys(HUBS).filter((k) => idf.hubs[k]).map((k) => `<button class="chip ${k === hub ? 'on' : ''}" data-hub="${k}">${esc(HUBS[k])}</button>`).join('');
      const ls = idfLines(idf, { hub, now });
      const badge = (L) => `<span class="tr-l tr-${L.m === 'Métro' ? 'm' : L.m === 'RER' ? 'r' : L.m === 'Tram' ? 't' : 'n'}">${esc((L.m === 'Métro' ? 'M ' : L.m === 'RER' ? 'RER ' : L.m === 'Train' ? '' : '') + L.l)}</span>`;
      const rows = ls.map((L) => {
        const n = L.next.slice(0, 3), when = n.length ? n.map((x) => hhmm(x.t)).join(' · ') : L.hw && L.hw < 60 ? T('toutes les') + ' ' + L.hw + ' min' : '—';
        return `<div class="tr-row" data-say="${esc(sayIdf(L, now))}"><b>${esc(n.length ? (n[0].t - now < 60 * MIN ? Math.max(0, Math.round((n[0].t - now) / MIN)) + ' min' : hhmm(n[0].t)) : '')}</b>${badge(L)}<span class="tr-to">${esc((n[0] && n[0].to) || (L.to || []).join(' / '))}</span><small>${esc(when)}${L.last ? ' · ' + esc(T('dernier')) + ' ' + esc(L.last) : ''}</small></div>`;
      }).join('');
      return traf + `<div class="ev-filters">${hs}</div>` + (rows || `<p class="note">${esc(T('Pas de départ prévu.'))}</p>`) + (now - (idf.at || 0) > 3 * 3600e3 ? `<p class="note">${esc(T('Horaires prévus (copie de'))} ${hhmm(idf.at)}).</p>` : '');
    }
    const t = (data && data.tad) || {};
    return `<div class="tr-tad"><h4>🚐 ${esc(T('Rémi+ à la demande'))}</h4><p>${esc(T('Réservation :'))} <a href="tel:0806703333">0 806 70 33 33</a></p><p>${esc(T(t.quand || 'La veille avant 17 h, du lundi au samedi.'))}</p><p>${esc(T('Tarif : donné au téléphone (non publié pour ce secteur dans les données ouvertes).'))}</p><p class="note">${esc(T('Secteur : Janville, Toury, Voves, Orgères, Artenay, Auneau — à confirmer au moment de la réservation.'))}</p></div>`;
  }
  function openSheet(t) {
    if (t) tab = t;
    const now = Date.now(), c = cfg();
    const tabs = [['iti', '🧭 Itinéraire'], ['trains', '🚆 Trains'], ['idf', '🚇 Île-de-France'], ['cars', '🚌 Cars Rémi'], ['sco', '🎒 Scolaire'], ['tad', '🚐 À la demande']].map(([k, l]) => `<button class="chip ${k === tab ? 'on' : ''}" data-tab="${k}">${esc(T(l))}</button>`).join('');
    const src = tab === 'idf' ? idf : data;
    const when = src && src.at ? T('Mis à jour à') + ' ' + hhmm(src.at) + (tab !== 'idf' && data.rt ? ' · ' + T('retards en direct') : '') : '';
    const al = (tab === 'idf' ? [] : data && data.alertes || []).slice(0, 2).map((a) => `<p class="tr-al">⚠️ ${esc(a)}</p>`).join('');
    const el = RF.showSheet(`<div class="news tr"><div class="sheet-head"><h3>🚆 ${esc(T('Transports'))}</h3><button class="round" id="tr-close" aria-label="${esc(T('Fermer'))}" data-icon="close"></button></div><div class="ev-filters">${tabs}</div>${tab === 'iti' ? '' : `<p class="note">${esc(when)} <button class="chip" id="tr-ref">🔄 ${esc(T('Actualiser'))}</button></p>${al}`}<div class="tr-body">${body(now)}</div>${tab === 'iti' ? '' : `<p class="note">${esc(T('Touchez un horaire pour l’écouter.'))} ${esc(T('Sources : SNCF, Île-de-France Mobilités, Région Centre-Val de Loire (Rémi) — données ouvertes.'))}</p>`}</div>`);
    el.querySelector('#tr-close').onclick = () => RF.hideSheet();
    el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => openSheet(b.dataset.tab); });
    el.querySelectorAll('[data-gare]').forEach((b) => { b.onclick = () => { store.set('tr.cfg', Object.assign(c, { gare: b.dataset.gare })); openSheet(); }; });
    el.querySelectorAll('[data-hub]').forEach((b) => { b.onclick = () => { store.set('tr.cfg', Object.assign(c, { hub: b.dataset.hub })); openSheet(); }; });
    el.querySelectorAll('[data-dir]').forEach((b) => { b.onclick = () => { store.set('tr.cfg', Object.assign(c, { dir: b.dataset.dir })); openSheet(); }; });
    const st = el.querySelector('#tr-stop'); if (st) st.onchange = () => { store.set('tr.cfg', Object.assign(c, { stop: st.value })); openSheet(); };
    el.querySelectorAll('[data-say]').forEach((r) => { r.onclick = () => { window.Speech && Speech.speak(r.dataset.say, { interrupt: true }); }; });
    if (tab === 'iti' && RF.itiBind) RF.itiBind(el);
    const ref = el.querySelector('#tr-ref'); if (ref) ref.onclick = async () => { ref.disabled = true; ref.textContent = '⏳'; await (tab === 'idf' ? refreshIdf(true) : refresh(true)); if (document.querySelector('.tr')) openSheet(); };
    const sv = el.querySelector('#sc-save');
    if (sv) sv.onclick = () => {
      const v = (id) => (el.querySelector(id).value || '').trim();
      store.set('tr.sco', { niveau: v('#sc-niv'), circuit: v('#sc-circ').toUpperCase(), arret: v('#sc-arret'), aller: v('#sc-aller'), retour: v('#sc-retour'), jours: el.querySelector('#sc-mer').checked ? [1, 2, 3, 4, 5] : [1, 2, 4, 5] });
      UI.toast && UI.toast(T('Fiche du bus scolaire enregistrée'));
      openSheet('sco');
    };
    if (!t && age() > 25 * MIN) refresh(false).then((ch) => { if (ch && document.querySelector('.tr')) openSheet(); });
    if (tab === 'idf' && t && idfAge() > 25 * MIN) refreshIdf(false).then((ch) => { if (ch && document.querySelector('.tr')) openSheet(); });
  }

  /* --- puce, voix, récap --- */
  const rc0 = RF.renderChips;
  if (rc0 && !rc0._tr) {
    RF.renderChips = function () {
      rc0.apply(this, arguments);
      const box = document.getElementById('chips'); if (!box || box.querySelector('[data-tr]')) return;
      const b = document.createElement('button'); b.className = 'chip'; b.dataset.tr = '1'; b.innerHTML = `<span>🚆</span>${esc(T('Transports'))}`; b.onclick = () => openSheet();
      box.insertBefore(b, box.children[3] || null);
    };
    RF.renderChips._tr = true; RF.renderChips();
  }
  /** « prochain train pour Paris depuis Toury » : réponse lue tout de suite, sans IA ni clé. */
  RF.transportCommand = async function (text) {
    const cmd = parseCmd(text); if (!cmd) return false;
    if (cmd.kind === 'train' || cmd.kind === 'car' || cmd.kind === 'trafic') await fresh(25);
    if (cmd.kind === 'idf' || cmd.kind === 'trafic') await freshIdf(25);
    const s = answer(data, cmd, Date.now(), fiche(), idf);
    if (window.Speech) Speech.speak(s, { interrupt: true });
    return { text: s, cmd };
  };
  RF.transportsRecap = () => (cfg().recap ? recapLine(data, Date.now(), { gare: cfg().gare, fiche: fiche() }) : []);
  // au lancement : une mise à jour si la copie a plus de 6 h (13 Ko), jamais en économiseur de données
  setTimeout(() => { if (age() > 6 * 3600e3 && !(navigator.connection && navigator.connection.saveData)) refresh(false); }, 9000);
})(typeof window !== 'undefined' ? window : globalThis);
