/* RoadFusion Pulse — moteur de guidage (indépendant du DOM, testable sous Node)
 * Session : suit la position sur un itinéraire, détecte la sortie de route, prépare les annonces vocales.
 */
(function (root) {
  'use strict';
  const G = root.Geo || (typeof require !== 'undefined' ? require('./geo.js') : null);

  const fr = (x) => String(x).replace('.', ',');
  /* 8.3 : phrases de guidage en français, anglais (USA) et japonais ; 9.5 : hmong écrit localement (router.localizeHmn). */
  let LANG = 'fr-FR';
  const PH = {
    'fr-FR': { m: (n) => `${n} mètres`, km1: '1 kilomètre', km: (k) => `${fr(k)} ${k < 2 ? 'kilomètre' : 'kilomètres'}`, kmN: (k) => `${k} kilomètres`, in: (d, s) => `Dans ${d}, ${lowerFirst(s)}.`, then: (d, s) => `. Puis, dans ${d}, ${lowerFirst(s)}`, start: 'Démarrez', wp: 'Étape atteinte.' },
    'en-US': { m: (n) => `${n} meters`, km1: '1 kilometer', km: (k) => `${k} ${k === 1 ? 'kilometer' : 'kilometers'}`, kmN: (k) => `${k} kilometers`, in: (d, s) => `In ${d}, ${lowerFirst(s)}.`, then: (d, s) => `. Then, in ${d}, ${lowerFirst(s)}`, start: 'Start driving', wp: 'Stop reached.' },
    'ja-JP': { m: (n) => `${n}メートル`, km1: '1キロ', km: (k) => `${k}キロ`, kmN: (k) => `${k}キロ`, in: (d, s) => `${d}先、${s.replace(/[。.]$/, '')}。`, then: (d, s) => `。その後、${d}先、${s.replace(/[。.]$/, '')}`, start: '出発します', wp: '経由地に到着しました。' },
    // 9.5 : hmong (Hmoob Dawb) écrit ici, sans IA ; phrases courtes et répétitives → voix IA mise en cache une fois
    hmn: { m: (n) => `${n} meet`, km1: '1 kilomet', km: (k) => `${fr(k)} kilomet`, kmN: (k) => `${k} kilomet`, in: (d, s) => `Tshuav ${d}, ${lowerFirst(s)}.`, then: (d, s) => `. Tom qab ntawd, tshuav ${d}, ${lowerFirst(s)}`, start: 'Pib tsav tsheb', wp: 'Koj tuaj txog qhov chaw nres lawm.' },
  };
  const P = () => PH[LANG] || PH['fr-FR'];
  function setLang(l) { LANG = PH[l] ? l : 'fr-FR'; }
  /** Distance « à dire » : 90 mètres, 350 mètres, 1,5 kilomètre, 12 kilomètres (ou en anglais / japonais). */
  function spokenDist(m) {
    const p = P();
    // 9.5 : hmong (voix IA mise en cache) → distances arrondies (100 m, 0,5 km) pour réutiliser les phrases déjà enregistrées
    if (LANG === 'hmn') { if (m < 950) return p.m(Math.max(100, Math.round(m / 100) * 100)); if (m < 10000) { const k = Math.round(m / 500) / 2; return k === 1 ? p.km1 : p.km(k); } }
    if (m < 100) return p.m(Math.max(10, Math.round(m / 10) * 10));
    if (m < 1000) { const r = Math.round(m / 50) * 50; return r >= 1000 ? p.km1 : p.m(r); }
    if (m < 10000) { const km = Math.round(m / 100) / 10; return p.km(km); }
    return p.kmN(Math.round(m / 1000));
  }
  /** Exécute f avec les phrases d'une autre langue (le double français des consignes). */
  function inLang(L, f) { const save = LANG; LANG = PH[L] ? L : save; try { return f(); } finally { LANG = save; } }
  /** Consigne de l'étape dans la langue courante (le français gardé par localizeHmn quand on la demande en français). */
  const sp = (s) => (LANG === 'fr-FR' && s.spokenFr != null ? s.spokenFr : s.spoken);
  const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  const stripDot = (s) => (s || '').replace(/[.\s]+$/, '');

  class Session {
    constructor(route, opts) {
      opts = opts || {};
      this.route = route; this.path = route.path; this.steps = route.steps;
      this.idx = Math.min(1, this.steps.length - 1);
      this.hint = 0; this.along = 0;
      this.offCount = 0; this.wrongCount = 0;
      this.walk = !!opts.walk;                       // à pied : jardins, places, raccourcis → plus de tolérance
      this.lastRerouteAt = -Infinity;
      this.rerouteMinGap = opts.rerouteMinGap || 10000;
      this.said = {};
      this.arrived = false;
      this.lastFix = null;
    }

    /** Annonce de départ : première consigne, puis la suivante si elle est lointaine. */
    startSpeech(L) {
      return inLang(L || LANG, () => {
        const s0 = this.steps[0], s1 = this.steps[1];
        let t = stripDot(s0 && sp(s0) ? sp(s0) : P().start);
        if (s1 && s1.kind !== 'arrive' && s1.along > 500) t += P().then(spokenDist(s1.along), stripDot(sp(s1)));
        return t + (LANG === 'ja-JP' ? '。' : '.');
      });
    }
    /** 9.5 : même annonce en français (secours vocal quand la voix de la langue choisie manque), ou null. */
    startSpeechFr() { return this.hasFr() ? this.startSpeech('fr-FR') : null; }
    hasFr() { return LANG !== 'fr-FR' && !!this.steps.length && this.steps.some((s) => s.spokenFr != null); }

    /** fix = { lat, lon, speed (m/s), heading (°), acc (m), ts (ms) } */
    update(fix) {
      const now = fix.ts || Date.now();
      const sn = G.snap(this.path, fix.lat, fix.lon, { hint: this.hint, window: 500, accept: 80 });
      this.hint = sn.idx;
      let speed = fix.speed != null && fix.speed >= 0 ? fix.speed : 0;
      if ((fix.speed == null || isNaN(fix.speed)) && this.lastFix) {
        const dt = (now - this.lastFix.ts) / 1000;
        if (dt > 0) speed = G.haversine(this.lastFix.lat, this.lastFix.lon, fix.lat, fix.lon) / dt;
      }
      this.lastFix = { lat: fix.lat, lon: fix.lon, ts: now };

      /* — sortie de route — */
      const acc = fix.acc || 10;
      const thr = this.walk ? Math.max(45, Math.min(100, acc * 1.5 + 25)) : Math.max(30, Math.min(80, acc * 1.5 + 15));
      let off = sn.dist > thr;
      if (off && speed < 1 && sn.dist < 60) off = false; // dérive GPS à l'arrêt
      let wrong = false;
      if (!this.walk && !off && speed > 3 && fix.heading != null && !isNaN(fix.heading)) {
        this.wrongCount = Math.abs(G.diff180(fix.heading - sn.bearing)) > 120 ? this.wrongCount + 1 : 0;
        wrong = this.wrongCount >= 4;
      } else this.wrongCount = 0;
      this.offCount = off || wrong ? this.offCount + 1 : 0;
      const confirmedOff = (off && (this.offCount >= 3 || sn.dist > 150)) || wrong;
      const rerouteNeeded = confirmedOff && now - this.lastRerouteAt >= this.rerouteMinGap;

      /* — progression — */
      if (!off && !wrong) this.along = Math.max(this.along, sn.along);
      const along = this.along;
      let passedStep = null, waypoint = null;
      while (this.idx < this.steps.length - 1 && this.steps[this.idx].along - along < 12) {
        const p = this.steps[this.idx];
        if (p.kind === 'waypoint') waypoint = p;
        passedStep = p; this.idx++;
      }
      const step = this.steps[this.idx];
      const distToStep = Math.max(0, step.along - along);
      const then = this.steps[this.idx + 1] || null;
      const thenGap = then ? Math.max(0, then.along - step.along) : null;

      const remDist = Math.max(0, this.path.length - along);
      const cur = this.steps[Math.max(0, this.idx - 1)];
      let remDur = 0;
      if (cur !== step) remDur += cur.dur * Math.max(0, Math.min(1, (step.along - along) / Math.max(1, step.along - cur.along)));
      for (let k = this.idx; k < this.steps.length; k++) remDur += this.steps[k].dur;

      /* — arrivée — */
      const arriveD = Math.max(20, Math.min(45, speed * 3));
      if (!this.arrived && step.kind === 'arrive' && !off && (distToStep < arriveD || remDist < 15)) this.arrived = true;

      /* — annonces vocales — (9.5 : avec leur double en français quand l'itinéraire en garde un) */
      const speech = [], speechFr = [], twin = this.hasFr();
      const say = (key, mk) => {
        if (this.said[key]) return false;
        this.said[key] = true; speech.push(mk());
        if (twin) speechFr[speech.length - 1] = inLang('fr-FR', mk);
        return true;
      };
      if (!off && !wrong && !this.arrived) {
        const v = Math.max(speed, 5), i = this.idx;
        // 9.8 : on anticipe — 1re annonce à 1 km au moins (1,6 km à 130 km/h), 2e vers 400 m (≈ 20 s), dernière ≈ 8 s avant
        const nearD = Math.max(120, v * 8), farD = Math.max(400, v * 20), midD = Math.max(1000, v * 45);
        const spoken = () => stripDot(sp(step) || step.text);
        if (distToStep <= nearD) {
          this.said[i + ':far'] = this.said[i + ':mid'] = true;
          say(i + ':near', () => { const t = spoken(); return /[。.!?]$/.test(t) ? t : t + (LANG === 'ja-JP' ? '。' : '.'); });
        } else if (step.kind !== 'arrive') {
          if (distToStep <= farD) { this.said[i + ':mid'] = true; say(i + ':far', () => P().in(spokenDist(distToStep), spoken())); }
          else if (distToStep <= midD) say(i + ':mid', () => P().in(spokenDist(distToStep), spoken()));
        }
        if (passedStep && passedStep.post && passedStep.dist > 1200) say('post:' + (this.idx - 1), () => stripDot(LANG === 'fr-FR' && passedStep.postFr != null ? passedStep.postFr : passedStep.post) + '.');
      }
      if (waypoint) { speech.push(P().wp); if (twin) speechFr[speech.length - 1] = PH['fr-FR'].wp; }

      return {
        snap: sn, along, onRoute: !off && !wrong, off: off || wrong, wrongWay: wrong, rerouteNeeded, arrived: this.arrived, waypoint,
        idx: this.idx, step, distToStep, then, thenGap, remDist, remDur, speed,
        progress: this.path.length ? along / this.path.length : 0, speech, speechFr,
      };
    }

    markRerouteRequested(ts) { this.lastRerouteAt = ts || Date.now(); }
  }

  /* ---------- événements le long d'un tracé ---------- */
  const DELAY_TYPES = { jam: 1, accident: 1, roadwork: 1, stopped: 1, hazard: 1 };

  /** Rattache chaque événement dynamique au tracé (à recalculer quand le tracé ou les événements changent). */
  function indexEvents(path, events, maxOffset) {
    maxOffset = maxOffset || 90;
    const out = [];
    for (const ev of events) {
      if (!ev || ev.type === 'weather' || ev.type === 'charger' || ev.type === 'fuel' || ev.type === 'parking') continue;
      const sn = G.snap(path, ev.lat, ev.lon);
      if (sn.dist > maxOffset) continue;
      // 7.6 : sens de l'incident par rapport au tracé (cap de la route ±25 m autour du point)
      const a = G.pointAt(path, Math.max(0, sn.along - 25)), b = G.pointAt(path, Math.min(path.length, sn.along + 25));
      const brg = G.bearing(a.lat, a.lon, b.lat, b.lon);
      const rel = root.Incidents && root.Incidents.relation ? root.Incidents.relation(ev, brg, sn.dist) : null;
      out.push({ ev, along: sn.along, offset: sn.dist, rel });
    }
    return out.sort((a, b) => a.along - b.along);
  }
  /** Retard cumulé (s) attendu après l'abscisse `from`, pour les événements assez fiables. */
  function delayAhead(index, from, minConfidence) {
    let d = 0;
    for (const it of index) {
      if (it.along < (from || 0) - 30) continue;
      if (it.rel === 'opposite') continue;                     // 7.6 : l'autre sens ne me retarde pas
      const e = it.ev;
      if (!DELAY_TYPES[e.type] || !e.delaySec || (e.confidence || 0) < (minConfidence || 45)) continue;
      d += e.delaySec;
    }
    return d;
  }
  /** Tronçons à colorer (ralentissement / incident) pour le rendu de l'itinéraire. */
  function incidentSegments(path, index) {
    const segs = [];
    for (const it of index) {
      const e = it.ev;
      if (it.rel === 'opposite') continue;                     // 7.6 : pas sur mon trajet
      if (!['jam', 'accident', 'roadwork'].includes(e.type) || (e.confidence || 0) < 45) continue;
      const half = Math.max(150, Math.min(1500, (e.lengthM || 400) / 2));
      segs.push({ from: Math.max(0, it.along - half), to: Math.min(path.length, it.along + half), sev: e.type === 'accident' ? 2 : e.type === 'jam' && (e.delaySec || 0) > 300 ? 2 : 1 });
    }
    return segs;
  }

  const api = { Session, spokenDist, indexEvents, delayAhead, incidentSegments, lowerFirst, setLang, getLang: () => LANG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Nav = api;
})(typeof window !== 'undefined' ? window : globalThis);
