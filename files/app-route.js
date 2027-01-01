/* RoadFusion Pulse — recherche, fiches lieu / alerte, aperçu d'itinéraire (alternatives, recharge, résumé Gemini) */
(function () {
  'use strict';
  const { $, $$, esc, hydrateIcons, fmtDist, fmtDur, fmtClock, ageText, toast, dialog, Back, Speech, store } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo, F = Fusion;

  /* ---------- utilitaires partagés ---------- */
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  RF.norm = norm;
  RF.near = () => S.me || MapView.getCenter();
  RF.geminiOpts = () => { const g = settings.gemini, o = settings.openai || {}; return { key: (g.key || '').trim(), model: (g.model === 'custom' ? g.custom : g.model) || AI.MODELS[0].id, openaiKey: (o.key || '').trim(), openaiModel: (o.model || 'gpt-4o-mini').trim(), deepseekKey: ((settings.deepseek || {}).key || '').trim(), deepseekModel: (settings.deepseek || {}).model || 'deepseek-chat', onFallback: (e, next) => RF.log && RF.log('ia', 'fournisseur indisponible (' + e.code + ') → ' + (next || 'secours')) }; };
  RF.vehicle = () => { const v = settings.vehicle; return { capKwh: +v.cap || 51, soc: Math.max(0, Math.min(100, +v.soc || 0)), cons: +v.cons || 15.5, maxKw: +v.maxKw || 100 }; };

  RF.setMode = function (m) {
    S.mode = m;
    const app = $('#app'); Array.from(app.classList).forEach((c) => { if (c.startsWith('mode-') || c === 'nav-on') app.classList.remove(c); });
    app.classList.add('mode-' + m); if (m === 'nav') app.classList.add('nav-on');
    RF.layout();
    RF.renderZones && RF.renderZones();
    if (m === 'explore' && RF.renderRadarPreview) RF.renderRadarPreview();
  };
  /** Réserve la place des éléments du bas pour les boutons flottants et la bulle de vitesse. */
  RF.layout = function () {
    const vis = (el) => el && !el.classList.contains('hidden') && el.offsetParent !== null;
    let ui = 0;
    const sheet = $('#sheet'), nav = $('#navbar'), tabs = $('#tabs');
    // offsetHeight / bottom : insensibles à l'animation d'apparition (transform) de la feuille
    if (vis(sheet)) ui = (parseFloat(getComputedStyle(sheet).bottom) || 0) + sheet.offsetHeight;
    else if (vis(nav)) ui = nav.offsetHeight;
    else if (vis(tabs)) ui = tabs.offsetHeight;
    $('#app').style.setProperty('--bottom-ui', Math.max(0, Math.round(ui)) + 'px');
    // 7.4 : la pile des bandeaux se pose 10 px au-dessus de la barre de guidage (qui inclut déjà la zone gestuelle Android)
    if (vis(nav)) $('#app').style.setProperty('--navgap', (nav.offsetHeight + 10) + 'px');
    const bs = $('#bstack'); if (bs) $('#app').style.setProperty('--bstack-h', bs.offsetHeight + 'px');
  };
  window.addEventListener('resize', () => RF.layout());
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => RF.layout()); ro.observe($('#sheet')); ro.observe($('#navbar')); ro.observe($('#tabs')); if ($('#bstack')) ro.observe($('#bstack')); }

  function showSheet(html) { const el = $('#sheet'); el.innerHTML = html; el.classList.remove('hidden'); el.scrollTop = 0; hydrateIcons(el); RF.layout(); return el; }
  function hideSheet() { const el = $('#sheet'); el.classList.add('hidden'); el.innerHTML = ''; RF.layout(); }
  RF.showSheet = showSheet; RF.hideSheet = hideSheet;
  const pad = () => ({ top: 130, bottom: ($('#sheet').classList.contains('hidden') ? 40 : $('#sheet').offsetHeight + 30), left: 36, right: 36 });

  /* ---------- raccourcis (puces) ---------- */
  function renderChips() {
    const box = $('#chips'); box.innerHTML = '';
    const add = (ic, label, fn) => { const b = document.createElement('button'); b.className = 'chip'; b.innerHTML = `<span>${ic}</span>${esc(label)}`; b.onclick = fn; box.appendChild(b); };
    add('🏠', 'Domicile', () => (settings.home ? RF.previewTo(settings.home) : RF.openSearch('home')));
    add('💼', 'Travail', () => (settings.work ? RF.previewTo(settings.work) : RF.openSearch('work')));
    ['fuel', 'charger', 'parking', 'restaurant', 'pharmacy', 'supermarket', 'cafe', 'hospital'].forEach((c) => add(Places.CATEGORIES[c].icon, Places.CATEGORIES[c].label, () => RF.showCategory(c)));
  }
  RF.renderChips = renderChips;
  RF.updatePillHint = function () { const t = $('#pilltext'); if (S.mode === 'explore') t.textContent = 'Où allez-vous ?'; };

  /* ---------- recherche plein écran ---------- */
  const search = { mode: 'dest', items: [], seq: 0, timer: 0, ctl: null };
  const addRecent = (p) => {
    const l = store.get('recents', []).filter((r) => !(Math.abs(r.lat - p.lat) < 1e-4 && Math.abs(r.lon - p.lon) < 1e-4));
    l.unshift({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, icon: p.icon || '📍' }); store.set('recents', l.slice(0, 8));
  };
  const sgRow = (ic, title, sub, attrs) => `<div class="sg" ${attrs}><div class="ic">${ic}</div><div class="tx"><b>${esc(title)}</b><span>${esc(sub || '')}</span></div></div>`;

  RF.openSearch = function (mode, preset) {
    search.mode = mode || 'dest';
    const el = $('#search'); el.classList.remove('hidden');
    $('#search-input').placeholder = { stop: 'Ajouter une étape…', home: 'Adresse de votre domicile…', work: 'Adresse de votre travail…' }[search.mode] || 'Adresse, lieu, ville…';
    $('#search-input').value = preset || '';
    if (!Back.has('search')) Back.push('search', () => { el.classList.add('hidden'); });
    if (preset) onSearchInput(); else renderSearchHome();
    setTimeout(() => $('#search-input').focus(), 60);
  };
  RF.closeSearch = function () { if (Back.has('search')) Back.drop('search'); $('#search').classList.add('hidden'); $('#search-input').blur(); };

  function renderSearchHome() {
    const body = $('#search-body'); search.items = [];
    let h = '';
    if (search.mode === 'dest') {
      h += '<div class="sec-title">Mes lieux</div>';
      h += sgRow('🏠', 'Domicile', settings.home ? settings.home.name : 'Définir mon domicile', `data-act="saved" data-k="home"`);
      h += sgRow('💼', 'Travail', settings.work ? settings.work.name : 'Définir mon travail', `data-act="saved" data-k="work"`);
      (settings.favorites || []).forEach((f, i) => { search.items.push(f); h += sgRow(f.icon || '⭐', f.name, f.sub, `data-act="item" data-i="${search.items.length - 1}"`); });
      if (S.mode !== 'preview') h += '<div class="sec-title">Autour de moi</div><div class="cat-grid">' +
        Object.keys(Places.CATEGORIES).map((k) => `<button data-act="cat" data-k="${k}"><span>${Places.CATEGORIES[k].icon}</span>${esc(Places.CATEGORIES[k].label)}</button>`).join('') + '</div>';
    }
    const rec = store.get('recents', []);
    if (rec.length) { h += '<div class="sec-title">Récents</div>'; rec.forEach((r) => { search.items.push(r); h += sgRow('🕘', r.name, r.sub, `data-act="item" data-i="${search.items.length - 1}"`); }); }
    body.innerHTML = h;
  }

  function onSearchInput() {
    const q = $('#search-input').value.trim();
    clearTimeout(search.timer);
    if (q.length < 2) { renderSearchHome(); return; }
    search.timer = setTimeout(async () => {
      const seq = ++search.seq;
      if (search.ctl) search.ctl.abort();
      search.ctl = new AbortController();
      const body = $('#search-body');
      let h = ''; search.items = [];
      const nq = norm(q);
      if (search.mode === 'dest' && S.mode !== 'preview') {
        Object.keys(Places.CATEGORIES).forEach((k) => {
          const c = Places.CATEGORIES[k]; const nl = norm(c.label);
          if (nl.startsWith(nq) || nl.replace(/s$/, '').startsWith(nq) || (nq.length >= 4 && nl.includes(nq))) h += sgRow(c.icon, c.label + ' à proximité', 'Afficher les plus proches', `data-act="cat" data-k="${k}"`);
        });
        [['home', '🏠', 'Domicile'], ['work', '💼', 'Travail']].forEach(([k, ic, lb]) => { if (settings[k] && norm(lb).startsWith(nq)) h += sgRow(ic, lb, settings[k].name, `data-act="saved" data-k="${k}"`); });
      }
      body.innerHTML = h + '<div class="sec-title">Recherche…</div>';
      try {
        const res = await Places.suggest(q, RF.near(), { signal: search.ctl.signal });
        if (seq !== search.seq) return;
        res.forEach((r) => { search.items.push(r); h += sgRow(r.icon || '📍', r.name, r.sub, `data-act="item" data-i="${search.items.length - 1}"`); });
        const isAsk = window.Intent && Intent.classify(q) !== 'place';
        if (!res.length && !isAsk) h += '<div class="sec-title">Aucun résultat. Essayez avec la ville ou le code postal.</div>';
        body.innerHTML = h;
        RF.intentOnInput && RF.intentOnInput(q);                 // 7.5 : question → réponse de l'assistant ici même
      } catch (e) {
        if (seq !== search.seq || (e && e.name === 'AbortError')) return;
        body.innerHTML = h + `<div class="sec-title">Recherche indisponible (${esc(e.message || e)}). Vérifiez la connexion.</div>`;
        RF.intentOnInput && RF.intentOnInput(q);
      }
    }, 260);
  }
  $('#search-input').addEventListener('input', onSearchInput);
  $('#search-input').addEventListener('keydown', async (ev) => {
    if (ev.key !== 'Enter') return;
    const q = $('#search-input').value.trim(); if (q.length < 2) return;
    ev.preventDefault(); $('#search-input').blur();
    if (RF.intentOnEnter && RF.intentOnEnter(q)) return;      // 7.5 : question ou commande → assistant
    try { choose(await Places.geocode(q, RF.near())); } catch (e) { toast('Adresse introuvable : ' + (e.message || e)); }
  });
  $('#search-back').onclick = () => RF.closeSearch();
  $('#searchpill').onclick = () => { Speech.unlock(); RF.openSearch('dest'); };
  function micBusy(btn, on) { btn.classList.toggle('rec', on); btn.style.color = on ? 'var(--bad)' : ''; }
  async function voiceFill() {
    const btn = $('#search-mic'); micBusy(btn, true);
    try {
      const t = await RF.dictate();
      if (t) {
        $('#search-input').value = t;
        // 7.5 : on parle, RoadFusion Pulse décide — question → réponse de l'assistant ; adresse → recherche
        if (RF.intentOnVoice && RF.intentOnVoice(t)) return;
        onSearchInput();
      }
    } catch (e) { toast(e.message || 'Micro indisponible', 3800); } finally { micBusy(btn, false); }
  }
  $('#search-mic').onclick = voiceFill;
  $('#pillmic').onclick = (e) => { e.stopPropagation(); Speech.unlock(); RF.openSearch('dest'); voiceFill(); };

  $('#search-body').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    if (act === 'item') choose(search.items[+el.dataset.i]);
    else if (act === 'cat') { RF.closeSearch(); RF.showCategory(el.dataset.k); }
    else if (act === 'saved') {
      const p = settings[el.dataset.k];
      if (p) { RF.closeSearch(); RF.previewTo(p); } else { search.mode = el.dataset.k; $('#search-input').placeholder = el.dataset.k === 'home' ? 'Adresse de votre domicile…' : 'Adresse de votre travail…'; $('#search-input').focus(); toast('Tapez l’adresse à enregistrer'); }
    }
  });

  function choose(p) {
    if (!p) return;
    const m = search.mode;
    if (m === 'home' || m === 'work') {
      settings[m] = { name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, icon: m === 'home' ? '🏠' : '💼' }; RF.saveSettings();
      RF.closeSearch(); renderChips(); RF.renderSavedPlaces && RF.renderSavedPlaces(); toast(m === 'home' ? 'Domicile enregistré' : 'Travail enregistré'); return;
    }
    addRecent(p); RF.closeSearch();
    if (m === 'stop') { RF.addStop(p); return; }
    if (S.mode === 'preview') { RF.previewTo(p); return; }
    RF.showPlace(p);
  }

  /* ---------- fiche lieu ---------- */
  const pinImg = (p, big) => MapView.pin(p.icon || '📍', '#e5484d', '#ffffff', big !== false);
  function resetPlaceState() { S.place = null; S.eventSel = null; MapView.setSelected(null); }
  function doClosePlace() { resetPlaceState(); S.catList = null; MapView.setPlaces([]); if (S.mode === 'place') { RF.setMode('explore'); hideSheet(); } }
  RF.closePlace = function () { if (Back.has('place')) Back.drop('place'); doClosePlace(); };
  function openPlaceMode() { if (S.mode !== 'place') RF.setMode('place'); if (!Back.has('place')) Back.push('place', doClosePlace); }

  function priceLines(prices, hl) {
    return Object.keys(prices || {}).sort().map((k) => `<span class="badge2" style="${k === hl ? 'color:var(--acc);border-color:var(--acc)' : ''}">${esc(k)} ${prices[k].toFixed(2).replace('.', ',')} €</span>`).join('');
  }

  RF.showPlace = function (p, opts) {
    if (p && p.cat === 'fuel' && RF.showFuelSheet) { S.place = p; openPlaceMode(); RF.showFuelSheet({ name: p.name, lat: p.lat, lon: p.lon, prices: p.prices, tags: p.tags }); return; }   // 7.2
    if (p && p.cat === 'charger' && RF.showChargerSheet) { S.place = p; openPlaceMode(); RF.showChargerSheet({ name: p.name, lat: p.lat, lon: p.lon, kw: p.kw, ports: p.ports, op: p.op, tags: p.tags }); return; }   // 7.2
    opts = opts || {};
    if (S.mode === 'preview' || S.mode === 'nav') return;
    S.place = p; S.eventSel = null;
    MapView.setSelected({ lat: p.lat, lon: p.lon, img: pinImg(p) });
    openPlaceMode();
    const d = S.me ? G.haversine(S.me.lat, S.me.lon, p.lat, p.lon) : null;
    let extra = '';
    if (p.prices) extra += `<div style="margin-top:8px">${priceLines(p.prices, settings.fuelType)}</div>`;
    if (p.kw) extra += `<div style="margin-top:8px"><span class="badge2">⚡ ${Math.round(p.kw)} kW</span>${p.ports ? `<span class="badge2">${p.ports} prise${p.ports > 1 ? 's' : ''}</span>` : ''}${p.op ? `<span class="badge2">${esc(p.op)}</span>` : ''}</div>`;
    if (p.hours) extra += `<div class="sheet-sub" style="margin-top:6px">🕒 ${esc(p.hours)}</div>`;
    showSheet(`<div class="grab"></div>
      <div class="sheet-title">${esc(p.icon || '📍')} ${esc(p.name)}</div>
      <div class="sheet-sub">${esc(p.sub || '')}${d != null ? (p.sub ? ' · ' : '') + fmtDist(d) : ''}</div>${extra}
      <div class="sheet-actions"><button class="btn primary" id="pl-go"><span data-icon="route" data-size="20"></span>&nbsp;Itinéraire</button><button class="btn" id="pl-save" style="flex:.7">Enregistrer</button><button class="round" id="pl-x" aria-label="Fermer" data-icon="close"></button></div>`);
    $('#pl-go').onclick = () => RF.previewTo(p);
    $('#pl-x').onclick = () => RF.closePlace();
    $('#pl-save').onclick = async () => {
      const v = await dialog({ title: 'Enregistrer ce lieu', buttons: [{ label: 'Domicile', value: 'home' }, { label: 'Travail', value: 'work' }, { label: 'Favori', value: 'fav' }, { label: 'Annuler', value: null }] });
      if (!v) return;
      const rec = { name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, icon: v === 'home' ? '🏠' : v === 'work' ? '💼' : (p.icon || '⭐') };
      if (v === 'fav') { settings.favorites = (settings.favorites || []).filter((f) => !(Math.abs(f.lat - p.lat) < 1e-4 && Math.abs(f.lon - p.lon) < 1e-4)); settings.favorites.unshift(rec); settings.favorites = settings.favorites.slice(0, 12); } else settings[v] = rec;
      RF.saveSettings(); renderChips(); RF.renderSavedPlaces && RF.renderSavedPlaces(); toast('Enregistré');
    };
    if (!opts.noFly) { MapView.setPadding0(); MapView.flyTo({ center: [p.lon, p.lat], zoom: Math.max(MapView.getZoom(), 15), duration: 600, offset: [0, -Math.round(Math.min(220, $('#sheet').offsetHeight / 2) - 20)] }); }
    S.follow = false; RF.updateLocateBtn();
  };

  /** Fiche d'une alerte / d'un point d'intérêt fusionné. */
  RF.showEventSheet = function (e) {
    // 7.2 : station-service → fiche complète (prix officiels, enseigne, services, conseil IA)
    if (e.type === 'fuel' && S.mode !== 'nav' && S.mode !== 'preview' && RF.showFuelSheet) {
      const tags = {}, ms = e.members || [e]; let prices = null, addr = '';
      for (const m of ms) { const mt = m.meta || {}; Object.assign(tags, mt.tags || {}); if (mt.prices && !prices) prices = mt.prices; if (mt.addr && !addr) addr = mt.addr; }
      openPlaceMode();
      RF.showFuelSheet({ name: (e.text || '').split(' — ')[0], lat: e.lat, lon: e.lon, prices, tags, addr });
      return;
    }
    // 7.2 : borne de recharge → fiche complète (réseau, opérateur, puissance, prises, tarif vérifié chaque jour)
    if (e.type === 'charger' && S.mode !== 'nav' && S.mode !== 'preview' && RF.showChargerSheet) {
      const tags = {}, ms = e.members || [e];
      let kw = 0, ports = 0, op = '', cost = '';
      for (const m of ms) { const mt = m.meta || {}; Object.assign(tags, mt.tags || {}); kw = Math.max(kw, mt.kw || 0); ports = Math.max(ports, mt.ports || 0); op = op || mt.op || ''; cost = cost || mt.cost || ''; }
      if (cost && !tags.charge) tags.charge = cost;
      openPlaceMode();
      RF.showChargerSheet({ name: (e.text || '').split(' · ')[0], lat: e.lat, lon: e.lon, kw, ports, op, tags });
      return;
    }
    if (S.mode === 'preview' || S.mode === 'nav') {
      // 7.6 : sur mon trajet / dans mon sens ?
      const it = (S.mode === 'nav' ? S.eventIndex : (S.routes[S.routeIdx] || {}).index || []).find((x) => x.ev.id === e.id);
      const rs = it ? (it.rel === 'opposite' || it.rel === 'opposite?' ? ' · ' + Incidents.REL_SPOKEN[it.rel] : ' · ' + (Incidents.REL_SPOKEN[it.rel] || 'sur votre trajet')) : ' · pas sur votre trajet';
      const other = !it || it.rel === 'opposite' || it.rel === 'opposite?';
      RF.banner(`<span style="font-size:22px">${F.TYPES[e.type].icon}</span><span>${esc(RF.label(e))} — ${esc(e.text || '')}${F.TYPES[e.type].dynamic ? esc(rs) : ''}</span>`, e.type === 'accident' && !other, 6000); return;
    }
    S.place = null; S.eventSel = e;
    const T = F.TYPES[e.type], dyn = T.dynamic;
    MapView.setSelected({ lat: e.lat, lon: e.lon, img: MapView.pin(T.icon, RF.TYPE_COLOR[e.type] || '#8fa0c2', '#fff', true) });
    openPlaceMode();
    const d = S.me ? G.haversine(S.me.lat, S.me.lon, e.lat, e.lon) : null;
    let extra = '';
    // 7.6 : devant moi, dans mon sens ? (voies touchées si la source les donne)
    if (dyn) {
      const ar = Incidents.aheadRelation && S.me ? Incidents.aheadRelation(S.me, e) : null;
      const lanes = (e.members || [e]).map((m) => (m.meta || {}).lanes).find(Boolean);
      if (ar) extra += `<div class="ev-rel ev-rel-${ar.code}">${ar.code === 'same' || ar.code === 'both' ? '⚠️' : ar.code === 'ahead' ? '❔' : '✅'} ${esc(ar.text)}</div>`;
      if (lanes) extra += `<div class="ev-rel">🛣️ ${esc(lanes)}</div>`;
    }
    if (e.meta && e.meta.prices) extra += `<div style="margin-top:8px">${priceLines(e.meta.prices, settings.fuelType)}</div>`;
    if (e.meta && (e.meta.kw || e.meta.ports)) extra += `<div style="margin-top:8px">${e.meta.kw ? `<span class="badge2">⚡ ${Math.round(e.meta.kw)} kW</span>` : ''}${e.meta.ports ? `<span class="badge2">${e.meta.ports} prise${e.meta.ports > 1 ? 's' : ''}</span>` : ''}</div>`;
    showSheet(`<div class="grab"></div>
      <div class="row"><div class="sheet-title">${T.icon} ${esc(RF.label(e))}</div>${dyn ? `<span class="conf ${RF.confClass(e.confidence)}" style="font-weight:700">${e.confidence} %</span>` : ''}</div>
      <div class="sheet-sub">${esc(e.text || '')}${e.delaySec ? ` · +${fmtDur(e.delaySec)}` : ''}</div>
      <div class="sheet-sub">${d != null ? fmtDist(d) : ''}${e.ts ? (d != null ? ' · ' : '') + ageText(e.ts) : ''}</div>${extra}
      <div style="margin-top:6px">${e.sources.map((s) => `<span class="badge2">${esc(RF.SRC_NAME[s] || s)}</span>`).join('')}${e.members.length > 1 ? `<span class="badge2">${e.members.length} signaux fusionnés</span>` : ''}</div>
      <div class="sheet-actions">${dyn ? '<button class="btn" id="ev-gone">Plus là</button>' : ''}<button class="btn primary" id="ev-go"><span data-icon="route" data-size="20"></span>&nbsp;${dyn ? 'Itinéraire' : 'Y aller'}</button><button class="round" id="ev-x" aria-label="Fermer" data-icon="close"></button></div>`);
    $('#ev-x').onclick = () => RF.closePlace();
    $('#ev-go').onclick = () => RF.previewTo({ name: dyn ? RF.label(e) : (e.text || RF.label(e)).split(' — ')[0], sub: '', lat: e.lat, lon: e.lon, icon: T.icon });
    const g = $('#ev-gone'); if (g) g.onclick = () => { RF.ignoreEvent(e.id); toast('Alerte masquée sur cet appareil pendant 2 h'); RF.closePlace(); };
  };

  MapView.on('feature', (f) => {
    if (S.mode === 'nav') { const ev = S.fused.find((x) => x.id === f.props.id); if (ev) RF.showEventSheet(ev); return; }
    if (f.layer === 'rf-places' && S.catList) { const p = S.catList[+f.props.idx]; if (p) RF.showPlace(p, { noFly: true }); return; }
    if (f.layer === 'rf-dest' || f.layer === 'rf-sel') return;
    const ev = S.fused.find((x) => x.id === f.props.id); if (ev) RF.showEventSheet(ev);
  });
  MapView.on('mapclick', () => { if (S.mode === 'place') RF.closePlace(); });
  MapView.on('longpress', async (ll) => {
    if (S.mode === 'nav') return;
    if (S.mode === 'preview') { toast('Terminez ou annulez l’itinéraire pour choisir un autre lieu'); return; }
    const base = { name: 'Lieu choisi', sub: `${ll.lat.toFixed(4)}, ${ll.lon.toFixed(4)}`, lat: ll.lat, lon: ll.lon, icon: '📍' };
    RF.showPlace(base, { noFly: true });
    try { const r = await Places.reverse(ll.lat, ll.lon); if (S.place === base) RF.showPlace(Object.assign({}, r, { lat: ll.lat, lon: ll.lon }), { noFly: true }); } catch (e) { /* on garde les coordonnées */ }
  });
  MapView.on('alt', (id) => { const i = S.routes.findIndex((r) => r.id === id); if (i >= 0 && S.mode === 'preview') selectRoute(i); });

  /* ---------- catégories de lieux ---------- */
  RF.searchPlaces = async function (cat, radiusM, limit) {
    const c = RF.near();
    const list = await Places.searchPois(cat, c, radiusM || 3000);
    if (cat === 'fuel') {
      const st = RF.src.stations();
      list.forEach((p) => { let best = null, bd = 160; st.forEach((s) => { const d = G.haversine(p.lat, p.lon, s.lat, s.lon); if (d < bd) { bd = d; best = s; } }); if (best) { p.prices = best.prices; p.priceDate = best.maj; p.price = best.prices[settings.fuelType]; } });
    }
    return list.slice(0, limit || 30);
  };

  RF.showCategory = async function (cat) {
    if (S.mode === 'preview' || S.mode === 'nav') return;
    const C = Places.CATEGORIES[cat]; if (!C) return;
    S.place = null; S.eventSel = null; MapView.setSelected(null);
    openPlaceMode();
    showSheet(`<div class="grab"></div><div class="sheet-title">${C.icon} ${esc(C.label)}</div><div class="sheet-sub typing">Recherche autour de vous</div>`);
    S.follow = false; RF.updateLocateBtn();
    let list;
    try {
      const lim = cat === 'charger' ? 250 : 25;            // bornes : toutes, pour pouvoir filtrer par réseau (Belib’…)
      list = await RF.searchPlaces(cat, 3000, lim);
      if (!list.length) list = await RF.searchPlaces(cat, 10000, lim);
    } catch (e) { showSheet(`<div class="grab"></div><div class="sheet-title">${C.icon} ${esc(C.label)}</div><div class="sheet-sub">Service de recherche indisponible pour le moment. Réessayez dans un instant.</div><div class="sheet-actions"><button class="btn" id="cl-x">Fermer</button></div>`); $('#cl-x').onclick = () => RF.closePlace(); return; }
    if (S.mode !== 'place' || S.place || S.eventSel) return;
    if (cat === 'fuel' && RF.renderFuelList) { S.catAll = list; RF.renderFuelList(); return; }   // 7.2 : carburant, tri par prix
    if (cat === 'charger' && RF.renderChargerList) { S.catAll = list; RF.renderChargerList(); return; }   // 7.2 : filtres et couleurs par puissance
    S.catList = list;
    MapView.setPlaces(list.map((p, i) => ({ id: p.id, lat: p.lat, lon: p.lon, img: MapView.pin(C.icon, '#2563eb', '#ffffff', i === 0) })));
    if (!list.length) { showSheet(`<div class="grab"></div><div class="sheet-title">${C.icon} ${esc(C.label)}</div><div class="sheet-sub">Rien trouvé dans un rayon de 10 km.</div><div class="sheet-actions"><button class="btn" id="cl-x">Fermer</button></div>`); $('#cl-x').onclick = () => RF.closePlace(); return; }
    const rows = list.slice(0, 12).map((p, i) => {
      const info = cat === 'fuel' && p.price ? `${settings.fuelType} ${p.price.toFixed(2).replace('.', ',')} €` : cat === 'charger' && p.kw ? `${Math.round(p.kw)} kW${p.ports ? ' · ' + p.ports + ' prises' : ''}` : (p.hours || '');
      return `<div class="sg" data-i="${i}" style="padding:10px 4px"><div class="ic">${C.icon}</div><div class="tx"><b>${esc(p.name)}</b><span>${esc(info)}</span></div><div class="go">${fmtDist(p.d)}</div></div>`;
    }).join('');
    showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">${C.icon} ${esc(C.label)}</div><button class="round" id="cl-x" aria-label="Fermer" data-icon="close"></button></div>${cat === 'fuel' ? '<div class="sheet-sub">Prix officiels (gouv.fr) quand la station est reconnue.</div>' : ''}<div id="cl-list">${rows}</div>`);
    $('#cl-x').onclick = () => RF.closePlace();
    $('#cl-list').onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) RF.showPlace(S.catList[+r.dataset.i]); };
    const bb = G.bbox(list.slice(0, 12).map((p) => [p.lat, p.lon]).concat(S.me ? [[S.me.lat, S.me.lon]] : []));
    MapView.fitBounds(bb, { padding: pad(), maxZoom: 16 });
  };

  /* ---------- aperçu d'itinéraire ---------- */
  const simplify = (pts, tol) => {
    if (pts.length < 600) return pts;
    const out = [pts[0]]; let last = pts[0];
    for (let i = 1; i < pts.length - 1; i++) { if (G.haversine(last[0], last[1], pts[i][0], pts[i][1]) >= tol) { out.push(pts[i]); last = pts[i]; } }
    out.push(pts[pts.length - 1]); return out;
  };
  RF.simplify = simplify;
  const tolFor = (len) => (len > 300000 ? 80 : len > 100000 ? 40 : len > 30000 ? 15 : 6);

  function destMarkers() {
    const arr = S.stops.map((s, i) => ({ lat: s.lat, lon: s.lon, img: MapView.pin(String(i + 1), '#4da3ff', '#ffffff') }));
    if (S.dest) arr.push({ lat: S.dest.lat, lon: S.dest.lon, img: MapView.pin('🏁', '#e5484d', '#ffffff', true) });
    return arr;
  }
  RF.drawDest = () => MapView.setDest(destMarkers());

  function leavePreviewUI() {
    S.routeToken++; S.routes = []; S.dest = null; S.stops = []; S.evPlan = null; S.evAdded = false;
    MapView.setRoute(null); MapView.setAlts([]); MapView.setIncidents([]); MapView.setDest([]); MapView.setSelected(null);
    $('#pilltext').textContent = 'Où allez-vous ?'; $('#searchpill').classList.remove('has-dest');
    RF.setMode('explore'); hideSheet();
  }
  RF.leavePreview = function (fromBack) {
    if (!fromBack && Back.has('preview')) Back.drop('preview');
    leavePreviewUI();
  };

  RF.previewTo = async function (place, opts) {
    opts = opts || {};
    if (S.mode === 'nav') return;
    if (Back.has('place')) Back.drop('place');
    S.place = null; S.eventSel = null; S.catList = null; MapView.setSelected(null); MapView.setPlaces([]);
    if (opts.walk != null) S.walking = !!opts.walk;
    else {
      // marche détectée et destination proche (< 4 km à vol d'oiseau) : itinéraire piéton par défaut
      const me = S.me;
      S.walking = RF.activity === 'walk' && !!me && G.haversine(me.lat, me.lon, place.lat, place.lon) < 4000;
    }
    S.dest = place; if (!opts.keepStops) S.stops = []; S.evAdded = false; S.evPlan = null; S.aiText = {};
    if (S.mode !== 'preview') { RF.setMode('preview'); if (!Back.has('preview')) Back.push('preview', () => leavePreviewUI()); }
    $('#pilltext').textContent = place.name; $('#searchpill').classList.add('has-dest');
    RF.drawDest(); S.follow = false; RF.updateLocateBtn();
    return RF.loadRoutes(true);
  };

  RF.addStop = function (p) {
    if (!S.dest) { RF.previewTo(p); return; }
    S.stops.push(p); S.evAdded = false; RF.drawDest(); RF.loadRoutes(false);
  };

  RF.loadRoutes = async function (fit) {
    const token = ++S.routeToken;
    const from = S.me ? { lat: S.me.lat, lon: S.me.lon, heading: S.me.heading, speed: S.me.speed } : MapView.getCenter();
    showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">${S.walking ? '🚶 À pied vers' : 'Vers'} ${esc(S.dest.name)}</div><button class="round" id="pv-close" aria-label="Annuler" data-icon="close"></button></div><div class="sheet-sub typing">Calcul des itinéraires</div>${S.me ? '' : '<div class="sheet-sub" style="margin-top:6px">Position GPS indisponible : départ depuis le centre de la carte.</div>'}`);
    $('#pv-close').onclick = () => RF.leavePreview();
    try {
      const res = await Router.getRoutes({ from, to: { lat: S.dest.lat, lon: S.dest.lon }, via: S.stops.map((s) => ({ lat: s.lat, lon: s.lon })), avoid: S.avoid, alternatives: !S.walking, costing: S.walking ? 'pedestrian' : 'auto' });
      if (token !== S.routeToken || S.mode !== 'preview') return;
      S.routes = res.routes.slice(0, 3); S.engine = res.engine; S.routeIdx = 0;
      enrichRoutes(); drawRoutes(); renderPreview(); RF.refreshAux(); RF.applyWalkUI && RF.applyWalkUI();
      try { RF.onRoutes7 && RF.onRoutes7(S.routes[S.routeIdx]); } catch (e) { /* cache prédictif : non bloquant */ }
      requestAnimationFrame(() => { const r = S.routes[S.routeIdx]; if (r && (fit !== false)) MapView.fitBounds(G.bbox(r.path.pts), { padding: pad() }); });
    } catch (e) {
      if (token !== S.routeToken || S.mode !== 'preview') return;
      showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">Vers ${esc(S.dest.name)}</div><button class="round" id="pv-close" aria-label="Fermer" data-icon="close"></button></div>
        <div class="ev-card warn">Impossible de calculer l’itinéraire.<div class="row"><span>${esc(e.message || e)}</span></div></div>
        <div class="sheet-actions"><button class="btn primary" id="pv-retry">Réessayer</button></div>`);
      $('#pv-close').onclick = () => RF.leavePreview(); $('#pv-retry').onclick = () => RF.loadRoutes(true);
    }
  };

  function enrichRoutes() {
    S.routes.forEach((r) => {
      r.index = Nav.indexEvents(r.path, S.fused);
      r.delay = Nav.delayAhead(r.index, 0, 45);
      if (S.walking) r.delay = 0;   // à pied : les bouchons ne ralentissent pas
      r.effDur = r.dur + r.delay;
      r.alerts = r.index.filter((it) => F.TYPES[it.ev.type] && F.TYPES[it.ev.type].dynamic && Incidents.isConfirmed(it.ev));
      r.zoneIdx = Zones.indexRoute(r.path, RF.zones || []);
    });
    S.routes.sort((a, b) => a.effDur - b.effDur);
    const shortest = S.routes.reduce((b, r) => (r.dist < b.dist ? r : b), S.routes[0]);
    S.routes.forEach((r, i) => {
      r.tags = [];
      if (i === 0 && S.routes.length > 1) r.tags.push(['Le plus rapide', 'good']);
      if (r === shortest && i !== 0) r.tags.push(['Le plus court', '']);
      if (r.engine === 'valhalla') { const tc = window.Zen && Zen.tollCost(r); r.tags.push(r.tolls ? [tc && tc.eur ? `Péages ≈ ${tc.eur.toFixed(2).replace('.', ',')} €` : 'Péages', 'warn'] : ['Sans péage', 'good']); }
      if (r.delay >= 120) r.tags.push([`+${Math.round(r.delay / 60)} min d’incidents`, 'bad']);
      if (r.alerts.length) r.tags.push([`${r.alerts.length} alerte${r.alerts.length > 1 ? 's' : ''}`, 'warn']);
    });
  }

  function drawRoutes() {
    setTimeout(() => { RF.renderZones && RF.renderZones(); RF.renderRadarPreview && RF.renderRadarPreview(); }, 0);
    const r = S.routes[S.routeIdx]; if (!r) return;
    const tol = tolFor(r.path.length);
    MapView.setRoute(simplify(r.path.pts, tol));
    MapView.setAlts(S.routes.filter((_, i) => i !== S.routeIdx).map((x) => ({ id: x.id, pts: simplify(x.path.pts, tolFor(x.path.length)) })));
    MapView.setIncidents(Nav.incidentSegments(r.path, r.index).map((s) => ({ sev: s.sev, pts: G.slice(r.path, s.from, s.to) })));
  }
  RF.drawRoutes = drawRoutes;

  function selectRoute(i) {
    S.routeIdx = i; S.evPlan = S.evAdded ? S.evPlan : null; drawRoutes(); renderPreview(); RF.refreshAux();
    MapView.fitBounds(G.bbox(S.routes[i].path.pts), { padding: pad() });
  }

  function renderPreview() {
    const r = S.routes[S.routeIdx]; if (!r) return;
    const opts = S.routes.map((x, i) => `<button class="route-opt ${i === S.routeIdx ? 'sel' : ''}" data-ri="${i}">
        <div class="dur">${fmtDur(x.effDur)}</div>
        <div class="meta"><b>Arrivée ${fmtClock(x.effDur)}</b> · ${fmtDist(x.dist)}<br>${x.via ? 'via ' + esc(x.via) : ''}<div>${S.walking ? '' : x.tags.map(([t, c]) => `<span class="tag ${c}">${esc(t)}</span>`).join('')}</div></div></button>`).join('');
    const stops = S.stops.map((s, i) => `<div class="alert-row"><span class="badge2" style="margin:0">${i + 1}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><button class="round" data-rm="${i}" aria-label="Retirer l’étape" data-icon="close" style="width:34px;height:34px"></button></div>`).join('');
    const warn = r.avoidIgnored ? '<div class="ev-card warn">Le serveur de secours ne sait pas éviter péages/autoroutes : l’itinéraire affiché peut en contenir.</div>' : '';
    const alerts = r.alerts.slice(0, 3).map((it) => {
      const generalized = settings.france && it.ev.type === 'police';
      const meta = generalized ? 'à proximité' : `à ${fmtDist(it.along)}`;
      const delay = generalized ? '' : (it.ev.delaySec ? ` · +${fmtDur(it.ev.delaySec)}` : '');
      return `<div class="alert-row"><span>${F.TYPES[it.ev.type].icon}</span><span>${esc(RF.label(it.ev))}${delay}</span><span class="conf ${RF.confClass(it.ev.confidence)}">${meta}</span></div>`;
    }).join('') + ((r.zoneIdx || []).length ? `<div class="alert-row"><span>⚠️</span><span>${r.zoneIdx.length} zone${r.zoneIdx.length > 1 ? 's' : ''} de danger traversée${r.zoneIdx.length > 1 ? 's' : ''} (accidents, travaux)</span><span class="conf mid">4 km</span></div>` : '');
    showSheet(`<div class="grab"></div>
      <div class="row"><div style="min-width:0"><div class="sheet-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.dest.name)}</div><div class="sheet-sub">${esc(S.dest.sub || '')}</div></div><button class="round" id="pv-close" aria-label="Annuler" data-icon="close"></button></div>
      ${stops}
      <div class="modeseg" role="radiogroup" aria-label="Mode de déplacement"><button role="radio" id="pv-car" class="${S.walking ? '' : 'on'}" aria-checked="${!S.walking}">🚗 Voiture</button><button role="radio" id="pv-walk" class="${S.walking ? 'on' : ''}" aria-checked="${!!S.walking}">🚶 À pied</button></div>
      <div class="routes">${opts}</div>
      <div class="opts">${S.walking ? '' : `<button class="toggle ${S.avoid.tolls ? 'on' : ''}" id="pv-tolls">Éviter les péages</button><button class="toggle ${S.avoid.highways ? 'on' : ''}" id="pv-hw">Éviter les autoroutes</button>`}<button class="toggle" id="pv-stop">+ Étape</button></div>
      ${warn}
      <div id="pv-ev"></div>
      ${S.walking ? '' : '<div class="ai-card" id="pv-ai"><div class="lbl">✨ RÉSUMÉ DU TRAJET</div><div id="pv-ai-text" class="typing">Analyse des alertes</div></div>'}
      ${alerts && !S.walking ? `<div class="ev-card">${alerts}</div>` : ''}
      <div class="sheet-actions"><button class="btn primary" id="pv-go"><span data-icon="navigate" data-size="22"></span>&nbsp;Démarrer</button></div>`);
    $('#pv-close').onclick = () => RF.leavePreview();
    $$('#sheet [data-ri]').forEach((b) => (b.onclick = () => selectRoute(+b.dataset.ri)));
    $$('#sheet [data-rm]').forEach((b) => (b.onclick = () => { S.stops.splice(+b.dataset.rm, 1); S.evAdded = false; RF.drawDest(); RF.loadRoutes(false); }));
    if ($('#pv-tolls')) $('#pv-tolls').onclick = () => { S.avoid.tolls = !S.avoid.tolls; RF.loadRoutes(false); };
    if ($('#pv-hw')) $('#pv-hw').onclick = () => { S.avoid.highways = !S.avoid.highways; RF.loadRoutes(false); };
    $('#pv-car').onclick = () => { if (S.walking) RF.setWalking(false); };
    $('#pv-walk').onclick = () => { if (!S.walking) RF.setWalking(true); };
    $('#pv-stop').onclick = () => RF.openSearch('stop');
    $('#pv-go').onclick = () => { Speech.unlock(); RF.startNav(); };
    RF.departPlanner && RF.departPlanner();                                 // 9.4 : « Arriver à… » → heure de départ conseillée
  }

  /* ---------- résumé Gemini + recharge électrique ---------- */
  function routeFacts(r) {
    const me = RF.near();
    const alerts = r.alerts.slice(0, 6).map((it) => {
      const generalized = settings.france && it.ev.type === 'police';
      if (generalized) return { label: RF.label(it.ev), zone: 'à proximité', message: 'Vigilance routière dans ce secteur.' };
      return { label: RF.label(it.ev) + (it.ev.text ? ' — ' + it.ev.text : ''), in_km: +(it.along / 1000).toFixed(1), delay_min: it.ev.delaySec ? Math.round(it.ev.delaySec / 60) : 0, confidence: it.ev.confidence };
    });
    const weather = S.fused.filter((e) => e.type === 'weather' && G.snap(r.path, e.lat, e.lon).dist < 25000).map((e) => e.text).filter(Boolean).slice(0, 2);
    return { dest: S.dest.name, dur_min: Math.round(r.effDur / 60), base_dur_min: Math.round(r.dur / 60), dist_km: +(r.dist / 1000).toFixed(1), arrival: fmtClock(r.effDur), delay_min: Math.round(r.delay / 60), tolls: !!r.tolls, from: { lat: +me.lat.toFixed(3), lon: +me.lon.toFixed(3) }, alerts, weather };
  }
  RF.routeFacts = routeFacts;

  RF.refreshAux = function () {
    const r = S.routes[S.routeIdx]; if (!r) return;
    const facts = routeFacts(r), key = [r.id, S.dest.name, facts.dur_min, facts.alerts.length, S.stops.length].join('|');
    S.aiText = S.aiText || {};
    const setText = (t, label) => { const el = $('#pv-ai-text'); if (!el) return; el.classList.remove('typing'); el.textContent = t; const l = $('#pv-ai .lbl'); if (l) l.textContent = label; };
    const cached = S.aiText[key];
    if (cached) setText(cached.text, cached.label);
    else {
      const local = AI.localSummary(facts); const o = RF.geminiOpts();
      // 7.5 : économie d'IA → résumé IA seulement s'il y a des alertes sur le trajet (sinon le résumé local suffit)
      const skipAi = (settings.aiEco !== false && !facts.alerts.length) || (AI.Usage && AI.Usage.quotaToday('texte'));
      if ((!AI.hasAnyKey(o)) || skipAi) { setText(local, '✨ RÉSUMÉ DU TRAJET'); S.aiText[key] = { text: local, label: '✨ RÉSUMÉ DU TRAJET' }; }
      else {
        setText(local, '✨ RÉSUMÉ DU TRAJET · IA en cours…');
        AI.summarize(Object.assign({}, o, { kind: 'résumé' }), facts).then((t) => { S.aiText[key] = { text: t, label: '✨ RÉSUMÉ IA' }; if (S.routes[S.routeIdx] === r) setText(t, '✨ RÉSUMÉ IA'); })
          .catch((e) => { const lbl = '✨ RÉSUMÉ DU TRAJET · Gemini indisponible (' + (e.message || e).toString().slice(0, 60) + ')'; S.aiText[key] = { text: local, label: lbl }; if (S.routes[S.routeIdx] === r) setText(local, lbl); });
      }
    }
    if (settings.vehicle.enabled) planEv(r); else { const b = $('#pv-ev'); if (b) b.innerHTML = ''; }
  };

  const chargerCache = {};
  async function chargersAlong(r) {
    if (chargerCache[r.id + r.path.length]) return chargerCache[r.id + r.path.length];
    const step = Math.max(10000, r.path.length / 70), pts = [];
    for (let a = 0; a <= r.path.length; a += step) { const p = G.pointAt(r.path, a); pts.push(p.lat.toFixed(4), p.lon.toFixed(4)); }
    const e = G.pointAt(r.path, r.path.length); pts.push(e.lat.toFixed(4), e.lon.toFixed(4));
    const around = `(around:2500,${pts.join(',')})`;
    const q = `[out:json][timeout:45];(nwr["amenity"="charging_station"]["socket:type2_combo"]${around};nwr["amenity"="charging_station"]["socket:chademo"]${around};);out center tags 900;`;
    const j = await Sources.overpass(q);
    const out = [];
    (j.elements || []).forEach((el) => {
      const lat = el.lat != null ? el.lat : el.center && el.center.lat, lon = el.lon != null ? el.lon : el.center && el.center.lon;
      if (!isFinite(lat) || !isFinite(lon)) return;
      const t = el.tags || {}, c = Places.chargerFromOsm(t);
      const conn = settings.vehicle.connectors || ['ccs', 'type2'];
      if (!conn.includes('chademo') && !t['socket:type2_combo']) return;      // e-2008 : CCS uniquement en charge rapide
      out.push({ id: 'osm' + el.type[0] + el.id, lat, lon, kw: c.kw || 50, ports: c.ports || 0, name: t.name || t.operator || t.brand || 'Borne rapide', op: t.operator || t.brand || '' });
    });
    S.fused.filter((e2) => e2.type === 'charger' && e2.meta && e2.meta.kw >= 50).forEach((e2) => {
      if (!out.some((o) => G.haversine(o.lat, o.lon, e2.lat, e2.lon) < 60)) out.push({ id: e2.id, lat: e2.lat, lon: e2.lon, kw: e2.meta.kw, ports: e2.meta.ports || 0, name: (e2.text || 'Borne rapide').split(' — ')[0], op: '' });
    });
    chargerCache[r.id + r.path.length] = out;
    return out;
  }

  RF.computeEv = async function (r) { const chargers = await chargersAlong(r); return EV.plan(r.path, RF.vehicle(), chargers); };

  async function planEv(r) {
    const box = $('#pv-ev'); if (!box) return;
    const v = RF.vehicle(), km = r.dist / 1000, range = EV.rangeKm(v);
    const arrivalSoc = v.soc - (km * v.cons * 1.1 / 100) / v.capKwh * 100;
    if (S.evAdded && S.evPlan) { renderEv(r, S.evPlan, true); return; }
    if (km <= range * 0.85) {
      box.innerHTML = `<div class="ev-card">🔋 <b>Autonomie suffisante</b> (~${Math.round(range)} km avec ${v.soc} %).<div class="row"><span>Arrivée estimée avec ~${Math.max(0, Math.round(arrivalSoc))} % de batterie</span></div></div>`; return;
    }
    box.innerHTML = '<div class="ev-card warn">🔋 <b>Trajet plus long que l’autonomie.</b> <span class="typing">Recherche de bornes rapides</span></div>';
    try {
      const chargers = await chargersAlong(r);
      if (S.routes[S.routeIdx] !== r) return;
      const plan = EV.plan(r.path, v, chargers);
      S.evPlan = plan; renderEv(r, plan, false);
    } catch (e) { box.innerHTML = `<div class="ev-card warn">🔋 Trajet plus long que l’autonomie (~${Math.round(range)} km), mais la recherche de bornes a échoué : ${esc(e.message || e)}</div>`; }
  }
  function renderEv(r, plan, added) {
    const box = $('#pv-ev'); if (!box) return;
    const lines = plan.stops.map((s, i) => `<div class="alert-row"><span>🔌</span><span style="flex:1;min-width:0"><b>${esc(s.charger.name)}</b><br><small style="color:var(--mut)">à ${fmtDist(s.along)} · ${Math.round(s.arriveSoc)} % → ${Math.round(s.chargeToSoc)} % · ~${Math.round(s.chargeMin)} min · ${Math.round(s.kw)} kW</small></span></div>`).join('');
    box.innerHTML = `<div class="ev-card ${plan.feasible ? '' : 'warn'}">🔋 <b>${added ? 'Arrêts de recharge intégrés' : 'Plan de recharge'}</b>
      <div class="row"><span>${esc(plan.message || '')}</span></div>${lines}
      ${plan.feasible ? `<div class="row"><span>Charge totale ~${Math.round(plan.totalChargeMin)} min · arrivée ~${Math.round(plan.finalSoc)} %</span></div>` : ''}
      ${plan.feasible && plan.stops.length && !added ? '<button class="btn small primary" id="ev-add" style="margin-top:10px;width:100%">Ajouter ces arrêts à l’itinéraire</button>' : ''}
      <div class="note" style="margin-top:8px">Estimation : l’autonomie réelle varie (vitesse, météo, relief) et la disponibilité des bornes n’est pas garantie.</div></div>`;
    const b = $('#ev-add');
    if (b) b.onclick = () => {
      S.stops = plan.stops.map((s) => ({ name: s.charger.name, sub: `Recharge · ${Math.round(s.kw)} kW`, lat: s.charger.lat, lon: s.charger.lon, icon: '🔌' }));
      S.evAdded = true; RF.drawDest(); RF.loadRoutes(false);
    };
  }

  /* ---------- événements qui changent pendant l'aperçu ---------- */
  let lastSig = '';
  RF.onEventsChanged = function () {
    if (S.mode === 'preview' && S.routes.length) {
      const sig = S.fused.filter((e) => F.TYPES[e.type].dynamic).map((e) => e.id + ':' + e.confidence + ':' + (e.delaySec || 0)).sort().join(',');
      if (sig === lastSig) return; lastSig = sig;
      const sel = S.routes[S.routeIdx] && S.routes[S.routeIdx].id;
      enrichRoutes(); const k = S.routes.findIndex((r) => r.id === sel); S.routeIdx = k >= 0 ? k : 0;
      drawRoutes(); renderPreview(); RF.refreshAux();
    } else if (S.mode === 'nav' && RF.navEventsChanged) RF.navEventsChanged();
  };

  renderChips();
})();
