/* RoadFusion Pulse — sources de données (OpenStreetMap, Open-Meteo, prix des carburants, Open Charge Map, TomTom, flux personnalisés…) */
(function (root) {
  'use strict';
  /* 7.6 : cap d'un tracé d'incident (dans le sens de circulation concerné), si assez long pour être fiable */
  function lineBrg(pts) {
    if (!pts || pts.length < 2 || !root.Geo) return null;
    const a = pts[0], b = pts[pts.length - 1];
    if (root.Geo.haversine(a[0], a[1], b[0], b[1]) < 40) return null;
    return Math.round(root.Geo.bearing(a[0], a[1], b[0], b[1]));
  }
  const F = root.Fusion, P = root.Places;

  async function jfetch(url, opt, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 15000);
    try {
      const r = await fetch(url, Object.assign({ signal: ctl.signal }, opt));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  // Cache localStorage avec TTL d'une heure et stale-while-revalidate.
  const OVERPASS_CACHE_PREFIX = 'overpass_';
  const OVERPASS_TTL_MS = 60 * 60 * 1000;
  const overpassPending = new Map();
  function overpassCacheKey(query) {
    // FNV-1a : clé stable, compacte et compatible avec les WebView Android.
    let h = 2166136261;
    for (let i = 0; i < query.length; i++) { h ^= query.charCodeAt(i); h = Math.imul(h, 16777619); }
    return OVERPASS_CACHE_PREFIX + (h >>> 0).toString(16);
  }
  // 12.1 : ce cache (le plus gros) vit dans la grande mémoire IndexedDB (BigStore), plus dans le petit stockage
  async function readOverpassCache(query) {
    try {
      const big = typeof BigStore !== 'undefined' ? BigStore : null;
      const entry = big ? await big.get(overpassCacheKey(query)) : JSON.parse(localStorage.getItem(overpassCacheKey(query)) || 'null');
      if (!entry) return null;
      if (!entry || !entry.data || !Number.isFinite(entry.cachedAt)) return null;
      return { data: entry.data, fresh: Date.now() - entry.cachedAt <= OVERPASS_TTL_MS };
    } catch (_) { return null; }
  }
  function writeOverpassCache(query, data) {
    try { if (typeof BigStore !== 'undefined') BigStore.set(overpassCacheKey(query), { data, cachedAt: Date.now() }); }
    catch (_) { /* mémoire indisponible : le réseau reste utilisable */ }
  }
  async function fetchOverpassNetwork(query) {
    let last;
    for (const url of P.OVERPASS) {
      try {
        const data = await jfetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 35000);
        if (data && data.remark && /runtime error|timed out|out of memory/i.test(data.remark) && !(data.elements || []).length) throw new Error('serveur saturé');
        writeOverpassCache(query, data);
        return data;
      } catch (e) { last = e && e.name === 'AbortError' ? new Error('délai dépassé') : e; }
    }
    throw new Error('Serveurs OpenStreetMap saturés (' + ((last && last.message) || 'indisponibles') + '), nouvel essai automatique dans 1 min');
  }
  /** 7.2 : tags OSM utiles à la fiche borne (opérateur, réseau, prises, prix, paiement), sans le reste. */
  function evTags(t) {
    const o = {};
    for (const k of Object.keys(t)) if (/^(name|brand|operator|network|ref|ref:EU:EVSE|fee|charge|charge:conditional|opening_hours|access|capacity|charging_station:output|socket:|payment:|authentication:|fuel:|self_service|automated|shop|car_wash)/.test(k)) o[k] = t[k];
    return o;
  }
  async function overpass(query) {
    const cached = await readOverpassCache(query);
    if (cached) {
      // Les données en cache s'affichent immédiatement ; une requête en arrière-plan les actualise.
      if (!cached.fresh && !overpassPending.has(query)) {
        const refresh = fetchOverpassNetwork(query).catch(() => null).finally(() => overpassPending.delete(query));
        overpassPending.set(query, refresh);
      }
      return cached.data;
    }
    if (overpassPending.has(query)) return overpassPending.get(query);
    const pending = fetchOverpassNetwork(query).finally(() => overpassPending.delete(query));
    overpassPending.set(query, pending);
    return pending;
  }

  async function tfetch(url, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 20000);
    try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
    finally { clearTimeout(t); }
  }
  // Flux DATEX II du réseau routier national non concédé (data.gouv.fr, jeu « Événements routiers sur le RRN non concédé »).
  const DATEX_URLS = [
    'https://www.data.gouv.fr/api/1/datasets/r/5f814261-10d8-4b46-bcc1-e847b28a473f',
    'https://www.data.gouv.fr/api/1/datasets/r/d16c8cb6-0123-44e7-b8b1-f99fc6a59497',
    'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/RRN/content.xml',
  ];
  // Accidentologie officielle (ONISR) : « Bases de données annuelles des accidents corporels de la circulation routière ».
  const BAAC_DATASET = 'https://www.data.gouv.fr/api/1/datasets/53698f4ca3a729239d2036df/';

  /** Télécharge les fichiers « caractéristiques » des deux dernières années publiées et renvoie la grille de densité. */
  async function loadAccidentGrid(onProgress) {
    const say = (m) => { if (onProgress) onProgress(m); };
    say('Recherche des fichiers ONISR…');
    const ds = await jfetch(BAAC_DATASET, {}, 20000);
    const res = (ds.resources || []).map((r) => {
      const name = ((r.title || '') + ' ' + (r.url || '').split('/').pop()).toLowerCase();
      const y = (/(20\d\d)/.exec(name) || [])[1];
      const isCar = /carac|caract|carct|carcte/.test(name) && !/usager|vehic|lieux|v[ée]hicule/.test(name);
      return isCar && y ? { y: +y, url: r.latest || r.url } : null;
    }).filter(Boolean).sort((a, b) => b.y - a.y);
    const picks = [];
    res.forEach((r) => { if (picks.length < 2 && !picks.some((p) => p.y === r.y)) picks.push(r); });
    if (!picks.length) throw new Error('Fichier « caractéristiques » introuvable sur data.gouv.fr');
    let pts = [];
    for (const p of picks) {
      say(`Téléchargement des accidents ${p.y}…`);
      const txt = await tfetch(p.url, 120000);
      pts = pts.concat(root.Zones.parseBaac(txt));
    }
    say(`${pts.length} accidents analysés`);
    return { grid: root.Zones.accidentGrid(pts), years: picks.map((p) => p.y), count: pts.length };
  }

  const FUEL_NAMES = { gazole: 'Gazole', sp95: 'SP95', sp98: 'SP98', sp95e10: 'E10', e10: 'E10', e85: 'E85', gplc: 'GPLc' };

  function create(ctx) {
    const raw = {}, status = {};
    let stations = [], fuelAreaAt = 0;   // 8.2 : date des prix de la zone (cache 24 h)
    const setStatus = (id, state, n, msg) => { status[id] = { state, n: n || 0, msg: msg || '' }; if (ctx.onStatus) ctx.onStatus(); };
    const S = () => ctx.settings();

    const DEFS = [
      { id: 'datex', name: 'Bison Futé / DIR — DATEX II (travaux, fermetures, accidents)', info: 'Réseau routier national, données officielles, Licence Ouverte', enabled: () => S().datexOn !== false },
      { id: 'osm', name: 'OpenStreetMap (bornes, stations, chantiers)', info: 'Overpass API — gratuit, communautaire', enabled: () => true },
      { id: 'irve', name: 'Base nationale des bornes de recharge (data.gouv.fr)', info: 'Toutes les bornes déclarées par les opérateurs (Belib’, Ionity, Izivia…) — officiel, gratuit', enabled: () => S().irveOn !== false },
      { id: 'meteo', name: 'Open-Meteo (météo de conduite)', info: 'Gratuit, sans clé', enabled: () => true },
      { id: 'carburants', name: 'Prix des carburants (gouv.fr)', info: 'Ministère de l’Économie — données officielles, gratuites', enabled: () => true },
      { id: 'ocm', name: 'Open Charge Map (bornes de recharge)', info: 'Clé gratuite à saisir ci-dessous ; sinon les bornes viennent d’OpenStreetMap', enabled: () => !!S().ocmKey },
      { id: 'parkingville', name: 'Open data des villes (parkings temps réel)', info: 'À renseigner ci-dessous', enabled: () => !!(S().parking || '').trim() },
      { id: 'tomtom', name: 'TomTom Traffic (accidents, bouchons, travaux)', info: 'Clé API requise', enabled: () => !!S().tomtom },
      { id: 'here', name: 'HERE Traffic (incidents)', info: 'Clé API requise — interchangeable avec TomTom', enabled: () => !!S().here },
      { id: 'waze', name: 'Waze for Cities (flux partenaire)', info: 'URL de flux partenaire requise', enabled: () => !!S().waze },
      { id: 'custom', name: 'Flux JSON personnalisé (Coyote, e-ROUTE, serveur perso…)', info: 'Format normalisé — voir « À propos »', enabled: () => !!S().custom },
      { id: 'user', name: 'Signalements de cet appareil', info: 'Expirent après 90 min', enabled: () => true },
      { id: 'demo', name: 'Démonstration (fictif)', info: 'Activée dans Avancé', enabled: () => !!S().demo },
    ];
    const PARTNER_ONLY = [
      ['Google Maps / Routes', 'Pas de flux d’alertes tiers.'],
      ['Waze (application)', 'Aucune extraction de l’application : seul le flux Waze for Cities est supporté.'],
      ['Coyote', 'Pas d’API publique : accès partenaire requis, à brancher via le flux JSON personnalisé.'],
      ['Stellantis e-ROUTE', 'Pas d’API publique : accès partenaire requis, à brancher via le flux JSON personnalisé.'],
    ];

    // garde les événements DATEX utiles : à moins de 120 km de la position ou proches de l'itinéraire en cours
    function pickDatex() {
      const c = ctx.me() || ctx.center(), path = ctx.routePath && ctx.routePath();
      raw.datex = (raw.datexAll || []).filter((e) => F.haversine(c.lat, c.lon, e.lat, e.lon) < 120000 || (path && e.type !== 'weather' && root.Geo.snap(path, e.lat, e.lon).dist < 150));
    }
    const fetchers = {
      // OpenStreetMap : bornes, stations et chantiers cartographiés (aucune donnée de radar n'est demandée).
      async osm() {
        const z = ctx.zoom();
        if (z < 12) { raw.osm = []; return { n: 0, msg: 'Zoomez pour charger' }; }
        // zone limitée (~12 km de côté) et arrondie : requête plus légère et réutilisable par le cache
        const b0 = ctx.bounds(), cy = (b0.s + b0.n) / 2, cx = (b0.w + b0.e) / 2, hy = Math.min(0.055, (b0.n - b0.s) / 2), hx = Math.min(0.08, (b0.e - b0.w) / 2);
        const r2 = (v) => Math.round(v * 100) / 100;
        const b = { s: r2(cy - hy - 0.005), n: r2(cy + hy + 0.005), w: r2(cx - hx - 0.005), e: r2(cx + hx + 0.005) };
        const bb = `${b.s},${b.w},${b.n},${b.e}`;
        const poi = z >= 12.5;
        // 7.2.1 : à Paris il y a plus de 1 000 bornes dans la zone ; l'ancienne limite (500 éléments au total) en cachait la moitié
        const q = `[out:json][timeout:25];(${poi ? `nwr["amenity"="charging_station"](${bb});nwr["amenity"="fuel"](${bb});` : ''}way["highway"="construction"]["construction"!="footway"]["construction"!="path"](${bb}););out center qt 2500;`;
        const j = await overpass(q);
        raw.osm = (j.elements || []).map((e) => {
          const lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
          if (!isFinite(lat) || !isFinite(lon)) return null;
          const t = e.tags || {};
          if (t.highway === 'speed_camera') return null;            // jamais de radar, même si le serveur en renvoie
          const type = t.highway === 'construction' ? 'roadwork' : t.amenity === 'charging_station' ? 'charger' : t.amenity === 'fuel' ? 'fuel' : null;
          if (!type) return null;
          // 7.2.1 : le réseau (Belib’, Ionity…) d'abord pour les bornes, c'est ce qu'on cherche sur la carte
          let text = (t.amenity === 'charging_station' ? (t.network || t.brand || t.name || t.operator) : (t.name || t.operator || t.brand)) || '', meta;
          if (type === 'fuel') meta = { tags: evTags(t) };
          if (type === 'roadwork') { text = 'Chantier cartographié' + (t.construction && t.construction !== 'yes' ? ` (${t.construction})` : '') + (t.name ? ' — ' + t.name : ''); meta = { mgmt: '' }; }
          if (type === 'charger') {
            const c = P.chargerFromOsm(t); meta = { kw: c.kw, ports: c.ports, op: c.op, ccs: !!(t['socket:type2_combo'] || /ccs|combo/i.test(t['socket'] || '')), type2: !!t['socket:type2'], tags: evTags(t) };
            text = [text || c.op, c.kw ? Math.round(c.kw) + ' kW' : '', c.ports ? c.ports + ' point(s)' : ''].filter(Boolean).join(' · ');
          }
          return { id: 'osm' + e.id, source: 'osm', type, lat, lon, ts: null, text: text.trim(), meta };
        }).filter(Boolean);
        return { n: raw.osm.length };
      },
      // DATEX II du réseau routier national (Bison Futé / DIR, Licence Ouverte) : chantiers, fermetures, accidents, obstacles.
      async datex() {
        // 8.6 : toutes les 30 min (fichier national lourd ; avant : 5 min)
        if (raw._datexAt && Date.now() - raw._datexAt < 30 * 60e3 && raw.datexAll) { pickDatex(); return { n: raw.datex.length, msg: `${raw.datexAll.length} en France` }; }
        let xml = null, last;
        for (const u of DATEX_URLS.concat(S().datexUrl ? [S().datexUrl] : []).reverse()) {
          try { xml = await tfetch(u, 30000); if (/situationRecord/.test(xml)) break; xml = null; } catch (e) { last = e; }
        }
        if (!xml) throw last || new Error('Flux DATEX II indisponible');
        raw.datexAll = root.Datex.parse(xml); raw._datexAt = Date.now();
        pickDatex();
        if (ctx.onWorks) ctx.onWorks(raw.datexAll.filter((e) => e.type === 'roadwork' || e.type === 'closure'));
        return { n: raw.datex.length, msg: `${raw.datexAll.length} en France` };
      },
      // HERE Traffic v7 (clé optionnelle) — interchangeable avec TomTom : même format d'événement en sortie.
      async here() {
        const b = ctx.bounds();
        const lim = Math.min(b.e - b.w, 0.8), cx = (b.w + b.e) / 2, cy = (b.s + b.n) / 2;
        const bb = [cx - lim / 2, cy - lim / 2, cx + lim / 2, cy + lim / 2].map((x) => x.toFixed(4)).join(',');
        const j = await jfetch(`https://data.traffic.hereapi.com/v7/incidents?in=bbox:${bb}&locationReferencing=shape&lang=fr-FR&apiKey=${encodeURIComponent(S().here)}`);
        const MAP = { accident: 'accident', congestion: 'jam', construction: 'roadwork', roadClosure: 'closure', laneRestriction: 'roadwork', disabledVehicle: 'stopped', roadHazard: 'hazard', weather: 'weather', plannedEvent: 'roadwork', massTransit: 'hazard', other: 'hazard' };
        raw.here = (j.results || []).map((r, k) => {
          const d = r.incidentDetails || {}, links = (((r.location || {}).shape || {}).links || []);
          const pt = links[0] && links[0].points && links[0].points[0];
          if (!pt) return null;
          const pts = [].concat(...links.map((l) => (l.points || []).map((q) => [q.lat, q.lng])));
          return { id: 'he' + (d.id || k), source: 'here', type: MAP[d.type] || 'hazard', lat: pt.lat, lon: pt.lng, ts: d.startTime ? Date.parse(d.startTime) : Date.now(),
            text: (d.description && d.description.value) || (d.summary && d.summary.value) || '', meta: { lanes: '', mgmt: d.roadClosed ? 'route fermée' : '', heading: lineBrg(pts) } };
        }).filter(Boolean);
        return { n: raw.here.length };
      },
      async meteo() {
        const c = ctx.me() || ctx.center();
        const j = await jfetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat.toFixed(3)}&longitude=${c.lon.toFixed(3)}&current=temperature_2m,precipitation,snowfall,wind_gusts_10m,weather_code`);
        const w = j.current || {}, out = [];
        const add = (text) => out.push({ id: 'meteo' + out.length, source: 'meteo', type: 'weather', lat: c.lat, lon: c.lon, ts: Date.now(), text });
        if (w.snowfall > 0) add(`Neige (${w.snowfall} cm/h) — chaussée glissante`);
        else if (w.precipitation >= 2) add(`Pluie forte (${w.precipitation} mm/h) — distances de freinage allongées`);
        if (w.temperature_2m <= 1 && w.precipitation > 0) add(`Risque de verglas (${Math.round(w.temperature_2m)}°C)`);
        if (w.wind_gusts_10m >= 60) add(`Rafales ${Math.round(w.wind_gusts_10m)} km/h`);
        if ([45, 48].includes(w.weather_code)) add('Brouillard — visibilité réduite');
        if (w.weather_code >= 95) add('Orage');
        raw.meteo = out; raw.meteoNow = w;
        return { n: out.length, msg: `${Math.round(w.temperature_2m)}°C${out.length ? '' : ' · rien à signaler'}` };
      },
      async tomtom() {
        const b = ctx.bounds();
        const lim = Math.min(b.e - b.w, 0.6), cx = (b.w + b.e) / 2, cy = (b.s + b.n) / 2;
        const bb = [cx - lim / 2, cy - lim / 2, cx + lim / 2, cy + lim / 2].map((x) => x.toFixed(4)).join(',');
        const fields = encodeURIComponent('{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description},startTime,from,to,length,delay}}}');
        const j = await jfetch(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${encodeURIComponent(S().tomtom)}&bbox=${bb}&fields=${fields}&language=fr-FR&timeValidityFilter=present`);
        const MAP = { 1: 'accident', 2: 'hazard', 3: 'hazard', 4: 'hazard', 5: 'hazard', 6: 'jam', 7: 'roadwork', 8: 'roadwork', 9: 'roadwork', 14: 'stopped' };
        raw.tomtom = (j.incidents || []).map((i, k) => {
          const p = i.properties || {}, g = i.geometry || {};
          const co = g.type === 'Point' ? g.coordinates : (g.coordinates || [])[0];
          if (!co) return null;
          const type = MAP[p.iconCategory] || (p.iconCategory === 8 ? 'roadwork' : 'hazard');
          return { id: 'tt' + k + (p.startTime || ''), source: 'tomtom', type, lat: co[1], lon: co[0], ts: p.startTime ? Date.parse(p.startTime) : Date.now(),
            delaySec: p.delay || 0, lengthM: p.length || 0, text: (p.events && p.events[0] && p.events[0].description) || [p.from, p.to].filter(Boolean).join(' → '),
            meta: { heading: g.type === 'LineString' ? lineBrg((g.coordinates || []).map((c) => [c[1], c[0]])) : null } };
        }).filter(Boolean);
        return { n: raw.tomtom.length };
      },
      async waze() {
        // 7.6 : sens de circulation — « magvar » (cap du signaleur) pour les alertes, sens du tracé pour les bouchons

        const j = await jfetch(S().waze);
        const A = { ACCIDENT: 'accident', JAM: 'jam', POLICE: 'police', HAZARD: 'hazard', WEATHERHAZARD: 'hazard', ROAD_CLOSED: 'roadwork', CONSTRUCTION: 'roadwork' };
        const out = [];
        (j.alerts || []).forEach((a, k) => {
          const type = A[a.type]; if (!type || !a.location) return;
          out.push({ id: 'wz' + (a.uuid || k), source: 'waze', type, lat: a.location.y, lon: a.location.x, ts: a.pubMillis || Date.now(), text: [a.street, a.city].filter(Boolean).join(', '), meta: { heading: typeof a.magvar === 'number' ? a.magvar : null } });
        });
        (j.jams || []).forEach((m, k) => {
          if (!m.line || !m.line.length) return; const mid = m.line[Math.floor(m.line.length / 2)];
          out.push({ id: 'wzj' + (m.uuid || k), source: 'waze', type: 'jam', lat: mid.y, lon: mid.x, ts: m.pubMillis || Date.now(), delaySec: Math.max(0, m.delay || 0), lengthM: m.length || 0, text: m.street || '', meta: { heading: lineBrg(m.line.map((q) => [q.y, q.x])) } });
        });
        raw.waze = out; return { n: out.length };
      },
      async custom() {
        const j = await jfetch(S().custom);
        const arr = Array.isArray(j) ? j : j.events || [];
        raw.custom = arr.filter((e) => F.TYPES[e.type] && isFinite(e.lat) && isFinite(e.lon)).map((e, k) => ({
          id: 'cu' + (e.id || k), source: 'custom', type: e.type, lat: +e.lat, lon: +e.lon, ts: e.ts ? (typeof e.ts === 'number' ? e.ts : Date.parse(e.ts)) : Date.now(),
          delaySec: e.delaySec || 0, lengthM: e.lengthM || 0, text: e.text || (e.provider ? 'via ' + e.provider : ''),
        }));
        return { n: raw.custom.length };
      },
      // Prix des carburants en France (data.economie.gouv.fr) — gratuit, sans clé. Plusieurs syntaxes de filtre géographique
      // sont essayées car la syntaxe acceptée dépend de la version de l'API Opendatasoft.
      async carburants() {
        const c = ctx.me() || ctx.center();
        const base = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records';
        const tries = [
          `${base}?geofilter.distance=${c.lat.toFixed(5)},${c.lon.toFixed(5)},15000&limit=100`,
          `${base}?where=${encodeURIComponent(`within_distance(geom, geom'POINT(${c.lon} ${c.lat})', 15km)`)}&limit=100`,
          `${base}?where=${encodeURIComponent(`distance(geom, geom'POINT(${c.lon} ${c.lat})', 15000m)`)}&limit=100`,
        ];
        // 8.2 : réponse gardée 24 h par zone (≈ 5 km) dans localStorage → pas de nouvel appel en repassant dans la zone
        const AK = 'rf.fuelarea', ak = (Math.round(c.lat / 0.05) * 0.05).toFixed(2) + ',' + (Math.round(c.lon / 0.05) * 0.05).toFixed(2);
        let areas = {}; try { areas = JSON.parse(localStorage.getItem(AK) || '{}'); } catch (e) { areas = {}; }
        let j = areas[ak] && Date.now() - areas[ak].t < 24 * 3600e3 ? areas[ak].j : null, last;
        if (!j) {
          for (const u of tries) { try { j = await jfetch(u, {}, 20000); break; } catch (e) { last = e; } }
          if (!j) throw last || new Error('Service des prix indisponible');
          areas[ak] = { t: Date.now(), j };
          Object.keys(areas).forEach((k) => { if (Date.now() - areas[k].t >= 24 * 3600e3) delete areas[k]; });
          const ks = Object.keys(areas); if (ks.length > 8) ks.sort((a, b) => areas[a].t - areas[b].t).slice(0, ks.length - 8).forEach((k) => delete areas[k]);
          try { localStorage.setItem(AK, JSON.stringify(areas)); } catch (e) { /* plein : on garde la zone courante seulement */ try { localStorage.setItem(AK, JSON.stringify({ [ak]: areas[ak] })); } catch (e2) { /* ignoré */ } }
        }
        fuelAreaAt = areas[ak] ? areas[ak].t : Date.now();
        const rows = j.results || j.records || [];
        const list = [];
        raw.carburants = rows.map((row0, k) => {
          const row = row0.fields || row0;
          let lat, lon;
          const geo = row.geo_point_2d || row.geom || row0.geometry;
          if (geo && isFinite(geo.lat)) { lat = geo.lat; lon = geo.lon; }
          else if (Array.isArray(geo)) { lat = geo[0]; lon = geo[1]; }
          else if (geo && Array.isArray(geo.coordinates)) { lon = geo.coordinates[0]; lat = geo.coordinates[1]; }
          else if (isFinite(row.latitude)) { lat = +row.latitude; lon = +row.longitude; if (Math.abs(lat) > 90) { lat /= 1e5; lon /= 1e5; } }
          if (!isFinite(lat) || !isFinite(lon)) return null;
          const prix = [];
          let pl = row.prix; if (typeof pl === 'string') { try { pl = JSON.parse(pl); } catch (e) { pl = null; } }
          if (Array.isArray(pl)) pl.forEach((p) => { const v = p && (p.valeur || p.value || p['@valeur']); if (v) prix.push({ nom: p.nom_carburant || p.nom || p['@nom'] || p.id, v: +v, maj: p.maj || p['@maj'] }); });
          Object.keys(row).forEach((k2) => {
            const m = /^(.*)_prix$/i.exec(k2);
            if (m && isFinite(row[k2]) && +row[k2] > 0) prix.push({ nom: FUEL_NAMES[m[1].toLowerCase()] || m[1], v: +row[k2], maj: row[m[1] + '_maj'] });
          });
          if (!prix.length) return null;
          const name = row.nom || row.adresse || `Station ${row.ville || ''}`.trim();
          const prices = {}; prix.forEach((p) => { const n = FUEL_NAMES[String(p.nom).toLowerCase()] || p.nom; prices[n] = p.v; });
          const text = `${name} — ` + Object.keys(prices).map((n) => `${n} ${prices[n].toFixed(2)} €`).join(' · ');
          const maj = prix.map((p) => p.maj && Date.parse(p.maj)).filter(Boolean).sort((a, b) => b - a)[0];
          const addr = [row.adresse, row.cp, row.ville].filter(Boolean).join(', ');
          // 7.2 : services, automate 24/24, horaires, ruptures, date de chaque prix
          const majs = {}; prix.forEach((p) => { const n = FUEL_NAMES[String(p.nom).toLowerCase()] || p.nom; if (p.maj) majs[n] = Date.parse(p.maj) || null; });
          const jl = (v) => { if (Array.isArray(v)) return v; if (typeof v === 'string' && v.trim()) { try { const x = JSON.parse(v); return x; } catch (e) { return v.split(/[;,]/).map((x) => x.trim()).filter(Boolean); } } return v || null; };
          let services = jl(row.services_service || row.services); if (services && !Array.isArray(services)) services = (services.service ? [].concat(services.service) : []);
          const out = jl(row.carburants_indisponibles); const outList = Array.isArray(out) ? out.map((x) => FUEL_NAMES[String(x).toLowerCase()] || x) : [];
          const extra = { services: (services || []).map(String).slice(0, 30), auto24: /oui|true|1/i.test(String(row.horaires_automate_24_24 || '')), horaires: row.horaires || null, out: outList, pop: row.pop || '', majs, cp: row.cp || '', ville: row.ville || '', sid: row.id || '' };
          list.push(Object.assign({ id: 'ca' + (row.id || row.cp || k), name: row.adresse ? `${row.adresse}, ${row.ville || ''}`.replace(/, $/, '') : name, lat: +lat, lon: +lon, prices, maj, addr }, extra));
          return { id: 'ca' + (row.id || row.cp || k), source: 'carburants', type: 'fuel', lat: +lat, lon: +lon, ts: maj || null, text, meta: Object.assign({ prices, addr }, extra) };
        }).filter(Boolean);
        stations = list;
        return { n: raw.carburants.length };
      },
      // 7.2.1 : base nationale officielle des bornes (API tabulaire data.gouv.fr), zone visible (≈ 8 × 8 km au plus)
      async irve() {
        const z = ctx.zoom();
        if (z < 12.5) { raw.irve = []; return { n: 0, msg: 'Zoomez pour charger' }; }
        const b0 = ctx.bounds(), cy = (b0.s + b0.n) / 2, cx = (b0.w + b0.e) / 2, hy = Math.min(0.036, (b0.n - b0.s) / 2 + 0.004), hx = Math.min(0.054, (b0.e - b0.w) / 2 + 0.006);
        const r3 = (v) => Math.round(v * 200) / 200;
        const b = { s: r3(cy - hy), n: r3(cy + hy), w: r3(cx - hx), e: r3(cx + hx) };
        const key = [b.s, b.w, b.n, b.e].join(',');
        if (irveCache.key === key && Date.now() - irveCache.t < 30 * 60e3) { raw.irve = irveCache.list; return { n: raw.irve.length }; }
        const res = ((typeof localStorage !== 'undefined' && (() => { try { return JSON.parse(localStorage.getItem('rf.ev.irveRes') || 'null'); } catch (e) { return null; } })()) || {}).id || 'eb76d20a-8501-400e-b336-d85724de5435';
        const cols = 'nom_enseigne,nom_operateur,nom_amenageur,nom_station,id_station_itinerance,puissance_nominale,prise_type_combo_ccs,prise_type_2,prise_type_chademo,prise_type_ef,gratuit,tarification,paiement_cb,horaires,consolidated_latitude,consolidated_longitude';
        let url = `https://tabular-api.data.gouv.fr/api/resources/${res}/data/?consolidated_latitude__greater=${b.s}&consolidated_latitude__less=${b.n}&consolidated_longitude__greater=${b.w}&consolidated_longitude__less=${b.e}&page_size=50&columns=${cols}`;
        const rows = [];
        for (let page = 0; url && page < 30; page++) {            // 1 500 points de charge au plus
          const j = await jfetch(url, {}, 15000);
          rows.push(...(j.data || []));
          url = j.links && j.links.next ? j.links.next : null;
        }
        const yes = (v) => /^(true|1|oui|yes)$/i.test(String(v == null ? '' : v));
        const by = new Map();
        for (const r of rows) {
          const lat = +r.consolidated_latitude, lon = +r.consolidated_longitude; if (!isFinite(lat) || !isFinite(lon)) continue;
          const k = r.id_station_itinerance || lat.toFixed(5) + ',' + lon.toFixed(5);
          if (!by.has(k)) by.set(k, { k, lat, lon, rows: [] });
          by.get(k).rows.push(r);
        }
        const list = [];
        for (const s of by.values()) {
          const r0 = s.rows[0], n = s.rows.length;
          let kw = 0; s.rows.forEach((r) => { let v = parseFloat(String(r.puissance_nominale).replace(',', '.')); if (v > 1000) v /= 1000; if (v > kw) kw = v; });
          const cnt = (c) => s.rows.filter((r) => yes(r[c])).length;
          const tags = { network: r0.nom_enseigne || '', operator: r0.nom_operateur || '', name: r0.nom_station || '', 'ref:EU:EVSE': r0.id_station_itinerance || '' };
          if (cnt('prise_type_combo_ccs')) tags['socket:type2_combo'] = String(cnt('prise_type_combo_ccs'));
          if (cnt('prise_type_2')) tags['socket:type2'] = String(cnt('prise_type_2'));
          if (cnt('prise_type_chademo')) tags['socket:chademo'] = String(cnt('prise_type_chademo'));
          if (r0.tarification) tags.charge = r0.tarification; if (yes(r0.gratuit)) tags.fee = 'no';
          if (yes(r0.paiement_cb)) tags['payment:credit_cards'] = 'yes'; if (r0.horaires) tags.opening_hours = r0.horaires;
          const label = r0.nom_enseigne || r0.nom_operateur || 'Borne';
          list.push({ id: 'irve' + s.k, source: 'irve', type: 'charger', lat: s.lat, lon: s.lon, ts: null,
            text: [label, kw ? Math.round(kw) + ' kW' : '', n + ' point(s)'].filter(Boolean).join(' · '),
            meta: { kw, ports: n, op: r0.nom_operateur || label, ccs: !!tags['socket:type2_combo'], type2: !!tags['socket:type2'], tags, network: r0.nom_enseigne || '' } });
        }
        irveCache = { key, t: Date.now(), list };
        raw.irve = list;
        return { n: list.length };
      },
      // Open Charge Map : une clé gratuite est désormais demandée par le service.
      async ocm() {
        const c = ctx.me() || ctx.center();
        const url = `https://api.openchargemap.io/v3/poi/?output=json&countrycode=FR&latitude=${c.lat}&longitude=${c.lon}&distance=15&distanceunit=km&maxresults=150&compact=true&verbose=false&key=${encodeURIComponent(S().ocmKey)}`;
        const j = await jfetch(url, {}, 20000);
        raw.ocm = (Array.isArray(j) ? j : []).map((p) => {
          const a = p.AddressInfo || {}; if (!isFinite(a.Latitude) || !isFinite(a.Longitude)) return null;
          const conns = p.Connections || [];
          const power = Math.max(0, ...conns.map((cn) => cn.PowerKW || 0));
          const nb = p.NumberOfPoints || conns.length || 1;
          const op = (p.OperatorInfo && p.OperatorInfo.Title) || '';
          const down = conns.length && conns.every((cn) => cn.StatusType && cn.StatusType.IsOperational === false);
          const text = [a.Title || op, nb + ' point(s)', power ? Math.round(power) + ' kW max' : '', down ? 'signalée hors service' : ''].filter(Boolean).join(' · ');
          return { id: 'ocm' + p.ID, source: 'ocm', type: 'charger', lat: a.Latitude, lon: a.Longitude, ts: p.DateLastStatusUpdate ? Date.parse(p.DateLastStatusUpdate) : null, text, meta: { kw: power, ports: nb, op, cost: p.UsageCost || '', down } };
        }).filter(Boolean);
        return { n: raw.ocm.length };
      },
      async parkingville() {
        const urls = (S().parking || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8);
        const out = [];
        await Promise.all(urls.map(async (url, ui) => {
          try {
            const j = await jfetch(url, {}, 15000);
            const rows = j.records || j.results || (Array.isArray(j) ? j : []);
            rows.forEach((row0, k) => {
              const row = row0.fields || row0;
              let lat, lon;
              const geom = row0.geometry || row.geo_point_2d || row.geom;
              if (geom && Array.isArray(geom.coordinates)) { lon = geom.coordinates[0]; lat = geom.coordinates[1]; }
              else if (geom && isFinite(geom.lat)) { lat = geom.lat; lon = geom.lon; }
              else if (Array.isArray(row.geo_point_2d)) { lat = row.geo_point_2d[0]; lon = row.geo_point_2d[1]; }
              else if (isFinite(row.lat || row.latitude)) { lat = +(row.lat || row.latitude); lon = +(row.lon || row.lng || row.longitude); }
              if (!isFinite(lat) || !isFinite(lon)) return;
              const keys = Object.keys(row);
              const kFree = keys.find((kk) => /libre|dispo|free/i.test(kk) && isFinite(row[kk]));
              const kTotal = keys.find((kk) => kk !== kFree && /total|capacit|max/i.test(kk) && isFinite(row[kk])) || keys.find((kk) => kk !== kFree && /places?/i.test(kk) && isFinite(row[kk]));
              const kName = keys.find((kk) => /nom|name|lib_/i.test(kk) && typeof row[kk] === 'string');
              const free = kFree ? +row[kFree] : null, total = kTotal ? +row[kTotal] : null;
              const name = (kName && row[kName]) || 'Parking';
              const text = [name, free != null ? `${free}${total != null ? '/' + total : ''} place(s) libre(s)` : (total != null ? `${total} places` : '')].filter(Boolean).join(' — ');
              out.push({ id: 'pv' + ui + '_' + k, source: 'parkingville', type: 'parking', lat, lon, ts: Date.now(), text });
            });
          } catch (e) { /* un portail en panne ne bloque pas les autres */ }
        }));
        raw.parkingville = out; return { n: out.length };
      },
    };

    let irveCache = { key: '', t: 0, list: [] };
    let busy = false, queued = false;
    async function refreshAll() {
      if (busy) { queued = true; return; }
      busy = true;
      await Promise.all(DEFS.map(async (s) => {
        if (!s.enabled()) { setStatus(s.id, 'off'); if (s.id !== 'demo' && s.id !== 'user') raw[s.id] = []; return; }
        if (!fetchers[s.id]) { setStatus(s.id, 'ok', 0); return; }
        try { const r = await fetchers[s.id](); setStatus(s.id, 'ok', r.n, r.msg); }
        catch (e) { setStatus(s.id, 'err', 0, String(e.message || e)); }
      }));
      busy = false;
      if (ctx.onRefreshed) ctx.onRefreshed();
      if (queued) { queued = false; refreshAll(); }
    }

    function collect() {
      let all = [];
      ['datex', 'osm', 'irve', 'meteo', 'carburants', 'ocm', 'parkingville', 'tomtom', 'here', 'waze', 'custom'].forEach((id) => { if (raw[id]) all = all.concat(raw[id]); });
      return all;
    }

    return { DEFS, PARTNER_ONLY, raw, status, refreshAll, collect, pickDatex, stations: () => stations, fuelAreaAt: () => fuelAreaAt };
  }

  root.Sources = { create, jfetch, tfetch, overpass, loadAccidentGrid, DATEX_URLS, BAAC_DATASET };
})(typeof window !== 'undefined' ? window : globalThis);
