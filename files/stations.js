/* RoadFusion Pulse 7.2 — fiche station-service complète.
 *  • Prix officiels du jour (data.economie.gouv.fr, flux instantané, mis à jour plusieurs fois par jour) : tous les
 *    carburants, date de chaque prix, ruptures, automate 24/24, horaires, services, station d'autoroute.
 *  • Marque / enseigne : OpenStreetMap (le flux officiel ne la donne pas), rapprochée à moins de 160 m.
 *  • « Le moins cher des environs » : comparaison avec les stations à moins de 5 km, pour chaque carburant.
 *  • Conseil IA (Gemini + recherche Google, sources citées) : cartes de fidélité, moyens de paiement, astuces pour
 *    payer moins cher avec cette enseigne. Mis en cache 30 jours par enseigne (les prix, eux, viennent de l'État).
 *  • Liste « Stations-service » : filtre par carburant, tri par prix, la moins chère en vert sur la carte.
 * Calculs (moins cher, horaires du jour, enseigne) indépendants du DOM et testés.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);
  const FUELS = ['Gazole', 'E10', 'SP95', 'SP98', 'E85', 'GPLc'];

  /* ---------------- calculs (purs) ---------------- */
  /** Prix minimum de chaque carburant parmi les stations à moins de `radius` m de `c`. */
  function cheapest(stations, c, radius) {
    const best = {};
    for (const s of stations || []) {
      if (!c || G.haversine(c.lat, c.lon, s.lat, s.lon) > (radius || 5000)) continue;
      for (const [f, v] of Object.entries(s.prices || {})) if (v > 0 && (!best[f] || v < best[f].v)) best[f] = { v, id: s.id };
    }
    return best;
  }
  const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  /** Horaires du jour depuis le champ « horaires » du flux (JSON) : texte court. */
  function hoursToday(h, date) {
    let o = h; if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return ''; } }
    if (!o) return '';
    if (o['@automate-24-24'] === '1' || o.automate_24_24 === '1') { /* on garde le détail du jour s'il existe */ }
    const list = [].concat((o.jour) || []);
    const d = DAYS[(date || new Date()).getDay()];
    const j = list.find((x) => (x['@nom'] || x.nom) === d); if (!j) return '';
    if ((j['@ferme'] || j.ferme) === '1') return 'Fermé aujourd’hui';
    const hs = [].concat(j.horaire || []).map((x) => `${(x['@ouverture'] || x.ouverture || '').replace('.', 'h')}–${(x['@fermeture'] || x.fermeture || '').replace('.', 'h')}`).filter((x) => x !== '–');
    return hs.length ? 'Aujourd’hui ' + hs.join(', ') : '';
  }
  /** 9.1 : ouverte maintenant ? (horaires officiels ; automate 24/24 = toujours) → true / false / null (inconnu) */
  function openNow(h, auto24, date) {
    if (auto24) return true;
    let o = h; if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return null; } }
    if (!o) return null;
    if (o['@automate-24-24'] === '1' || o.automate_24_24 === '1') return true;
    const d = date || new Date(), j = [].concat(o.jour || []).find((x) => (x['@nom'] || x.nom) === DAYS[d.getDay()]);
    if (!j) return null;
    if ((j['@ferme'] || j.ferme) === '1') return false;
    const hs = [].concat(j.horaire || []); if (!hs.length) return null;
    const now = d.getHours() * 60 + d.getMinutes(), mm = (s) => { const m = /(\d{1,2})[.:h](\d{2})/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
    return hs.some((x) => { const a = mm(x['@ouverture'] || x.ouverture), b = mm(x['@fermeture'] || x.fermeture); return a != null && b != null && (b > a ? now >= a && now < b : now >= a || now < b); });
  }
  /** Enseigne lisible depuis les tags OSM. */
  function brandOf(t) { t = t || {}; return t.brand || t.operator || t.name || ''; }

  /* 8.2 : cache des prix officiels par station (localStorage, 24 h) — une station déjà consultée aujourd'hui
     s'affiche sans nouvel appel à data.economie.gouv.fr, avec l'âge de la donnée. */
  const PRICE_TTL = 24 * 3600e3, PRICE_KEY = 'rf.fuelprice';
  const priceKey = (lat, lon) => (+lat).toFixed(4) + ',' + (+lon).toFixed(4);
  function priceStore(ls) {
    ls = ls || (typeof localStorage !== 'undefined' ? localStorage : null);
    const load = () => { try { return JSON.parse((ls && ls.getItem(PRICE_KEY)) || '{}'); } catch (e) { return {}; } };
    return {
      get(lat, lon, now) { const e = load()[priceKey(lat, lon)]; return e && (now || Date.now()) - e.t < PRICE_TTL ? e : null; },
      put(lat, lon, o, now) {
        const m = load(), t = now || Date.now();
        m[priceKey(lat, lon)] = { t, o };
        Object.keys(m).forEach((k) => { if (t - m[k].t >= PRICE_TTL) delete m[k]; });
        const ks = Object.keys(m); if (ks.length > 150) ks.sort((a, b) => m[a].t - m[b].t).slice(0, ks.length - 150).forEach((k) => delete m[k]);
        try { ls && ls.setItem(PRICE_KEY, JSON.stringify(m)); } catch (e) { /* plein : ignoré */ }
      },
    };
  }
  /** « Mis à jour il y a 3 heures » */
  function updatedAgo(t, now) {
    const min = Math.max(0, Math.round(((now || Date.now()) - t) / 60e3));
    if (min < 60) return min <= 1 ? 'Mis à jour il y a 1 minute' : `Mis à jour il y a ${min} minutes`;
    const h = Math.round(min / 60);
    return `Mis à jour il y a ${h} heure${h > 1 ? 's' : ''}`;
  }
  const api = { FUELS, cheapest, hoursToday, openNow, brandOf, priceStore, updatedAgo, PRICE_TTL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Stations = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, fmtDist, toast, store, Speech } = UI;
  const eur = (v) => v.toFixed(3).replace('.', ',').replace(/0$/, '') + ' €';
  const ago = (t) => { if (!t) return ''; const h = (Date.now() - t) / 3600e3; return h < 1 ? 'il y a ' + Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? 'il y a ' + Math.round(h) + ' h' : 'il y a ' + Math.round(h / 24) + ' j'; };

  /** Station officielle la plus proche (flux déjà chargé, sinon requête ciblée). */
  async function officialNear(lat, lon) {
    let best = null, bd = 160;
    for (const s of (RF.src && RF.src.stations ? RF.src.stations() : [])) { const d = G.haversine(lat, lon, s.lat, s.lon); if (d < bd) { bd = d; best = s; } }
    if (best || !navigator.onLine) return best;
    try {
      const j = await Sources.jfetch(`https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?geofilter.distance=${lat.toFixed(5)},${lon.toFixed(5)},250&limit=5`, {}, 12000);
      const r = (j.results || [])[0]; if (!r) return null;
      const prices = {}, majs = {};
      for (const f of ['gazole', 'sp95', 'sp98', 'e10', 'e85', 'gplc']) if (+r[f + '_prix'] > 0) { const n = { gazole: 'Gazole', sp95: 'SP95', sp98: 'SP98', e10: 'E10', e85: 'E85', gplc: 'GPLc' }[f]; prices[n] = +r[f + '_prix']; majs[n] = Date.parse(r[f + '_maj']) || null; }
      let services = r.services_service; if (typeof services === 'string') services = services.split(/[;,]/);
      return { fromApi: true, id: 'ca' + r.id, lat: +(r.geom ? r.geom.lat : r.latitude), lon: +(r.geom ? r.geom.lon : r.longitude), prices, majs, addr: [r.adresse, r.cp, r.ville].filter(Boolean).join(', '), services: services || [], auto24: /oui/i.test(r.horaires_automate_24_24 || ''), horaires: r.horaires, out: [], pop: r.pop };
    } catch (e) { return null; }
  }

  /* --- conseil IA (30 jours par enseigne) --- */
  async function aiAdvice(brand, force) {
    const lg = (settings.lang && settings.lang !== 'fr' ? settings.lang : 'fr-FR');
    const k = 'fuelai:' + String(brand || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + (lg === 'fr-FR' ? '' : '@' + lg);
    const c = store.get(k, null);
    if (!force && c && Date.now() - c.t < 30 * 86400e3) return c;
    const go = RF.geminiOpts ? RF.geminiOpts() : {};   // 8.1 : Gemini (recherche web), sinon OpenAI / DeepSeek
    if (!AI.hasAnyKey(go) || !navigator.onLine || !brand) return c;
    const prompt = `Tu es un expert en mobilité en France. Enseigne de station-service : « ${brand} ». Cherche des informations récentes et réponds en 2 à 3 phrases courtes, en français : niveau de prix habituel de cette enseigne (plutôt bon marché ou cher), cartes de fidélité ou de paiement utiles, et un conseil concret pour payer moins cher. N'invente aucun chiffre ; pas de markdown.`;
    const j = await AI.generate(Object.assign({}, go, { timeoutMs: 25000, kind: 'stations' }), { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: 300 } });
    const cand = j && j.candidates && j.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('').replace(/```[a-z]*\s*|```/g, '').replace(/[*#]+/g, '').trim();
    if (text.length < 20) throw new Error('réponse IA vide');
    const gm = cand && (cand.groundingMetadata || cand.grounding_metadata);
    const sources = ((gm && (gm.groundingChunks || gm.grounding_chunks)) || []).map((x) => x.web).filter(Boolean).map((w) => ({ title: w.title || w.uri, uri: w.uri })).slice(0, 4);
    const v = { t: Date.now(), text, sources };
    store.set(k, v);
    return v;
  }

  /** Fiche station. base : { name, lat, lon, prices?, tags? } */
  RF.showFuelSheet = async function (base) {
    const lat = base.lat, lon = base.lon, token = {}; RF._fuelSheet = token;
    S.place = null; S.eventSel = base;
    MapView.setSelected && MapView.setSelected({ lat, lon, img: MapView.pin('⛽', '#2e9d5b', '#fff', true) });
    const st = { off: null, loading: true, ai: null, aiErr: '', aiLoading: false };
    const still = () => RF._fuelSheet === token && document.querySelector('.fuel7');
    const render = () => {
      const o = st.off, tags = base.tags || {};
      const brand = brandOf(tags) || base.name || 'Station-service';
      const prices = (o && o.prices) || base.prices || {};
      const me = S.me, d = me ? G.haversine(me.lat, me.lon, lat, lon) : null;
      const best = cheapest(RF.src && RF.src.stations ? RF.src.stations() : [], me || { lat, lon }, 5000);
      const fuels = FUELS.filter((f) => prices[f] != null).concat(Object.keys(prices).filter((f) => !FUELS.includes(f)));
      const out = (o && o.out) || [];
      const rows = fuels.map((f) => {
        const isBest = best[f] && Math.abs(best[f].v - prices[f]) < 0.0005, mine = f === settings.fuelType;
        return `<div class="fu-row${mine ? ' mine' : ''}${isBest ? ' best' : ''}"><span class="fu-n">${esc(f)}</span><span class="fu-p">${eur(prices[f])}</span><span class="fu-m">${isBest ? '<b>Le moins cher à 5 km</b>' : best[f] ? '+' + ((prices[f] - best[f].v) * 100).toFixed(1).replace('.', ',') + ' c' : ''}${o && o.majs && o.majs[f] ? ' · ' + ago(o.majs[f]) : ''}</span></div>`;
      }).join('') + out.map((f) => `<div class="fu-row out"><span class="fu-n">${esc(f)}</span><span class="fu-p">Rupture</span><span class="fu-m"></span></div>`).join('');
      const today = o ? hoursToday(o.horaires) : '';
      const svc = (o && o.services) || [];
      const a = st.ai;
      RF.showSheet(`<div class="grab"></div><div class="fuel7">
        <div class="row"><div class="sheet-title">⛽ ${esc(brand)}</div></div>
        <div class="sheet-sub">${esc((o && o.addr) || base.addr || '')}${d != null ? ' · ' + esc(fmtDist(d)) : ''}</div>
        <div class="ev-badges">${o && o.auto24 ? '<span class="badge2 ok">🕐 Automate CB 24/24</span>' : ''}${o && o.pop === 'A' ? '<span class="badge2">🛣️ Autoroute</span>' : ''}${today ? `<span class="badge2">${esc(today)}</span>` : tags.opening_hours ? `<span class="badge2">${esc(tags.opening_hours)}</span>` : ''}</div>
        <div class="ev-card"><div class="lbl">💶 PRIX DU JOUR (officiels)</div>${st.cachedAt ? `<div class="note fu-age">🕐 ${esc(updatedAgo(st.cachedAt))}${Date.now() - st.cachedAt > 60e3 ? ' (prix gardés 24 h sur le téléphone)' : ''}</div>` : ''}${rows || `<div class="note">${st.loading ? 'Chargement des prix officiels…' : 'Pas de prix publiés pour cette station.'}</div>`}</div>
        ${svc.length ? `<div class="ev-card"><div class="lbl">🧰 SERVICES</div><div class="ev-badges">${svc.slice(0, 14).map((x) => `<span class="badge2">${esc(x)}</span>`).join('')}</div></div>` : ''}
        <div class="ev-card ai"><div class="lbl">🤖 CONSEIL IA <span>${a ? '<button class="linkbtn" id="fu-listen">🔊 Écouter</button>' : ''}<button class="linkbtn" id="fu-ai">${st.aiLoading ? '…' : a ? 'Actualiser' : 'Demander'}</button></span></div>
          ${st.aiLoading ? '<div class="typing">Recherche</div>' : a ? `<div>${esc(a.text)}</div><div class="note">Conseil du ${new Date(a.t).toLocaleDateString('fr-FR')} (gardé 30 jours).</div>${a.sources.length ? `<div class="ev-src">${a.sources.map((s) => `<a href="${esc(s.uri)}" target="_blank" rel="noopener">${esc((s.title || '').slice(0, 40))}</a>`).join('')}</div>` : ''}` : `<div class="note">${esc(st.aiErr || 'Cartes de fidélité, paiement, astuces pour payer moins cher avec cette enseigne.')}</div>`}
        </div>
        <div class="note" style="margin-top:6px">Prix : data.economie.gouv.fr (flux officiel)${brandOf(tags) ? ' · enseigne : OpenStreetMap' : ''}</div>
        <div class="sheet-actions">${S.mode === 'nav' ? '<button class="btn" id="fu-stop">➕ Étape</button>' : ''}<button class="btn primary" id="fu-go">Y aller</button><button class="round" id="fu-x" aria-label="Fermer" data-icon="close"></button></div></div>`);
      $('#fu-x').onclick = () => RF.closePlace();
      $('#fu-go').onclick = () => { if (S.mode === 'nav') { RF.addStopDuringNav({ name: brand, lat, lon }); RF.closePlace(); return; } RF.previewTo({ name: brand, sub: 'Station-service', lat, lon, icon: '⛽' }); };
      const sb = $('#fu-stop'); if (sb) sb.onclick = () => { RF.addStopDuringNav({ name: brand, lat, lon }); RF.closePlace(); toast('Étape ajoutée : ' + brand); };
      $('#fu-ai').onclick = async () => {
        st.aiLoading = true; render();
        try { st.ai = await aiAdvice(brandOf(tags) || base.name, !!st.ai); if (!st.ai) st.aiErr = settings.gemini && settings.gemini.key ? 'Hors ligne : réessayez plus tard.' : 'Ajoutez une clé Gemini (Réglages).'; }
        catch (e) { st.aiErr = 'Conseil indisponible : ' + (e.message || e); }
        st.aiLoading = false; if (still()) render();
      };
      const lb = $('#fu-listen'); if (lb) lb.onclick = () => { Speech.unlock(); (RF.narrate || Speech.speak.bind(Speech))(`${brand}. ${st.ai.text}`, { interrupt: true }); };
    };
    // conseil déjà en cache : affiché tout de suite, sans appel
    const lg0 = (settings.lang && settings.lang !== 'fr' ? settings.lang : 'fr-FR');
    const cached = store.get('fuelai:' + String(brandOf(base.tags) || base.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + (lg0 === 'fr-FR' ? '' : '@' + lg0), null);
    if (cached && Date.now() - cached.t < 30 * 86400e3) st.ai = cached;
    render();
    const pc = priceStore(), hit = pc.get(lat, lon);
    if (hit) { st.off = hit.o; st.cachedAt = hit.t; }                      // 8.2 : déjà consultée aujourd'hui → aucun appel
    else {
      st.off = await officialNear(lat, lon);
      if (st.off && st.off.prices && Object.keys(st.off.prices).length) {
        st.cachedAt = st.off.fromApi ? Date.now() : (RF.src && RF.src.fuelAreaAt && RF.src.fuelAreaAt()) || Date.now();
        pc.put(lat, lon, Object.assign({}, st.off, { fromApi: undefined }), st.cachedAt);
      }
    }
    st.loading = false;
    if (still()) render();
  };

  /* --- liste « Stations-service » : carburant, tri par prix, la moins chère en vert --- */
  RF.renderFuelList = function () {
    const all = S.catAll || [], f = store.get('fuel.filter', { fuel: settings.fuelType || 'Gazole', sort: true });
    const fuel = f.fuel || settings.fuelType || 'Gazole';
    const withP = all.map((p) => Object.assign(p, { price: p.prices ? p.prices[fuel] : undefined }));
    let list = withP.slice();
    if (f.sort) list.sort((a, b) => (a.price == null) - (b.price == null) || (a.price || 0) - (b.price || 0) || a.d - b.d);
    const minP = Math.min(...withP.filter((p) => p.price != null && p.d <= 5000).map((p) => p.price));
    S.catList = list;
    MapView.setPlaces(list.map((p, i) => ({ id: p.id, lat: p.lat, lon: p.lon, img: MapView.pin('⛽', p.price != null && p.price === minP ? '#2e9d5b' : p.price != null ? '#2563eb' : '#7d8aa3', '#ffffff', p.price === minP) })));
    const chips = FUELS.map((x) => `<button class="chip ${x === fuel ? 'on' : ''}" data-fuel="${x}">${x}</button>`).join('') + `<button class="chip ${f.sort ? 'on' : ''}" data-sort="1">💶 Moins cher d’abord</button>`;
    const rows = list.slice(0, 15).map((p, i) => `<div class="sg" data-i="${i}" style="padding:10px 4px"><div class="ic">⛽</div><div class="tx"><b>${esc(brandOf(p.tags) || p.name)}</b><span>${p.price != null ? `<b class="${p.price === minP ? 'fu-cheap' : ''}">${esc(fuel)} ${eur(p.price)}</b>${p.price === minP ? ' · le moins cher à 5 km' : ''}` : 'Prix non publié'}</span></div><div class="go">${fmtDist(p.d)}</div></div>`).join('');
    RF.showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">⛽ Stations-service</div><button class="round" id="cl-x" aria-label="Fermer" data-icon="close"></button></div>
      <div class="ev-filters">${chips}</div><div class="sheet-sub">Prix officiels du jour (data.economie.gouv.fr). En vert : la moins chère à moins de 5 km.</div><div id="cl-list">${rows}</div>`);
    $('#cl-x').onclick = () => RF.closePlace();
    $('#cl-list').onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) RF.showPlace(S.catList[+r.dataset.i]); };
    document.querySelectorAll('.ev-filters [data-fuel]').forEach((b) => (b.onclick = () => { const g = store.get('fuel.filter', {}); g.fuel = b.dataset.fuel; store.set('fuel.filter', g); RF.renderFuelList(); }));
    const sb = document.querySelector('.ev-filters [data-sort]'); if (sb) sb.onclick = () => { const g = store.get('fuel.filter', { sort: true }); g.sort = !g.sort; store.set('fuel.filter', g); RF.renderFuelList(); };
  };

  /** Pour la carte : identifiant de la station la moins chère (carburant réglé) à moins de 5 km. */
  RF.cheapestFuelId = function () {
    if (settings.fuelCheapest === false) return null;
    const b = cheapest(RF.src && RF.src.stations ? RF.src.stations() : [], S.me, 5000)[settings.fuelType || 'Gazole'];
    return b ? b.id : null;
  };
})(typeof window !== 'undefined' ? window : globalThis);
