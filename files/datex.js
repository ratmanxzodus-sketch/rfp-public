/* RoadFusion Pulse 4 — lecteur DATEX II (v2.x, flux Bison Futé / DIR du réseau routier national) — sans dépendance au DOM.
 * Un mini-analyseur XML tolérant suffit : on ne lit que les éléments utiles de chaque <situationRecord>.
 */
(function (root) {
  'use strict';

  // xsi:type DATEX II → type RoadFusion Pulse
  const TYPE_MAP = {
    MaintenanceWorks: 'roadwork', ConstructionWorks: 'roadwork', Roadworks: 'roadwork',
    Accident: 'accident',
    AbnormalTraffic: 'jam',
    GeneralObstruction: 'hazard', AnimalPresenceObstruction: 'hazard', EnvironmentalObstruction: 'hazard', InfrastructureDamageObstruction: 'hazard', NonWeatherRelatedRoadConditions: 'hazard',
    VehicleObstruction: 'stopped',
    PoorEnvironmentConditions: 'weather', WeatherRelatedRoadConditions: 'weather',
    RoadOrCarriagewayOrLaneManagement: 'closure', SpeedManagement: 'roadwork', NetworkManagement: 'closure', ReroutingManagement: 'closure',
  };
  const LANES = {
    lane1: 'voie de droite', lane2: 'voie du milieu', lane3: 'voie de gauche', lane4: 'quatrième voie',
    hardShoulder: 'bande d’arrêt d’urgence', leftLane: 'voie de gauche', rightLane: 'voie de droite', middleLane: 'voie du milieu',
    centralReservation: 'terre-plein central', busLane: 'voie de bus', rightHandTurningLane: 'voie de droite', leftHandTurningLane: 'voie de gauche',
  };
  const MGMT = {
    roadClosed: 'route fermée', carriagewayClosures: 'chaussée fermée', laneClosures: 'voie fermée', narrowLanes: 'voies rétrécies',
    contraflow: 'circulation à double sens sur une chaussée', singleAlternateLineTraffic: 'circulation alternée', useOfSpecifiedLanesOrCarriagewaysAllowed: 'basculement de voies',
    exitClosed: 'sortie fermée', entryClosed: 'entrée fermée', intermittentShortTermClosures: 'fermetures ponctuelles', overnightClosures: 'fermeture de nuit',
  };
  const WORKS = { roadworks: 'travaux', maintenanceWork: 'entretien', resurfacingWork: 'réfection de chaussée', roadMarkingWork: 'marquage au sol', repairWork: 'réparation', installationWork: 'installation d’équipements', clearanceWork: 'dégagement' };

  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  /** Contenus texte des éléments `name` (préfixe d'espace de noms ignoré). */
  function all(xml, name) {
    const re = new RegExp('<(?:[\\w-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?' + name + '>', 'g');
    const out = []; let m;
    while ((m = re.exec(xml))) out.push(m[1]);
    return out;
  }
  const first = (xml, name) => { const a = all(xml, name); return a.length ? decode(a[0].replace(/<[^>]+>/g, '').trim()) : ''; };

  /** Découpe le flux en situationRecord et retourne des événements normalisés RoadFusion Pulse. */
  const BOUND = { northBound: 0, northEastBound: 45, eastBound: 90, southEastBound: 135, southBound: 180, southWestBound: 225, westBound: 270, northWestBound: 315, bothWays: 'both', allDirections: 'both', both: 'both' };
  function parse(xml, opts) {
    opts = opts || {};
    const now = opts.now || Date.now();
    const out = [];
    const re = /<(?:[\w-]+:)?situationRecord\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?situationRecord>/g;
    let m;
    while ((m = re.exec(xml))) {
      const attrs = m[1], body = m[2];
      const tm = /xsi:type="(?:[\w-]+:)?(\w+)"/.exec(attrs) || /type="(?:[\w-]+:)?(\w+)"/.exec(attrs);
      const xtype = tm ? tm[1] : '';
      let type = TYPE_MAP[xtype];
      if (!type) continue;
      const idm = /\bid="([^"]+)"/.exec(attrs);
      // coordonnées : point ou première extrémité d'un linéaire
      const lats = all(body, 'latitude'), lons = all(body, 'longitude');
      if (!lats.length || !lons.length) continue;
      const lat = +lats[0].replace(/<[^>]+>/g, ''), lon = +lons[0].replace(/<[^>]+>/g, '');
      if (!isFinite(lat) || !isFinite(lon)) continue;
      let lat2, lon2;
      if (lats.length > 1) { lat2 = +lats[lats.length - 1].replace(/<[^>]+>/g, ''); lon2 = +lons[lons.length - 1].replace(/<[^>]+>/g, ''); }
      // validité
      const end = first(body, 'overallEndTime'), start = first(body, 'overallStartTime');
      if (end && Date.parse(end) < now) continue;
      if (start && Date.parse(start) > now + 3600e3) continue;   // chantier planifié plus tard : ignoré
      const status = first(body, 'validityStatus');
      if (status === 'suspended') continue;
      // détails
      const mgmt = first(body, 'roadOrCarriagewayOrLaneManagementType');
      const worksType = first(body, 'roadMaintenanceType') || first(body, 'constructionWorkType');
      const laneKey = first(body, 'lane') || first(body, 'laneUsage');
      const lanes = LANES[laneKey] ? LANES[laneKey] + ' fermée' : '';
      // « Route fermée » seulement si la chaussée entière est fermée ; voies fermées, bretelles, basculements = travaux
      if (type === 'closure' && !/^(roadClosed|carriagewayClosures)$/.test(mgmt)) type = 'roadwork';
      const delay = +first(body, 'delayTimeValue') || 0;
      const lengthM = +first(body, 'lengthAffected') || (lat2 != null && isFinite(lat2) ? hav(lat, lon, lat2, lon2) : 0);
      const comment = place(all(body, 'value').map((v) => decode(v.replace(/<[^>]+>/g, '').trim())).filter((v) => v && v.length > 3 && !/^\d/.test(v))[0] || '');
      const road = first(body, 'roadNumber');
      // 7.6 : sens concerné (« northBound »…, « bothWays »), quand le flux le donne
      const boundKey = first(body, 'directionBound') || first(body, 'tpegDirection') || first(body, 'direction');
      const bound = BOUND[boundKey] != null ? BOUND[boundKey] : null;
      const parts = [];
      if (road) parts.push(road);
      if (MGMT[mgmt]) parts.push(MGMT[mgmt]);
      else if (WORKS[worksType]) parts.push(WORKS[worksType]);
      if (lanes) parts.push(lanes);
      if (!parts.length && type === 'roadwork') parts.push('travaux');
      const text = (parts.join(' · ') + (comment && !parts.includes(comment) ? (parts.length ? ' — ' : '') + comment : '')).replace(/\s+/g, ' ').slice(0, 160);
      const ts = Date.parse(first(body, 'situationRecordVersionTime') || first(body, 'situationRecordCreationTime') || start) || now;
      // péremption : un événement ponctuel (accident, véhicule arrêté, obstacle, bouchon, météo) non mis à jour depuis 4 h
      // est abandonné ; un chantier sans date de fin non mis à jour depuis 14 jours aussi (fiche oubliée dans le flux)
      const age = now - ts;
      if (!['roadwork', 'closure'].includes(type) && age > (opts.maxEventAgeMs || 4 * 3600e3)) continue;
      if (['roadwork', 'closure'].includes(type) && !end && age > (opts.maxWorksAgeMs || 14 * 86400e3)) continue;
      out.push({
        id: 'dx' + (idm ? idm[1] : out.length), source: 'datex', type, lat, lon, ts,
        delaySec: delay, lengthM: Math.round(lengthM || 0), text,
        meta: { lanes, mgmt: MGMT[mgmt] || '', road, severity: first(body, 'severity') || first(body, 'overallSeverity') || '', until: end || '', bound },
      });
    }
    return out;
  }
  /** « Point particulier : début : situé 75 m à l'ouest de Paris - Porte d'Auteuil, fin : situé 475 m à l'est de Bois de Boulogne »
   *  → « entre Paris - Porte d'Auteuil et Bois de Boulogne » ; « … - Sur 0 m » supprimé. */
  function place(t) {
    t = String(t || '').replace(/\s*[—-]\s*Sur 0 m\b/i, '').trim();
    const m = /d[ée]but\s*:\s*situ[ée].*?\b(?:de|du|des|d’|d')\s*(.+?)\s*,\s*fin\s*:\s*situ[ée].*?\b(?:de|du|des|d’|d')\s*(.+?)\s*$/i.exec(t);
    if (m) return m[1] === m[2] ? 'à ' + m[1] : `entre ${m[1]} et ${m[2]}`;
    const one = /situ[ée]\s+\d+\s*m\s+.*?\b(?:de|du|des|d’|d')\s*(.+)$/i.exec(t);
    if (one) return 'près de ' + one[1];
    return t.replace(/^Point particulier\s*:\s*/i, '');
  }
  function hav(a, b, c, d) {
    const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(x));
  }

  const api = { parse, place, TYPE_MAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Datex = api;
})(typeof window !== 'undefined' ? window : globalThis);
