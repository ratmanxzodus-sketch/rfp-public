/* RoadFusion Pulse 7.2 — fiche borne de recharge complète (charger.js).
 *
 * Ce qu'on sait d'une borne, par ordre de fiabilité :
 *  1. Base nationale officielle des IRVE (data.gouv.fr, schéma « IRVE statique » obligatoire pour les opérateurs) :
 *     enseigne, opérateur, aménageur (collectivité / réseau), identifiant d'itinérance FR*…, puissance de chaque point,
 *     prises, gratuité, moyens de paiement, texte de tarification, accès, horaires, réservation, date de mise à jour.
 *     Interrogée à la demande autour de la borne (API tabulaire data.gouv.fr), mise en cache 7 jours.
 *  2. OpenStreetMap / Open Charge Map : opérateur, réseau, prises, puissances, prix (« charge », « UsageCost »).
 *  3. Vérification IA une fois par jour et par réseau : Gemini avec recherche Google (sources citées) donne le prix
 *     sans abonnement, les frais, et la carte / l'application la moins chère. Mise en cache 24 h, datée, marquée
 *     « indicatif » (le prix exact est affiché par la borne ou l'application au moment de payer).
 * La fiche dit aussi : charge lente / accélérée / rapide / ultra-rapide, et, pour le véhicule réglé (e-2008…),
 * la durée et le coût estimés d'une recharge de 20 à 80 %.
 * Les fonctions de calcul (classement, lecture des prix, estimation) sont indépendantes du DOM et testées.
 */
(function (root) {
  'use strict';

  /* ---------------- calculs (purs) ---------------- */
  /** Classe de puissance. */
  function speedClass(kw) {
    kw = +kw || 0;
    if (!kw) return { id: 'unknown', label: 'Puissance inconnue', short: '?', dc: null };
    if (kw <= 7.5) return { id: 'slow', label: 'Charge lente (AC)', short: 'Lente', dc: false };
    if (kw <= 22.5) return { id: 'ac', label: 'Charge accélérée (AC)', short: 'Accélérée', dc: false };
    if (kw < 100) return { id: 'fast', label: 'Charge rapide (DC)', short: 'Rapide', dc: true };
    return { id: 'ultra', label: 'Charge ultra-rapide (DC)', short: 'Ultra-rapide', dc: true };
  }
  const num = (s) => parseFloat(String(s).replace(',', '.'));
  /** Lit un texte de tarif (« 0,45 €/kWh », « 0.35 EUR/min + 1 € par session », « gratuit »…). */
  function parsePrice(text) {
    const t = String(text || '').toLowerCase().replace(/\s+/g, ' ');
    if (!t.trim()) return null;
    const out = { raw: String(text).trim(), kwh: null, min: null, session: null, free: false };
    if (/gratuit|free|0 ?€ ?\/ ?kwh|^0$|^yes$/.test(t) && !/non gratuit|payant/.test(t)) out.free = true;
    const eur = '(\\d+(?:[.,]\\d+)?)\\s*(?:€|eur|euros?)';
    let m = new RegExp(eur + '\\s*(?:ttc\\s*)?(?:\\/|par|le)\\s*kwh').exec(t) || /(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*\/\s*kwh/.exec(t);
    if (m) out.kwh = num(m[1]);
    m = new RegExp(eur + '\\s*(?:ttc\\s*)?(?:\\/|par|la)\\s*(?:min|minute)').exec(t) || /(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*\/\s*min/.exec(t);
    if (m) out.min = num(m[1]);
    m = new RegExp(eur + '\\s*(?:ttc\\s*)?(?:\\/|par|la|de)?\\s*(?:session|connexion|charge|recharge)\\b').exec(t) || /(?:frais|session|connexion)[^0-9]{0,20}(\d+(?:[.,]\d+)?)\s*(?:€|eur)/.exec(t);
    if (m) out.session = num(m[1]);
    // centimes : « 45 c€/kWh », « 45 cts/kWh »
    m = /(\d+(?:[.,]\d+)?)\s*(?:c€|cts?|centimes?)\s*(?:\/|par)\s*kwh/.exec(t); if (m && out.kwh == null) out.kwh = num(m[1]) / 100;
    if (out.kwh != null && out.kwh > 5) out.kwh = null;                   // valeur aberrante
    return out;
  }
  /** Prix ramené au kWh (pour comparer), selon la puissance réellement utilisée. */
  function perKwh(p, kwUsed, kwhSession) {
    if (!p) return null;
    if (p.free) return 0;
    let v = p.kwh != null ? p.kwh : null;
    if (p.min != null && kwUsed) v = (v || 0) + p.min * 60 / kwUsed;
    if (p.session != null && kwhSession) v = (v || 0) + p.session / kwhSession;
    return v;
  }
  /** Niveau de prix : bon marché / moyen / cher (repères France 2026 : AC ~0,30–0,45 €/kWh, DC ~0,45–0,65 €/kWh). */
  function priceLevel(eurKwh, dc) {
    if (eurKwh == null) return null;
    if (eurKwh === 0) return { id: 'free', label: 'Gratuit', sign: '0 €' };
    const [a, b] = dc ? [0.45, 0.62] : [0.32, 0.46];
    return eurKwh <= a ? { id: 'cheap', label: 'Bon marché', sign: '€' } : eurKwh <= b ? { id: 'mid', label: 'Prix moyen', sign: '€€' } : { id: 'high', label: 'Cher', sign: '€€€' };
  }
  /** Estimation 20 → 80 % pour le véhicule réglé. */
  function estimate(vehicle, stationKw, price) {
    const v = vehicle || {}, cap = +v.cap || 50;
    const dc = stationKw > 22.5, carMax = dc ? (+v.maxKw || 100) : (+v.acKw || 11);
    const kw = Math.min(stationKw || carMax, carMax);
    const kwh = cap * 0.6;
    const eff = dc ? 0.72 : 0.92;                                          // la charge DC ralentit au-delà de ~50 %
    const minutes = kw ? Math.round(kwh / (kw * eff) * 60) : null;
    const pk = perKwh(price, kw * eff, kwh);
    return { kwh: Math.round(kwh), kw: Math.round(kw), minutes, cost: pk != null ? Math.round(pk * kwh * 100) / 100 : null, perKwh: pk };
  }
  /** Prises (libellés) d'après les tags OSM. */
  const SOCKETS = { type2_combo: 'CCS Combo 2', chademo: 'CHAdeMO', type2: 'Type 2', type2_cable: 'Type 2 (câble)', type3c: 'Type 3c', typee: 'Domestique (E/F)', schuko: 'Domestique (E/F)', tesla_supercharger: 'Tesla', tesla_supercharger_ccs: 'CCS (Tesla)' };
  function fromOsm(t) {
    t = t || {};
    const sockets = [];
    for (const k of Object.keys(t)) {
      const m = /^socket:([a-z0-9_]+)$/.exec(k); if (!m || !SOCKETS[m[1]]) continue;
      const out = t[`socket:${m[1]}:output`];
      sockets.push({ type: SOCKETS[m[1]], n: /^\d+$/.test(t[k]) ? +t[k] : null, kw: out ? (/(\d+(?:[.,]\d+)?)/.exec(out) ? num(/(\d+(?:[.,]\d+)?)/.exec(out)[1]) * (/\bw\b/i.test(out) && !/kw/i.test(out) ? 0.001 : 1) : null) : null });
    }
    const pay = [];
    if (/yes/.test(t['payment:credit_cards'] || t['payment:debit_cards'] || t['payment:contactless'] || '')) pay.push('Carte bancaire');
    if (/yes/.test(t['authentication:app'] || '')) pay.push('Application');
    if (/yes/.test(t['authentication:membership_card'] || t['authentication:nfc'] || '')) pay.push('Badge / carte');
    return {
      operator: t.operator || '', network: t.network || '', brand: t.brand || '', name: t.name || '', ref: t['ref:EU:EVSE'] || t.ref || '',
      sockets, fee: t.fee === 'no' ? false : t.fee === 'yes' ? true : null, price: parsePrice(t.charge || t['charge:conditional'] || (t.fee === 'no' ? 'gratuit' : '')),
      hours: t.opening_hours || '', pay, access: t.access || '',
    };
  }
  const yes = (v) => /^(true|1|oui|yes|vrai)$/i.test(String(v == null ? '' : v).trim());
  /** Regroupe les lignes IRVE (une ligne = un point de charge) en une station. */
  function fromIrve(rows) {
    if (!rows || !rows.length) return null;
    const r0 = rows[0], pdc = rows.length;
    const kws = rows.map((r) => num(r.puissance_nominale)).filter((x) => isFinite(x) && x > 0).map((x) => (x > 1000 ? x / 1000 : x));
    const count = (k) => rows.filter((r) => yes(r[k])).length;
    const sockets = [['prise_type_combo_ccs', 'CCS Combo 2'], ['prise_type_chademo', 'CHAdeMO'], ['prise_type_2', 'Type 2'], ['prise_type_ef', 'Domestique (E/F)'], ['prise_type_autre', 'Autre']]
      .map(([k, l]) => ({ type: l, n: count(k) })).filter((s) => s.n);
    const pay = [];
    if (rows.some((r) => yes(r.paiement_cb))) pay.push('Carte bancaire');
    if (rows.some((r) => yes(r.paiement_acte))) pay.push('Paiement à l’acte (sans abonnement)');
    if (rows.some((r) => yes(r.paiement_autre))) pay.push('Badge / application');
    const tarif = Array.from(new Set(rows.map((r) => (r.tarification || '').trim()).filter(Boolean))).join(' · ');
    return {
      enseigne: r0.nom_enseigne || '', operator: r0.nom_operateur || '', amenageur: r0.nom_amenageur || '', station: r0.nom_station || '',
      ref: r0.id_station_itinerance || '', address: r0.adresse_station || '', phone: r0.telephone_operateur || '', contact: r0.contact_operateur || '',
      pdc, kwMax: kws.length ? Math.max(...kws) : 0, kwMin: kws.length ? Math.min(...kws) : 0, sockets,
      free: rows.every((r) => yes(r.gratuit)), price: parsePrice(tarif), tarif, pay,
      access: r0.condition_acces || '', hours: r0.horaires || '', reservation: rows.some((r) => yes(r.reservation)), pmr: r0.accessibilite_pmr || '',
      updated: rows.map((r) => r.date_maj).filter(Boolean).sort().pop() || '',
    };
  }
  /** Clé de réseau pour la vérification IA quotidienne. */
  const networkKey = (name, dc) => String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + (dc ? '|dc' : '|ac');
  /** Extrait le JSON d'une réponse texte de l'IA (bloc ```json … ``` ou premier objet). */
  function parseAiJson(text) {
    const s = String(text || '');
    const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
    const body = m ? m[1] : (s.indexOf('{') >= 0 ? s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1) : '');
    try { return JSON.parse(body); } catch (e) { return null; }
  }

  /* 9.1 : affluence probable d'une borne (estimation — aucune donnée d'occupation en temps réel n'est publique).
     Heures de pointe de la recharge : fins d'après-midi en semaine, retours du dimanche soir, départs du samedi ;
     les bornes rapides (≥ 50 kW) et les petites stations (≤ 2 points) saturent plus vite. → { level 0..3, why } */
  function busyGuess(date, kw, points) {
    const d = date || new Date(), day = d.getDay(), h = d.getHours() + d.getMinutes() / 60;
    let level = 0; const why = [];
    if (day >= 1 && day <= 5 && h >= 17 && h < 20) { level += 2; why.push('fin de journée en semaine'); }
    else if (day >= 1 && day <= 5 && h >= 7.5 && h < 9.5) { level += 1; why.push('heure de pointe du matin'); }
    if (day === 5 && h >= 15 && h < 21) { level += 1; why.push('vendredi, départs en week-end'); }
    if (day === 6 && h >= 9 && h < 13) { level += 1; why.push('samedi matin'); }
    if (day === 0 && h >= 15 && h < 21) { level += 2; why.push('retours du dimanche'); }
    if (h >= 22 || h < 6) { level = Math.max(0, level - 2); why.push('nuit'); }
    if ((kw || 0) >= 50 && level) { level += 1; why.push('recharge rapide très demandée'); }
    if (points && points <= 2 && level) { level += 1; why.push(`seulement ${points} point${points > 1 ? 's' : ''} de charge`); }
    return { level: Math.min(3, level), why };
  }
  const api = { speedClass, parsePrice, perKwh, priceLevel, estimate, fromOsm, fromIrve, networkKey, parseAiJson, busyGuess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Charger = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo, { $, esc, fmtDist, toast, store } = UI;

  /* --- cache IndexedDB --- */
  const DB = {
    _db: null,
    open() {
      if (this._db) return this._db;
      this._db = new Promise((res) => { try { const rq = indexedDB.open('rf-ev', 1); rq.onupgradeneeded = () => { ['irve', 'ai'].forEach((n) => rq.result.createObjectStore(n)); }; rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch (e) { res(null); } });
      return this._db;
    },
    async get(st, k) { const d = await this.open(); if (!d) return null; return new Promise((res) => { try { const r = d.transaction(st).objectStore(st).get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } }); },
    async put(st, k, v) { const d = await this.open(); if (!d) return; try { d.transaction(st, 'readwrite').objectStore(st).put(v, k); } catch (e) { /* quota */ } },
  };

  /* --- base nationale IRVE (API tabulaire data.gouv.fr) --- */
  const TAB = 'https://tabular-api.data.gouv.fr/api/resources/';
  const DEFAULT_RES = 'eb76d20a-8501-400e-b336-d85724de5435';
  const COLS = 'nom_amenageur,nom_operateur,telephone_operateur,contact_operateur,nom_enseigne,id_station_itinerance,nom_station,adresse_station,nbre_pdc,id_pdc_itinerance,puissance_nominale,prise_type_ef,prise_type_2,prise_type_combo_ccs,prise_type_chademo,prise_type_autre,gratuit,paiement_acte,paiement_cb,paiement_autre,tarification,condition_acces,reservation,horaires,accessibilite_pmr,date_maj,consolidated_latitude,consolidated_longitude';
  async function irveResource(force) {
    const c = store.get('ev.irveRes', null);
    if (!force && c && Date.now() - c.t < 7 * 86400e3) return c.id;
    // recherche du fichier consolidé le plus récent (la base change d'emplacement fin 2026)
    try {
      const j = await Sources.jfetch('https://www.data.gouv.fr/api/1/datasets/?q=' + encodeURIComponent('IRVE bornes de recharge consolidé') + '&page_size=8', {}, 12000);
      let best = null;
      for (const d of j.data || []) for (const r of d.resources || []) {
        const sch = (r.schema && r.schema.name) || '';
        if (/schema-irve-statique/.test(sch) && /csv/i.test(r.format || '') && (!best || (r.filesize || 0) > (best.filesize || 0))) best = r;
      }
      if (best && (best.filesize || 0) > 50e6) { store.set('ev.irveRes', { id: best.id, t: Date.now() }); return best.id; }
    } catch (e) { /* hors ligne */ }
    store.set('ev.irveRes', { id: DEFAULT_RES, t: Date.now() });
    return DEFAULT_RES;
  }
  async function irveNear(lat, lon) {
    const key = lat.toFixed(4) + ',' + lon.toFixed(4);
    const c = await DB.get('irve', key);
    if (c && Date.now() - c.t < 7 * 86400e3) return c.rows;
    if (!navigator.onLine) return c ? c.rows : null;
    const q = (res) => `${TAB}${res}/data/?consolidated_latitude__greater=${(lat - 0.0012).toFixed(5)}&consolidated_latitude__less=${(lat + 0.0012).toFixed(5)}&consolidated_longitude__greater=${(lon - 0.0018).toFixed(5)}&consolidated_longitude__less=${(lon + 0.0018).toFixed(5)}&page_size=50&columns=${COLS}`;
    let res = await irveResource(false), j;
    try { j = await Sources.jfetch(q(res), {}, 12000); } catch (e) { res = await irveResource(true); j = await Sources.jfetch(q(res), {}, 12000); }
    const all = (j && j.data) || [];
    // la station la plus proche, et tous ses points de charge
    const dist = (r) => G.haversine(lat, lon, +r.consolidated_latitude, +r.consolidated_longitude);
    all.sort((a, b) => dist(a) - dist(b));
    const near = all[0] && dist(all[0]) < 120 ? all[0] : null;
    const rows = near ? all.filter((r) => (near.id_station_itinerance && r.id_station_itinerance === near.id_station_itinerance) || dist(r) < 15) : [];
    DB.put('irve', key, { t: Date.now(), rows });
    return rows;
  }
  RF.irveNear = irveNear;

  /* --- vérification IA quotidienne (Gemini + recherche Google) --- */
  async function aiTariff(network, dc, kw, force) {
    const lg = (settings.lang && settings.lang !== 'fr' ? settings.lang : 'fr-FR');
    const k = networkKey(network, dc) + (lg === 'fr-FR' ? '' : '@' + lg);      // 8.3 : une vérification par langue
    const c = await DB.get('ai', k);
    if (!force && c && Date.now() - c.t < 24 * 3600e3) return c;
    const go = RF.geminiOpts ? RF.geminiOpts() : {};   // 8.1 : Gemini (recherche web), sinon OpenAI / DeepSeek
    if (!AI.hasAnyKey(go) || !navigator.onLine || !network) return c || null;
    const prompt = `Borne de recharge en France, réseau / enseigne : « ${network} », ${dc ? `charge rapide DC ${kw ? '(' + Math.round(kw) + ' kW)' : ''}` : `charge AC ${kw ? '(' + Math.round(kw) + ' kW)' : ''}`}.
Cherche sur le web les tarifs ACTUELS (date du jour : ${new Date().toLocaleDateString('fr-FR')}) de ce réseau pour ce type de charge.
Réponds UNIQUEMENT par un bloc \`\`\`json avec :
{"reseau": "...", "gestionnaire": "société qui exploite le réseau", "prix_kwh_sans_abonnement": nombre ou null, "prix_minute": nombre ou null, "frais_session": nombre ou null,
 "penalite_occupation": "texte court ou null", "paiement": ["carte bancaire", "application …", "badge …"],
 "moins_cher": [{"nom": "carte ou application", "prix_kwh": nombre ou null, "conditions": "abonnement, etc."}],
 "remarques": "une phrase", "fiabilite": "haute|moyenne|faible"}
Prix en euros TTC. N'invente rien : si tu ne trouves pas, mets null et fiabilite "faible".`;
    const j = await AI.generate(Object.assign({}, go, { timeoutMs: 30000, kind: 'bornes', jsonOut: true }), { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.1, maxOutputTokens: 900 } });
    const cand = j && j.candidates && j.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');
    const data = parseAiJson(text);
    const gm = cand && (cand.groundingMetadata || cand.grounding_metadata);
    const sources = ((gm && (gm.groundingChunks || gm.grounding_chunks)) || []).map((x) => x.web).filter(Boolean).map((w) => ({ title: w.title || w.uri, uri: w.uri })).slice(0, 5);
    if (!data) throw new Error('réponse IA illisible');
    const v = { t: Date.now(), data, sources, grounded: sources.length > 0, network, dc };
    DB.put('ai', k, v);
    const recent = store.get('ev.recent', []).filter((x) => x.k !== k); recent.unshift({ k, network, dc, kw }); store.set('ev.recent', recent.slice(0, 8));
    RF.log && RF.log('bornes', `tarifs vérifiés par l’IA : ${network} (${dc ? 'DC' : 'AC'})${v.grounded ? ', ' + sources.length + ' sources' : ', sans source'}`);
    return v;
  }
  RF.evAiTariff = aiTariff;
  // une fois par jour : les réseaux consultés récemment sont revérifiés en arrière-plan (3 au plus)
  setTimeout(async () => {
    if (!navigator.onLine || !(settings.gemini && settings.gemini.key) || settings.evDaily === false || settings.aiEco !== false) return;   // 7.5 : économie d'IA → vérification à l'ouverture de la fiche seulement
    for (const r of store.get('ev.recent', []).slice(0, 3)) { try { await aiTariff(r.network, r.dc, r.kw, false); } catch (e) { /* suivant */ } }
  }, 45000);

  /* --- liste « Bornes de recharge » : filtres rapides (style Naver / Kakao) et couleur selon la puissance --- */
  const CLS_COLOR = { slow: '#2563eb', ac: '#2563eb', fast: '#f08c00', ultra: '#e03131', unknown: '#7d8aa3' };
  const compatOf = (p) => {
    const v = settings.vehicle || {}, c = v.connectors || ['ccs', 'type2'], t = p.tags || {};
    const has = { ccs: !!t['socket:type2_combo'], type2: !!(t['socket:type2'] || t['socket:type2_cable']), chademo: !!t['socket:chademo'] };
    if (!has.ccs && !has.type2 && !has.chademo) return null;                // prises non renseignées
    return c.some((k) => has[k]);
  };
  const netOf = (p) => ((p.tags || {}).network || (p.tags || {}).brand || p.op || '').trim();
  /** 7.2.1 : ajoute à la liste OSM les bornes de la base nationale (Belib’…) qui n'y figurent pas. */
  function mergeIrve(list) {
    if (list._irve) return list;
    const c = RF.near ? RF.near() : S.me, irve = (RF.src && RF.src.raw && RF.src.raw.irve) || [];
    const out = list.slice();
    for (const e of irve) {
      const d = c ? G.haversine(c.lat, c.lon, e.lat, e.lon) : 0; if (d > 10000) continue;
      const dup = out.find((p) => G.haversine(p.lat, p.lon, e.lat, e.lon) < 35);
      if (dup) { dup.tags = Object.assign({}, e.meta.tags, dup.tags || {}); if (!dup.tags.network && e.meta.network) dup.tags.network = e.meta.network; continue; }
      out.push({ id: e.id, cat: 'charger', name: e.text.split(' · ')[0], lat: e.lat, lon: e.lon, kw: e.meta.kw, ports: e.meta.ports, op: e.meta.op, tags: e.meta.tags, d, icon: '🔋' });
    }
    out.sort((a, b) => a.d - b.d); out._irve = true;
    return out;
  }
  RF.renderChargerList = function () {
    S.catAll = mergeIrve(S.catAll || []);
    const all = S.catAll, f = store.get('ev.filter', { fast: false, ccs: false, compat: false, net: '' });
    const list = all.filter((p) => (!f.fast || (p.kw || 0) >= 50) && (!f.ccs || !!(p.tags || {})['socket:type2_combo']) && (!f.compat || compatOf(p) !== false) && (!f.net || netOf(p).toLowerCase() === f.net.toLowerCase()));
    S.catList = list;
    MapView.setPlaces(list.map((p, i) => ({ id: p.id, lat: p.lat, lon: p.lon, img: MapView.pin('🔋', CLS_COLOR[speedClass(p.kw).id], '#ffffff', i === 0) })));
    const chip = (k, label) => `<button class="chip ${f[k] ? 'on' : ''}" data-f="${k}" aria-pressed="${!!f[k]}">${label}</button>`;
    const rows = list.slice(0, 15).map((p, i) => {
      const c = speedClass(p.kw), pr = parsePrice((p.tags || {}).charge);
      const info = [c.short + (p.kw ? ' ' + Math.round(p.kw) + ' kW' : ''), p.ports ? p.ports + ' pts' : '', p.op || (p.tags || {}).network || '', pr && pr.kwh != null ? fmtE(pr.kwh, '/kWh') : pr && pr.free ? 'Gratuit' : ''].filter(Boolean).join(' · ');
      const nm = netOf(p) && !p.name.includes(netOf(p)) ? `${netOf(p)} · ${p.name}` : p.name;
      return `<div class="sg" data-i="${i}" style="padding:10px 4px"><div class="ic" style="color:${CLS_COLOR[c.id]}">⚡</div><div class="tx"><b>${esc(nm)}</b><span>${esc(info)}</span></div><div class="go">${fmtDist(p.d)}</div></div>`;
    }).join('') || '<div class="note" style="padding:10px 4px">Aucune borne ne correspond aux filtres.</div>';
    RF.showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">🔌 Bornes de recharge</div><button class="round" id="cl-x" aria-label="Fermer" data-icon="close"></button></div>
      <div class="ev-filters">${chip('fast', '⚡ Rapide ≥ 50 kW')}${chip('ccs', '🔌 CCS')}${chip('compat', '✓ ' + esc((settings.vehicle && settings.vehicle.name) || 'Mon véhicule'))}</div>
      <div class="ev-filters">${(() => { const cnt = {}; all.forEach((p) => { const n = netOf(p); if (n) cnt[n] = (cnt[n] || 0) + 1; }); return Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, k]) => `<button class="chip ${f.net && f.net.toLowerCase() === n.toLowerCase() ? 'on' : ''}" data-net="${esc(n)}">${esc(n)} · ${k}</button>`).join(''); })()}</div>
      <div class="sheet-sub"><span style="color:${CLS_COLOR.ac}">●</span> lente / accélérée &nbsp;<span style="color:${CLS_COLOR.fast}">●</span> rapide &nbsp;<span style="color:${CLS_COLOR.ultra}">●</span> ultra-rapide &nbsp;<span style="color:${CLS_COLOR.unknown}">●</span> inconnue</div>
      <div id="cl-list">${rows}</div>`);
    $('#cl-x').onclick = () => RF.closePlace();
    $('#cl-list').onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) RF.showPlace(S.catList[+r.dataset.i]); };
    document.querySelectorAll('.ev-filters [data-net]').forEach((b) => (b.onclick = () => { const g = store.get('ev.filter', {}); g.net = g.net === b.dataset.net ? '' : b.dataset.net; store.set('ev.filter', g); RF.renderChargerList(); }));
    document.querySelectorAll('.ev-filters [data-f]').forEach((b) => (b.onclick = () => { const g = store.get('ev.filter', {}); g[b.dataset.f] = !g[b.dataset.f]; store.set('ev.filter', g); RF.renderChargerList(); }));
  };

  /* --- fiche --- */
  const fmtE = (v, unit) => (v == null ? '' : v.toFixed(2).replace('.', ',') + ' €' + (unit || ''));
  function socketsHtml(list) { return list.map((s) => `<span class="badge2">🔌 ${esc(s.type)}${s.n ? ' ×' + s.n : ''}${s.kw ? ' · ' + Math.round(s.kw) + ' kW' : ''}</span>`).join(''); }

  /** Ouvre la fiche complète d'une borne. base : { name, lat, lon, kw, ports, op, tags, ocm } */
  RF.showChargerSheet = async function (base) {
    const lat = base.lat, lon = base.lon;
    S.place = null; S.eventSel = base;
    MapView.setSelected && MapView.setSelected({ lat, lon, img: MapView.pin('🔋', '#2e9d5b', '#fff', true) });
    const osm = fromOsm(base.tags);
    const st = { irve: null, ai: null, aiErr: '', loadingIrve: true, loadingAi: false };
    const render = () => {
      const ir = st.irve;
      const kw = (ir && ir.kwMax) || base.kw || Math.max(0, ...osm.sockets.map((s) => s.kw || 0));
      const cls = speedClass(kw);
      const title = (ir && (ir.enseigne || ir.station)) || osm.brand || osm.network || osm.name || base.name || 'Borne de recharge';
      const who = [ir && ir.operator ? 'Opérateur : ' + ir.operator : osm.operator ? 'Opérateur : ' + osm.operator : base.op ? 'Opérateur : ' + base.op : '', ir && ir.amenageur && ir.amenageur !== ir.operator ? 'Aménageur : ' + ir.amenageur : '', osm.network && (!ir || osm.network !== ir.enseigne) ? 'Réseau : ' + osm.network : ''].filter(Boolean);
      const d = S.me ? G.haversine(S.me.lat, S.me.lon, lat, lon) : null;
      const offPrice = ir && (ir.free ? { free: true, raw: 'Gratuit' } : ir.price) || osm.price;
      const ai = st.ai && st.ai.data;
      const aiPrice = ai && (ai.prix_kwh_sans_abonnement != null || ai.prix_minute != null) ? { kwh: ai.prix_kwh_sans_abonnement, min: ai.prix_minute, session: ai.frais_session, raw: '' } : null;
      const price = offPrice && (offPrice.free || offPrice.kwh != null || offPrice.min != null) ? offPrice : aiPrice || offPrice;
      const est = estimate(settings.vehicle, kw, price);
      const lvl = priceLevel(est.perKwh, cls.dc);
      const sockets = ir && ir.sockets.length ? ir.sockets.map((s) => Object.assign({}, s, { kw: null })) : osm.sockets;
      const v = settings.vehicle || {};
      const compatible = !sockets.length ? null : sockets.some((s) => (/CCS/.test(s.type) && (v.connectors || []).includes('ccs')) || (/Type 2/.test(s.type) && (v.connectors || []).includes('type2')) || (/CHAdeMO/.test(s.type) && (v.connectors || []).includes('chademo')));
      RF.showSheet(`<div class="grab"></div><div class="ev7">
        <div class="row"><div class="sheet-title">🔌 ${esc(title)}</div>${lvl ? `<span class="ev-lvl ${lvl.id}" title="${esc(lvl.label)}">${esc(lvl.sign)}</span>` : ''}</div>
        <div class="sheet-sub">${who.map(esc).join(' · ') || 'Opérateur non renseigné'}</div>
        <div class="sheet-sub">${d != null ? esc(fmtDist(d)) : ''}${ir && ir.address ? ' · ' + esc(ir.address) : ''}</div>
        <div class="ev-badges"><span class="badge2 ev-cls ${cls.id}">⚡ ${esc(cls.label)}${kw ? ' · ' + Math.round(kw) + ' kW' + (ir && ir.kwMin && ir.kwMin !== ir.kwMax ? ' (' + Math.round(ir.kwMin) + '–' + Math.round(ir.kwMax) + ')' : '') : ''}</span>${(ir && ir.pdc) || base.ports ? `<span class="badge2">${(ir && ir.pdc) || base.ports} point${((ir && ir.pdc) || base.ports) > 1 ? 's' : ''} de charge</span>` : ''}${compatible === true ? '<span class="badge2 ok">✓ Compatible ' + esc(v.name || 'véhicule') + '</span>' : compatible === false ? '<span class="badge2 bad">✗ Prises non compatibles</span>' : ''}</div>
        ${sockets.length ? `<div class="ev-badges">${socketsHtml(sockets)}</div>` : ''}
        <div class="ev-card"><div class="lbl">💶 TARIF</div>
          ${price && price.free ? '<div class="ev-price">Gratuit</div>' : price && (price.kwh != null || price.min != null) ? `<div class="ev-price">${[price.kwh != null ? fmtE(price.kwh, '/kWh') : '', price.min != null ? fmtE(price.min, '/min') : '', price.session != null ? fmtE(price.session, ' / session') : ''].filter(Boolean).join(' + ')}${lvl ? ` <small>· ${esc(lvl.label)}</small>` : ''}</div>` : '<div class="note">Tarif non publié par l’opérateur.</div>'}
          ${ir && ir.tarif ? `<div class="note">Tarif déclaré : « ${esc(ir.tarif.slice(0, 220))} »</div>` : osm.price && osm.price.raw ? `<div class="note">Tarif (OpenStreetMap) : « ${esc(osm.price.raw)} »</div>` : ''}
          ${est.minutes ? `<div class="ev-est">🚗 ${esc(v.name || 'Votre véhicule')} · 20 → 80 % : <b>${est.kwh} kWh</b> en <b>≈ ${est.minutes} min</b> (${est.kw} kW max)${est.cost != null ? ` pour <b>≈ ${fmtE(est.cost)}</b>` : ''}</div>` : ''}
          ${(ir && ir.pay.length) || osm.pay.length ? `<div class="note">Paiement : ${esc(((ir && ir.pay.length ? ir.pay : osm.pay)).join(' · '))}</div>` : ''}
        </div>
        <div class="ev-card ai"><div class="lbl">✨ VÉRIFICATION IA DU JOUR <span>${ai ? '<button class="linkbtn" id="ev-ai-listen">🔊 Écouter</button>' : ''}<button class="linkbtn" id="ev-ai-refresh">${st.loadingAi ? '…' : 'Actualiser'}</button></span></div>
          ${st.loadingAi ? '<div class="typing">Recherche des tarifs actuels</div>' : ai ? `
            ${ai.gestionnaire ? `<div>Gestionnaire : <b>${esc(ai.gestionnaire)}</b></div>` : ''}
            <div>Sans abonnement : <b>${[ai.prix_kwh_sans_abonnement != null ? fmtE(+ai.prix_kwh_sans_abonnement, '/kWh') : '', ai.prix_minute != null ? fmtE(+ai.prix_minute, '/min') : '', ai.frais_session != null ? fmtE(+ai.frais_session, ' / session') : ''].filter(Boolean).join(' + ') || 'non trouvé'}</b></div>
            ${ai.penalite_occupation ? `<div class="note">Occupation : ${esc(ai.penalite_occupation)}</div>` : ''}
            ${(ai.moins_cher || []).length ? `<div style="margin-top:6px"><b>Moins cher avec :</b>${ai.moins_cher.slice(0, 3).map((m) => `<div class="ev-alt">💳 ${esc(m.nom || '')}${m.prix_kwh != null ? ' · ' + fmtE(+m.prix_kwh, '/kWh') : ''}${m.conditions ? ` <small>(${esc(m.conditions)})</small>` : ''}</div>`).join('')}</div>` : ''}
            ${ai.remarques ? `<div class="note">${esc(ai.remarques)}</div>` : ''}
            <div class="note">Vérifié le ${new Date(st.ai.t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · fiabilité ${esc(ai.fiabilite || '?')}${st.ai.grounded ? '' : ' · sans source web : à confirmer'}. Indicatif : le prix exact s’affiche sur la borne ou l’application avant de payer.</div>
            ${st.ai.sources.length ? `<div class="ev-src">${st.ai.sources.map((s) => `<a href="${esc(s.uri)}" target="_blank" rel="noopener">${esc((s.title || '').slice(0, 40))}</a>`).join('')}</div>` : ''}`
            : `<div class="note">${esc(st.aiErr || (settings.gemini && settings.gemini.key ? 'Pas encore vérifié aujourd’hui.' : 'Ajoutez une clé Gemini (Réglages) pour une vérification quotidienne des tarifs.'))}</div>`}
        </div>
        <div class="ev-card busy"><div class="lbl">🕒 AFFLUENCE PROBABLE (IA)</div>${st.busy ? `<div class="ev-busy l${st.busy.level}">${esc(st.busy.text)}</div>${st.busy.alt ? `<div class="ev-alt" id="ev-busy-alt">🔁 ${esc(st.busy.alt.label)}</div>` : ''}<div class="note">${esc(RF.t ? RF.t('Estimation selon l’heure, le jour et le lieu (pas de donnée d’occupation en direct).') : 'Estimation selon l’heure, le jour et le lieu (pas de donnée d’occupation en direct).')}</div>` : '<div class="typing">…</div>'}</div>
        <div class="ev-card"><div class="lbl">ℹ️ INFORMATIONS</div>
          ${ir && ir.ref ? `<div>Référence : <b>${esc(ir.ref)}</b></div>` : osm.ref ? `<div>Référence : <b>${esc(osm.ref)}</b></div>` : ''}
          ${(ir && ir.hours) || osm.hours ? `<div>Horaires : ${esc((ir && ir.hours) || osm.hours)}</div>` : ''}
          ${ir && ir.access ? `<div>Accès : ${esc(ir.access)}${ir.reservation ? ' · réservation possible' : ''}</div>` : ''}
          ${ir && ir.phone ? `<div>Assistance : <a href="tel:${esc(ir.phone.replace(/\s/g, ''))}">${esc(ir.phone)}</a></div>` : ''}
          <div class="note">${st.loadingIrve ? 'Consultation de la base nationale des bornes…' : ir ? `Source : base nationale IRVE (data.gouv.fr)${ir.updated ? ', mise à jour ' + esc(ir.updated) : ''}` : 'Borne absente de la base nationale : informations OpenStreetMap / Open Charge Map.'}</div>
        </div>
        <div class="sheet-actions">${S.mode === 'nav' ? '<button class="btn" id="ev-stop">➕ Étape</button>' : ''}<button class="btn primary" id="ev-go">Y aller</button><button class="round" id="ev-x" aria-label="Fermer" data-icon="close"></button></div></div>`);
      $('#ev-x').onclick = () => RF.closePlace();
      $('#ev-go').onclick = () => { if (S.mode === 'nav') { RF.addStopDuringNav({ name: title, lat, lon }); RF.closePlace(); return; } RF.previewTo({ name: title, sub: 'Borne de recharge', lat, lon, icon: '🔌' }); };
      const sb = $('#ev-stop'); if (sb) sb.onclick = () => { RF.addStopDuringNav({ name: title, lat, lon }); RF.closePlace(); toast('Étape ajoutée : ' + title); };
      $('#ev-ai-refresh').onclick = () => runAi(true);
      const ba = $('#ev-busy-alt'); if (ba && st.busy && st.busy.alt) ba.onclick = () => RF.showChargerSheet(st.busy.alt.base);
      const lb = $('#ev-ai-listen');
      if (lb) lb.onclick = () => {
        const a = st.ai.data, parts = [`${title}.`];
        if (a.prix_kwh_sans_abonnement != null) parts.push(`Sans abonnement, environ ${String(a.prix_kwh_sans_abonnement).replace('.', ',')} euro le kilowattheure.`);
        if (a.prix_minute != null) parts.push(`${String(a.prix_minute).replace('.', ',')} euro la minute.`);
        if ((a.moins_cher || [])[0]) parts.push(`Moins cher avec ${a.moins_cher[0].nom}${a.moins_cher[0].prix_kwh != null ? ', environ ' + String(a.moins_cher[0].prix_kwh).replace('.', ',') + ' euro le kilowattheure' : ''}.`);
        if (est.minutes) parts.push(`Pour passer de 20 à 80 %, comptez environ ${est.minutes} minutes${est.cost != null ? ' et ' + String(Math.round(est.cost)) + ' euros' : ''}.`);
        UI.Speech.unlock(); (RF.narrate || UI.Speech.speak.bind(UI.Speech))(parts.join(' '), { interrupt: true });
      };
      st.title = title; st.kw = kw; st.cls = cls;
    };
    let alive = true; const token = {}; RF._evSheet = token;
    const still = () => alive && RF._evSheet === token && document.querySelector('.ev7');
    async function runAi(force) {
      const net = (st.irve && (st.irve.enseigne || st.irve.operator)) || osm.network || osm.brand || osm.operator || base.op;
      if (!net) { st.aiErr = 'Réseau inconnu : impossible de vérifier les tarifs.'; if (still()) render(); return; }
      st.loadingAi = true; if (still()) render();
      try { st.ai = await aiTariff(net, !!(st.cls && st.cls.dc), st.kw, force); if (!st.ai) st.aiErr = settings.gemini && settings.gemini.key ? 'Vérification impossible (hors ligne ?).' : ''; }
      catch (e) { st.aiErr = 'Vérification impossible aujourd’hui : ' + (e.message || e); }
      st.loadingAi = false; if (still()) render();
    }
    render();
    try { st.irve = fromIrve(await irveNear(lat, lon)); } catch (e) { RF.log && RF.log('bornes', 'base nationale indisponible : ' + (e.message || e)); }
    st.loadingIrve = false;
    if (!still()) return;
    render();
    runAi(false);
    busy().catch(() => {});
    setTimeout(() => { alive = !!document.querySelector('.ev7'); }, 0);
    /* 9.1 : affluence probable + alternative avec plus de points à moins de 15 km */
    async function busy() {
      const now = new Date(), pts = (st.irve && st.irve.pdc) || base.ports || 0;
      const g = busyGuess(now, st.kw, pts);
      let alt = null;
      if (g.level >= 2) {
        const cands = (S.fused || []).filter((e) => e.type === 'charger' && G.haversine(lat, lon, e.lat, e.lon) < 15000 && G.haversine(lat, lon, e.lat, e.lon) > 80)
          .map((e) => ({ e, p: (e.meta && (e.meta.ports || e.meta.pdc)) || e.ports || 0, kw: (e.meta && e.meta.kw) || e.kw || 0 }))
          .filter((x) => x.p > Math.max(pts, 3) && (!st.kw || x.kw >= Math.min(50, st.kw * 0.7))).sort((a, b) => b.p - a.p);
        if (cands[0]) { const c = cands[0], dk = Math.round(G.haversine(lat, lon, c.e.lat, c.e.lon) / 100) / 10; alt = { label: `${c.e.text || 'Borne'} : ${c.p} points, à ${String(dk).replace('.', ',')} km`, base: { name: c.e.text, lat: c.e.lat, lon: c.e.lon, tags: (c.e.meta && c.e.meta.tags) || {}, kw: c.kw, ports: c.p }, n: c.p, km: dk } };
      }
      const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
      const LVL = ['Affluence probablement faible', 'Affluence probablement modérée', 'Souvent chargée à cette heure', 'Souvent saturée à cette heure'];
      let text = `${LVL[g.level]}${g.why.length ? ' (' + g.why.join(', ') + ')' : ''}.`;
      const o = RF.geminiOpts ? RF.geminiOpts() : {};
      if (g.level >= 2 && AI.hasAnyKey(o) && navigator.onLine) {
        // phrase rédigée par l'IA, gardée pour ce créneau (jour + tranche d'heure) : un appel au plus par borne et par créneau
        const slot = `${DAYS[now.getDay()]} ${now.getHours()}h`, ck = { kind: 'affluence', q: `${slot}|${st.title}|${g.level}|${alt ? alt.n : 0}`, poi: `${lat.toFixed(3)},${lon.toFixed(3)}|${slot}` };
        let t = await AI.SemCache.get(ck, 1);
        if (!t) {
          try {
            const j = await AI.generate(Object.assign({}, o, { timeoutMs: 12000, kind: 'affluence' }), {
              systemInstruction: { parts: [{ text: 'Tu aides un conducteur de voiture électrique. À partir des faits fournis, écris UNE phrase (30 mots au plus) qui prévient d’une affluence probable à cette borne et propose l’alternative si elle est donnée. N’invente aucun chiffre. Pas de markdown.' }] },
              contents: [{ role: 'user', parts: [{ text: `Il est ${now.getHours()} h ${String(now.getMinutes()).padStart(2, '0')}, ${DAYS[now.getDay()]}. Borne : ${st.title}, ${Math.round(st.kw || 0)} kW, ${pts || '?'} points. Niveau d’affluence estimé : ${LVL[g.level]} (${g.why.join(', ')}).${alt ? ` Alternative : ${alt.label}.` : ''}` }] }],
              generationConfig: { temperature: 0.3, maxOutputTokens: 70 },
            });
            const c = j && j.candidates && j.candidates[0];
            t = AI.cutSentence(((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim());
            if (t && t.length > 15) AI.SemCache.put(ck, t);
          } catch (e) { t = null; }
        }
        if (t) text = t;
      }
      st.busy = { level: g.level, text, alt };
      if (still()) render();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
