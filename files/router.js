/* RoadFusion Pulse — client d'itinéraires (Valhalla FOSSGIS → OSRM FOSSGIS → OSRM démo)
 * Normalise les réponses en un modèle commun, indépendant du serveur :
 *   Route = { id, engine, path, dist, dur, steps[], via, tolls, highway, avoidIgnored }
 *   Step  = { kind, angle, side, text, spoken, alert, post, name, dist, dur, at, along, loc:[lat,lon], exit, toll, highway }
 * kind : depart | arrive | waypoint | turn | uturn | continue | merge | ramp | exit | fork | roundabout
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);
  const LN = root.Lanes || (typeof require !== 'undefined' ? require('./lanes.js') : null);
  /** Panneau de sortie Valhalla : « Sortie 12 · Lille, Roissy ». */
  function signText(sg) {
    if (!sg) return { exitRef: '', toward: '' };
    const t = (a) => (a || []).map((e) => e.text).filter(Boolean);
    return { exitRef: t(sg.exit_number_elements)[0] || '', toward: t(sg.exit_toward_elements).concat(t(sg.exit_branch_elements)).slice(0, 2).join(', ') };
  }

  const VALHALLA = ['https://valhalla1.openstreetmap.de/route'];
  const OSRM = ['https://routing.openstreetmap.de/routed-car/route/v1/driving', 'https://router.project-osrm.org/route/v1/driving'];

  /* ---------- français ---------- */
  const ORD = ['', 'première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième'];
  const sideWord = (a) => (a > 0 ? 'droite' : 'gauche');
  const withName = (base, name, prep) => (name ? `${base} ${prep || 'sur'} ${name}` : base);

  function frText(kind, angle, name, exit, side) {
    const a = angle || 0, abs = Math.abs(a);
    switch (kind) {
      case 'depart': return name ? `Dirigez-vous vers ${name}` : 'Démarrez';
      case 'arrive': return side === 'right' ? 'Votre destination est sur la droite' : side === 'left' ? 'Votre destination est sur la gauche' : 'Vous êtes arrivé';
      case 'waypoint': return 'Vous êtes arrivé à votre étape';
      case 'uturn': return 'Faites demi-tour';
      case 'turn':
        if (abs < 20) return withName('Continuez tout droit', name);
        if (abs < 60) return withName(`Tournez légèrement à ${sideWord(a)}`, name);
        if (abs < 120) return withName(`Tournez à ${sideWord(a)}`, name);
        return withName(`Tournez franchement à ${sideWord(a)}`, name);
      case 'continue': return withName('Continuez tout droit', name);
      case 'merge': return withName('Insérez-vous', name);
      case 'ramp': return withName(`Prenez la bretelle à ${sideWord(a || 1)}`, name, 'vers');
      case 'exit': return withName(`Prenez la sortie à ${sideWord(a || 1)}`, name, 'vers');
      case 'fork': return withName(`Restez à ${sideWord(a || 1)} à l’embranchement`, name, 'vers');
      case 'roundabout': return withName(`Au rond-point, prenez la ${ORD[Math.min(exit || 0, 10)] || (exit + 'e')} sortie`.replace('la  sortie', 'la sortie'), name, 'vers');
      default: return 'Continuez';
    }
  }

  /* ---------- utilitaires communs ---------- */
  function summarizeVia(steps) {
    const by = {};
    for (const s of steps) { if (s.name && s.dist > 0) by[s.name] = (by[s.name] || 0) + s.dist; }
    const total = steps.reduce((t, s) => t + (s.dist || 0), 0) || 1;
    const order = Object.keys(by); // ordre d'apparition (départage les égalités)
    const rank = (a, b) => by[b] - by[a] || order.indexOf(a) - order.indexOf(b);
    const names = order.filter((n) => by[n] / total > 0.12).sort(rank).slice(0, 2);
    if (!names.length) { const top = order.sort(rank)[0]; if (top) names.push(top); }
    // on présente dans l'ordre du trajet
    const seq = Object.keys(by);
    names.sort((a, b) => seq.indexOf(a) - seq.indexOf(b));
    return names.join(' · ');
  }
  function finishRoute(r) {
    r.steps.forEach((s, i) => { if (s.along == null && r.path.cum) s.along = r.path.cum[Math.min(s.at, r.path.pts.length - 1)] || 0; });
    // distance de chaque étape jusqu'à la suivante (cohérente avec le tracé)
    for (let i = 0; i < r.steps.length; i++) {
      const next = r.steps[i + 1];
      r.steps[i].dist = next ? Math.max(0, next.along - r.steps[i].along) : 0;
    }
    r.via = summarizeVia(r.steps);
    r.dist = r.path.length;
    return r;
  }

  /* ---------- Valhalla ---------- */
  const VAL_KIND = { 0: 'continue', 1: 'depart', 2: 'depart', 3: 'depart', 4: 'arrive', 5: 'arrive', 6: 'arrive', 7: 'continue', 8: 'continue',
    9: 'turn', 10: 'turn', 11: 'turn', 12: 'uturn', 13: 'uturn', 14: 'turn', 15: 'turn', 16: 'turn', 17: 'ramp', 18: 'ramp', 19: 'ramp', 20: 'exit', 21: 'exit',
    22: 'continue', 23: 'fork', 24: 'fork', 25: 'merge', 26: 'roundabout', 27: 'continue', 28: 'continue', 29: 'continue', 37: 'merge', 38: 'merge' };
  const VAL_ANGLE = { 9: 40, 10: 90, 11: 135, 12: 180, 13: -180, 14: -135, 15: -90, 16: -40, 18: 30, 19: -30, 20: 30, 21: -30, 23: 20, 24: -20, 37: 15, 38: -15 };
  const VAL_SIDE = { 2: 'right', 3: 'left', 5: 'right', 6: 'left' };

  function parseValhallaTrip(trip, id) {
    const legs = trip.legs || [];
    const pts = [], steps = [];
    let tolls = false, highway = false;
    legs.forEach((leg, li) => {
      const shape = G.decodePolyline(leg.shape, 6);
      const baseLen = pts.length;
      const toGlobal = (j) => (li === 0 ? j : baseLen - 1 + j);
      if (li === 0) shape.forEach((p) => pts.push(p)); else shape.slice(1).forEach((p) => pts.push(p));
      (leg.maneuvers || []).forEach((m) => {
        let kind = VAL_KIND[m.type] || 'continue';
        const isLastLeg = li === legs.length - 1;
        if (kind === 'arrive' && !isLastLeg) kind = 'waypoint';
        if (kind === 'depart' && li > 0) return; // le départ d'une étape suivante = l'arrivée précédente
        if (m.toll) tolls = true;
        if (m.highway) highway = true;
        const name = (m.street_names || m.begin_street_names || []).join(' / ');
        steps.push({
          kind, angle: VAL_ANGLE[m.type] != null ? VAL_ANGLE[m.type] : 0, side: VAL_SIDE[m.type] || '',
          text: m.instruction || frText(kind, VAL_ANGLE[m.type], name, m.roundabout_exit_count, VAL_SIDE[m.type]),
          spoken: m.verbal_pre_transition_instruction || m.instruction || '',
          alert: m.verbal_transition_alert_instruction || '', post: m.verbal_post_transition_instruction || '',
          name, dist: (m.length || 0) * 1000, dur: m.time || 0, at: toGlobal(m.begin_shape_index || 0),
          exit: m.roundabout_exit_count || 0, toll: !!m.toll, highway: !!m.highway,
          lanes: LN ? LN.fromValhalla(m.lanes) : null, ...signText(m.sign),
        });
      });
    });
    const path = G.makePath(pts);
    steps.forEach((s) => { s.along = path.cum[Math.min(s.at, pts.length - 1)] || 0; s.loc = pts[Math.min(s.at, pts.length - 1)]; });
    refineAngles(path, steps);
    const sum = trip.summary || {};
    const r = finishRoute({ id, engine: 'valhalla', path, steps, dur: sum.time || steps.reduce((t, s) => t + s.dur, 0), tolls: tolls || !!sum.has_toll, highway: highway || !!sum.has_highway });
    return r;
  }

  /** Remplace l'angle « nominal » par l'angle réellement mesuré sur la géométrie (plus fiable pour les icônes). */
  function refineAngles(path, steps, onlyRoundabouts) {
    steps.forEach((s, i) => {
      if (s.kind === 'roundabout') {
        const next = steps[i + 1];
        const exitAlong = next ? next.along : Math.min(path.length, s.along + 60);
        const a0 = G.pointAt(path, Math.max(0, s.along - 25)), a1 = G.pointAt(path, s.along);
        const b0 = G.pointAt(path, exitAlong), b1 = G.pointAt(path, Math.min(path.length, exitAlong + 25));
        if (a0 && a1 && b0 && b1 && G.haversine(a0.lat, a0.lon, a1.lat, a1.lon) > 6 && G.haversine(b0.lat, b0.lon, b1.lat, b1.lon) > 6) {
          s.angle = G.diff180(G.bearing(b0.lat, b0.lon, b1.lat, b1.lon) - G.bearing(a0.lat, a0.lon, a1.lat, a1.lon));
        }
        return;
      }
      if (onlyRoundabouts || !['turn', 'ramp', 'exit', 'fork', 'merge', 'continue'].includes(s.kind)) return;
      const a = G.turnAngleAt(path, s.along, 30);
      if (a == null) return;
      const nominal = s.angle;
      // rampes / sorties / embranchements : on garde le côté annoncé par le serveur si la mesure est ambiguë
      if (['ramp', 'exit', 'fork', 'merge'].includes(s.kind) && nominal && Math.sign(a) !== Math.sign(nominal) && Math.abs(a) < 25) return;
      if (s.kind === 'continue' && Math.abs(a) < 8) { s.angle = 0; return; }
      s.angle = a;
    });
  }

  /** 8.3 : langue des consignes Valhalla (anglais et japonais gérés par Valhalla ; hmong → français puis traduction IA). */
  function navLang(req) {
    const l = (req && req.lang) || (root.RF && root.RF.settings && root.RF.settings.lang) || 'fr-FR';
    return l === 'en-US' || l === 'ja-JP' ? l : 'fr-FR';
  }
  function valhallaRequest(req) {
    const lang = navLang(req);
    const locs = [];
    const f = req.from;
    const first = { lat: round6(f.lat), lon: round6(f.lon), type: 'break' };
    if (req.costing !== 'pedestrian' && f.heading != null && !isNaN(f.heading) && f.speed > 2) { first.heading = Math.round(f.heading); first.heading_tolerance = 60; }
    locs.push(first);
    (req.via || []).forEach((v) => locs.push({ lat: round6(v.lat), lon: round6(v.lon), type: 'break' }));
    locs.push({ lat: round6(req.to.lat), lon: round6(req.to.lon), type: 'break' });
    const auto = {};
    if (req.avoid && req.avoid.tolls) auto.use_tolls = 0;
    if (req.avoid && req.avoid.highways) auto.use_highways = 0;
    if (req.costing === 'pedestrian') return { locations: locs, costing: 'pedestrian', units: 'kilometers', language: lang, directions_options: { units: 'kilometers', language: lang } };
    const body = { locations: locs, costing: 'auto', units: 'kilometers', language: lang, directions_options: { units: 'kilometers', language: lang } };
    if (Object.keys(auto).length) body.costing_options = { auto };
    if (req.exclude && req.exclude.length) body.exclude_locations = req.exclude;          // 10.3 : sens interdits signalés
    if (req.alternatives !== false && !(req.via && req.via.length)) body.alternates = 2;
    return body;
  }
  const round6 = (x) => Math.round(x * 1e6) / 1e6;

  function parseValhalla(json) {
    if (!json || !json.trip) throw new Error((json && (json.error || json.status_message)) || 'Réponse Valhalla invalide');
    if (json.trip.status != null && json.trip.status !== 0) throw new Error(json.trip.status_message || 'Pas d’itinéraire');
    const out = [parseValhallaTrip(json.trip, 'r0')];
    (json.alternates || []).forEach((a, i) => { if (a && a.trip) { try { out.push(parseValhallaTrip(a.trip, 'r' + (i + 1))); } catch (e) { /* alternative inexploitable : ignorée */ } } });
    return out;
  }

  /* ---------- OSRM ---------- */
  function osrmKind(m) {
    const t = m.type, mod = m.modifier || '';
    switch (t) {
      case 'depart': return 'depart';
      case 'arrive': return 'arrive';
      case 'merge': return 'merge';
      case 'on ramp': return 'ramp';
      case 'off ramp': return 'exit';
      case 'fork': return 'fork';
      case 'roundabout': case 'rotary': return 'roundabout';
      case 'exit roundabout': case 'exit rotary': case 'new name': case 'notification': return 'continue';
      case 'continue': return mod === 'straight' || !mod ? 'continue' : 'turn';
      case 'roundabout turn': case 'turn': case 'end of road': default: return mod === 'uturn' ? 'uturn' : 'turn';
    }
  }
  const OSRM_MOD_ANGLE = { 'uturn': 180, 'sharp right': 135, 'right': 90, 'slight right': 40, 'straight': 0, 'slight left': -40, 'left': -90, 'sharp left': -135 };

  function parseOsrmRoute(r, id) {
    const pts = (r.geometry && r.geometry.coordinates ? r.geometry.coordinates : []).map((c) => [c[1], c[0]]);
    if (pts.length < 2) throw new Error('Tracé vide');
    const path = G.makePath(pts);
    const legs = r.legs || [];
    const steps = [];
    let hint = 0;
    legs.forEach((leg, li) => {
      (leg.steps || []).forEach((s) => {
        const m = s.maneuver || {};
        let kind = osrmKind(m);
        const isLastLeg = li === legs.length - 1;
        if (kind === 'arrive' && !isLastLeg) kind = 'waypoint';
        if (kind === 'depart' && li > 0) return;
        const loc = m.location || [pts[0][1], pts[0][0]];
        const sn = G.snap(path, loc[1], loc[0], { hint, window: 600, accept: 80 });
        hint = Math.max(hint, sn.idx);
        let angle = OSRM_MOD_ANGLE[m.modifier] != null ? OSRM_MOD_ANGLE[m.modifier] : 0;
        if (m.bearing_before != null && m.bearing_after != null && ['turn', 'continue', 'ramp', 'exit', 'fork', 'merge'].includes(kind)) angle = G.diff180(m.bearing_after - m.bearing_before);
        const name = s.name || '';
        steps.push({
          kind, angle, side: kind === 'arrive' && m.modifier ? (/right/.test(m.modifier) ? 'right' : /left/.test(m.modifier) ? 'left' : '') : '',
          text: frText(kind, angle, name, m.exit, kind === 'arrive' ? (/right/.test(m.modifier || '') ? 'right' : /left/.test(m.modifier || '') ? 'left' : '') : ''),
          spoken: '', alert: '', post: '', name, dist: s.distance || 0, dur: s.duration || 0, at: sn.idx, along: sn.along, loc: [sn.lat, sn.lon],
          exit: m.exit || 0, toll: false, highway: false,
          lanes: LN && s.intersections && s.intersections[0] ? LN.fromOsrm(s.intersections[0].lanes) : null,
          exitRef: (s.exits || '').split(';')[0] || '', toward: s.destinations || '',
        });
      });
    });
    refineAngles(path, steps, true);
    steps.forEach((s) => { s.spoken = s.text; });
    if (steps.length && steps[0].kind !== 'depart') steps.unshift({ kind: 'depart', angle: 0, side: '', text: 'Démarrez', spoken: 'Démarrez', alert: '', post: '', name: '', dist: 0, dur: 0, at: 0, along: 0, loc: pts[0], exit: 0, toll: false, highway: false });
    return finishRoute({ id, engine: 'osrm', path, steps, dur: r.duration || steps.reduce((t, s) => t + s.dur, 0), tolls: false, highway: false });
  }
  function parseOsrm(json) {
    if (!json || json.code !== 'Ok' || !json.routes || !json.routes.length) throw new Error((json && (json.message || json.code)) || 'Pas d’itinéraire');
    return json.routes.map((r, i) => parseOsrmRoute(r, 'r' + i));
  }

  function osrmUrl(base, req, withExclude) {
    const f = req.from, coords = [`${f.lon},${f.lat}`].concat((req.via || []).map((v) => `${v.lon},${v.lat}`), [`${req.to.lon},${req.to.lat}`]).join(';');
    const q = ['overview=full', 'geometries=geojson', 'steps=true', 'annotations=false'];
    if (req.alternatives !== false && !(req.via && req.via.length)) q.push('alternatives=2');
    if (f.heading != null && !isNaN(f.heading) && f.speed > 2) q.push('bearings=' + [`${Math.round(f.heading)},60`].concat((req.via || []).map(() => ''), ['']).join(';'));
    if (withExclude) { const ex = []; if (req.avoid.tolls) ex.push('toll'); if (req.avoid.highways) ex.push('motorway'); if (ex.length) q.push('exclude=' + ex.join(',')); }
    return `${base}/${coords}?${q.join('&')}`;
  }

  /* ---------- orchestration ---------- */
  async function defaultFetchJson(url, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 15000);
    try { const r = await fetch(url, { signal: ctl.signal }); const j = await r.json().catch(() => null); if (!r.ok && !(j && (j.trip || j.code))) throw new Error('HTTP ' + r.status); return j; }
    finally { clearTimeout(t); }
  }

  /**
   * req = { from:{lat,lon,heading?,speed?}, to:{lat,lon}, via?:[{lat,lon}], avoid?:{tolls,highways}, alternatives? }
   * io  = { fetchJson(url, ms) }   (injectable pour les tests)
   * → { routes: Route[], engine, errors: string[] }
   */
  async function getRoutes0(req, io) {
    io = io || {}; const fetchJson = io.fetchJson || defaultFetchJson;
    req = Object.assign({ avoid: {}, via: [] }, req);
    const errors = [];
    // 10.3 : sens interdits signalés (les miens + partagés) exclus de chaque calcul
    if (!req.exclude && typeof root.RF_NOENTRY === 'function') { try { req.exclude = root.RF_NOENTRY(req); } catch (e) { req.exclude = []; } }
    for (const base of (io.valhalla || VALHALLA)) {
      for (const withEx of (req.exclude && req.exclude.length ? [true, false] : [false])) {
        try {
          const url = base + '?json=' + encodeURIComponent(JSON.stringify(valhallaRequest(withEx ? req : Object.assign({}, req, { exclude: [] }))));
          const routes = parseValhalla(await fetchJson(url, 15000));
          routes.forEach((r) => { r.lang = navLang(req); if (req.exclude && req.exclude.length && !withEx) r.noEntryIgnored = true; });   // 8.3 : consignes déjà dans cette langue
          return { routes, engine: 'valhalla', errors };
        } catch (e) { errors.push('Valhalla' + (withEx ? ' (sens interdits exclus)' : '') + ' : ' + (e.message || e)); }
      }
    }
    const wantAvoid = !!(req.avoid.tolls || req.avoid.highways);
    for (const base0 of (io.osrm || OSRM)) {
      if (req.costing === 'pedestrian' && !/routed-car/.test(base0)) continue;     // seul FOSSGIS propose un profil piéton
      const base = req.costing === 'pedestrian' ? base0.replace('routed-car', 'routed-foot').replace('/driving', '/foot') : base0;
      if (wantAvoid) {
        try { return { routes: parseOsrm(await fetchJson(osrmUrl(base, req, true), 15000)), engine: 'osrm', errors }; }
        catch (e) { errors.push('OSRM (avec évitement) : ' + (e.message || e)); }
      }
      try {
        let routes = parseOsrm(await fetchJson(osrmUrl(base, req, false), 15000));
        if (wantAvoid) routes.forEach((r) => { r.avoidIgnored = true; });
        if (typeof root.RF_NOENTRY_HITS === 'function') { routes.forEach((r) => { r.noEntryHit = root.RF_NOENTRY_HITS(r.path); }); routes = routes.filter((r) => !r.noEntryHit).concat(routes.filter((r) => r.noEntryHit)); }
        return { routes, engine: 'osrm', errors };
      } catch (e) { errors.push('OSRM : ' + (e.message || e)); }
    }
    throw Object.assign(new Error('Aucun serveur d’itinéraire n’a répondu. ' + errors.slice(-1)[0]), { errors });
  }

  /* ---------- 9.5 : consignes en hmong écrites ici, sans IA (manœuvre + distance, sans nom de rue) ----------
   * Hmoob Dawb (RPA). Phrases courtes et toujours les mêmes : la voix IA les met en cache une fois pour toutes.
   * Non relues par un locuteur hmong : corrections bienvenues ici. */
  const HMN_ORD = ['', 'thawj', 'thib ob', 'thib peb', 'thib plaub', 'thib tsib', 'thib rau', 'thib xya', 'thib yim', 'thib cuaj', 'thib kaum'];
  const hside = (a) => (a > 0 ? 'sab xis' : 'sab laug');
  function hmnText(kind, angle, exit, side) {
    const a = angle || 0, abs = Math.abs(a);
    switch (kind) {
      case 'depart': return 'Pib tsav tsheb';
      case 'arrive': return side === 'right' ? 'Qhov chaw koj mus nyob sab xis' : side === 'left' ? 'Qhov chaw koj mus nyob sab laug' : 'Koj tuaj txog lawm';
      case 'waypoint': return 'Koj tuaj txog qhov chaw nres lawm';
      case 'uturn': return 'Tig rov qab';
      case 'turn':
        if (abs < 20) return 'Mus ncaj nraim';
        if (abs < 60) return `Tig me ntsis ${hside(a)}`;
        if (abs < 120) return `Tig ${hside(a)}`;
        return `Tig ${hside(a)} kiag`;
      case 'continue': return 'Mus ncaj nraim';
      case 'merge': return 'Nkag mus rau txoj kev loj';
      case 'ramp': return `Nkag txoj kev me ${hside(a || 1)}`;
      case 'exit': return `Tawm txoj kev ${hside(a || 1)}`;
      case 'fork': return `Nyob ${hside(a || 1)} ntawm qhov kev sib ceg`;
      case 'roundabout': { const n = Math.max(1, Math.min(exit || 1, 10)); return `Ntawm lub voj voog, tawm ${n === 1 ? 'thawj txoj kev' : 'txoj kev ' + HMN_ORD[n]}`; }
      default: return 'Mus ntxiv';
    }
  }
  /** Itinéraire calculé en français → consignes parlées et affichées en hmong (le français est gardé en secours). */
  function localizeHmn(route) {
    (route.steps || []).forEach((s) => {
      if (s.spokenFr != null) return;
      s.spokenFr = s.spoken || s.text; s.textFr = s.text;
      const h = hmnText(s.kind, s.angle, s.exit, s.side);
      if (s.post) { s.postFr = s.post; s.post = `Mus ntxiv ${Math.max(1, Math.round((s.dist || 0) / 1000))} kilomet`; }
      s.spoken = h; s.text = s.name && !['arrive', 'waypoint'].includes(s.kind) ? `${h} · ${s.name}` : h;
    });
    route.lang = 'hmn';
    return route;
  }
  async function getRoutes(req, io) {
    const res = await getRoutes0(req, io);
    const want = (req && req.lang) || (root.RF && root.RF.settings && root.RF.settings.lang) || 'fr-FR';
    if (want === 'hmn') res.routes.forEach(localizeHmn);
    return res;
  }

  /** Étiquettes lisibles pour distinguer les itinéraires proposés. */
  function labelRoutes(routes) {
    if (!routes.length) return routes;
    const fastest = routes.reduce((b, r) => (r.dur < b.dur ? r : b), routes[0]);
    const shortest = routes.reduce((b, r) => (r.dist < b.dist ? r : b), routes[0]);
    routes.forEach((r) => {
      r.tags = [];
      if (r === fastest) r.tags.push('Le plus rapide');
      if (r === shortest && r !== fastest) r.tags.push('Le plus court');
      if (r.engine === 'valhalla' && !r.tolls) r.tags.push('Sans péage');
      if (r.engine === 'valhalla' && r.tolls) r.tags.push('Péages');
    });
    routes.sort((a, b) => a.dur - b.dur);
    return routes;
  }

  const api = { getRoutes, hmnText, localizeHmn, parseValhalla, parseOsrm, valhallaRequest, osrmUrl, frText, labelRoutes, summarizeVia };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Router = api;
})(typeof window !== 'undefined' ? window : globalThis);
