/* RoadFusion Pulse — assistant de conduite Gemini : conversation texte / voix, outils (itinéraire, carburant, recharge, alertes…) */
(function () {
  'use strict';
  const { $, $$, esc, toast, Speech, fmtDist, fmtDur, fmtClock } = UI;
  const G = Geo;
  let RF, S, settings;
  let history = [], busy = false, rec = null;

  const SUGGESTIONS = [
    'Où est la station la moins chère près de moi ?', 'Y a-t-il des alertes sur ma route ?', 'Emmène-moi à la maison', 'Où puis-je recharger ma voiture ?',
    'Pharmacie la plus proche', 'Résume mon trajet', 'Y a-t-il des radars à venir ?',
  ];
  const TOOL_LABEL = {
    navigate_to: 'Calcul de l’itinéraire', find_nearby: 'Recherche à proximité', cheapest_fuel: 'Comparaison des prix du carburant', route_status: 'État du trajet',
    plan_charging: 'Plan de recharge', vehicle_status: 'Véhicule', alerts_nearby: 'Alertes autour de vous', report_hazard: 'Signalement', add_stop: 'Ajout d’une étape', navigation_control: 'Commande de navigation',
  };

  const hasKey = () => AI.hasAnyKey(RF.geminiOpts());
  const fetchImpl = (u, i) => (Assistant.fetchImpl || fetch)(u, i);

  /* ---------- affichage ---------- */
  function addMsg(kind, text) {
    const d = document.createElement('div'); d.className = 'msg ' + kind; d.textContent = text;
    const log = $('#ai-log'); log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function addAction(label, fn) {
    const b = document.createElement('button'); b.className = 'btn small'; b.style.alignSelf = 'flex-start'; b.textContent = label; b.onclick = fn;
    const log = $('#ai-log'); log.appendChild(b); log.scrollTop = log.scrollHeight;
  }
  function renderSugg() {
    const box = $('#ai-sugg'); box.innerHTML = '';
    SUGGESTIONS.slice(0, 6).forEach((t) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = t; b.onclick = () => send(t); box.appendChild(b); });
  }
  function renderSetup() {
    const box = $('#ai-setup');
    if (hasKey()) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.classList.remove('hidden');
    box.innerHTML = `<div class="setup"><b>Activez l’assistant Gemini (gratuit)</b>
      <ol><li>Ouvrez cette adresse dans votre navigateur : <input id="ai-url" readonly value="https://aistudio.google.com/apikey" style="width:100%;margin-top:4px;padding:8px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--txt)"></li>
      <li>Connectez-vous avec votre compte Google, puis « Créer une clé API ».</li>
      <li>Copiez la clé (elle commence par <code>AIza</code>) et collez-la ici :</li></ol>
      <div style="display:flex;gap:8px"><input id="ai-key" type="password" placeholder="AIza…" autocomplete="off" spellcheck="false" style="flex:1;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--panel2);color:var(--txt);padding:0 12px;font-size:15px"><button class="btn small primary" id="ai-keysave">Valider</button></div>
      <p class="note" style="margin:10px 0 0">La clé reste uniquement sur cet appareil. Elle n’est jamais intégrée à l’application ni envoyée ailleurs qu’à Google.</p></div>`;
    $('#ai-url').onfocus = (e) => e.target.select();
    $('#ai-keysave').onclick = () => {
      const k = $('#ai-key').value.trim(); if (k.length < 20) { toast('Clé trop courte : collez la clé complète'); return; }
      settings.gemini.key = k; RF.saveSettings(); renderSetup(); RF.syncSettingsForm && RF.syncSettingsForm();
      addMsg('bot', 'Clé enregistrée. Posez-moi une question ou donnez-moi un ordre, par exemple « emmène-moi à la gare ».');
    };
  }

  /* ---------- contexte et outils ---------- */
  function context() {
    const me = S.me;
    return {
      maintenant: new Date().toLocaleString('fr-FR'), position: me ? { lat: +me.lat.toFixed(5), lon: +me.lon.toFixed(5), precision_m: Math.round(me.acc || 0) } : null, vitesse_kmh: me ? Math.round((me.speed || 0) * 3.6) : null,
      // 7.0 : cap et lieux proches, pour répondre à « c'est quoi ce château ? »
      cap: me && me.heading != null && !isNaN(me.heading) ? { degres: Math.round(me.heading), vers: compass(me.heading) } : null,
      lieux_proches: me && RF.nearbyContext ? RF.nearbyContext(me, settings.aiEco !== false ? 5 : 8).map((x) => (settings.aiEco !== false && x.resume ? Object.assign({}, x, { resume: x.resume.slice(0, 140) }) : x)) : [],
      mode: S.mode, destination: S.dest ? S.dest.name : null, france: !!settings.france, carburant_prefere: settings.fuelType,
      vehicule_electrique: settings.vehicle.enabled ? Object.assign({ autonomie_km: Math.round(EV.rangeKm(RF.vehicle())) }, RF.vehicle()) : null,
      domicile: settings.home ? settings.home.name : null, travail: settings.work ? settings.work.name : null,
    };
  }
  // 8.1 : questions dont la réponse change d'une minute à l'autre → jamais de cache
  const LIVE_Q = /\b(maintenant|actuellement|aujourd|ce soir|demain|trafic|bouchon|embouteillage|accident|police|contr[oô]le|prix|co[uû]te|tarif|ouvert|ferm[ée]|horaire|batterie|autonomie|recharge|charge|borne|station|essence|gazole|carburant|itin[ée]raire|trajet|ma route|quelle route|arriv|combien de temps|quelle distance|à quelle distance|m[ée]t[ée]o|pluie|neige|temp[ée]rature|o[uù] est|o[uù] sont|la plus proche|le plus proche|heure|navigation|guidage|[ée]tape|signal)/i;
  const CACHE_TOOLS = new Set(['heritage_nearby', 'paris_history']);
  const LOCAL_Q = /\b(ce|cet|cette|ces|ici|là|la-bas|là-bas|devant|derrière|gauche|droite|autour|proche|près|voit|vois)\b/i;
  const compass = (b) => ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(((b % 360) + 360) % 360 / 45) % 8];
  const round1 = (x) => Math.round(x * 10) / 10;

  async function resolvePlace(q) {
    const n = RF.norm(q);
    if (/\b(maison|domicile|chez moi)\b/.test(n)) { if (settings.home) return settings.home; throw new Error('Le domicile n’est pas encore enregistré (Réglages › Mes lieux).'); }
    if (/\b(travail|boulot|bureau)\b/.test(n)) { if (settings.work) return settings.work; throw new Error('Le lieu de travail n’est pas encore enregistré (Réglages › Mes lieux).'); }
    return Places.geocode(q, RF.near());
  }
  const routeSummary = (r) => ({ destination: S.dest && S.dest.name, duree_min: Math.round(r.effDur / 60), distance_km: round1(r.dist / 1000), arrivee: fmtClock(r.effDur), retard_incidents_min: Math.round(r.delay / 60), peages: r.engine === 'valhalla' ? !!r.tolls : 'inconnu', cout_peages_estime_eur: window.Zen && Zen.tollCost(r) ? Zen.tollCost(r).eur : undefined, via: r.via || '', alertes_sur_route: r.alerts.length });

  const tools = {
    async plan_departure(a) {
      const m = /(\d{1,2})\s*[h:.]\s*(\d{2})?/.exec(String(a.arrive_by || ''));
      if (!m) return { error: 'Heure d’arrivée illisible (attendu : HH:MM).' };
      let r = S.routes && S.routes[S.routeIdx];
      if (a.destination && (!S.dest || !new RegExp(a.destination.slice(0, 12), 'i').test(S.dest.name))) {
        const p = await resolvePlace(a.destination);
        const me = RF.near();
        const res = await Router.getRoutes({ from: { lat: me.lat, lon: me.lon }, to: { lat: p.lat, lon: p.lon }, alternatives: false, costing: 'auto', avoid: S.avoid });
        r = res.routes[0]; if (r) { r.index = Nav.indexEvents(r.path, S.fused); r.dest = p.name; }
      }
      if (!r) return { error: 'Aucun itinéraire : donnez la destination.' };
      const delay = r.delay != null ? r.delay : Nav.delayAhead(r.index || [], 0, 45);
      const p = Zen.departureFor(+m[1], +(m[2] || 0), r.dur, delay, Date.now());
      return { destination: r.dest || (S.dest && S.dest.name), arrivee_voulue: p.arriveText, depart_conseille: p.departText, duree_trajet_min: Math.round(r.dur / 60), retard_incidents_min: Math.round(delay / 60), marge_min: p.marginMin, deja_trop_tard: p.late, note: 'Durée calculée sans trafic en temps réel (non public) ; incidents connus et marge de sécurité inclus.' };
    },
    async navigate_to(a) {
      if (S.mode === 'nav') return { error: 'Une navigation est en cours. Dites « arrête la navigation » avant d’en lancer une autre, ou utilisez une étape.' };
      const p = await resolvePlace(a.query);
      if (a.avoid_tolls != null) S.avoid.tolls = !!a.avoid_tolls;
      if (a.avoid_highways != null) S.avoid.highways = !!a.avoid_highways;
      RF.closeSearch();
      await RF.previewTo(p);
      const r = S.routes[S.routeIdx]; if (!r) return { error: 'Aucun itinéraire trouvé vers ' + p.name };
      return Object.assign({ lieu: p.name + (p.sub ? ', ' + p.sub : ''), statut: 'Itinéraire affiché. Le guidage ne démarre qu’après confirmation (bouton Démarrer ou commande « démarre »).' }, routeSummary(r));
    },
    async find_nearby(a) {
      const km = Math.min(30, Math.max(0.5, +a.radius_km || 3)), lim = Math.min(8, Math.max(1, a.limit || 3));
      let list = await RF.searchPlaces(a.category, km * 1000, 25);
      Assistant.lastCat = a.category;
      // 9.1 : filtres extraits par l'IA (ouvert maintenant, recharge rapide)
      if (a.open_now) list = list.filter((p) => { const t = p.tags || {}; if (/24\/7/.test(t.opening_hours || p.hours || '')) return true; const o = window.Stations && Stations.openNow ? Stations.openNow(p.horaires || (p.meta && p.meta.horaires), p.auto24 || (p.meta && p.meta.auto24)) : null; return o !== false; });
      if (a.fast_only) list = list.filter((p) => (p.kw || 0) >= 50);
      return { categorie: a.category, filtres: { ouvert: !!a.open_now, rapide: !!a.fast_only }, resultats: list.slice(0, lim).map((p) => ({ nom: p.name, distance_m: Math.round(p.d), direction: compass(G.bearing(RF.near().lat, RF.near().lon, p.lat, p.lon)), horaires: p.hours || undefined, puissance_kw: p.kw ? Math.round(p.kw) : undefined, prises: p.ports || undefined, prix_eur: p.price ? { [settings.fuelType]: p.price } : undefined })), total_trouves: list.length };
    },
    async cheapest_fuel(a) {
      const km = Math.min(40, Math.max(1, +a.radius_km || 10)), me = RF.near();
      const fuel = a.fuel_type || settings.fuelType;
      let st = RF.src.stations();
      if (!st.length) { await RF.src.refreshAll(); st = RF.src.stations(); }
      const all = st.filter((s) => s.prices[fuel] && (!a.open_now || !window.Stations || Stations.openNow(s.horaires, s.auto24) !== false)).map((s) => ({ s, d: G.haversine(me.lat, me.lon, s.lat, s.lon) })).filter((x) => x.d <= km * 1000);
      const list = all.slice().sort((x, y) => x.s.prices[fuel] - y.s.prices[fuel]).slice(0, 4);
      if (list.length) Assistant.lastPlace = { name: list[0].s.name, lat: list[0].s.lat, lon: list[0].s.lon, icon: '⛽' };
      if (!list.length) return { error: 'Aucun prix de ' + fuel + ' disponible dans ce rayon. Les prix officiels ne couvrent que la France.' };
      return { carburant: fuel, nombre_trouvees: all.length, filtre_ouvert_maintenant: !!a.open_now, source: 'prix-carburants.gouv.fr (données officielles)', stations: list.map(({ s, d }) => ({ nom: s.name, prix_eur: s.prices[fuel], distance_km: round1(d / 1000), maj: s.maj ? new Date(s.maj).toLocaleDateString('fr-FR') : undefined })) };
    },
    async route_status() {
      if (S.mode === 'nav' && S.nav && S.nav.st) {
        const N = S.nav, st = N.st, delay = Nav.delayAhead(S.eventIndex, st.along, 45);
        const ahead = S.eventIndex.filter((it) => it.along > st.along && it.along - st.along < 30000 && Fusion.TYPES[it.ev.type] && Fusion.TYPES[it.ev.type].dynamic && Incidents.isConfirmed(it.ev)).slice(0, 5).map((it) => {
          const protectedZone = settings.france && ['police'].includes(it.ev.type);
          if (protectedZone) return { type: RF.label(it.ev), zone: 'à proximité', message: 'Vigilance routière dans ce secteur.' };
          return { type: RF.label(it.ev), dans_km: round1((it.along - st.along) / 1000), retard_min: it.ev.delaySec ? Math.round(it.ev.delaySec / 60) : 0, detail: it.ev.text || '' };
        });
        return { mode: 'navigation en cours', destination: S.dest.name, reste_km: round1(st.remDist / 1000), reste_min: Math.round((st.remDur + delay) / 60), arrivee: fmtClock(st.remDur + delay), prochaine_consigne: st.step.text, dans_m: Math.round(st.distToStep), retard_incidents_min: Math.round(delay / 60), alertes_a_venir: ahead };
      }
      const r = S.routes[S.routeIdx];
      if (S.mode === 'preview' && r) return Object.assign({ mode: 'itinéraire affiché (pas encore démarré)', faits: RF.routeFacts(r) }, routeSummary(r));
      return { mode: 'aucun itinéraire', info: 'Aucune destination n’est définie. Proposez à l’utilisateur de dire où il veut aller.' };
    },
    async plan_charging() {
      const v = RF.vehicle();
      if (!settings.vehicle.enabled) return { error: 'Aucun véhicule électrique configuré. Ouvrez l’onglet Véhicule et renseignez la batterie, le niveau de charge et la consommation.' };
      const range = Math.round(EV.rangeKm(v));
      let route = S.mode === 'nav' && S.nav ? S.nav.route : S.routes[S.routeIdx];
      if (!route || !S.dest) {
        const near = await RF.searchPlaces('charger', 15000, 25);
        const fast = near.filter((p) => (p.kw || 0) >= 50).slice(0, 4);
        return { autonomie_km: range, niveau_pct: v.soc, info: 'Pas d’itinéraire en cours.', bornes_rapides_proches: fast.map((p) => ({ nom: p.name, distance_km: round1(p.d / 1000), puissance_kw: Math.round(p.kw), prises: p.ports || undefined })) };
      }
      let path = route.path;
      if (S.mode === 'nav' && S.nav && S.nav.st) path = G.makePath(G.slice(route.path, S.nav.st.along, route.path.length));
      const plan = await RF.computeEv({ id: route.id + (S.nav ? ':nav' : ''), path });
      return { autonomie_km: range, niveau_pct: v.soc, trajet_km: round1(path.length / 1000), faisable: plan.feasible, resume: plan.message, arrets: plan.stops.map((s) => ({ borne: s.charger.name, dans_km: round1(s.along / 1000), puissance_kw: Math.round(s.kw), arrivee_pct: Math.round(s.arriveSoc), charger_jusqu_a_pct: Math.round(s.chargeToSoc), duree_charge_min: Math.round(s.chargeMin) })), duree_charge_totale_min: Math.round(plan.totalChargeMin || 0), batterie_arrivee_pct: Math.round(plan.finalSoc || 0), avertissement: 'Estimation. Disponibilité des bornes non garantie.' };
    },
    async vehicle_status() {
      const v = RF.vehicle();
      if (!settings.vehicle.enabled) return { configure: false, info: 'Aucun véhicule électrique configuré (onglet Véhicule).' };
      return { configure: true, nom: settings.vehicle.name || undefined, batterie_kwh: v.capKwh, niveau_pct: v.soc, consommation_kwh_100km: v.cons, puissance_charge_max_kw: v.maxKw, autonomie_estimee_km: Math.round(EV.rangeKm(v)), note: 'Niveau saisi à la main par l’utilisateur.' };
    },
    async alerts_nearby(a) {
      const km = Math.min(60, Math.max(1, +a.radius_km || 10)), me = RF.near();
      const list = S.fused.filter((e) => Fusion.TYPES[e.type] && Fusion.TYPES[e.type].dynamic && Incidents.isConfirmed(e)).map((e) => ({ e, d: G.haversine(me.lat, me.lon, e.lat, e.lon) })).filter((x) => x.d <= km * 1000 && x.e.confidence >= 40).sort((x, y) => {
        const gx = settings.france && ['police'].includes(x.e.type), gy = settings.france && ['police'].includes(y.e.type);
        if (gx && gy) return 0;
        if (gx) return 1;
        if (gy) return -1;
        return x.d - y.d;
      }).slice(0, 10);
      const onRoute = new Set((S.eventIndex || []).map((it) => it.ev.id));
      const zones = (RF.zones || []).map((z) => ({ z, d: G.haversine(me.lat, me.lon, z.lat, z.lon) - z.radiusM })).filter((x) => x.d <= km * 1000).sort((x, y) => x.d - y.d).slice(0, 3)
        .map(({ z, d }) => ({ type: 'Zone de danger (4 km)', raison: Zones.reasonText(z), distance_km: round1(Math.max(0, d) / 1000), source: 'accidentologie ONISR et chantiers DATEX II' }));
      return { rayon_km: km, total: list.length, zones_de_danger: zones, alertes: list.map(({ e, d }) => {
        const protectedZone = settings.france && ['police'].includes(e.type);
        if (protectedZone) return { type: RF.label(e), zone: 'à proximité', message: 'Vigilance routière dans ce secteur.' };
        return { type: RF.label(e), detail: e.text || '', distance_km: round1(d / 1000), direction: compass(G.bearing(me.lat, me.lon, e.lat, e.lon)), fiabilite_pct: e.confidence, confirmation: Incidents.confirmation(e), signale_il_y_a_min: e.ts ? Math.round((Date.now() - e.ts) / 60000) : undefined, retard_min: e.delaySec ? Math.round(e.delaySec / 60) : undefined, sur_mon_itineraire: onRoute.has(e.id) || undefined };
      }) };
    },
    async travel_time_to_contact(a) {
      const q = String(a.name || '').toLowerCase().trim();
      const c = (settings.contacts || []).find((x) => x.name.toLowerCase() === q) || (settings.contacts || []).find((x) => x.name.toLowerCase().includes(q));
      if (!c) return { error: 'Proche inconnu. Proches enregistrés : ' + ((settings.contacts || []).map((x) => x.name).join(', ') || 'aucun (Réglages › Proches)') };
      const me = RF.near();
      const r = await Router.getRoutes({ from: { lat: me.lat, lon: me.lon }, to: { lat: c.lat, lon: c.lon }, avoid: S.avoid, alternatives: false });
      const route = r.routes[0];
      const delay = Nav.delayAhead(Nav.indexEvents(route.path, S.fused), 0, 45);
      return { proche: c.name, minutes: Math.round((route.dur + delay) / 60), distance_km: round1(route.dist / 1000), phrase: `Tu es à ${Math.round((route.dur + delay) / 60)} minutes de chez ${c.name}.` };
    },
    async why_this_route() {
      const r = S.mode === 'nav' && S.nav ? S.nav.route : S.routes[S.routeIdx];
      if (!r) return { error: 'Aucun itinéraire.' };
      const alts = (S.routes || []).filter((x) => x !== r).map((x) => ({ minutes: Math.round(x.dur / 60), km: round1(x.dist / 1000), peage: !!x.tolls }));
      const all = Nav.indexEvents(r.path, S.fused).filter((it) => Incidents.isConfirmed(it.ev));
      const idx = all.filter((it) => it.rel !== 'opposite' && it.rel !== 'opposite?');
      return { minutes: Math.round(r.dur / 60), km: round1(r.dist / 1000), peage: !!r.tolls, retard_incidents_min: Math.round(Nav.delayAhead(idx, 0, 45) / 60), incidents_confirmes_sur_mon_sens: idx.length, incidents_dans_l_autre_sens: all.length - idx.length,
        zones_de_danger_traversees: Zones.indexRoute(r.path, RF.zones || []).length, alternatives: alts, evite: S.avoid };
    },
    async heritage_nearby() {
      const me = RF.near();
      const f = RF.copilot ? await RF.copilot.fact(me, true) : null;
      return f ? { lieu: f.title, fait: f.text } : { error: 'Aucun lieu remarquable trouvé à proximité.' };
    },
    async paris_history(a) {                                                   // 10.5 : base locale, aucune recherche
      const q = (a && a.sujet) || '', r = window.RF_HISTORY_SEARCH ? window.RF_HISTORY_SEARCH(q, 8) : window.RF_PARIS_SEARCH ? window.RF_PARIS_SEARCH(q, 8) : [];
      return r.length ? { source: 'base locale RoadFusion Pulse (vérifiée en novembre 2026)', resultats: r, consigne: 'Réponds en peu de phrases, sans citer de source ; signale ce qui est une légende.' } : { error: 'Rien sur ce sujet dans la base locale.' };
    },
    async report_hazard(a) {
      if (!S.me) return { error: 'Position GPS indisponible : impossible de signaler.' };
      if (a.type === 'noentry' && RF.markNoEntry) { RF.markNoEntry(); return { ok: true, type: 'noentry', info: 'Sens interdit enregistré : ce passage ne sera plus proposé, itinéraire recalculé si un guidage est en cours.' }; }   // 10.3
      const ts = RF.report(a.type); if (a.type === 'police' && RF.markEphemeral) RF.markEphemeral(ts);   // 10.4 : comme le bouton
      return { ok: true, type: a.type, info: 'Signalement enregistré et partagé automatiquement avec les autres utilisateurs de RoadFusion Pulse.' };
    },
    async add_stop(a) {
      if (!S.dest) return { error: 'Aucun itinéraire : demandez d’abord une destination.' };
      const p = await resolvePlace(a.query);
      if (S.mode === 'nav') { await RF.addStopDuringNav(p); return { ok: true, etape: p.name, info: 'Étape ajoutée, recalcul en cours.' }; }
      if (S.mode !== 'preview') return { error: 'Aucun itinéraire affiché.' };
      await new Promise((res) => { RF.addStop(p); setTimeout(res, 50); });
      return { ok: true, etape: p.name, info: 'Étape ajoutée à l’itinéraire affiché.' };
    },
    async navigation_control(a) {
      switch (a.action) {
        case 'start': if (S.mode !== 'preview' || !S.routes.length) return { error: 'Aucun itinéraire affiché à démarrer.' }; RF.startNav(); return { ok: true, info: 'Guidage démarré.' };
        case 'stop': if (S.mode === 'nav') { RF.stopNav(); return { ok: true }; } if (S.mode === 'preview') { RF.leavePreview(); return { ok: true }; } return { error: 'Aucune navigation en cours.' };
        case 'mute': Speech.muted = true; Speech.cancel(); return { ok: true, voix: 'coupée' };
        case 'unmute': Speech.muted = false; return { ok: true, voix: 'activée' };
        default: return { error: 'Action inconnue' };
      }
    },
  };
  async function runTool(name, args) {
    const fn = tools[name]; if (!fn) return { error: 'Outil inconnu : ' + name };
    return fn(args || {});
  }

  /* ---------- envoi ---------- */
  function errorText(e) {
    if (e && e.name === 'GeminiError') return e.message;
    if (e && e.name === 'AbortError') return 'Gemini met trop de temps à répondre. Réessayez.';
    return 'Erreur : ' + ((e && e.message) || e);
  }

  /** 12.5.2 : « les infos », « le journal », « mon récap » : lu tout de suite, sans IA ni clé (comme « OK Google, les infos »). */
  const NEWS_CMD = /^(?:🎤\s*)?(?:(?:ok|dis|hey)\s+\w+\s*,?\s*)?(?:(?:lis|lit|joue|mets|donne|raconte)[- ]?(?:moi)?\s+)?(?:quelles sont\s+|c'est quoi\s+|c’est quoi\s+)?(les infos|les informations|les actualités|les actus|les nouvelles|le journal|l'actualité|l’actualité|mon récap|le récap|mon briefing)\s*\??\s*$/i;
  function newsCommand(text) {
    const m = NEWS_CMD.exec(String(text || '').trim()); if (!m || !RF.journal) return false;
    if (/récap|briefing/i.test(m[1])) RF.journal.recap(true); else RF.journal.play();
    return true;
  }
  async function exchange(parts, userLabel, opts) {
    opts = opts || {};
    if (busy) return null;
    const q0 = parts && parts.length === 1 && parts[0].text ? parts[0].text : '';
    // 12.5.10 : « raconte-moi Jack et le haricot magique » : l'histoire choisie, sans IA ni clé
    if (q0 && RF.storyCommand) {
      const r = await RF.storyCommand(q0).catch(() => false);
      if (r) {
        if (userLabel) addMsg('user', userLabel);
        addMsg('bot', r.played ? 'Voici « ' + r.played.title + ' ».' : r.locked ? '« ' + r.locked.title + ' » sera disponible le ' + new Date(r.locked.locked).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '.' : r.notFound ? 'Je n’ai pas trouvé « ' + r.notFound + ' ». Voici la liste des histoires.' : r.noFav ? 'Pas encore de conte favori : touche l’étoile ☆ à côté d’une histoire.' : 'Que veux-tu écouter ?');
        return null;
      }
    }
    // 12.6.0 : « prochain train pour Paris depuis Toury », « prochain car pour Chartres », « bus scolaire » : horaires lus, sans IA ni clé
    // 12.7.0 : « itinéraire en transports pour Châtelet » : trajet calculé (Transitous), lu et affiché
    if (q0 && RF.itiCommand) {
      const r = await RF.itiCommand(q0).catch(() => false);
      if (r) { if (userLabel) addMsg('user', userLabel); addMsg('bot', r.text); return null; }
    }
    if (q0 && RF.transportCommand) {
      const r = await RF.transportCommand(q0).catch(() => false);
      if (r) { if (userLabel) addMsg('user', userLabel); addMsg('bot', r.text); return null; }
    }
    if (q0 && newsCommand(q0)) { if (userLabel) addMsg('user', userLabel); addMsg('bot', /récap|briefing/i.test(q0) ? 'Voici ton récap.' : 'Voici ton journal.'); return null; }
    if (!hasKey()) { renderSetup(); addMsg('err', 'Ajoutez votre clé Gemini pour utiliser l’assistant.'); if (S.mode !== 'nav') RF.showTab('assistant'); else toast('Ajoutez votre clé Gemini dans l’onglet Assistant (hors navigation)'); return null; }
    busy = true; $('#ai-send').disabled = true;
    if (userLabel) addMsg('user', userLabel);
    const typing = addMsg('bot', ''); typing.classList.add('typing');
    const o = RF.geminiOpts();
    let usedNav = false;
    // 8.1 : réponse vocale → 100 jetons au plus ; écrite → 300 en mode économie
    const voice = /^🎤/.test(userLabel || '') || parts.some((p) => p.inlineData) || !!opts.voice || S.mode === 'nav';
    const maxTokens = voice ? 100 : settings.aiEco !== false ? 300 : 700;
    const q = parts.length === 1 && parts[0].text ? parts[0].text.trim() : '';
    const local = !!q && LOCAL_Q.test(q);
    const me = S.me || null;
    const poi = local && me && RF.nearbyContext ? ((RF.nearbyContext(me, 1)[0] || {}).nom || (RF.nearbyContext(me, 1)[0] || {}).name || '') : '';
    const ck = q && !LIVE_Q.test(q) && !(local && !me) ? { kind: 'question', q, lat: local ? me.lat : null, lon: local ? me.lon : null, poi } : null;
    try {
      const cached = ck ? await AI.SemCache.get(ck) : null;
      Assistant.lastEnd = false;
      if (cached) {
        RF.log && RF.log('ia', 'réponse servie par le cache local (aucun appel)');
        typing.classList.remove('typing'); typing.textContent = cached;
        if (settings.speakAnswers !== false || opts.speak) (RF.narrate || Speech.speak.bind(Speech))(cached, { interrupt: true, localized: true });
        if (opts.banner) RF.banner(`<span style="font-size:22px">✨</span><span>${esc(cached)}</span>`, false, Math.min(14000, 4000 + cached.length * 55));
        return cached;
      }
      const r = await AI.ask({
        kind: 'question', key: o.key, model: o.model, openaiKey: o.openaiKey, openaiModel: o.openaiModel, deepseekKey: o.deepseekKey, deepseekModel: o.deepseekModel, onFallback: o.onFallback,
        system: AI.systemFixed(settings.lang), context: context(), maxTokens, contents: history, parts, run: runTool, fetchImpl,
        onTool: (n) => { const t = document.createElement('div'); t.className = 'msg tool'; t.textContent = '⚙ ' + (TOOL_LABEL[n] || n) + '…'; typing.before(t); $('#ai-log').scrollTop = $('#ai-log').scrollHeight; if (n === 'navigate_to' || n === 'add_stop') usedNav = true; },
      });
      // 8.6 : fin de conversation demandée par l'utilisateur (marqueur [FIN] du modèle, jamais affiché ni prononcé)
      Assistant.lastEnd = /\[FIN\]/i.test(r.text); r.text = r.text.replace(/\s*\[FIN\]\s*/gi, ' ').trim() || 'D’accord.';
      typing.classList.remove('typing'); typing.textContent = r.text;
      // 8.1 : réponse durable (aucun outil « temps réel ») → cache sémantique 30 jours
      if (ck && r.used.every((n) => CACHE_TOOLS.has(n))) AI.SemCache.put(ck, r.text);
      history = AI.trimHistory(AI.stripAudio(r.contents), settings.aiEco !== false ? 6 : 8);
      if (settings.speakAnswers !== false || opts.speak) (RF.narrate || Speech.speak.bind(Speech))(r.text, { interrupt: true, localized: true });
      if (opts.banner) RF.banner(`<span style="font-size:22px">✨</span><span>${esc(r.text)}</span>`, false, Math.min(14000, 4000 + r.text.length * 55));
      if (usedNav && S.mode === 'preview') addAction('Voir l’itinéraire sur la carte', () => RF.showTab('map'));
      else if (r.used.includes('find_nearby') && Assistant.lastCat) { const c = Assistant.lastCat; addAction('Afficher sur la carte', () => { RF.showTab('map'); RF.showCategory(c); }); }
      return r.text;
    } catch (e) {
      typing.remove();
      // 9.6 : quota → message calme (jamais rouge) ; le guidage vocal n'utilise pas l'IA et continue
      const quota = e && e.code === 'quota', Q = RF.QUOTA_MSG || {};
      const quotaText = quota ? (e.quotaKind === 'rpm' ? 'Toutes les clés sont en pause pour une minute. Réessayez dans un instant ; le guidage vocal reste actif.' : (RF.t ? RF.t(Q.daily || '') : Q.daily) || 'L’assistant a atteint sa limite gratuite pour aujourd’hui.') : '';
      addMsg(quota ? 'bot' : 'err', quota ? '🌙 ' + quotaText : errorText(e));
      // 8.1 : plus aucun fournisseur (quota, réseau) → la voix du téléphone le dit, en deux phrases au plus
      if (e && ['quota', 'network', 'timeout', 'server', 'empty', 'key', 'region', 'model'].includes(e.code) && settings.speakAnswers !== false) {
        Speech.speak(e.code === 'quota' ? (e.quotaKind === 'rpm' ? 'L’assistant fait une pause d’une minute. Le guidage continue normalement.' : 'L’assistant a atteint sa limite gratuite pour aujourd’hui. Le guidage vocal reste actif.') : 'L’assistant en ligne ne répond pas pour le moment. Le guidage continue normalement.', { interrupt: true });
      }
      if (e && e.code === 'nokey' || e && e.code === 'auth') renderSetup();
      if (opts.banner) RF.banner('<span>' + (quota ? '🌙 ' + esc(quotaText) : '✨ ' + esc(errorText(e))) + '</span>', !quota, quota ? 9000 : 6000);
      return null;
    } finally { busy = false; $('#ai-send').disabled = false; $('#ai-log').scrollTop = $('#ai-log').scrollHeight; }
  }

  function send(text) {
    text = (text || '').trim(); if (!text) return;
    UI.Speech.unlock(); $('#ai-input').value = '';
    return exchange([{ text }], text);
  }

  /* ---------- micro ---------- */
  async function record(maxMs) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Le micro n’est pas disponible sur cet appareil.');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { throw new Error(e && e.name === 'NotAllowedError' ? 'Accès au micro refusé : autorisez-le dans les réglages Android de l’application.' : 'Micro indisponible : ' + (e.message || e.name)); }
    const AC = window.AudioContext || window.webkitAudioContext; const ctx = new AC();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) { /* ignoré */ } }
    const src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), chunks = [];
    let heard = false, silentSince = 0; const t0 = performance.now(); let done = false, resolveFn;
    const finish = () => {
      if (done) return; done = true; rec = null;
      try { proc.disconnect(); src.disconnect(); } catch (e) { /* ignoré */ }
      stream.getTracks().forEach((t) => t.stop()); try { ctx.close(); } catch (e) { /* ignoré */ }
      let n = 0; chunks.forEach((c) => { n += c.length; }); const all = new Float32Array(n); let o = 0; chunks.forEach((c) => { all.set(c, o); o += c.length; });
      resolveFn({ samples: all, rate: ctx.sampleRate, heard });
    };
    proc.onaudioprocess = (ev) => {
      const d = ev.inputBuffer.getChannelData(0); chunks.push(new Float32Array(d));
      let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * d[i]; const rms = Math.sqrt(s / (d.length / 4)); const now = performance.now();
      if (rms > 0.018) { heard = true; silentSince = 0; } else if (heard) { if (!silentSince) silentSince = now; else if (now - silentSince > 1300) finish(); }
      if (now - t0 > maxMs || (!heard && now - t0 > 7000)) finish();
    };
    src.connect(proc); proc.connect(ctx.destination);
    return new Promise((res) => { resolveFn = res; rec = { stop: finish }; });
  }
  const wavB64 = (r) => AI.toBase64(AI.encodeWav(r.samples, r.rate, 16000));

  /** Transcrit une phrase dite au micro (pour la recherche vocale de destination). */
  /** Reconnaissance native Android (pont AndroidSTT), sans clé ni envoi audio à un tiers autre que le service vocal du téléphone. */
  const nativeListen = () => new Promise((res, rej) => {
    if (!UI.Listen.start((t, err) => (err && !t ? rej(new Error(err)) : res(t)))) rej(new Error('Reconnaissance vocale native indisponible'));
  });
  async function dictate() {
    if (UI.Listen.available()) return nativeListen();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!hasKey() && SR) {
      return new Promise((res, rej) => { const r = new SR(); r.lang = 'fr-FR'; r.onresult = (e) => res(e.results[0][0].transcript); r.onerror = (e) => rej(new Error('Reconnaissance vocale indisponible')); r.onend = () => res(''); r.start(); });
    }
    if (!hasKey()) throw new Error('Ajoutez votre clé Gemini ou OpenAI (Réglages) pour utiliser la recherche vocale.');
    toast('Je vous écoute…', 3000);
    const r = await record(9000);
    if (!r.heard) throw new Error('Je n’ai rien entendu.');
    return transcribe(r);
  }
  async function transcribe(r) {
    const o = RF.geminiOpts();
    const j = await AI.generate(Object.assign({}, o, { fetchImpl, noLang: true, kind: 'transcription' }), { contents: [{ role: 'user', parts: [{ text: 'Transcris ce message vocal mot pour mot, dans la langue où il est prononcé. Réponds uniquement par la transcription, sans guillemets ni commentaire.' }, { inlineData: { mimeType: 'audio/wav', data: wavB64(r) } }] }], generationConfig: { temperature: 0, maxOutputTokens: 120 } });
    const cand = j && j.candidates && j.candidates[0];
    return ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('').trim();
  }

  /** Question vocale à l'assistant (onglet Assistant ou bouton micro de la conduite). */
  async function voiceAsk(inBanner) {
    if (rec) { rec.stop(); return; }
    // 9.4 : une question oui / non est en attente (ex. « Reprendre votre trajet ? ») → la réponse dite part vers elle
    if (RF.pendingYesNo && window.Convo) {
      const cb = RF.pendingYesNo;
      try { const t = await dictate(); const a = Convo.answerIntent(t); if (a) { RF.pendingYesNo = null; cb(a === 'yes'); } else toast('« Oui » ou « non » ?', 2500); } catch (e) { toast(e.message || String(e), 3000); }
      return;
    }
    if (UI.Listen.available() && hasKey()) {
      UI.Speech.cancel();
      try {
        if (inBanner) RF.banner('<span>🎤 Je vous écoute…</span>', false, 9000);
        const t = await nativeListen();
        if (!t) { if (inBanner) RF.hideBanner(); toast('Je n’ai rien entendu'); return; }
        if (inBanner) RF.banner('<span>✨ ' + UI.esc(t) + '</span>', false, 15000);
        await exchange([{ text: t }], '🎤 ' + t, { banner: !!inBanner });
      } catch (e) { toast(e.message || String(e), 4200); if (inBanner) RF.hideBanner(); }
      return;
    }
    if (!hasKey()) { renderSetup(); if (S.mode !== 'nav') RF.showTab('assistant'); toast('Ajoutez d’abord votre clé Gemini (onglet Assistant)', 3800); return; }
    UI.Speech.unlock(); Speech.cancel();
    const mic = inBanner ? $('#btn-assist') : $('#ai-mic');
    try {
      mic.classList.add('rec'); if (inBanner) RF.banner('<span>🎤 Je vous écoute…</span>', false, 9000); else toast('Je vous écoute… (touchez de nouveau le micro pour terminer)', 3200);
      const r = await Assistant.record(15000);                            // micro coupé seul au silence (1,3 s)
      mic.classList.remove('rec');
      if (!r.heard) { if (inBanner) RF.hideBanner(); toast('Je n’ai rien entendu'); return; }
      if (inBanner) RF.banner('<span>✨ Réflexion…</span>', false, 15000);
      // 12.6.2 : d'abord le texte de la phrase (petit appel), pour que les commandes locales marchent aussi au micro
      // (horaires de trains, contes, infos) et que le cache des réponses serve ; sinon, repli sur l'envoi du son.
      let t = '';
      try { t = await transcribe(r); } catch (e) { t = ''; }
      if (t && t.length > 1) await exchange([{ text: t }], '🎤 ' + t, { banner: !!inBanner });
      else await exchange([{ inlineData: { mimeType: 'audio/wav', data: wavB64(r) } }], '🎤 Message vocal', { banner: !!inBanner });
    } catch (e) { toast(e.message || String(e), 4200); if (inBanner) RF.hideBanner(); } finally { mic.classList.remove('rec'); }
  }

  /* ---------- initialisation ---------- */
  const Assistant = {
    fetchImpl: null, lastCat: null, lastEnd: false, tools, context, exchange, send, dictate, voiceAsk, record, wavB64, stopRecording: () => { if (rec) rec.stop(); },
    refresh() { renderSetup(); const b = $('#ai-speak'); b.innerHTML = UI.icon(settings.speakAnswers === false ? 'volumeoff' : 'volume', 22); },
    init(rf) {
      RF = rf; S = rf.S; settings = rf.settings;
      RF.newsCommand = newsCommand;   // 12.5.2 : « les infos », « mon récap » sans IA
      RF.dictate = dictate;
      renderSugg(); this.refresh();
      addMsg('bot', 'Bonjour ! Je peux calculer un trajet, trouver une station ou une borne de recharge, résumer les alertes sur votre route ou répondre à vos questions de conduite. Dites ou écrivez ce dont vous avez besoin.');
      $('#ai-send').onclick = () => send($('#ai-input').value);
      $('#ai-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send($('#ai-input').value); } });
      $('#ai-mic').onclick = () => voiceAsk(false);
      $('#btn-assist').onclick = () => voiceAsk(true);   // 9.4 : « push-to-talk » — un appui, on parle, le micro se coupe seul au silence
      $('#ai-speak').onclick = () => { settings.speakAnswers = settings.speakAnswers === false; RF.saveSettings(); this.refresh(); if (settings.speakAnswers === false) Speech.cancel(); toast(settings.speakAnswers === false ? 'Réponses écrites uniquement' : 'Réponses lues à voix haute'); };
      $('#ai-clear').onclick = () => { history = []; $('#ai-log').innerHTML = ''; addMsg('bot', 'Nouvelle conversation. Que puis-je faire pour vous ?'); };
    },
  };
  window.Assistant = Assistant;
})();
