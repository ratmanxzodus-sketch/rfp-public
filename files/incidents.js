/* RoadFusion Pulse 4 — règles d'affichage et d'annonce des incidents (indépendant du DOM, testable sous Node)
 *
 *  • confirmation croisée : affiché si 1 source officielle, OU 2 sources distinctes, OU 3 signalements en 30 min ;
 *  • anticipation : distance d'annonce selon le type, la gravité et la vitesse (2 km pour des travaux légers,
 *    jusqu'à 15 km pour une fermeture d'autoroute) ;
 *  • voix : « À 3 kilomètres, travaux, voie de droite fermée, prévoyez un ralentissement. » ;
 *  • anti-répétition : une annonce par événement et par étape, rien après le passage, délai par secteur.
 */
(function (root) {
  'use strict';
  const Nav = root.Nav || (typeof require !== 'undefined' ? require('./nav.js') : null);

  const OFFICIAL = { datex: 1, tomtom: 1, here: 1, meteo: 1, paris: 1 };
  const COMMUNITY = { user: 1, community: 1, waze: 1, custom: 1, demo: 1 };
  const REPORT_WINDOW_MS = 30 * 60e3;

  /** Raison de la confirmation, ou '' si l'événement ne doit pas encore être affiché ni annoncé. */
  function confirmation(ev, now) {
    now = now || Date.now();
    const srcs = ev.sources || [];
    if (srcs.some((s) => OFFICIAL[s])) return 'officiel';
    if (srcs.includes('osm') && ['roadwork', 'closure'].includes(ev.type)) return 'carte';
    // 8.4 : signalements partagés entre téléphones RoadFusion Pulse — route dégradée ou travaux : 1 suffit ;
    // autre danger : 2 téléphones différents, ou une autre source
    const shared = (ev.members || []).filter((m) => m.source === 'rfshare');
    if (shared.length) {
      if (shared.some((m) => m.sub === 'roadbad' || (m.meta && m.meta.sub === 'roadbad')) || ev.type === 'roadwork') return 'utilisateurs RoadFusion Pulse';
      if (new Set(shared.map((m) => m.by || (m.meta && m.meta.by) || m.ts)).size >= 2) return 'utilisateurs RoadFusion Pulse';
    }
    const distinct = new Set(srcs.filter((s) => s !== 'user' && s !== 'community' && s !== 'rfshare'));
    if (shared.length && distinct.size >= 1) return 'croisé';
    const reports = (ev.members || []).filter((m) => (m.source === 'user' || m.source === 'community') && (!m.ts || now - m.ts <= REPORT_WINDOW_MS)).length;
    if (distinct.size + (reports ? 1 : 0) >= 2) return 'croisé';
    if (reports >= 3) return 'signalements';
    return '';
  }
  const isConfirmed = (ev, now) => !!confirmation(ev, now);

  /** Chantier ou fermeture de longue durée (date de fin connue, ou en place depuis plus de 24 h). */
  function isLongTerm(ev, now) {
    now = now || Date.now();
    if (!['roadwork', 'closure'].includes(ev.type)) return false;
    return !!(ev.meta && ev.meta.until) || !ev.ts || now - ev.ts > 24 * 3600e3;
  }
  /** À montrer dans la liste et à compter dans la pastille : confirmé, assez fiable, pas périmé. */
  function isShown(ev, now) {
    now = now || Date.now();
    const mine = ev.sources && ev.sources.length === 1 && ev.sources[0] === 'user';
    if (mine) return true;
    if (!isConfirmed(ev, now)) return false;
    if (['roadwork', 'closure'].includes(ev.type)) return true;
    if (ev.sources && ev.sources.includes('rfshare')) return true;      // 8.4 : durée de vie propre (7 j / 3 j / 24 h)
    return (ev.confidence || 0) >= 40 && (!ev.ts || now - ev.ts < 4 * 3600e3);
  }

  /** Indice de crédibilité 0..100 (fraîcheur, confirmations, cohérence avec les données officielles proches). */
  function credibility(ev, nearbyOfficial, now) {
    now = now || Date.now();
    const age = ev.ts ? (now - ev.ts) / 60000 : 0;
    let c = ev.confidence || 40;
    c += Math.min(30, ((ev.members || []).length - 1) * 10);
    if (age > 45) c -= Math.min(30, (age - 45) / 3);
    if (nearbyOfficial) c += 15;
    return Math.max(0, Math.min(100, Math.round(c)));
  }

  /** Distance d'annonce (m). ctx = { kmh } */
  function leadDistance(ev, ctx) {
    const kmh = (ctx && ctx.kmh) || 50, fast = kmh >= 95, road = kmh >= 65;
    const minByTime = (kmh / 3.6) * 35;                     // jamais moins de 35 s d'anticipation
    let d;
    switch (ev.type) {
      case 'closure': d = fast ? 15000 : road ? 6000 : 2000; break;
      case 'accident': d = fast ? 5000 : road ? 3000 : 1200; break;
      case 'roadwork': d = (ev.delaySec || 0) > 300 || (ev.meta && /fermée|basculement|alternée/.test(ev.meta.mgmt || ev.meta.lanes || '')) ? (fast ? 5000 : 2500) : (fast ? 3000 : road ? 2000 : 800); break;
      case 'jam': d = Math.max(fast ? 4000 : 1800, (ev.delaySec || 0) * 6); break;
      case 'police': d = fast ? 3000 : 1500; break;
      case 'hazard': case 'stopped': d = fast ? 2500 : road ? 1500 : 600; break;
      case 'weather': d = 5000; break;
      default: d = 1500;
    }
    return Math.max(d, minByTime);
  }

  /* 7.6 : dans quel sens est l'incident par rapport à ma route ?
     routeBrg : cap de la route à cet endroit ; offset : distance (m) entre l'incident et le tracé.
     → 'same' (mon sens), 'opposite' (l'autre sens), 'both' (les deux sens), 'same?' / 'opposite?' (déduit de la géométrie). */
  function relation(ev, routeBrg, offset) {
    const m = (ev && ev.meta) || {};
    if (m.bound === 'both') return 'both';
    let eb = typeof m.bound === 'number' ? m.bound : (typeof m.heading === 'number' ? m.heading : null);
    if (eb == null && ev && ev.members) for (const x of ev.members) { const mm = x.meta || {}; if (mm.bound === 'both') return 'both'; if (typeof mm.bound === 'number') { eb = mm.bound; break; } if (typeof mm.heading === 'number') { eb = mm.heading; break; } }
    if (eb != null && routeBrg != null) {
      const d = Math.abs(((eb - routeBrg) % 360 + 540) % 360 - 180);
      if (d <= 60) return 'same';
      if (d >= 120) return 'opposite';
    }
    // sans sens déclaré : sur une route à chaussées séparées, l'autre sens passe à 15–60 m du tracé
    if (offset != null) return offset >= 18 ? 'opposite?' : 'same?';
    return 'same?';
  }
  const REL_SPOKEN = { same: 'dans votre sens, sur votre trajet', 'same?': 'sur votre trajet', both: 'dans les deux sens, sur votre trajet', opposite: 'dans l’autre sens, pas sur votre trajet', 'opposite?': 'probablement dans l’autre sens' };
  const REL_SHORT = { same: 'votre sens', 'same?': 'sur votre trajet', both: 'les deux sens', opposite: 'autre sens', 'opposite?': 'autre sens ?' };

  /* 7.6 : hors guidage — l'incident est-il devant moi, dans mon sens ?
     me = { lat, lon, heading, speed } ; renvoie { code, text } ou null (cap inconnu / à l'arrêt). */
  function aheadRelation(me, ev) {
    if (!me || me.heading == null || isNaN(me.heading) || !(me.speed > 1.5) || !root.Geo) return null;
    const G = root.Geo, d = G.haversine(me.lat, me.lon, ev.lat, ev.lon);
    const off = Math.abs(((G.bearing(me.lat, me.lon, ev.lat, ev.lon) - me.heading) % 360 + 540) % 360 - 180);
    const km = d >= 1000 ? (Math.round(d / 100) / 10).toString().replace('.', ',') + ' km' : Math.round(d / 10) * 10 + ' m';
    if (d > 150 && off > 70) return { code: 'away', text: 'Pas sur votre chemin (derrière vous ou sur le côté)' };
    const r = relation(ev, me.heading, null);
    if (r === 'opposite') return { code: 'opposite', text: `Devant vous, à ${km}, mais dans l’autre sens : pas sur votre voie` };
    if (r === 'both') return { code: 'both', text: `Devant vous, à ${km}, dans les deux sens` };
    if (r === 'same') return { code: 'same', text: `Devant vous, à ${km}, dans votre sens` };
    return { code: 'ahead', text: `Devant vous, à ${km} (sens non précisé par la source)` };
  }

  const LABEL = { accident: 'accident', roadwork: 'travaux', closure: 'route fermée', jam: 'ralentissement', hazard: 'danger sur la chaussée', stopped: 'véhicule arrêté', police: 'zone de vigilance', weather: 'conditions météo difficiles' };
  const ADVICE = { accident: 'soyez prudent', roadwork: 'prévoyez un ralentissement', closure: 'un détour sera nécessaire', jam: 'ralentissez', hazard: 'restez attentif', stopped: 'restez attentif', police: 'respectez les limitations', weather: 'adaptez votre vitesse' };

  /** Phrase vocale : « À 3 kilomètres, travaux, voie de droite fermée, prévoyez un ralentissement. » */
  function phrase(ev, d, rel) {
    const parts = [];
    const lab = LABEL[ev.type] || 'incident';
    if (rel === 'opposite' || rel === 'opposite?') return `${lab.charAt(0).toUpperCase() + lab.slice(1)} ${REL_SPOKEN[rel]}, à ${Nav.spokenDist(d)}${rel === 'opposite' ? '. Restez attentif aux curieux qui ralentissent.' : '.'}`;
    parts.push(d < 120 ? 'Attention, ' + lab : `À ${Nav.spokenDist(d)}, ${lab}`);
    if (rel && REL_SPOKEN[rel]) parts.push(REL_SPOKEN[rel]);
    const lanes = ev.meta && (ev.meta.lanes || (ev.type !== 'closure' && ev.meta.mgmt));
    if (lanes) parts.push(lanes);
    if (ev.delaySec >= 120) parts.push(`environ ${Math.round(ev.delaySec / 60)} minutes de retard`);
    if (ADVICE[ev.type]) parts.push(ADVICE[ev.type]);
    return parts.join(', ') + '.';
  }

  /**
   * Annonceur d'itinéraire. index = Nav.indexEvents(...) ; zones = Zones.indexRoute(...).
   * step(along, ctx) → [{ kind: 'event'|'zone', key, text, visual, ev?, zone?, d }] (au plus une annonce par appel).
   */
  class Announcer {
    constructor(opts) { this.said = {}; this.sectors = {}; this.opts = Object.assign({ cooldownMs: 10 * 60e3, zoneLeadM: 3000 }, opts); }
    reset() { this.said = {}; }
    step(index, zones, along, ctx) {
      const now = (ctx && ctx.now) || Date.now();
      // 1) incidents sur l'itinéraire
      for (const it of index || []) {
        const ev = it.ev, d = it.along - along;
        if (d < -20) continue;                                 // déjà passé : silence
        if (!isConfirmed(ev, now) || !isShown(ev, now)) continue;
        if (ev.sources && ev.sources.length === 1 && ev.sources[0] === 'user') continue;   // son propre signalement
        const rel = it.rel || null, other = rel === 'opposite' || rel === 'opposite?';
        // autre sens : une seule annonce, courte, pas trop tôt (1,5 km au plus)
        const lead = other ? Math.min(1500, leadDistance(ev, ctx)) : leadDistance(ev, ctx);
        if (d > lead) continue;
        if (other) {
          if (this.said[ev.id + ':far']) continue;
          this.said[ev.id + ':far'] = this.said[ev.id + ':near'] = true;
          return [{ kind: 'event', key: ev.id, ev, d, rel, other: true, text: phrase(ev, d, rel), visual: visual(ev, d, rel) }];
        }
        const sector = ev.type + ':' + Math.round(ev.lat * 50) + ':' + Math.round(ev.lon * 50);
        const far = this.said[ev.id + ':far'];
        const nearOk = ['accident', 'closure', 'hazard', 'stopped'].includes(ev.type) && d <= Math.max(300, ((ctx && ctx.kmh) || 50) / 3.6 * 12);
        if (!far) {
          if (this.sectors[sector] && now - this.sectors[sector] < this.opts.cooldownMs) { this.said[ev.id + ':far'] = true; continue; }
          this.said[ev.id + ':far'] = true; this.sectors[sector] = now;
          if (nearOk) this.said[ev.id + ':near'] = true;
          return [{ kind: 'event', key: ev.id, ev, d, rel, text: phrase(ev, d, rel), visual: visual(ev, d, rel) }];
        }
        if (nearOk && !this.said[ev.id + ':near'] && d > 30) {
          this.said[ev.id + ':near'] = true;
          return [{ kind: 'event', key: ev.id + ':near', ev, d, rel, text: `Attention, ${LABEL[ev.type]} à ${Nav.spokenDist(d)}${rel === 'same' ? ', sur votre voie de circulation' : ''}.`, visual: visual(ev, d, rel) }];
        }
      }
      // 2) zones de danger (uniquement sur l'itinéraire : si on en est sorti, rien n'est annoncé)
      if (ctx && ctx.onRoute === false) return [];
      for (const it of zones || []) {
        const d = it.enter - along;
        if (it.exit < along) continue;
        const z = it.zone, kz = 'zone:' + z.id;
        if (d > 0 && d <= this.opts.zoneLeadM && !this.said[kz + ':far']) {
          this.said[kz + ':far'] = true;
          return [{ kind: 'zone', key: kz, zone: z, d, text: `Zone de danger dans ${Nav.spokenDist(d)} : ${zoneReason(z)}.`, visual: `Zone de danger dans ${fmt(d)}` }];
        }
        if (d <= 0 && !this.said[kz + ':in']) {
          this.said[kz + ':in'] = true; this.said[kz + ':far'] = true;
          return [{ kind: 'zone', key: kz + ':in', zone: z, d: 0, text: `Vous entrez dans une zone de danger : ${zoneReason(z)}. Restez vigilant.`, visual: 'Zone de danger — restez vigilant' }];
        }
      }
      return [];
    }
  }
  function zoneReason(z) {
    const r = [];
    if ((z.reasons || []).includes('accidents')) r.push('accidents fréquents');
    if ((z.reasons || []).includes('travaux')) r.push('travaux');
    return r.join(' et ') || 'secteur accidentogène';
  }
  const fmt = (m) => (m < 950 ? Math.round(m / 50) * 50 + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km');
  function visual(ev, d, rel) {
    const lab = LABEL[ev.type] || 'incident';
    const L = lab.charAt(0).toUpperCase() + lab.slice(1);
    const extra = ev.meta && ev.meta.lanes ? ' · ' + ev.meta.lanes : ev.delaySec >= 120 ? ` · +${Math.round(ev.delaySec / 60)} min` : '';
    const r = rel && REL_SHORT[rel] ? ' · ' + REL_SHORT[rel] : '';
    return `${L} dans ${fmt(Math.max(0, d))}${r}${extra}`;
  }

  const api = { OFFICIAL, COMMUNITY, confirmation, isConfirmed, isLongTerm, isShown, credibility, leadDistance, phrase, visual, Announcer, zoneReason, relation, aheadRelation, REL_SPOKEN, REL_SHORT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Incidents = api;
})(typeof window !== 'undefined' ? window : globalThis);
