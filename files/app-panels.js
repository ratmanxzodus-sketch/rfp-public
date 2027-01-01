/* RoadFusion Pulse — onglets : alertes, assistant, véhicule, réglages ; diagnostic des services ; introduction */
(function () {
  'use strict';
  const tt = (x) => (window.RF && RF.t ? RF.t(x) : x);              // 9.5 : libellés traduits
  const { $, $$, esc, hydrateIcons, fmtDist, fmtDur, toast, dialog, Back, Speech, store } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  /* ---------- onglets ---------- */
  const PANELS = { alerts: '#panel-alerts', assistant: '#panel-assistant', vehicle: '#panel-vehicle', settings: '#panel-settings' };
  RF.showTab = function (tab, fromBack) {
    S.tab = tab; $('#app').classList.toggle('panel-open', tab !== 'map');
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    Object.keys(PANELS).forEach((k) => $(PANELS[k]).classList.toggle('hidden', k !== tab));
    if (tab === 'map') { if (!fromBack && Back.has('tab')) Back.drop('tab'); } else if (!Back.has('tab')) Back.push('tab', () => RF.showTab('map', true));
    if (tab === 'alerts') RF.renderAlerts();
    if (tab === 'assistant') window.Assistant.refresh();
    if (tab === 'vehicle') renderVehicle();
    if (tab === 'settings') RF.syncSettingsForm();
    RF.layout();
  };
  $$('#tabs button').forEach((b) => (b.onclick = () => { Speech.unlock(); RF.showTab(b.dataset.tab); }));

  /* ---------- véhicule électrique ---------- */
  const V = settings.vehicle;
  const vf = { name: '#v-name', cap: '#v-cap', soc: '#v-soc', cons: '#v-cons', maxKw: '#v-maxkw' };
  function renderVehicle() {
    $('#v-enabled').checked = !!V.enabled;
    $('#v-fields').classList.toggle('hidden', !V.enabled);
    Object.keys(vf).forEach((k) => { const el = $(vf[k]); if (document.activeElement !== el) el.value = V[k] == null ? '' : V[k]; });
    const card = $('#vehiclecard');
    if (!V.enabled) { card.innerHTML = '<div class="m">Activez l’option ci-dessus pour obtenir l’autonomie réelle et un plan de recharge sur vos trajets.</div>'; $('#v-chargers').classList.add('hidden'); return; }
    $('#v-chargers').classList.remove('hidden');
    const v = RF.vehicle(), range = EV.rangeKm(v);
    card.innerHTML = `<div class="t"><span>${esc(V.name || 'Mon véhicule électrique')}</span><span class="bigstat" style="font-size:22px">${v.soc} %</span></div>
      <div class="bar"><i style="width:${v.soc}%"></i></div>
      <div class="m">Autonomie estimée : <b>~${Math.round(range)} km</b> (réserve de ${EV.DEFAULTS.reservePct} % conservée, consommation ${v.cons} kWh/100 km avec marge de 10 %).</div>
      <div class="m">Mettez le niveau de charge à jour avant un long trajet : RoadFusion Pulse ne lit pas encore la batterie du véhicule.</div>`;
  }
  $('#v-enabled').onchange = () => { V.enabled = $('#v-enabled').checked; RF.saveSettings(); renderVehicle(); };
  Object.keys(vf).forEach((k) => {
    $(vf[k]).addEventListener('input', () => { const el = $(vf[k]); V[k] = k === 'name' ? el.value : (el.value === '' ? '' : +el.value); RF.saveSettings(); if (k !== 'name') renderVehicleCardOnly(); });
  });
  function renderVehicleCardOnly() { const a = document.activeElement; renderVehicle(); if (a && a.focus) a.focus(); }
  $('#v-chargers').onclick = () => { RF.showTab('map'); RF.showCategory('charger'); };
  // Peugeot e-2008 (2026, 156 ch) : valeurs indicatives — batterie utile ~51 kWh, CC 100 kW max, CA 11 kW, ~15,5 kWh/100 km WLTP.
  RF.renderOdo && RF.renderOdo();
  $('#v-preset').onclick = () => {
    Object.assign(V, { enabled: true, name: 'Peugeot e-2008', cap: 51, cons: 15.5, maxKw: 100, acKw: 11, connectors: ['ccs', 'type2'], preset: 'e2008' });
    RF.saveSettings(); renderVehicle(); toast('Profil e-2008 appliqué (valeurs indicatives, ajustables)');
  };

  /* ---------- réglages ---------- */
  const themeBtns = $$('#s-theme button');
  function applyThemeButtons() { themeBtns.forEach((b) => b.classList.toggle('on', b.dataset.v === settings.theme)); $$('#s-skin button').forEach((b) => b.classList.toggle('on', b.dataset.v === (['futur', 'sunset', 'neon', 'classique'].includes(settings.skin) ? settings.skin : 'auto'))); }
  $$('#s-skin button').forEach((b) => (b.onclick = () => { RF.applySkin(b.dataset.v); applyThemeButtons(); }));   // 9.9
  themeBtns.forEach((b) => (b.onclick = () => { settings.theme = b.dataset.v; RF.saveSettings(); applyThemeButtons(); RF.applyTheme(); }));

  function fillModels() {
    const sel = $('#s-gmodel');
    if (sel.options.length) return;
    AI.MODELS.forEach((m) => sel.add(new Option(m.label, m.id)));
    sel.add(new Option('Autre modèle (saisir le code)…', 'custom'));
    sel.onchange = () => $('#s-gcustom-wrap').classList.toggle('hidden', sel.value !== 'custom');
  }
  RF.syncSettingsForm = function () {
    fillModels();
    $('#s-avoid-tolls').checked = !!settings.avoidTolls; $('#s-avoid-highways').checked = !!settings.avoidHighways;
    $('#s-voice').checked = !!settings.voice; $('#s-radius').value = settings.radius; $('#s-france').checked = !!settings.france;
    $('#s-aieco').checked = settings.aiEco !== false;
    { const u = AI.Usage ? AI.Usage.load() : null, n = u ? u.n : {}, lab = { question: 'questions', texte: 'autres', culture: 'récits IA', audioguide: 'audioguide', 'résumé': 'résumés', fiche: 'fiches', bornes: 'tarifs bornes', stations: 'conseils stations', traduction: 'traductions', voix: 'voix IA' };
      const parts = Object.keys(n).map((k) => `${n[k]} ${lab[k] || k}`);
      $('#s-aiusage').textContent = 'Utilisation IA aujourd’hui : ' + (parts.length ? parts.join(' · ') : 'aucune') + (u && u.tok ? ` (≈ ${u.tok.toLocaleString('fr-FR')} jetons)` : '') + (u && Object.keys(u.quota || {}).length ? ' · ⚠️ quota gratuit atteint (' + Object.keys(u.quota).join(', ') + ') : retour demain' : '') + '. Vos limites exactes : aistudio.google.com → Usage.'; }
    $('#s-gemini').value = settings.gemini.key || ''; $('#s-gmodel').value = settings.gemini.model || AI.MODELS[0].id;
    if (!$('#s-gmodel').value) $('#s-gmodel').value = 'custom';
    $('#s-gcustom').value = settings.gemini.custom || ''; $('#s-gcustom-wrap').classList.toggle('hidden', $('#s-gmodel').value !== 'custom');
    $('#s-ocm').value = settings.ocmKey || ''; $('#s-tomtom').value = settings.tomtom || ''; $('#s-waze').value = settings.waze || ''; $('#s-custom').value = settings.custom || ''; $('#s-parking').value = settings.parking || '';
    $('#s-demo').checked = !!settings.demo; $('#s-sim').checked = !!settings.sim;
    $('#s-zones').checked = settings.zonesOn !== false; $('#s-zonesalways').checked = !!settings.zonesAlways; $('#s-radarzones').checked = settings.radarZones !== false; $('#s-datex').checked = settings.datexOn !== false;
    $('#s-heritage').checked = settings.heritage !== false;
    $('#s-audioguide').checked = settings.audioguide !== false; $('#s-weather').checked = settings.weatherOn !== false;
    $('#s-culture').checked = settings.culture !== false; $('#s-culturemin').value = String(settings.cultureMin || 5); $('#s-culturedetail').value = settings.cultureDetail || 'detail'; $('#s-tips').checked = settings.tips !== false; $('#s-relief').checked = settings.relief !== false;
    $('#s-fatigue').checked = settings.fatigue !== false; $('#s-autopark').checked = settings.autoPark !== false;
    $('#s-pip').checked = settings.pip !== false; $('#s-pipmode').value = settings.pipMode || 'always'; $('#s-lanes').checked = settings.lanesOn !== false;
    ['junctionView:s-junction', 'lastMeters:s-lastm', 'haptics:s-haptics', 'glassBar:s-glass', 'nightHi:s-nighthi', 'discovery:s-discovery'].forEach((x) => { const [k, id] = x.split(':'); $('#' + id).checked = settings[k] !== false; });
    $('#s-hc').checked = !!settings.highContrast;
    $('#s-scifi').checked = settings.scifiHud === true; $('#s-proactive').checked = settings.proactive !== false; $('#s-blackbox').checked = settings.blackbox !== false; $('#s-sos').value = settings.sosNumber || '';
    RF.renderDashcam && RF.renderDashcam();
    $('#s-sync').checked = settings.syncOn !== false; RF.renderSyncStatus && RF.renderSyncStatus();
    $('#s-navview').value = settings.navView === '3d' ? '3d' : '2d';
    $('#s-car3d').checked = settings.car3d !== false; $('#s-carcolor').value = settings.carColor || '#2f7cf6';
    $('#s-openai').value = (settings.openai && settings.openai.key) || ''; $('#s-omodel').value = (settings.openai && settings.openai.model) || 'gpt-4o-mini';
    $('#s-deepseek').value = (settings.deepseek && settings.deepseek.key) || '';
    $('#s-here').value = settings.here || ''; $('#s-datexurl').value = settings.datexUrl || '';
    $('#s-voiceinfo').textContent = Speech.info();
    fillNarr();
    renderZonesInfo(); renderContacts();
    applyThemeButtons(); RF.renderSavedPlaces(); RF.renderSources();
  };

  RF.renderSavedPlaces = function () {
    const box = $('#places-saved'); box.innerHTML = '';
    const row = (ic, title, sub, onSet, onDel) => {
      const d = document.createElement('div'); d.className = 'card'; d.style.cssText = 'display:flex;align-items:center;gap:10px;margin:6px 0';
      d.innerHTML = `<span style="font-size:20px">${ic}</span><div style="flex:1;min-width:0"><div class="t" style="display:block"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block">${esc(title)}</b></div><div class="m" style="margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(sub)}</div></div>`;
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = onDel ? 'Changer' : 'Définir'; b.onclick = onSet; d.appendChild(b);
      if (onDel) { const x = document.createElement('button'); x.className = 'round'; x.style.cssText = 'width:36px;height:36px'; x.innerHTML = UI.icon('close', 18); x.setAttribute('aria-label', 'Supprimer'); x.onclick = onDel; d.appendChild(x); }
      box.appendChild(d);
    };
    [['home', '🏠', 'Domicile'], ['work', '💼', 'Travail']].forEach(([k, ic, lb]) => {
      const p = settings[k];
      row(ic, lb, p ? p.name : 'Non défini', () => RF.openSearch(k), p ? () => { settings[k] = null; RF.saveSettings(); RF.renderSavedPlaces(); RF.renderChips(); } : null);
    });
    (settings.favorites || []).forEach((f, i) => {
      const d = document.createElement('div'); d.className = 'card'; d.style.cssText = 'display:flex;align-items:center;gap:10px;margin:6px 0';
      d.innerHTML = `<span style="font-size:20px">${f.icon || '⭐'}</span><div style="flex:1;min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</b><div class="m" style="margin:0">${esc(f.sub || '')}</div></div>`;
      const x = document.createElement('button'); x.className = 'round'; x.style.cssText = 'width:36px;height:36px'; x.innerHTML = UI.icon('close', 18); x.setAttribute('aria-label', 'Supprimer ce favori');
      x.onclick = () => { settings.favorites.splice(i, 1); RF.saveSettings(); RF.renderSavedPlaces(); }; d.appendChild(x); box.appendChild(d);
    });
  };

  RF.renderSources = function () {
    const box = $('#sourcelist'); if (!box) return; box.innerHTML = '';
    // 8.6 : aucune source à configurer — celles qui exigent une clé ou un compte ne sont pas affichées
    RF.src.DEFS.filter((s) => s.enabled() || !/clé|URL|renseigner|requise/i.test(s.info)).forEach((s) => {
      const st = RF.src.status[s.id] || { state: s.enabled() ? 'ok' : 'off', n: 0, msg: '' };
      const d = document.createElement('div'); d.className = 'card'; d.style.margin = '8px 0';
      d.innerHTML = `<div class="src"><div style="min-width:0"><div class="t" style="display:block">${esc(s.name)}</div><div class="m">${esc(s.info)}</div></div><div style="text-align:right;flex:none"><span class="dot ${st.state === 'ok' ? 'ok' : st.state === 'err' ? 'err' : 'off'}"></span><div class="m" style="margin:2px 0 0">${st.state === 'off' ? 'inactif' : st.state === 'err' ? 'erreur' : (st.n === 0 && st.msg ? esc(st.msg) : st.n + ' élément' + (st.n > 1 ? 's' : ''))}</div></div></div>${st.state === 'err' ? `<div class="m" style="color:var(--bad)">${esc(st.msg)}</div>` : ''}`;
      box.appendChild(d);
    });
    const p = document.createElement('div'); p.className = 'card'; p.style.margin = '8px 0';
    p.innerHTML = `<div class="src"><div style="min-width:0"><div class="t" style="display:block">Ville de Paris — chantiers perturbants (open data)</div><div class="m">Gratuit, sans clé — à moins de 25 km de Paris</div></div></div>`;
    box.appendChild(p);
    const q = document.createElement('div'); q.className = 'card'; q.style.margin = '8px 0';
    q.innerHTML = `<div class="src"><div style="min-width:0"><div class="t" style="display:block">Communauté RoadFusion Pulse (ntfy.sh, chiffré)</div><div class="m">Signalements et marqueurs des autres téléphones RoadFusion Pulse</div></div></div>`;
    box.appendChild(q);
    $('#about').textContent = '';
  };

  $('#savesettings').onclick = () => {
    const g = settings.gemini;
    Object.assign(settings, {
      avoidTolls: $('#s-avoid-tolls').checked, avoidHighways: $('#s-avoid-highways').checked, voice: $('#s-voice').checked, radius: +$('#s-radius').value || 1000, france: $('#s-france').checked,
      ocmKey: $('#s-ocm').value.trim(), tomtom: $('#s-tomtom').value.trim(), waze: $('#s-waze').value.trim(), custom: $('#s-custom').value.trim(), parking: $('#s-parking').value.trim(),
      demo: $('#s-demo').checked, sim: $('#s-sim').checked,
      zonesOn: $('#s-zones').checked, zonesAlways: $('#s-zonesalways').checked, radarZones: $('#s-radarzones').checked, datexOn: $('#s-datex').checked, heritage: $('#s-heritage').checked, audioguide: $('#s-audioguide').checked, weatherOn: $('#s-weather').checked, culture: $('#s-culture').checked, cultureMin: +$('#s-culturemin').value || 5, cultureDetail: $('#s-culturedetail').value, tips: $('#s-tips').checked, relief: $('#s-relief').checked,
      here: $('#s-here').value.trim(), datexUrl: $('#s-datexurl').value.trim(),
    });
    MapView.setRelief(settings.relief); MapView.setBuildings(settings.relief); RF.recomputeZones();
    RF.patrimoine && setTimeout(RF.patrimoine.render, 0);
    settings.fatigue = $('#s-fatigue').checked; settings.autoPark = $('#s-autopark').checked;
    settings.pip = $('#s-pip').checked; settings.lanesOn = $('#s-lanes').checked;
    ['junctionView:s-junction', 'lastMeters:s-lastm', 'haptics:s-haptics', 'glassBar:s-glass', 'nightHi:s-nighthi', 'discovery:s-discovery'].forEach((x) => { const [k, id] = x.split(':'); settings[k] = $('#' + id).checked; }); settings.pipMode = $('#s-pipmode').value; RF.syncPip();
    settings.highContrast = $('#s-hc').checked; RF.applyContrast && RF.applyContrast();
    settings.scifiHud = $('#s-scifi').checked; settings.proactive = $('#s-proactive').checked; settings.blackbox = $('#s-blackbox').checked; settings.sosNumber = $('#s-sos').value.trim();
    settings.syncOn = $('#s-sync').checked;
    if ((settings.navView || '2d') !== $('#s-navview').value) RF.setNavView($('#s-navview').value);
    settings.car3d = $('#s-car3d').checked; settings.carColor = $('#s-carcolor').value;
    if (window.Car3D && Car3D.color !== settings.carColor) Car3D.setColor(settings.carColor);
    settings.openai = { key: $('#s-openai').value.trim(), model: $('#s-omodel').value.trim() || 'gpt-4o-mini' };
    settings.deepseek = { key: $('#s-deepseek').value.trim(), model: 'deepseek-chat' };
    g.key = $('#s-gemini').value.trim(); g.model = $('#s-gmodel').value; g.custom = $('#s-gcustom').value.trim();
    if (S.mode === 'explore') S.avoid = { tolls: settings.avoidTolls, highways: settings.avoidHighways };
    Speech.setEnabled(settings.voice);
    readNarr();
    RF.saveSettings(); RF.renderFilters(); RF.renderAlerts(); window.Assistant.refresh(); RF.src.refreshAll(); RF.fuseAll();
    toast('Réglages enregistrés'); RF.showTab('map');
  };
  $('#s-sim').onchange = () => { settings.sim = $('#s-sim').checked; RF.saveSettings(); if (settings.sim) toast('Simulation : « Démarrer » un itinéraire le fera rejouer sans bouger', 4200); };
  $('#s-demo').onchange = () => { settings.demo = $('#s-demo').checked; RF.saveSettings(); RF.fuseAll(); };

  $('#s-gtest').onclick = async () => {
    const note = $('#s-gnote'), key = $('#s-gemini').value.trim();
    if (!key) { note.textContent = 'Collez d’abord votre clé.'; return; }
    note.textContent = 'Test en cours…';
    const model = $('#s-gmodel').value === 'custom' ? $('#s-gcustom').value.trim() : $('#s-gmodel').value;
    try {
      const j = await AI.generate({ key, model, timeoutMs: 15000 }, { contents: [{ role: 'user', parts: [{ text: 'Réponds uniquement par le mot : prêt' }] }], generationConfig: { maxOutputTokens: 20, temperature: 0 } });
      const t = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('').trim();
      note.textContent = '✔ Clé valide — réponse du modèle : « ' + (t || 'ok') + ' ». Pensez à enregistrer.';
    } catch (e) { note.textContent = '✘ ' + (e.message || e); }
  };

  /* ---------- diagnostic des services ---------- */
  $('#s-diag').onclick = async () => {
    const out = $('#diag'); out.innerHTML = ''; const btn = $('#s-diag'); btn.disabled = true;
    const c = RF.near();
    const line = (name) => { const d = document.createElement('div'); d.className = 'card'; d.style.margin = '6px 0'; d.innerHTML = `<div class="t"><span>${esc(name)}</span><span class="r">…</span></div><div class="m"></div>`; out.appendChild(d); return (ok, msg, ms) => { d.querySelector('.r').textContent = ok ? `✔ ${ms} ms` : '✘'; d.querySelector('.r').style.color = ok ? 'var(--acc)' : 'var(--bad)'; d.querySelector('.m').textContent = msg || ''; }; };
    const run = async (name, fn) => { const done = line(name), t0 = performance.now(); try { const m = await fn(); done(true, m, Math.round(performance.now() - t0)); } catch (e) { done(false, String(e.message || e)); } };
    await run('Voix', async () => Speech.info());
    await run('Travaux DATEX II (Bison Futé / DIR)', async () => { const s = RF.src.status.datex; if (!s || s.state !== 'ok') throw new Error((s && s.msg) || 'indisponible'); return `${s.n} à proximité · ${s.msg}`; });
    await run('Points de contrôle fixes', async () => { const n = await RF.loadRadarsFR(); return RF.radarsInfo ? RF.radarsInfo() : n + ' points'; });
    await run('Zones de danger', async () => { const m = RF.zonesMeta(); return `${m.zones} zones · ${m.accidents || 0} accidents ONISR · ${m.works} chantiers`; });
    await run('Fond de carte (OpenFreeMap)', async () => { const j = await Sources.jfetch('https://tiles.openfreemap.org/styles/liberty', {}, 10000); return j.name || 'style chargé'; });
    await run('Itinéraire (Valhalla / OSRM)', async () => { const r = await Router.getRoutes({ from: { lat: c.lat, lon: c.lon }, to: { lat: c.lat + 0.01, lon: c.lon + 0.012 }, alternatives: false }); return `${r.routes[0].steps.length} manœuvres — serveur : ${r.engine}${r.errors.length ? ' (secours après : ' + r.errors[0] + ')' : ''}`; });
    await run('Recherche d’adresse (Photon)', async () => { const r = await Places.suggest('Paris', c); return r.length + ' résultat(s)'; });
    await run('Bornes de recharge (Overpass)', async () => { const j = await Sources.overpass(`[out:json][timeout:10];nwr["amenity"="charging_station"](around:3000,${c.lat.toFixed(4)},${c.lon.toFixed(4)});out center 20;`); return (j.elements || []).length + ' borne(s) à moins de 3 km'; });
    await run('Prix carburants (gouv.fr)', async () => { await RF.src.refreshAll(); const s = RF.src.status.carburants; if (!s || s.state !== 'ok') throw new Error((s && s.msg) || 'indisponible'); return s.n + ' station(s) avec prix dans la zone (France uniquement)'; });
    await run('Météo (Open-Meteo)', async () => { const s = RF.src.status.meteo; if (!s || s.state !== 'ok') throw new Error((s && s.msg) || 'indisponible'); return 'ok'; });
    const o = RF.geminiOpts();
    if (o.openaiKey) await run('OpenAI (' + o.openaiModel + ')', async () => { const j = await AI.openaiGenerate({ openaiKey: o.openaiKey, openaiModel: o.openaiModel, timeoutMs: 20000 }, { contents: [{ role: 'user', parts: [{ text: 'Réponds : ok' }] }], generationConfig: { maxOutputTokens: 10 } }); return j.candidates ? 'répond' : 'réponse vide'; });
    if (o.deepseekKey) await run('DeepSeek (' + o.deepseekModel + ')', async () => { const j = await AI.deepseekGenerate({ deepseekKey: o.deepseekKey, deepseekModel: o.deepseekModel, timeoutMs: 20000, kind: 'test' }, { contents: [{ role: 'user', parts: [{ text: 'Réponds : ok' }] }], generationConfig: { maxOutputTokens: 10 } }); return j.candidates ? 'répond' : 'réponse vide'; });
    if (o.key) await run('Gemini (' + o.model + ')', async () => { const j = await AI.generate({ key: o.key, model: o.model, timeoutMs: 15000 }, { contents: [{ role: 'user', parts: [{ text: 'Réponds : ok' }] }], generationConfig: { maxOutputTokens: 10 } }); return j.candidates ? 'répond' : 'réponse vide'; });
    else line('Gemini').call(null, false, 'Aucune clé enregistrée');
    btn.disabled = false;
  };
  $('#s-syncnow').onclick = async () => { settings.syncOn = true; $('#s-sync').checked = true; const el = $('#sync-status'); if (el) el.textContent = '…'; const r = RF.syncNow ? await RF.syncNow(true) : null; UI.toast(r ? `↓ ${r.got.reports + r.got.stories} · ↑ ${r.sent}` : (RF.t ? RF.t('Synchronisation impossible (hors ligne ?)') : 'Synchronisation impossible (hors ligne ?)'), 2500); };
  $('#s-aiclear').onclick = () => { AI.Cache.clear(); AI.SemCache.clear(false); toast('Réponses en cache vidées (les récits de lieux sont gardés)'); };

  $('#s-journal').onclick = () => RF.showJournal && RF.showJournal();
  // 8.3 : 4 langues ; enregistrement immédiat (localStorage) et traduction de l'écran sans recharger
  $('#s-lang').onchange = () => { RF.setLang ? RF.setLang($('#s-lang').value) : (settings.lang = $('#s-lang').value, RF.saveSettings()); UI.toast((window.Translations && Translations.LANG_LABEL[settings.lang]) || settings.lang, 1800); fillNarr(); };   // 9.5 : options de voix dans la nouvelle langue

  /* ---------- voix des récits ---------- */
  function fillNarr() {
    const V = window.Voice; if (!V) return;
    $('#s-narr').value = settings.narrVoice || 'auto';
    $('#s-musicduck').value = settings.musicDuck || 'pause';
    $('#s-perf').value = settings.perfMode || 'auto';
    $('#s-lang').value = window.Translations ? Translations.normLang(settings.lang) : settings.lang || 'fr-FR';
    $('#s-ttsvoice').innerHTML = V.GEMINI_VOICES.map(([n, d]) => `<option value="${n}">${n} — ${tt(d)}</option>`).join('');
    $('#s-ttsvoice').value = settings.ttsVoice || 'Despina';
    $('#s-oavoice').innerHTML = V.OPENAI_VOICES.map((n) => `<option value="${n}">${n}${n === 'marin' || n === 'cedar' ? ' ' + tt('(recommandée)') : ''}</option>`).join('');
    $('#s-oavoice').value = settings.ttsOpenaiVoice || 'marin';
    const dv = RF.deviceVoices ? RF.deviceVoices() : [];
    const nonFr = settings.lang && settings.lang !== 'fr-FR' && settings.lang !== 'fr';
    $('#s-devvoice').innerHTML = `<option value="">${tt('Voix par défaut du téléphone')}</option><option value="auto">${tt(nonFr ? 'Meilleure voix installée pour la langue choisie' : 'Meilleure voix française installée')}</option>`
      + dv.map((v, i) => `<option value="${UI.esc(v.name)}">${UI.esc(V.voiceLabel(v, i))}</option>`).join('');
    $('#s-devvoice').value = settings.deviceVoice || '';
    if ($('#s-devvoice').value !== (settings.deviceVoice || '')) $('#s-devvoice').value = '';
    $('#s-narrinfo').textContent = (RF.narratorInfo ? RF.narratorInfo() : '') + (dv.length ? ` · ${dv.length} ${tt('voix sur le téléphone pour cette langue')}` : '') + (RF.langVoiceInfo ? ' · ' + RF.langVoiceInfo() : '');
  }
  function readNarr() {
    settings.narrVoice = $('#s-narr').value; settings.musicDuck = $('#s-musicduck').value; settings.aiEco = $('#s-aieco').checked; settings.perfMode = $('#s-perf').value; settings.ttsVoice = $('#s-ttsvoice').value; settings.ttsOpenaiVoice = $('#s-oavoice').value;
    const dv = $('#s-devvoice').value; if (dv !== (settings.deviceVoice || '')) { settings.deviceVoice = dv; RF.applyDeviceVoice && RF.applyDeviceVoice(); }
  }
  ['#s-narr', '#s-aieco', '#s-perf', '#s-musicduck', '#s-ttsvoice', '#s-oavoice', '#s-devvoice'].forEach((id) => { $(id).onchange = () => { readNarr(); RF.saveSettings(); fillNarr(); }; });
  $('#s-narrtest').onclick = () => {
    readNarr(); Speech.unlock();
    settings.gemini.key = $('#s-gemini').value.trim() || settings.gemini.key;
    settings.openai = Object.assign({}, settings.openai, { key: $('#s-openai').value.trim() || (settings.openai && settings.openai.key) || '' });
    if (!Speech.on) { toast('La voix est coupée : activez « Guidage et alertes vocales ».'); return; }
    RF.narrate('Bonjour ! Je suis la voix qui vous racontera l’histoire des lieux traversés : les villages, les châteaux, les églises du XIIe siècle, les souvenirs de la Première Guerre mondiale… Bonne route !', { interrupt: true });
    setTimeout(fillNarr, 6000);
  };

  /* ---------- voix : test ---------- */
  $('#s-voicetest').onclick = () => {
    Speech.unlock();
    const ok = Speech.test();
    RF.banner('<span style="font-size:22px">⚠️</span><span>Test : zone de danger dans 3 km</span>', false, 5000);
    Speech.vibrate([120, 80, 120]);
    setTimeout(() => { $('#s-voiceinfo').textContent = (ok ? '✔ Annonce envoyée. ' : '✘ Aucun moteur vocal. ') + Speech.info(); }, 400);
  };

  /* ---------- zones de danger ---------- */
  function renderZonesInfo() {
    const m = RF.zonesMeta();
    $('#s-zonesinfo').textContent = m.at
      ? `${m.zones} zones · ${m.accidents} accidents (${(m.years || []).join(', ')}) · ${m.works} chantiers en cours · mis à jour le ${new Date(m.at).toLocaleDateString('fr-FR')}`
      : `${m.zones} zones (chantiers uniquement : ${m.works}). Accidentologie ONISR pas encore téléchargée (~10 Mo, une fois tous les 4 mois).`;
  }
  $('#s-zonesdl').onclick = async () => {
    const b = $('#s-zonesdl'); b.disabled = true;
    try { const r = await RF.loadAccidents((m) => { $('#s-zonesinfo').textContent = m; }); toast(`${r.count} accidents analysés`); }
    catch (e) { $('#s-zonesinfo').textContent = '✘ ' + (e.message || e) + ' — vous pouvez importer le fichier « caract-AAAA.csv » téléchargé depuis data.gouv.fr.'; b.disabled = false; return; }
    b.disabled = false; renderZonesInfo();
  };
  $('#s-zonesfile').onchange = async (e) => {
    try { const n = await RF.importAccidents(Array.from(e.target.files || [])); toast(`${n} accidents importés`); renderZonesInfo(); }
    catch (x) { $('#s-zonesinfo').textContent = '✘ ' + (x.message || x); }
    e.target.value = '';
  };

  /* ---------- proches ---------- */
  function renderContacts() {
    const box = $('#contacts'); box.innerHTML = '';
    (settings.contacts || []).forEach((c, i) => {
      const d = document.createElement('div'); d.className = 'card'; d.style.cssText = 'display:flex;align-items:center;gap:10px;margin:6px 0';
      d.innerHTML = `<span style="font-size:20px">👤</span><div style="flex:1;min-width:0"><b>${esc(c.name)}</b><div class="m" style="margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.sub || '')}</div></div>`;
      const t = document.createElement('button'); t.className = 'btn small'; t.textContent = 'Temps'; t.onclick = async () => {
        try { const r = await window.Assistant.tools.travel_time_to_contact({ name: c.name }); toast(r.phrase || r.error, 4000); if (r.phrase) Speech.speak(r.phrase); } catch (x) { toast(x.message || String(x)); }
      };
      const x = document.createElement('button'); x.className = 'round'; x.style.cssText = 'width:36px;height:36px'; x.innerHTML = UI.icon('close', 18); x.setAttribute('aria-label', 'Supprimer ce proche');
      x.onclick = () => { settings.contacts.splice(i, 1); RF.saveSettings(); renderContacts(); };
      d.appendChild(t); d.appendChild(x); box.appendChild(d);
    });
  }
  $('#s-addcontact').onclick = async () => {
    const res = await dialog({ title: 'Ajouter un proche', html: '<div class="form"><label>Prénom <input id="ct-name" autocomplete="off"></label><label>Adresse <input id="ct-addr" autocomplete="off" placeholder="12 rue …, ville"></label></div>', buttons: [{ label: 'Annuler', value: false }, { label: 'Ajouter', value: true, kind: 'primary' }] });
    if (!res) return;
    const name = ($('#ct-name') || {}).value || '', addr = ($('#ct-addr') || {}).value || '';
    if (!name.trim() || !addr.trim()) { toast('Prénom et adresse requis'); return; }
    try {
      const r = await Places.suggest(addr, RF.near()); if (!r.length) throw new Error('Adresse introuvable');
      settings.contacts = settings.contacts || []; settings.contacts.push({ name: name.trim(), lat: r[0].lat, lon: r[0].lon, sub: r[0].name + (r[0].sub ? ', ' + r[0].sub : '') });
      RF.saveSettings(); renderContacts(); toast('Proche ajouté');
    } catch (x) { toast(x.message || String(x)); }
  };

  /* ---------- journal ---------- */
  $('#s-logs').onclick = () => {
    const pre = $('#logs'); pre.classList.toggle('hidden');
    const st = UI.store.stats ? UI.store.stats() : null, told = Object.keys(UI.store.get('narr.told', {}) || {}).length;
    const stLine = st ? `Stockage ${(st.size / 1e6).toFixed(2)} M car. · caches effacés ${st.evictions} · écritures ratées ${st.fails}${st.lastFail ? ' (' + st.lastFail + ')' : ''} · histoires mémorisées ${told}` : '';
    if (window.BigStore) BigStore.stats().then((b) => { const l = `Grande mémoire ${(b.bytes / 1e6).toFixed(1)} Mo / ${(Math.min(2.5e9, b.quota * 0.6) / 1e9).toFixed(1)} Go · ${b.n} entrées · protégée : ${b.persisted ? 'oui' : 'non'}`; pre.textContent = pre.textContent.replace(/^(.*\n.*)/, '$1\n' + l); });
    pre.textContent = [`RoadFusion Pulse ${RF.VERSION}${RF.otaInfo ? ' · ' + RF.otaInfo() : ''} · ${Speech.info()} · rendu ${MapView.fps || '—'} i/s`, stLine].concat(RF.logs().slice().reverse().map((l) => `${new Date(l.t).toLocaleTimeString('fr-FR')} [${l.cat}] ${l.msg}`)).join('\n');
  };

  $('#s-reset').onclick = () => { settings.onboarded = false; RF.saveSettings(); RF.showOnboarding(); };
  RF.renderSources && null;

  /* ---------- introduction ---------- */
  RF.showOnboarding = function () {
    const ob = $('#onboarding');
    ob.innerHTML = `<div class="slides"><h1>Bienvenue dans <b>RoadFusion Pulse</b></h1>
      <p>Votre GPS tout-en-un : guidage vocal, alertes fusionnées de plusieurs sources et assistant Gemini.</p>
      <div class="feat"><div class="ic">🧭</div><div><b>Guidage pas à pas</b><span>Alternatives, péages, recalcul automatique, vitesse limite.</span></div></div>
      <div class="feat"><div class="ic">🚦</div><div><b>Alertes fusionnées</b><span>Accidents, ralentissements, travaux, zones de danger, avec un indice de fiabilité.</span></div></div>
      <div class="feat"><div class="ic">✨</div><div><b>Assistant Gemini</b><span>« Emmène-moi à la gare », « où recharger ? », « le diesel le moins cher ? »</span></div></div>
      <div class="feat"><div class="ic">🔌</div><div><b>Voiture électrique</b><span>Autonomie réelle et arrêts de recharge planifiés.</span></div></div>
      <p class="note">Ajoutez ensuite votre clé Gemini gratuite dans l’onglet Assistant. L’application demandera l’accès à la position et, pour la voix, au micro.</p></div>
      <button class="btn primary" id="ob-go" style="flex:none;width:100%">Commencer</button>`;
    ob.classList.remove('hidden');
    $('#ob-go').onclick = () => { Speech.unlock(); settings.onboarded = true; RF.saveSettings(); ob.classList.add('hidden'); ob.innerHTML = ''; RF.startGps(); };
  };

  /* ---------- crédits ---------- */
  $('#credits').textContent = `RoadFusion Pulse ${RF.VERSION}. Cartes © contributeurs OpenStreetMap, OpenFreeMap, OpenMapTiles · Itinéraires Valhalla et OSRM (FOSSGIS) · Adresses Photon (Komoot) · Météo Open-Meteo · Prix des carburants data.economie.gouv.fr · Bornes OpenStreetMap / Open Charge Map · Travaux DATEX II Bison Futé / DIR (Licence Ouverte) · Accidentologie ONISR (data.gouv.fr, Licence Ouverte) · Relief Mapzen Terrain Tiles · Culture Wikipédia (CC BY-SA) · Transports en commun : Transitous (transitous.org/sources), SNCF, Île-de-France Mobilités, Rémi (données ouvertes) · Assistant Google Gemini. Code sous licence libre GPL-3.0.`;
})();
