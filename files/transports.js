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
  const GARES = { toury: 'Toury', voves: 'Voves', etampes: 'Étampes' };
  const DIRS = { paris: 'Paris', orleans: 'Orléans', chartres: 'Chartres' };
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
  const goes = (d, dir) => !dir || d.dir === dir || norm(d.to).includes(dir);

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

  /** Commande vocale → { kind: 'train' | 'car' | 'sco' | 'tad', from, dir } ; null si ce n'est pas une question de transport. */
  const CMD_KIND = /\b(trains?|ter|rer|intercites|cars?|bus|autocars?|remi|scolaires?|ramassage|transport a la demande|tad)\b/;
  const CMD_ASK = /\b(prochains?|prochaines?|horaires?|heure|quand|passe|part|partent|depart|departs|retard|retards|trafic|supprime|attente|attendre)\b/;
  function parseCmd(text) {
    const t = norm(text).replace(/^🎤\s*/, '');
    if (!CMD_KIND.test(t) || !CMD_ASK.test(t)) return null;
    let kind = /\b(scolaires?|ramassage|college|ecole)\b/.test(t) ? 'sco' : /\b(transport a la demande|tad)\b/.test(t) ? 'tad' : /\b(cars?|bus|autocars?|remi)\b/.test(t) ? 'car' : 'train';
    let from = null, dir = null, line = null;
    const fm = /\b(?:depuis|de|a|en gare de|gare de|au depart de)\s+(toury|voves|etampes|janville)\b/.exec(t);
    if (fm) from = fm[1];
    const dm = /\b(?:pour|vers|direction|jusqu a|a destination de|sur)\s+(?:la |l )?(paris|austerlitz|montparnasse|orleans|chartres)\b/.exec(t);
    if (dm) dir = /paris|austerlitz|montparnasse/.test(dm[1]) ? 'paris' : dm[1];
    if (!from) { const any = /\b(toury|voves|etampes|janville)\b/.exec(t); if (any && (!dm || any.index < dm.index || kind === 'sco')) from = any[1]; }
    if (/\brer\b/.test(t)) { line = 'C'; if (!from) from = 'etampes'; }
    return { kind, from, dir, line };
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
  function answer(data, cmd, now, fiche) {
    now = now || Date.now();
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
    const from = station(cmd.from), gare = GARES[from];
    const l = trains(data, { from, dir: cmd.dir, line: cmd.line, now, n: 4 });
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

  const api = { GARES, DIRS, norm, at, real, wait, trains, cars, scolaire, parseCmd, answer, recapLine, sayTrain, sayCar, hhmm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Transports = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ---------------- application ---------------- */
  const RF = window.RF, { store, esc } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  let data = store.get('tr.data', null), busy = null;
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
  const age = () => Date.now() - Math.max(store.get('tr.check', 0), (data && data.at) || 0);
  async function fresh(maxMin) { if (!data || age() > maxMin * MIN) await refresh(false); return data; }
  RF.transports = { refresh, data: () => data, fresh, open: (tab) => openSheet(tab) };

  /* --- feuille « 🚆 Transports » --- */
  let tab = 'trains';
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
    if (!data && tab !== 'sco' && tab !== 'tad') return `<p class="note">${esc(T('Horaires pas encore téléchargés. Touchez « Actualiser » avec du réseau.'))}</p>`;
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
    const t = (data && data.tad) || {};
    return `<div class="tr-tad"><h4>🚐 ${esc(T('Rémi+ à la demande'))}</h4><p>${esc(T('Réservation :'))} <a href="tel:0806703333">0 806 70 33 33</a></p><p>${esc(T(t.quand || 'La veille avant 17 h, du lundi au samedi.'))}</p><p>${esc(T('Tarif : donné au téléphone (non publié pour ce secteur dans les données ouvertes).'))}</p><p class="note">${esc(T('Secteur : Janville, Toury, Voves, Orgères, Artenay, Auneau — à confirmer au moment de la réservation.'))}</p></div>`;
  }
  function openSheet(t) {
    if (t) tab = t;
    const now = Date.now(), c = cfg();
    const tabs = [['trains', '🚆 Trains'], ['cars', '🚌 Cars Rémi'], ['sco', '🎒 Scolaire'], ['tad', '🚐 À la demande']].map(([k, l]) => `<button class="chip ${k === tab ? 'on' : ''}" data-tab="${k}">${esc(T(l))}</button>`).join('');
    const when = data && data.at ? T('Mis à jour à') + ' ' + hhmm(data.at) + (data.rt ? ' · ' + T('retards en direct') : '') : '';
    const al = (data && data.alertes || []).slice(0, 2).map((a) => `<p class="tr-al">⚠️ ${esc(a)}</p>`).join('');
    const el = RF.showSheet(`<div class="news tr"><div class="sheet-head"><h3>🚆 ${esc(T('Transports'))}</h3><button class="round" id="tr-close" aria-label="${esc(T('Fermer'))}" data-icon="close"></button></div><div class="ev-filters">${tabs}</div><p class="note">${esc(when)} <button class="chip" id="tr-ref">🔄 ${esc(T('Actualiser'))}</button></p>${al}<div class="tr-body">${body(now)}</div><p class="note">${esc(T('Touchez un horaire pour l’écouter.'))} ${esc(T('Sources : SNCF, Île-de-France Mobilités (Transilien), Région Centre-Val de Loire (Rémi) — données ouvertes.'))}</p></div>`);
    el.querySelector('#tr-close').onclick = () => RF.hideSheet();
    el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => openSheet(b.dataset.tab); });
    el.querySelectorAll('[data-gare]').forEach((b) => { b.onclick = () => { store.set('tr.cfg', Object.assign(c, { gare: b.dataset.gare })); openSheet(); }; });
    el.querySelectorAll('[data-dir]').forEach((b) => { b.onclick = () => { store.set('tr.cfg', Object.assign(c, { dir: b.dataset.dir })); openSheet(); }; });
    const st = el.querySelector('#tr-stop'); if (st) st.onchange = () => { store.set('tr.cfg', Object.assign(c, { stop: st.value })); openSheet(); };
    el.querySelectorAll('[data-say]').forEach((r) => { r.onclick = () => { window.Speech && Speech.speak(r.dataset.say, { interrupt: true }); }; });
    const ref = el.querySelector('#tr-ref'); ref.onclick = async () => { ref.disabled = true; ref.textContent = '⏳'; await refresh(true); if (document.querySelector('.tr')) openSheet(); };
    const sv = el.querySelector('#sc-save');
    if (sv) sv.onclick = () => {
      const v = (id) => (el.querySelector(id).value || '').trim();
      store.set('tr.sco', { niveau: v('#sc-niv'), circuit: v('#sc-circ').toUpperCase(), arret: v('#sc-arret'), aller: v('#sc-aller'), retour: v('#sc-retour'), jours: el.querySelector('#sc-mer').checked ? [1, 2, 3, 4, 5] : [1, 2, 4, 5] });
      UI.toast && UI.toast(T('Fiche du bus scolaire enregistrée'));
      openSheet('sco');
    };
    if (!t && age() > 25 * MIN) refresh(false).then((ch) => { if (ch && document.querySelector('.tr')) openSheet(); });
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
    if (cmd.kind === 'train' || cmd.kind === 'car') await fresh(25);
    const s = answer(data, cmd, Date.now(), fiche());
    if (window.Speech) Speech.speak(s, { interrupt: true });
    return { text: s, cmd };
  };
  RF.transportsRecap = () => (cfg().recap ? recapLine(data, Date.now(), { gare: cfg().gare, fiche: fiche() }) : []);
  // au lancement : une mise à jour si la copie a plus de 6 h (13 Ko), jamais en économiseur de données
  setTimeout(() => { if (age() > 6 * 3600e3 && !(navigator.connection && navigator.connection.saveData)) refresh(false); }, 9000);
})(typeof window !== 'undefined' ? window : globalThis);
