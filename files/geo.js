/* RoadFusion Pulse — géométrie (indépendante du DOM, testable sous Node) */
(function (root) {
  'use strict';

  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const norm360 = (a) => ((a % 360) + 360) % 360;
  /** Écart signé entre deux caps, dans ]-180 ; 180] (positif = vers la droite). */
  const diff180 = (a) => { const x = norm360(a + 180) - 180; return x === -180 ? 180 : x; };

  function haversine(aLat, aLon, bLat, bLon) {
    const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(aLat, aLon, bLat, bLon) {
    const y = Math.sin(rad(bLon - aLon)) * Math.cos(rad(bLat));
    const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLon - aLon));
    return norm360(deg(Math.atan2(y, x)));
  }
  function destination(lat, lon, brg, dist) {
    const d = dist / R, b = rad(brg), la = rad(lat), lo = rad(lon);
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return { lat: deg(la2), lon: ((deg(lo2) + 540) % 360) - 180 };
  }

  /** Décode une polyline encodée (précision 5 = Google/OSRM, 6 = Valhalla) en [[lat, lon], …]. */
  function decodePolyline(str, precision) {
    const f = Math.pow(10, precision == null ? 6 : precision);
    const out = [];
    let i = 0, lat = 0, lon = 0;
    while (i < str.length) {
      for (let k = 0; k < 2; k++) {
        let shift = 0, result = 0, b;
        do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        const d = result & 1 ? ~(result >> 1) : result >> 1;
        if (k === 0) lat += d; else lon += d;
      }
      out.push([lat / f, lon / f]);
    }
    return out;
  }
  function encodePolyline(pts, precision) {
    const f = Math.pow(10, precision == null ? 6 : precision);
    let pLat = 0, pLon = 0, s = '';
    const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let o = ''; while (v >= 0x20) { o += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return o + String.fromCharCode(v + 63); };
    for (const [la, lo] of pts) {
      const a = Math.round(la * f), b = Math.round(lo * f);
      s += enc(a - pLat) + enc(b - pLon); pLat = a; pLon = b;
    }
    return s;
  }

  /** Construit un « tracé » : points + distances cumulées (m). */
  function makePath(pts) {
    const cum = new Float64Array(pts.length);
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    return { pts, cum, length: pts.length ? cum[pts.length - 1] : 0 };
  }

  /**
   * Projette (lat, lon) sur le tracé. opts.hint = indice de segment attendu (recherche d'abord autour,
   * ce qui évite de « sauter » sur un tronçon parallèle qui repasse à proximité).
   * Retourne { dist, along, idx, t, lat, lon, bearing }.
   */
  function snap(path, lat, lon, opts) {
    const pts = path.pts, n = pts.length;
    if (n === 0) return { dist: Infinity, along: 0, idx: 0, t: 0, lat, lon, bearing: 0 };
    if (n === 1) return { dist: haversine(lat, lon, pts[0][0], pts[0][1]), along: 0, idx: 0, t: 0, lat: pts[0][0], lon: pts[0][1], bearing: 0 };
    const kx = Math.cos(rad(lat)) * 111320, ky = 110540;
    const scan = (from, to) => {
      let best = null;
      for (let i = from; i <= to; i++) {
        const ax = (pts[i][1] - lon) * kx, ay = (pts[i][0] - lat) * ky;
        const bx = (pts[i + 1][1] - lon) * kx, by = (pts[i + 1][0] - lat) * ky;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py);
        if (!best || d < best.dist) best = { dist: d, idx: i, t };
      }
      return best;
    };
    let best = null;
    const hint = opts && opts.hint;
    if (hint != null) {
      const win = (opts && opts.window) || 400;
      best = scan(Math.max(0, hint - 3), Math.min(n - 2, hint + win));
      if (best && best.dist > ((opts && opts.accept) || 60)) best = null;
    }
    if (!best) best = scan(0, n - 2);
    const i = best.idx, t = best.t;
    const la = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, lo = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
    return {
      dist: best.dist, along: path.cum[i] + (path.cum[i + 1] - path.cum[i]) * t, idx: i, t, lat: la, lon: lo,
      bearing: bearing(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]),
    };
  }

  /** Point situé à `along` mètres du début du tracé. */
  function pointAt(path, along) {
    const { pts, cum } = path, n = pts.length;
    if (n === 0) return null;
    if (n === 1 || along <= 0) return { lat: pts[0][0], lon: pts[0][1], idx: 0, bearing: n > 1 ? bearing(pts[0][0], pts[0][1], pts[1][0], pts[1][1]) : 0 };
    if (along >= cum[n - 1]) return { lat: pts[n - 1][0], lon: pts[n - 1][1], idx: n - 2, bearing: bearing(pts[n - 2][0], pts[n - 2][1], pts[n - 1][0], pts[n - 1][1]) };
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= along) lo = mid; else hi = mid; }
    const seg = cum[lo + 1] - cum[lo], t = seg > 0 ? (along - cum[lo]) / seg : 0;
    return {
      lat: pts[lo][0] + (pts[lo + 1][0] - pts[lo][0]) * t, lon: pts[lo][1] + (pts[lo + 1][1] - pts[lo][1]) * t, idx: lo,
      bearing: bearing(pts[lo][0], pts[lo][1], pts[lo + 1][0], pts[lo + 1][1]),
    };
  }

  /** Portion du tracé entre deux abscisses (liste de [lat, lon]). */
  function slice(path, fromAlong, toAlong) {
    const total = path.length;
    fromAlong = Math.max(0, fromAlong); toAlong = Math.min(total, toAlong == null ? total : toAlong);
    if (toAlong <= fromAlong) return [];
    const a = pointAt(path, fromAlong), b = pointAt(path, toAlong);
    const out = [[a.lat, a.lon]];
    for (let i = a.idx + 1; i <= b.idx; i++) out.push(path.pts[i]);
    out.push([b.lat, b.lon]);
    return out;
  }

  /**
   * Angle de virage (degrés, + = droite) à l'abscisse `along` : cap sortant − cap entrant,
   * mesurés sur ~`span` m de part et d'autre. null si le tracé est trop court pour conclure.
   */
  function turnAngleAt(path, along, span) {
    span = span || 30;
    const a0 = Math.max(0, along - span), a2 = Math.min(path.length, along + span);
    const p0 = pointAt(path, a0), p1 = pointAt(path, along), p2 = pointAt(path, a2);
    if (!p0 || !p1 || !p2) return null;
    if (haversine(p0.lat, p0.lon, p1.lat, p1.lon) < 6 || haversine(p1.lat, p1.lon, p2.lat, p2.lon) < 6) return null;
    return diff180(bearing(p1.lat, p1.lon, p2.lat, p2.lon) - bearing(p0.lat, p0.lon, p1.lat, p1.lon));
  }

  function bbox(pts) {
    let s = 90, w = 180, n = -90, e = -180;
    for (const [la, lo] of pts) { if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > e) e = lo; }
    return { s, w, n, e };
  }

  /** Hauteur du soleil (degrés) en un point et à un instant — sert au basculement automatique jour/nuit. */
  function solarElevation(lat, lon, date) {
    const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
    const g = rad((357.529 + 0.98560028 * d) % 360);
    const q = (280.459 + 0.98564736 * d) % 360;
    const L = rad((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360);
    const e = rad(23.439 - 0.00000036 * d);
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const lst = rad((((gmst * 15 + lon) % 360) + 360) % 360);
    const ha = lst - ra;
    return deg(Math.asin(Math.sin(rad(lat)) * Math.sin(dec) + Math.cos(rad(lat)) * Math.cos(dec) * Math.cos(ha)));
  }
  const isNight = (lat, lon, date) => solarElevation(lat, lon, date || new Date()) < -1;

  const api = { R, rad, deg, norm360, diff180, haversine, bearing, destination, decodePolyline, encodePolyline, makePath, snap, pointAt, slice, turnAngleAt, bbox, solarElevation, isNight };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Geo = api;
})(typeof window !== 'undefined' ? window : globalThis);
