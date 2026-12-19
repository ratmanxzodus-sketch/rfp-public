/* RoadFusion Pulse — recherche de lieux (Photon / Nominatim) et points d'intérêt (Overpass) — indépendant du DOM */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  const PHOTON = 'https://photon.komoot.io';
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

  async function defaultFetchJson(url, opt, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms || 12000);
    try {
      const r = await fetch(url, Object.assign({ signal: (opt && opt.signal) || ctl.signal }, opt));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  /* ---------- adresses ---------- */
  const KIND_ICON = { railway: '🚆', public_transport: '🚆', aeroway: '✈️', tourism: '🏛️', shop: '🛍️', leisure: '🌳', highway: '🛣️', place: '📍', building: '🏠', natural: '⛰️' };
  const AMENITY_ICON = { restaurant: '🍴', cafe: '☕', fast_food: '🍔', fuel: '⛽', parking: '🅿️', charging_station: '🔌', hospital: '🏥', pharmacy: '💊', bank: '🏦', school: '🏫', university: '🎓' };

  function normalizePhoton(json) {
    const out = [];
    for (const f of (json && json.features) || []) {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      if (!c || !isFinite(c[0]) || !isFinite(c[1])) continue;
      const line = [p.housenumber, p.street].filter(Boolean).join(' ');
      const name = p.name || line || p.city || p.county || p.state || p.country || 'Lieu';
      const city = [p.postcode, p.city || p.town || p.village || p.county].filter(Boolean).join(' ');
      const parts = [];
      if (p.name && line) parts.push(line);
      if (city && city !== name) parts.push(city);
      if (p.countrycode && p.countrycode !== 'FR' && p.country) parts.push(p.country);
      const icon = (p.osm_key === 'amenity' && AMENITY_ICON[p.osm_value]) || KIND_ICON[p.osm_key] || '📍';
      out.push({ name, sub: parts.join(' · '), lat: c[1], lon: c[0], icon, label: [name].concat(parts).join(', ') });
    }
    return out;
  }

  async function suggest(q, near, io) {
    io = io || {}; const fetchJson = io.fetchJson || defaultFetchJson;
    const bias = near ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}` : '';
    const j = await fetchJson(`${PHOTON}/api/?q=${encodeURIComponent(q)}&limit=7&lang=fr${bias}`, { signal: io.signal }, 10000);
    return normalizePhoton(j);
  }

  /** Géocodage « final » (touche Entrée) : Photon, puis Nominatim en secours. */
  async function geocode(q, near, io) {
    io = io || {}; const fetchJson = io.fetchJson || defaultFetchJson;
    try { const r = await suggest(q, near, io); if (r.length) return r[0]; } catch (e) { /* secours */ }
    const j = await fetchJson(`${NOMINATIM}/search?format=jsonv2&limit=1&accept-language=fr&q=${encodeURIComponent(q)}`, {}, 12000);
    if (!j.length) throw new Error('Adresse introuvable');
    return { name: String(j[0].display_name).split(',')[0], sub: String(j[0].display_name).split(',').slice(1, 3).join(',').trim(), lat: +j[0].lat, lon: +j[0].lon, icon: '📍', label: j[0].display_name };
  }

  async function reverse(lat, lon, io) {
    io = io || {}; const fetchJson = io.fetchJson || defaultFetchJson;
    try {
      const r = normalizePhoton(await fetchJson(`${PHOTON}/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&lang=fr`, {}, 8000));
      if (r.length) return Object.assign(r[0], { lat, lon });
    } catch (e) { /* secours */ }
    try {
      const j = await fetchJson(`${NOMINATIM}/reverse?format=jsonv2&zoom=18&accept-language=fr&lat=${lat}&lon=${lon}`, {}, 8000);
      const a = j.address || {};
      const line = [a.house_number, a.road].filter(Boolean).join(' ');
      return { name: line || j.name || String(j.display_name || 'Lieu choisi').split(',')[0], sub: [a.postcode, a.city || a.town || a.village].filter(Boolean).join(' '), lat, lon, icon: '📍', label: j.display_name || '' };
    } catch (e) { return { name: 'Lieu choisi', sub: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon, icon: '📍', label: 'Lieu choisi' }; }
  }

  /* ---------- points d'intérêt ---------- */
  const CATEGORIES = {
    fuel:       { label: 'Stations-service', one: 'Station-service', icon: '⛽', q: ['["amenity"="fuel"]'] },
    charger:    { label: 'Bornes de recharge', one: 'Borne de recharge', icon: '🔋', q: ['["amenity"="charging_station"]'] },
    parking:    { label: 'Parkings', one: 'Parking', icon: '🅿️', q: ['["amenity"="parking"]["access"!~"private|customers|no"]["parking"!="street_side"]["parking"!="lane"]'] },
    pharmacy:   { label: 'Pharmacies', one: 'Pharmacie', icon: '💊', q: ['["amenity"="pharmacy"]'] },
    restaurant: { label: 'Restaurants', one: 'Restaurant', icon: '🍴', q: ['["amenity"="restaurant"]', '["amenity"="fast_food"]'] },
    cafe:       { label: 'Cafés', one: 'Café', icon: '☕', q: ['["amenity"="cafe"]'] },
    supermarket:{ label: 'Supermarchés', one: 'Supermarché', icon: '🛒', q: ['["shop"="supermarket"]', '["shop"="convenience"]'] },
    hospital:   { label: 'Hôpitaux', one: 'Hôpital', icon: '🏥', q: ['["amenity"="hospital"]', '["amenity"="clinic"]["emergency"="yes"]'] },
    atm:        { label: 'Distributeurs', one: 'Distributeur', icon: '🏧', q: ['["amenity"="atm"]'] },
    toilets:    { label: 'Toilettes', one: 'Toilettes', icon: '🚻', q: ['["amenity"="toilets"]'] },
    hotel:      { label: 'Hôtels', one: 'Hôtel', icon: '🏨', q: ['["tourism"="hotel"]'] },
    bakery:     { label: 'Boulangeries', one: 'Boulangerie', icon: '🥖', q: ['["shop"="bakery"]'] },
  };

  function poiQuery(cat, lat, lon, radiusM, limit) {
    const c = CATEGORIES[cat]; if (!c) throw new Error('Catégorie inconnue : ' + cat);
    const around = `(around:${Math.round(radiusM)},${lat.toFixed(5)},${lon.toFixed(5)})`;
    return `[out:json][timeout:20];(${c.q.map((f) => `nwr${f}${around};`).join('')});out center ${limit || 60};`;
  }

  function kwFrom(v) {
    if (v == null) return 0;
    const m = /([\d.,]+)\s*(kw|w)?/i.exec(String(v)); if (!m) return 0;
    let n = parseFloat(m[1].replace(',', '.')); if (!isFinite(n)) return 0;
    if ((m[2] || '').toLowerCase() === 'w' || n > 1000) n = n / 1000;
    return n;
  }
  /** Puissance max (kW) et nombre de points de charge d'après les tags OSM. */
  function chargerFromOsm(t) {
    let kw = kwFrom(t['charging_station:output']);
    let ports = 0;
    for (const k of Object.keys(t)) {
      let m = /^socket:([a-z0-9_]+):output$/.exec(k);
      if (m) kw = Math.max(kw, kwFrom(t[k]));
      m = /^socket:([a-z0-9_]+)$/.exec(k);
      if (m && /^\d+$/.test(t[k])) ports += parseInt(t[k], 10);
    }
    if (t.capacity && /^\d+$/.test(t.capacity)) ports = parseInt(t.capacity, 10);
    return { kw, ports, op: t.operator || t.brand || t.network || '' };
  }

  function parsePois(json, cat, center) {
    const c = CATEGORIES[cat], out = [];
    for (const e of (json && json.elements) || []) {
      const lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const t = e.tags || {};
      const name = (cat === 'charger' ? (t.network || t.brand || t.name || t.operator) : (t.name || t.brand || t.operator)) || c.one;   // bornes : le réseau (Belib’…) d'abord
      const item = { id: 'osm' + e.type[0] + e.id, cat, name, lat, lon, icon: c.icon, hours: t.opening_hours || '', d: center ? G.haversine(center.lat, center.lon, lat, lon) : 0, tags: t };
      if (cat === 'charger') Object.assign(item, chargerFromOsm(t));
      out.push(item);
    }
    return out.sort((a, b) => a.d - b.d);
  }

  async function searchPois(cat, center, radiusM, io) {
    io = io || {};
    const post = io.postForm || (async (url, body) => defaultFetchJson(url, { method: 'POST', body: 'data=' + encodeURIComponent(body), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 25000));
    const q = poiQuery(cat, center.lat, center.lon, radiusM || 3000, cat === 'charger' ? 250 : 60);
    let lastErr;
    for (const url of (io.overpass || OVERPASS)) {
      try { return parsePois(await post(url, q), cat, center); } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('Overpass indisponible');
  }

  const api = { CATEGORIES, OVERPASS, normalizePhoton, suggest, geocode, reverse, poiQuery, parsePois, chargerFromOsm, searchPois, kwFrom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Places = api;
})(typeof window !== 'undefined' ? window : globalThis);
