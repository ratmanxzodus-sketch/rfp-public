/* RoadFusion Pulse — planification de recharge pour véhicule électrique (indépendant du DOM) */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  const DEFAULTS = { capKwh: 50, soc: 80, cons: 16, maxKw: 100, reservePct: 10, targetPct: 80, margin: 1.1, minFastKw: 50, maxDetourM: 3000 };

  /** Autonomie (km) jusqu'à la réserve. */
  function rangeKm(v) {
    v = Object.assign({}, DEFAULTS, v);
    const kwh = v.capKwh * Math.max(0, v.soc - v.reservePct) / 100;
    return v.cons > 0 ? kwh / (v.cons * v.margin) * 100 : 0;
  }

  const kwOf = (c) => (c.kw > 0 ? c.kw : 22);

  /**
   * path     : tracé (Geo.makePath)
   * vehicle  : { capKwh, soc (%), cons (kWh/100 km), maxKw, reservePct, targetPct, margin }
   * chargers : [{ id, lat, lon, kw, ports, name, op }]
   * → { feasible, stops[], finalSoc, totalChargeMin, detourKm, message }
   */
  function plan(path, vehicle, chargers) {
    const v = Object.assign({}, DEFAULTS, vehicle);
    const perM = (v.cons * v.margin) / 100 / 1000;              // kWh par mètre
    const cap = v.capKwh, reserve = cap * v.reservePct / 100;
    const total = path.length;
    const cand = (chargers || []).map((c) => {
      const sn = G.snap(path, c.lat, c.lon);
      return { c, along: sn.along, off: sn.dist, detourE: sn.dist * 2 * 1.3 * perM };
    }).filter((x) => x.off <= v.maxDetourM).sort((a, b) => a.along - b.along);

    let pos = 0, energy = cap * v.soc / 100;
    const stops = [];
    let totalMin = 0, detourM = 0;
    for (let guard = 0; guard < 12; guard++) {
      const need = (total - pos) * perM;
      if (energy - need >= reserve) {
        return { feasible: true, stops, finalSoc: Math.round((energy - need) / cap * 100), totalChargeMin: Math.round(totalMin), detourKm: Math.round(detourM / 100) / 10 };
      }
      const reach = cand.filter((x) => x.along > pos + 2000 && (x.along - pos) * perM + x.detourE <= energy - reserve);
      if (!reach.length) {
        const next = cand.find((x) => x.along > pos + 2000);
        return { feasible: false, stops, finalSoc: null, totalChargeMin: Math.round(totalMin), detourKm: Math.round(detourM / 100) / 10,
          gapFromKm: Math.round(pos / 1000), gapToKm: Math.round((next ? next.along : total) / 1000),
          message: next ? `Aucune borne atteignable avant le km ${Math.round(next.along / 1000)} : charge insuffisante.` : `Aucune borne trouvée sur la suite du trajet (à partir du km ${Math.round(pos / 1000)}).` };
      }
      const fast = reach.filter((x) => kwOf(x.c) >= v.minFastKw);
      const pool = fast.length ? fast : reach;
      const pick = pool.reduce((b, x) => (x.along > b.along ? x : b));
      const arrive = energy - (pick.along - pos) * perM - pick.detourE;
      const toDest = (total - pick.along) * perM + reserve + cap * 0.05;
      let chargeTo = Math.min(cap * v.targetPct / 100, toDest);
      const nextReach = (e) => cand.some((x) => x.along > pick.along + 2000 && (x.along - pick.along) * perM + x.detourE <= e - reserve);
      if (chargeTo < toDest && !nextReach(chargeTo)) chargeTo = Math.min(cap * 0.95, toDest);
      chargeTo = Math.max(chargeTo, arrive);
      const added = chargeTo - arrive;
      const power = Math.min(kwOf(pick.c), v.maxKw) * 0.8;
      const min = added > 0.05 ? added / power * 60 : 0;
      stops.push({ charger: pick.c, along: pick.along, off: pick.off, arriveSoc: Math.round(arrive / cap * 100), chargeToSoc: Math.round(chargeTo / cap * 100), addKwh: Math.round(added * 10) / 10, chargeMin: Math.round(min), kw: kwOf(pick.c) });
      totalMin += min; detourM += pick.off * 2 * 1.3;
      pos = pick.along; energy = chargeTo;
    }
    return { feasible: false, stops, finalSoc: null, totalChargeMin: Math.round(totalMin), detourKm: Math.round(detourM / 100) / 10, message: 'Trop d’arrêts nécessaires : vérifiez le profil du véhicule.' };
  }

  const api = { DEFAULTS, rangeKm, plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EV = api;
})(typeof window !== 'undefined' ? window : globalThis);
